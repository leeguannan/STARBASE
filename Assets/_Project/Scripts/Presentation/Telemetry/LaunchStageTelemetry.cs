using Starbase.Data;

namespace Starbase.Presentation.Telemetry
{
    /// <summary>
    /// Maps launch telemetry ids to fixed HUD captions. Formatting writes only
    /// into a caller-owned buffer and never creates a temporary string.
    /// </summary>
    public static class LaunchStageTelemetry
    {
        public static string StageLabel(string stageId)
        {
            switch (stageId)
            {
                case "ignition": return "LIFTOFF";
                case "mach_1": return "MACH 1 BREACH";
                case "max_q": return "MAX-Q";
                case "staging": return "STAGE SEPARATION";
                case "orbit_insertion": return "ORBIT INSERTION";
                default: return "LAUNCH STAGE";
            }
        }

        public static void WritePayout(ref FixedTextBuffer destination, string stageId, BigDouble amount)
        {
            destination.Clear();
            destination.Append(StageLabel(stageId));
            destination.Append("  +");
            destination.AppendCurrency(amount);
        }
    }
}
