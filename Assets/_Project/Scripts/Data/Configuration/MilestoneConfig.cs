using System;
using System.Collections.Generic;

namespace Starbase.Data.Configuration
{
    public enum MilestoneTargetType
    {
        Altitude,
        DeepSpace
    }

    /// <summary>A permanent altitude progression milestone from milestones.json.</summary>
    public sealed class MilestoneConfig
    {
        internal MilestoneConfig(string id, string name, MilestoneTargetType targetType, double? targetAltitudeKm,
            double permanentIncomeMultiplier, double scienceReward, string unlockFeature)
        {
            Id = id;
            Name = name;
            TargetType = targetType;
            TargetAltitudeKm = targetAltitudeKm;
            PermanentIncomeMultiplier = permanentIncomeMultiplier;
            ScienceReward = scienceReward;
            UnlockFeature = unlockFeature;
        }

        public string Id { get; private set; }
        public string Name { get; private set; }
        public MilestoneTargetType TargetType { get; private set; }
        public double? TargetAltitudeKm { get; private set; }
        public double PermanentIncomeMultiplier { get; private set; }
        public double ScienceReward { get; private set; }
        public string UnlockFeature { get; private set; }

        internal static MilestoneConfig FromJson(JsonValue owner, string path)
        {
            ConfigFields.Object(owner, path);
            string id = ConfigFields.NonEmpty(ConfigFields.String(owner, "id", path), path + ".id");
            string name = ConfigFields.NonEmpty(ConfigFields.String(owner, "name", path), path + ".name");
            MilestoneTargetType targetType = ReadTargetType(owner, path);
            JsonValue altitudeValue = ConfigFields.Optional(owner, "targetAltitudeKm");
            double? targetAltitudeKm = null;
            if (targetType == MilestoneTargetType.Altitude)
            {
                if (altitudeValue == null)
                {
                    ConfigFields.Fail(path + ".targetAltitudeKm", "is required for an ALTITUDE milestone");
                }

                double altitude = ConfigFields.GreaterThan(
                    ConfigFields.Double(owner, "targetAltitudeKm", path), 0.0, path + ".targetAltitudeKm");
                targetAltitudeKm = altitude;
            }
            else if (altitudeValue != null)
            {
                ConfigFields.Fail(path + ".targetAltitudeKm", "must be omitted for a DEEP_SPACE milestone");
            }

            double multiplier = ConfigFields.GreaterThan(
                ConfigFields.Double(owner, "permanentIncomeMultiplier", path), 1.0,
                path + ".permanentIncomeMultiplier");
            double scienceReward = ConfigFields.AtLeast(
                ConfigFields.Double(owner, "scienceReward", path), 0.0, path + ".scienceReward");
            string unlockFeature = ConfigFields.NonEmpty(
                ConfigFields.String(owner, "unlockFeature", path), path + ".unlockFeature");
            return new MilestoneConfig(id, name, targetType, targetAltitudeKm, multiplier, scienceReward, unlockFeature);
        }

        private static MilestoneTargetType ReadTargetType(JsonValue owner, string path)
        {
            JsonValue value = ConfigFields.Optional(owner, "targetType");
            if (value == null)
            {
                return MilestoneTargetType.Altitude;
            }

            string raw;
            try
            {
                raw = value.GetString();
            }
            catch (ConfigException exception)
            {
                throw new ConfigException(path + ".targetType: " + exception.Message, exception);
            }

            if (string.Equals(raw, "ALTITUDE", StringComparison.Ordinal))
            {
                return MilestoneTargetType.Altitude;
            }

            if (string.Equals(raw, "DEEP_SPACE", StringComparison.Ordinal))
            {
                return MilestoneTargetType.DeepSpace;
            }

            ConfigFields.Fail(path + ".targetType", "must be ALTITUDE or DEEP_SPACE");
            return MilestoneTargetType.Altitude;
        }
    }

    /// <summary>Root DTO for milestones.json.</summary>
    public sealed class MilestoneTable
    {
        internal MilestoneTable(int schemaVersion, IReadOnlyList<MilestoneConfig> milestones)
        {
            SchemaVersion = schemaVersion;
            Milestones = milestones;
        }

        public int SchemaVersion { get; private set; }
        public IReadOnlyList<MilestoneConfig> Milestones { get; private set; }
    }
}
