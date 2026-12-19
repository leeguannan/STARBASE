using System;
using System.Collections.Generic;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Presentation.Telemetry;
using Starbase.Simulation.Pipeline;

namespace Starbase.Tests.EditMode
{
    [TestFixture]
    public sealed class MilestonePresentationTests
    {
        [Test]
        public void UnlockEvent_PublishesDisplayNameRewardFeatureCatalogueAndImmutableSnapshots()
        {
            var economy = new EconomyState(BigDouble.FromLong(1000));
            var tracker = new MilestoneTracker(PipelineTestBed.Milestones, economy);
            var observed = new List<MilestoneUnlockedEventArgs>();
            tracker.OnMilestoneUnlocked += (sender, args) => observed.Add(args);

            Assert.That(tracker.ReportAltitude(100.0, 12.5), Is.True);

            Assert.That(observed, Has.Count.EqualTo(2));
            Assert.That(observed[0].Milestone.DisplayName, Is.EqualTo("STRATOSPHERE"));
            Assert.That(observed[0].ScienceReward, Is.EqualTo(30.0));
            Assert.That(observed[0].UnlockedFeatures, Is.EqualTo(new[] { "MANUAL_FLIGHT_REWARD_BOOST" }));
            Assert.That(observed[0].UnlockedMilestoneIds, Is.EqualTo(new[] { "ms_stratosphere" }));
            Assert.That(observed[1].Milestone.DisplayName, Is.EqualTo("KARMAN LINE"));
            Assert.That(observed[1].ScienceReward, Is.EqualTo(80.0));
            Assert.That(observed[1].UnlockedFeatures, Is.EqualTo(new[] { "MANUAL_FLIGHT_REWARD_BOOST", "RECOVERY_FACILITY" }));
            Assert.That(observed[1].UnlockedMilestoneIds, Is.EqualTo(new[] { "ms_stratosphere", "ms_karman" }));
            Assert.That(observed[1].IncomeMultiplier, Is.EqualTo(3.0).Within(1e-12));
            Assert.That(tracker.UnlockedFeatures, Is.EqualTo(observed[1].UnlockedFeatures));

            Assert.That(tracker.ReportAltitude(400.0, 20.0), Is.True);
            Assert.That(observed[1].UnlockedFeatures.Count, Is.EqualTo(2), "Later unlocks must not mutate an earlier event snapshot.");
            Assert.That(observed[1].UnlockedMilestoneIds.Count, Is.EqualTo(2));
            Assert.That(tracker.UnlockedFeatures.Count, Is.EqualTo(3));
            Assert.That(tracker.UnlockedFeatures[2], Is.EqualTo("CREWED_PROGRAM_AND_CONTRACTS"));
        }

        [Test]
        public void StagePayoutAndMilestoneBanner_UseConfiguredLabelsAndFixedBuffers()
        {
            var amount = BigDouble.FromDouble(1320.0);
            var cases = new[]
            {
                new KeyValuePair<string, string>("ignition", "LIFTOFF"),
                new KeyValuePair<string, string>("mach_1", "MACH 1 BREACH"),
                new KeyValuePair<string, string>("max_q", "MAX-Q"),
                new KeyValuePair<string, string>("staging", "STAGE SEPARATION"),
                new KeyValuePair<string, string>("orbit_insertion", "ORBIT INSERTION"),
                new KeyValuePair<string, string>("future_stage", "LAUNCH STAGE")
            };
            foreach (KeyValuePair<string, string> item in cases)
            {
                var buffer = new FixedTextBuffer(128);
                LaunchStageTelemetry.WritePayout(ref buffer, item.Key, amount);
                Assert.That(buffer.ToString(), Is.EqualTo(item.Value + "  +" + amount.Format()), item.Key);
                Assert.That(buffer.Length, Is.LessThanOrEqualTo(buffer.Raw.Length));
            }

            var banner = new FixedTextBuffer(128);
            MilestoneCelebrationFormatter.Write(ref banner, "KARMAN LINE", 80.0, 3.0);
            Assert.That(banner.ToString(), Is.EqualTo("MILESTONE  KARMAN LINE  //  +80 RP  //  TOTAL 3.00x"));
            banner.Clear();
            MilestoneCelebrationFormatter.Write(ref banner, "KARMAN LINE", 80.0, 3.0);
            Assert.That(banner.ToString(), Is.EqualTo("MILESTONE  KARMAN LINE  //  +80 RP  //  TOTAL 3.00x"),
                "Reused slots must overwrite every previous character.");
        }

