using System;
using System.Collections.Generic;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Simulation.Pipeline;

namespace Starbase.Tests.EditMode
{
    [TestFixture]
    public sealed class PipelineOrchestratorTests
    {
        [Test]
        public void FullCycle_EmitsTypedEventsInOrder_AndPaysFiveExactShares()
        {
            var pipeline = PipelineTestBed.Create();
            var trace = new List<string>();
            var assembled = new List<RocketAssembledEventArgs>();
            var launched = new List<RocketLaunchedEventArgs>();
            var stages = new List<LaunchStageRevenueEventArgs>();
            var landing = new List<BoosterLandingStartedEventArgs>();
            var recovered = new List<BoosterRecoveredEventArgs>();
            pipeline.OnRocketAssembled += (sender, args) =>
            {
                trace.Add("assembled");
                assembled.Add(args);
                pipeline.Vab.CanStartAssembly = () => false;
            };
            pipeline.OnRocketLaunched += (sender, args) => { trace.Add("launched"); launched.Add(args); };
            pipeline.OnLaunchStageRevenue += (sender, args) => { trace.Add("stage" + args.StageIndex); stages.Add(args); };
            pipeline.OnBoosterLandingStarted += (sender, args) => landing.Add(args);
            pipeline.OnBoosterRecovered += (sender, args) => recovered.Add(args);
            BigDouble openingCash = pipeline.Economy.Cash;

            PipelineTestBed.Advance(pipeline, 20.0, 0.05);

            Assert.That(trace, Is.EqualTo(new[] { "assembled", "launched", "stage0", "stage1", "stage2", "stage3", "stage4" }));
            Assert.That(assembled, Has.Count.EqualTo(1));
            Assert.That(launched, Has.Count.EqualTo(1));
            Assert.That(stages, Has.Count.EqualTo(5));
            Assert.That(landing, Is.Empty);
            Assert.That(recovered, Is.Empty);
            Assert.That(pipeline.Vab.BusyBayCount, Is.Zero);
            Assert.That(pipeline.Launch.QueueCount, Is.Zero);
            Assert.That(pipeline.Launch.ActiveFlightCount, Is.Zero);
            Assert.That(assembled[0].Rocket.SerialNumber, Is.EqualTo(1));
            Assert.That(assembled[0].Rocket.Definition.Tier, Is.EqualTo(1));
            Assert.That(assembled[0].AssemblyCost.ToDouble(), Is.EqualTo(100.0).Within(1e-12));
            Assert.That(assembled[0].CompletedAtSec, Is.EqualTo(8.0).Within(1e-8));
            Assert.That(launched[0].Rocket, Is.SameAs(assembled[0].Rocket));
            Assert.That(launched[0].PadSlot, Is.Zero);
            Assert.That(launched[0].LaunchedAtSec, Is.EqualTo(8.0).Within(1e-8));
            Assert.That(launched[0].Rocket.BaseLaunchValue.ToDouble(), Is.EqualTo(100.0).Within(1e-12));

            double paid = 0.0;
            for (int i = 0; i < stages.Count; i++)
            {
                LaunchStageRevenueEventArgs stage = stages[i];
                LaunchStageConfig configured = pipeline.Rules.LaunchStages[i];
                Assert.That(stage.Rocket, Is.SameAs(launched[0].Rocket));
                Assert.That(stage.PadSlot, Is.Zero);
                Assert.That(stage.StageIndex, Is.EqualTo(i));
                Assert.That(stage.StageId, Is.EqualTo(configured.Id));
                Assert.That(stage.IsFinalStage, Is.EqualTo(i == stages.Count - 1));
                Assert.That(PipelineTestBed.AssertMoney(stage.Amount),
                    Is.EqualTo(100.0 * configured.RevenueShare).Within(1e-12));
                Assert.That(stage.EventTimeSec, Is.EqualTo(8.0 + configured.OffsetSec).Within(1e-8));
                paid += stage.Amount.ToDouble();
            }

            Assert.That(paid, Is.EqualTo(100.0).Within(1e-12));
            Assert.That(PipelineTestBed.AssertMoney(pipeline.Economy.Cash - openingCash),
                Is.EqualTo(100.0).Within(1e-8));
            Assert.That(pipeline.Economy.Science, Is.Zero);
            Assert.That(pipeline.ElapsedSeconds, Is.EqualTo(20.0).Within(1e-8));
        }

