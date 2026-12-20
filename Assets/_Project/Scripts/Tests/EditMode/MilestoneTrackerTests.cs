using System;
using System.Collections.Generic;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Simulation.Pipeline;

namespace Starbase.Tests.EditMode
{
    [TestFixture]
    public sealed class MilestoneTrackerTests
    {
        [Test]
        public void ReportAltitude_UnlocksInOrder_CommitsBeforeEvents_AndNeverRegressesOrPaysTwice()
        {
            var economy = new EconomyState(BigDouble.FromLong(1000));
            var tracker = new MilestoneTracker(PipelineTestBed.Milestones, economy);
            var observed = new List<MilestoneUnlockedEventArgs>();
            tracker.OnMilestoneUnlocked += (sender, args) =>
            {
                observed.Add(args);
                Assert.That(sender, Is.SameAs(tracker));
                Assert.That(economy.MilestoneMultiplier, Is.EqualTo(args.IncomeMultiplier).Within(1e-12));
                Assert.That(economy.Science, Is.GreaterThanOrEqualTo(args.Milestone.ScienceReward));
            };

            Assert.That(tracker.NextMilestone.Id, Is.EqualTo("ms_stratosphere"));
            Assert.That(tracker.IsComplete, Is.False);
            Assert.That(tracker.ReportAltitude(49.999, 1.0), Is.False);
            Assert.That(tracker.TotalIncomeMultiplier, Is.EqualTo(1.0));
            Assert.That(economy.Science, Is.Zero);
            Assert.That(tracker.ReportAltitude(100.0, 12.5), Is.True);

            Assert.That(observed, Has.Count.EqualTo(2));
            Assert.That(observed[0].Milestone.Id, Is.EqualTo("ms_stratosphere"));
            Assert.That(observed[0].Index, Is.Zero);
            Assert.That(observed[0].IncomeMultiplier, Is.EqualTo(1.5).Within(1e-12));
            Assert.That(observed[0].UnlockedAtSec, Is.EqualTo(12.5));
            Assert.That(observed[0].MaxAltitudeReachedKm, Is.EqualTo(100.0));
            Assert.That(observed[0].UnlockedCount, Is.EqualTo(1));
            Assert.That(observed[1].Milestone.Id, Is.EqualTo("ms_karman"));
            Assert.That(observed[1].Index, Is.EqualTo(1));
            Assert.That(observed[1].IncomeMultiplier, Is.EqualTo(3.0).Within(1e-12));
            Assert.That(observed[1].UnlockedCount, Is.EqualTo(2));
            Assert.That(economy.MilestoneMultiplier, Is.EqualTo(3.0).Within(1e-12));
            Assert.That(economy.Science, Is.EqualTo(110.0).Within(1e-12));
            Assert.That(economy.Cash.ToDouble(), Is.EqualTo(1000.0));
            Assert.That(tracker.UnlockedCount, Is.EqualTo(2));
            Assert.That(tracker.NextMilestone.Id, Is.EqualTo("ms_leo"));

            Assert.That(tracker.ReportAltitude(399.0, 20.0), Is.False);
            Assert.That(tracker.ReportAltitude(50.0, 30.0), Is.False);
            Assert.That(tracker.MaxAltitudeReachedKm, Is.EqualTo(399.0));
            Assert.That(tracker.TotalIncomeMultiplier, Is.EqualTo(3.0).Within(1e-12));
            Assert.That(economy.Science, Is.EqualTo(110.0).Within(1e-12));
            Assert.That(observed, Has.Count.EqualTo(2));
        }

        [Test]
        public void ReportAltitude_ReachesEveryConfiguredMilestone_AtCumulativeDeepSpaceReward()
        {
            var economy = new EconomyState(BigDouble.FromLong(1000));
            var tracker = new MilestoneTracker(PipelineTestBed.Milestones, economy);
            var ids = new List<string>();
            tracker.OnMilestoneUnlocked += (sender, args) =>
            {
                ids.Add(args.Milestone.Id);
                Assert.That(args.MaxAltitudeReachedKm, Is.EqualTo(55000000.0));
            };

            Assert.That(tracker.ReportAltitude(55000000.0, 9.0), Is.True);
            Assert.That(ids, Is.EqualTo(new[]
            {
                "ms_stratosphere", "ms_karman", "ms_leo", "ms_station", "ms_geo", "ms_lunar", "ms_mars_transfer"
            }));
            Assert.That(tracker.UnlockedCount, Is.EqualTo(7));
            Assert.That(tracker.Count, Is.EqualTo(7));
            Assert.That(tracker.IsComplete, Is.True);
            Assert.That(tracker.NextMilestone, Is.Null);
            Assert.That(tracker.TotalIncomeMultiplier, Is.EqualTo(1575.0).Within(1e-10));
            Assert.That(economy.Science, Is.EqualTo(14610.0).Within(1e-9));
            Assert.That(tracker.ReportAltitude(1e9, 10.0), Is.False);
            Assert.That(tracker.UnlockedCount, Is.EqualTo(7));
            Assert.That(tracker.TotalIncomeMultiplier, Is.EqualTo(1575.0).Within(1e-10));
        }

