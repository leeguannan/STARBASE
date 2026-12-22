#if (UNITY_WEIXINMINIGAME || UNITY_WEBGL || WEIXINMINIGAME) && !UNITY_EDITOR
using System;
using System.Collections.Generic;
using WeChatWASM;

namespace Starbase.Platform
{
    /// <summary>
    /// WeChat Mini Game host backed by the official Tuanjie/Unity transform SDK.
    /// This file is compiled only into the WeChat Mini Game player, never in the Editor or CI.
    /// All vendor failures are mapped to structured results and never thrown into gameplay code.
    /// </summary>
    public sealed class WeChatPlatformService : IPlatformService, IRewardedPlacementConfigurator
    {
        private const int SdkReadyCode = 200;
        private const int DefaultShareQueryLength = 256;

        private enum AdPhase
        {
            Idle,
            Loading,
            Showing,
        }

        private sealed class RewardedAdSlot
        {
            public RewardedAdSlot(string unitId, WXRewardedVideoAd ad)
            {
                UnitId = unitId;
                Ad = ad;
            }

            public string UnitId { get; }
            public WXRewardedVideoAd Ad { get; }
            public AdPhase Phase { get; set; }
            public Action<RewardedAdResult> PendingCallback { get; set; }
        }

        private readonly Dictionary<string, RewardedAdSlot> _rewardedAds =
            new Dictionary<string, RewardedAdSlot>(StringComparer.Ordinal);
        private readonly Dictionary<string, string> _adUnits =
            new Dictionary<string, string>(StringComparer.Ordinal);
        private readonly List<Action> _readyCallbacks = new List<Action>();

        private bool _sdkRequested;
        private bool _sdkReady;
        private bool _gameStartReported;
        private bool _lifecycleRegistered;
        private bool _shareMenuEnabled;
        private bool _passiveShareRegistered;
        private LaunchAttribution _launchAttribution = LaunchAttribution.Empty;
        private string _lastShareTitle = "";
        private string _lastShareImageUrl = "";
        private string _lastShareQuery = "";

        public bool IsReady => _sdkReady;

        public LaunchAttribution LaunchAttribution => _launchAttribution ?? LaunchAttribution.Empty;

        /// <summary>Optional cloud provider injected by the host when a real cloud environment exists.</summary>
        public ICloudSaveProvider CloudSave { get; set; }

        public event Action OnAppHide;
        public event Action OnAppShow;

        /// <summary>Maps the four voluntary placement keys to WeChat ad unit ids. Empty ids stay unavailable.</summary>
        public void ConfigureAdUnits(IDictionary<string, string> placementToUnitId)
        {
            _adUnits.Clear();
            if (placementToUnitId == null) { return; }
            foreach (KeyValuePair<string, string> pair in placementToUnitId)
            {
                if (string.IsNullOrEmpty(pair.Key)) { continue; }
                string unit = pair.Value == null ? "" : pair.Value.Trim();
                if (unit.Length > 0) { _adUnits[pair.Key] = unit; }
            }
        }

        public void Initialize(Action onReady)
        {
            if (_sdkReady)
            {
                onReady?.Invoke();
                return;
            }

            if (onReady != null)
            {
                _readyCallbacks.Add(onReady);
            }

            if (_sdkRequested)
            {
                return;
            }

            _sdkRequested = true;
            RegisterLifecycle();
            WX.InitSDK(HandleSdkInitialized);
        }

        public void SaveString(string key, string value)
        {
            ValidateKey(key);
            WX.StorageSetStringSync(key, value ?? "");
        }

        public string LoadString(string key, string defaultValue = "")
        {
            ValidateKey(key);
            string fallback = defaultValue ?? "";
            string stored = WX.StorageGetStringSync(key, fallback);
            return stored ?? fallback;
        }

        public void RequestRewardedAd(string placementKey, Action<RewardedAdResult> onComplete)
        {
            if (string.IsNullOrEmpty(placementKey) || !_adUnits.TryGetValue(placementKey, out string unitId) || string.IsNullOrWhiteSpace(unitId))
            {
                onComplete?.Invoke(RewardedAdResult.Unavailable);
                return;
            }
            ShowRewardedUnit(unitId, onComplete);
        }

        /// <summary>Legacy entry point: the argument is interpreted as a raw WeChat ad unit id.</summary>
        public void ShowRewardedVideoAd(string placementId, Action<bool> onComplete)
        {
            if (string.IsNullOrWhiteSpace(placementId))
            {
                onComplete?.Invoke(false);
                return;
            }
            ShowRewardedUnit(placementId, result => onComplete?.Invoke(result == RewardedAdResult.Completed));
        }