        [Test]
        public void BalancedCoordination_AppliesOnceToMissionValueAndEveryStage()
        {
            var pipeline = PipelineTestBed.Create(BigDouble.FromLong(1000));
            var transitions = new List<BottleneckChangedEventArgs>();
            var stages = new List<LaunchStageRevenueEventArgs>();
            pipeline.OnBottleneckChanged += (sender, args) => transitions.Add(args);
            Assert.That(pipeline.CurrentBottleneck, Is.EqualTo(BottleneckState.BOTTLENECK_PAD));

            Assert.That(pipeline.Launch.TryUpgradeSpeed(), Is.True);
            Assert.That(pipeline.CurrentBottleneck, Is.EqualTo(BottleneckState.BALANCED));
            Assert.That(pipeline.IsBalancedBonusActive, Is.True);
            Assert.That(pipeline.CurrentCoordinationMultiplier, Is.EqualTo(1.10).Within(1e-12));
            Assert.That(transitions, Has.Count.EqualTo(1));
            Assert.That(transitions[0].Previous, Is.EqualTo(BottleneckState.BOTTLENECK_PAD));
            Assert.That(transitions[0].Current, Is.EqualTo(BottleneckState.BALANCED));
            Assert.That(transitions[0].VabRpm, Is.EqualTo(7.5).Within(1e-12));
            Assert.That(transitions[0].PadRpm, Is.EqualTo(pipeline.Launch.Rpm).Within(1e-12));
            Assert.That(transitions[0].RecoveryRpm, Is.Zero);
            BigDouble cashBeforeProduction = pipeline.Economy.Cash;
            Assert.That(cashBeforeProduction.ToDouble(), Is.EqualTo(800.0).Within(1e-9));

            pipeline.OnRocketAssembled += (sender, args) => pipeline.Vab.CanStartAssembly = () => false;
            pipeline.OnLaunchStageRevenue += (sender, args) => stages.Add(args);
            PipelineTestBed.Advance(pipeline, 20.0, 0.05);

            Assert.That(stages, Has.Count.EqualTo(5));
            double expectedValue = 100.0 * 1.10;
            for (int i = 0; i < stages.Count; i++)
            {
                Assert.That(stages[i].Rocket.BaseLaunchValue.ToDouble(), Is.EqualTo(expectedValue).Within(1e-12));
                Assert.That(stages[i].Amount.ToDouble(),
                    Is.EqualTo(expectedValue * pipeline.Rules.LaunchStages[i].RevenueShare).Within(1e-12));
            }

            Assert.That(PipelineTestBed.AssertMoney(pipeline.Economy.Cash - cashBeforeProduction),
                Is.EqualTo(expectedValue).Within(1e-9));
            Assert.That(pipeline.Economy.Science, Is.Zero);
        }

