using System;
using System.Collections.Generic;

namespace Starbase.Data.Configuration
{
    public enum AstronautRole
    {
        Commander,
        FlightSpecialist,
        PayloadScientist,
        SpaceEngineer
    }

    /// <summary>Recruitment and training template for one astronaut class.</summary>
    public sealed class AstronautConfig
    {
        internal AstronautConfig(string id, string name, string description, AstronautRole role,
            string unlockMilestoneId, bool requiresHumanRating, int maxLevel,
            double baseOverloadTolerance, double overloadTolerancePerLevel,
            double baseControlPrecision, double controlPrecisionPerLevel,
            double baseScienceBonusPercent, double scienceBonusPerLevelPercent,
            BigDouble recruitCostFunds, BigDouble baseTrainingCostFunds, double trainingCostGrowthRate,
            double baseTrainingScienceCost, double trainingScienceCostGrowthRate)
        {
            Id = id;
            Name = name;
            Description = description;
            Role = role;
            UnlockMilestoneId = unlockMilestoneId;
            RequiresHumanRating = requiresHumanRating;
            MaxLevel = maxLevel;
            BaseOverloadTolerance = baseOverloadTolerance;
            OverloadTolerancePerLevel = overloadTolerancePerLevel;
            BaseControlPrecision = baseControlPrecision;
            ControlPrecisionPerLevel = controlPrecisionPerLevel;
            BaseScienceBonusPercent = baseScienceBonusPercent;
            ScienceBonusPerLevelPercent = scienceBonusPerLevelPercent;
            RecruitCostFunds = recruitCostFunds;
            BaseTrainingCostFunds = baseTrainingCostFunds;
            TrainingCostGrowthRate = trainingCostGrowthRate;
            BaseTrainingScienceCost = baseTrainingScienceCost;
            TrainingScienceCostGrowthRate = trainingScienceCostGrowthRate;
        }

        public string Id { get; private set; }
        public string Name { get; private set; }
        public string Description { get; private set; }
        public AstronautRole Role { get; private set; }
        public string UnlockMilestoneId { get; private set; }
        public bool RequiresHumanRating { get; private set; }
        public int MaxLevel { get; private set; }
        public double BaseOverloadTolerance { get; private set; }
        public double OverloadTolerancePerLevel { get; private set; }
        public double BaseControlPrecision { get; private set; }
        public double ControlPrecisionPerLevel { get; private set; }
        public double BaseScienceBonusPercent { get; private set; }
        public double ScienceBonusPerLevelPercent { get; private set; }
        public BigDouble RecruitCostFunds { get; private set; }
        public BigDouble BaseTrainingCostFunds { get; private set; }
        public double TrainingCostGrowthRate { get; private set; }
        public double BaseTrainingScienceCost { get; private set; }
        public double TrainingScienceCostGrowthRate { get; private set; }

        internal static AstronautConfig FromJson(JsonValue owner, string path)
        {
            ConfigFields.Object(owner, path);
            string id = ConfigFields.NonEmpty(ConfigFields.String(owner, "id", path), path + ".id");
            string name = ConfigFields.NonEmpty(ConfigFields.String(owner, "name", path), path + ".name");
            string description = ConfigFields.OptionalString(owner, "description", path, string.Empty);
            AstronautRole role = ReadRole(ConfigFields.String(owner, "role", path), path + ".role");
            string unlockId = ConfigFields.NonEmpty(
                ConfigFields.String(owner, "unlockMilestoneId", path), path + ".unlockMilestoneId");
            bool humanRating = ConfigFields.Bool(owner, "requiresHumanRating", path);
            int maxLevel = ConfigFields.AtLeast(ConfigFields.Int(owner, "maxLevel", path), 1, path + ".maxLevel");
            double baseOverload = ConfigFields.AtLeast(
                ConfigFields.Double(owner, "baseOverloadTolerance", path), 0.0, path + ".baseOverloadTolerance");
            double overloadGrowth = ConfigFields.AtLeast(
                ConfigFields.Double(owner, "overloadTolerancePerLevel", path), 0.0,
                path + ".overloadTolerancePerLevel");
            double baseControl = ConfigFields.AtLeast(
                ConfigFields.Double(owner, "baseControlPrecision", path), 0.0, path + ".baseControlPrecision");
            double controlGrowth = ConfigFields.AtLeast(
                ConfigFields.Double(owner, "controlPrecisionPerLevel", path), 0.0, path + ".controlPrecisionPerLevel");
            double baseScience = ConfigFields.AtLeast(
                ConfigFields.Double(owner, "baseScienceBonusPercent", path), 0.0, path + ".baseScienceBonusPercent");
            double scienceGrowth = ConfigFields.AtLeast(
                ConfigFields.Double(owner, "scienceBonusPerLevelPercent", path), 0.0,
                path + ".scienceBonusPerLevelPercent");
            BigDouble recruit = ConfigFields.Positive(
                ConfigFields.Big(owner, "recruitCostFunds", path), path + ".recruitCostFunds");
            BigDouble training = ConfigFields.Positive(
                ConfigFields.Big(owner, "baseTrainingCostFunds", path), path + ".baseTrainingCostFunds");
            double trainingGrowth = ConfigFields.AtLeast(
                ConfigFields.Double(owner, "trainingCostGrowthRate", path), 1.0, path + ".trainingCostGrowthRate");
            double scienceCost = ConfigFields.Double(owner, "baseTrainingScienceCost", path);
            if (!(scienceCost > 0.0) || double.IsInfinity(scienceCost)) { ConfigFields.Fail(path + ".baseTrainingScienceCost", "must be positive and finite"); }
            double scienceCostGrowth = ConfigFields.AtLeast(
                ConfigFields.Double(owner, "trainingScienceCostGrowthRate", path), 1.0, path + ".trainingScienceCostGrowthRate");
            return new AstronautConfig(id, name, description, role, unlockId, humanRating, maxLevel,
                baseOverload, overloadGrowth, baseControl, controlGrowth, baseScience, scienceGrowth,
                recruit, training, trainingGrowth, scienceCost, scienceCostGrowth);
        }

        private static AstronautRole ReadRole(string raw, string path)
        {
            if (string.Equals(raw, "COMMANDER", StringComparison.Ordinal))
            {
                return AstronautRole.Commander;
            }

            if (string.Equals(raw, "FLIGHT_SPECIALIST", StringComparison.Ordinal))
            {
                return AstronautRole.FlightSpecialist;
            }

            if (string.Equals(raw, "PAYLOAD_SCIENTIST", StringComparison.Ordinal))
            {
                return AstronautRole.PayloadScientist;
            }

            if (string.Equals(raw, "SPACE_ENGINEER", StringComparison.Ordinal))
            {
                return AstronautRole.SpaceEngineer;
            }

            ConfigFields.Fail(path, "must be COMMANDER, FLIGHT_SPECIALIST, PAYLOAD_SCIENTIST or SPACE_ENGINEER");
            return AstronautRole.Commander;
        }
    }

    /// <summary>Root DTO for astronauts.json.</summary>
    public sealed class AstronautTable
    {
        internal AstronautTable(int schemaVersion, IReadOnlyList<AstronautConfig> astronauts)
        {
            SchemaVersion = schemaVersion;
            Astronauts = astronauts;
        }

        public int SchemaVersion { get; private set; }
        public IReadOnlyList<AstronautConfig> Astronauts { get; private set; }
    }
}
