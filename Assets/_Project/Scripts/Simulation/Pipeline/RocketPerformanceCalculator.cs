using System;
using Starbase.Data.Configuration;

namespace Starbase.Simulation.Pipeline
{
    /// <summary>Stateless evaluation of the rocket height and reliability design equations.</summary>
    public sealed class RocketPerformanceCalculator
    {
        private readonly PipelineRules _rules;

        public RocketPerformanceCalculator(PipelineRules rules)
        {
            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
        }

        public RocketPerformanceResult Evaluate(
            RocketConfig rocket,
            double engineLevel = -1.0,
            double tankLevel = -1.0,
            double aerodynamicsLevel = -1.0,
            double avionicsLevel = -1.0,
            double padSafetyLevel = -1.0,
            bool hasCrewPod = false,
            bool hasEscapeTower = false,
            bool crewed = false,
            double fairingLevel = -1.0,
            double reliabilityBonus = 0.0)
        {
            if (rocket == null)
            {
                throw new ArgumentNullException(nameof(rocket));
            }

            double engine = ResolveLevel(engineLevel, _rules.InitialEngineLevel, nameof(engineLevel));
            double tank = ResolveLevel(tankLevel, _rules.InitialTankLevel, nameof(tankLevel));
            double aero = ResolveLevel(aerodynamicsLevel, _rules.InitialAerodynamicsLevel, nameof(aerodynamicsLevel));
            double avionics = ResolveLevel(avionicsLevel, _rules.InitialAvionicsLevel, nameof(avionicsLevel));
            double padSafety = ResolveLevel(padSafetyLevel, _rules.InitialPadSafetyLevel, nameof(padSafetyLevel));
            double fairing = ResolveLevel(fairingLevel, _rules.InitialFairingLevel, nameof(fairingLevel));

            double height = rocket.BaseAltitudeKm
                * (1.0 + _rules.EngineHeightPerLevel * engine)
                * (1.0 + _rules.TankHeightPerLevel * tank)
                * (1.0 + _rules.AerodynamicsHeightPerLevel * aero);
            double autoHeight = height * _rules.AutomaticHeightFactor;
            if (double.IsNaN(reliabilityBonus) || double.IsInfinity(reliabilityBonus) || reliabilityBonus < 0.0)
            { throw new ArgumentOutOfRangeException(nameof(reliabilityBonus)); }
            double reliability = Math.Min(
                _rules.ReliabilityCap,
                rocket.BaseReliability
                    + _rules.AvionicsReliabilityPerLevel * avionics
                    + _rules.AerodynamicsReliabilityPerLevel * aero
                    + _rules.PadSafetyReliabilityPerLevel * padSafety
                    + reliabilityBonus);
            bool manifest = hasCrewPod && hasEscapeTower;
            bool canLaunchCrewed = rocket.SupportsCrew
                && reliability >= _rules.CrewedReliabilityThreshold
                && manifest;
            double fairingIncome = 1.0 + _rules.FairingIncomePerLevel * Math.Max(0.0, fairing - _rules.InitialFairingLevel);

            if (!double.IsNaN(height) && !double.IsInfinity(height) && height > 0.0
                && !double.IsNaN(autoHeight) && !double.IsInfinity(autoHeight) && autoHeight > 0.0
                && !double.IsNaN(reliability) && !double.IsInfinity(reliability) && reliability >= 0.0
                && !double.IsNaN(fairingIncome) && !double.IsInfinity(fairingIncome) && fairingIncome > 0.0)
            {
                return new RocketPerformanceResult(height, autoHeight, reliability, manifest, canLaunchCrewed, fairingIncome);
            }

            throw new InvalidOperationException("Rocket performance inputs produced a non-finite result.");
        }

        public void EnsureCrewedLaunchAllowed(RocketPerformanceResult performance, RocketConfig rocket, bool crewed)
        {
            if (performance == null)
            {
                throw new ArgumentNullException(nameof(performance));
            }

            if (!crewed)
            {
                return;
            }

            if (rocket == null)
            {
                throw new ArgumentNullException(nameof(rocket));
            }

            if (!rocket.SupportsCrew || !performance.CanLaunchCrewed)
            {
                throw new InvalidOperationException(
                    "Crewed launch requires a crew-rated rocket, CrewPod, EscapeTower, and reliability >= "
                    + _rules.CrewedReliabilityThreshold + ".");
            }
        }

        private static double ResolveLevel(double requested, double fallback, string name)
        {
            double value = requested < 0.0 ? fallback : requested;
            if (double.IsNaN(value) || double.IsInfinity(value) || value < 0.0)
            {
                throw new ArgumentOutOfRangeException(name, "Component level must be finite and non-negative.");
            }

            return value;
        }
    }
}
