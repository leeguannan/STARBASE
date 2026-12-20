using System;
using System.Globalization;
using System.Text;
using Starbase.Data;
using Starbase.Data.Configuration;

namespace Starbase.Simulation.Pipeline
{
    /// <summary>Receipt for the voluntary 2x flight bonus. Base payout is never part of this credit.</summary>
    public sealed class FlightRewardBonusReceipt
    {
        internal FlightRewardBonusReceipt(long attemptId, bool isRecovery, double multiplier, BigDouble bonusCash,
            double bonusScience, BigDouble totalCash, double totalScience)
        {
            AttemptId = attemptId;
            IsRecovery = isRecovery;
            Multiplier = multiplier;
            BonusCash = bonusCash;
            BonusScience = bonusScience;
            TotalCash = totalCash;
            TotalScience = totalScience;
        }

        public long AttemptId { get; private set; }
        public bool IsRecovery { get; private set; }
        public double Multiplier { get; private set; }
        public BigDouble BonusCash { get; private set; }
        public double BonusScience { get; private set; }
        public BigDouble TotalCash { get; private set; }
        public double TotalScience { get; private set; }
    }

    /// <summary>Structured voluntary share payload: title for display and query for invite attribution.</summary>
    public sealed class ShareRecordData
    {
        internal ShareRecordData(string title, string query, double recordKm, int tier, string milestoneId)
        {
            Title = title;
            Query = query;
            RecordKm = recordKm;
            Tier = tier;
            MilestoneId = milestoneId;
        }

        public string Title { get; private set; }
        public string Query { get; private set; }
        public double RecordKm { get; private set; }
        public int Tier { get; private set; }
        public string MilestoneId { get; private set; }
    }

    /// <summary>Builds bounded, locale-invariant share payloads from the persisted record.</summary>
    public static class ShareRecordFormatter
    {
        public const string QueryRecordKey = "inviterRecordKm";
        public const string QueryTierKey = "tier";
        public const string QueryMilestoneKey = "milestoneId";

        public static ShareRecordData Create(double recordKm, int tier, string milestoneId, MonetizationConfig config)
        {
            if (config == null) { throw new ArgumentNullException(nameof(config)); }
            double safeKm = double.IsNaN(recordKm) || double.IsInfinity(recordKm) || recordKm < 0.0 ? 0.0 : Math.Min(recordKm, config.MaxShareRecordKm);
            int safeTier = tier < 1 ? 1 : tier;
            string safeMilestone = Sanitize(milestoneId);
            var query = new StringBuilder(96);
            query.Append(QueryRecordKey).Append('=').Append(safeKm.ToString("0.###", CultureInfo.InvariantCulture));
            query.Append('&').Append(QueryTierKey).Append('=').Append(safeTier.ToString(CultureInfo.InvariantCulture));
            if (safeMilestone.Length > 0)
            {
                query.Append('&').Append(QueryMilestoneKey).Append('=').Append(safeMilestone);
            }
            string title = config.ShareTitle + "  //  " + safeKm.ToString("0.#", CultureInfo.InvariantCulture) + " KM";
            return new ShareRecordData(title, query.ToString(), safeKm, safeTier, safeMilestone);
        }

        private static string Sanitize(string milestoneId)
        {
            if (string.IsNullOrEmpty(milestoneId)) { return ""; }
            int limit = Math.Min(milestoneId.Length, 48);
            var buffer = new StringBuilder(limit);
            for (int i = 0; i < limit; i++)
            {
                char c = milestoneId[i];
                bool safe = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '-';
                if (!safe) { break; }
                buffer.Append(c);
            }
            return buffer.ToString();
        }
    }
}
