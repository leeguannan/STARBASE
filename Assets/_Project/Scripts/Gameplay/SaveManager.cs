using System;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Platform;
using Starbase.Simulation.Pipeline;

namespace Starbase.Gameplay
{
    public enum OfflineRewardState
    {
        Idle = 0,
        Loading = 1,
        Declined = 2,
        Claimed = 3,
        Expired = 4,
        PlatformError = 5
    }

    /// <summary>
    /// Coordinates the pure simulation with platform storage and lifecycle events.
    /// Save operations are serialized on the main thread; an ad callback only
    /// requests a grant, and the orchestrator remains the sole authority for credit.
    /// </summary>
    public sealed class SaveManager : IDisposable
    {
        private readonly PipelineOrchestrator _orchestrator;
        private readonly IPlatformService _platform;
        private readonly PresentationPersistenceConfig _config;
        private readonly Func<long> _utcNow;
        private bool _started;
        private bool _starting;
        private bool _disposed;
        private bool _dirty;
        private long _lastAccountingUnixSec;
        private long _lastSavedUnixSec;
        private double _autoSaveElapsedSec;
        private double _eventSaveCooldownSec;
        private int _revision;
        private OfflineRewardState _offlineState;
        private bool _rewardRequestActive;
        private string _rewardOfferId = "";
        private string _observedOfferId = "";
        private OfflineEarningsSettlement _lastSettlement;
        private bool _contractAdActive;
        private int _contractAdSerial;

        public SaveManager(PipelineOrchestrator orchestrator, IPlatformService platform, PresentationRules rules, Func<long> utcNow = null)
        {
            _orchestrator = orchestrator ?? throw new ArgumentNullException(nameof(orchestrator));
            _platform = platform ?? throw new ArgumentNullException(nameof(platform));
            if (rules == null) { throw new ArgumentNullException(nameof(rules)); }
            _config = rules.Persistence;
            _utcNow = utcNow ?? (() => DateTimeOffset.UtcNow.ToUnixTimeSeconds());
        }

        public string SaveKey { get { return _config.SaveKey; } }
        public bool IsStarted { get { return _started; } }
        public bool IsDirty { get { return _dirty; } }
        public int Revision { get { return _revision; } }
        public int SaveCount { get; private set; }
        public long LastSavedUnixSec { get { return _lastSavedUnixSec; } }
        public string LastLoadError { get; private set; }
        public string LastSaveError { get; private set; }
        public OfflineEarningsOffer PendingOffer { get { return _orchestrator.PendingOfflineOffer; } }
        public OfflineRewardState OfflineState { get { return _offlineState; } }
        public OfflineEarningsSettlement LastSettlement { get { return _lastSettlement; } }
        public bool IsRewardedRequestPending { get { return _rewardRequestActive; } }
        public bool IsContractAdRequestPending { get { return _contractAdActive; } }
        public int ContractAdRequestCount { get; private set; }
        public int ContractAdGrantedCount { get; private set; }
        public string LastContractAdError { get; private set; }
        public double OfflineBaseIncomeShare { get { return _orchestrator.Rules.OfflineEarnings.BaseIncomeShare; } }

        /// <summary>Subscribes, loads durable state and applies the first away interval.</summary>
        public void Start()
        {
            if (_disposed) { throw new ObjectDisposedException(nameof(SaveManager)); }
            if (_started) { return; }
            _started = true;
            _starting = true;
            _orchestrator.OnPersistentStateChanged += HandlePersistentStateChanged;
            _platform.OnAppHide += HandleAppHide;
            _platform.OnAppShow += HandleAppShow;
            long now = SafeNow();
            _lastAccountingUnixSec = now;
            _lastSavedUnixSec = now;
            string raw = "";
            bool loadFailed = false;
            try { raw = _platform.LoadString(_config.SaveKey, ""); }
            catch (Exception exception)
            {
                loadFailed = true;
                LastLoadError = "Load failed: " + exception.Message;
            }
            if (!loadFailed && !string.IsNullOrEmpty(raw))
            {
                try
                {
                    SaveData data = SaveSerializer.Deserialize(raw);
                    _orchestrator.RestoreSaveSnapshot(data);
                    _lastSavedUnixSec = data.LastSavedUnixSec;
                    _lastAccountingUnixSec = data.LastSavedUnixSec;
                }
                catch (Exception exception) when (exception is SaveFormatException || exception is ArgumentException || exception is OverflowException)
                {
                    LastLoadError = "Save rejected: " + exception.Message;
                    Quarantine(raw);
                }
            }
            _observedOfferId = PendingOffer != null ? PendingOffer.OfferId : "";
            try
            {
                AccrueSinceLastAccounting(now);
                _dirty = PendingOffer != null && _lastSavedUnixSec != now;
                _revision++;
            }
            finally { _starting = false; }
        }

