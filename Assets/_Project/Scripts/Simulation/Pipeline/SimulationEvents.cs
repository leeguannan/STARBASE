using System;
using System.Collections.Generic;
using Starbase.Data;
using Starbase.Data.Configuration;

namespace Starbase.Simulation.Pipeline
{
    public sealed class RocketAssembledEventArgs : EventArgs
    {
        internal RocketAssembledEventArgs(RocketInstance rocket, BigDouble assemblyCost, double completedAtSec)
        {
            Rocket = rocket;
            AssemblyCost = assemblyCost;
            CompletedAtSec = completedAtSec;
        }

        public RocketInstance Rocket { get; private set; }
        public BigDouble AssemblyCost { get; private set; }
        public double CompletedAtSec { get; private set; }
    }

    public sealed class RocketLaunchedEventArgs : EventArgs
    {
        internal RocketLaunchedEventArgs(RocketInstance rocket, int padSlot, double launchedAtSec)
        {
            Rocket = rocket;
            PadSlot = padSlot;
            LaunchedAtSec = launchedAtSec;
        }

        public RocketInstance Rocket { get; private set; }
        public int PadSlot { get; private set; }
        public double LaunchedAtSec { get; private set; }
    }

    public sealed class LaunchStageRevenueEventArgs : EventArgs
    {
        internal LaunchStageRevenueEventArgs(
            RocketInstance rocket,
            int padSlot,
            int stageIndex,
            string stageId,
            BigDouble amount,
            double eventTimeSec,
            bool isFinalStage)
        {
            Rocket = rocket;
            PadSlot = padSlot;
            StageIndex = stageIndex;
            StageId = stageId;
            Amount = amount;
            EventTimeSec = eventTimeSec;
            IsFinalStage = isFinalStage;
        }

        public RocketInstance Rocket { get; private set; }
        public int PadSlot { get; private set; }
        public int StageIndex { get; private set; }
        public string StageId { get; private set; }
        public BigDouble Amount { get; private set; }
        public double EventTimeSec { get; private set; }
        public bool IsFinalStage { get; private set; }
    }

    public sealed class BoosterLandingStartedEventArgs : EventArgs
    {
        internal BoosterLandingStartedEventArgs(RocketInstance booster, double startedAtSec)
        {
            Booster = booster;
            StartedAtSec = startedAtSec;
        }

        public RocketInstance Booster { get; private set; }
        public double StartedAtSec { get; private set; }
    }

    public sealed class BoosterRecoveredEventArgs : EventArgs
    {
        internal BoosterRecoveredEventArgs(
            RocketInstance booster,
            RecoveryOutcome outcome,
            BigDouble cashReward,
            double scienceReward,
            double completedAtSec)
        {
            Booster = booster;
            Outcome = outcome;
            CashReward = cashReward;
            ScienceReward = scienceReward;
            CompletedAtSec = completedAtSec;
        }

        public RocketInstance Booster { get; private set; }
        public RecoveryOutcome Outcome { get; private set; }
        public BigDouble CashReward { get; private set; }
        public double ScienceReward { get; private set; }
        public double CompletedAtSec { get; private set; }
    }

    /// <summary>
    /// Reports a booster abandoned at orbital insertion because the recovery
    /// queue was full. Overflowed boosters receive neither recovery nor salvage.
    /// </summary>
    public sealed class BoosterRecoveryOverflowedEventArgs : EventArgs
    {
        internal BoosterRecoveryOverflowedEventArgs(
            RocketInstance booster,
            double eventTimeSec,
            long overflowCount)
        {
            Booster = booster;
            EventTimeSec = eventTimeSec;
            OverflowCount = overflowCount;
        }

        public RocketInstance Booster { get; private set; }
        public double EventTimeSec { get; private set; }
        public long OverflowCount { get; private set; }
    }

