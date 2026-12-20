using System;
using System.Collections.Generic;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Simulation.Flight;
using Starbase.Simulation.Pipeline;

namespace Starbase.Tests.EditMode
{
    [TestFixture]
    public sealed class ManualFlightTests
    {
        private const double FrameStepSec = 1.0 / 60.0;

        [Test]
        public void ManualFlightConfig_ExposesEveryAuthoredCoefficient()
        {
            ManualFlightRules rules = PipelineTestBed.Rules.ManualFlight;
            Assert.That(rules.IntegrationStepSec, Is.EqualTo(0.01).Within(1e-12));
            Assert.That(rules.Ignition.DurationSec, Is.EqualTo(5.0).Within(1e-12));
            Assert.That(rules.Ignition.ChargeRatePerSec, Is.EqualTo(0.55).Within(1e-12));
            Assert.That(rules.Ignition.GreenMin, Is.EqualTo(0.72).Within(1e-12));
            Assert.That(rules.Ignition.GreenMax, Is.EqualTo(0.88).Within(1e-12));
            Assert.That(rules.MaxQ.DurationSec, Is.EqualTo(13.0).Within(1e-12));
            Assert.That(rules.MaxQ.InitialPressure, Is.EqualTo(0.32).Within(1e-12));
            Assert.That(rules.MaxQ.RisePerSec, Is.EqualTo(0.32).Within(1e-12));
            Assert.That(rules.MaxQ.FallPerSec, Is.EqualTo(0.24).Within(1e-12));
            Assert.That(rules.MaxQ.GreenMin, Is.EqualTo(0.55).Within(1e-12));
            Assert.That(rules.MaxQ.GreenMax, Is.EqualTo(0.78).Within(1e-12));
            Assert.That(rules.MaxQ.OverheatRatePerSec, Is.EqualTo(0.55).Within(1e-12));
            Assert.That(rules.MaxQ.CoolRatePerSec, Is.EqualTo(0.30).Within(1e-12));
            Assert.That(rules.MaxQ.OutsidePenaltyPerSec, Is.EqualTo(0.10).Within(1e-12));
            Assert.That(rules.MaxQ.OverheatPenalty, Is.EqualTo(0.20).Within(1e-12));
            Assert.That(rules.MaxQ.ThermalTripScore, Is.EqualTo(0.20).Within(1e-12));
            Assert.That(rules.Staging.BurnDurationSec, Is.EqualTo(8.0).Within(1e-12));
            Assert.That(rules.Staging.GreenMin, Is.EqualTo(0.76).Within(1e-12));
            Assert.That(rules.Staging.GreenMax, Is.EqualTo(0.86).Within(1e-12));
            Assert.That(rules.Staging.EarlyFloorScore, Is.EqualTo(0.08).Within(1e-12));
            Assert.That(rules.Staging.DepletedScore, Is.EqualTo(0.05).Within(1e-12));
            Assert.That(rules.Staging.EarlyCurveExponent, Is.EqualTo(2.5).Within(1e-12));
            Assert.That(rules.Staging.LateCurveExponent, Is.EqualTo(2.0).Within(1e-12));
            ManualFlightSettlementRules settle = rules.Settlement;
            Assert.That(settle.BaseHeightFactor, Is.EqualTo(0.85).Within(1e-12));
            Assert.That(settle.IgnitionHeightWeight, Is.EqualTo(0.15).Within(1e-12));
            Assert.That(settle.MaxQHeightWeight, Is.EqualTo(0.20).Within(1e-12));
            Assert.That(settle.StagingHeightWeight, Is.EqualTo(0.30).Within(1e-12));
            Assert.That(settle.MinimumHeightFactor, Is.EqualTo(0.85).Within(1e-12));
            Assert.That(settle.MaximumHeightFactor, Is.EqualTo(1.50).Within(1e-12));
            Assert.That(settle.GradeSThreshold, Is.EqualTo(1.38).Within(1e-12));
            Assert.That(settle.GradeAThreshold, Is.EqualTo(1.15).Within(1e-12));
            Assert.That(settle.CashMultiplierMin, Is.EqualTo(2.0).Within(1e-12));
            Assert.That(settle.CashMultiplierMax, Is.EqualTo(3.5).Within(1e-12));
            Assert.That(settle.ScienceMin, Is.EqualTo(6.0).Within(1e-12));
            Assert.That(settle.ScienceMax, Is.EqualTo(18.0).Within(1e-12));
            Assert.That(rules.MaxQ.TapThrottleSec, Is.EqualTo(0.12).Within(1e-12));
            Assert.That(rules.Ignition.DurationSec + rules.MaxQ.DurationSec + rules.Staging.BurnDurationSec,
                Is.InRange(20.0, 30.0));
        }

