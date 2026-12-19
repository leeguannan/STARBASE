using System;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Simulation.Pipeline;

namespace Starbase.Tests.EditMode
{
    [TestFixture]
    public sealed class PipelineFacilityTests
    {
        [Test]
        public void NominalThroughput_MatchesConfiguredRpmFormulas()
        {
            var pipeline = PipelineTestBed.Create();

            Assert.That(pipeline.Vab.Slots, Is.EqualTo(1));
            Assert.That(pipeline.Launch.Slots, Is.EqualTo(1));
            Assert.That(pipeline.Recovery.Slots, Is.EqualTo(1));
            Assert.That(pipeline.Vab.CycleTimeSeconds, Is.EqualTo(8.0).Within(1e-12));
            Assert.That(pipeline.Vab.Rpm, Is.EqualTo(60.0 * 1 / 8.0).Within(1e-12));
            Assert.That(pipeline.Launch.CycleTimeSeconds, Is.EqualTo(10.0).Within(1e-12));
            Assert.That(pipeline.Launch.Rpm, Is.EqualTo(6.0).Within(1e-12));
            Assert.That(pipeline.Recovery.IsUnlocked, Is.False);
            Assert.That(pipeline.Recovery.CycleTimeSeconds, Is.EqualTo(12.0).Within(1e-12));
            Assert.That(pipeline.Recovery.Rpm, Is.EqualTo(5.0).Within(1e-12));
            Assert.That(pipeline.RecoveryRpm, Is.Zero);
            Assert.That(pipeline.VabRpm, Is.EqualTo(7.5).Within(1e-12));
            Assert.That(pipeline.PadRpm, Is.EqualTo(6.0).Within(1e-12));
        }

        [TestCase(FacilityKind.Vab, 150.0, 8.0, 0.18, 1.0)]
        [TestCase(FacilityKind.LaunchPad, 200.0, 10.0, 0.16, 1.0)]
        [TestCase(FacilityKind.Recovery, 260.0, 12.0, 0.17, 1.0)]
        public void SpeedUpgrade_DebitsCostAndAcceleratesNextCycle(
            FacilityKind kind, double baseCost, double baseCycle, double reduction, double initialMultiplier)
        {
            var pipeline = PipelineTestBed.Create(BigDouble.FromDouble(10000));
            ProductionFacility facility = Facility(pipeline, kind);
            double initialRpm = facility.Rpm;
            BigDouble initialCash = pipeline.Economy.Cash;

            Assert.That(facility.TryUpgradeSpeed(), Is.True);

            Assert.That(facility.Level, Is.EqualTo(2));
            Assert.That((initialCash - pipeline.Economy.Cash).ToDouble(), Is.EqualTo(baseCost).Within(1e-9));
            Assert.That(facility.CycleTimeSeconds,
                Is.EqualTo(baseCycle / (1.0 + reduction)).Within(1e-12));
            Assert.That(facility.Rpm, Is.GreaterThan(initialRpm));
            Assert.That(facility.Rpm, Is.EqualTo(60.0 * facility.Slots / facility.CycleTimeSeconds).Within(1e-12));
            Assert.That(facility.SpeedUpgradeCost.ToDouble(),
                Is.EqualTo(baseCost * 1.18).Within(1e-8));
            Assert.That(initialMultiplier, Is.EqualTo(1.0));
        }

        [TestCase(FacilityKind.Vab, 300.0)]
        [TestCase(FacilityKind.LaunchPad, 500.0)]
        [TestCase(FacilityKind.Recovery, 400.0)]
        public void BenefitUpgrade_UsesExponentialCostCurve_AndRaisesMultiplier(FacilityKind kind, double baseCost)
        {
            var pipeline = PipelineTestBed.Create(BigDouble.FromDouble(1000000));
            ProductionFacility facility = Facility(pipeline, kind);
            double before = facility.BenefitMultiplier;
            BigDouble cash = pipeline.Economy.Cash;

            Assert.That(facility.TryUpgradeBenefit(), Is.True);
            Assert.That((cash - pipeline.Economy.Cash).ToDouble(), Is.EqualTo(baseCost).Within(1e-9));
            Assert.That(facility.Level, Is.EqualTo(2));
            Assert.That(facility.BenefitMultiplier, Is.GreaterThan(before));
            Assert.That(facility.BenefitUpgradeCost.ToDouble(),
                Is.EqualTo(baseCost * 1.28).Within(1e-8));

            cash = pipeline.Economy.Cash;
            Assert.That(facility.TryUpgradeBenefit(), Is.True);
            Assert.That((cash - pipeline.Economy.Cash).ToDouble(),
                Is.EqualTo(baseCost * 1.28).Within(1e-8));
            Assert.That(facility.Level, Is.EqualTo(3));
        }

