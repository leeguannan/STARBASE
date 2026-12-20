using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using Starbase.Data.Configuration;

namespace Starbase.Simulation.Pipeline
{
    /// <summary>
    /// Pure-C# progression authority. Altitude reports are monotonic, milestone
    /// detection is ordered, and each reward is committed atomically before its
    /// notification is published. No Unity, I/O or worker-thread dependency.
    /// </summary>
    public sealed class MilestoneTracker
    {
        private readonly MilestoneTable _table;
        private readonly EconomyState _economy;
        private readonly List<string> _unlockedIds = new List<string>();
        private readonly List<string> _unlockedFeatures = new List<string>();
        private readonly ReadOnlyCollection<string> _readOnlyUnlockedIds;
        private readonly ReadOnlyCollection<string> _readOnlyUnlockedFeatures;

        public MilestoneTracker(MilestoneTable table, EconomyState economy)
        {
            _table = table ?? throw new ArgumentNullException(nameof(table));
            _economy = economy ?? throw new ArgumentNullException(nameof(economy));
            _readOnlyUnlockedIds = _unlockedIds.AsReadOnly();
            _readOnlyUnlockedFeatures = _unlockedFeatures.AsReadOnly();
        }

        public int Count { get { return _table.Milestones.Count; } }
        public int UnlockedCount { get { return _unlockedIds.Count; } }
        public bool IsComplete { get { return UnlockedCount == Count; } }
        public IReadOnlyList<string> UnlockedMilestoneIds { get { return _readOnlyUnlockedIds; } }
        public IReadOnlyList<string> UnlockedFeatures { get { return _readOnlyUnlockedFeatures; } }
        public double MaxAltitudeReachedKm { get; private set; }
        public double TotalIncomeMultiplier { get { return _economy.MilestoneMultiplier; } }

        /// <summary>The first locked milestone in ascending altitude order, or null when complete.</summary>
        public MilestoneConfig NextMilestone
        {
            get
            {
                IReadOnlyList<MilestoneConfig> rows = _table.Milestones;
                for (int i = 0; i < rows.Count; i++)
                {
                    if (!IsUnlocked(rows[i].Id)) { return rows[i]; }
                }

                return null;
            }
        }

        /// <summary>Published after the cumulative multiplier and science reward are visible in the ledger.</summary>
        public event EventHandler<MilestoneUnlockedEventArgs> OnMilestoneUnlocked;

        public MilestoneConfig MilestoneAt(int index)
        {
            if (index < 0 || index >= Count) { throw new ArgumentOutOfRangeException(nameof(index)); }
            return _table.Milestones[index];
        }

        public bool IsUnlocked(string milestoneId)
        {
            return milestoneId != null && _unlockedIds.Contains(milestoneId);
        }

        /// <summary>
        /// Records the highest altitude ever reached and unlocks every still-locked
        /// target at or below it in configured order. Calling again with a lower
        /// altitude never regresses progress or grants a second reward.
        /// </summary>
        /// <returns>True when at least one new milestone was committed.</returns>
        public bool ReportAltitude(double altitudeKm, double eventTimeSec = 0.0)
        {
            RequireNonNegativeFinite(altitudeKm, nameof(altitudeKm));
            RequireNonNegativeFinite(eventTimeSec, nameof(eventTimeSec));
            if (altitudeKm > MaxAltitudeReachedKm) { MaxAltitudeReachedKm = altitudeKm; }

            bool unlockedAny = false;
            IReadOnlyList<MilestoneConfig> rows = _table.Milestones;
            for (int i = 0; i < rows.Count; i++)
            {
                MilestoneConfig config = rows[i];
                double? target = config.TargetAltitudeKm;
                if (!target.HasValue || target.Value > MaxAltitudeReachedKm || IsUnlocked(config.Id)) { continue; }
                Commit(config, i, eventTimeSec);
                unlockedAny = true;
            }

            return unlockedAny;
        }

