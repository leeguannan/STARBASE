using System;
using System.Collections.Generic;

namespace Starbase.Data.Configuration
{
    /// <summary>Voluntary rewarded placement identifiers. Every placement is opt-in; none is required to progress.</summary>
    public static class RewardPlacements
    {
        public const string OfflineEarningsX2 = "offline_earnings_x2";
        public const string FacilityOverclock15m = "facility_overclock_15m";
        public const string FlightRewardX2 = "flight_reward_x2";
        public const string ContractRefresh = "contract_refresh";

        public static readonly string[] All =
        {
            OfflineEarningsX2,
            FacilityOverclock15m,
            FlightRewardX2,
            ContractRefresh,
        };
    }

    /// <summary>Base-wide overclock rules applied to the three production facilities.</summary>
    public sealed class OverclockConfig
    {
        internal OverclockConfig(double durationSec, double stackCapSec, double speedMultiplier)
        {
            DurationSec = durationSec;
            StackCapSec = stackCapSec;
            SpeedMultiplier = speedMultiplier;
        }

        public double DurationSec { get; private set; }
        public double StackCapSec { get; private set; }
        public double SpeedMultiplier { get; private set; }
    }

    /// <summary>
    /// Data-driven rules for voluntary IAA monetization and sharing. Ad unit identifiers are
    /// configuration only; an empty identifier maps to a graceful Unavailable result.
    /// </summary>
    public sealed class MonetizationConfig
    {
        private readonly Dictionary<string, string> _adUnitIds;

        internal MonetizationConfig(
            OverclockConfig overclock,
            double flightRewardBonusMultiplier,
            double contractRefreshFallbackSec,
            int maxInviteSourceLength,
            double maxShareRecordKm,
            string shareTitle,
            string ageRatingLabel,
            IDictionary<string, string> adUnitIds)
        {
            Overclock = overclock;
            FlightRewardBonusMultiplier = flightRewardBonusMultiplier;
            ContractRefreshFallbackSec = contractRefreshFallbackSec;
            MaxInviteSourceLength = maxInviteSourceLength;
            MaxShareRecordKm = maxShareRecordKm;
            ShareTitle = shareTitle;
            AgeRatingLabel = ageRatingLabel;
            _adUnitIds = new Dictionary<string, string>(adUnitIds, StringComparer.Ordinal);
        }

        public OverclockConfig Overclock { get; private set; }
        public double FlightRewardBonusMultiplier { get; private set; }
        public double ContractRefreshFallbackSec { get; private set; }
        public int MaxInviteSourceLength { get; private set; }
        public double MaxShareRecordKm { get; private set; }
        public string ShareTitle { get; private set; }
        public string AgeRatingLabel { get; private set; }

        /// <summary>Returns the configured ad unit id, or an empty string when the placement is not configured.</summary>
        public string AdUnitId(string placement)
        {
            string value;
            return placement != null && _adUnitIds.TryGetValue(placement, out value) && value != null ? value.Trim() : "";
        }

        internal static MonetizationConfig FromJson(JsonValue root)
        {
            const string Path = "pipeline.json.monetization";
            JsonValue overclock = ConfigFields.Object(ConfigFields.Required(root, "overclock", Path), Path + ".overclock");
            string overclockPath = Path + ".overclock";
            double duration = ConfigFields.GreaterThan(
                ConfigFields.Double(overclock, "durationSec", overclockPath), 0.0, overclockPath + ".durationSec");
            double stackCap = ConfigFields.AtLeast(
                ConfigFields.Double(overclock, "stackCapSec", overclockPath), duration, overclockPath + ".stackCapSec");
            double speed = ConfigFields.GreaterThan(
                ConfigFields.Double(overclock, "speedMultiplier", overclockPath), 1.0, overclockPath + ".speedMultiplier");
            if (speed > 10.0) { ConfigFields.Fail(overclockPath + ".speedMultiplier", "must not exceed 10.0"); }

            double flightBonus = ConfigFields.InRange(
                ConfigFields.Double(root, "flightRewardBonusMultiplier", Path), 1.0, 10.0, Path + ".flightRewardBonusMultiplier");
            double fallback = ConfigFields.AtLeast(
                ConfigFields.Double(root, "contractRefreshFallbackSec", Path), 0.0, Path + ".contractRefreshFallbackSec");
            int maxInvite = ConfigFields.AtLeast(
                ConfigFields.Int(root, "maxInviteSourceLength", Path), 0, Path + ".maxInviteSourceLength");
            double maxShareKm = ConfigFields.AtLeast(
                ConfigFields.Double(root, "maxShareRecordKm", Path), 1.0, Path + ".maxShareRecordKm");
            string shareTitle = ConfigFields.NonEmpty(ConfigFields.String(root, "shareTitle", Path), Path + ".shareTitle");
            string ageRating = ConfigFields.NonEmpty(ConfigFields.String(root, "ageRatingLabel", Path), Path + ".ageRatingLabel");

            JsonValue adUnits = ConfigFields.Object(ConfigFields.Required(root, "adUnitIds", Path), Path + ".adUnitIds");
            var units = new Dictionary<string, string>(StringComparer.Ordinal);
            for (int i = 0; i < RewardPlacements.All.Length; i++)
            {
                string placement = RewardPlacements.All[i];
                JsonValue node = ConfigFields.Required(adUnits, placement, Path + ".adUnitIds");
                if (node == null || node.Kind != JsonValueKind.String)
                {
                    ConfigFields.Fail(Path + ".adUnitIds." + placement, "must be a string");
                }
                units[placement] = node.GetString().Trim();
            }

            return new MonetizationConfig(
                new OverclockConfig(duration, stackCap, speed),
                flightBonus, fallback, maxInvite, maxShareKm, shareTitle, ageRating, units);
        }
    }
}
