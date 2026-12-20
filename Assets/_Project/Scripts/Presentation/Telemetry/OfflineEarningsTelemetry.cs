using System;
using Starbase.Data;
using Starbase.Gameplay;

namespace Starbase.Presentation.Telemetry
{
    /// <summary>Allocation-free copy for the pooled offline earnings dialog.</summary>
    public static class OfflineEarningsTelemetry
    {
        public static void WriteDuration(ref FixedTextBuffer destination, double accruedSeconds)
        {
            destination.Clear();
            double safe = double.IsNaN(accruedSeconds) || double.IsInfinity(accruedSeconds) || accruedSeconds < 0.0 ? 0.0 : accruedSeconds;
            long total = (long)Math.Floor(Math.Min(safe, 359999.0));
            long hours = total / 3600L;
            long minutes = total / 60L % 60L;
            long seconds = total % 60L;
            destination.Append("TIME AWAY  ");
            if (hours < 10L) { destination.Append('0'); }
            destination.AppendInt(hours);
            destination.Append(':');
            if (minutes < 10L) { destination.Append('0'); }
            destination.AppendInt(minutes);
            destination.Append(':');
            if (seconds < 10L) { destination.Append('0'); }
            destination.AppendInt(seconds);
            destination.Append("  //  OFFLINE PRODUCTION");
        }

        public static void WriteBaseAmount(ref FixedTextBuffer destination, BigDouble directCash)
        {
            destination.Clear();
            destination.Append("BASE EARNINGS   ");
            destination.AppendCurrency(directCash);
        }

        public static void WriteRewardedAmount(ref FixedTextBuffer destination, double multiplier, BigDouble rewardedCash)
        {
            destination.Clear();
            destination.Append("FULL PRODUCTION  //  x");
            destination.AppendFixed(multiplier, 2);
            destination.Append("   ");
            destination.AppendCurrency(rewardedCash);
        }

        public static void WriteDirectButton(ref FixedTextBuffer destination, double baseShare, BigDouble directCash)
        {
            destination.Clear();
            destination.Append("CLAIM DIRECT  ");
            destination.AppendInt((long)Math.Round(baseShare * 100.0));
            destination.Append("%  +");
            destination.AppendCurrency(directCash);
        }

        public static void WriteRewardedButton(ref FixedTextBuffer destination, double multiplier, BigDouble rewardedCash)
        {
            destination.Clear();
            destination.Append("WATCH AD  x");
            destination.AppendFixed(multiplier, 0);
            destination.Append("  +");
            destination.AppendCurrency(rewardedCash);
        }

        public static string StatusLabel(OfflineRewardState state)
        {
            switch (state)
            {
                case OfflineRewardState.Loading: return "OPENING REWARDED VIDEO...";
                case OfflineRewardState.Declined: return "VIDEO NOT COMPLETED  //  DIRECT CLAIM IS STILL AVAILABLE";
                case OfflineRewardState.PlatformError: return "AD UNAVAILABLE  //  DIRECT CLAIM IS STILL AVAILABLE";
                case OfflineRewardState.Expired: return "OFFER EXPIRED  //  CHECK THE PRODUCTION LEDGER";
                case OfflineRewardState.Claimed: return "REWARD DELIVERED";
                default: return "SELECT A DELIVERY METHOD";
            }
        }
    }
}
