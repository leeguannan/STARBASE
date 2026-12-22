using System;
using System.Collections.Generic;
using System.Globalization;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Simulation.Pipeline;

namespace Starbase.Tests.EditMode
{
    /// <summary>M4-T1: one ledger owns research, certification, premiums, LAS and forward migration.</summary>
    public sealed class CrewedProgramTests
    {
        private static PipelineOrchestrator Funded(IRandomSource random, double science = 200.0)
        {
            return PipelineTestBed.Create(economy: new EconomyState(BigDouble.FromLong(20000), science), random: random);
        }

        private static PipelineOrchestrator ReliableTier2(IRandomSource random, double science = 200.0)
        {
            PipelineOrchestrator pipeline = Funded(random, science);
            pipeline.SelectRocket(2);
            Assert.That(pipeline.ActiveRocket.Tier, Is.EqualTo(2));
            pipeline.ConfigureRocketLevels(1.0, 1.0, 1.0, 4.0, 1.0);
            Assert.That(pipeline.EvaluateActiveRocketPerformance().Reliability, Is.EqualTo(0.86).Within(1e-12));
            return pipeline;
        }

        private static void BuyBoth(PipelineOrchestrator pipeline)
        {
            Assert.That(pipeline.TryUnlockCrewedModule(CrewedModuleKind.CrewPod), Is.EqualTo(CrewedModulePurchaseResult.Purchased));
            Assert.That(pipeline.TryUnlockCrewedModule(CrewedModuleKind.EscapeTower), Is.EqualTo(CrewedModulePurchaseResult.Purchased));
        }

        [Test]
        public void Config_IsExternal_WithFiniteHumanRatingBoundsAndLinearPerTierBands()
        {
            CrewedProgramRules rules = PipelineTestBed.Rules.CrewedProgram;
            Assert.That(rules.Research.CrewPodCashCost.ToDouble(), Is.EqualTo(4500.0).Within(1e-9));
            Assert.That(rules.Research.CrewPodScienceCost, Is.EqualTo(45.0));
            Assert.That(rules.Research.EscapeTowerCashCost.ToDouble(), Is.EqualTo(7500.0).Within(1e-9));
            Assert.That(rules.Research.EscapeTowerScienceCost, Is.EqualTo(65.0));
            Assert.That(rules.Revenue.MinimumMultiplier, Is.EqualTo(1.8));
            Assert.That(rules.Revenue.MaximumMultiplier, Is.EqualTo(3.5));
            Assert.That(rules.SuccessRewards.Reputation, Is.EqualTo(12.0));
            Assert.That(rules.SuccessRewards.Science, Is.EqualTo(25.0));
            Assert.That(rules.EscapeSystem.InsurancePayoutCoefficient, Is.EqualTo(0.65));
            Assert.That(rules.EscapeSystem.SafetyTelemetryScience, Is.EqualTo(25.0));
            Assert.That(rules.Revenue.Bands.Count, Is.EqualTo(4));
            for (int i = 0; i < rules.Revenue.Bands.Count; i++)
            {
                CrewedRevenueBand band = rules.Revenue.Bands[i];
                Assert.That(band.AtThresholdMultiplier, Is.GreaterThanOrEqualTo(1.8));
                Assert.That(band.AtReliabilityCapMultiplier, Is.LessThanOrEqualTo(3.5));
                Assert.That(rules.Revenue.MultiplierFor(band.Tier, 0.85), Is.EqualTo(band.AtThresholdMultiplier).Within(1e-12));
                Assert.That(rules.Revenue.MultiplierFor(band.Tier, 0.995), Is.EqualTo(band.AtReliabilityCapMultiplier).Within(1e-12));
                double midpoint = (0.85 + 0.995) * 0.5;
                double expected = (band.AtThresholdMultiplier + band.AtReliabilityCapMultiplier) * 0.5;
                Assert.That(rules.Revenue.MultiplierFor(band.Tier, midpoint), Is.EqualTo(expected).Within(1e-12));
            }
            Assert.That(rules.Revenue.MultiplierFor(2, 0.86), Is.GreaterThan(1.8).And.LessThan(2.8));
            Assert.That(rules.Revenue.MultiplierFor(2, 0.0), Is.EqualTo(1.8), "Sub-threshold values clamp to the band floor.");
            Assert.That(rules.Revenue.MultiplierFor(2, 1.0), Is.EqualTo(2.8), "Super-cap values clamp to the band ceiling.");
            Assert.Throws<ArgumentOutOfRangeException>((TestDelegate)(() => rules.Revenue.MultiplierFor(99, 0.9)));
            Assert.Throws<ArgumentOutOfRangeException>((TestDelegate)(() => rules.Revenue.MultiplierFor(2, double.NaN)));
        }

