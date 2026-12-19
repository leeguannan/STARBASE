using System;
using System.Collections.Generic;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Simulation.Pipeline;

namespace Starbase.Tests.EditMode
{
    public sealed class RocketModuleUpgradeTests
    {
        private static readonly RocketModuleKind[] Tracks =
        {
            RocketModuleKind.Engine, RocketModuleKind.Tank, RocketModuleKind.Fairing,
            RocketModuleKind.Aerodynamics, RocketModuleKind.Avionics
        };

        [Test]
        public void RealPipelineConfig_DefinesFiveOrderedTracksWithPositiveInitialLevels()
        {
            PipelineRules rules = PipelineTestBed.Rules;
            for (int i = 0; i < Tracks.Length; i++)
            {
                RocketModuleUpgradeConfig config = rules.RocketModules.For(Tracks[i]);
                Assert.That(config.Id, Is.Not.Empty);
                Assert.That(config.BaseUpgradeCost, Is.GreaterThan(0));
                Assert.That(config.CostGrowthRate, Is.GreaterThan(1.0));
                Assert.That(config.MaxLevel, Is.GreaterThanOrEqualTo(1));
            }
            Assert.That(rules.FairingIncomePerLevel, Is.EqualTo(0.12));
            Assert.That(rules.InitialFairingLevel, Is.EqualTo(1.0));
            var pipeline = PipelineTestBed.Create();
            Assert.That(pipeline.RocketModuleLevel(RocketModuleKind.Engine), Is.EqualTo(rules.InitialEngineLevel));
            Assert.That(pipeline.RocketModuleLevel(RocketModuleKind.Tank), Is.EqualTo(rules.InitialTankLevel));
            Assert.That(pipeline.RocketModuleLevel(RocketModuleKind.Fairing), Is.EqualTo(rules.InitialFairingLevel));
            Assert.That(pipeline.RocketModuleLevel(RocketModuleKind.Aerodynamics), Is.EqualTo(rules.InitialAerodynamicsLevel));
            Assert.That(pipeline.RocketModuleLevel(RocketModuleKind.Avionics), Is.EqualTo(rules.InitialAvionicsLevel));
        }

        [Test]
        public void RealPresentationConfig_DefinesDistinctFiveTierHullProfilesAndThresholds()
        {
            PresentationAssemblerConfig assembler = PipelineTestBed.Presentation.Assembler;
            Assert.That(assembler.TierHullWidths.Length, Is.EqualTo(5));
            Assert.That(assembler.TierHullHeights.Length, Is.EqualTo(5));
            Assert.That(assembler.MethaloxStartTier, Is.EqualTo(4));
            Assert.That(assembler.TwinEngineLevel, Is.EqualTo(2));
            Assert.That(assembler.TripleEngineLevel, Is.EqualTo(4));
            Assert.That(assembler.SideBoostersLevel, Is.EqualTo(2));
            Assert.That(assembler.GridFinsLevel, Is.EqualTo(2));
            Assert.That(assembler.TitaniumGridFinsLevel, Is.EqualTo(3));
            Assert.That(assembler.CommercialFairingLevel, Is.EqualTo(2));
            Assert.That(assembler.HeavyFairingLevel, Is.EqualTo(4));
            Assert.That(assembler.AntennaLevel, Is.EqualTo(2));
            Assert.That(assembler.SensorRingLevel, Is.EqualTo(3));
            for (int tier = 1; tier <= 4; tier++)
            {
                Assert.That(assembler.HullWidthForTier(tier), Is.GreaterThan(0.0));
                Assert.That(assembler.HullHeightForTier(tier), Is.GreaterThan(0.0));
            }
            // Tier I..IV widen and lengthen; Tier IV is the widest stainless/methalox generation.
            for (int i = 1; i < 4; i++)
            {
                Assert.That(assembler.TierHullWidths[i], Is.GreaterThan(assembler.TierHullWidths[i - 1]));
                Assert.That(assembler.TierHullHeights[i], Is.GreaterThan(assembler.TierHullHeights[i - 1]));
            }
        }