        /// <summary>Advances autosave cadence using the presentation frame delta, never wall-clock polling in tests.</summary>
        public void Tick(double deltaTimeSec)
        {
            if (!_started || _disposed || double.IsNaN(deltaTimeSec) || double.IsInfinity(deltaTimeSec) || deltaTimeSec <= 0.0) { return; }
            _autoSaveElapsedSec += deltaTimeSec;
            if (_eventSaveCooldownSec > 0.0) { _eventSaveCooldownSec = Math.Max(0.0, _eventSaveCooldownSec - deltaTimeSec); }
            if (_dirty && _eventSaveCooldownSec <= 0.0) { SaveNow(); }
            else if (_dirty && _autoSaveElapsedSec >= _config.AutoSaveIntervalSec) { SaveNow(); }
        }

        /// <summary>Writes a complete snapshot and clears dirty only after the platform accepts it.</summary>
        public bool SaveNow()
        {
            if (!_started || _disposed) { return false; }
            try
            {
                long now = SafeNow();
                string payload = SaveSerializer.Serialize(_orchestrator.ExportSaveSnapshot(now));
                _platform.SaveString(_config.SaveKey, payload);
                _lastSavedUnixSec = now;
                _lastAccountingUnixSec = now;
                _autoSaveElapsedSec = 0.0;
                _dirty = false;
                SaveCount++;
                LastSaveError = null;
                _revision++;
                return true;
            }
            catch (Exception exception)
            {
                LastSaveError = exception.Message;
                _revision++;
                return false;
            }
        }

        public bool ClaimOfflineDirect()
        {
            if (!CanInteractOffline()) { return false; }
            OfflineEarningsOffer offer = PendingOffer;
            OfflineEarningsSettlement settlement;
            if (!_orchestrator.TryClaimOfflineEarnings(offer.OfferId, false, out settlement)) { return false; }
            _lastSettlement = settlement;
            _offlineState = OfflineRewardState.Claimed;
            _revision++;
            return true;
        }

        /// <summary>Starts one platform ad request; a second tap while loading is ignored.</summary>
        public bool RequestRewardedOffline()
        {
            if (!CanInteractOffline()) { return false; }
            OfflineEarningsOffer offer = PendingOffer;
            _rewardRequestActive = true;
            _rewardOfferId = offer.OfferId;
            _offlineState = OfflineRewardState.Loading;
            _revision++;
            try
            {
                _platform.ShowRewardedVideoAd(_config.RewardedPlacementId, granted => HandleRewardCompleted(offer.OfferId, granted));
                return true;
            }
            catch (Exception exception)
            {
                if (_rewardRequestActive && string.Equals(_rewardOfferId, offer.OfferId, StringComparison.Ordinal))
                {
                    _rewardRequestActive = false;
                    _offlineState = OfflineRewardState.PlatformError;
                    LastSaveError = "Rewarded placement failed: " + exception.Message;
                    _revision++;
                }
                return false;
            }
        }

        /// <summary>Requests one rewarded board refresh. Progress is replaced only after an explicit grant, using a separate gate from offline rewards.</summary>
        public bool RequestContractAdRefresh()
        {
            if (!_started || _disposed || _contractAdActive || _rewardRequestActive || _orchestrator.Contracts == null
                || !_orchestrator.Contracts.CanRefreshWithAd) { return false; }
            bool hasUnfinished = false;
            var slots = _orchestrator.Contracts.Slots;
            for (int i = 0; i < slots.Count; i++)
            { if (slots[i] != null && !slots[i].IsCompleted) { hasUnfinished = true; break; } }
            if (!hasUnfinished) { return false; }
            _contractAdActive = true;
            int requestSerial = ++_contractAdSerial;
            ContractAdRequestCount++;
            LastContractAdError = null;
            try
            {
                _platform.ShowRewardedVideoAd(_config.ContractRewardedPlacementId,
                    granted => HandleContractAdCompleted(requestSerial, granted));
                return true;
            }
            catch (Exception exception)
            {
                if (_contractAdSerial == requestSerial)
                {
                    _contractAdActive = false;
                    LastContractAdError = "Contract refresh placement failed: " + exception.Message;
                }
                return false;
            }
        }