        [Test]
        public void Research_IsAtomic_NoDebt_NoDoubleCharge_AndIrreversible()
        {
            var economy = new EconomyState(BigDouble.FromLong(10000), 100.0);
            PipelineOrchestrator pipeline = PipelineTestBed.Create(economy: economy);
            var purchases = new List<CrewedModuleKind>();
            int saves = 0;
            pipeline.OnCrewedModulePurchased += purchases.Add;
            pipeline.OnPersistentStateChanged += () => saves++;

            Assert.That(pipeline.TryUnlockCrewedModule(CrewedModuleKind.CrewPod), Is.EqualTo(CrewedModulePurchaseResult.Purchased));
            Assert.That(economy.Cash.ToDouble(), Is.EqualTo(5500.0).Within(1e-9));
            Assert.That(economy.Science, Is.EqualTo(55.0).Within(1e-12));
            Assert.That(pipeline.HasCrewPod && !pipeline.HasEscapeTower, Is.True);
            Assert.That(saves, Is.EqualTo(1));
            Assert.That(pipeline.TryUnlockCrewedModule(CrewedModuleKind.CrewPod), Is.EqualTo(CrewedModulePurchaseResult.AlreadyOwned));
            Assert.That(economy.Cash.ToDouble(), Is.EqualTo(5500.0).Within(1e-9));
            Assert.That(economy.Science, Is.EqualTo(55.0).Within(1e-12));

            Assert.That(pipeline.TryUnlockCrewedModule(CrewedModuleKind.EscapeTower), Is.EqualTo(CrewedModulePurchaseResult.InsufficientCash));
            Assert.That(economy.Cash.ToDouble(), Is.EqualTo(5500.0).Within(1e-9));
            Assert.That(economy.Science, Is.EqualTo(55.0).Within(1e-12));
            Assert.That(pipeline.HasEscapeTower, Is.False);

            var noResearch = new EconomyState(BigDouble.FromLong(10000), 44.9);
            PipelineOrchestrator insufficient = PipelineTestBed.Create(economy: noResearch);
            Assert.That(insufficient.TryUnlockCrewedModule(CrewedModuleKind.CrewPod), Is.EqualTo(CrewedModulePurchaseResult.InsufficientScience));
            Assert.That(noResearch.Cash.ToDouble(), Is.EqualTo(10000.0).Within(1e-9), "A failed research purchase never debits cash.");
            Assert.That(noResearch.Science, Is.EqualTo(44.9));
            Assert.That(insufficient.HasCrewPod, Is.False);

            var towerOnly = new EconomyState(BigDouble.FromLong(20000), 64.0);
            PipelineOrchestrator tower = PipelineTestBed.Create(economy: towerOnly);
            Assert.That(tower.TryUnlockCrewedModule(CrewedModuleKind.EscapeTower), Is.EqualTo(CrewedModulePurchaseResult.InsufficientScience));
            Assert.That(towerOnly.Cash.ToDouble(), Is.EqualTo(20000.0).Within(1e-9));
            Assert.That(towerOnly.Science, Is.EqualTo(64.0));
            Assert.That(purchases, Is.EqualTo(new[] { CrewedModuleKind.CrewPod }));
            Assert.Throws<ArgumentOutOfRangeException>((TestDelegate)(() => pipeline.TryUnlockCrewedModule((CrewedModuleKind)999)));
        }

