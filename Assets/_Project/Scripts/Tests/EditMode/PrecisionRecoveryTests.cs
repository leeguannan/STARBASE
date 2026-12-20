using System;
using System.Collections.Generic;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Recovery;

namespace Starbase.Tests.EditMode
{
    [TestFixture]
    public sealed class PrecisionRecoveryTests
    {
        private static void AccrueCharge(PipelineOrchestrator pipeline)
        {
            for (int i = 0; i < 40000 && pipeline.RecoveryCharges == 0; i++) { pipeline.Tick(0.05); }
            Assert.That(pipeline.RecoveryCharges, Is.GreaterThan(0), "Five automatic launches must fill one energy cell.");
        }

        private static void FlyGuided(PrecisionRecoveryController controller)
        {
            for (int i = 0; i < 8000 && controller.IsActive; i++)
            {
                RecoveryDescentRules d = controller.Rules.Descent;
                double desiredAcceleration = -2.0 * controller.LateralOffsetMeters - 2.2 * controller.LateralVelocityMps + controller.WindAccelerationMps2;
                controller.SetGimbal(desiredAcceleration / d.FinAuthorityMps2);
                double velocityTarget = Math.Max(1.4, Math.Sqrt(40.0 * Math.Max(0.0, controller.AltitudeMeters)));
                if (controller.Phase == RecoveryPhase.RetroBurn && controller.DownwardVelocityMps > velocityTarget) { controller.PressPrimary(); }
                else { controller.ReleasePrimary(); }
                controller.Tick(1.0 / 60.0);
            }
            Assert.That(controller.Settlement, Is.Not.Null, "Guided descent must reach the deck.");
        }

        [Test]
        public void Configuration_ContainsBoundedRecoveryAndAvionicsToleranceCurve()
        {
            PrecisionRecoveryRules rules = PipelineTestBed.Rules.PrecisionRecovery;
            Assert.That(rules.Charge.LaunchesPerCharge, Is.EqualTo(5));
            Assert.That(rules.Charge.MaximumCharges, Is.EqualTo(3));
            Assert.That(rules.Charge.InitialCharges, Is.Zero);
            Assert.That(rules.Descent.FuelCapacity, Is.EqualTo(160.0));
            RecoveryGradingRules g = rules.Grading;
            Assert.That(g.ToleranceForAvionics(0.0), Is.LessThan(g.ToleranceForAvionics(1.0)));
            Assert.That(g.ToleranceForAvionics(1.0), Is.LessThan(g.ToleranceForAvionics(2.0)));
            Assert.That(g.ToleranceForAvionics(50.0), Is.EqualTo(g.MaximumAvionicsTolerance));
            Assert.That(g.GradeSMaxOffsetMetersFor(2.0), Is.EqualTo(g.BaseGradeSMaxOffsetMeters * g.ToleranceForAvionics(2.0)).Within(1e-12));
            Assert.That(g.GradeAMaxSpeedMpsFor(2.0), Is.EqualTo(g.BaseGradeAMaxSpeedMps * g.ToleranceForAvionics(2.0)).Within(1e-12));
        }

        [Test]
        public void AutomaticLaunches_FillAndCapCells_ManualConsumptionDoesNotRefund()
        {
            PipelineOrchestrator pipeline = PipelineTestBed.Create();
            Assert.That(pipeline.ReportAltitude(100.0), Is.True);
            Assert.That(pipeline.Recovery.IsUnlocked, Is.True);
            Assert.That(pipeline.RecoveryCharges, Is.Zero);
            Assert.That(pipeline.CanBeginRecovery, Is.False);
            AccrueCharge(pipeline);
            Assert.That(pipeline.RecoveryCharges, Is.EqualTo(1));
            long id = pipeline.BeginRecoveryAttempt();
            Assert.That(id, Is.GreaterThan(0L));
            Assert.That(pipeline.RecoveryCharges, Is.Zero);
            Assert.That(pipeline.CanBeginRecovery, Is.False);
            pipeline.CommitRecovery(id, 25.0, 1.0);
            var noCell = Assert.Throws<InvalidOperationException>((TestDelegate)(() => pipeline.BeginRecoveryAttempt()));
            Assert.That(noCell.Message, Does.Contain("charge"));
            for (int i = 0; i < 80000; i++) { pipeline.Tick(0.05); }
            Assert.That(pipeline.RecoveryCharges, Is.EqualTo(pipeline.RecoveryMaximumCharges));
            Assert.That(pipeline.RecoveryCharges, Is.LessThanOrEqualTo(3));
        }

