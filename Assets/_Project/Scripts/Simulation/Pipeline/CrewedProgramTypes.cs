using System;
using Starbase.Data;

namespace Starbase.Simulation.Pipeline
{
    /// <summary>Primary reason the active generation cannot enter crewed service.</summary>
    public enum CrewedCertificationFailure
    {
        None = 0,
        UnsupportedGeneration = 1,
        ReliabilityBelowThreshold = 2,
        MissingCrewPod = 3,
        MissingEscapeTower = 4
    }

    public enum CrewedModulePurchaseResult
    {
        Purchased = 0,
        AlreadyOwned = 1,
        InsufficientCash = 2,
        InsufficientScience = 3
    }

    /// <summary>Strongly typed LAS commit. CrewCasualties is always zero; no player cash is debited.</summary>
    public sealed class CrewEscapeTriggeredEventArgs : EventArgs
    {
        internal CrewEscapeTriggeredEventArgs(RocketInstance rocket, double reliability, double failureProbability,
            double randomDraw, BigDouble insurancePayout, double scienceReward, double occurredAtSec,
            long escapeSuccessCount)
        {
            Rocket = rocket;
            Reliability = reliability;
            FailureProbability = failureProbability;
            RandomDraw = randomDraw;
            InsurancePayout = insurancePayout;
            ScienceReward = scienceReward;
            OccurredAtSec = occurredAtSec;
            EscapeSuccessCount = escapeSuccessCount;
        }

        public RocketInstance Rocket { get; private set; }
        public double Reliability { get; private set; }
        public double FailureProbability { get; private set; }
        public double RandomDraw { get; private set; }
        public BigDouble InsurancePayout { get; private set; }
        public double ScienceReward { get; private set; }
        public double OccurredAtSec { get; private set; }
        public long EscapeSuccessCount { get; private set; }
        public int CrewSurvivors { get { return Rocket.CrewCount; } }
        public int CrewCasualties { get { return 0; } }
        public bool ZeroCasualties { get { return true; } }
    }

    public sealed class CrewedMissionCompletedEventArgs : EventArgs
    {
        internal CrewedMissionCompletedEventArgs(RocketInstance rocket, double revenueMultiplier,
            double reputationReward, double scienceReward, BigDouble missionValue, double completedAtSec,
            long crewedSuccessCount)
        {
            Rocket = rocket;
            RevenueMultiplier = revenueMultiplier;
            ReputationReward = reputationReward;
            ScienceReward = scienceReward;
            MissionValue = missionValue;
            CompletedAtSec = completedAtSec;
            CrewedSuccessCount = crewedSuccessCount;
        }

        public RocketInstance Rocket { get; private set; }
        public double RevenueMultiplier { get; private set; }
        public double ReputationReward { get; private set; }
        public double ScienceReward { get; private set; }
        public BigDouble MissionValue { get; private set; }
        public double CompletedAtSec { get; private set; }
        public long CrewedSuccessCount { get; private set; }
    }
}
