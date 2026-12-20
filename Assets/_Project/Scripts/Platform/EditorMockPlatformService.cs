#if UNITY_EDITOR
using System;
using UnityEngine;

namespace Starbase.Platform
{
    /// <summary>
    /// Editor-only platform used by Play Mode. Storage is real PlayerPrefs persistence;
    /// ads, sharing and haptics are deterministic local simulations.
    /// </summary>
    public sealed class EditorMockPlatformService : IPlatformService
    {
        public bool IsInitialized { get; private set; }
        public int TriggerGCCount { get; private set; }
        public int SaveCount { get; private set; }
        public string LastAdPlacementId { get; private set; } = "";
        public bool? LastRewardGranted { get; private set; }
        public string LastShareTitle { get; private set; } = "";
        public string LastShareImageUrl { get; private set; } = "";
        public string LastShareQuery { get; private set; } = "";
        public HapticStyle? LastHapticStyle { get; private set; }
        public string LastSharePlacement { get; private set; } = "";
        public int ShareCallCount { get; private set; }
        public int RewardedRequestCount { get; private set; }
        public RewardedAdResult? LastRewardedOutcome { get; private set; }
        public int HapticCount { get; private set; }
        public LaunchAttribution LaunchAttribution { get; set; } = LaunchAttribution.Empty;
        public ICloudSaveProvider CloudSave { get; set; }
        /// <summary>Test hook: queued outcomes consumed by successive RequestRewardedAd calls. Empty means Completed.</summary>
        public readonly System.Collections.Generic.Queue<RewardedAdResult> ScriptedAdOutcomes = new System.Collections.Generic.Queue<RewardedAdResult>();
        /// <summary>When true the mock throws from RequestRewardedAd to exercise defensive error mapping.</summary>
        public bool ThrowFromAdRequest { get; set; }

        public event Action OnAppHide;
        public event Action OnAppShow;

        public void Initialize(Action onReady)
        {
            IsInitialized = true;
            onReady?.Invoke();
        }

        public void SaveString(string key, string value)
        {
            if (string.IsNullOrEmpty(key))
            {
                throw new ArgumentException("Storage key must not be null or empty.", nameof(key));
            }

            PlayerPrefs.SetString(key, value ?? "");
            SaveCount++;
        }

        public string LoadString(string key, string defaultValue = "")
        {
            if (string.IsNullOrEmpty(key))
            {
                throw new ArgumentException("Storage key must not be null or empty.", nameof(key));
            }

            return PlayerPrefs.GetString(key, defaultValue ?? "");
        }

        public void ShowRewardedVideoAd(string placementId, Action<bool> onComplete)
        {
            bool granted = !string.IsNullOrWhiteSpace(placementId);
            LastAdPlacementId = placementId ?? "";
            LastRewardGranted = granted;
            Debug.Log(string.Concat(
                "[EditorMockPlatform] Rewarded video ", granted ? "completed" : "rejected",
                " for placement '", LastAdPlacementId, "'."));
            onComplete?.Invoke(granted);
        }

        public void RequestRewardedAd(string placementKey, Action<RewardedAdResult> onComplete)
        {
            RewardedRequestCount++;
            if (ThrowFromAdRequest) { throw new InvalidOperationException("Editor mock ad SDK fault injected."); }
            RewardedAdResult outcome = ScriptedAdOutcomes.Count > 0 ? ScriptedAdOutcomes.Dequeue() : RewardedAdResult.Completed;
            if (string.IsNullOrWhiteSpace(placementKey)) { outcome = RewardedAdResult.Unavailable; }
            LastAdPlacementId = placementKey ?? "";
            LastRewardGranted = outcome == RewardedAdResult.Completed;
            LastRewardedOutcome = outcome;
            if (outcome == RewardedAdResult.Cancelled || outcome == RewardedAdResult.LoadFailed || outcome == RewardedAdResult.Unavailable)
            {
                onComplete?.Invoke(outcome);
                return;
            }
            // Completed is delivered asynchronously on a later frame so Busy locks are observable.
            _pendingAdCompletion = onComplete;
            _pendingAdOutcome = outcome;
        }

        private Action<RewardedAdResult> _pendingAdCompletion;
        private RewardedAdResult _pendingAdOutcome;

        /// <summary>Drives the frame clock of the mock ad SDK. Call once per frame from the editor host.</summary>
        public void PumpEditorAds()
        {
            if (_pendingAdCompletion == null) { return; }
            Action<RewardedAdResult> callback = _pendingAdCompletion;
            _pendingAdCompletion = null;
            callback(_pendingAdOutcome);
        }

        public void ShareAppMessage(string title, string imageUrl, string query)
        {
            ShareCallCount++;
            LastSharePlacement = "record";
            LastShareTitle = title ?? "";
            LastShareImageUrl = imageUrl ?? "";
            LastShareQuery = query ?? "";
            PlayerPrefs.SetString("starbase.mock.lastShare", LastShareTitle + "|" + LastShareQuery);
        }

        public LaunchAttribution ReadLaunchAttribution()
        {
            return LaunchAttribution ?? LaunchAttribution.Empty;
        }

        public void ShareGame(string title, string imageUrl, string query = "")
        {
            LastShareTitle = title ?? "";
            LastShareImageUrl = imageUrl ?? "";
            LastShareQuery = query ?? "";
            Debug.Log(string.Concat(
                "[EditorMockPlatform] Share sheet simulated: ", LastShareTitle,
                " | ", LastShareImageUrl, " | ", LastShareQuery));
        }

        public void VibrateShort(HapticStyle style)
        {
            LastHapticStyle = style;
            HapticCount++;
            Debug.Log(string.Concat("[EditorMockPlatform] Haptic simulated: ", style.ToString(), "."));
        }

        public void TriggerGC()
        {
            TriggerGCCount++;
            Debug.Log(string.Concat("[EditorMockPlatform] GC hint #", TriggerGCCount.ToString(), "."));
        }

        /// <summary>Editor-only control used to exercise lifecycle-dependent game logic.</summary>
        public void SimulateAppHide()
        {
            Debug.Log("[EditorMockPlatform] App hide simulated.");
            OnAppHide?.Invoke();
        }

        /// <summary>Editor-only control used to exercise lifecycle-dependent game logic.</summary>
        public void SimulateAppShow()
        {
            Debug.Log("[EditorMockPlatform] App show simulated.");
            OnAppShow?.Invoke();
        }
    }
}
#endif