        [Test]
        public void Guidance_ProducesSGrade_WithExactLedgerRewardAndNoBalanceDecrease()
        {
            PipelineOrchestrator pipeline = PipelineTestBed.Create();
            pipeline.ReportAltitude(100.0);
            AccrueCharge(pipeline);
            double cashBefore = pipeline.Economy.Cash.ToDouble();
            double scienceBefore = pipeline.Economy.Science;
            int saved = 0;
            pipeline.OnPersistentStateChanged += () => { saved++; };
            var controller = new PrecisionRecoveryController(pipeline);
            var cues = new List<RecoveryCue>();
            controller.OnCue += cues.Add;
            controller.BeginRecovery();
            FlyGuided(controller);
            RecoverySettlement receipt = controller.Settlement;
            Assert.That(receipt.Grade, Is.EqualTo(RecoveryGrade.S), "A precise descent should be catchable with fuel to spare.");
            Assert.That(receipt.FailureReason, Is.EqualTo(RecoveryFailureReason.None));
            Assert.That(receipt.LateralOffsetMeters, Is.LessThanOrEqualTo(1.5));
            Assert.That(receipt.TouchdownSpeedMps, Is.LessThanOrEqualTo(3.0));
            Assert.That(receipt.CashMultiplier, Is.EqualTo(4.0));
            Assert.That(receipt.ScienceReward, Is.EqualTo(15.0));
            Assert.That(receipt.ComboCount, Is.EqualTo(1));
            Assert.That(receipt.ComboBonusMultiplier, Is.EqualTo(0.0));
            Assert.That(receipt.CashReward.ToDouble(), Is.EqualTo(receipt.BaseRecoveryValue.ToDouble() * 4.0).Within(1e-8));
            Assert.That(pipeline.Economy.Cash.ToDouble(), Is.EqualTo(cashBefore + receipt.CashReward.ToDouble()).Within(1e-7));
            Assert.That(pipeline.Economy.Cash.ToDouble(), Is.GreaterThanOrEqualTo(cashBefore));
            Assert.That(pipeline.Economy.Science, Is.EqualTo(scienceBefore + 15.0).Within(1e-9));
            Assert.That(pipeline.RecoveryComboCount, Is.EqualTo(1));
            Assert.That(controller.Phase, Is.EqualTo(RecoveryPhase.Touchdown));
            Assert.That(controller.AltitudeMeters, Is.Zero);
            Assert.That(cues, Does.Contain(RecoveryCue.BurnGateReached));
            Assert.That(cues[cues.Count - 1], Is.EqualTo(RecoveryCue.GradeS));
            Assert.That(saved, Is.GreaterThanOrEqualTo(2), "Cell reservation and settlement both dirty the save.");
        }

        [Test]
        public void HandsOff_IsRud_ButStillCreditsRescueCashAndMoreScience()
        {
            PipelineOrchestrator pipeline = PipelineTestBed.Create();
            pipeline.ReportAltitude(100.0);
            AccrueCharge(pipeline);
            double cashBefore = pipeline.Economy.Cash.ToDouble();
            double scienceBefore = pipeline.Economy.Science;
            var controller = new PrecisionRecoveryController(pipeline);
            controller.BeginRecovery();
            double minimumCash = cashBefore;
            for (int i = 0; i < 8000 && controller.IsActive; i++)
            {
                controller.ReleasePrimary();
                controller.Tick(1.0 / 60.0);
                minimumCash = Math.Min(minimumCash, pipeline.Economy.Cash.ToDouble());
            }
            RecoverySettlement receipt = controller.Settlement;
            Assert.That(receipt, Is.Not.Null);
            Assert.That(receipt.Grade, Is.EqualTo(RecoveryGrade.Rud));
            Assert.That(receipt.FailureReason, Is.Not.EqualTo(RecoveryFailureReason.None));
            Assert.That(receipt.CashMultiplier, Is.EqualTo(0.5));
            Assert.That(receipt.CashReward.ToDouble(), Is.GreaterThan(0.0));
            Assert.That(receipt.ScienceReward, Is.EqualTo(20.0));
            Assert.That(receipt.ScienceReward, Is.GreaterThan(15.0), "Failure telemetry is worth more science than a clean catch.");
            Assert.That(receipt.ComboCount, Is.Zero);
            Assert.That(pipeline.Economy.Cash.ToDouble(), Is.EqualTo(cashBefore + receipt.CashReward.ToDouble()).Within(1e-7));
            Assert.That(minimumCash, Is.GreaterThanOrEqualTo(cashBefore), "A RUD never charges the player or removes cash.");
            Assert.That(pipeline.Economy.Science, Is.EqualTo(scienceBefore + 20.0).Within(1e-9));
            Assert.That(pipeline.RecoveryCharges, Is.Zero, "A failed attempt still consumes its reserved cell.");
        }