        [Test]
        public void CelebrationQueue_IsFifoBoundedAndSurvivesRingWrap()
        {
            Assert.Throws<ArgumentOutOfRangeException>((TestDelegate)(() => new MilestoneCelebrationQueue<int>(0)));
            var queue = new MilestoneCelebrationQueue<int>(2);
            Assert.That(queue.IsEmpty, Is.True);
            Assert.That(queue.Enqueue(10), Is.True);
            Assert.That(queue.Enqueue(20), Is.True);
            Assert.That(queue.IsFull, Is.True);
            Assert.That(queue.Enqueue(99), Is.False);
            Assert.That(queue.Count, Is.EqualTo(2));
            int value;
            Assert.That(queue.TryDequeue(out value), Is.True);
            Assert.That(value, Is.EqualTo(10));
            Assert.That(queue.Enqueue(30), Is.True);
            Assert.That(queue.TryDequeue(out value), Is.True);
            Assert.That(value, Is.EqualTo(20));
            Assert.That(queue.TryDequeue(out value), Is.True);
            Assert.That(value, Is.EqualTo(30));
            Assert.That(queue.IsEmpty, Is.True);
            Assert.That(queue.TryDequeue(out value), Is.False);
        }

        [Test]
        public void Telemetry_TracksPeakNextTargetTotalMultiplierAndCompletion()
        {
            var pipeline = PipelineTestBed.Create();
            var vm = new TelemetryViewModel();
            vm.Refresh(pipeline);
            Assert.That(vm.MilestoneProgressText, Is.EqualTo("PEAK 0.0 KM  //  NEXT 50 KM  //  TOTAL 1.00x"));
            Assert.That(vm.MilestoneProgress01, Is.Zero);
            Assert.That(vm.MilestoneUnlockedCount, Is.Zero);
            Assert.That(vm.MilestoneTotalCount, Is.EqualTo(7));
            Assert.That(vm.NextMilestoneId, Is.EqualTo("ms_stratosphere"));
            vm.MarkApplied();
            int revision = vm.Revision;
            vm.Refresh(pipeline);
            Assert.That(vm.IsDirty, Is.False);
            Assert.That(vm.Revision, Is.EqualTo(revision));

            Assert.That(pipeline.Milestones.ReportAltitude(60.0, 1.5), Is.True);
            vm.Refresh(pipeline);
            Assert.That(vm.MilestoneProgressText, Is.EqualTo("PEAK 60.0 KM  //  NEXT 100 KM  //  TOTAL 1.50x"));
            Assert.That(vm.MilestoneProgress01, Is.EqualTo(0.6f).Within(1e-6));
            Assert.That(vm.MilestoneIncomeMultiplier, Is.EqualTo(1.5));
            Assert.That(vm.NextMilestoneId, Is.EqualTo("ms_karman"));
            Assert.That(vm.IsDirty, Is.True);

            Assert.That(pipeline.Milestones.ReportAltitude(100.0, 2.0), Is.True);
            vm.Refresh(pipeline);
            Assert.That(vm.MilestoneProgressText, Is.EqualTo("PEAK 100.0 KM  //  NEXT 400 KM  //  TOTAL 3.00x"));
            Assert.That(vm.MilestoneProgress01, Is.EqualTo(0.25f).Within(1e-6));
            Assert.That(vm.MilestoneUnlockedCount, Is.EqualTo(2));
            Assert.That(vm.NextMilestoneId, Is.EqualTo("ms_leo"));

            Assert.That(pipeline.Milestones.ReportAltitude(55000000.0, 9.0), Is.True);
            vm.Refresh(pipeline);
            Assert.That(vm.MilestoneProgressText, Is.EqualTo("PEAK 55000000.0 KM  //  NEXT DEEP SPACE COMPLETE  //  TOTAL 1575.00x"));
            Assert.That(vm.MilestonesComplete, Is.True);
            Assert.That(vm.MilestoneProgress01, Is.EqualTo(1f));
            Assert.That(vm.MilestoneUnlockedCount, Is.EqualTo(7));
            Assert.That(vm.MilestoneTotalCount, Is.EqualTo(7));
            Assert.That(vm.NextMilestoneId, Is.Null);
            Assert.That(vm.MilestoneIncomeMultiplier, Is.EqualTo(1575.0));
        }
    }
}
