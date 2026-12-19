using System;
using System.Collections.Generic;

namespace Starbase.Data.Configuration
{
    /// <summary>The five rocket subsystems that share the global upgrade curve.</summary>
    public enum RocketModuleKind
    {
        Engine = 0,
        Tank = 1,
        Fairing = 2,
        Aerodynamics = 3,
        Avionics = 4
    }

    /// <summary>Immutable cost curve for one rocket module.</summary>
    public sealed class RocketModuleUpgradeConfig
    {
        internal RocketModuleUpgradeConfig(RocketModuleKind kind, string id, long baseUpgradeCost, double costGrowthRate, int maxLevel)
        {
            Kind = kind;
            Id = id;
            BaseUpgradeCost = baseUpgradeCost;
            CostGrowthRate = costGrowthRate;
            MaxLevel = maxLevel;
        }

        public RocketModuleKind Kind { get; private set; }
        public string Id { get; private set; }
        public long BaseUpgradeCost { get; private set; }
        public double CostGrowthRate { get; private set; }
        public int MaxLevel { get; private set; }

        internal void CheckInitial(double initialLevel, string path)
        {
            if (initialLevel > MaxLevel)
            {
                ConfigFields.Fail(path + ".initialLevels." + Id, "initial level exceeds the module's maxLevel " + MaxLevel);
            }
        }
    }

    /// <summary>Data-driven upgrade curves; the simulation never owns balance numbers.</summary>
    public sealed class RocketModuleRules
    {
        public const int ModuleCount = 5;
        private readonly RocketModuleUpgradeConfig[] _modules;

        internal RocketModuleRules(RocketModuleUpgradeConfig[] modules)
        {
            _modules = modules;
        }

        public RocketModuleUpgradeConfig For(RocketModuleKind kind)
        {
            int index = (int)kind;
            if (index < 0 || index >= _modules.Length)
            {
                throw new ArgumentOutOfRangeException(nameof(kind));
            }

            return _modules[index];
        }

        internal static RocketModuleRules FromJson(JsonValue root, double initialEngine, double initialTank,
            double initialFairing, double initialAerodynamics, double initialAvionics)
        {
            const string Path = "pipeline.json.rocketModules";
            IReadOnlyList<JsonValue> nodes = ConfigFields.Array(ConfigFields.Required(root, "upgrades", Path), Path + ".upgrades");
            if (nodes.Count != ModuleCount)
            {
                ConfigFields.Fail(Path + ".upgrades", "must define exactly five rocket modules");
            }

            var modules = new RocketModuleUpgradeConfig[ModuleCount];
            var seen = new bool[ModuleCount];
            for (int i = 0; i < nodes.Count; i++)
            {
                string modulePath = Path + ".upgrades[" + i + "]";
                JsonValue node = ConfigFields.Object(nodes[i], modulePath);
                string id = ConfigFields.NonEmpty(ConfigFields.String(node, "id", modulePath), modulePath + ".id");
                RocketModuleKind kind = ParseKind(id, modulePath + ".id");
                if (seen[(int)kind]) { ConfigFields.Fail(modulePath + ".id", "duplicate rocket module '" + id + "'"); }
                seen[(int)kind] = true;
                long baseCost = ConfigFields.AtLeast(
                    ConfigFields.Long(node, "baseUpgradeCost", modulePath), 1L, modulePath + ".baseUpgradeCost");
                double growth = ConfigFields.AtLeast(
                    ConfigFields.Double(node, "costGrowthRate", modulePath), 1.0, modulePath + ".costGrowthRate");
                int maxLevel = ConfigFields.AtLeast(
                    ConfigFields.Int(node, "maxLevel", modulePath), 1, modulePath + ".maxLevel");
                modules[(int)kind] = new RocketModuleUpgradeConfig(kind, id, baseCost, growth, maxLevel);
            }

            modules[(int)RocketModuleKind.Engine].CheckInitial(initialEngine, Path);
            modules[(int)RocketModuleKind.Tank].CheckInitial(initialTank, Path);
            modules[(int)RocketModuleKind.Fairing].CheckInitial(initialFairing, Path);
            modules[(int)RocketModuleKind.Aerodynamics].CheckInitial(initialAerodynamics, Path);
            modules[(int)RocketModuleKind.Avionics].CheckInitial(initialAvionics, Path);
            return new RocketModuleRules(modules);
        }

        private static RocketModuleKind ParseKind(string id, string path)
        {
            switch (id)
            {
                case "engine": return RocketModuleKind.Engine;
                case "tank": return RocketModuleKind.Tank;
                case "fairing": return RocketModuleKind.Fairing;
                case "aerodynamics": return RocketModuleKind.Aerodynamics;
                case "avionics": return RocketModuleKind.Avionics;
                default: ConfigFields.Fail(path, "unknown rocket module '" + id + "'"); return default(RocketModuleKind);
            }
        }
    }
}
