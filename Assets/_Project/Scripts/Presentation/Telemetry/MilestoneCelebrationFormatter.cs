using Starbase.Data;

namespace Starbase.Presentation.Telemetry
{
    /// <summary>Allocation-free formatter for the queue-owned milestone banner.</summary>
    public static class MilestoneCelebrationFormatter
    {
        public static void Write(ref FixedTextBuffer destination, string displayName, double scienceReward, double totalMultiplier)
        {
            destination.Clear();
            destination.Append("MILESTONE  ");
            destination.Append(displayName);
            destination.Append("  //  +");
            destination.AppendFixed(scienceReward, 0);
            destination.Append(" RP  //  TOTAL ");
            destination.AppendFixed(totalMultiplier, 2);
            destination.Append('x');
        }
    }
}
