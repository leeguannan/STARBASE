using System;
using System.Collections.Generic;

namespace Starbase.Data.Configuration
{
    public enum FacilityType
    {
        Vab,
        LaunchComplex,
        RecoveryFacility
    }

    public enum FacilityBenefitType
    {
        Additive,
        Multiplicative
    }

    /// <summary>Level upgrade curve for a facility cycle-time reduction.</summary>
    public sealed class SpeedUpgradeConfig
    {
        internal SpeedUpgradeConfig(double baseCycleTimeSec, double minimumCycleTimeSec, double reductionPerLevel,
            long baseUpgradeCost, double upgradeCostGrowthRate)
        {
            BaseCycleTimeSec = baseCycleTimeSec;
            MinimumCycleTimeSec = minimumCycleTimeSec;
            ReductionPerLevel = reductionPerLevel;
            BaseUpgradeCost = baseUpgradeCost;
            UpgradeCostGrowthRate = upgradeCostGrowthRate;
        }

        public double BaseCycleTimeSec { get; private set; }
        public double MinimumCycleTimeSec { get; private set; }
        public double ReductionPerLevel { get; private set; }
        public long BaseUpgradeCost { get; private set; }
        public double UpgradeCostGrowthRate { get; private set; }
    }

    /// <summary>
    /// Level benefit curve. ADDITIVE: BaseValue + PerLevel * (L - 1), optionally
    /// capped. MULTIPLICATIVE: BaseValue * PerLevel^(L - 1).
    /// </summary>
    public sealed class BenefitUpgradeConfig
    {
        internal BenefitUpgradeConfig(FacilityBenefitType benefitType, double baseValue, double perLevel, double? cap,
            long baseUpgradeCost, double upgradeCostGrowthRate)
        {
            BenefitType = benefitType;
            BaseValue = baseValue;
            PerLevel = perLevel;
            Cap = cap;
            BaseUpgradeCost = baseUpgradeCost;
            UpgradeCostGrowthRate = upgradeCostGrowthRate;
        }

        public FacilityBenefitType BenefitType { get; private set; }
        public double BaseValue { get; private set; }
        public double PerLevel { get; private set; }
        public double? Cap { get; private set; }
        public long BaseUpgradeCost { get; private set; }
        public double UpgradeCostGrowthRate { get; private set; }
    }

    /// <summary>Fixed-price expansion of parallel bays, pads or landing slots.</summary>
    public sealed class SlotUpgradeConfig
    {
        internal SlotUpgradeConfig(int addedSlots, int requiredFacilityLevel, long cost)
        {
            AddedSlots = addedSlots;
            RequiredFacilityLevel = requiredFacilityLevel;
            Cost = cost;
        }

        public int AddedSlots { get; private set; }
        public int RequiredFacilityLevel { get; private set; }
        public long Cost { get; private set; }
    }

    /// <summary>One of the three production facilities defined in facilities.json.</summary>
    public sealed class FacilityConfig
    {
        internal FacilityConfig(string id, string name, FacilityType facilityType, string unlockMilestoneId,
            int initialLevel, int maxLevel, int initialSlots, SpeedUpgradeConfig speed,
            BenefitUpgradeConfig benefit, IReadOnlyList<SlotUpgradeConfig> slotUpgrades)
        {
            Id = id;
            Name = name;
            FacilityType = facilityType;
            UnlockMilestoneId = unlockMilestoneId;
            InitialLevel = initialLevel;
            MaxLevel = maxLevel;
            InitialSlots = initialSlots;
            Speed = speed;
            Benefit = benefit;
            SlotUpgrades = slotUpgrades;
        }

        public string Id { get; private set; }
        public string Name { get; private set; }
        public FacilityType FacilityType { get; private set; }
        public string UnlockMilestoneId { get; private set; }
        public int InitialLevel { get; private set; }
        public int MaxLevel { get; private set; }
        public int InitialSlots { get; private set; }
        public SpeedUpgradeConfig Speed { get; private set; }
        public BenefitUpgradeConfig Benefit { get; private set; }
        public IReadOnlyList<SlotUpgradeConfig> SlotUpgrades { get; private set; }