        [Test]
        public void FacilityBenefitCurves_MatchConfiguredQualityPayloadAndReuseValues()
        {
            var pipeline = PipelineTestBed.Create(BigDouble.FromDouble(1e9));

            Assert.That(pipeline.Vab.QualityMultiplier, Is.EqualTo(1.0).Within(1e-12));
            Assert.That(pipeline.Launch.BenefitMultiplier, Is.EqualTo(1.0).Within(1e-12));
            Assert.That(pipeline.Recovery.ReuseCashRatio, Is.EqualTo(0.30).Within(1e-12));

            Assert.That(pipeline.Vab.TryUpgradeBenefit(), Is.True);
            Assert.That(pipeline.Vab.QualityMultiplier, Is.EqualTo(1.15).Within(1e-12));

            Assert.That(pipeline.Launch.TryUpgradeBenefit(), Is.True);
            Assert.That(pipeline.Launch.BenefitMultiplier, Is.EqualTo(1.22).Within(1e-12));
            Assert.That(pipeline.Launch.TryUpgradeBenefit(), Is.True);
            Assert.That(pipeline.Launch.BenefitMultiplier, Is.EqualTo(1.22 * 1.22).Within(1e-12));

            for (int i = 0; i < 24; i++)
            {
                Assert.That(pipeline.Recovery.TryUpgradeBenefit(), Is.True);
            }

            Assert.That(pipeline.Recovery.Level, Is.EqualTo(25));
            Assert.That(pipeline.Recovery.ReuseCashRatio, Is.EqualTo(0.90).Within(1e-12),
                "Reuse ratio must clamp to its configured 0.90 cap.");
        }

        [TestCase(FacilityKind.Vab, 5, 2500.0, 8.0, 0.18)]
        [TestCase(FacilityKind.LaunchPad, 8, 12000.0, 10.0, 0.16)]
        [TestCase(FacilityKind.Recovery, 10, 30000.0, 12.0, 0.17)]
        public void SlotExpansion_RequiresLevel_DebitsFixedCost_AndRaisesThroughput(
            FacilityKind kind, int requiredLevel, double cost, double baseCycle, double reduction)
        {
            var pipeline = PipelineTestBed.Create(BigDouble.FromDouble(1e9));
            ProductionFacility facility = Facility(pipeline, kind);
            Assert.That(facility.TryUpgradeNextSlot(), Is.False, "Locked slot must not be purchasable early.");
            Assert.That(facility.Slots, Is.EqualTo(1));

            while (facility.Level < requiredLevel)
            {
                Assert.That(facility.TryUpgradeSpeed(), Is.True);
            }

            double cycle = Math.Max(facility.Config.Speed.MinimumCycleTimeSec,
                baseCycle / (1.0 + reduction * (requiredLevel - 1)));
            Assert.That(facility.CycleTimeSeconds, Is.EqualTo(cycle).Within(1e-12));
            double beforeSlotRpm = facility.Rpm;
            BigDouble beforeCost = pipeline.Economy.Cash;
            Assert.That(facility.TryUpgradeNextSlot(), Is.True);
            Assert.That((beforeCost - pipeline.Economy.Cash).ToDouble(), Is.EqualTo(cost).Within(1e-6));
            Assert.That(facility.Slots, Is.EqualTo(2));
            double afterRpm = facility.Rpm;
            Assert.That(afterRpm, Is.EqualTo(beforeSlotRpm * 2.0).Within(1e-10));
            Assert.That(afterRpm, Is.EqualTo(120.0 / cycle).Within(1e-10));
        }

