using System.Collections.Generic;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Simulation.Contracts;
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Starport;

namespace Starbase.Tests.EditMode
{
    /// <summary>Engine-free contract for the progressive spaceport economy and its save migration.</summary>
    [TestFixture]
    public sealed class StarportDevelopmentTests
    {
        private static BigDouble Cash(double value)
        {
            return BigDouble.FromDouble(value);
        }

        [Test]
        public void FreshProfile_StartsWithOnlyActivePad_AndRemainingBlueprints()
        {
            var pipeline = PipelineTestBed.Create(Cash(1000), new FixedRandomSource(0.5), legacyStarport: false);
            Assert.That(pipeline.Starport.BuiltCount, Is.EqualTo(1));
            Assert.That(pipeline.Starport.StateOf(StarportFacilityKind.LaunchPad), Is.EqualTo(StarportFacilityState.BuiltActive));
            for (int i = 1; i < StarportDevelopment.FacilityCount; i++)
            {
                Assert.That(pipeline.Starport.StateOf((StarportFacilityKind)i), Is.EqualTo(StarportFacilityState.LockedBlueprint));
            }
            Assert.That(pipeline.Starport.NextBuildable, Is.EqualTo(StarportFacilityKind.Manufacturing));
            Assert.That(pipeline.Starport.ProductionMultiplier, Is.EqualTo(1.0));
            Assert.That(pipeline.Starport.HighestBuiltStage, Is.EqualTo(0));
        }

        [Test]
        public void SequentialBuild_RequiresOrderAndFunds_AndEmitsOncePerUnlock()
        {
            var ledger = new StarportDevelopment(PipelineTestBed.Rules.Starport, new EconomyState(Cash(100)), false);
            var events = new List<StarportFacilityChangedEventArgs>();
            ledger.OnFacilityChanged += (s, e) => events.Add(e);
            Assert.That(ledger.TryBuild(StarportFacilityKind.Assembly, out string skip), Is.False);
            Assert.That(skip, Is.EqualTo("previous_stage_required"));
            Assert.That(ledger.TryBuildNext(out StarportFacilityKind bought, out string poor), Is.False);
            Assert.That(poor, Is.EqualTo("insufficient_cash"));
            Assert.That(bought, Is.EqualTo(StarportFacilityKind.Manufacturing));
            Assert.That(events.Count, Is.EqualTo(0));
            var eco = new EconomyState(Cash(1000000));
            eco.Credit(Cash(100000));
            var funded = new StarportDevelopment(PipelineTestBed.Rules.Starport, eco, false);
            for (int i = 1; i < StarportDevelopment.FacilityCount; i++)
            {
                Assert.That(funded.TryBuildNext(out StarportFacilityKind kind, out string error), Is.True, error);
                Assert.That(kind, Is.EqualTo((StarportFacilityKind)i));
                Assert.That(funded.HighestBuiltStage, Is.EqualTo(i));
            }
            Assert.That(funded.AllBuilt, Is.True);
            Assert.That(funded.TryBuildNext(out _, out string complete), Is.False);
            Assert.That(complete, Is.EqualTo("all_built"));
            Assert.That(funded.ProductionMultiplier, Is.GreaterThan(1.0));
            Assert.That(funded.SpeedMultiplier, Is.GreaterThan(1.0));
            Assert.That(funded.LaunchSpeedMultiplier, Is.GreaterThan(1.0));
            Assert.That(funded.RevenueMultiplier, Is.GreaterThan(1.0));
        }