        [Test]
        public void DiscreteMaxQTaps_GiveAConfiguredBoundedThrottleBurst()
        {
            PipelineOrchestrator pipeline = PipelineTestBed.Create(includeMilestones: false);
            var flight = new ManualFlightController(pipeline);
            flight.BeginFlight();
            flight.PressPrimary();
            while (flight.IgnitionCharge < flight.Rules.Ignition.GreenMin)
            {
                flight.Tick(FrameStepSec);
            }
            flight.ReleasePrimary();
            flight.Tick(FrameStepSec);
            Assert.That(flight.Phase, Is.EqualTo(ManualFlightPhase.MaxQ));

            MaxQRules rules = flight.Rules.MaxQ;
            double start = flight.MaxQPressure;
            flight.TapPrimary();
            flight.Tick(0.05);
            flight.Tick(0.05);
            flight.Tick(0.05);
            double expectedAfterBurst = start + rules.RisePerSec * rules.TapThrottleSec - rules.FallPerSec * (0.15 - rules.TapThrottleSec);
            Assert.That(flight.MaxQPressure, Is.EqualTo(expectedAfterBurst).Within(1e-12));
            Assert.That(flight.MaxQPressure, Is.LessThan(start + rules.RisePerSec * 0.15));
            flight.Tick(0.05);
            Assert.That(flight.MaxQPressure, Is.EqualTo(expectedAfterBurst - rules.FallPerSec * 0.05).Within(1e-12));
        }

        [Test]
        public void PerfectAscent_ReportsARisingLiveAltitudeAndEndsAtTheReceiptHeight()
        {
            PipelineOrchestrator pipeline = PipelineTestBed.Create(includeMilestones: false);
            var flight = new ManualFlightController(pipeline);
            flight.BeginFlight();
            flight.PressPrimary();
            double previous = -1.0;
            int samples = 0;
            while (flight.IsActive && samples < 4000)
            {
                DrivePerfectFrame(flight, FrameStepSec);
                double current = flight.CurrentAltitudeKm;
                Assert.That(current, Is.GreaterThanOrEqualTo(previous));
                previous = current;
                samples++;
            }
            Assert.That(flight.Phase, Is.EqualTo(ManualFlightPhase.Settlement));
            Assert.That(samples, Is.GreaterThan(900));
            Assert.That(flight.CurrentAltitudeKm, Is.EqualTo(flight.Settlement.HManualKm).Within(1e-12));
            Assert.That(flight.Settlement.HManualKm, Is.EqualTo(flight.TheoreticalMaxHeightKm * 1.5).Within(1e-10));
        }

        [Test]
        public void IncoherentHeightWeights_AreRejectedAtLoadTime()
        {
            string json = System.IO.File.ReadAllText(System.IO.Path.Combine(FindConfigDirectory(), "pipeline.json"));
            const string original = "\"stagingHeightWeight\": 0.30";
            Assert.That(json, Does.Contain(original));
            TestDelegate badWeight = () => ConfigLoader.LoadPipelineRules(json.Replace(original, "\"stagingHeightWeight\": 0.31"));
            TestDelegate missingSection = () => ConfigLoader.LoadPipelineRules("{}");
            Assert.Throws<ConfigException>(badWeight);
            Assert.Throws<ConfigException>(missingSection);
        }