        [Test]
        public void Certification_RejectsEachMissingGate_AndAcceptsOnlyTheCompleteManifest()
        {
            PipelineOrchestrator low = Funded(new FixedRandomSource(0.99));
            low.SelectRocket(2);
            BuyBoth(low);
            Assert.That(low.EvaluateActiveRocketPerformance().Reliability, Is.EqualTo(0.815).Within(1e-12));
            Assert.That(low.TrySetCrewedMode(true), Is.EqualTo(CrewedCertificationFailure.ReliabilityBelowThreshold));
            Assert.That(low.CrewedModeEnabled, Is.False);

            PipelineOrchestrator pipeline = ReliableTier2(new FixedRandomSource(0.99));
            Assert.That(pipeline.TrySetCrewedMode(true), Is.EqualTo(CrewedCertificationFailure.MissingCrewPod));
            Assert.That(pipeline.CrewedModeEnabled, Is.False);
            Assert.That(pipeline.TryUnlockCrewedModule(CrewedModuleKind.CrewPod), Is.EqualTo(CrewedModulePurchaseResult.Purchased));
            Assert.That(pipeline.TrySetCrewedMode(true), Is.EqualTo(CrewedCertificationFailure.MissingEscapeTower));
            Assert.That(pipeline.CrewedModeEnabled, Is.False);
            Assert.That(pipeline.TryUnlockCrewedModule(CrewedModuleKind.EscapeTower), Is.EqualTo(CrewedModulePurchaseResult.Purchased));
            Assert.That(pipeline.EvaluateCrewedCertification(pipeline.ActiveRocket), Is.EqualTo(CrewedCertificationFailure.None));
            Assert.That(pipeline.TrySetCrewedMode(true), Is.EqualTo(CrewedCertificationFailure.None));
            Assert.That(pipeline.CrewedModeEnabled, Is.True);
            Assert.That(pipeline.TrySetCrewedMode(true), Is.EqualTo(CrewedCertificationFailure.None));
            Assert.That(pipeline.TrySetCrewedMode(false), Is.EqualTo(CrewedCertificationFailure.None));
            Assert.That(pipeline.CrewedModeEnabled, Is.False);

            pipeline.SelectRocket(1);
            Assert.That(pipeline.EvaluateCrewedCertification(pipeline.ActiveRocket), Is.EqualTo(CrewedCertificationFailure.UnsupportedGeneration));
            Assert.That(pipeline.TrySetCrewedMode(true), Is.EqualTo(CrewedCertificationFailure.UnsupportedGeneration));
            Assert.That(pipeline.CrewedModeEnabled, Is.False);
        }