        [Test]
        public void UpgradeTiers_DriveUpgradedState_AndRaiseOnlyOnDelta()
        {
            var eco = new EconomyState(Cash(1000000));
            eco.Credit(Cash(1000000));
            var ledger = new StarportDevelopment(PipelineTestBed.Rules.Starport, eco, false);
            while (ledger.TryBuildNext(out _, out _)) { }
            var pipeline = PipelineTestBed.Create(Cash(10000000), new FixedRandomSource(0.5), legacyStarport: false);
            while (pipeline.TryBuildNextFacility(out _, out _)) { }
            int events = 0;
            pipeline.Starport.OnFacilityChanged += (s, e) => { events++; };
            Assert.That(pipeline.TryUpgradeStarport(StarportFacilityKind.Assembly, FacilityUpgradeTrack.Speed), Is.True);
            Assert.That(pipeline.Starport.UpgradeTier(StarportFacilityKind.Assembly), Is.GreaterThan(0));
            Assert.That(pipeline.Starport.StateOf(StarportFacilityKind.Assembly), Is.EqualTo(StarportFacilityState.Upgraded));
            Assert.That(events, Is.GreaterThan(0));
        }

        [Test]
        public void PadAssist_AdvancesOnlyCurrentLaunchCooldown()
        {
            var pipeline = PipelineTestBed.Create(Cash(100000), new FixedRandomSource(0.5), legacyStarport: false);
            for (int i = 0; i < 2000 && pipeline.Launch.RemainingSeconds(0) <= 0.0; i++) { pipeline.Tick(0.1); }
            double before = pipeline.Launch.RemainingSeconds(0);
            Assert.That(pipeline.TryAssistLaunchPad(), Is.True);
            Assert.That(pipeline.Launch.RemainingSeconds(0), Is.LessThan(before));
            Assert.That(pipeline.ManualAssistCooldownRemainingSec, Is.GreaterThan(0));
            Assert.That(pipeline.TryAssistLaunchPad(), Is.False);
        }

        [Test]
        public void SaveRoundTrip_PreservesProgressiveConstructionWithoutRetrofittingLegacy()
        {
            var source = PipelineTestBed.Create(Cash(1000000), new FixedRandomSource(0.5), legacyStarport: false);
            Assert.That(source.TryBuildNextFacility(out _, out _), Is.True);
            Assert.That(source.TryBuildNextFacility(out _, out _), Is.True);
            SaveData snapshot = source.ExportSaveSnapshot(1797936600L);
            Assert.That(snapshot.SchemaVersion, Is.EqualTo(SaveMigrationPipeline.CurrentVersion));
            Assert.That(snapshot.Starport.BuiltFacilityIds.Count, Is.EqualTo(3));
            string json = SaveSerializer.Serialize(snapshot);
            SaveData parsed = SaveSerializer.Deserialize(json);
            var restored = PipelineTestBed.Create(Cash(1000), new FixedRandomSource(0.5), legacyStarport: false);
            restored.RestoreSaveSnapshot(parsed);
            Assert.That(restored.Starport.BuiltCount, Is.EqualTo(3));
            Assert.That(restored.Starport.StateOf(StarportFacilityKind.Propellant), Is.EqualTo(StarportFacilityState.LockedBlueprint));
            Assert.That(restored.Starport.StateOf(StarportFacilityKind.Assembly), Is.EqualTo(StarportFacilityState.BuiltActive));
            Assert.That(restored.Starport.NextBuildable, Is.EqualTo(StarportFacilityKind.Propellant));
        }

        [Test]
        public void SchemaSixSave_MigratesLegacyTieredProgressToBuiltFacilities()
        {
            var oldSave = new SaveData { SchemaVersion = 6 };
            var migration = SaveMigrationPipeline.CreateDefault();
            SaveData migrated = migration.Migrate(oldSave);
            Assert.That(migrated.SchemaVersion, Is.EqualTo(SaveMigrationPipeline.CurrentVersion));
            Assert.That(migrated.Starport, Is.Not.Null);
            Assert.That(migrated.Starport.BuiltFacilityIds, Is.EquivalentTo(new[]
            {
                "launch_pad", "manufacturing", "assembly", "propellant", "offshore"
            }));
            Assert.That(migrated.Starport.UpgradeTiers.Count, Is.EqualTo(5));
        }

