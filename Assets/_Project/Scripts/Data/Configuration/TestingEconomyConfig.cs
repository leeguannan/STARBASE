using System;

namespace Starbase.Data.Configuration
{
    /// <summary>Optional discovery multiplier applied at the simulation ledger boundaries.</summary>
    public sealed class TestingEconomyConfig
    {
        public static readonly TestingEconomyConfig Disabled = new TestingEconomyConfig(false, 1.0, 1.0, 1);

        internal TestingEconomyConfig(bool enabled, double incomeMultiplier, double costMultiplier, int minimumCashCharge)
        {
            Enabled = enabled;
            IncomeMultiplier = incomeMultiplier;
            CostMultiplier = costMultiplier;
            MinimumCashCharge = minimumCashCharge;
        }

        public bool Enabled { get; private set; }
        public double IncomeMultiplier { get; private set; }
        public double CostMultiplier { get; private set; }
        public int MinimumCashCharge { get; private set; }

        internal static TestingEconomyConfig FromJson(JsonValue root, string path)
        {
            bool enabled = ConfigFields.Bool(root, "enabled", path);
            double income = ConfigFields.GreaterThan(ConfigFields.Double(root, "incomeMultiplier", path), 0.0, path + ".incomeMultiplier");
            double cost = ConfigFields.GreaterThan(ConfigFields.Double(root, "costMultiplier", path), 0.0, path + ".costMultiplier");
            int floor = ConfigFields.AtLeast(ConfigFields.Int(root, "minimumCashCharge", path), 0, path + ".minimumCashCharge");
            if (enabled && floor < 1)
            { ConfigFields.Fail(path + ".minimumCashCharge", "must be at least 1 while the economy modifier is enabled"); }
            if (!enabled && (income != 1.0 || cost != 1.0 || floor != 1))
            { ConfigFields.Fail(path, "disabled economy modifiers must leave income, costs and floor at their neutral values"); }
            return new TestingEconomyConfig(enabled, income, cost, floor);
        }
    }
}