        public int MaxSlots
        {
            get
            {
                int total = InitialSlots;
                for (int i = 0; i < SlotUpgrades.Count; i++)
                {
                    total += SlotUpgrades[i].AddedSlots;
                }

                return total;
            }
        }

        internal static FacilityConfig FromJson(JsonValue owner, string path)
        {
            ConfigFields.Object(owner, path);
            string id = ConfigFields.NonEmpty(ConfigFields.String(owner, "id", path), path + ".id");
            string name = ConfigFields.NonEmpty(ConfigFields.String(owner, "name", path), path + ".name");
            FacilityType type = ReadFacilityType(ConfigFields.String(owner, "facilityType", path),
                path + ".facilityType");
            string unlockId = ConfigFields.NonEmpty(
                ConfigFields.String(owner, "unlockMilestoneId", path), path + ".unlockMilestoneId");
            int initialLevel = ConfigFields.AtLeast(
                ConfigFields.Int(owner, "initialLevel", path), 1, path + ".initialLevel");
            int maxLevel = ConfigFields.AtLeast(
                ConfigFields.Int(owner, "maxLevel", path), initialLevel, path + ".maxLevel");
            int initialSlots = ConfigFields.AtLeast(
                ConfigFields.Int(owner, "initialSlots", path), 1, path + ".initialSlots");
            SpeedUpgradeConfig speed = ReadSpeed(ConfigFields.Required(owner, "speed", path), path + ".speed");
            BenefitUpgradeConfig benefit = ReadBenefit(ConfigFields.Required(owner, "benefit", path),
                path + ".benefit");
            IReadOnlyList<JsonValue> slotNodes = ConfigFields.Array(
                ConfigFields.Required(owner, "slotUpgrades", path), path + ".slotUpgrades");
            var slots = new SlotUpgradeConfig[slotNodes.Count];
            for (int i = 0; i < slotNodes.Count; i++)
            {
                slots[i] = ReadSlot(slotNodes[i], path + ".slotUpgrades[" + i + "]", initialLevel, maxLevel);
            }

            return new FacilityConfig(id, name, type, unlockId, initialLevel, maxLevel, initialSlots,
                speed, benefit, Array.AsReadOnly(slots));
        }

        private static SpeedUpgradeConfig ReadSpeed(JsonValue node, string path)
        {
            ConfigFields.Object(node, path);
            double baseCycle = ConfigFields.GreaterThan(
                ConfigFields.Double(node, "baseCycleTimeSec", path), 0.0, path + ".baseCycleTimeSec");
            double minCycle = ConfigFields.GreaterThan(
                ConfigFields.Double(node, "minCycleTimeSec", path), 0.0, path + ".minCycleTimeSec");
            if (minCycle > baseCycle)
            {
                ConfigFields.Fail(path + ".minCycleTimeSec", "must not exceed baseCycleTimeSec");
            }

            double reduction = ConfigFields.InRange(
                ConfigFields.Double(node, "reductionPerLevel", path), 0.000001, 1.0,
                path + ".reductionPerLevel");
            long cost = ConfigFields.AtLeast(
                ConfigFields.Long(node, "baseUpgradeCost", path), 1L, path + ".baseUpgradeCost");
            double growth = ConfigFields.AtLeast(
                ConfigFields.Double(node, "upgradeCostGrowthRate", path), 1.0, path + ".upgradeCostGrowthRate");
            return new SpeedUpgradeConfig(baseCycle, minCycle, reduction, cost, growth);
        }