        [Test]
        public void Replay_ReturnsSameReceipt_AndDoesNotDoublePayOrLoseCombo()
        {
            PipelineOrchestrator pipeline = PipelineTestBed.Create();
            pipeline.ReportAltitude(100.0);
            AccrueCharge(pipeline);
            long id = pipeline.BeginRecoveryAttempt();
            RecoverySettlement original = pipeline.CommitRecovery(id, 1.0, 2.0);
            double cash = pipeline.Economy.Cash.ToDouble();
            double science = pipeline.Economy.Science;
            RecoverySettlement replay = pipeline.CommitRecovery(id, 999.0, 999.0, RecoveryFailureReason.Overspeed);
            Assert.That(ReferenceEquals(replay, original), Is.True);
            Assert.That(pipeline.Economy.Cash.ToDouble(), Is.EqualTo(cash));
            Assert.That(pipeline.Economy.Science, Is.EqualTo(science));
            Assert.That(pipeline.RecoveryComboCount, Is.EqualTo(1));
            Assert.That(replay.Grade, Is.EqualTo(RecoveryGrade.S));
            Assert.Throws<InvalidOperationException>((TestDelegate)(() => pipeline.CommitRecovery(id + 1L, 0.0, 0.0)));
        }

        [Test]
        public void Grading_IsMonotone_CombosAreCapped_AndRudResetsStreak()
        {
            PipelineOrchestrator pipeline = PipelineTestBed.Create();
            pipeline.ReportAltitude(100.0);
            for (int i = 0; i < 40000 && pipeline.RecoveryCharges < 3; i++) { pipeline.Tick(0.05); }
            Assert.That(pipeline.RecoveryCharges, Is.EqualTo(3));
            RecoverySettlement A = pipeline.CommitRecovery(pipeline.BeginRecoveryAttempt(), 3.0, 6.0);
            Assert.That(A.Grade, Is.EqualTo(RecoveryGrade.A));
            Assert.That(A.CashMultiplier, Is.EqualTo(2.2));
            Assert.That(A.ScienceReward, Is.EqualTo(6.0));
            Assert.That(A.ComboCount, Is.Zero);
            RecoverySettlement rud = pipeline.CommitRecovery(pipeline.BeginRecoveryAttempt(), 30.01, 1.0);
            Assert.That(rud.Grade, Is.EqualTo(RecoveryGrade.Rud));
            Assert.That(rud.FailureReason, Is.EqualTo(RecoveryFailureReason.Splashdown));
            RecoverySettlement s1 = pipeline.CommitRecovery(pipeline.BeginRecoveryAttempt(), 1.5, 3.0);
            Assert.That(s1.Grade, Is.EqualTo(RecoveryGrade.S));
            Assert.That(s1.ComboCount, Is.EqualTo(1));
            Assert.That(s1.ComboBonusMultiplier, Is.EqualTo(0.0));
            AccrueCharge(pipeline);
            RecoverySettlement s2 = pipeline.CommitRecovery(pipeline.BeginRecoveryAttempt(), 1.0, 2.0);
            Assert.That(s2.ComboCount, Is.EqualTo(2));
            Assert.That(s2.ComboBonusMultiplier, Is.EqualTo(0.15).Within(1e-12));
            Assert.That(s2.CashMultiplier, Is.EqualTo(4.15).Within(1e-12));
            AccrueCharge(pipeline);
            RecoverySettlement fail = pipeline.CommitRecovery(pipeline.BeginRecoveryAttempt(), 0.1, 7.01);
            Assert.That(fail.Grade, Is.EqualTo(RecoveryGrade.Rud));
            Assert.That(pipeline.RecoveryComboCount, Is.Zero, "Any failure resets the streak.");
        }

