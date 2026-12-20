using System;
using System.Collections.Generic;

namespace Starbase.Data.Configuration
{
    public enum OrbitalStationModuleStatus
    {
        Locked = 0,
        Available = 1,
        UnderConstruction = 2,
        Completed = 3
    }

    public enum OrbitalStationModuleKind
    {
        CoreModule = 0,
        SolarArray = 1,
        ScienceLab = 2,
        DockingPort = 3
    }

    /// <summary>One data-driven station segment. Costs, delivery gate, construction time and yield are never hardcoded in simulation.</summary>
    public sealed class OrbitalStationModuleConfig
    {
        internal OrbitalStationModuleConfig(OrbitalStationModuleKind kind, string id, string displayName, BigDouble cashCost,
            double scienceCost, long requiredSuccessfulLaunches, double buildTimeSec, string prerequisiteModuleId,
            double sciencePerMinute, double reputationPerMinute, double scienceAmplifierPercent, double reputationAmplifierPercent, int stationedAstronautCapacity)
        {
            Kind = kind; Id = id; DisplayName = displayName; CashCost = cashCost; ScienceCost = scienceCost;
            RequiredSuccessfulLaunches = requiredSuccessfulLaunches; BuildTimeSec = buildTimeSec;
            PrerequisiteModuleId = prerequisiteModuleId; SciencePerMinute = sciencePerMinute;
            ReputationPerMinute = reputationPerMinute; ScienceAmplifierPercent = scienceAmplifierPercent;
            ReputationAmplifierPercent = reputationAmplifierPercent;
            AstronautCapacity = stationedAstronautCapacity;
        }
        public OrbitalStationModuleKind Kind { get; private set; }
        public string Id { get; private set; }
        public string DisplayName { get; private set; }
        public BigDouble CashCost { get; private set; }
        public double ScienceCost { get; private set; }
        public long RequiredSuccessfulLaunches { get; private set; }
        public double BuildTimeSec { get; private set; }
        public string PrerequisiteModuleId { get; private set; }
        public double SciencePerMinute { get; private set; }
        public double ReputationPerMinute { get; private set; }
        public double ScienceAmplifierPercent { get; private set; }
        public double ReputationAmplifierPercent { get; private set; }
        public int AstronautCapacity { get; private set; }
    }

