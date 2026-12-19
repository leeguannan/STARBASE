using System;
using Starbase.Data;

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
}