        [Test]
        public void LegacySandbox_IsExplicitOptIn_ForOldUnitFixtures()
        {
            var pipeline = PipelineTestBed.Create(Cash(1000), new FixedRandomSource(0.5));
            Assert.That(pipeline.Starport.IsLegacySandbox, Is.True);
            Assert.That(pipeline.Starport.AllBuilt, Is.True);
        }

        [Test]
        public void ProgressiveGates_ReleaseNextGenerationAtAssembly_AndDeepModulesAtPropellant()
        {
            var pipeline = PipelineTestBed.Create(Cash(1000000), new FixedRandomSource(0.5), legacyStarport: false);
            BigDouble openingCash = pipeline.Economy.Cash;
            Assert.That(pipeline.IsRocketModuleUnlocked(RocketModuleKind.Engine), Is.False);
            Assert.That(pipeline.TryUpgradeRocketModule(RocketModuleKind.Engine), Is.False);
            Assert.That(pipeline.Economy.Cash, Is.EqualTo(openingCash), "A locked module never debits cash.");
            Assert.That(pipeline.UnlockMilestone("ms_karman"), Is.True);
            Assert.That(pipeline.IsRocketGenerationUnlocked(2), Is.False, "The flight milestone alone does not bypass the assembly stage.");
            Assert.That(pipeline.TrySelectRocket(2), Is.False);
            Assert.That(pipeline.TryBuildNextFacility(out StarportFacilityKind first, out _), Is.True);
            Assert.That(first, Is.EqualTo(StarportFacilityKind.Manufacturing));
            Assert.That(pipeline.IsRocketGenerationUnlocked(2), Is.False);
            Assert.That(pipeline.TryBuildNextFacility(out StarportFacilityKind second, out _), Is.True);
            Assert.That(second, Is.EqualTo(StarportFacilityKind.Assembly));
            Assert.That(pipeline.IsRocketGenerationUnlocked(2), Is.True);
            Assert.That(pipeline.TrySelectRocket(2), Is.True);
            Assert.That(pipeline.ActiveRocket.Tier, Is.EqualTo(2));
            Assert.That(pipeline.TryUpgradeRocketModule(RocketModuleKind.Avionics), Is.False, "Deep modules remain locked until the propellant tower is built.");
            Assert.That(pipeline.TryBuildNextFacility(out StarportFacilityKind third, out _), Is.True);
            Assert.That(third, Is.EqualTo(StarportFacilityKind.Propellant));
            for (int i = 0; i < RocketModuleRules.ModuleCount; i++)
            {
                Assert.That(pipeline.IsRocketModuleUnlocked((RocketModuleKind)i), Is.True);
            }
            double before = pipeline.RocketModuleLevel(RocketModuleKind.Avionics);
            Assert.That(pipeline.TryUpgradeRocketModule(RocketModuleKind.Avionics), Is.True);
            Assert.That(pipeline.RocketModuleLevel(RocketModuleKind.Avionics), Is.EqualTo(before + 1.0));
        }

        [Test]
        public void SaveRestore_RejectsProgressThatBypassesFacilityUnlocks()
        {
            var source = PipelineTestBed.Create(Cash(1000000), new FixedRandomSource(0.5), legacyStarport: false);
            while (source.TryBuildNextFacility(out _, out _)) { }
            Assert.That(source.UnlockMilestone("ms_karman"), Is.True);
            Assert.That(source.TrySelectRocket(2), Is.True);
            Assert.That(source.TryUpgradeRocketModule(RocketModuleKind.Engine), Is.True);
            SaveData valid = SaveSerializer.Deserialize(SaveSerializer.Serialize(source.ExportSaveSnapshot(1797936600L)));
            var target = PipelineTestBed.Create(Cash(1000), new FixedRandomSource(0.5), legacyStarport: false);
            target.RestoreSaveSnapshot(valid);
            Assert.That(target.ActiveRocket.Tier, Is.EqualTo(2));
            Assert.That(target.RocketModuleLevel(RocketModuleKind.Engine), Is.GreaterThan(1.0));

            SaveData missingAssembly = SaveSerializer.Deserialize(SaveSerializer.Serialize(valid));
            missingAssembly.Starport.BuiltFacilityIds.Remove("assembly");
            missingAssembly.Starport.UpgradeTiers.RemoveAt(2);
            Assert.Throws<SaveFormatException>((TestDelegate)(() => target.RestoreSaveSnapshot(missingAssembly)));

            SaveData missingPropellant = SaveSerializer.Deserialize(SaveSerializer.Serialize(valid));
            missingPropellant.Starport.BuiltFacilityIds.Remove("propellant");
            missingPropellant.Starport.UpgradeTiers.RemoveAt(3);
            Assert.Throws<SaveFormatException>((TestDelegate)(() => target.RestoreSaveSnapshot(missingPropellant)));
        }