        [Test]
        public void EachTrack_PurchaseDebitsExactCost_AdvancesOnlyItsOwnLevel_AndPublishesOneEvent()
        {
            for (int track = 0; track < Tracks.Length; track++)
            {
                RocketModuleKind kind = Tracks[track];
                var pipeline = PipelineTestBed.Create(BigDouble.FromLong(100000));
                BigDouble beforeCash = pipeline.Economy.Cash;
                BigDouble quoted = pipeline.RocketModuleUpgradeCost(kind);
                var events = new List<RocketModuleUpgradedEventArgs>();
                pipeline.OnRocketModuleUpgraded += (sender, args) => events.Add(args);
                double[] before = Snapshot(pipeline);

                Assert.That(pipeline.TryUpgradeRocketModule(kind), Is.True, kind.ToString());

                Assert.That((beforeCash - pipeline.Economy.Cash).ToDouble(), Is.EqualTo(quoted.ToDouble()).Within(1e-8), "Debit " + kind);
                Assert.That((beforeCash - quoted).Equals(pipeline.Economy.Cash), Is.True, "Exact ledger arithmetic " + kind);
                double[] after = Snapshot(pipeline);
                for (int j = 0; j < Tracks.Length; j++)
                {
                    Assert.That(after[j], Is.EqualTo(before[j] + (j == track ? 1.0 : 0.0)), kind + " / track " + (RocketModuleKind)j);
                }
                Assert.That(events.Count, Is.EqualTo(1));
                RocketModuleUpgradedEventArgs e = events[0];
                Assert.That(e.Module, Is.EqualTo(kind));
                Assert.That(e.PreviousLevel, Is.EqualTo(before[track]));
                Assert.That(e.NewLevel, Is.EqualTo(before[track] + 1.0));
                Assert.That(e.Cost.Equals(quoted), Is.True);
                Assert.That(e.RemainingCash.Equals(pipeline.Economy.Cash), Is.True);
                Assert.That(e.Performance, Is.Not.Null);
                Assert.That(e.EventTimeSec, Is.EqualTo(0.0));
            }
        }

        [Test]
        public void UpgradeCosts_FollowDocumentedBaseAndGrowthSequence_ForEveryTrack()
        {
            var pipeline = PipelineTestBed.Create(BigDouble.FromLong(1000000));
            foreach (RocketModuleKind kind in Tracks)
            {
                RocketModuleUpgradeConfig config = pipeline.Rules.RocketModules.For(kind);
                for (int completed = 0; completed < 4; completed++)
                {
                    BigDouble expected = BigDouble.FromLong(config.BaseUpgradeCost)
                        * BigDouble.FromDouble(config.CostGrowthRate).Pow(completed);
                    Assert.That(pipeline.RocketModuleUpgradeCost(kind).Equals(expected), Is.True, kind + " step " + completed);
                    Assert.That(pipeline.TryUpgradeRocketModule(kind), Is.True);
                }
            }
        }

        [Test]
        public void Performance_FiveTracksDriveTheirOwnOutputs()
        {
            foreach (RocketModuleKind kind in Tracks)
            {
                var pipeline = PipelineTestBed.Create(BigDouble.FromLong(100000));
                RocketPerformanceResult before = pipeline.EvaluateActiveRocketPerformance();
                Assert.That(pipeline.TryUpgradeRocketModule(kind), Is.True);
                RocketPerformanceResult after = pipeline.EvaluateActiveRocketPerformance();
                Assert.That(after.TheoreticalMaxHeightKm >= before.TheoreticalMaxHeightKm, Is.True);
                Assert.That(after.Reliability >= before.Reliability, Is.True);
                Assert.That(after.FairingIncomeMultiplier >= before.FairingIncomeMultiplier, Is.True);
                if (kind == RocketModuleKind.Engine || kind == RocketModuleKind.Tank || kind == RocketModuleKind.Aerodynamics)
                {
                    Assert.That(after.TheoreticalMaxHeightKm, Is.GreaterThan(before.TheoreticalMaxHeightKm), kind + " height");
                }
                if (kind == RocketModuleKind.Avionics || kind == RocketModuleKind.Aerodynamics)
                {
                    Assert.That(after.Reliability, Is.GreaterThan(before.Reliability), kind + " reliability");
                }
                if (kind == RocketModuleKind.Fairing)
                {
                    Assert.That(after.FairingIncomeMultiplier, Is.EqualTo(before.FairingIncomeMultiplier + pipeline.Rules.FairingIncomePerLevel).Within(1e-12));
                    Assert.That(after.TheoreticalMaxHeightKm, Is.EqualTo(before.TheoreticalMaxHeightKm));
                }
            }
        }