        private void ShowRewardedUnit(string unitId, Action<RewardedAdResult> onComplete)
        {
            try
            {
                if (!_rewardedAds.TryGetValue(unitId, out RewardedAdSlot slot))
                {
                    WXRewardedVideoAd ad = WX.CreateRewardedVideoAd(
                        new WXCreateRewardedVideoAdParam { adUnitId = unitId });
                    if (ad == null)
                    {
                        onComplete?.Invoke(RewardedAdResult.LoadFailed);
                        return;
                    }

                    slot = new RewardedAdSlot(unitId, ad);
                    slot.Ad.OnClose(result => HandleAdClosed(slot, result));
                    slot.Ad.OnError(error => HandleAdFailed(slot));
                    _rewardedAds.Add(unitId, slot);
                }

                if (slot.Phase != AdPhase.Idle)
                {
                    onComplete?.Invoke(RewardedAdResult.Busy);
                    return;
                }

                slot.Phase = AdPhase.Loading;
                slot.PendingCallback = onComplete;

                // Load before every presentation: the SDK may invalidate a shown instance.
                slot.Ad.Load(
                    result => HandleAdLoaded(slot),
                    error => HandleAdFailed(slot));
            }
            catch (Exception error)
            {
                UnityEngine.Debug.LogError(string.Concat(
                    "[WeChatPlatform] Unable to request rewarded ad '", unitId, "': ", error.Message));
                if (_rewardedAds.TryGetValue(unitId, out RewardedAdSlot existing) && existing.Phase != AdPhase.Idle)
                {
                    FinishAd(existing, RewardedAdResult.LoadFailed);
                }
                else
                {
                    onComplete?.Invoke(RewardedAdResult.LoadFailed);
                }
            }
        }

        public void ShareAppMessage(string title, string imageUrl, string query)
        {
            _lastShareTitle = title ?? "";
            _lastShareImageUrl = imageUrl ?? "";
            _lastShareQuery = query ?? "";
            if (_lastShareQuery.Length > DefaultShareQueryLength) { _lastShareQuery = _lastShareQuery.Substring(0, DefaultShareQueryLength); }
            EnsureShareMenu();
            try
            {
                WX.ShareAppMessage(new ShareAppMessageOption
                {
                    title = _lastShareTitle,
                    imageUrl = _lastShareImageUrl,
                    query = _lastShareQuery,
                });
            }
            catch (Exception error)
            {
                UnityEngine.Debug.LogWarning(string.Concat("[WeChatPlatform] Share sheet unavailable: ", error.Message));
            }
        }

        public void ShareGame(string title, string imageUrl, string query = "")
        {
            ShareAppMessage(title, imageUrl, query);
        }

        public LaunchAttribution ReadLaunchAttribution()
        {
            return _launchAttribution ?? LaunchAttribution.Empty;
        }

        public void VibrateShort(HapticStyle style)
        {
            string type;
            switch (style)
            {
                case HapticStyle.Light:
                    type = "light";
                    break;
                case HapticStyle.Heavy:
                    type = "heavy";
                    break;
                default:
                    type = "medium";
                    break;
            }

            try
            {
                WX.VibrateShort(new VibrateShortOption { type = type });
            }
            catch (Exception error)
            {
                UnityEngine.Debug.LogWarning(string.Concat("[WeChatPlatform] Haptic unavailable: ", error.Message));
            }
        }

        public void TriggerGC()
        {
            WX.TriggerGC();
        }

        private void HandleSdkInitialized(int code)
        {
            _sdkRequested = false;
            if (code != SdkReadyCode)
            {
                UnityEngine.Debug.LogError(string.Concat(
                    "[WeChatPlatform] WX.InitSDK failed with code ", code.ToString(), "."));
                return;
            }

            _sdkReady = true;
            ReportGameStartOnce();
            EnsureShareMenu();
            RegisterPassiveShare();
            RefreshLaunchAttribution();

            Action[] callbacks = _readyCallbacks.ToArray();
            _readyCallbacks.Clear();
            for (int index = 0; index < callbacks.Length; index++)
            {
                callbacks[index]?.Invoke();
            }
        }