        [Test]
        public void CrewedAssembly_AppliesLinearPremium_AndPaysSuccessRewardsExactlyOnce()
        {
            const double reliability = 0.86;
            double expectedMultiplier = PipelineTestBed.Rules.CrewedProgram.Revenue.MultiplierFor(2, reliability);
            PipelineOrchestrator crew = ReliableTier2(new FixedRandomSource(0.99));
            BuyBoth(crew);
            Assert.That(crew.TrySetCrewedMode(true), Is.EqualTo(CrewedCertificationFailure.None));
            PipelineOrchestrator control = ReliableTier2(new FixedRandomSource(0.99), science: 90.0);

            RocketInstance crewVehicle = null;
            RocketInstance plainVehicle = null;
            BigDouble crewedStages = BigDouble.Zero;
            BigDouble plainStages = BigDouble.Zero;
            var completions = new List<CrewedMissionCompletedEventArgs>();
            bool crewDone = false;
            bool plainDone = false;
            int crewSaves = 0;
            crew.OnRocketAssembled += (sender, args) => { if (crewVehicle == null) { crewVehicle = args.Rocket; } };
            control.OnRocketAssembled += (sender, args) => { if (plainVehicle == null) { plainVehicle = args.Rocket; } };
            crew.OnLaunchStageRevenue += (sender, args) =>
            {
                if (!ReferenceEquals(args.Rocket, crewVehicle)) { return; }
                crewedStages += args.Amount;
                if (args.IsFinalStage) { crewDone = true; }
            };
            control.OnLaunchStageRevenue += (sender, args) =>
            {
                if (!ReferenceEquals(args.Rocket, plainVehicle)) { return; }
                plainStages += args.Amount;
                if (args.IsFinalStage) { plainDone = true; }
            };
            crew.OnCrewedMissionCompleted += (sender, args) => completions.Add(args);
            crew.OnPersistentStateChanged += () => crewSaves++;
            for (int i = 0; i < 4000 && (!crewDone || !plainDone); i++)
            {
                crew.Tick(0.05);
                control.Tick(0.05);
            }

            Assert.That(crewDone && plainDone, Is.True, "Both first missions should finish within 200 simulated seconds.");
            Assert.That(crewVehicle.Crewed, Is.True);
            Assert.That(crewVehicle.CrewCount, Is.EqualTo(4));
            Assert.That(crewVehicle.CrewedReliability, Is.EqualTo(reliability).Within(1e-12));
            Assert.That(crewVehicle.CrewedRevenueMultiplier, Is.EqualTo(expectedMultiplier).Within(1e-12));
            Assert.That(plainVehicle.Crewed, Is.False);
            Assert.That(plainVehicle.CrewCount, Is.Zero);
            Assert.That(crewVehicle.BaseLaunchValue.ToDouble() / plainVehicle.BaseLaunchValue.ToDouble(), Is.EqualTo(expectedMultiplier).Within(1e-9));
            Assert.That(crewedStages.ToDouble() / plainStages.ToDouble(), Is.EqualTo(expectedMultiplier).Within(1e-9), "The full mission, not just its valuation, receives the premium.");
            Assert.That(expectedMultiplier, Is.GreaterThan(1.8).And.LessThan(2.8));
            Assert.That(completions, Has.Count.EqualTo(1));
            Assert.That(completions[0].RevenueMultiplier, Is.EqualTo(expectedMultiplier).Within(1e-12));
            Assert.That(completions[0].ReputationReward, Is.EqualTo(12.0));
            Assert.That(completions[0].ScienceReward, Is.EqualTo(25.0));
            Assert.That(crew.CrewedLaunches, Is.GreaterThanOrEqualTo(1));
            Assert.That(crew.CrewedSuccesses, Is.EqualTo(1));
            Assert.That(crew.CrewEscapeSuccesses, Is.Zero);
            Assert.That(crew.CrewedReputation, Is.EqualTo(12.0).Within(1e-12));
            Assert.That(crew.CrewedCasualties, Is.Zero);
            Assert.That(crew.Economy.Science - control.Economy.Science, Is.EqualTo(25.0).Within(1e-9));
            Assert.That(crewSaves, Is.GreaterThan(0));

            double cashAfter = crew.Economy.Cash.ToDouble();
            double scienceAfter = crew.Economy.Science;
            crew.Tick(0.0);
            Assert.That(crew.CrewedSuccesses, Is.EqualTo(1), "The final-stage reward is guarded against replay.");
            Assert.That(crew.Economy.Cash.ToDouble(), Is.GreaterThanOrEqualTo(cashAfter));
            Assert.That(crew.Economy.Science, Is.GreaterThanOrEqualTo(scienceAfter));
        }