        [Test]
        public void InsufficientFunds_AndExactMaxLevel_FailAtomicallyWithoutEvent()
        {
            foreach (RocketModuleKind kind in Tracks)
            {
                BigDouble low = PipelineTestBed.Rules.RocketModules.For(kind).BaseUpgradeCost;
                var broke = PipelineTestBed.Create(BigDouble.Zero);
                double[] levels = Snapshot(broke);
                int events = 0;
                broke.OnRocketModuleUpgraded += (sender, args) => events++;
                Assert.That(broke.TryUpgradeRocketModule(kind), Is.False);
                Assert.That(broke.Economy.Cash.Equals(BigDouble.Zero), Is.True);
                Assert.That(Snapshot(broke), Is.EqualTo(levels));
                Assert.That(events, Is.Zero);

                var maxed = PipelineTestBed.Create(BigDouble.FromDouble(1e12));
                int cap = maxed.Rules.RocketModules.For(kind).MaxLevel;
                int expectedPurchases = (int)(cap - maxed.RocketModuleLevel(kind));
                for (int i = 0; i < expectedPurchases; i++) { Assert.That(maxed.TryUpgradeRocketModule(kind), Is.True); }
                Assert.That(maxed.RocketModuleAtMaxLevel(kind), Is.True);
                BigDouble cashAtCap = maxed.Economy.Cash;
                double[] atCap = Snapshot(maxed);
                events = 0;
                Assert.That(maxed.TryUpgradeRocketModule(kind), Is.False);
                Assert.That(maxed.Economy.Cash.Equals(cashAtCap), Is.True);
                Assert.That(Snapshot(maxed), Is.EqualTo(atCap));
                Assert.That(events, Is.Zero);
            }
        }

        [Test]
        public void GenerationSwitch_RequiresUnlockedTierInRange_AndEmitsOnlyOnChange()
        {
            var pipeline = PipelineTestBed.Create(BigDouble.FromLong(1000));
            int events = 0;
            pipeline.OnActiveRocketTierChanged += (sender, args) =>
            {
                events++;
                Assert.That(args.Previous, Is.Not.SameAs(args.Current));
                Assert.That(args.Current.Tier, Is.EqualTo(pipeline.ActiveRocket.Tier));
                Assert.That(args.Performance, Is.Not.Null);
            };
            int original = pipeline.ActiveRocket.Tier;
            Assert.That(pipeline.IsRocketGenerationUnlocked(1), Is.True);
            Assert.That(pipeline.IsRocketGenerationUnlocked(2), Is.False);
            Assert.That(pipeline.IsRocketGenerationUnlocked(5), Is.False);
            Assert.That(pipeline.TrySelectRocket(2), Is.False);
            Assert.That(pipeline.TrySelectRocket(5), Is.False);
            Assert.That(pipeline.TrySelectRocket(original), Is.True);
            Assert.That(events, Is.Zero);
            Assert.That(pipeline.UnlockMilestone("ms_karman"), Is.True);
            Assert.That(pipeline.TrySelectRocket(2), Is.True);
            Assert.That(pipeline.ActiveRocket.Tier, Is.EqualTo(2));
            Assert.That(events, Is.EqualTo(1));
            Assert.That(pipeline.TrySelectRocket(2), Is.True);
            Assert.That(events, Is.EqualTo(1));
            Assert.That(pipeline.TrySelectRocket(original), Is.True);
            Assert.That(events, Is.EqualTo(2));
        }

        [Test]
        public void Telemetry_ProjectsRocketMetricsWithoutTemporaryStrings()
        {
            var pipeline = PipelineTestBed.Create(BigDouble.FromLong(100000));
            var vm = new Starbase.Presentation.Telemetry.TelemetryViewModel();
            Assert.That(vm.HeightText, Is.EqualTo("0.0 KM"));
            Assert.That(vm.Refresh(pipeline), Is.True);
            Assert.That(vm.RocketName, Is.EqualTo(pipeline.ActiveRocket.Name));
            Assert.That(vm.RocketDisplayName, Is.EqualTo("SOUNDER I"));
            Assert.That(pipeline.UnlockMilestone("ms_karman"), Is.True);
            Assert.That(pipeline.TrySelectRocket(2), Is.True);
            Assert.That(vm.Refresh(pipeline), Is.True);
            Assert.That(vm.RocketDisplayName, Is.EqualTo("FALCON IX"));
            Assert.That(vm.HeightText, Does.EndWith(" KM"));
            Assert.That(vm.FairingIncomeText, Is.EqualTo("1.00x"));
            Assert.That(pipeline.TryUpgradeRocketModule(RocketModuleKind.Fairing), Is.True);
            Assert.That(vm.Refresh(pipeline), Is.True);
            Assert.That(vm.FairingIncomeText, Is.EqualTo("1.12x"));
            Assert.That(vm.ReliabilityText, Does.EndWith("%"));
            Assert.That(vm.Refresh(pipeline), Is.False);
        }

        private static double[] Snapshot(PipelineOrchestrator pipeline)
        {
            var result = new double[Tracks.Length];
            for (int i = 0; i < Tracks.Length; i++) { result[i] = pipeline.RocketModuleLevel(Tracks[i]); }
            return result;
        }
    }
}