        [Test]
        public void BottleneckDiagnosis_CoversPadVabRecoveryBalanced_AndOnlyBalancedGetsBonus()
        {
            var padToVab = PipelineTestBed.Create(BigDouble.FromDouble(1e9));
            var firstTransitions = new List<BottleneckChangedEventArgs>();
            padToVab.OnBottleneckChanged += (sender, args) => firstTransitions.Add(args);
            Assert.That(padToVab.CurrentBottleneck, Is.EqualTo(BottleneckState.BOTTLENECK_PAD));
            Assert.That(padToVab.CurrentCoordinationMultiplier, Is.EqualTo(1.0));
            Assert.That(padToVab.IsBalancedBonusActive, Is.False);

            for (int i = 0; i < 4; i++)
            {
                Assert.That(padToVab.Launch.TryUpgradeSpeed(), Is.True);
            }

            Assert.That(padToVab.Launch.Level, Is.EqualTo(5));
            Assert.That(padToVab.VabRpm, Is.EqualTo(7.5).Within(1e-12));
            Assert.That(padToVab.PadRpm, Is.EqualTo(padToVab.Launch.Rpm).Within(1e-12));
            Assert.That(padToVab.PadRpm, Is.GreaterThan(9.0));
            Assert.That(padToVab.CurrentBottleneck, Is.EqualTo(BottleneckState.BOTTLENECK_VAB));
            Assert.That(padToVab.CurrentCoordinationMultiplier, Is.EqualTo(1.0));
            Assert.That(firstTransitions.Count, Is.GreaterThanOrEqualTo(2));
            Assert.That(firstTransitions[0].Current, Is.EqualTo(BottleneckState.BALANCED));
            Assert.That(firstTransitions[firstTransitions.Count - 1].Current, Is.EqualTo(BottleneckState.BOTTLENECK_VAB));
            Assert.That(firstTransitions[firstTransitions.Count - 1].Previous, Is.EqualTo(BottleneckState.BALANCED));

            var recoveryCycle = PipelineTestBed.Create(BigDouble.FromDouble(1e9));
            var secondTransitions = new List<BottleneckChangedEventArgs>();
            recoveryCycle.OnBottleneckChanged += (sender, args) => secondTransitions.Add(args);
            Assert.That(recoveryCycle.CurrentBottleneck, Is.EqualTo(BottleneckState.BOTTLENECK_PAD));
            Assert.That(recoveryCycle.Launch.TryUpgradeSpeed(), Is.True);
            Assert.That(recoveryCycle.CurrentBottleneck, Is.EqualTo(BottleneckState.BALANCED));
            Assert.That(recoveryCycle.UnlockRecovery(), Is.True);
            Assert.That(recoveryCycle.CurrentBottleneck, Is.EqualTo(BottleneckState.BOTTLENECK_RECOVERY),
                "Recovery is diagnosed once VAB and pad are within the balance band.");
            Assert.That(recoveryCycle.CurrentCoordinationMultiplier, Is.EqualTo(1.0));
            Assert.That(recoveryCycle.RecoveryRpm, Is.EqualTo(5.0).Within(1e-12));
            Assert.That(recoveryCycle.IsBalancedBonusActive, Is.False);

            Assert.That(recoveryCycle.Recovery.TryUpgradeSpeed(), Is.True);
            Assert.That(recoveryCycle.CurrentBottleneck, Is.EqualTo(BottleneckState.BOTTLENECK_RECOVERY));
            Assert.That(recoveryCycle.RecoveryRpm, Is.EqualTo(5.85).Within(1e-12));
            Assert.That(recoveryCycle.Recovery.TryUpgradeSpeed(), Is.True);
            Assert.That(recoveryCycle.RecoveryRpm, Is.EqualTo(6.70).Within(1e-12));
            Assert.That(recoveryCycle.CurrentBottleneck, Is.EqualTo(BottleneckState.BALANCED));
            Assert.That(recoveryCycle.CurrentCoordinationMultiplier, Is.EqualTo(1.10).Within(1e-12));
            Assert.That(recoveryCycle.IsBalancedBonusActive, Is.True);
            Assert.That(recoveryCycle.VabRpm, Is.EqualTo(7.5).Within(1e-12));
            Assert.That(recoveryCycle.PadRpm, Is.EqualTo(recoveryCycle.Launch.Rpm).Within(1e-12));
            Assert.That(recoveryCycle.RecoveryRpm, Is.EqualTo(recoveryCycle.Recovery.Rpm).Within(1e-12));
            Assert.That(secondTransitions.Count, Is.EqualTo(3));
            Assert.That(secondTransitions[0].Previous, Is.EqualTo(BottleneckState.BOTTLENECK_PAD));
            Assert.That(secondTransitions[0].Current, Is.EqualTo(BottleneckState.BALANCED));
            Assert.That(secondTransitions[1].Previous, Is.EqualTo(BottleneckState.BALANCED));
            Assert.That(secondTransitions[1].Current, Is.EqualTo(BottleneckState.BOTTLENECK_RECOVERY));
            Assert.That(secondTransitions[2].Previous, Is.EqualTo(BottleneckState.BOTTLENECK_RECOVERY));
            Assert.That(secondTransitions[2].Current, Is.EqualTo(BottleneckState.BALANCED));
        }

