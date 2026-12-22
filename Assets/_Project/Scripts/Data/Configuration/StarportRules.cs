using System;
using System.Collections.Generic;

namespace Starbase.Data.Configuration
{
    /// <summary>Data-driven construction order, prices and operating bonuses of the five surface facilities.</summary>
    public sealed class StarportRules
    {
        internal StarportRules(StarportConstructionConfig[] facilities, double manualAssistSeconds, double manualAssistCooldownSec)
        {
            Facilities = Array.AsReadOnly(facilities);
            ManualAssistSeconds = manualAssistSeconds;
            ManualAssistCooldownSec = manualAssistCooldownSec;
        }

        public IReadOnlyList<StarportConstructionConfig> Facilities { get; private set; }
        public double ManualAssistSeconds { get; private set; }
        public double ManualAssistCooldownSec { get; private set; }

        internal static StarportRules FromJson(JsonValue root, string path)
        {
            IReadOnlyList<JsonValue> rows = ConfigFields.Array(ConfigFields.Required(root, "facilities", path), path + ".facilities");
            if (rows.Count != 5) { ConfigFields.Fail(path + ".facilities", "must describe the pad and four buildable facilities"); }
            var facilities = new StarportConstructionConfig[rows.Count];
            var ids = new HashSet<string>(StringComparer.Ordinal);
            for (int i = 0; i < rows.Count; i++)
            {
                string rowPath = path + ".facilities[" + i + "]";
                JsonValue row = ConfigFields.Object(rows[i], rowPath);
                string id = ConfigFields.String(row, "id", rowPath);
                if (id.Length == 0 || !ids.Add(id)) { ConfigFields.Fail(rowPath + ".id", "must be non-empty and unique"); }
                int stage = ConfigFields.Int(row, "stage", rowPath);
                if (stage != i) { ConfigFields.Fail(rowPath + ".stage", "must follow the sequential construction order"); }
                double cost = ConfigFields.AtLeast(ConfigFields.Double(row, "cost", rowPath), i == 0 ? 0.0 : 0.01, rowPath + ".cost");
                if (i == 0 && cost != 0.0) { ConfigFields.Fail(rowPath + ".cost", "the starter pad is free"); }
                facilities[i] = new StarportConstructionConfig(
                    id, ConfigFields.String(row, "displayName", rowPath), stage, cost,
                    ConfigFields.AtLeast(ConfigFields.Double(row, "productionBonus", rowPath), 0.0, rowPath + ".productionBonus"),
                    ConfigFields.AtLeast(ConfigFields.Double(row, "speedBonus", rowPath), 0.0, rowPath + ".speedBonus"),
                    ConfigFields.AtLeast(ConfigFields.Double(row, "launchSpeedBonus", rowPath), 0.0, rowPath + ".launchSpeedBonus"),
                    ConfigFields.AtLeast(ConfigFields.Double(row, "revenueBonus", rowPath), 0.0, rowPath + ".revenueBonus"));
            }
            double assist = ConfigFields.GreaterThan(ConfigFields.Double(root, "manualAssistSeconds", path), 0.0, path + ".manualAssistSeconds");
            double cooldown = ConfigFields.AtLeast(ConfigFields.Double(root, "manualAssistCooldownSec", path), 0.0, path + ".manualAssistCooldownSec");
            return new StarportRules(facilities, assist, cooldown);
        }
    }

    public sealed class StarportConstructionConfig
    {
        internal StarportConstructionConfig(string id, string displayName, int stage, double cost,
            double productionBonus, double speedBonus, double launchSpeedBonus, double revenueBonus)
        {
            Id = id;
            DisplayName = displayName ?? "";
            Stage = stage;
            Cost = cost;
            ProductionBonus = productionBonus;
            SpeedBonus = speedBonus;
            LaunchSpeedBonus = launchSpeedBonus;
            RevenueBonus = revenueBonus;
        }

        public string Id { get; private set; }
        public string DisplayName { get; private set; }
        public int Stage { get; private set; }
        public double Cost { get; private set; }
        public double ProductionBonus { get; private set; }
        public double SpeedBonus { get; private set; }
        public double LaunchSpeedBonus { get; private set; }
        public double RevenueBonus { get; private set; }
    }
}