        [Test]
        public void InjectedFault_ForcesLas_NoCasualties_NoDebit_AndFundedInsurance()
        {
            PipelineOrchestrator pipeline = ReliableTier2(new FixedRandomSource(0.01));
            BuyBoth(pipeline);
            Assert.That(pipeline.TrySetCrewedMode(true), Is.EqualTo(CrewedCertificationFailure.None));
            double cashAfterResearch = pipeline.Economy.Cash.ToDouble();
            double scienceAfterResearch = pipeline.Economy.Science;
            Assert.That(cashAfterResearch, Is.EqualTo(8000.0).Within(1e-9));
            Assert.That(scienceAfterResearch, Is.EqualTo(90.0).Within(1e-12));
            var escapes = new List<CrewEscapeTriggeredEventArgs>();
            var launchOrder = new List<string>();
            int completions = 0;
            BigDouble crewedRevenue = BigDouble.Zero;
            pipeline.OnRocketLaunched += (sender, args) => launchOrder.Add("LAUNCH:" + args.Rocket.Crewed);
            pipeline.OnCrewEscapeTriggered += (sender, args) => { launchOrder.Add("LAS"); escapes.Add(args); };
            pipeline.OnCrewedMissionCompleted += (sender, args) => completions++;
            pipeline.OnLaunchStageRevenue += (sender, args) => { if (args.Rocket.Crewed) { crewedRevenue += args.Amount; } };

            for (int i = 0; i < 1000 && escapes.Count < 3; i++) { pipeline.Tick(0.05); }
            Assert.That(escapes, Has.Count.EqualTo(3), "Every crewed launch draws the injected early fault.");
            CrewEscapeTriggeredEventArgs first = escapes[0];
            Assert.That(first.Rocket.Crewed, Is.True);
            Assert.That(first.Rocket.CrewedEscapeAborted, Is.True);
            Assert.That(first.Reliability, Is.EqualTo(0.86).Within(1e-12));
            Assert.That(first.FailureProbability, Is.EqualTo(0.14).Within(1e-12));
            Assert.That(first.RandomDraw, Is.EqualTo(0.01).Within(1e-12));
            Assert.That(first.CrewSurvivors, Is.EqualTo(4));
            Assert.That(first.CrewCasualties, Is.Zero);
            Assert.That(first.ZeroCasualties, Is.True);
            double expectedInsurance = first.Rocket.BaseLaunchValue.ToDouble() * 0.65;
            Assert.That(first.InsurancePayout.ToDouble(), Is.EqualTo(expectedInsurance).Within(1e-8));
            Assert.That(first.ScienceReward, Is.EqualTo(25.0));
            Assert.That(crewedRevenue.ToDouble(), Is.EqualTo(0.0), "LAS removes the flight before any revenue stage.");
            Assert.That(completions, Is.Zero);
            Assert.That(pipeline.CrewedLaunches, Is.EqualTo(3));
            Assert.That(pipeline.CrewEscapeSuccesses, Is.EqualTo(3));
            Assert.That(pipeline.CrewedSuccesses, Is.Zero);
            Assert.That(pipeline.CrewedReputation, Is.Zero);
            Assert.That(pipeline.CrewedCasualties, Is.Zero);
            Assert.That(pipeline.ZeroCasualties, Is.Zero);
            Assert.That(pipeline.Economy.Cash.ToDouble(), Is.EqualTo(cashAfterResearch + escapes[0].InsurancePayout.ToDouble() + escapes[1].InsurancePayout.ToDouble() + escapes[2].InsurancePayout.ToDouble()).Within(1e-7));
            Assert.That(pipeline.Economy.Cash.ToDouble(), Is.GreaterThan(cashAfterResearch), "LAS is funded by insurance, never a debit.");
            Assert.That(pipeline.Economy.Science, Is.EqualTo(scienceAfterResearch + 75.0).Within(1e-9));
            Assert.That(launchOrder, Has.Count.EqualTo(6));
            for (int i = 0; i < 6; i += 2)
            {
                Assert.That(launchOrder[i], Is.EqualTo("LAUNCH:True"));
                Assert.That(launchOrder[i + 1], Is.EqualTo("LAS"));
            }
        }

