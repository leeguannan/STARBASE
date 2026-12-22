using System;
using System.Collections.Generic;

namespace Starbase.Data.Configuration
{
    public enum ContractCategory
    {
        SatelliteConstellation,
        StationResupply,
        SpaceTourism,
        DeepSpaceProbe
    }

    /// <summary>A commercial mission template from contracts.json.</summary>
    public sealed class ContractConfig
    {
        internal ContractConfig(string id, string name, string description, ContractCategory category,
            string unlockMilestoneId, int requiredRocketTier, bool requiresHumanRating, bool requiresCrew,
            double requiredPayloadTons, int requiredLaunchCount, double timeLimitSec,
            BigDouble rewardFunds, double rewardReputation, double rewardScience, bool introductoryOffer = false)
        {
            Id = id;
            Name = name;
            Description = description;
            Category = category;
            UnlockMilestoneId = unlockMilestoneId;
            RequiredRocketTier = requiredRocketTier;
            RequiresHumanRating = requiresHumanRating;
            RequiresCrew = requiresCrew;
            RequiredPayloadTons = requiredPayloadTons;
            RequiredLaunchCount = requiredLaunchCount;
            TimeLimitSec = timeLimitSec;
            RewardFunds = rewardFunds;
            RewardReputation = rewardReputation;
            RewardScience = rewardScience;
            IntroductoryOffer = introductoryOffer;
        }

        public string Id { get; private set; }
        public string Name { get; private set; }
        public string Description { get; private set; }
        public ContractCategory Category { get; private set; }
        public string UnlockMilestoneId { get; private set; }
        public int RequiredRocketTier { get; private set; }
        public bool RequiresHumanRating { get; private set; }
        public bool RequiresCrew { get; private set; }
        public double RequiredPayloadTons { get; private set; }
        public int RequiredLaunchCount { get; private set; }
        public double TimeLimitSec { get; private set; }
        public BigDouble RewardFunds { get; private set; }
        public double RewardReputation { get; private set; }
        public double RewardScience { get; private set; }
        /// <summary>Repeatable introductory work offered on progressive starport profiles from the opening.</summary>
        public bool IntroductoryOffer { get; private set; }

        internal static ContractConfig FromJson(JsonValue owner, string path)
        {
            ConfigFields.Object(owner, path);
            string id = ConfigFields.NonEmpty(ConfigFields.String(owner, "id", path), path + ".id");
            string name = ConfigFields.NonEmpty(ConfigFields.String(owner, "name", path), path + ".name");
            string description = ConfigFields.OptionalString(owner, "description", path, string.Empty);
            ContractCategory category = ReadCategory(
                ConfigFields.String(owner, "category", path), path + ".category");
            bool introductory = false;
            JsonValue introductoryValue = ConfigFields.Optional(owner, "introductoryOffer");
            if (introductoryValue != null)
            {
                try { introductory = introductoryValue.GetBoolean(); }
                catch (ConfigException exception) { throw new ConfigException(path + ".introductoryOffer: " + exception.Message, exception); }
            }
            string unlockId = introductory ? string.Empty : ConfigFields.NonEmpty(
                ConfigFields.String(owner, "unlockMilestoneId", path), path + ".unlockMilestoneId");
            int requiredTier = ConfigFields.AtLeast(
                ConfigFields.Int(owner, "requiredRocketTier", path), 1, path + ".requiredRocketTier");
            if (requiredTier > 5)
            {
                ConfigFields.Fail(path + ".requiredRocketTier", "must not exceed the five defined rocket tiers");
            }

            bool humanRating = ConfigFields.Bool(owner, "requiresHumanRating", path);
            bool crew = ConfigFields.Bool(owner, "requiresCrew", path);
            if (humanRating && !crew)
            {
                ConfigFields.Fail(path + ".requiresCrew", "must be true when human-rated crew service is required");
            }

            double payloadTons = ConfigFields.AtLeast(
                ConfigFields.Double(owner, "requiredPayloadTons", path), 0.0, path + ".requiredPayloadTons");
            int launchCount = ConfigFields.AtLeast(
                ConfigFields.Int(owner, "requiredLaunchCount", path), 1, path + ".requiredLaunchCount");
            double timeLimitSec = ConfigFields.GreaterThan(
                ConfigFields.Double(owner, "timeLimitSec", path), 0.0, path + ".timeLimitSec");
            BigDouble rewardFunds = ConfigFields.Positive(
                ConfigFields.Big(owner, "rewardFunds", path), path + ".rewardFunds");
            double rewardReputation = ConfigFields.AtLeast(
                ConfigFields.Double(owner, "rewardReputation", path), 0.0, path + ".rewardReputation");
            double rewardScience = ConfigFields.AtLeast(
                ConfigFields.Double(owner, "rewardScience", path), 0.0, path + ".rewardScience");
            return new ContractConfig(id, name, description, category, unlockId, requiredTier, humanRating, crew,
                payloadTons, launchCount, timeLimitSec, rewardFunds, rewardReputation, rewardScience, introductory);
        }

        private static ContractCategory ReadCategory(string raw, string path)
        {
            if (string.Equals(raw, "SATELLITE_CONSTELLATION", StringComparison.Ordinal))
            {
                return ContractCategory.SatelliteConstellation;
            }

            if (string.Equals(raw, "STATION_RESUPPLY", StringComparison.Ordinal))
            {
                return ContractCategory.StationResupply;
            }

            if (string.Equals(raw, "SPACE_TOURISM", StringComparison.Ordinal))
            {
                return ContractCategory.SpaceTourism;
            }

            if (string.Equals(raw, "DEEP_SPACE_PROBE", StringComparison.Ordinal))
            {
                return ContractCategory.DeepSpaceProbe;
            }

            ConfigFields.Fail(path, "must be SATELLITE_CONSTELLATION, STATION_RESUPPLY, SPACE_TOURISM or DEEP_SPACE_PROBE");
            return ContractCategory.SatelliteConstellation;
        }
    }

    /// <summary>Root DTO for contracts.json.</summary>
    public sealed class ContractTable
    {
        internal ContractTable(int schemaVersion, IReadOnlyList<ContractConfig> contracts)
        {
            SchemaVersion = schemaVersion;
            Contracts = contracts;
        }

        public int SchemaVersion { get; private set; }
        public IReadOnlyList<ContractConfig> Contracts { get; private set; }
    }
}
