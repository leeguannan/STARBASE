using System;
using System.Collections.Generic;

namespace Starbase.Platform
{
    /// <summary>
    /// The host boundary for storage, monetization, sharing, haptics and lifecycle.
    /// Gameplay and presentation depend on this contract, never on a vendor SDK.
    /// </summary>
    public interface IPlatformService
    {
        /// <summary>Initializes the host SDK and invokes <paramref name="onReady"/> when ready.</summary>
        void Initialize(Action onReady);

        /// <summary>Persists a UTF-16 string value in the platform's local key-value store.</summary>
        void SaveString(string key, string value);

        /// <summary>Reads a stored string, returning <paramref name="defaultValue"/> when absent.</summary>
        string LoadString(string key, string defaultValue = "");

        /// <summary>
        /// Shows a rewarded video. <paramref name="onComplete"/> receives true only when the
        /// reward should be granted; it is invoked once for every accepted request.
        /// </summary>
        void ShowRewardedVideoAd(string placementId, Action<bool> onComplete);

        /// <summary>
        /// Requests one voluntary rewarded video by placement key. The callback runs exactly once
        /// with a structured outcome; only <see cref="RewardedAdResult.Completed"/> grants a reward.
        /// Implementations never throw into gameplay code for missing units or SDK failures.
        /// </summary>
        void RequestRewardedAd(string placementKey, Action<RewardedAdResult> onComplete);

        /// <summary>Opens the platform share sheet for the current game session.</summary>
        void ShareGame(string title, string imageUrl, string query = "");

        /// <summary>Opens the platform share sheet with a structured record title and query.</summary>
        void ShareAppMessage(string title, string imageUrl, string query);

        /// <summary>Returns the cold-start / foreground launch attribution parsed from the host query.</summary>
        LaunchAttribution ReadLaunchAttribution();

        /// <summary>Optional asynchronous cloud persistence extension; null means local-only.</summary>
        ICloudSaveProvider CloudSave { get; }

        /// <summary>Plays a short haptic pulse. Unsupported devices ignore the request.</summary>
        void VibrateShort(HapticStyle style);

        /// <summary>Hints that the host may reclaim managed memory; rate-limit caller-side.</summary>
        void TriggerGC();

        /// <summary>Raised when the application moves to the background.</summary>
        event Action OnAppHide;

        /// <summary>Raised when the application returns to the foreground.</summary>
        event Action OnAppShow;
    }

    /// <summary>
    /// Optional host capability that binds rewarded placement keys to vendor ad unit IDs.
    /// The composition root supplies the mapping from the external monetization configuration;
    /// gameplay continues to address only the stable placement keys.
    /// </summary>
    public interface IRewardedPlacementConfigurator
    {
        void ConfigureAdUnits(IDictionary<string, string> placementToUnitId);
    }
}
