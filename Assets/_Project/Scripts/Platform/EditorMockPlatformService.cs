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