        [Test]
        public void ExplicitGrant_IsIdempotent_DoesNotFabricateAltitude_AndRejectsBadInput()
        {
            var economy = new EconomyState(BigDouble.FromLong(1000));
            var tracker = new MilestoneTracker(PipelineTestBed.Milestones, economy);
            int events = 0;
            tracker.OnMilestoneUnlocked += (sender, args) => events++;

            Assert.That(tracker.UnlockExplicit("ms_stratosphere", 2.0), Is.True);
            Assert.That(tracker.UnlockExplicit("ms_stratosphere", 3.0), Is.False);
            Assert.That(tracker.IsUnlocked("ms_stratosphere"), Is.True);
            Assert.That(tracker.IsUnlocked(null), Is.False);
            Assert.That(tracker.MaxAltitudeReachedKm, Is.Zero);
            Assert.That(tracker.NextMilestone.Id, Is.EqualTo("ms_karman"));
            Assert.That(tracker.TotalIncomeMultiplier, Is.EqualTo(1.5).Within(1e-12));
            Assert.That(economy.Science, Is.EqualTo(30.0));
            Assert.That(events, Is.EqualTo(1));

            Assert.Throws<ArgumentException>((TestDelegate)(() => tracker.UnlockExplicit("missing")));
            Assert.Throws<ArgumentOutOfRangeException>((TestDelegate)(() => tracker.ReportAltitude(-1.0)));
            Assert.Throws<ArgumentOutOfRangeException>((TestDelegate)(() => tracker.ReportAltitude(double.NaN)));
            Assert.Throws<ArgumentOutOfRangeException>((TestDelegate)(() => tracker.ReportAltitude(double.PositiveInfinity)));
            Assert.Throws<ArgumentOutOfRangeException>((TestDelegate)(() => tracker.ReportAltitude(10.0, -1.0)));
            Assert.Throws<ArgumentNullException>((TestDelegate)(() => new MilestoneTracker(null, economy)));
            Assert.Throws<ArgumentNullException>((TestDelegate)(() => new MilestoneTracker(PipelineTestBed.Milestones, null)));
            Assert.That(tracker.ReportAltitude(0.0), Is.False);
            Assert.That(tracker.TotalIncomeMultiplier, Is.EqualTo(1.5).Within(1e-12));
        }

        [Test]
        public void Production_RocketKeepsAutomaticHeightSnapshot_AndReportsEachStageAsItOccurs()
        {
            const double openingCash = 1000000.0;
            var pipeline = PipelineTestBed.Create(BigDouble.FromDouble(openingCash), new FixedRandomSource(0.0));
            pipeline.SelectRocket(2);
            RocketInstance produced = null;
            int assembled = 0;
            int launched = 0;
            int stages = 0;
            var sequence = new List<string>();
            pipeline.OnRocketAssembled += (sender, args) =>
            {
                assembled++;
                produced = args.Rocket;
                sequence.Add("assembled");
                pipeline.Vab.CanStartAssembly = () => false;
                Assert.That(pipeline.TryUpgradeRocketModule(RocketModuleKind.Engine), Is.True,
                    "Upgrade after the finished vehicle captured its own flight snapshot.");
            };
            pipeline.OnRocketLaunched += (sender, args) =>
            {
                launched++;
                sequence.Add("launched");
                Assert.That(args.Rocket, Is.SameAs(produced));
            };
            pipeline.OnLaunchStageRevenue += (sender, args) =>
            {
                stages++;
                sequence.Add("stage" + args.StageIndex);
                Assert.That(args.Rocket, Is.SameAs(produced));
            };
            pipeline.OnMilestoneUnlocked += (sender, args) => sequence.Add("milestone:" + args.Milestone.Id);

            int guard = 0;
            while (stages < 5 && guard++ < 2000) { pipeline.Tick(0.05); }

            Assert.That(guard, Is.LessThan(2000));
            Assert.That(assembled, Is.EqualTo(1));
            Assert.That(launched, Is.EqualTo(1));
            Assert.That(stages, Is.EqualTo(5));
            Assert.That(produced, Is.Not.Null);
            Assert.That(pipeline.EngineLevel, Is.EqualTo(2.0));
            Assert.That(produced.AutomaticHeightKm, Is.EqualTo(211.2).Within(1e-9),
                "In-flight milestones use the production snapshot, not the upgraded engine.");
            Assert.That(pipeline.EvaluateActiveRocketPerformance().AutomaticHeightKm,
                Is.EqualTo(253.44).Within(1e-9));
            Assert.That(sequence, Is.EqualTo(new[]
            {
                "assembled", "launched", "stage0", "stage1", "milestone:ms_stratosphere",
                "stage2", "milestone:ms_karman", "stage3", "stage4"
            }));
            Assert.That(pipeline.UnlockedMilestones, Is.EqualTo(new[] { "ms_stratosphere", "ms_karman" }));
            Assert.That(pipeline.MaxAltitudeReachedKm, Is.EqualTo(211.2).Within(1e-9));
            Assert.That(pipeline.NextMilestone.Id, Is.EqualTo("ms_leo"));
            Assert.That(pipeline.Economy.MilestoneMultiplier, Is.EqualTo(3.0).Within(1e-12));
            Assert.That(pipeline.Economy.Science, Is.EqualTo(110.0).Within(1e-9));
            Assert.That(pipeline.Recovery.IsUnlocked, Is.True, "Crossing the Karman milestone unlocks recovery.");
            Assert.That(produced.BaseLaunchValue.ToDouble(), Is.EqualTo(1320.0).Within(1e-9));
            double cash = pipeline.Economy.Cash.ToDouble();
            Assert.That(cash, Is.EqualTo(openingCash - 120.0 + produced.BaseLaunchValue.ToDouble()).Within(1e-6),
                "The newly earned milestone multipliers do not rewrite the already-assembled rocket's value.");
        }
    }
}