        [Test]
        public void MilestoneUnlock_IsIdempotent_GrantsScienceMultiplierAndRecovery_Once()
        {
            var pipeline = PipelineTestBed.Create(BigDouble.FromLong(1000));
            var transitions = new List<BottleneckChangedEventArgs>();
            pipeline.OnBottleneckChanged += (sender, args) => transitions.Add(args);

            Assert.That(pipeline.Recovery.IsUnlocked, Is.False);
            Assert.That(pipeline.Economy.MilestoneMultiplier, Is.EqualTo(1.0));
            Assert.That(pipeline.UnlockMilestone("ms_karman"), Is.True);
            Assert.That(pipeline.Recovery.IsUnlocked, Is.True);
            Assert.That(pipeline.Economy.MilestoneMultiplier, Is.EqualTo(2.0).Within(1e-12));
            Assert.That(pipeline.Economy.Science, Is.EqualTo(80.0).Within(1e-12));
            Assert.That(pipeline.Economy.Cash.ToDouble(), Is.EqualTo(1000.0));
            Assert.That(pipeline.VabRpm, Is.EqualTo(7.5).Within(1e-12));
            Assert.That(pipeline.PadRpm, Is.EqualTo(6.0).Within(1e-12));
            Assert.That(pipeline.RecoveryRpm, Is.EqualTo(5.0).Within(1e-12));
            Assert.That(pipeline.CurrentBottleneck, Is.EqualTo(BottleneckState.BOTTLENECK_PAD),
                "Pad is already outside the VAB band, so it retains priority over recovery.");
            Assert.That(transitions, Is.Empty);
            Assert.That(pipeline.UnlockedMilestones, Has.Count.EqualTo(1));
            Assert.That(pipeline.UnlockedMilestones[0], Is.EqualTo("ms_karman"));

            Assert.That(pipeline.UnlockMilestone("ms_karman"), Is.False);
            Assert.That(pipeline.Economy.MilestoneMultiplier, Is.EqualTo(2.0).Within(1e-12));
            Assert.That(pipeline.Economy.Science, Is.EqualTo(80.0).Within(1e-12));
            Assert.That(transitions, Is.Empty);
            Assert.That(pipeline.UnlockRecovery(), Is.False);
            Assert.That(transitions, Is.Empty);

            var stages = new List<LaunchStageRevenueEventArgs>();
            pipeline.OnRocketAssembled += (sender, args) => pipeline.Vab.CanStartAssembly = () => false;
            pipeline.OnLaunchStageRevenue += (sender, args) => stages.Add(args);
            BigDouble before = pipeline.Economy.Cash;
            PipelineTestBed.Advance(pipeline, 20.0, 0.05);

            Assert.That(stages, Has.Count.EqualTo(5));
            Assert.That(stages[0].Rocket.BaseLaunchValue.ToDouble(), Is.EqualTo(200.0).Within(1e-12));
            Assert.That(PipelineTestBed.AssertMoney(pipeline.Economy.Cash - before), Is.EqualTo(200.0).Within(1e-8));
            Assert.That(pipeline.Economy.Science, Is.EqualTo(80.0).Within(1e-12));

            Assert.That(pipeline.UnlockMilestone("ms_stratosphere"), Is.True);
            Assert.That(pipeline.Economy.MilestoneMultiplier, Is.EqualTo(3.0).Within(1e-12));
            Assert.That(pipeline.Economy.Science, Is.EqualTo(110.0).Within(1e-12));
            Assert.That(pipeline.UnlockMilestone("ms_stratosphere"), Is.False);
            Assert.That(pipeline.Economy.MilestoneMultiplier, Is.EqualTo(3.0).Within(1e-12));
            Assert.That(pipeline.Economy.Science, Is.EqualTo(110.0).Within(1e-12));
            Throws<ArgumentException>(() => pipeline.UnlockMilestone("ms_does_not_exist"));

            var withoutMilestones = PipelineTestBed.Create(includeMilestones: false);
            Throws<InvalidOperationException>(() => withoutMilestones.UnlockMilestone("ms_karman"));
        }

