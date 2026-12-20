using System;

namespace Starbase.Platform
{
    /// <summary>Structured outcome of one voluntary rewarded-video request.</summary>
    public enum RewardedAdResult
    {
        /// <summary>The user watched to the end; only this outcome grants the reward.</summary>
        Completed = 0,
        /// <summary>The user closed the video early. Nothing is granted and base rewards stay intact.</summary>
        Cancelled = 1,
        /// <summary>The SDK could not load, create or show the video.</summary>
        LoadFailed = 2,
        /// <summary>Another rewarded request is already in flight.</summary>
        Busy = 3,
        /// <summary>The placement has no configured ad unit id or the host cannot serve ads.</summary>
        Unavailable = 4
    }

    /// <summary>
    /// Cold-start or foreground attribution parsed from the launch query. Unknown or malformed
    /// fields are ignored; the raw query is bounded and never trusted for economy grants.
    /// </summary>
    public sealed class LaunchAttribution
    {
        public const int MaximumRawQueryLength = 512;
        public const int MaximumMilestoneIdLength = 48;

        public static readonly LaunchAttribution Empty = new LaunchAttribution("", false, 0.0, 0, "");

        private LaunchAttribution(string rawQuery, bool hasRecord, double inviterRecordKm, int tier, string milestoneId)
        {
            RawQuery = rawQuery ?? "";
            HasRecord = hasRecord;
            InviterRecordKm = inviterRecordKm;
            Tier = tier;
            MilestoneId = milestoneId ?? "";
        }

        public string RawQuery { get; private set; }
        public bool HasRecord { get; private set; }
        public double InviterRecordKm { get; private set; }
        public int Tier { get; private set; }
        public string MilestoneId { get; private set; }

        /// <summary>Canonical single-token form persisted as the invite source ("" when nothing parsed).</summary>
        public string ToSourceToken()
        {
            if (!HasRecord && Tier <= 0 && MilestoneId.Length == 0) { return ""; }
            var buffer = new System.Text.StringBuilder(64);
            if (HasRecord)
            {
                buffer.Append("km=").Append(InviterRecordKm.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture));
            }
            if (Tier > 0)
            {
                if (buffer.Length > 0) { buffer.Append('&'); }
                buffer.Append("tier=").Append(Tier.ToString(System.Globalization.CultureInfo.InvariantCulture));
            }
            if (MilestoneId.Length > 0)
            {
                if (buffer.Length > 0) { buffer.Append('&'); }
                buffer.Append("milestone=").Append(MilestoneId);
            }
            if (buffer.Length > SaveMonetizationInviteLimit) { buffer.Length = SaveMonetizationInviteLimit; }
            return buffer.ToString();
        }

        private const int SaveMonetizationInviteLimit = 96;

        public static LaunchAttribution Parse(string query)
        {
            if (string.IsNullOrEmpty(query)) { return Empty; }
            string raw = query.Length > MaximumRawQueryLength ? query.Substring(0, MaximumRawQueryLength) : query;
            return ParsePairs(raw, null);
        }

        public static LaunchAttribution Parse(System.Collections.Generic.IDictionary<string, string> query)
        {
            if (query == null || query.Count == 0) { return Empty; }
            return ParsePairs("", query);
        }

        private static LaunchAttribution ParsePairs(string raw, System.Collections.Generic.IDictionary<string, string> map)
        {
            string kmText = null;
            string tierText = null;
            string milestoneText = null;
            if (map != null)
            {
                map.TryGetValue("inviterRecordKm", out kmText);
                map.TryGetValue("tier", out tierText);
                map.TryGetValue("milestoneId", out milestoneText);
            }
            else
            {
                string[] pairs = raw.Split('&');
                for (int i = 0; i < pairs.Length; i++)
                {
                    string pair = pairs[i];
                    int eq = pair.IndexOf('=');
                    if (eq <= 0) { continue; }
                    string key = pair.Substring(0, eq);
                    string value = pair.Substring(eq + 1);
                    if (string.Equals(key, "inviterRecordKm", StringComparison.Ordinal)) { kmText = value; }
                    else if (string.Equals(key, "tier", StringComparison.Ordinal)) { tierText = value; }
                    else if (string.Equals(key, "milestoneId", StringComparison.Ordinal)) { milestoneText = value; }
                }
            }

            bool hasRecord = false;
            double km = 0.0;
            if (!string.IsNullOrEmpty(kmText) && double.TryParse(kmText, System.Globalization.NumberStyles.Float,
                    System.Globalization.CultureInfo.InvariantCulture, out double parsedKm)
                && !double.IsNaN(parsedKm) && !double.IsInfinity(parsedKm) && parsedKm >= 0.0 && parsedKm <= 1000000000.0)
            {
                hasRecord = true;
                km = parsedKm;
            }

            int tier = 0;
            if (!string.IsNullOrEmpty(tierText) && int.TryParse(tierText, System.Globalization.NumberStyles.Integer,
                    System.Globalization.CultureInfo.InvariantCulture, out int parsedTier) && parsedTier >= 1 && parsedTier <= 99)
            {
                tier = parsedTier;
            }

            string milestone = SanitizeToken(milestoneText);
            if (!hasRecord && tier == 0 && milestone.Length == 0) { return Empty; }
            return new LaunchAttribution(raw, hasRecord, km, tier, milestone);
        }

        private static string SanitizeToken(string value)
        {
            if (string.IsNullOrEmpty(value)) { return ""; }
            int limit = Math.Min(value.Length, MaximumMilestoneIdLength);
            var buffer = new System.Text.StringBuilder(limit);
            for (int i = 0; i < limit; i++)
            {
                char c = value[i];
                bool safe = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '-';
                if (!safe) { break; }
                buffer.Append(c);
            }
            return buffer.ToString();
        }
    }
}
