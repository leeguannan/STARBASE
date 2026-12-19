#if WEIXINMINIGAME && !UNITY_EDITOR
using System;
using System.Collections.Generic;
using WeChatWASM;

namespace Starbase.Platform
{
    /// <summary>
    /// WeChat Mini Game host backed by the official Tuanjie/Unity transform SDK.
    /// This file is compiled only into the WeChat Mini Game player, never in the Editor or CI.
    /// </summary>
    public sealed class WeChatPlatformService : IPlatformService
    {
        private const int SdkReadyCode = 200;

        private enum AdPhase
        {
            Idle,
            Loading,
            Showing,
        }

        private sealed class RewardedAdSlot
        {
            public RewardedAdSlot(string placementId, WXRewardedVideoAd ad)
            {
                PlacementId = placementId;
                Ad = ad;
            }

            public string PlacementId { get; }
            public WXRewardedVideoAd Ad { get; }
            public AdPhase Phase { get; set; }
            public Action<bool> PendingCallback { get; set; }
        }

        private readonly Dictionary<string, RewardedAdSlot> _rewardedAds =
            new Dictionary<string, RewardedAdSlot>(StringComparer.Ordinal);
        private readonly List<Action> _readyCallbacks = new List<Action>();

        private bool _sdkRequested;
        private bool _sdkReady;
        private bool _lifecycleRegistered;
        private bool _shareMenuEnabled;

        public bool IsReady => _sdkReady;

        public event Action OnAppHide;
        public event Action OnAppShow;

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

        public void ShowRewardedVideoAd(string placementId, Action<bool> onComplete)
        {
            if (string.IsNullOrWhiteSpace(placementId))
            {
                onComplete?.Invoke(false);
                return;
            }

            if (!_rewardedAds.TryGetValue(placementId, out RewardedAdSlot slot))
            {
                try
                {
                    WXRewardedVideoAd ad = WX.CreateRewardedVideoAd(
                        new WXCreateRewardedVideoAdParam { adUnitId = placementId });
                    if (ad == null)
                    {
                        onComplete?.Invoke(false);
                        return;
                    }

                    slot = new RewardedAdSlot(placementId, ad);
                    slot.Ad.OnClose(result => HandleAdClosed(slot, result));
                    slot.Ad.OnError(error => HandleAdFailed(slot));
                    _rewardedAds.Add(placementId, slot);
                }
                catch (Exception error)
                {
                    UnityEngine.Debug.LogError(string.Concat(
                        "[WeChatPlatform] Unable to create rewarded ad for '", placementId, "': ",
                        error.Message));
                    onComplete?.Invoke(false);
                    return;
                }
            }

            if (slot.Phase != AdPhase.Idle)
            {
                onComplete?.Invoke(false);
                return;
            }

            slot.Phase = AdPhase.Loading;
            slot.PendingCallback = onComplete;

            try
            {
                // Load before every presentation: the SDK may invalidate a shown instance.
                slot.Ad.Load(
                    result => HandleAdLoaded(slot),
                    error => HandleAdFailed(slot));
            }
            catch (Exception error)
            {
                UnityEngine.Debug.LogError(string.Concat(
                    "[WeChatPlatform] Unable to load rewarded ad for '", placementId, "': ",
                    error.Message));
                FinishAd(slot, false);
            }
        }

        public void ShareGame(string title, string imageUrl, string query = "")
        {
            EnsureShareMenu();
            WX.ShareAppMessage(new ShareAppMessageOption
            {
                title = title ?? "",
                imageUrl = imageUrl ?? "",
                query = query ?? "",
            });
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

            WX.VibrateShort(new VibrateShortOption { type = type });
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
            EnsureShareMenu();

            Action[] callbacks = _readyCallbacks.ToArray();
            _readyCallbacks.Clear();
            for (int index = 0; index < callbacks.Length; index++)
            {
                callbacks[index]?.Invoke();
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
            WX.OnShow(result => OnAppShow?.Invoke());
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
                    error => FinishAd(slot, false));
            }
            catch (Exception error)
            {
                UnityEngine.Debug.LogError(string.Concat(
                    "[WeChatPlatform] Unable to show rewarded ad for '", slot.PlacementId, "': ",
                    error.Message));
                FinishAd(slot, false);
            }
        }

        private void HandleAdClosed(RewardedAdSlot slot, WXRewardedVideoAdOnCloseResponse result)
        {
            if (slot.Phase != AdPhase.Showing)
            {
                return;
            }

            FinishAd(slot, result != null && result.isEnded);
        }

        private void HandleAdFailed(RewardedAdSlot slot)
        {
            FinishAd(slot, false);
        }

        private static void FinishAd(RewardedAdSlot slot, bool granted)
        {
            if (slot.Phase == AdPhase.Idle)
            {
                return;
            }

            Action<bool> callback = slot.PendingCallback;
            slot.PendingCallback = null;
            slot.Phase = AdPhase.Idle;
            callback?.Invoke(granted);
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