        [Test]
        public void PerfectThreeStageAscent_ReachesMaximumOnePointFiveAndPaysTopTier()
        {
            PipelineOrchestrator pipeline = PipelineTestBed.Create(includeMilestones: false);
            var flight = new ManualFlightController(pipeline);
            var cues = new List<ManualFlightCue>();
            flight.OnCue += cues.Add;
            double baseValue = ExpectedBaseLaunchValue(pipeline);
            double hMax = pipeline.EvaluateActiveRocketPerformance().TheoreticalMaxHeightKm;
            BigDouble cashBefore = pipeline.Economy.Cash;
            double scienceBefore = pipeline.Economy.Science;

            double elapsed = RunPerfectAscent(flight, FrameStepSec);

            ManualFlightSettlement result = flight.Settlement;
            Assert.That(result, Is.Not.Null);
            Assert.That(elapsed, Is.InRange(20.0, 30.0));
            Assert.That(result.MIgnition, Is.EqualTo(1.0).Within(1e-12));
            Assert.That(result.MMaxQ, Is.EqualTo(1.0).Within(1e-12));
            Assert.That(result.MStaging, Is.EqualTo(1.0).Within(1e-12));
            Assert.That(result.HeightMultiplier, Is.EqualTo(1.5).Within(1e-12));
            Assert.That(result.HMaxKm, Is.EqualTo(hMax).Within(1e-12));
            Assert.That(result.HManualKm, Is.EqualTo(1.5 * hMax).Within(1e-10));
            Assert.That(result.Grade, Is.EqualTo(ManualFlightGrade.S));
            Assert.That(result.CashReward.ToDouble(), Is.EqualTo(3.5 * baseValue).Within(1e-9));
            Assert.That(result.ScienceReward, Is.EqualTo(18.0).Within(1e-12));
            Assert.That(result.Overheated, Is.False);
            Assert.That(pipeline.Economy.Cash.ToDouble(), Is.EqualTo(cashBefore.ToDouble() + 3.5 * baseValue).Within(1e-9));
            Assert.That(pipeline.Economy.Science, Is.EqualTo(scienceBefore + 18.0).Within(1e-12));
            Assert.That(cues, Is.EqualTo(new[]
            {
                ManualFlightCue.IgnitionSuccess, ManualFlightCue.MaxQGreen,
                ManualFlightCue.StagingPerfect, ManualFlightCue.Settled
            }));
        }

        [Test]
        public void NoInput_StillAwardsGuaranteedAltitudeAndBaseReward_WithoutDebitingCash()
        {
            PipelineOrchestrator pipeline = PipelineTestBed.Create(includeMilestones: false);
            var flight = new ManualFlightController(pipeline);
            double hMax = pipeline.EvaluateActiveRocketPerformance().TheoreticalMaxHeightKm;
            double baseValue = ExpectedBaseLaunchValue(pipeline);
            BigDouble cashBefore = pipeline.Economy.Cash;
            double scienceBefore = pipeline.Economy.Science;
            flight.BeginFlight();
            double elapsed = 0.0;
            while (flight.Phase != ManualFlightPhase.Settlement && elapsed < 31.0)
            {
                flight.Tick(FrameStepSec);
                elapsed += FrameStepSec;
            }

            ManualFlightSettlement result = flight.Settlement;
            Assert.That(result, Is.Not.Null);
            Assert.That(elapsed, Is.InRange(20.0, 30.0));
            Assert.That(result.MIgnition, Is.EqualTo(0.0).Within(1e-12));
            Assert.That(result.MMaxQ, Is.EqualTo(0.0).Within(1e-12));
            Assert.That(result.MStaging, Is.EqualTo(0.05).Within(1e-12));
            Assert.That(result.HeightMultiplier, Is.EqualTo(0.865).Within(1e-12));
            Assert.That(result.HManualKm, Is.EqualTo(0.865 * hMax).Within(1e-10));
            Assert.That(result.HManualKm, Is.GreaterThanOrEqualTo(0.85 * hMax));
            Assert.That(result.Grade, Is.EqualTo(ManualFlightGrade.B));
            Assert.That(result.CashReward.ToDouble(), Is.GreaterThan(2.0 * baseValue));
            Assert.That(result.CashReward.ToDouble(), Is.LessThan(3.5 * baseValue));
            Assert.That(pipeline.Economy.Cash.ToDouble(), Is.GreaterThan(cashBefore.ToDouble()));
            Assert.That(pipeline.Economy.Cash.ToDouble(), Is.EqualTo(cashBefore.ToDouble() + result.CashReward.ToDouble()).Within(1e-9));
            Assert.That(pipeline.Economy.Science, Is.EqualTo(scienceBefore + result.ScienceReward).Within(1e-12));
            Assert.That(result.ScienceReward, Is.GreaterThan(6.0));
        }