        [Test]
        public void RocketPerformance_MatchesHeightAndReliabilityEquations_AndEnforcesCrewGate()
        {
            var pipeline = PipelineTestBed.Create(economy: new EconomyState(BigDouble.FromLong(20000), 200.0));
            RocketPerformanceResult tier1 = pipeline.EvaluateActiveRocketPerformance();
            Assert.That(tier1.TheoreticalMaxHeightKm, Is.EqualTo(57.75).Within(1e-12));
            Assert.That(tier1.AutomaticHeightKm, Is.EqualTo(46.2).Within(1e-12));
            Assert.That(tier1.Reliability, Is.EqualTo(0.755).Within(1e-12));
            Assert.That(tier1.CrewManifestComplete, Is.False);
            Assert.That(tier1.CanLaunchCrewed, Is.False);

            pipeline.SelectRocket(2);
            pipeline.ConfigureRocketLevels(2.0, 3.0, 2.0, 4.0, 5.0);
            RocketPerformanceResult upgraded = pipeline.EvaluateActiveRocketPerformance();
            Assert.That(upgraded.TheoreticalMaxHeightKm, Is.EqualTo(460.8).Within(1e-10));
            Assert.That(upgraded.AutomaticHeightKm, Is.EqualTo(368.64).Within(1e-10));
            Assert.That(upgraded.Reliability, Is.EqualTo(0.91).Within(1e-12));
            Assert.That(upgraded.CanLaunchCrewed, Is.False);
            Throws<InvalidOperationException>(() => pipeline.EvaluatePerformance(pipeline.ActiveRocket, true));

            Assert.That(pipeline.TryUnlockCrewedModule(CrewedModuleKind.CrewPod), Is.EqualTo(CrewedModulePurchaseResult.Purchased));
            Assert.That(pipeline.EvaluateActiveRocketPerformance().CrewManifestComplete, Is.False);
            Throws<InvalidOperationException>(() => pipeline.EvaluatePerformance(pipeline.ActiveRocket, true));
            Assert.That(pipeline.TryUnlockCrewedModule(CrewedModuleKind.EscapeTower), Is.EqualTo(CrewedModulePurchaseResult.Purchased));
            Assert.That(pipeline.EvaluateActiveRocketPerformance().CrewManifestComplete, Is.True);
            Assert.That(pipeline.EvaluateActiveRocketPerformance().CanLaunchCrewed, Is.True);
            RocketPerformanceResult crewed = pipeline.EvaluatePerformance(pipeline.ActiveRocket, true);
            Assert.That(crewed.CanLaunchCrewed, Is.True);
            Assert.That(crewed.Reliability, Is.EqualTo(0.91).Within(1e-12));

            var lowReliability = PipelineTestBed.Create(economy: new EconomyState(BigDouble.FromLong(20000), 200.0));
            lowReliability.SelectRocket(2);
            Assert.That(lowReliability.TryUnlockCrewedModule(CrewedModuleKind.CrewPod), Is.EqualTo(CrewedModulePurchaseResult.Purchased));
            Assert.That(lowReliability.TryUnlockCrewedModule(CrewedModuleKind.EscapeTower), Is.EqualTo(CrewedModulePurchaseResult.Purchased));
            RocketPerformanceResult tier2Baseline = lowReliability.EvaluateActiveRocketPerformance();
            Assert.That(tier2Baseline.Reliability, Is.EqualTo(0.815).Within(1e-12));
            Assert.That(tier2Baseline.CrewManifestComplete, Is.True);
            Assert.That(tier2Baseline.CanLaunchCrewed, Is.False);
            Throws<InvalidOperationException>(() => lowReliability.EvaluatePerformance(lowReliability.ActiveRocket, true));
            lowReliability.ConfigureRocketLevels(1.0, 1.0, 1.0, 4.0, 1.0);
            Assert.That(lowReliability.EvaluateActiveRocketPerformance().Reliability, Is.EqualTo(0.86).Within(1e-12));
            Assert.That(lowReliability.EvaluatePerformance(lowReliability.ActiveRocket, true).CanLaunchCrewed, Is.True);

            lowReliability.SelectRocket(1);
            lowReliability.ConfigureRocketLevels(100.0, 100.0, 100.0, 100.0, 100.0);
            RocketPerformanceResult capped = lowReliability.EvaluateActiveRocketPerformance();
            Assert.That(capped.Reliability, Is.EqualTo(0.995).Within(1e-12));
            Assert.That(capped.CanLaunchCrewed, Is.False, "Uncrewed-certified Tier 1 must remain ineligible.");
            Throws<InvalidOperationException>(() => lowReliability.EvaluatePerformance(lowReliability.ActiveRocket, true));
            Throws<ArgumentOutOfRangeException>(() => lowReliability.ConfigureRocketLevels(-1.0, 1.0, 1.0, 1.0, 1.0));
            Throws<ArgumentOutOfRangeException>(() => lowReliability.ConfigureRocketLevels(double.NaN, 1.0, 1.0, 1.0, 1.0));
            Throws<ArgumentOutOfRangeException>(() => lowReliability.SelectRocket(99));
        }