        [Test]
        public void VabSecondSlot_StartsParallelAssembly_AndBothBaysComplete()
        {
            var pipeline = PipelineTestBed.Create(BigDouble.FromDouble(1e9));
            while (pipeline.Vab.Level < 5)
            {
                Assert.That(pipeline.Vab.TryUpgradeSpeed(), Is.True);
            }

            Assert.That(pipeline.Vab.TryUpgradeNextSlot(), Is.True);
            int assembled = 0;
            pipeline.OnRocketAssembled += (sender, args) =>
            {
                assembled++;
                pipeline.Vab.CanStartAssembly = () => false;
            };
            pipeline.Tick(0.0);
            Assert.That(pipeline.Vab.Slots, Is.EqualTo(2));
            Assert.That(pipeline.Vab.BusyBayCount, Is.EqualTo(2));
            Assert.That(pipeline.Vab.IdleBayCount, Is.Zero);
            double cycle = pipeline.Vab.CycleTimeSeconds;
            Assert.That(cycle, Is.EqualTo(8.0 / (1.0 + 0.18 * 4)).Within(1e-12));
            Assert.That(pipeline.Vab.RemainingSeconds(0), Is.EqualTo(cycle).Within(1e-12));
            Assert.That(pipeline.Vab.RemainingSeconds(1), Is.EqualTo(cycle).Within(1e-12));

            PipelineTestBed.Advance(pipeline, cycle + 0.2, 0.02);

            Assert.That(assembled, Is.EqualTo(2));
            Assert.That(pipeline.Vab.BusyBayCount, Is.Zero);
        }

        [Test]
        public void InsufficientFunds_DoesNotMutateFacilityOrCash()
        {
            var pipeline = PipelineTestBed.Create(BigDouble.Zero);
            ProductionFacility[] facilities = { pipeline.Vab, pipeline.Launch, pipeline.Recovery };
            foreach (ProductionFacility facility in facilities)
            {
                Assert.That(facility.TryUpgradeSpeed(), Is.False);
                Assert.That(facility.TryUpgradeBenefit(), Is.False);
                Assert.That(facility.TryUpgradeNextSlot(), Is.False);
                Assert.That(facility.Level, Is.EqualTo(1));
                Assert.That(facility.Slots, Is.EqualTo(1));
                Assert.That(pipeline.Economy.Cash.IsZero, Is.True);
            }
        }

        [Test]
        public void SpeedCurve_ClampsAtMinimumCycleTime()
        {
            var pipeline = PipelineTestBed.Create(BigDouble.FromDouble(1e30));
            for (int i = 0; i < 50 && pipeline.Vab.Level < pipeline.Vab.MaxLevel; i++)
            {
                Assert.That(pipeline.Vab.TryUpgradeSpeed(), Is.True);
            }

            Assert.That(pipeline.Vab.Level, Is.EqualTo(51));
            Assert.That(pipeline.Vab.CycleTimeSeconds,
                Is.EqualTo(pipeline.Vab.Config.Speed.MinimumCycleTimeSec).Within(1e-12));
            Assert.That(pipeline.Vab.Rpm, Is.EqualTo(60.0 / 1.2).Within(1e-12));
        }

        [Test]
        public void VabAndLaunch_ObserveTickClockAndDebitNothingForAssembly()
        {
            var pipeline = PipelineTestBed.Create(BigDouble.FromDouble(1000));
            BigDouble cash = pipeline.Economy.Cash;
            int assembled = 0;
            pipeline.OnRocketAssembled += (sender, args) =>
            {
                assembled++;
                pipeline.Vab.CanStartAssembly = () => false;
            };
            pipeline.Tick(0.0);
            Assert.That(pipeline.Vab.BusyBayCount, Is.EqualTo(1));
            Assert.That(pipeline.Launch.QueueCount, Is.Zero);

            PipelineTestBed.Advance(pipeline, 4.0, 0.25);
            Assert.That(assembled, Is.Zero);
            Assert.That(pipeline.Vab.RemainingSeconds(0), Is.EqualTo(4.0).Within(1e-9));

            PipelineTestBed.Advance(pipeline, 4.0, 0.25);
            Assert.That(assembled, Is.EqualTo(1));
            Assert.That(pipeline.Vab.BusyBayCount, Is.Zero);
            Assert.That(pipeline.Economy.Cash, Is.EqualTo(cash));
            Assert.That(pipeline.Launch.QueueCount, Is.Zero,
                "The completed vehicle enters the queue and the idle pad dispatches it at the same instant.");
            Assert.That(pipeline.Launch.ActiveFlightCount, Is.EqualTo(1));
        }