        [Test]
        public void AvionicsUpgrade_WidensAcceptanceWindow_AndChangesMeasuredGrade()
        {
            PipelineOrchestrator pipeline = PipelineTestBed.Create();
            pipeline.ReportAltitude(100.0);
            for (int i = 0; i < 2000 && pipeline.Economy.Cash.ToDouble() < 5000.0; i++) { pipeline.Tick(0.05); }
            AccrueCharge(pipeline);
            double lowTolerance = pipeline.Rules.PrecisionRecovery.Grading.ToleranceForAvionics(pipeline.AvionicsLevel);
            RecoverySettlement before = pipeline.CommitRecovery(pipeline.BeginRecoveryAttempt(), 1.0, 3.3);
            Assert.That(before.Grade, Is.EqualTo(RecoveryGrade.A), "Baseline avionics cannot accept 3.3 m/s as S.");
            Assert.That(before.ToleranceScale, Is.EqualTo(lowTolerance));
            Assert.That(pipeline.TryUpgradeRocketModule(RocketModuleKind.Avionics), Is.True);
            Assert.That(pipeline.AvionicsLevel, Is.GreaterThan(1.0));
            AccrueCharge(pipeline);
            RecoverySettlement after = pipeline.CommitRecovery(pipeline.BeginRecoveryAttempt(), 1.0, 3.3);
            Assert.That(after.Grade, Is.EqualTo(RecoveryGrade.S), "Improved avionics accepts the same touchdown as S.");
            Assert.That(after.ToleranceScale, Is.GreaterThan(before.ToleranceScale));
            Assert.That(after.CashReward.ToDouble(), Is.GreaterThan(before.CashReward.ToDouble()));
        }

        [Test]
        public void BackgroundProduction_ContinuesDuringActiveRecovery_AndSettlementOnlyAddsReward()
        {
            PipelineOrchestrator pipeline = PipelineTestBed.Create();
            pipeline.ReportAltitude(100.0);
            AccrueCharge(pipeline);
            var controller = new PrecisionRecoveryController(pipeline);
            controller.BeginRecovery();
            double cashBefore = pipeline.Economy.Cash.ToDouble();
            double scienceBefore = pipeline.Economy.Science;
            double backgroundPaid = 0.0;
            int backgroundPayments = 0;
            EventHandler<LaunchStageRevenueEventArgs> tracking = (sender, args) =>
            {
                backgroundPaid += args.Amount.ToDouble();
                backgroundPayments++;
            };
            pipeline.OnLaunchStageRevenue += tracking;
            while (controller.IsActive)
            {
                pipeline.Tick(1.0 / 60.0);
                RecoveryDescentRules d = controller.Rules.Descent;
                controller.SetGimbal((-2.0 * controller.LateralOffsetMeters - 2.2 * controller.LateralVelocityMps + controller.WindAccelerationMps2) / d.FinAuthorityMps2);
                double velocityTarget = Math.Max(1.4, Math.Sqrt(40.0 * Math.Max(0.0, controller.AltitudeMeters)));
                if (controller.Phase == RecoveryPhase.RetroBurn && controller.DownwardVelocityMps > velocityTarget) { controller.PressPrimary(); }
                else { controller.ReleasePrimary(); }
                controller.Tick(1.0 / 60.0);
            }
            pipeline.OnLaunchStageRevenue -= tracking;
            RecoverySettlement receipt = controller.Settlement;
            Assert.That(receipt.Grade, Is.EqualTo(RecoveryGrade.S));
            Assert.That(backgroundPayments, Is.GreaterThan(0), "The automatic factory keeps launching in the background.");
            Assert.That(backgroundPaid, Is.GreaterThan(0.0));
            Assert.That(pipeline.Economy.Cash.ToDouble(), Is.EqualTo(cashBefore + backgroundPaid + receipt.CashReward.ToDouble()).Within(1e-7));
            Assert.That(pipeline.Economy.Science, Is.GreaterThanOrEqualTo(scienceBefore + receipt.ScienceReward));
            Assert.That(pipeline.RecoveryCharges + pipeline.RecoveryLaunchProgress, Is.GreaterThan(0), "Background launches also rebuild energy cells during the descent.");
        }