        [Test]
        public void Tier2Recovery_OnSuccess_PaysReuseValue_WithoutDoubleDiscount()
        {
            RecoveryProbe run = RunTier2(0.0);
            PipelineOrchestrator pipeline = run.Pipeline;
            double missionValue = 1200.0 * 1.10;
            double successProbability = 0.815;
            double expectedRecovery = missionValue * 0.30;

            Assert.That(run.Assembled, Has.Count.EqualTo(1));
            Assert.That(run.Launched, Has.Count.EqualTo(1));
            Assert.That(run.Stages, Has.Count.EqualTo(5));
            Assert.That(run.LandingStarted, Has.Count.EqualTo(1));
            Assert.That(run.Recovered, Has.Count.EqualTo(1));
            Assert.That(run.Trace, Is.EqualTo(new[]
            {
                "assembled", "launched", "stage0", "stage1", "stage2", "stage3", "stage4", "landing", "recovered"
            }));
            RocketInstance rocket = run.Assembled[0].Rocket;
            BoosterLandingStartedEventArgs landing = run.LandingStarted[0];
            BoosterRecoveredEventArgs recovery = run.Recovered[0];
            Assert.That(rocket.Definition.Tier, Is.EqualTo(2));
            Assert.That(rocket.Definition.SupportsRecovery, Is.True);
            Assert.That(rocket.BaseLaunchValue.ToDouble(), Is.EqualTo(missionValue).Within(1e-12));
            Assert.That(landing.Booster, Is.SameAs(rocket));
            Assert.That(landing.StartedAtSec, Is.EqualTo(22.0).Within(1e-8));
            Assert.That(recovery.Booster, Is.SameAs(rocket));
            Assert.That(recovery.Outcome, Is.EqualTo(RecoveryOutcome.Recovered));
            Assert.That(recovery.ScienceReward, Is.Zero);
            Assert.That(recovery.CashReward.ToDouble(), Is.EqualTo(expectedRecovery).Within(1e-9));
            Assert.That(recovery.CashReward.ToDouble() * successProbability,
                Is.EqualTo(missionValue * 0.30 * successProbability).Within(1e-9),
                "A successful payout carries no second probability discount.");
            Assert.That(recovery.CompletedAtSec, Is.EqualTo(34.0).Within(1e-8));
            Assert.That(pipeline.Recovery.RemainingSeconds(0), Is.Zero);
            Assert.That(pipeline.Recovery.BusyBayCount, Is.Zero);
            Assert.That(pipeline.Recovery.WaitingCount, Is.Zero);
            Assert.That(pipeline.Economy.Science, Is.Zero);
            double paidOnLaunch = 0.0;
            foreach (LaunchStageRevenueEventArgs stage in run.Stages)
            {
                paidOnLaunch += stage.Amount.ToDouble();
                Assert.That(stage.Rocket, Is.SameAs(rocket));
            }

            Assert.That(paidOnLaunch, Is.EqualTo(missionValue).Within(1e-8));
            Assert.That(PipelineTestBed.AssertMoney(pipeline.Economy.Cash),
                Is.EqualTo(run.CashBefore + missionValue + expectedRecovery).Within(1e-8));
        }