        [TestCase(-0.1)]
        [TestCase(double.NaN)]
        [TestCase(double.PositiveInfinity)]
        public void InvalidDeltaTime_IsRejected(double deltaTime)
        {
            var pipeline = PipelineTestBed.Create();
            Throws<ArgumentOutOfRangeException>(() => pipeline.Tick(deltaTime));
            Throws<ArgumentOutOfRangeException>(() => pipeline.Vab.Tick(deltaTime));
            Throws<ArgumentOutOfRangeException>(() => pipeline.Launch.Tick(deltaTime));
            Throws<ArgumentOutOfRangeException>(() => pipeline.Recovery.Tick(deltaTime));
        }

        [Test]
        public void MaxLevel_StopsUpgradesWithoutCharging()
        {
            var pipeline = PipelineTestBed.Create(BigDouble.FromDouble(1e80));
            while (pipeline.Launch.Level < pipeline.Launch.MaxLevel)
            {
                Assert.That(pipeline.Launch.TryUpgradeSpeed(), Is.True);
            }

            BigDouble cash = pipeline.Economy.Cash;
            Assert.That(pipeline.Launch.TryUpgradeSpeed(), Is.False);
            Assert.That(pipeline.Launch.TryUpgradeBenefit(), Is.False);
            Assert.That(pipeline.Economy.Cash, Is.EqualTo(cash));
            Assert.That(pipeline.Launch.Level, Is.EqualTo(pipeline.Launch.MaxLevel));
        }

        [Test]
        public void Economy_RejectsNegativeOpeningCashAndNegativeTransactions()
        {
            Throws<ArgumentOutOfRangeException>(() => new EconomyState(BigDouble.FromLong(-1)));
            var economy = new EconomyState(BigDouble.FromLong(10));
            Assert.That(economy.TryDebit(BigDouble.FromLong(11)), Is.False);
            Assert.That(economy.Cash.ToDouble(), Is.EqualTo(10.0));
            Throws<ArgumentOutOfRangeException>(() => economy.Credit(BigDouble.FromLong(-1)));
            Throws<ArgumentOutOfRangeException>(() => economy.CreditScience(-1.0));
            Assert.That(economy.Cash.ToDouble(), Is.EqualTo(10.0));
            Assert.That(economy.Science, Is.Zero);
        }

        [Test]
        public void Economy_KeepsCashArbitraryPrecision_AndRejectsScienceOverflow()
        {
            var economy = new EconomyState(BigDouble.FromDouble(1e308));
            economy.Credit(BigDouble.FromDouble(1e308));
            Assert.That(economy.Cash.IsFinite, Is.True);
            Assert.That(economy.Cash.Mantissa, Is.EqualTo(2.0).Within(1e-12));
            Assert.That(economy.Cash.Exponent, Is.EqualTo(308));

            economy.CreditScience(double.MaxValue);
            Throws<OverflowException>(() => economy.CreditScience(double.MaxValue));
            Assert.That(double.IsFinite(economy.Science), Is.True);

        }

        private static ProductionFacility Facility(PipelineOrchestrator pipeline, FacilityKind kind)
        {
            switch (kind)
            {
                case FacilityKind.Vab:
                    return pipeline.Vab;
                case FacilityKind.LaunchPad:
                    return pipeline.Launch;
                case FacilityKind.Recovery:
                    return pipeline.Recovery;
                default:
                    throw new ArgumentOutOfRangeException(nameof(kind));
            }
        }

        private static T Throws<T>(Action code) where T : Exception
        {
            return Assert.Throws<T>((TestDelegate)(() => { code(); }));
        }
    }
}
