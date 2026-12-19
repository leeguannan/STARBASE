using System;
using System.Collections.Generic;
using System.Globalization;

namespace Starbase.Data.Configuration
{
    /// <summary>One rocket generation from rockets.json (Tier 1 through Tier 5).</summary>
    public sealed class RocketConfig
    {
        internal RocketConfig(int tier, string id, string name, string displayName, string unlockMilestoneId, long unlockScienceCost,
            long baseValue, double baseAltitudeKm, double baseReliability, bool supportsRecovery, bool supportsCrew,
            double defaultBuildTimeSec, double defaultLaunchTimeSec)
        {
            Tier = tier;
            Id = id;
            Name = name;
            DisplayName = displayName;
            UnlockMilestoneId = unlockMilestoneId;
            UnlockScienceCost = unlockScienceCost;
            BaseValue = baseValue;
            BaseAltitudeKm = baseAltitudeKm;
            BaseReliability = baseReliability;
            SupportsRecovery = supportsRecovery;
            SupportsCrew = supportsCrew;
            DefaultBuildTimeSec = defaultBuildTimeSec;
            DefaultLaunchTimeSec = defaultLaunchTimeSec;
        }

        public int Tier { get; private set; }
        public string Id { get; private set; }
        public string Name { get; private set; }
        /// <summary>ASCII name for the SDF telemetry font; the canonical Name remains untouched.</summary>
        public string DisplayName { get; private set; }
        public string UnlockMilestoneId { get; private set; }
        public long UnlockScienceCost { get; private set; }
        public long BaseValue { get; private set; }
        public double BaseAltitudeKm { get; private set; }
        public double BaseReliability { get; private set; }
        public bool SupportsRecovery { get; private set; }
        public bool SupportsCrew { get; private set; }
        public double DefaultBuildTimeSec { get; private set; }
        public double DefaultLaunchTimeSec { get; private set; }

        internal static RocketConfig FromJson(JsonValue owner, string path)
        {
            ConfigFields.Object(owner, path);
            string id = ConfigFields.NonEmpty(ConfigFields.String(owner, "id", path), path + ".id");
            string name = ConfigFields.NonEmpty(ConfigFields.String(owner, "name", path), path + ".name");
            JsonValue displayValue = ConfigFields.Optional(owner, "displayName");
            string displayName = displayValue == null ? name : ConfigFields.NonEmpty(displayValue.GetString(), path + ".displayName");
            string unlockMilestoneId = ConfigFields.NonEmpty(
                ConfigFields.String(owner, "unlockMilestoneId", path), path + ".unlockMilestoneId");
            int tier = ReadTier(owner, id, path);
            long unlockScienceCost = ConfigFields.AtLeast(
                ConfigFields.Long(owner, "unlockScienceCost", path), 0L, path + ".unlockScienceCost");
            long baseValue = ConfigFields.AtLeast(
                ConfigFields.Long(owner, "baseValue", path), 1L, path + ".baseValue");
            double baseAltitudeKm = ConfigFields.GreaterThan(
                ConfigFields.Double(owner, "baseAltitudeKm", path), 0.0, path + ".baseAltitudeKm");
            double baseReliability = ConfigFields.InRange(
                ConfigFields.Double(owner, "baseReliability", path), 0.0, 1.0, path + ".baseReliability");
            bool supportsRecovery = ConfigFields.Bool(owner, "supportsRecovery", path);
            bool supportsCrew = ConfigFields.Bool(owner, "supportsCrew", path);
            double buildSec = ConfigFields.GreaterThan(
                ConfigFields.Double(owner, "defaultBuildTimeSec", path), 0.0, path + ".defaultBuildTimeSec");
            double launchSec = ConfigFields.GreaterThan(
                ConfigFields.Double(owner, "defaultLaunchTimeSec", path), 0.0, path + ".defaultLaunchTimeSec");
            return new RocketConfig(tier, id, name, displayName, unlockMilestoneId, unlockScienceCost, baseValue,
                baseAltitudeKm, baseReliability, supportsRecovery, supportsCrew, buildSec, launchSec);
        }

        private static int ReadTier(JsonValue owner, string id, string path)
        {
            JsonValue tierValue = ConfigFields.Optional(owner, "tier");
            int tier;
            if (tierValue != null)
            {
                try
                {
                    tier = tierValue.GetInt32();
                }
                catch (ConfigException exception)
                {
                    throw new ConfigException(path + ".tier: " + exception.Message, exception);
                }
            }
            else if (!TryInferTier(id, out tier))
            {
                ConfigFields.Fail(path + ".tier", "is required when it cannot be inferred from id 'tier_<n>_...'");
            }

            return ConfigFields.AtLeast(tier, 1, path + ".tier");
        }

        private static bool TryInferTier(string id, out int tier)
        {
            tier = 0;
            if (!id.StartsWith("tier_", StringComparison.Ordinal))
            {
                return false;
            }

            int cursor = 5;
            int value = 0;
            bool hasDigit = false;
            while (cursor < id.Length && id[cursor] >= '0' && id[cursor] <= '9')
            {
                hasDigit = true;
                if (value > 1000000)
                {
                    return false;
                }

                value = value * 10 + (id[cursor] - '0');
                cursor++;
            }

            if (!hasDigit || cursor >= id.Length || id[cursor] != '_')
            {
                return false;
            }

            tier = value;
            return true;
        }

        public override string ToString()
        {
            return "Tier " + Tier.ToString(CultureInfo.InvariantCulture) + " " + Id;
        }
    }

    /// <summary>Root DTO for rockets.json.</summary>
    public sealed class RocketTable
    {
        internal RocketTable(int schemaVersion, IReadOnlyList<RocketConfig> tiers)
        {
            SchemaVersion = schemaVersion;
            Tiers = tiers;
        }

        public int SchemaVersion { get; private set; }
        public IReadOnlyList<RocketConfig> Tiers { get; private set; }
    }
}