        /// <summary>
        /// Administrative grant retained for legacy saves and tooling. It does not
        /// fabricate flight altitude and may intentionally skip an earlier target.
        /// </summary>
        public bool UnlockExplicit(string milestoneId, double eventTimeSec = 0.0)
        {
            RequireNonNegativeFinite(eventTimeSec, nameof(eventTimeSec));
            IReadOnlyList<MilestoneConfig> rows = _table.Milestones;
            for (int i = 0; i < rows.Count; i++)
            {
                if (!string.Equals(rows[i].Id, milestoneId, StringComparison.Ordinal)) { continue; }
                if (IsUnlocked(milestoneId)) { return false; }
                Commit(rows[i], i, eventTimeSec);
                return true;
            }

            throw new ArgumentException("Unknown milestone '" + milestoneId + "'.", nameof(milestoneId));
        }

        internal bool CanRestore(double maxAltitudeKm, IReadOnlyList<string> unlockedIds)
        {
            if (double.IsNaN(maxAltitudeKm) || double.IsInfinity(maxAltitudeKm) || maxAltitudeKm < 0.0 || unlockedIds == null) { return false; }
            var seen = new HashSet<string>(StringComparer.Ordinal);
            for (int i = 0; i < unlockedIds.Count; i++)
            {
                string id = unlockedIds[i];
                if (id == null || !seen.Add(id)) { return false; }
                bool known = false;
                for (int j = 0; j < _table.Milestones.Count; j++)
                {
                    if (string.Equals(_table.Milestones[j].Id, id, StringComparison.Ordinal)) { known = true; break; }
                }
                if (!known) { return false; }
            }
            return true;
        }

        /// <summary>Loads earned history without replaying rewards or publishing unlock events.</summary>
        internal void Restore(double maxAltitudeKm, IReadOnlyList<string> unlockedIds)
        {
            if (!CanRestore(maxAltitudeKm, unlockedIds))
            {
                throw new ArgumentException("Saved milestone history is invalid.");
            }
            var seen = new HashSet<string>(unlockedIds, StringComparer.Ordinal);
            _unlockedIds.Clear();
            _unlockedFeatures.Clear();
            IReadOnlyList<MilestoneConfig> rows = _table.Milestones;
            for (int i = 0; i < rows.Count; i++)
            {
                if (!seen.Contains(rows[i].Id)) { continue; }
                _unlockedIds.Add(rows[i].Id);
                _unlockedFeatures.Add(rows[i].UnlockFeature);
            }
            MaxAltitudeReachedKm = maxAltitudeKm;
        }

        private void Commit(MilestoneConfig config, int index, double eventTimeSec)
        {
            _unlockedIds.Add(config.Id);
            _unlockedFeatures.Add(config.UnlockFeature);
            _economy.MultiplyMilestoneIncome(config.PermanentIncomeMultiplier);
            double creditedScience = _economy.ScienceRewardValue(config.ScienceReward);
            _economy.CreditScience(config.ScienceReward);
            EventHandler<MilestoneUnlockedEventArgs> handler = OnMilestoneUnlocked;
            if (handler != null)
            {
                // The event carries an independent snapshot: later unlocks must not
                // rewrite the history observed by a queued presentation subscriber.
                handler(this, new MilestoneUnlockedEventArgs(config, index, eventTimeSec,
                    MaxAltitudeReachedKm, _economy.MilestoneMultiplier, _unlockedIds.Count,
                    _unlockedIds.ToArray(), _unlockedFeatures.ToArray(), creditedScience));
            }
        }

        private static void RequireNonNegativeFinite(double value, string parameterName)
        {
            if (double.IsNaN(value) || double.IsInfinity(value) || value < 0.0)
            {
                throw new ArgumentOutOfRangeException(parameterName, "Value must be finite and non-negative.");
            }
        }
    }
}