        [Test]
        public void DisabledOrUncertifiedCrewedMode_ProducesOrdinaryUncrewedVehicles()
        {
            PipelineOrchestrator pipeline = ReliableTier2(new FixedRandomSource(0.01));
            BuyBoth(pipeline);
            RocketInstance first = null;
            int escapes = 0;
            pipeline.OnRocketAssembled += (sender, args) => { if (first == null) { first = args.Rocket; } };
            pipeline.OnCrewEscapeTriggered += (sender, args) => escapes++;
            for (int i = 0; i < 500 && first == null; i++) { pipeline.Tick(0.05); }
            Assert.That(first, Is.Not.Null);
            Assert.That(first.Crewed, Is.False);
            Assert.That(first.CrewCount, Is.Zero);
            Assert.That(first.CrewedRevenueMultiplier, Is.EqualTo(1.0));
            Assert.That(pipeline.CrewedModeEnabled, Is.False);
            Assert.That(escapes, Is.Zero);
        }

        [Test]
        public void SaveV3_RoundTripsHumanRating_AndRejectsCorruptCountsWithoutMutation()
        {
            PipelineOrchestrator pipeline = ReliableTier2(new FixedRandomSource(0.99));
            BuyBoth(pipeline);
            Assert.That(pipeline.TrySetCrewedMode(true), Is.EqualTo(CrewedCertificationFailure.None));
            bool finished = false;
            pipeline.OnCrewedMissionCompleted += (sender, args) => finished = true;
            for (int i = 0; i < 4000 && !finished; i++) { pipeline.Tick(0.05); }
            Assert.That(finished, Is.True);
            pipeline.Milestones.UnlockExplicit("ms_karman", 1.0);
            SaveData saved = pipeline.ExportSaveSnapshot(9876L);
            string json = SaveSerializer.Serialize(saved);
            Assert.That(json, Does.Contain("\"schemaVersion\":7"));
            Assert.That(json, Does.Contain("\"crewedProgram\":{"));
            SaveData parsed = SaveSerializer.Deserialize(json);
            Assert.That(parsed.SchemaVersion, Is.EqualTo(SaveMigrationPipeline.CurrentVersion));
            Assert.That(parsed.CrewedProgram.HasCrewPod && parsed.CrewedProgram.HasEscapeTower && parsed.CrewedProgram.CrewedModeEnabled, Is.True);
            Assert.That(parsed.CrewedProgram.CrewedLaunches, Is.EqualTo(pipeline.CrewedLaunches).And.GreaterThanOrEqualTo(1));
            Assert.That(parsed.CrewedProgram.CrewedSuccesses, Is.EqualTo(1));
            Assert.That(parsed.CrewedProgram.EscapeSuccesses, Is.Zero);
            Assert.That(parsed.CrewedProgram.Reputation, Is.EqualTo(12.0));

            PipelineOrchestrator restored = PipelineTestBed.Create(random: new FixedRandomSource(0.99));
            restored.Milestones.UnlockExplicit("ms_karman", 1.0);
            restored.RestoreSaveSnapshot(parsed);
            Assert.That(restored.HasCrewPod && restored.HasEscapeTower && restored.CrewedModeEnabled, Is.True);
            Assert.That(restored.CrewedLaunches, Is.EqualTo(pipeline.CrewedLaunches));
            Assert.That(restored.CrewedSuccesses, Is.EqualTo(1));
            Assert.That(restored.CrewedReputation, Is.EqualTo(12.0));
            Assert.That(restored.ActiveRocket.Tier, Is.EqualTo(2));
            Assert.That(restored.AvionicsLevel, Is.EqualTo(4.0));
            Assert.That(restored.Economy.Cash.ToDouble(), Is.EqualTo(pipeline.Economy.Cash.ToDouble()).Within(1e-6));

            SaveData corrupt = SaveSerializer.Deserialize(json);
            corrupt.CrewedProgram.EscapeSuccesses = corrupt.CrewedProgram.CrewedLaunches + 1;
            Assert.Throws<SaveFormatException>((TestDelegate)(() => restored.RestoreSaveSnapshot(corrupt)));
            Assert.That(restored.CrewedSuccesses, Is.EqualTo(1), "Failed validation cannot partially restore counters.");
            corrupt = SaveSerializer.Deserialize(json);
            corrupt.CrewedProgram.CrewedModeEnabled = false;
            corrupt.CrewedProgram.HasEscapeTower = false;
            corrupt.CrewedProgram.CrewedModeEnabled = true;
            Assert.Throws<SaveFormatException>((TestDelegate)(() => restored.RestoreSaveSnapshot(corrupt)));
            Assert.That(restored.CrewedModeEnabled, Is.True);
        }

