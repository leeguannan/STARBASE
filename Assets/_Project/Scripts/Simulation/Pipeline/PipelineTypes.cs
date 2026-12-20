using System;
using Starbase.Data;
using Starbase.Data.Configuration;

namespace Starbase.Simulation.Pipeline
{
    public enum FacilityKind
    {
        Vab = 0,
        LaunchPad = 1,
        Recovery = 2
    }

    public enum BottleneckState
    {
        BALANCED = 0,
        BOTTLENECK_VAB = 1,
        BOTTLENECK_PAD = 2,
        BOTTLENECK_RECOVERY = 3
    }

    public enum RecoveryOutcome
    {
        Recovered = 0,
        RUD = 1
    }

    /// <summary>Deterministic seam for the recovery fault roll.</summary>
    public interface IRandomSource
    {
        double NextUnit();
    }

    public sealed class SystemRandomSource : IRandomSource
    {
        private readonly Random _random;

        public SystemRandomSource(int? seed = null)
        {
            _random = seed.HasValue ? new Random(seed.Value) : new Random();
        }

        public double NextUnit()
        {
            return _random.NextDouble();
        }
    }

    /// <summary>An assembled, flight-configured vehicle produced by a VAB bay.</summary>
    public sealed class RocketInstance
    {
        internal RocketInstance(RocketConfig definition, int serialNumber, double qualityMultiplier)
        {
            Definition = definition;
            SerialNumber = serialNumber;
            QualityMultiplier = qualityMultiplier;
        }

        public RocketConfig Definition { get; private set; }
        public int SerialNumber { get; private set; }
        public double QualityMultiplier { get; private set; }
        public BigDouble BaseLaunchValue { get; internal set; }
        public bool SupportsRecoveryInUse { get; internal set; }
        /// <summary>True only for a vehicle assembled while certified crewed mode was active.</summary>
        public bool Crewed { get; internal set; }
        public int CrewCount { get; internal set; }
        public double CrewedReliability { get; internal set; }
        public double CrewedRevenueMultiplier { get; internal set; } = 1.0;
        public bool CrewedEscapeAborted { get; internal set; }
        internal bool CrewedSuccessRewarded { get; set; }
        /// <summary>Automatic flight altitude captured when this vehicle left its assembly bay.</summary>
        public double AutomaticHeightKm { get; internal set; }
    }

    public sealed class RocketPerformanceResult
    {
        internal RocketPerformanceResult(
            double theoreticalMaxHeightKm,
            double automaticHeightKm,
            double reliability,
            bool crewManifestComplete,
            bool canLaunchCrewed,
            double fairingIncomeMultiplier)
        {
            TheoreticalMaxHeightKm = theoreticalMaxHeightKm;
            AutomaticHeightKm = automaticHeightKm;
            Reliability = reliability;
            CrewManifestComplete = crewManifestComplete;
            CanLaunchCrewed = canLaunchCrewed;
            FairingIncomeMultiplier = fairingIncomeMultiplier;
        }

        public double TheoreticalMaxHeightKm { get; private set; }
        public double AutomaticHeightKm { get; private set; }
        public double Reliability { get; private set; }
        public bool CrewManifestComplete { get; private set; }
        public bool CanLaunchCrewed { get; private set; }
        /// <summary>Commercial payload multiplier contributed by Fairing upgrades above the initial level.</summary>
        public double FairingIncomeMultiplier { get; private set; }
    }
}