        /// <summary>
        /// Reports one successful launch through the official SDK. Telemetry is optional:
        /// an older host or a transient reporting failure must not block gameplay readiness.
        /// </summary>
        private void ReportGameStartOnce()
        {
            if (_gameStartReported)
            {
                return;
            }

            _gameStartReported = true;
            try
            {
                WX.ReportGameStart();
            }
            catch (Exception error)
            {
                UnityEngine.Debug.LogWarning(string.Concat("[WeChatPlatform] Game-start report skipped: ", error.Message));
            }
        }

        private void RegisterLifecycle()
        {
            if (_lifecycleRegistered)
            {
                return;
            }

            _lifecycleRegistered = true;
            WX.OnHide(result => OnAppHide?.Invoke());
            WX.OnShow(result =>
            {
                RefreshLaunchAttribution();
                OnAppShow?.Invoke();
            });
        }

        private void RefreshLaunchAttribution()
        {
            try
            {
                LaunchOptionsGame options = WX.GetLaunchOptionsSync();
                if (options != null && options.query != null)
                {
                    LaunchAttribution parsed = LaunchAttribution.Parse(options.query);
                    if (!ReferenceEquals(parsed, LaunchAttribution.Empty)) { _launchAttribution = parsed; }
                }
            }
            catch (Exception error)
            {
                UnityEngine.Debug.LogWarning(string.Concat("[WeChatPlatform] Launch query unavailable: ", error.Message));
            }
        }

        private void RegisterPassiveShare()
        {
            if (_passiveShareRegistered) { return; }
            try
            {
                WX.OnShareAppMessage(new WXShareAppMessageParam
                {
                    title = _lastShareTitle.Length > 0 ? _lastShareTitle : "STARBASE",
                    imageUrl = _lastShareImageUrl,
                    query = _lastShareQuery,
                }, callback =>
                {
                    if (callback == null) { return; }
                    callback(new WXShareAppMessageParam
                    {
                        title = _lastShareTitle.Length > 0 ? _lastShareTitle : "STARBASE",
                        imageUrl = _lastShareImageUrl,
                        query = _lastShareQuery,
                    });
                });
                _passiveShareRegistered = true;
            }
            catch (Exception error)
            {
                UnityEngine.Debug.LogWarning(string.Concat("[WeChatPlatform] Passive share hook deferred: ", error.Message));
            }
        }

        private void EnsureShareMenu()
        {
            if (_shareMenuEnabled)
            {
                return;
            }

            try
            {
                WX.ShowShareMenu(new ShowShareMenuOption
                {
                    menus = new[] { "shareAppMessage", "shareTimeline" },
                });
                _shareMenuEnabled = true;
            }
            catch (Exception error)
            {
                UnityEngine.Debug.LogWarning(string.Concat(
                    "[WeChatPlatform] Share menu setup deferred: ", error.Message));
            }
        }

        private void HandleAdLoaded(RewardedAdSlot slot)
        {
            if (slot.Phase != AdPhase.Loading)
            {
                return;
            }

            slot.Phase = AdPhase.Showing;
            try
            {
                slot.Ad.Show(
                    result => { },
                    error => FinishAd(slot, RewardedAdResult.LoadFailed));
            }
            catch (Exception error)
            {
                UnityEngine.Debug.LogError(string.Concat(
                    "[WeChatPlatform] Unable to show rewarded ad '", slot.UnitId, "': ", error.Message));
                FinishAd(slot, RewardedAdResult.LoadFailed);
            }
        }

        private void HandleAdClosed(RewardedAdSlot slot, WXRewardedVideoAdOnCloseResponse result)
        {
            if (slot.Phase != AdPhase.Showing)
            {
                return;
            }

            bool ended = result != null && result.isEnded;
            FinishAd(slot, ended ? RewardedAdResult.Completed : RewardedAdResult.Cancelled);
        }

        private void HandleAdFailed(RewardedAdSlot slot)
        {
            if (slot.Phase == AdPhase.Idle)
            {
                return;
            }
            FinishAd(slot, RewardedAdResult.LoadFailed);
        }

        private static void FinishAd(RewardedAdSlot slot, RewardedAdResult outcome)
        {
            if (slot.Phase == AdPhase.Idle)
            {
                return;
            }

            Action<RewardedAdResult> callback = slot.PendingCallback;
            slot.PendingCallback = null;
            slot.Phase = AdPhase.Idle;
            callback?.Invoke(outcome);
        }

        private static void ValidateKey(string key)
        {
            if (string.IsNullOrEmpty(key))
            {
                throw new ArgumentException("Storage key must not be null or empty.", nameof(key));
            }
        }
    }
}
#endif