        private static BenefitUpgradeConfig ReadBenefit(JsonValue node, string path)
        {
            ConfigFields.Object(node, path);
            FacilityBenefitType type = ReadBenefitType(ConfigFields.String(node, "benefitType", path),
                path + ".benefitType");
            double baseValue = ConfigFields.GreaterThan(
                ConfigFields.Double(node, "baseValue", path), 0.0, path + ".baseValue");
            double perLevel = ConfigFields.GreaterThan(
                ConfigFields.Double(node, "perLevel", path), 0.0, path + ".perLevel");
            if (type == FacilityBenefitType.Multiplicative && !(perLevel > 1.0))
            {
                ConfigFields.Fail(path + ".perLevel", "must be greater than 1 for MULTIPLICATIVE benefits");
            }

            double? cap = null;
            JsonValue capNode = ConfigFields.Optional(node, "cap");
            if (capNode != null)
            {
                double parsedCap;
                try
                {
                    parsedCap = capNode.GetDouble();
                }
                catch (ConfigException exception)
                {
                    throw new ConfigException(path + ".cap: " + exception.Message, exception);
                }

                if (double.IsNaN(parsedCap) || double.IsInfinity(parsedCap) || parsedCap < baseValue)
                {
                    ConfigFields.Fail(path + ".cap", "must be finite and at least baseValue");
                }

                cap = parsedCap;
            }

            long cost = ConfigFields.AtLeast(
                ConfigFields.Long(node, "baseUpgradeCost", path), 1L, path + ".baseUpgradeCost");
            double growth = ConfigFields.AtLeast(
                ConfigFields.Double(node, "upgradeCostGrowthRate", path), 1.0, path + ".upgradeCostGrowthRate");
            return new BenefitUpgradeConfig(type, baseValue, perLevel, cap, cost, growth);
        }

        private static SlotUpgradeConfig ReadSlot(JsonValue node, string path, int initialLevel, int maxLevel)
        {
            ConfigFields.Object(node, path);
            int added = ConfigFields.AtLeast(
                ConfigFields.Int(node, "addedSlots", path), 1, path + ".addedSlots");
            int requiredLevel = ConfigFields.AtLeast(
                ConfigFields.Int(node, "requiredFacilityLevel", path), initialLevel, path + ".requiredFacilityLevel");
            if (requiredLevel > maxLevel)
            {
                ConfigFields.Fail(path + ".requiredFacilityLevel", "must not exceed maxLevel");
            }

            long cost = ConfigFields.AtLeast(ConfigFields.Long(node, "cost", path), 1L, path + ".cost");
            return new SlotUpgradeConfig(added, requiredLevel, cost);
        }

        private static FacilityType ReadFacilityType(string raw, string path)
        {
            if (string.Equals(raw, "VAB", StringComparison.Ordinal))
            {
                return FacilityType.Vab;
            }

            if (string.Equals(raw, "LAUNCH_COMPLEX", StringComparison.Ordinal))
            {
                return FacilityType.LaunchComplex;
            }

            if (string.Equals(raw, "RECOVERY_FACILITY", StringComparison.Ordinal))
            {
                return FacilityType.RecoveryFacility;
            }

            ConfigFields.Fail(path, "must be VAB, LAUNCH_COMPLEX or RECOVERY_FACILITY");
            return FacilityType.Vab;
        }

        private static FacilityBenefitType ReadBenefitType(string raw, string path)
        {
            if (string.Equals(raw, "ADDITIVE", StringComparison.Ordinal))
            {
                return FacilityBenefitType.Additive;
            }

            if (string.Equals(raw, "MULTIPLICATIVE", StringComparison.Ordinal))
            {
                return FacilityBenefitType.Multiplicative;
            }

            ConfigFields.Fail(path, "must be ADDITIVE or MULTIPLICATIVE");
            return FacilityBenefitType.Additive;
        }
    }

    /// <summary>Root DTO for facilities.json.</summary>
    public sealed class FacilityTable
    {
        internal FacilityTable(int schemaVersion, IReadOnlyList<FacilityConfig> facilities)
        {
            SchemaVersion = schemaVersion;
            Facilities = facilities;
        }

        public int SchemaVersion { get; private set; }
        public IReadOnlyList<FacilityConfig> Facilities { get; private set; }
    }
}
