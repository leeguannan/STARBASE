using System;

namespace Starbase.Data.Configuration
{
    /// <summary>Balance coefficients for assigned astronaut passives. All values come from pipeline.json.</summary>
    public sealed class CrewProgramRules
    {
        internal CrewProgramRules(JsonValue root)
        {
            const string p = "pipeline.json.crewProgram";
            JsonValue v = ConfigFields.Object(root, p);
            MaxAssignedSlots = ConfigFields.AtLeast(ConfigFields.Int(v, "maxAssignedSlots", p), 1, p + ".maxAssignedSlots");
            CommanderReliabilityBonusPerLevel = NonNegative(v, "commanderReliabilityBonusPerLevel", p);
            MaxCommanderReliabilityBonus = NonNegative(v, "maxCommanderReliabilityBonus", p);
            CommanderCrewedRevenueBonusPerLevel = NonNegative(v, "commanderCrewedRevenueBonusPerLevel", p);
            MaxCommanderCrewedRevenueBonus = NonNegative(v, "maxCommanderCrewedRevenueBonus", p);
            FlightManualToleranceBonusPerLevel = NonNegative(v, "flightManualToleranceBonusPerLevel", p);
            MaxFlightManualToleranceBonus = NonNegative(v, "maxFlightManualToleranceBonus", p);
            FlightManualRewardBonusPerLevel = NonNegative(v, "flightManualRewardBonusPerLevel", p);
            MaxFlightManualRewardBonus = NonNegative(v, "maxFlightManualRewardBonus", p);
            FlightRecoveryToleranceBonusPerLevel = NonNegative(v, "flightRecoveryToleranceBonusPerLevel", p);
            MaxFlightRecoveryToleranceBonus = NonNegative(v, "maxFlightRecoveryToleranceBonus", p);
            FlightRecoveryRewardBonusPerLevel = NonNegative(v, "flightRecoveryRewardBonusPerLevel", p);
            MaxFlightRecoveryRewardBonus = NonNegative(v, "maxFlightRecoveryRewardBonus", p);
            EngineerCycleSpeedBonusPerLevel = NonNegative(v, "engineerCycleSpeedBonusPerLevel", p);
            MaxEngineerCycleSpeedBonus = NonNegative(v, "maxEngineerCycleSpeedBonus", p);
        }

        public int MaxAssignedSlots { get; private set; }
        public double CommanderReliabilityBonusPerLevel { get; private set; }
        public double MaxCommanderReliabilityBonus { get; private set; }
        public double CommanderCrewedRevenueBonusPerLevel { get; private set; }
        public double MaxCommanderCrewedRevenueBonus { get; private set; }
        public double FlightManualToleranceBonusPerLevel { get; private set; }
        public double MaxFlightManualToleranceBonus { get; private set; }
        public double FlightManualRewardBonusPerLevel { get; private set; }
        public double MaxFlightManualRewardBonus { get; private set; }
        public double FlightRecoveryToleranceBonusPerLevel { get; private set; }
        public double MaxFlightRecoveryToleranceBonus { get; private set; }
        public double FlightRecoveryRewardBonusPerLevel { get; private set; }
        public double MaxFlightRecoveryRewardBonus { get; private set; }
        public double EngineerCycleSpeedBonusPerLevel { get; private set; }
        public double MaxEngineerCycleSpeedBonus { get; private set; }

        private static double NonNegative(JsonValue v, string name, string path)
        {
            return ConfigFields.AtLeast(ConfigFields.Double(v, name, path), 0.0, path + "." + name);
        }
    }

    public enum ContractProgressSource
    {
        OrbitalLaunch = 0,
        CrewedSuccess = 1,
        ManualFlight = 2,
        PrecisionRecovery = 3
    }

    /// <summary>Board capacity, rewarded-ad cooldown and launch payload envelopes.</summary>
    public sealed class ContractBoardRules
    {
        internal ContractBoardRules(JsonValue root)
        {
            const string p = "pipeline.json.contractBoard";
            JsonValue v = ConfigFields.Object(root, p);
            ActiveSlots = ConfigFields.AtLeast(ConfigFields.Int(v, "activeSlots", p), 1, p + ".activeSlots");
            AdRefreshCooldownSec = ConfigFields.GreaterThan(ConfigFields.Double(v, "adRefreshCooldownSec", p), 0.0, p + ".adRefreshCooldownSec");
            var capacities = ConfigFields.Array(ConfigFields.Required(v, "payloadCapacityTonsByTier", p), p + ".payloadCapacityTonsByTier");
            if (capacities.Count != 6) { ConfigFields.Fail(p + ".payloadCapacityTonsByTier", "must contain tiers 0 through 5"); }
            PayloadCapacityTonsByTier = new double[capacities.Count];
            for (int i = 0; i < capacities.Count; i++)
            {
                double tons = capacities[i].GetDouble();
                PayloadCapacityTonsByTier[i] = ConfigFields.AtLeast(tons, 0.0, p + ".payloadCapacityTonsByTier[" + i + "]");
            }
        }

        public int ActiveSlots { get; private set; }
        public double AdRefreshCooldownSec { get; private set; }
        public double[] PayloadCapacityTonsByTier { get; private set; }
    }
}