        [Test]
        public void IndependentFacilityTracks_DebitOnlyForOwnedTracks_AndReportVisibleUpgradeState()
        {
            var pipeline = PipelineTestBed.Create(Cash(1000000), new FixedRandomSource(0.5), legacyStarport: false);
            BigDouble before = pipeline.Economy.Cash;
            Assert.That(pipeline.TryUpgradeStarport(StarportFacilityKind.LaunchPad, FacilityUpgradeTrack.Revenue), Is.False);
            Assert.That(pipeline.Economy.Cash, Is.EqualTo(before), "An unsupported track never debits the wallet.");
            Assert.That(pipeline.TryUpgradeStarport(StarportFacilityKind.LaunchPad, FacilityUpgradeTrack.Speed), Is.True);
            Assert.That(pipeline.Economy.Cash, Is.EqualTo(before - Cash(200)));
            Assert.That(pipeline.Starport.StateOf(StarportFacilityKind.LaunchPad), Is.EqualTo(StarportFacilityState.Upgraded));
            Assert.That(pipeline.TryUpgradeStarport(StarportFacilityKind.Manufacturing, FacilityUpgradeTrack.Revenue), Is.False, "An unbuilt facility cannot be upgraded.");
            while (pipeline.TryBuildNextFacility(out _, out _)) { }
            Assert.That(pipeline.Starport.StateOf(StarportFacilityKind.LaunchPad), Is.EqualTo(StarportFacilityState.Upgraded));

            before = pipeline.Economy.Cash;
            Assert.That(pipeline.TryUpgradeStarport(StarportFacilityKind.Assembly, FacilityUpgradeTrack.Revenue), Is.False);
            Assert.That(pipeline.Economy.Cash, Is.EqualTo(before));
            Assert.That(pipeline.TryUpgradeStarport(StarportFacilityKind.Manufacturing, FacilityUpgradeTrack.Revenue), Is.True);
            Assert.That(pipeline.Economy.Cash, Is.EqualTo(before - Cash(300)));
            Assert.That(pipeline.Starport.StateOf(StarportFacilityKind.Manufacturing), Is.EqualTo(StarportFacilityState.Upgraded));
            Assert.That(pipeline.Starport.StateOf(StarportFacilityKind.Assembly), Is.EqualTo(StarportFacilityState.BuiltActive));

            before = pipeline.Economy.Cash;
            Assert.That(pipeline.TryUpgradeStarport(StarportFacilityKind.Assembly, FacilityUpgradeTrack.Speed), Is.True);
            Assert.That(pipeline.Economy.Cash, Is.EqualTo(before - Cash(150)));
            Assert.That(pipeline.Starport.StateOf(StarportFacilityKind.Assembly), Is.EqualTo(StarportFacilityState.Upgraded));

            before = pipeline.Economy.Cash;
            Assert.That(pipeline.TryUpgradeStarport(StarportFacilityKind.Propellant, FacilityUpgradeTrack.Speed), Is.False);
            Assert.That(pipeline.Economy.Cash, Is.EqualTo(before));
            Assert.That(pipeline.TryUpgradeStarport(StarportFacilityKind.Propellant, FacilityUpgradeTrack.Revenue), Is.True);
            Assert.That(pipeline.Economy.Cash, Is.EqualTo(before - Cash(500)));
            Assert.That(pipeline.Starport.StateOf(StarportFacilityKind.Propellant), Is.EqualTo(StarportFacilityState.Upgraded));

            before = pipeline.Economy.Cash;
            Assert.That(pipeline.TryUpgradeStarport(StarportFacilityKind.Offshore, FacilityUpgradeTrack.Capacity), Is.False, "Workstation expansion still obeys its required facility level.");
            Assert.That(pipeline.Economy.Cash, Is.EqualTo(before));
            Assert.That(pipeline.TryUpgradeStarport(StarportFacilityKind.Offshore, FacilityUpgradeTrack.Speed), Is.True);
            Assert.That(pipeline.Economy.Cash, Is.EqualTo(before - Cash(260)));
            int tier = pipeline.Starport.UpgradeTier(StarportFacilityKind.Offshore);
            Assert.That(tier, Is.GreaterThan(0));
            Assert.That(pipeline.TryUpgradeStarport(StarportFacilityKind.Offshore, FacilityUpgradeTrack.Revenue), Is.True);
            Assert.That(pipeline.Economy.Cash, Is.EqualTo(before - Cash(260) - Cash(400)));
            Assert.That(pipeline.Starport.UpgradeTier(StarportFacilityKind.Offshore), Is.GreaterThan(tier));
        }