        [Test]
        public void Tier2Recovery_OnRud_PaysSalvageShareAndScience()
        {
            RecoveryProbe run = RunTier2(0.999);
            double missionValue = 1200.0 * 1.10;
            double expectedSalvage = missionValue * 0.25;
            Assert.That(run.Trace, Is.EqualTo(new[]
            {
                "assembled", "launched", "stage0", "stage1", "stage2", "stage3", "stage4", "landing", "recovered"
            }));
            Assert.That(run.Recovered, Has.Count.EqualTo(1));
            BoosterRecoveredEventArgs recovery = run.Recovered[0];
            Assert.That(recovery.Booster, Is.SameAs(run.Assembled[0].Rocket));
            Assert.That(recovery.Outcome, Is.EqualTo(RecoveryOutcome.RUD));
            Assert.That(recovery.CashReward.ToDouble(), Is.EqualTo(expectedSalvage).Within(1e-9));
            Assert.That(recovery.ScienceReward, Is.EqualTo(5.0).Within(1e-12));
            Assert.That(recovery.CompletedAtSec, Is.EqualTo(34.0).Within(1e-8));
            Assert.That(run.Pipeline.Economy.Science, Is.EqualTo(5.0).Within(1e-12));
            Assert.That(PipelineTestBed.AssertMoney(run.Pipeline.Economy.Cash),
                Is.EqualTo(run.CashBefore + missionValue + expectedSalvage).Within(1e-8));
            Assert.That(run.Pipeline.Recovery.WaitingCount, Is.Zero);
            Assert.That(run.Pipeline.Recovery.BusyBayCount, Is.Zero);
        }

        [Test]
        public void Tier2Recovery_UsesUpgradedReuseRatio()
        {
            RecoveryProbe run = RunTier2(0.0, p =>
            {
                Assert.That(p.Recovery.TryUpgradeBenefit(), Is.True);
                Assert.That(p.Recovery.TryUpgradeBenefit(), Is.True);
            });
            double missionValue = 1200.0 * 1.10;
            Assert.That(run.Pipeline.Recovery.Level, Is.EqualTo(3));
            Assert.That(run.Pipeline.Recovery.ReuseCashRatio, Is.EqualTo(0.36).Within(1e-12));
            Assert.That(run.CashBefore, Is.EqualTo(10000.0 - 400.0 - 512.0).Within(1e-8));
            BoosterRecoveredEventArgs recovery = run.Recovered[0];
            Assert.That(recovery.Outcome, Is.EqualTo(RecoveryOutcome.Recovered));
            Assert.That(recovery.CashReward.ToDouble(), Is.EqualTo(missionValue * 0.36).Within(1e-9));
            Assert.That(PipelineTestBed.AssertMoney(run.Pipeline.Economy.Cash),
                Is.EqualTo(run.CashBefore + missionValue + missionValue * 0.36).Within(1e-8));
        }

        [Test]
        public void Tier2Recovery_UsesAvionicsReliabilityAsSuccessProbability()
        {
            const double roll = 0.86;
            RecoveryProbe run = RunTier2(roll, p => p.ConfigureRocketLevels(1.0, 1.0, 1.0, 5.0, 1.0));
            double upgradedReliability = 0.78 + 0.015 * 5.0 + 0.01 + 0.01;
            Assert.That(upgradedReliability, Is.EqualTo(0.875).Within(1e-12));
            Assert.That(roll, Is.LessThan(upgradedReliability));
            BoosterRecoveredEventArgs recovery = run.Recovered[0];
            Assert.That(recovery.Outcome, Is.EqualTo(RecoveryOutcome.Recovered));
            Assert.That(recovery.CashReward.ToDouble(),
                Is.EqualTo(1320.0 * 0.30).Within(1e-9),
                "Different reliability values must not re-scale the payout on a successful landing.");
            Assert.That(run.Pipeline.Economy.Science, Is.Zero);
        }

        [Test]
        public void Tier2LockedRecovery_DoesNotEnqueueOrPayBooster()
        {
            var pipeline = PipelineTestBed.Create(includeMilestones: false);
            var stages = new List<LaunchStageRevenueEventArgs>();
            int landing = 0;
            int recovered = 0;
            pipeline.SelectRocket(2);
            pipeline.OnRocketAssembled += (sender, args) => pipeline.Vab.CanStartAssembly = () => false;
            pipeline.OnLaunchStageRevenue += (sender, args) => stages.Add(args);
            pipeline.OnBoosterLandingStarted += (sender, args) => landing++;
            pipeline.OnBoosterRecovered += (sender, args) => recovered++;

            PipelineTestBed.Advance(pipeline, 30.0, 0.05);

            Assert.That(stages, Has.Count.EqualTo(5));
            Assert.That(landing, Is.Zero);
            Assert.That(recovered, Is.Zero);
            Assert.That(pipeline.Recovery.IsUnlocked, Is.False);
            Assert.That(pipeline.Recovery.WaitingCount, Is.Zero);
            Assert.That(pipeline.Economy.Science, Is.Zero);
            Assert.That(PipelineTestBed.AssertMoney(pipeline.Economy.Cash), Is.EqualTo(1000.0 + 1320.0).Within(1e-8));
        }

