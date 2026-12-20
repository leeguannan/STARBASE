using System;
using Starbase.Platform;

namespace Starbase.Gameplay
{
    /// <summary>
    /// Single owner of the global rewarded-video in-flight lock. One request may be outstanding
    /// across all four placements; repeated taps resolve immediately to Busy without touching
    /// the SDK or granting anything. Every accepted request settles exactly once.
    /// </summary>
    public sealed class RewardedAdCoordinator
    {
        private readonly IPlatformService _platform;
        private bool _inFlight;
        private string _activePlacement = "";
        private Action<RewardedAdResult> _onSettled;

        public RewardedAdCoordinator(IPlatformService platform)
        {
            _platform = platform ?? throw new ArgumentNullException(nameof(platform));
        }

        public bool IsInFlight => _inFlight;
        public string ActivePlacement => _activePlacement;
        public int SdkRequestCount { get; private set; }

        /// <summary>
        /// Attempts to start a rewarded request. Returns false (and reports Busy/Unavailable or a
        /// synchronous failure through <paramref name="immediateResult"/>) without invoking the SDK
        /// when the request cannot be accepted.
        /// </summary>
        public bool TryRequest(string placement, Action<RewardedAdResult> onSettled, out RewardedAdResult immediateResult)
        {
            immediateResult = RewardedAdResult.Busy;
            if (onSettled == null) { throw new ArgumentNullException(nameof(onSettled)); }
            if (string.IsNullOrEmpty(placement))
            {
                immediateResult = RewardedAdResult.Unavailable;
                onSettled(immediateResult);
                return false;
            }
            if (_inFlight)
            {
                immediateResult = RewardedAdResult.Busy;
                onSettled(immediateResult);
                return false;
            }

            _inFlight = true;
            _activePlacement = placement;
            _onSettled = onSettled;
            SdkRequestCount++;
            bool settledSynchronously = false;
            try
            {
                _platform.RequestRewardedAd(placement, HandleSettled);
            }
            catch (Exception)
            {
                if (_inFlight) { HandleSettled(RewardedAdResult.LoadFailed); }
            }
            settledSynchronously = !_inFlight && _onSettled == null;
            if (settledSynchronously)
            {
                immediateResult = _lastOutcome;
                return _lastOutcome == RewardedAdResult.Completed;
            }
            immediateResult = RewardedAdResult.Completed;
            return true;
        }

        private RewardedAdResult _lastOutcome;

        private void HandleSettled(RewardedAdResult outcome)
        {
            if (!_inFlight) { return; }
            Action<RewardedAdResult> callback = _onSettled;
            _onSettled = null;
            _inFlight = false;
            _lastOutcome = outcome;
            _activePlacement = "";
            callback(outcome);
        }
    }
}