    public sealed class BottleneckChangedEventArgs : EventArgs
    {
        internal BottleneckChangedEventArgs(
            BottleneckState previous,
            BottleneckState current,
            double vabRpm,
            double padRpm,
            double recoveryRpm)
        {
            Previous = previous;
            Current = current;
            VabRpm = vabRpm;
            PadRpm = padRpm;
            RecoveryRpm = recoveryRpm;
        }

        public BottleneckState Previous { get; private set; }
        public BottleneckState Current { get; private set; }
        public double VabRpm { get; private set; }
        public double PadRpm { get; private set; }
        public double RecoveryRpm { get; private set; }
    }

    /// <summary>Published after a successful module purchase; all fields are post-transaction values.</summary>
    public sealed class RocketModuleUpgradedEventArgs : EventArgs
    {
        internal RocketModuleUpgradedEventArgs(RocketModuleKind module, double previousLevel, double newLevel,
            BigDouble cost, BigDouble remainingCash, RocketPerformanceResult performance, double eventTimeSec)
        {
            Module = module; PreviousLevel = previousLevel; NewLevel = newLevel; Cost = cost;
            RemainingCash = remainingCash; Performance = performance; EventTimeSec = eventTimeSec;
        }
        public RocketModuleKind Module { get; private set; }
        public double PreviousLevel { get; private set; }
        public double NewLevel { get; private set; }
        public BigDouble Cost { get; private set; }
        public BigDouble RemainingCash { get; private set; }
        public RocketPerformanceResult Performance { get; private set; }
        public double EventTimeSec { get; private set; }
    }

    /// <summary>Published when the production line switches to another generation.</summary>
    public sealed class ActiveRocketTierChangedEventArgs : EventArgs
    {
        internal ActiveRocketTierChangedEventArgs(RocketConfig previous, RocketConfig current,
            RocketPerformanceResult performance, double eventTimeSec)
        {
            Previous = previous; Current = current; Performance = performance; EventTimeSec = eventTimeSec;
        }
        public RocketConfig Previous { get; private set; }
        public RocketConfig Current { get; private set; }
        public RocketPerformanceResult Performance { get; private set; }
        public double EventTimeSec { get; private set; }
    }

    /// <summary>
    /// Published once after an altitude milestone's multiplier, research reward
    /// and gated feature have been committed. Unlocks are ordered by altitude.
    /// </summary>
    public sealed class MilestoneUnlockedEventArgs : EventArgs
    {
        internal MilestoneUnlockedEventArgs(MilestoneConfig milestone, int index, double unlockedAtSec,
            double maxAltitudeReachedKm, double incomeMultiplier, int unlockedCount,
            IReadOnlyList<string> unlockedMilestoneIds, IReadOnlyList<string> unlockedFeatures, double creditedScience)
        {
            _scienceReward = creditedScience;
            Milestone = milestone;
            Index = index;
            UnlockedAtSec = unlockedAtSec;
            MaxAltitudeReachedKm = maxAltitudeReachedKm;
            IncomeMultiplier = incomeMultiplier;
            UnlockedCount = unlockedCount;
            UnlockedMilestoneIds = unlockedMilestoneIds;
            UnlockedFeatures = unlockedFeatures;
        }

        public MilestoneConfig Milestone { get; private set; }
        public int Index { get; private set; }
        public double UnlockedAtSec { get; private set; }
        public double MaxAltitudeReachedKm { get; private set; }
        /// <summary>The new total permanent income multiplier, not the incremental factor.</summary>
        public double IncomeMultiplier { get; private set; }
        public double ScienceReward { get { return _scienceReward; } }
        private readonly double _scienceReward;
        /// <summary>All milestone ids unlocked so far, in committed order.</summary>
        public IReadOnlyList<string> UnlockedMilestoneIds { get; private set; }
        /// <summary>All configured features granted so far, in milestone order.</summary>
        public IReadOnlyList<string> UnlockedFeatures { get; private set; }
        public int UnlockedCount { get; private set; }
    }
}