        [Test]
        public void OverheatingMaxQ_IsCappedAndStillProducesAValidGrantOnlySettlement()
        {
            PipelineOrchestrator pipeline = PipelineTestBed.Create(includeMilestones: false);
            var flight = new ManualFlightController(pipeline);
            BigDouble cashBefore = pipeline.Economy.Cash;
            flight.BeginFlight();
            flight.PressPrimary();
            double time = 0.0;
            while (flight.Phase == ManualFlightPhase.Ignition && time < 5.0)
            {
                flight.Tick(FrameStepSec);
                time += FrameStepSec;
                if (flight.Phase == ManualFlightPhase.Ignition && flight.IgnitionCharge >= flight.Rules.Ignition.GreenMin)
                {
                    flight.ReleasePrimary();
                }
            }
            Assert.That(flight.Phase, Is.EqualTo(ManualFlightPhase.MaxQ));
            flight.PressPrimary();
            while (flight.Phase == ManualFlightPhase.MaxQ)
            {
                flight.Tick(FrameStepSec);
            }
            Assert.That(flight.IsOverheated, Is.True);
            Assert.That(flight.MMaxQ, Is.LessThanOrEqualTo(flight.Rules.MaxQ.ThermalTripScore + 1e-12));
            while (flight.Phase == ManualFlightPhase.HotStaging)
            {
                flight.Tick(FrameStepSec);
            }
            ManualFlightSettlement result = flight.Settlement;
            Assert.That(result, Is.Not.Null);
            Assert.That(result.Overheated, Is.True);
            Assert.That(result.HeightMultiplier, Is.InRange(0.85, 1.5));
            Assert.That(pipeline.Economy.Cash.ToDouble(), Is.EqualTo(cashBefore.ToDouble() + result.CashReward.ToDouble()).Within(1e-9));
        }

        [Test]
        public void SettledAttempt_IsIdempotent_ForControllerTicksAndLedgerReplay()
        {
            PipelineOrchestrator pipeline = PipelineTestBed.Create();
            var flight = new ManualFlightController(pipeline);
            RunPerfectAscent(flight, FrameStepSec);
            ManualFlightSettlement first = flight.Settlement;
            Assert.That(first, Is.Not.Null);
            BigDouble cash = pipeline.Economy.Cash;
            double science = pipeline.Economy.Science;
            double altitude = pipeline.MaxAltitudeReachedKm;
            int unlocked = pipeline.UnlockedMilestones.Count;

            for (int i = 0; i < 100; i++)
            {
                flight.Tick(FrameStepSec);
                flight.PressPrimary();
                flight.ReleasePrimary();
            }
            ManualFlightSettlement replay = pipeline.CommitManualFlight(first.AttemptId, 0.0, 0.0, 0.0, 1.0);

            Assert.That(replay, Is.SameAs(first));
            Assert.That(flight.Settlement, Is.SameAs(first));
            Assert.That(pipeline.Economy.Cash.ToDouble(), Is.EqualTo(cash.ToDouble()).Within(1e-12));
            Assert.That(pipeline.Economy.Science, Is.EqualTo(science).Within(1e-12));
            Assert.That(pipeline.MaxAltitudeReachedKm, Is.EqualTo(altitude).Within(1e-12));
            Assert.That(pipeline.UnlockedMilestones, Has.Count.EqualTo(unlocked));
            ManualFlightSettlement replayWithOtherNumbers = pipeline.CommitManualFlight(first.AttemptId, 0.0, 0.0, 0.0, 1.0);
            Assert.That(replayWithOtherNumbers, Is.SameAs(first));
            Assert.That(pipeline.Economy.Cash.ToDouble(), Is.EqualTo(cash.ToDouble()).Within(1e-12));
        }