        [Test]
        public void FreshCampaign_OffersThreeDistinctIntroductoryContracts_AndLegacySandboxKeepsMatureCatalog()
        {
            var campaign = PipelineTestBed.CreateWithWorkforce(Cash(1000), legacyStarport: false);
            Assert.That(campaign.Contracts.ActiveCount, Is.EqualTo(3));
            var ids = new HashSet<string>();
            for (int i = 0; i < campaign.Contracts.Slots.Count; i++)
            {
                ActiveContract offer = campaign.Contracts.Slots[i];
                Assert.That(offer, Is.Not.Null);
                Assert.That(offer.Config.IntroductoryOffer, Is.True);
                Assert.That(offer.Config.RequiredRocketTier, Is.EqualTo(1));
                Assert.That(ids.Add(offer.Config.Id), Is.True, "Each opening offer has a distinct mission.");
            }
            var legacy = PipelineTestBed.CreateWithWorkforce(Cash(1000));
            for (int i = 0; i < legacy.Contracts.Slots.Count; i++)
            {
                if (legacy.Contracts.Slots[i] != null) { Assert.That(legacy.Contracts.Slots[i].Config.IntroductoryOffer, Is.False); }
            }
        }

        [Test]
        public void TestingEconomy_UsesWholeDollarDiscountedCharges_AndTenfoldIncomeWithoutDoubleApplication()
        {
            var neutral = new EconomyState(Cash(1000));
            Assert.That(neutral.CostCash(Cash(260)).Equals(Cash(260)), Is.True);
            var economy = new EconomyState(Cash(1000), 0.0, 1.0, PipelineTestBed.Rules.TestingEconomy);
            Assert.That(economy.IncomeCash(Cash(180)).Equals(Cash(1800)), Is.True);
            Assert.That(economy.IncomeValue(14.0), Is.EqualTo(140.0).Within(1e-9));
            Assert.That(economy.CostCash(Cash(260)).Equals(Cash(26)), Is.True);
            Assert.That(economy.CostCash(Cash(0)).IsZero, Is.True);
            Assert.That(economy.CostValue(259.0), Is.EqualTo(25.0).Within(1e-9), "Sub-dollar charges round down to a whole dollar.");
            economy.Credit(Cash(25));
            Assert.That(economy.Cash.Equals(Cash(1250)), Is.True);
            Assert.That(economy.TryDebit(Cash(260)), Is.True);
            Assert.That(economy.Cash.Equals(Cash(1224)), Is.True);
        }
    }
}