        [Test]
        public void Tier1_SupportsRecoveryFalse_DoesNotEnterLandingLaneWhenUnlocked()
        {
            var pipeline = PipelineTestBed.Create();
            var stages = new List<LaunchStageRevenueEventArgs>();
            int landing = 0;
            int recovered = 0;
            Assert.That(pipeline.UnlockRecovery(), Is.True);
            pipeline.OnRocketAssembled += (sender, args) => pipeline.Vab.CanStartAssembly = () => false;
            pipeline.OnLaunchStageRevenue += (sender, args) => stages.Add(args);
            pipeline.OnBoosterLandingStarted += (sender, args) => landing++;
            pipeline.OnBoosterRecovered += (sender, args) => recovered++;

            PipelineTestBed.Advance(pipeline, 20.0, 0.05);

            Assert.That(stages, Has.Count.EqualTo(5));
            Assert.That(stages[0].Rocket.Definition.SupportsRecovery, Is.False);
            Assert.That(landing, Is.Zero);
            Assert.That(recovered, Is.Zero);
            Assert.That(pipeline.Recovery.WaitingCount, Is.Zero);
            Assert.That(pipeline.Economy.Science, Is.Zero);
            double launchValue = stages[0].Rocket.BaseLaunchValue.ToDouble();
            Assert.That(launchValue, Is.EqualTo(100.0).Within(1e-12));
            Assert.That(PipelineTestBed.AssertMoney(pipeline.Economy.Cash), Is.EqualTo(1000.0 + launchValue).Within(1e-8));
        }

        private static RecoveryProbe RunTier2(double roll, Action<PipelineOrchestrator> configure = null)
        {
            var probe = new RecoveryProbe();
            probe.Pipeline = PipelineTestBed.Create(BigDouble.FromLong(10000), new FixedRandomSource(roll), includeMilestones: false);
            PipelineOrchestrator pipeline = probe.Pipeline;
            pipeline.SelectRocket(2);
            Assert.That(pipeline.UnlockRecovery(), Is.True);
            if (configure != null)
            {
                configure(pipeline);
            }

            probe.CashBefore = pipeline.Economy.Cash.ToDouble();
            probe.Pipeline.OnRocketAssembled += (sender, args) =>
            {
                probe.Trace.Add("assembled");
                probe.Assembled.Add(args);
                pipeline.Vab.CanStartAssembly = () => false;
            };
            probe.Pipeline.OnRocketLaunched += (sender, args) =>
            {
                probe.Trace.Add("launched");
                probe.Launched.Add(args);
            };
            probe.Pipeline.OnLaunchStageRevenue += (sender, args) =>
            {
                probe.Trace.Add("stage" + args.StageIndex);
                probe.Stages.Add(args);
            };
            probe.Pipeline.OnBoosterLandingStarted += (sender, args) =>
            {
                probe.Trace.Add("landing");
                probe.LandingStarted.Add(args);
            };
            probe.Pipeline.OnBoosterRecovered += (sender, args) =>
            {
                probe.Trace.Add("recovered");
                probe.Recovered.Add(args);
            };
            PipelineTestBed.Advance(pipeline, 50.0, 0.05);
            return probe;
        }

        private static T Throws<T>(Action code) where T : Exception
        {
            return Assert.Throws<T>((TestDelegate)(() => { code(); }));
        }

        private sealed class RecoveryProbe
        {
            public readonly List<string> Trace = new List<string>();
            public readonly List<RocketAssembledEventArgs> Assembled = new List<RocketAssembledEventArgs>();
            public readonly List<RocketLaunchedEventArgs> Launched = new List<RocketLaunchedEventArgs>();
            public readonly List<LaunchStageRevenueEventArgs> Stages = new List<LaunchStageRevenueEventArgs>();
            public readonly List<BoosterLandingStartedEventArgs> LandingStarted = new List<BoosterLandingStartedEventArgs>();
            public readonly List<BoosterRecoveredEventArgs> Recovered = new List<BoosterRecoveredEventArgs>();
            public PipelineOrchestrator Pipeline;
            public double CashBefore;
        }
    }
}