        [Test]
        public void PerfectAscent_BreaksMultipleMilestones_MarksSaveDirtyAndPersistsProgress()
        {
            PipelineOrchestrator pipeline = PipelineTestBed.Create(BigDouble.FromLong(5000));
            Assert.That(pipeline.TryUpgradeRocketModule(RocketModuleKind.Engine), Is.True);
            Assert.That(pipeline.UnlockedMilestones, Is.Empty);
            var flight = new ManualFlightController(pipeline);
            int dirty = 0;
            pipeline.OnPersistentStateChanged += () => dirty++;
            double baseValue = ExpectedBaseLaunchValue(pipeline);
            BigDouble cashBefore = pipeline.Economy.Cash;
            double scienceBefore = pipeline.Economy.Science;

            double elapsed = RunPerfectAscent(flight, FrameStepSec);

            ManualFlightSettlement result = flight.Settlement;
            Assert.That(elapsed, Is.InRange(20.0, 30.0));
            Assert.That(result.HManualKm, Is.GreaterThan(100.0));
            Assert.That(result.ReachedNewMilestone, Is.True);
            Assert.That(result.MilestonesUnlocked, Is.EqualTo(2));
            Assert.That(result.UnlockedMilestoneIds, Is.EqualTo(new[] { "ms_stratosphere", "ms_karman" }));
            Assert.That(pipeline.UnlockedMilestones, Is.EqualTo(new[] { "ms_stratosphere", "ms_karman" }));
            Assert.That(pipeline.MaxAltitudeReachedKm, Is.EqualTo(result.HManualKm).Within(1e-12));
            Assert.That(pipeline.Economy.MilestoneMultiplier, Is.EqualTo(3.0).Within(1e-12));
            Assert.That(pipeline.Economy.Cash.ToDouble(), Is.EqualTo(cashBefore.ToDouble() + 3.5 * baseValue).Within(1e-8));
            Assert.That(pipeline.Economy.Science, Is.EqualTo(scienceBefore + 18.0 + 30.0 + 80.0).Within(1e-9));
            Assert.That(dirty, Is.GreaterThan(0));
            SaveData snapshot = pipeline.ExportSaveSnapshot(0L);
            Assert.That(snapshot.Milestones.MaxAltitudeReachedKm, Is.EqualTo(result.HManualKm).Within(1e-12));
            Assert.That(snapshot.Milestones.UnlockedMilestoneIds, Is.EqualTo(new[] { "ms_stratosphere", "ms_karman" }));
            Assert.That(snapshot.Economy.Science, Is.EqualTo(scienceBefore + 18.0 + 30.0 + 80.0).Within(1e-9));
            Assert.That(snapshot.Economy.CashMantissa * Math.Pow(10.0, snapshot.Economy.CashExponent),
                Is.EqualTo(pipeline.Economy.Cash.ToDouble()).Within(1e-7));
        }

