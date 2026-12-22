using System;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Platform;
using Starbase.Simulation.Flight;
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Recovery;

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
    /// Save operations are serialized on the main thread; rewarded callbacks only
    /// request a grant, and the orchestrator remains the sole authority for credit.
    /// Every rewarded placement shares one global in-flight lock (RewardedAdCoordinator).
    /// </summary>
    public sealed class SaveManager : IDisposable
    {
        private readonly PipelineOrchestrator _orchestrator;
        private readonly IPlatformService _platform;
        private readonly PresentationPersistenceConfig _config;
        private readonly MonetizationConfig _monetization;
        private readonly RewardedAdCoordinator _ads;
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
        private bool _hapticsEnabled = true;
        private bool _bgmEnabled = true;
        private bool _sfxEnabled = true;
        private string _inviteSource = "";
        private long _rewardedCompleted;
        private long _rewardedDeclined;
        private long _sharesCount;
        private bool _overclockWasActive;
        private bool _cloudUploadPending;
        private bool _cloudDownloadPending;
        private int _cloudUploadSerial;
        private int _cloudDownloadSerial;

        public SaveManager(PipelineOrchestrator orchestrator, IPlatformService platform, PresentationRules rules, Func<long> utcNow = null)
        {
            _orchestrator = orchestrator ?? throw new ArgumentNullException(nameof(orchestrator));
            _platform = platform ?? throw new ArgumentNullException(nameof(platform));
            if (rules == null) { throw new ArgumentNullException(nameof(rules)); }
            _config = rules.Persistence;
            _monetization = orchestrator.Rules.Monetization;
            _ads = new RewardedAdCoordinator(platform);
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
        public RewardedAdCoordinator Ads { get { return _ads; } }
        public bool IsAnyAdInFlight { get { return _ads.IsInFlight; } }

        /// <summary>Structured outcome of the most recent settled rewarded request across all placements.</summary>
        public string LastRewardedPlacement { get; private set; } = "";
        public RewardedAdResult LastRewardedOutcome { get; private set; } = RewardedAdResult.Completed;
        public int RewardedOutcomeRevision { get; private set; }
        public bool HapticsEnabled { get { return _hapticsEnabled; } }
        public bool BgmEnabled { get { return _bgmEnabled; } }
        public bool SfxEnabled { get { return _sfxEnabled; } }
        public string InviteSource { get { return _inviteSource; } }
        public long RewardedCompletedCount { get { return _rewardedCompleted; } }
        public long RewardedDeclinedCount { get { return _rewardedDeclined; } }
        public long ShareCount { get { return _sharesCount; } }
        public int CloudUploadCount { get; private set; }
        public int CloudDownloadCount { get; private set; }
        public string LastCloudError { get; private set; }
        public bool IsCloudSaveAvailable { get { return _platform.CloudSave != null && _platform.CloudSave.IsAvailable; } }
        public bool IsCloudOperationPending { get { return _cloudUploadPending || _cloudDownloadPending; } }

        public bool CanStackOverclock
        {
            get { return _orchestrator.OverclockRemainingSec < _monetization.Overclock.StackCapSec - 1e-9; }
        }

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
                    ApplyMonetization(data);
                    _lastSavedUnixSec = data.LastSavedUnixSec;
                    _lastAccountingUnixSec = data.LastSavedUnixSec;
                }
                catch (Exception exception) when (exception is SaveFormatException || exception is ArgumentException || exception is OverflowException)
                {
                    LastLoadError = "Save rejected: " + exception.Message;
                    Quarantine(raw);
                }
            }
            if (_inviteSource.Length == 0)
            {
                LaunchAttribution attribution = SafeAttribution();
                if (attribution != null) { _inviteSource = attribution.ToSourceToken(); }
            }
            _overclockWasActive = _orchestrator.IsOverclockActive;
            _observedOfferId = PendingOffer != null ? PendingOffer.OfferId : "";
            try
            {
                AccrueSinceLastAccounting(now);
                _dirty = PendingOffer != null && _lastSavedUnixSec != now;
                _revision++;
            }
            finally { _starting = false; }
        }

        private void ApplyMonetization(SaveData data)
        {
            SaveMonetizationData saved = data.Monetization;
            if (saved == null)
            {
                _hapticsEnabled = true;
                _bgmEnabled = true;
                _sfxEnabled = true;
                _inviteSource = "";
                _rewardedCompleted = 0L;
                _rewardedDeclined = 0L;
                _sharesCount = 0L;
                return;
            }
            _hapticsEnabled = saved.HapticsEnabled;
            _bgmEnabled = saved.BgmEnabled;
            _sfxEnabled = saved.SfxEnabled;
            _inviteSource = saved.InviteSource ?? "";
            _rewardedCompleted = Math.Max(0L, saved.RewardedCompleted);
            _rewardedDeclined = Math.Max(0L, saved.RewardedDeclined);
            _sharesCount = Math.Max(0L, saved.SharesCount);
        }

        private LaunchAttribution SafeAttribution()
        {
            try { return _platform.ReadLaunchAttribution() ?? LaunchAttribution.Empty; }
            catch (Exception) { return LaunchAttribution.Empty; }
        }

        /// <summary>Advances autosave cadence using the presentation frame delta, never wall-clock polling in tests.</summary>
        public void Tick(double deltaTimeSec)
        {
            if (!_started || _disposed || double.IsNaN(deltaTimeSec) || double.IsInfinity(deltaTimeSec) || deltaTimeSec <= 0.0) { return; }
            _autoSaveElapsedSec += deltaTimeSec;
            if (_eventSaveCooldownSec > 0.0) { _eventSaveCooldownSec = Math.Max(0.0, _eventSaveCooldownSec - deltaTimeSec); }
            bool overclockActive = _orchestrator.IsOverclockActive;
            if (_overclockWasActive && !overclockActive)
            {
                _overclockWasActive = false;
                _dirty = true;
                _revision++;
            }
            else if (overclockActive && !_overclockWasActive)
            {
                _overclockWasActive = true;
            }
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
                SaveData data = _orchestrator.ExportSaveSnapshot(now);
                data.Monetization.HapticsEnabled = _hapticsEnabled;
                data.Monetization.BgmEnabled = _bgmEnabled;
                data.Monetization.SfxEnabled = _sfxEnabled;
                data.Monetization.InviteSource = _inviteSource ?? "";
                data.Monetization.RewardedCompleted = _rewardedCompleted;
                data.Monetization.RewardedDeclined = _rewardedDeclined;
                data.Monetization.SharesCount = _sharesCount;
                string payload = SaveSerializer.Serialize(data);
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

        /// <summary>Starts one platform ad request for the optional offline bonus; a second tap returns false immediately.</summary>
        public bool RequestRewardedOffline()
        {
            if (!CanInteractOffline()) { return false; }
            OfflineEarningsOffer offer = PendingOffer;
            _rewardRequestActive = true;
            _rewardOfferId = offer.OfferId;
            _offlineState = OfflineRewardState.Loading;
            _revision++;
            return _ads.TryRequest(RewardPlacements.OfflineEarningsX2, outcome => HandleRewardCompleted(offer.OfferId, outcome), out _);
        }

        /// <summary>Requests one rewarded board refresh. Progress is replaced only after Completed, sharing the global ad lock.</summary>
        public bool RequestContractAdRefresh()
        {
            if (!_started || _disposed || _ads.IsInFlight || _rewardRequestActive || _contractAdActive || _orchestrator.Contracts == null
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
            return _ads.TryRequest(RewardPlacements.ContractRefresh, outcome => HandleContractAdCompleted(requestSerial, outcome), out _);
        }

        private void HandleContractAdCompleted(int requestSerial, RewardedAdResult outcome)
        {
            if (_disposed || !_contractAdActive || _contractAdSerial != requestSerial) { return; }
            _contractAdActive = false;
            RecordOutcome(RewardPlacements.ContractRefresh, outcome);
            if (outcome != RewardedAdResult.Completed)
            {
                LastContractAdError = "Contract refresh " + outcome.ToString() + "; existing offers kept.";
                _revision++;
                return;
            }
            ContractAdGrantedCount++;
            _rewardedCompleted++;
            if (!_orchestrator.TryRefreshContractsWithAd())
            { LastContractAdError = "Contract board no longer needs a refresh."; }
            _revision++;
        }

        /// <summary>Voluntary overclock: only Completed grants the configured duration, capped at the stack ceiling.</summary>
        public bool RequestOverclockReward(Action<RewardedAdResult> onOutcome = null)
        {
            if (!_started || _disposed || !CanStackOverclock)
            {
                onOutcome?.Invoke(RewardedAdResult.Unavailable);
                return false;
            }
            return _ads.TryRequest(RewardPlacements.FacilityOverclock15m, outcome => HandleOverclockCompleted(outcome, onOutcome), out _);
        }

        private void HandleOverclockCompleted(RewardedAdResult outcome, Action<RewardedAdResult> onOutcome)
        {
            if (_disposed) { onOutcome?.Invoke(RewardedAdResult.Unavailable); return; }
            RecordOutcome(RewardPlacements.FacilityOverclock15m, outcome);
            RewardedAdResult effective = outcome;
            if (outcome == RewardedAdResult.Completed)
            {
                if (_orchestrator.ActivateOverclockReward())
                {
                    _rewardedCompleted++;
                    _overclockWasActive = true;
                }
                else { effective = RewardedAdResult.Unavailable; }
            }
            else if (outcome == RewardedAdResult.Cancelled) { _rewardedDeclined++; }
            _revision++;
            onOutcome?.Invoke(effective);
        }

        /// <summary>Voluntary single-use 2x bonus for the currently offered manual-flight or recovery receipt.</summary>
        public bool RequestFlightRewardBonus(Action<RewardedAdResult> onOutcome)
        {
            if (!_started || _disposed)
            {
                onOutcome?.Invoke(RewardedAdResult.Unavailable);
                return false;
            }
            ManualFlightSettlement manual = _orchestrator.PendingManualFlightBonusOffer;
            RecoverySettlement recovery = _orchestrator.PendingRecoveryBonusOffer;
            if (manual == null && recovery == null)
            {
                onOutcome?.Invoke(RewardedAdResult.Unavailable);
                return false;
            }
            long attemptId = manual != null ? manual.AttemptId : recovery.AttemptId;
            return _ads.TryRequest(RewardPlacements.FlightRewardX2, outcome => HandleFlightBonusCompleted(attemptId, outcome, onOutcome), out _);
        }

        private void HandleFlightBonusCompleted(long attemptId, RewardedAdResult outcome, Action<RewardedAdResult> onOutcome)
        {
            if (_disposed) { onOutcome?.Invoke(RewardedAdResult.Unavailable); return; }
            RecordOutcome(RewardPlacements.FlightRewardX2, outcome);
            RewardedAdResult effective = outcome;
            if (outcome == RewardedAdResult.Completed)
            {
                FlightRewardBonusReceipt receipt;
                bool granted;
                ManualFlightSettlement manual = _orchestrator.PendingManualFlightBonusOffer;
                if (manual != null && manual.AttemptId == attemptId) { granted = _orchestrator.TryClaimManualFlightBonus(attemptId, out receipt); }
                else { granted = _orchestrator.TryClaimRecoveryBonus(attemptId, out receipt); }
                if (granted) { _rewardedCompleted++; }
                else { effective = RewardedAdResult.Unavailable; }
            }
            else if (outcome == RewardedAdResult.Cancelled) { _rewardedDeclined++; }
            _revision++;
            onOutcome?.Invoke(effective);
        }

        private void RecordOutcome(string placement, RewardedAdResult outcome)
        {
            LastRewardedPlacement = placement ?? "";
            LastRewardedOutcome = outcome;
            RewardedOutcomeRevision++;
        }

        /// <summary>User-controlled short haptic feedback. Returns false when the toggle is off or the host is unavailable.</summary>
        public bool Vibrate(HapticStyle style)
        {
            if (!_hapticsEnabled || !_started || _disposed) { return false; }
            try
            {
                _platform.VibrateShort(style);
                return true;
            }
            catch (Exception) { return false; }
        }

        public void SetHapticsEnabled(bool enabled)
        {
            if (_hapticsEnabled == enabled) { return; }
            _hapticsEnabled = enabled;
            if (_started && !_disposed) { _orchestrator.NotifyExternalPersistentChange(); }
        }

        public void SetBgmEnabled(bool enabled)
        {
            if (_bgmEnabled == enabled) { return; }
            _bgmEnabled = enabled;
            if (_started && !_disposed) { _orchestrator.NotifyExternalPersistentChange(); }
        }

        public void SetSfxEnabled(bool enabled)
        {
            if (_sfxEnabled == enabled) { return; }
            _sfxEnabled = enabled;
            if (_started && !_disposed) { _orchestrator.NotifyExternalPersistentChange(); }
        }

        /// <summary>Voluntary share of the current altitude record with structured invite query.</summary>
        public bool ShareRecord()
        {
            if (!_started || _disposed) { return false; }
            ShareRecordData record = _orchestrator.CreateShareRecord();
            try
            {
                _platform.ShareAppMessage(record.Title, "", record.Query);
            }
            catch (Exception exception)
            {
                LastCloudError = exception.Message;
                return false;
            }
            _sharesCount++;
            _orchestrator.NotifyExternalPersistentChange();
            return true;
        }

        /// <summary>Local-first asynchronous cloud upload. Missing cloud silently degrades to local storage.</summary>
        public bool RequestCloudUpload()
        {
            if (!_started || _disposed || _cloudUploadPending || _cloudDownloadPending) { return false; }
            ICloudSaveProvider provider = _platform.CloudSave;
            if (provider == null || !provider.IsAvailable) { LastCloudError = "Cloud save unavailable; local storage remains authoritative."; return false; }
            int serial = ++_cloudUploadSerial;
            _cloudUploadPending = true;
            try
            {
                long now = SafeNow();
                string payload = SaveSerializer.Serialize(_orchestrator.ExportSaveSnapshot(now));
                provider.Upload(_config.SaveKey, payload, now, receipt => HandleCloudUpload(serial, receipt));
                return true;
            }
            catch (Exception exception)
            {
                _cloudUploadPending = false;
                LastCloudError = exception.Message;
                return false;
            }
        }

        private void HandleCloudUpload(int serial, CloudSaveReceipt receipt)
        {
            if (_disposed || !_cloudUploadPending || serial != _cloudUploadSerial) { return; }
            _cloudUploadPending = false;
            if (receipt.Status == CloudSaveStatus.Success)
            {
                CloudUploadCount++;
                LastCloudError = null;
            }
            else { LastCloudError = receipt.Error.Length > 0 ? receipt.Error : "Cloud upload " + receipt.Status.ToString(); }
            _revision++;
        }

        /// <summary>
        /// Asynchronous cloud download with timestamp anti-rollback: only a strictly newer, valid
        /// remote snapshot replaces local state, and the winner is immediately persisted locally.
        /// </summary>
        public bool RequestCloudDownload()
        {
            if (!_started || _disposed || _cloudUploadPending || _cloudDownloadPending) { return false; }
            ICloudSaveProvider provider = _platform.CloudSave;
            if (provider == null || !provider.IsAvailable) { LastCloudError = "Cloud save unavailable; local storage remains authoritative."; return false; }
            int serial = ++_cloudDownloadSerial;
            _cloudDownloadPending = true;
            try
            {
                provider.Download(_config.SaveKey, receipt => HandleCloudDownload(serial, receipt));
                return true;
            }
            catch (Exception exception)
            {
                _cloudDownloadPending = false;
                LastCloudError = exception.Message;
                return false;
            }
        }

        private void HandleCloudDownload(int serial, CloudSaveReceipt receipt)
        {
            if (_disposed || !_cloudDownloadPending || serial != _cloudDownloadSerial) { return; }
            _cloudDownloadPending = false;
            if (receipt.Status != CloudSaveStatus.Success || string.IsNullOrEmpty(receipt.Payload))
            {
                LastCloudError = receipt.Error.Length > 0 ? receipt.Error : "Cloud download " + receipt.Status.ToString();
                _revision++;
                return;
            }
            try
            {
                SaveData data = SaveSerializer.Deserialize(receipt.Payload);
                if (data.LastSavedUnixSec <= _lastSavedUnixSec)
                {
                    LastCloudError = "Remote snapshot is not newer than local; local kept.";
                    _revision++;
                    return;
                }
                _starting = true;
                try
                {
                    _orchestrator.RestoreSaveSnapshot(data);
                    ApplyMonetization(data);
                    _lastSavedUnixSec = data.LastSavedUnixSec;
                    _lastAccountingUnixSec = data.LastSavedUnixSec;
                    _observedOfferId = PendingOffer != null ? PendingOffer.OfferId : "";
                    _offlineState = OfflineRewardState.Idle;
                }
                finally { _starting = false; }
                CloudDownloadCount++;
                LastCloudError = null;
                _dirty = true;
                SaveNow();
            }
            catch (Exception exception) when (exception is SaveFormatException || exception is ArgumentException || exception is OverflowException)
            {
                LastCloudError = "Remote snapshot rejected: " + exception.Message;
                _revision++;
            }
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
            LaunchAttribution attribution = SafeAttribution();
            string token = attribution != null ? attribution.ToSourceToken() : "";
            if (token.Length > 0 && !string.Equals(token, _inviteSource, StringComparison.Ordinal))
            {
                _inviteSource = token;
                _orchestrator.NotifyExternalPersistentChange();
            }
        }

        private void HandleRewardCompleted(string offerId, RewardedAdResult outcome)
        {
            if (_disposed || !_rewardRequestActive || !string.Equals(_rewardOfferId, offerId, StringComparison.Ordinal)) { return; }
            if (outcome == RewardedAdResult.Busy) { return; }
            _rewardRequestActive = false;
            RecordOutcome(RewardPlacements.OfflineEarningsX2, outcome);
            if (outcome == RewardedAdResult.Cancelled)
            {
                _rewardedDeclined++;
                _offlineState = OfflineRewardState.Declined;
                _revision++;
                return;
            }
            if (outcome != RewardedAdResult.Completed)
            {
                _offlineState = OfflineRewardState.PlatformError;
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
            _rewardedCompleted++;
            _revision++;
        }

        private bool CanInteractOffline()
        {
            return _started && !_disposed && !_rewardRequestActive && !_contractAdActive && !_ads.IsInFlight && PendingOffer != null;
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