        [Test]
        public void Save_RoundTripsChargesProgressAndCombo_AndLegacyV1MigratesWithoutWindfall()
        {
            PipelineOrchestrator pipeline = PipelineTestBed.Create();
            pipeline.ReportAltitude(100.0);
            AccrueCharge(pipeline);
            for (int i = 0; i < 40000 && pipeline.RecoveryLaunchProgress == 0; i++) { pipeline.Tick(0.05); }
            Assert.That(pipeline.RecoveryLaunchProgress, Is.GreaterThan(0));
            pipeline.CommitRecovery(pipeline.BeginRecoveryAttempt(), 0.5, 1.0);
            for (int i = 0; i < 40000 && pipeline.RecoveryCharges < 2; i++) { pipeline.Tick(0.05); }
            string json = SaveSerializer.Serialize(pipeline.ExportSaveSnapshot(1234L));
            Assert.That(json, Does.Contain("\"schemaVersion\":" + SaveMigrationPipeline.CurrentVersion.ToString(System.Globalization.CultureInfo.InvariantCulture)));
            SaveData parsed = SaveSerializer.Deserialize(json);
            Assert.That(parsed.SchemaVersion, Is.EqualTo(SaveMigrationPipeline.CurrentVersion));
            Assert.That(parsed.PrecisionRecovery.StoredCharges, Is.EqualTo(pipeline.RecoveryCharges));
            Assert.That(parsed.PrecisionRecovery.LaunchProgress, Is.EqualTo(pipeline.RecoveryLaunchProgress));
            Assert.That(parsed.PrecisionRecovery.ComboCount, Is.EqualTo(1));
            PipelineOrchestrator restored = PipelineTestBed.Create();
            restored.RestoreSaveSnapshot(parsed);
            Assert.That(restored.RecoveryCharges, Is.EqualTo(parsed.PrecisionRecovery.StoredCharges));
            Assert.That(restored.RecoveryLaunchProgress, Is.EqualTo(parsed.PrecisionRecovery.LaunchProgress));
            Assert.That(restored.RecoveryComboCount, Is.EqualTo(1));

            string legacy = json.Replace("\"schemaVersion\":" + SaveMigrationPipeline.CurrentVersion.ToString(System.Globalization.CultureInfo.InvariantCulture), "\"schemaVersion\":1");
            int recovery = legacy.IndexOf(",\"precisionRecovery\":", StringComparison.Ordinal);
            Assert.That(recovery, Is.GreaterThan(0));
            legacy = legacy.Substring(0, recovery) + "}";
            SaveData migrated = SaveSerializer.Deserialize(legacy);
            Assert.That(migrated.SchemaVersion, Is.EqualTo(SaveMigrationPipeline.CurrentVersion));
            Assert.That(migrated.PrecisionRecovery, Is.Not.Null);
            Assert.That(migrated.PrecisionRecovery.StoredCharges, Is.Zero, "Migration never gifts manual attempts.");
            Assert.That(migrated.CrewedProgram.HasCrewPod, Is.False, "Migration never gifts human-rated hardware.");
            Assert.That(migrated.CrewedProgram.CrewedLaunches, Is.Zero);
            Assert.That(migrated.Economy.CashMantissa, Is.EqualTo(parsed.Economy.CashMantissa));
            Assert.That(migrated.Economy.Science, Is.EqualTo(parsed.Economy.Science));
            var missing = Assert.Throws<SaveFormatException>((TestDelegate)(() => SaveSerializer.Deserialize(json.Replace(",\"precisionRecovery\":", ",\"obsoleteRecovery\":"))));
            Assert.That(missing.Message, Does.Contain("precisionRecovery"));
        }

        [Test]
        public void InputValidation_RejectsNonFiniteAndClosedAttempts_AndAdvancesInSubsteps()
        {
            PipelineOrchestrator pipeline = PipelineTestBed.Create();
            pipeline.ReportAltitude(100.0);
            AccrueCharge(pipeline);
            var controller = new PrecisionRecoveryController(pipeline);
            Assert.DoesNotThrow((TestDelegate)(() => controller.Tick(0.01)));
            Assert.That(controller.ElapsedSec, Is.Zero);
            Assert.Throws<ArgumentOutOfRangeException>((TestDelegate)(() => controller.Tick(-0.01)));
            controller.BeginRecovery();
            Assert.Throws<ArgumentOutOfRangeException>((TestDelegate)(() => controller.SetGimbal(double.NaN)));
            Assert.Throws<ArgumentOutOfRangeException>((TestDelegate)(() => controller.DragHorizontal(double.PositiveInfinity)));
            Assert.Throws<ArgumentOutOfRangeException>((TestDelegate)(() => controller.Tick(-0.01)));
            controller.SetGimbal(8.0);
            Assert.That(controller.Gimbal, Is.EqualTo(1.0));
            controller.SetGimbal(-8.0);
            Assert.That(controller.Gimbal, Is.EqualTo(-1.0));
            controller.SetGimbal(0.0);
            double before = controller.ElapsedSec;
            controller.Tick(0.05);
            Assert.That(controller.ElapsedSec - before, Is.EqualTo(0.05).Within(1e-12));
            Assert.That(controller.AltitudeMeters, Is.LessThan(5000.0));
            controller.ReleasePrimary();
            controller.Tick(0.0);
            Assert.That(controller.ElapsedSec - before, Is.EqualTo(0.05).Within(1e-12));
        }
    }
}