        [Test]
        public void BackgroundFactoryIncome_ContinuesEveryTickDuringManualFlight_AndSettlementOnlyAddsReward()
        {
            PipelineOrchestrator pipeline = PipelineTestBed.Create();
            PipelineTestBed.Advance(pipeline, 9.0, FrameStepSec);
            Assert.That(pipeline.Launch.ActiveFlightCount, Is.EqualTo(1));
            BigDouble backgroundStartCash = pipeline.Economy.Cash;
            double backgroundPaid = 0.0;
            int stagePayments = 0;
            pipeline.OnLaunchStageRevenue += (sender, args) =>
            {
                backgroundPaid += args.Amount.ToDouble();
                stagePayments++;
            };
            var flight = new ManualFlightController(pipeline);
            // Start the first tick at t=9s; the background stage at t=10s lands while IGNITION is live.
            flight.BeginFlight();
            flight.PressPrimary();
            double elapsed = 0.0;
            bool paidWhileActive = false;
            while (flight.Phase != ManualFlightPhase.Settlement && elapsed < 31.0)
            {
                pipeline.Tick(FrameStepSec);
                DrivePerfectFrame(flight, FrameStepSec);
                elapsed += FrameStepSec;
                if (flight.IsActive && stagePayments > 0) { paidWhileActive = true; }
            }

            ManualFlightSettlement result = flight.Settlement;
            Assert.That(result, Is.Not.Null);
            Assert.That(stagePayments, Is.GreaterThan(0));
            Assert.That(backgroundPaid, Is.GreaterThan(0.0));
            Assert.That(paidWhileActive, Is.True);
            Assert.That(pipeline.Economy.Cash.ToDouble(),
                Is.EqualTo(backgroundStartCash.ToDouble() + backgroundPaid + result.CashReward.ToDouble()).Within(1e-8));
        }

        private static double RunPerfectAscent(ManualFlightController flight, double dt)
        {
            flight.BeginFlight();
            flight.PressPrimary();
            double elapsed = 0.0;
            while (flight.IsActive && elapsed < 31.0)
            {
                DrivePerfectFrame(flight, dt);
                elapsed += dt;
            }
            Assert.That(flight.Phase, Is.EqualTo(ManualFlightPhase.Settlement), "Ascent did not settle within the configured window.");
            return elapsed;
        }

        private static void DrivePerfectFrame(ManualFlightController flight, double dt)
        {
            if (flight.Phase == ManualFlightPhase.Ignition)
            {
                flight.Tick(dt);
                if (flight.Phase == ManualFlightPhase.Ignition && flight.IgnitionCharge >= flight.Rules.Ignition.GreenMin)
                {
                    flight.ReleasePrimary();
                }
                return;
            }
            if (flight.Phase == ManualFlightPhase.MaxQ)
            {
                MaxQRules rules = flight.Rules.MaxQ;
                bool keepThrottle = flight.MaxQPressure + rules.RisePerSec * dt <= rules.GreenMax;
                if (keepThrottle)
                {
                    if (!flight.IsPointerDown) { flight.PressPrimary(); }
                }
                else if (flight.IsPointerDown)
                {
                    flight.ReleasePrimary();
                }
                flight.Tick(dt);
                return;
            }
            if (flight.Phase == ManualFlightPhase.HotStaging)
            {
                flight.Tick(dt);
                if (flight.Phase == ManualFlightPhase.HotStaging && flight.StagingProgress >= flight.Rules.Staging.GreenMin)
                {
                    flight.TapPrimary();
                    flight.Tick(dt);
                }
            }
        }

        private static double ExpectedBaseLaunchValue(PipelineOrchestrator pipeline)
        {
            RocketConfig rocket = pipeline.ActiveRocket;
            PipelineRules rules = pipeline.Rules;
            RocketPerformanceResult performance = pipeline.EvaluateActiveRocketPerformance();
            return rocket.BaseValue * rules.DefaultRocketBuildMultiplier * pipeline.Vab.QualityMultiplier
                * pipeline.Launch.BenefitMultiplier * pipeline.Economy.MilestoneMultiplier
                * rules.DefaultCrewMultiplier * rules.DefaultExternalBoostMultiplier * performance.FairingIncomeMultiplier;
        }

        private static string FindConfigDirectory()
        {
            var directory = new System.IO.DirectoryInfo(TestContext.CurrentContext.TestDirectory);
            while (directory != null)
            {
                string candidate = System.IO.Path.Combine(directory.FullName, "Assets", "_Project", "Configs");
                if (System.IO.File.Exists(System.IO.Path.Combine(candidate, "pipeline.json"))) { return candidate; }
                directory = directory.Parent;
            }
            throw new System.IO.DirectoryNotFoundException("Assets/_Project/Configs was not found.");
        }
    }
}