    /// <summary>Orbital station unlock, four fixed segments and cooperation coefficients loaded from pipeline.json.</summary>
    public sealed class OrbitalStationRules
    {
        private readonly OrbitalStationModuleConfig[] _moduleArray;
        private readonly IReadOnlyList<OrbitalStationModuleConfig> _modules;
        internal OrbitalStationRules(JsonValue root)
        {
            const string p = "pipeline.json.orbitalStation";
            JsonValue v = ConfigFields.Object(root, p);
            UnlockMilestoneId = ConfigFields.NonEmpty(ConfigFields.String(v, "unlockMilestoneId", p), p + ".unlockMilestoneId");
            MaxStationedAstronauts = ConfigFields.AtLeast(ConfigFields.Int(v, "maxStationedAstronauts", p), 1, p + ".maxStationedAstronauts");
            OrbitalDeliveryAltitudeKm = ConfigFields.GreaterThan(ConfigFields.Double(v, "orbitalDeliveryAltitudeKm", p), 0.0, p + ".orbitalDeliveryAltitudeKm");
            ScienceBonusPerStationedScientistPercent = ConfigFields.AtLeast(ConfigFields.Double(v, "scienceBonusPerStationedScientistPercent", p), 0.0, p + ".scienceBonusPerStationedScientistPercent");
            MaxStationedScientistScienceBonusPercent = ConfigFields.AtLeast(ConfigFields.Double(v, "maxStationedScientistScienceBonusPercent", p), 0.0, p + ".maxStationedScientistScienceBonusPercent");
            if (MaxStationedScientistScienceBonusPercent < ScienceBonusPerStationedScientistPercent)
            { ConfigFields.Fail(p + ".maxStationedScientistScienceBonusPercent", "must cover at least one stationed scientist bonus"); }
            IReadOnlyList<JsonValue> nodes = ConfigFields.Array(ConfigFields.Required(v, "modules", p), p + ".modules");
            const int Count = 4;
            if (nodes.Count != Count) { ConfigFields.Fail(p + ".modules", "must define exactly the four station segments"); }
            _moduleArray = new OrbitalStationModuleConfig[Count];
            var ids = new HashSet<string>(StringComparer.Ordinal);
            for (int i = 0; i < Count; i++)
            {
                string path = p + ".modules[" + i + "]";
                JsonValue node = ConfigFields.Object(nodes[i], path);
                string id = ConfigFields.NonEmpty(ConfigFields.String(node, "id", path), path + ".id");
                if (!ids.Add(id)) { ConfigFields.Fail(path + ".id", "duplicate station module id"); }
                OrbitalStationModuleKind kind;
                switch (id)
                {
                    case "core_module": kind = OrbitalStationModuleKind.CoreModule; break;
                    case "solar_array": kind = OrbitalStationModuleKind.SolarArray; break;
                    case "science_lab": kind = OrbitalStationModuleKind.ScienceLab; break;
                    case "docking_port": kind = OrbitalStationModuleKind.DockingPort; break;
                    default: ConfigFields.Fail(path + ".id", "unknown station module id '" + id + "'"); kind = default(OrbitalStationModuleKind); break;
                }
                if ((int)kind != i) { ConfigFields.Fail(path + ".id", "station modules must be ordered core_module, solar_array, science_lab, docking_port"); }
                double cash = ConfigFields.AtLeast(ConfigFields.Double(node, "cashCost", path), 0.0, path + ".cashCost");
                double science = ConfigFields.AtLeast(ConfigFields.Double(node, "scienceCost", path), 0.0, path + ".scienceCost");
                long launches = ConfigFields.AtLeast(ConfigFields.Int(node, "requiredSuccessfulLaunches", path), 1, path + ".requiredSuccessfulLaunches");
                double build = ConfigFields.GreaterThan(ConfigFields.Double(node, "buildTimeSec", path), 0.0, path + ".buildTimeSec");
                string prereq = ConfigFields.OptionalString(node, "prerequisiteModuleId", path, "");
                if (kind == OrbitalStationModuleKind.CoreModule && prereq.Length != 0) { ConfigFields.Fail(path + ".prerequisiteModuleId", "core module has no prerequisite"); }
                if (kind != OrbitalStationModuleKind.CoreModule && prereq != "core_module") { ConfigFields.Fail(path + ".prerequisiteModuleId", "must reference core_module"); }
                _moduleArray[i] = new OrbitalStationModuleConfig(kind, id, ConfigFields.NonEmpty(ConfigFields.String(node, "displayName", path), path + ".displayName"),
                    BigDouble.FromDouble(cash), science, launches, build, prereq,
                    ConfigFields.AtLeast(ConfigFields.Double(node, "sciencePerMinute", path), 0.0, path + ".sciencePerMinute"),
                    ConfigFields.AtLeast(ConfigFields.Double(node, "reputationPerMinute", path), 0.0, path + ".reputationPerMinute"),
                    ConfigFields.AtLeast(ConfigFields.Double(node, "scienceAmplifierPercent", path), 0.0, path + ".scienceAmplifierPercent"),
                    ConfigFields.AtLeast(ConfigFields.Double(node, "reputationAmplifierPercent", path), 0.0, path + ".reputationAmplifierPercent"),
                    ConfigFields.AtLeast(ConfigFields.Int(node, "stationedAstronautCapacity", path), 0, path + ".stationedAstronautCapacity"));
            }
            int seats = 0; for (int i = 0; i < Count; i++) { seats += _moduleArray[i].AstronautCapacity; }
            if (seats > MaxStationedAstronauts) { ConfigFields.Fail(p + ".maxStationedAstronauts", "must cover the combined module seat capacities"); }
            if (_moduleArray[0].AstronautCapacity < 1) { ConfigFields.Fail(p + ".modules[0].stationedAstronautCapacity", "core module must provide at least one station seat"); }
            _modules = Array.AsReadOnly(_moduleArray);
        }
        public int Count { get { return _moduleArray.Length; } }
        public string UnlockMilestoneId { get; private set; }
        public int MaxStationedAstronauts { get; private set; }
        public double OrbitalDeliveryAltitudeKm { get; private set; }
        public double ScienceBonusPerStationedScientistPercent { get; private set; }
        public double MaxStationedScientistScienceBonusPercent { get; private set; }
        public IReadOnlyList<OrbitalStationModuleConfig> Modules { get { return _modules; } }
        public OrbitalStationModuleConfig Module(OrbitalStationModuleKind kind)
        {
            int index = (int)kind;
            return index >= 0 && index < _moduleArray.Length ? _moduleArray[index] : null;
        }
    }
}