        [Test]
        public void SaveV2_MigratesToV3_WithoutRetroactiveHumanRatingGifts_AndV3RequiresSection()
        {
            PipelineOrchestrator source = PipelineTestBed.Create();
            string current = SaveSerializer.Serialize(source.ExportSaveSnapshot(555L));
            int crewSection = current.IndexOf(",\"crewedProgram\":", StringComparison.Ordinal);
            Assert.That(crewSection, Is.GreaterThan(0));
            string legacy = current.Substring(0, crewSection) + "}";
            legacy = legacy.Replace("\"schemaVersion\":7", "\"schemaVersion\":2");
            Assert.That(legacy, Does.Contain("\"schemaVersion\":2").And.Contain("\"precisionRecovery\":"));
            SaveData migrated = SaveSerializer.Deserialize(legacy);
            Assert.That(migrated.SchemaVersion, Is.EqualTo(SaveMigrationPipeline.CurrentVersion));
            Assert.That(migrated.CrewedProgram, Is.Not.Null);
            Assert.That(migrated.CrewedProgram.HasCrewPod || migrated.CrewedProgram.HasEscapeTower || migrated.CrewedProgram.CrewedModeEnabled, Is.False);
            Assert.That(migrated.CrewedProgram.CrewedLaunches, Is.Zero);
            Assert.That(migrated.CrewedProgram.CrewedSuccesses, Is.Zero);
            Assert.That(migrated.CrewedProgram.EscapeSuccesses, Is.Zero);
            Assert.That(migrated.CrewedProgram.Reputation, Is.Zero);
            string injected = legacy.Substring(0, legacy.Length - 1)
                + ",\"crewedProgram\":{\"hasCrewPod\":true,\"hasEscapeTower\":true,\"crewedModeEnabled\":true,\"crewedLaunches\":99,\"crewedSuccesses\":99,\"escapeSuccesses\":99,\"reputation\":999}}";
            SaveData discarded = SaveSerializer.Deserialize(injected);
            Assert.That(discarded.CrewedProgram.HasCrewPod || discarded.CrewedProgram.HasEscapeTower || discarded.CrewedProgram.CrewedModeEnabled, Is.False);
            Assert.That(discarded.CrewedProgram.CrewedLaunches, Is.Zero);
            Assert.That(discarded.CrewedProgram.Reputation, Is.Zero);
            Assert.That(migrated.Economy.CashMantissa, Is.EqualTo(source.Economy.Cash.Mantissa));
            Assert.That(migrated.Economy.Science, Is.EqualTo(source.Economy.Science));
            PipelineOrchestrator restored = PipelineTestBed.Create();
            restored.RestoreSaveSnapshot(migrated);
            Assert.That(restored.HasCrewPod || restored.HasEscapeTower || restored.CrewedModeEnabled, Is.False);
            Assert.That(restored.TrySetCrewedMode(true), Is.Not.EqualTo(CrewedCertificationFailure.None));
            var missing = Assert.Throws<SaveFormatException>((TestDelegate)(() => SaveSerializer.Deserialize(current.Replace(",\"crewedProgram\":", ",\"obsoleteCrew\":", StringComparison.Ordinal))));
            Assert.That(missing.Message, Does.Contain("crewedProgram"));
        }
    }
}