        private void HandleContractAdCompleted(int requestSerial, bool granted)
        {
            if (_disposed || !_contractAdActive || _contractAdSerial != requestSerial) { return; }
            _contractAdActive = false;
            if (!granted)
            {
                LastContractAdError = "Contract refresh reward was declined.";
                return;
            }
            ContractAdGrantedCount++;
            if (!_orchestrator.TryRefreshContractsWithAd())
            { LastContractAdError = "Contract board no longer needs a refresh."; }
        }

        public void OnApplicationHidden()
        {
            if (!_started || _disposed) { return; }
            long now = SafeNow();
            if (now > _lastAccountingUnixSec) { _lastAccountingUnixSec = now; }
            SaveNow();
        }

        public void OnApplicationShown()
        {
            if (!_started || _disposed) { return; }
            long now = SafeNow();
            AccrueSinceLastAccounting(now);
        }

        private void HandleRewardCompleted(string offerId, bool granted)
        {
            if (_disposed || !_rewardRequestActive || !string.Equals(_rewardOfferId, offerId, StringComparison.Ordinal)) { return; }
            _rewardRequestActive = false;
            if (!granted)
            {
                _offlineState = OfflineRewardState.Declined;
                _revision++;
                return;
            }
            OfflineEarningsOffer current = PendingOffer;
            if (current == null || !string.Equals(current.OfferId, offerId, StringComparison.Ordinal))
            {
                _offlineState = OfflineRewardState.Expired;
                _revision++;
                return;
            }
            OfflineEarningsSettlement settlement;
            if (!_orchestrator.TryClaimOfflineEarnings(offerId, true, out settlement))
            {
                _offlineState = OfflineRewardState.Expired;
                _revision++;
                return;
            }
            _lastSettlement = settlement;
            _offlineState = OfflineRewardState.Claimed;
            _revision++;
        }

        private bool CanInteractOffline()
        {
            return _started && !_disposed && !_rewardRequestActive && !_contractAdActive && PendingOffer != null;
        }

        private void HandlePersistentStateChanged()
        {
            _dirty = true;
            string currentId = PendingOffer != null ? PendingOffer.OfferId : "";
            if (!string.Equals(currentId, _observedOfferId, StringComparison.Ordinal))
            {
                _observedOfferId = currentId;
                if (currentId.Length == 0 || _offlineState != OfflineRewardState.Loading)
                {
                    _offlineState = OfflineRewardState.Idle;
                }
            }
            _revision++;
            if (_eventSaveCooldownSec <= 0.0 && !_starting)
            {
                SaveNow();
                _eventSaveCooldownSec = _config.EventSaveThrottleSec;
            }
        }

        private void AccrueSinceLastAccounting(long now)
        {
            double elapsed = now > _lastAccountingUnixSec ? (double)now - (double)_lastAccountingUnixSec : 0.0;
            _lastAccountingUnixSec = now > _lastAccountingUnixSec ? now : _lastAccountingUnixSec;
            if (elapsed <= 0.0) { return; }
            string previousId = PendingOffer != null ? PendingOffer.OfferId : "";
            OfflineEarningsOffer offer = _orchestrator.AccrueOfflineEarnings(elapsed);
            string nextId = offer != null ? offer.OfferId : "";
            if (!string.Equals(previousId, nextId, StringComparison.Ordinal) && nextId.Length > 0)
            {
                _offlineState = OfflineRewardState.Idle;
                _observedOfferId = nextId;
                _dirty = true;
            }
            _revision++;
        }

        private void HandleAppHide() { OnApplicationHidden(); }
        private void HandleAppShow() { OnApplicationShown(); }

        private long SafeNow()
        {
            try { return Math.Max(0L, _utcNow()); }
            catch (Exception) { return 0L; }
        }

        private void Quarantine(string raw)
        {
            try { _platform.SaveString(_config.SaveKey + ".rejected", raw); }
            catch (Exception) { }
        }

        public void Dispose()
        {
            if (_disposed) { return; }
            if (_started)
            {
                _orchestrator.OnPersistentStateChanged -= HandlePersistentStateChanged;
                _platform.OnAppHide -= HandleAppHide;
                _platform.OnAppShow -= HandleAppShow;
            }
            _rewardRequestActive = false;
            _disposed = true;
        }
    }
}
