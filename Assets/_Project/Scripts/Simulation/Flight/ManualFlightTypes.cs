using System.Collections.Generic;
using Starbase.Data;

namespace Starbase.Simulation.Flight
{
    public enum ManualFlightPhase
    {
        Idle,
        Ignition,
        MaxQ,
        HotStaging,
        Settlement
    }

    public enum ManualFlightGrade
    {
        B,
        A,
        S
    }

    public enum ManualFlightCue
    {
        IgnitionSuccess,
        MaxQGreen,
        StagingPerfect,
        Settled
    }

    /// <summary>Immutable receipt for one committed ascent; the same instance is returned on retries.</summary>
    public sealed class ManualFlightSettlement
    {
        internal ManualFlightSettlement(long attemptId, double mIgnition, double mMaxQ, double mStaging,
            double heightMultiplier, double hMaxKm, double hManualKm, ManualFlightGrade grade,
            BigDouble cashReward, double scienceReward, int milestonesUnlocked,
            IReadOnlyList<string> unlockedMilestoneIds, bool overheated)
        {
            AttemptId = attemptId;
            MIgnition = mIgnition;
            MMaxQ = mMaxQ;
            MStaging = mStaging;
            HeightMultiplier = heightMultiplier;
            HMaxKm = hMaxKm;
            HManualKm = hManualKm;
            Grade = grade;
            CashReward = cashReward;
            ScienceReward = scienceReward;
            MilestonesUnlocked = milestonesUnlocked;
            UnlockedMilestoneIds = unlockedMilestoneIds;
            Overheated = overheated;
        }

        public long AttemptId { get; private set; }
        public double MIgnition { get; private set; }
        public double MMaxQ { get; private set; }
        public double MStaging { get; private set; }
        public double HeightMultiplier { get; private set; }
        public double HMaxKm { get; private set; }
        public double HManualKm { get; private set; }
        public ManualFlightGrade Grade { get; private set; }
        public BigDouble CashReward { get; private set; }
        public double ScienceReward { get; private set; }
        public int MilestonesUnlocked { get; private set; }
        public IReadOnlyList<string> UnlockedMilestoneIds { get; private set; }
        public bool Overheated { get; private set; }
        public bool ReachedNewMilestone { get { return MilestonesUnlocked > 0; } }
    }
}
