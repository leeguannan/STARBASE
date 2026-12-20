using System;
using System.Collections.Generic;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Simulation.Crew;
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Station;

namespace Starbase.Tests.EditMode
{
    [TestFixture]
    public sealed class OrbitalStationTests
    {
        private const string Scientist = "astronaut_payload_scientist";
        private const string Engineer = "astronaut_space_engineer";
        private const string Commander = "astronaut_commander";

        private static PipelineOrchestrator Rich(BigDouble? cash = null, double science = 100000.0)
        {
            return PipelineTestBed.CreateWithWorkforce(
                cash ?? BigDouble.FromLong(10000000), BigDouble.FromDouble(science), new FixedRandomSource(0.5));
        }

        private static PipelineOrchestrator Unlocked(BigDouble? cash = null, double science = 100000.0)
        {
            PipelineOrchestrator p = Rich(cash, science);
            p.SelectRocket(2);
            Assert.That(p.UnlockMilestone("ms_karman"), Is.True);
            Assert.That(p.UnlockMilestone("ms_leo"), Is.True);
            Assert.That(p.UnlockMilestone("ms_station"), Is.True);
            for (int i = 0; i < 3; i++) { Assert.That(p.TryUpgradeRocketModule(RocketModuleKind.Avionics), Is.True); }
            Assert.That(p.TryUnlockCrewedModule(CrewedModuleKind.CrewPod), Is.EqualTo(CrewedModulePurchaseResult.Purchased));
            Assert.That(p.TryUnlockCrewedModule(CrewedModuleKind.EscapeTower), Is.EqualTo(CrewedModulePurchaseResult.Purchased));
            Assert.That(p.TrySetCrewedMode(true), Is.EqualTo(CrewedCertificationFailure.None));
            return p;
        }

        private static PipelineOrchestrator Exact(double cash, double science)
        {
            PipelineOrchestrator donor = PipelineTestBed.CreateWithWorkforce(
                BigDouble.FromLong(1000), BigDouble.FromDouble(0), new FixedRandomSource(0.5));
            SaveData snapshot = donor.ExportSaveSnapshot(1L);
            snapshot.Milestones.UnlockedMilestoneIds.Add("ms_leo");
            snapshot.Economy.CashMantissa = cash;
            snapshot.Economy.CashExponent = 0;
            snapshot.Economy.Science = science;
            PipelineOrchestrator target = PipelineTestBed.CreateWithWorkforce(
                BigDouble.FromLong(1000), BigDouble.FromDouble(0), new FixedRandomSource(0.5));
            target.RestoreSaveSnapshot(snapshot);
            return target;
        }

        private static void FinishActiveModule(PipelineOrchestrator p, OrbitalStationModuleKind kind)
        {
            StationModuleState module = p.Station.Module(kind);
            OrbitalStationModuleKind ignored;
            for (long i = 0; i < module.RequiredLaunches; i++)
            {
                Assert.That(p.Station.RegisterOrbitalDelivery(out ignored), Is.False);
            }
            Assert.That(p.Station.Tick(module.Config.BuildTimeSec, out OrbitalStationModuleKind completed), Is.True);
            Assert.That(completed, Is.EqualTo(kind));
            Assert.That(module.Status, Is.EqualTo(OrbitalStationModuleStatus.Completed));
        }

        private static void BuildCompleted(PipelineOrchestrator p, OrbitalStationModuleKind kind)
        {
            Assert.That(p.TryStartStationModule(kind), Is.EqualTo(StationModuleActionResult.Success));
            FinishActiveModule(p, kind);
        }

        [Test]
        public void StationRules_AreLoadedFromExternalConfig_AndRejectUnsafeValues()
        {
            OrbitalStationRules rules = PipelineTestBed.Rules.OrbitalStation;
            Assert.That(rules.UnlockMilestoneId, Is.EqualTo("ms_leo"));
            Assert.That(rules.MaxStationedAstronauts, Is.EqualTo(4));
            Assert.That(rules.OrbitalDeliveryAltitudeKm, Is.EqualTo(100.0));
            Assert.That(rules.ScienceBonusPerStationedScientistPercent, Is.EqualTo(15.0));
            Assert.That(rules.MaxStationedScientistScienceBonusPercent, Is.EqualTo(30.0));
            Assert.That(rules.Count, Is.EqualTo(4));
            Assert.That(rules.Modules[0].Kind, Is.EqualTo(OrbitalStationModuleKind.CoreModule));
            Assert.That(rules.Modules[0].CashCost.ToDouble(), Is.EqualTo(30000.0));
            Assert.That(rules.Modules[0].ScienceCost, Is.EqualTo(60.0));
            Assert.That(rules.Modules[0].RequiredSuccessfulLaunches, Is.EqualTo(3));
            Assert.That(rules.Modules[0].BuildTimeSec, Is.EqualTo(30.0));
            Assert.That(rules.Modules[0].AstronautCapacity, Is.EqualTo(2));
            Assert.That(rules.Modules[2].SciencePerMinute, Is.EqualTo(0.6));
            Assert.That(rules.Modules[2].ScienceAmplifierPercent, Is.EqualTo(50.0));
            Assert.That(rules.Modules[3].AstronautCapacity, Is.EqualTo(2));

            string json = System.IO.File.ReadAllText(System.IO.Path.Combine(FindConfigs(), "pipeline.json"));
            const string launches = "\"requiredSuccessfulLaunches\": 3";
            Assert.That(json, Does.Contain(launches));
            Assert.Throws<ConfigException>((TestDelegate)(() => { ConfigLoader.LoadPipelineRules(json.Replace(launches, "\"requiredSuccessfulLaunches\": 0")); }));
            const string seats = "\"maxStationedAstronauts\": 4";
            Assert.That(json, Does.Contain(seats));
            Assert.Throws<ConfigException>((TestDelegate)(() => { ConfigLoader.LoadPipelineRules(json.Replace(seats, "\"maxStationedAstronauts\": 3")); }));
        }

        [Test]
        public void StationPurchase_IsLockedBeforeMilestone_AndDebitsBothResourcesAtomically()
        {
            PipelineOrchestrator locked = Rich();
            Assert.That(locked.Station.IsUnlocked, Is.False);
            Assert.That(locked.Station.Module(OrbitalStationModuleKind.CoreModule).Status, Is.EqualTo(OrbitalStationModuleStatus.Locked));
            Assert.That(locked.TryStartStationModule(OrbitalStationModuleKind.CoreModule), Is.EqualTo(StationModuleActionResult.StationLocked));
            Assert.That(locked.TryStartStationModule((OrbitalStationModuleKind)99), Is.EqualTo(StationModuleActionResult.UnknownModule));

            PipelineOrchestrator lowScience = Exact(30000.0, 59.999);
            Assert.That(lowScience.Station.IsUnlocked, Is.True);
            Assert.That(lowScience.TryStartStationModule(OrbitalStationModuleKind.SolarArray), Is.EqualTo(StationModuleActionResult.PrerequisiteNotCompleted));
            Assert.That(lowScience.TryStartStationModule(OrbitalStationModuleKind.CoreModule), Is.EqualTo(StationModuleActionResult.InsufficientScience));
            Assert.That(lowScience.Economy.Cash.ToDouble(), Is.EqualTo(30000.0));
            Assert.That(lowScience.Economy.Science, Is.EqualTo(59.999));

            PipelineOrchestrator lowCash = Exact(29999.999, 60.0);
            Assert.That(lowCash.TryStartStationModule(OrbitalStationModuleKind.CoreModule), Is.EqualTo(StationModuleActionResult.InsufficientCash));
            Assert.That(lowCash.Economy.Cash.ToDouble(), Is.EqualTo(29999.999).Within(1e-9));
            Assert.That(lowCash.Economy.Science, Is.EqualTo(60.0));

            PipelineOrchestrator exact = Exact(30000.0, 60.0);
            Assert.That(exact.TryStartStationModule(OrbitalStationModuleKind.CoreModule), Is.EqualTo(StationModuleActionResult.Success));
            Assert.That(exact.Economy.Cash.Sign, Is.Zero);
            Assert.That(exact.Economy.Science, Is.Zero);
            StationModuleState core = exact.Station.Module(OrbitalStationModuleKind.CoreModule);
            Assert.That(core.Status, Is.EqualTo(OrbitalStationModuleStatus.UnderConstruction));
            Assert.That(core.RemainingBuildSeconds, Is.EqualTo(30.0));
            Assert.That(exact.Station.UnderConstructionCount, Is.EqualTo(1));
            Assert.That(exact.TryStartStationModule(OrbitalStationModuleKind.CoreModule), Is.EqualTo(StationModuleActionResult.ConstructionInProgress));
            Assert.That(exact.TryStartStationModule(OrbitalStationModuleKind.SolarArray), Is.EqualTo(StationModuleActionResult.ConstructionInProgress));
        }

        [Test]
        public void AutomaticMissions_DeliverOnlyAtOrbitalAltitude_AndCompleteCoreExactlyOnce()
        {
            PipelineOrchestrator p = Unlocked(BigDouble.FromLong(5000000), 1000.0);
            Assert.That(p.TryStartStationModule(OrbitalStationModuleKind.CoreModule), Is.EqualTo(StationModuleActionResult.Success));
            StationModuleState core = p.Station.Module(OrbitalStationModuleKind.CoreModule);
            var completed = new List<OrbitalStationModuleKind>();
            p.OnStationModuleCompleted += (sender, args) => completed.Add(args.Kind);

            Assert.That(p.TrySetCrewedMode(false), Is.EqualTo(CrewedCertificationFailure.None));
            p.SelectRocket(1);
            PipelineTestBed.Advance(p, 75.0, 0.05);
            Assert.That(p.MaxAltitudeReachedKm, Is.LessThan(100.0));
            Assert.That(core.DeliveredLaunches, Is.Zero, "Suborbital sounding flights do not deliver station hardware.");

            p.SelectRocket(2);
            for (int i = 0; i < 3000 && core.Status != OrbitalStationModuleStatus.Completed; i++) { p.Tick(0.05); }
            Assert.That(core.Status, Is.EqualTo(OrbitalStationModuleStatus.Completed));
            Assert.That(core.DeliveredLaunches, Is.EqualTo(3));
            Assert.That(core.RemainingBuildSeconds, Is.Zero);
            Assert.That(completed, Is.EqualTo(new[] { OrbitalStationModuleKind.CoreModule }));
            Assert.That(p.Station.Module(OrbitalStationModuleKind.SolarArray).Status, Is.EqualTo(OrbitalStationModuleStatus.Available));
            Assert.That(p.Station.Module(OrbitalStationModuleKind.ScienceLab).Status, Is.EqualTo(OrbitalStationModuleStatus.Available));
            Assert.That(p.Station.Module(OrbitalStationModuleKind.DockingPort).Status, Is.EqualTo(OrbitalStationModuleStatus.Available));
            Assert.That(p.Station.StationedCapacity, Is.EqualTo(2));

            PipelineTestBed.Advance(p, 100.0, 0.05);
            Assert.That(completed, Has.Count.EqualTo(1));
            Assert.That(core.DeliveredLaunches, Is.EqualTo(3));
        }

        [Test]
        public void StationCrew_RequiresRecruitAndCore_IsExclusiveWithGroundPosts_AndHonorsBerths()
        {
            PipelineOrchestrator p = Unlocked();
            Assert.That(p.TryStationAstronaut(Scientist, true), Is.EqualTo(AstronautActionResult.NotRecruited));
            Assert.That(p.TryRecruitAstronaut(Scientist), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryStationAstronaut(Scientist, true), Is.EqualTo(AstronautActionResult.StationLocked));
            BuildCompleted(p, OrbitalStationModuleKind.CoreModule);
            Assert.That(p.TryStationAstronaut(Scientist, true), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.Roster.Find(Scientist).IsStationed, Is.True);
            Assert.That(p.Roster.StationedCount, Is.EqualTo(1));
            Assert.That(p.Roster.StationedScientistCount, Is.EqualTo(1));
            Assert.That(p.Roster.ScienceRewardMultiplier, Is.EqualTo(1.0), "A station scientist does not also grant the ground research passive.");
            Assert.That(p.TryStationAstronaut(Scientist, true), Is.EqualTo(AstronautActionResult.AlreadyStationed));
            Assert.That(p.TryAssignAstronaut(Scientist, true), Is.EqualTo(AstronautActionResult.AlreadyStationed));

            Assert.That(p.TryRecruitAstronaut(Engineer), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryAssignAstronaut(Engineer, true), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryStationAstronaut(Engineer, true), Is.EqualTo(AstronautActionResult.AlreadyAssigned));
            Assert.That(p.TryRecruitAstronaut(Commander), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryStationAstronaut(Commander, true), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.Station.StationedCapacity, Is.EqualTo(2));
            Assert.That(p.Roster.StationedCount, Is.EqualTo(2));
            Assert.That(p.TryAssignAstronaut(Engineer, false), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryStationAstronaut(Engineer, true), Is.EqualTo(AstronautActionResult.StationSlotsFull));
            Assert.That(p.TryStationAstronaut(Commander, false), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryStationAstronaut(Commander, false), Is.EqualTo(AstronautActionResult.NotStationed));
            Assert.That(p.TryStationAstronaut(Engineer, true), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.Roster.StationedCount, Is.EqualTo(2));
            Assert.That(p.Roster.StationedScientistCount, Is.EqualTo(1));
        }

        [Test]
        public void OrbitalProduction_AppliesConfiguredBaseAndPassives_WithoutGlobalScienceDoubleDip()
        {
            PipelineOrchestrator p = Unlocked();
            Assert.That(p.TryRecruitAstronaut(Scientist), Is.EqualTo(AstronautActionResult.Success));
            BuildCompleted(p, OrbitalStationModuleKind.CoreModule);
            Assert.That(p.Roster.ScienceRewardMultiplier, Is.EqualTo(1.0));
            p.Vab.CanStartAssembly = () => false;
            double openingScience = p.Economy.Science;
            double openingReputation = p.Reputation;
            Assert.That(p.TryAssignAstronaut(Scientist, true), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.Roster.ScienceRewardMultiplier, Is.EqualTo(1.25));
            PipelineTestBed.Advance(p, 60.0, 0.05);
            Assert.That(p.Station.TotalScienceProduced, Is.EqualTo(0.30).Within(1e-7));
            Assert.That(p.Station.TotalReputationProduced, Is.EqualTo(0.05).Within(1e-7));
            Assert.That(p.Economy.Science - openingScience, Is.EqualTo(0.30).Within(1e-7));
            Assert.That(p.Reputation - openingReputation, Is.EqualTo(0.05).Within(1e-7));

            Assert.That(p.TryAssignAstronaut(Scientist, false), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryStationAstronaut(Scientist, true), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.Station.StationedScientistBonusPercent, Is.EqualTo(15.0));
            Assert.That(p.Station.SciencePerMinute, Is.EqualTo(0.30 * 1.15).Within(1e-12));
            PipelineTestBed.Advance(p, 60.0, 0.05);
            Assert.That(p.Station.TotalScienceProduced, Is.EqualTo(0.30 + 0.345).Within(1e-7));
            Assert.That(p.Station.TotalReputationProduced, Is.EqualTo(0.10).Within(1e-7));
            Assert.That(p.Economy.Science - openingScience, Is.EqualTo(0.645).Within(1e-7));
            Assert.That(p.Reputation - openingReputation, Is.EqualTo(0.10).Within(1e-7));
        }

        [Test]
        public void FullStation_UsesAdditiveAmplifiers_AndExpandsBerthsToFour()
        {
            PipelineOrchestrator p = Unlocked();
            OrbitalStation station = p.Station;
            double openingCash = p.Economy.Cash.ToDouble();
            for (int i = 0; i < 4; i++)
            {
                var kind = (OrbitalStationModuleKind)i;
                Assert.That(station.Module(kind).Status, Is.EqualTo(OrbitalStationModuleStatus.Available));
                BuildCompleted(p, kind);
                Assert.That(station.CompletedModuleCount, Is.EqualTo(i + 1));
            }
            Assert.That(p.Economy.Cash.ToDouble(), Is.EqualTo(openingCash - 120000.0).Within(1e-6));
            Assert.That(station.BaseSciencePerMinute, Is.EqualTo(0.9).Within(1e-12));
            Assert.That(station.BaseReputationPerMinute, Is.EqualTo(0.20).Within(1e-12));
            Assert.That(station.ScienceAmplifierPercent, Is.EqualTo(75.0));
            Assert.That(station.ReputationAmplifierPercent, Is.EqualTo(45.0));
            Assert.That(station.SciencePerMinute, Is.EqualTo(0.9 * 1.75).Within(1e-12));
            Assert.That(station.ReputationPerMinute, Is.EqualTo(0.20 * 1.45).Within(1e-12));
            Assert.That(station.StationedCapacity, Is.EqualTo(4));
            Assert.That(p.TryStartStationModule(OrbitalStationModuleKind.CoreModule), Is.EqualTo(StationModuleActionResult.AlreadyCompleted));
            Assert.That(p.TryRecruitAstronaut(Scientist), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryStationAstronaut(Scientist, true), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(station.SciencePerMinute, Is.EqualTo(0.9 * (1.75 + 0.15)).Within(1e-12));
            Assert.That(station.ReputationPerMinute, Is.EqualTo(0.20 * 1.45).Within(1e-12));
        }

        [Test]
        public void OfflineStationIncome_UsesConfiguredCapAndShare_AndRewardsAllResourcesTogether()
        {
            PipelineOrchestrator p = Unlocked();
            Assert.That(p.TryRecruitAstronaut(Scientist), Is.EqualTo(AstronautActionResult.Success));
            BuildCompleted(p, OrbitalStationModuleKind.CoreModule);
            Assert.That(p.TryAssignAstronaut(Scientist, true), Is.EqualTo(AstronautActionResult.Success));
            double openingScience = p.Economy.Science;
            OfflineEarningsQuote hour = OfflineEarningsCalculator.Calculate(p, 3600.0);
            Assert.That(hour.IsEligible, Is.True);
            Assert.That(hour.BaseScience, Is.EqualTo(0.30 * 60.0 * 0.6).Within(1e-12));
            Assert.That(hour.BaseReputation, Is.EqualTo(0.05 * 60.0 * 0.6).Within(1e-12));
            Assert.That(PipelineTestBed.Finite(hour.BaseCash), Is.GreaterThan(0.0));
            Assert.That(OfflineEarningsCalculator.Calculate(p, 28800.0).BaseScience, Is.EqualTo(0.30 * 480.0 * 0.6).Within(1e-12));
            Assert.That(p.Economy.Science, Is.EqualTo(openingScience).Within(1e-9), "Quoting must not credit research.");
            Assert.That(p.Reputation, Is.Zero);

            OfflineEarningsOffer offer = p.AccrueOfflineEarnings(3600.0);
            Assert.That(offer.BaseScience, Is.EqualTo(10.8).Within(1e-12));
            Assert.That(offer.BaseReputation, Is.EqualTo(1.8).Within(1e-12));
            Assert.That(offer.RewardedScience, Is.EqualTo(21.6).Within(1e-12));
            Assert.That(offer.RewardedReputation, Is.EqualTo(3.6).Within(1e-12));
            Assert.That(p.Economy.Science, Is.EqualTo(openingScience).Within(1e-9));
            OfflineEarningsSettlement paid;
            Assert.That(p.TryClaimOfflineEarnings(offer.OfferId, true, out paid), Is.True);
            Assert.That(paid.WasRewarded, Is.True);
            Assert.That(paid.Science, Is.EqualTo(21.6).Within(1e-12));
            Assert.That(paid.Reputation, Is.EqualTo(3.6).Within(1e-12));
            Assert.That(paid.Cash.ToDouble(), Is.EqualTo(offer.RewardedCash.ToDouble()).Within(1e-8));
            Assert.That(p.Economy.Science, Is.EqualTo(openingScience + 21.6).Within(1e-9));
            Assert.That(p.Reputation, Is.EqualTo(3.6).Within(1e-12));
            Assert.That(p.Station.TotalScienceProduced, Is.EqualTo(21.6).Within(1e-12));
            Assert.That(p.Station.TotalReputationProduced, Is.EqualTo(3.6).Within(1e-12));
            Assert.That(p.TryClaimOfflineEarnings(offer.OfferId, true, out paid), Is.False);
            Assert.That(p.Economy.Science, Is.EqualTo(openingScience + 21.6).Within(1e-9));
            Assert.That(p.Reputation, Is.EqualTo(3.6).Within(1e-12));
        }

        [Test]
        public void SaveV5_RoundTripsStationCrewProgressAndOfflineResources_ThenRejectsCorruptionWithoutMutation()
        {
            PipelineOrchestrator p = Unlocked();
            BuildCompleted(p, OrbitalStationModuleKind.CoreModule);
            Assert.That(p.TryRecruitAstronaut(Scientist), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryStationAstronaut(Scientist, true), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryStartStationModule(OrbitalStationModuleKind.SolarArray), Is.EqualTo(StationModuleActionResult.Success));
            OrbitalStationModuleKind ignored;
            Assert.That(p.Station.RegisterOrbitalDelivery(out ignored), Is.False);
            Assert.That(p.Station.RegisterOrbitalDelivery(out ignored), Is.False);
            p.Vab.CanStartAssembly = () => false;
            PipelineTestBed.Advance(p, 60.0, 0.05);
            OfflineEarningsOffer offer = p.AccrueOfflineEarnings(1800.0);
            SaveData exported = p.ExportSaveSnapshot(4242L);
            string json = SaveSerializer.Serialize(exported);
            Assert.That(json, Does.Contain("\"schemaVersion\":6"));
            SaveData parsed = SaveSerializer.Deserialize(json);
            PipelineOrchestrator restored = Unlocked();
            restored.RestoreSaveSnapshot(parsed);
            Assert.That(restored.Station.IsUnlocked, Is.True);
            Assert.That(restored.Station.CompletedModuleCount, Is.EqualTo(1));
            Assert.That(restored.Station.StationedCapacity, Is.EqualTo(2));
            StationModuleState core = restored.Station.Module(OrbitalStationModuleKind.CoreModule);
            StationModuleState solar = restored.Station.Module(OrbitalStationModuleKind.SolarArray);
            Assert.That(core.Status, Is.EqualTo(OrbitalStationModuleStatus.Completed));
            Assert.That(solar.Status, Is.EqualTo(OrbitalStationModuleStatus.UnderConstruction));
            Assert.That(solar.DeliveredLaunches, Is.EqualTo(2));
            Assert.That(solar.RemainingBuildSeconds, Is.EqualTo(p.Station.Module(OrbitalStationModuleKind.SolarArray).RemainingBuildSeconds).Within(1e-9));
            Assert.That(restored.Station.ActiveConstructionKind, Is.EqualTo((int)OrbitalStationModuleKind.SolarArray));
            Assert.That(restored.Station.Module(OrbitalStationModuleKind.DockingPort).Status, Is.EqualTo(OrbitalStationModuleStatus.Available));
            Assert.That(restored.Roster.Find(Scientist).IsStationed, Is.True);
            Assert.That(restored.Roster.StationedCount, Is.EqualTo(1));
            Assert.That(restored.Station.StationedScientistCount, Is.EqualTo(1));
            Assert.That(restored.Station.TotalScienceProduced, Is.EqualTo(p.Station.TotalScienceProduced).Within(1e-12));
            Assert.That(restored.Station.TotalReputationProduced, Is.EqualTo(p.Station.TotalReputationProduced).Within(1e-12));
            Assert.That(restored.Station.TotalScienceProduced, Is.GreaterThan(0.0));
            Assert.That(restored.PendingOfflineOffer, Is.Not.Null);
            Assert.That(restored.PendingOfflineOffer.OfferId, Is.EqualTo(offer.OfferId));
            Assert.That(restored.PendingOfflineOffer.BaseScience, Is.EqualTo(offer.BaseScience).Within(1e-12));
            Assert.That(restored.PendingOfflineOffer.BaseReputation, Is.EqualTo(offer.BaseReputation).Within(1e-12));
            Assert.That(restored.PendingOfflineOffer.BaseScience, Is.GreaterThan(0.0));
            Assert.That(restored.Economy.Science, Is.EqualTo(p.Economy.Science).Within(1e-9));
            OfflineEarningsSettlement paid;
            Assert.That(restored.TryClaimOfflineEarnings(offer.OfferId, false, out paid), Is.True);
            Assert.That(paid.Science, Is.EqualTo(offer.BaseScience).Within(1e-12));
            Assert.That(paid.Reputation, Is.EqualTo(offer.BaseReputation).Within(1e-12));

            SaveData corrupt = SaveSerializer.Deserialize(json);
            corrupt.OrbitalStation.Modules[1].RemainingBuildSeconds = 999.0;
            PipelineOrchestrator candidate = Unlocked();
            double cash = candidate.Economy.Cash.ToDouble();
            double science = candidate.Economy.Science;
            Assert.Throws<SaveFormatException>((TestDelegate)(() => { candidate.RestoreSaveSnapshot(corrupt); }));
            Assert.That(candidate.Economy.Cash.ToDouble(), Is.EqualTo(cash));
            Assert.That(candidate.Economy.Science, Is.EqualTo(science));
            Assert.That(candidate.Station.CompletedModuleCount, Is.Zero);

            SaveData duplicateCrew = SaveSerializer.Deserialize(json);
            duplicateCrew.OrbitalStation.StationedAstronautIds.Add(Scientist);
            Assert.Throws<SaveFormatException>((TestDelegate)(() => { candidate.RestoreSaveSnapshot(duplicateCrew); }));
            Assert.That(candidate.Station.StationedCount, Is.Zero);

            SaveData unknownModule = SaveSerializer.Deserialize(json);
            unknownModule.OrbitalStation.Modules[1].ModuleId = "solar_array_wrong";
            Assert.Throws<SaveFormatException>((TestDelegate)(() => { candidate.RestoreSaveSnapshot(unknownModule); }));
            Assert.That(candidate.Economy.Cash.ToDouble(), Is.EqualTo(cash));
        }

        [Test]
        public void V4Migration_CreatesLockedStationAndZeroNewOfflineResources_WithoutGifts()
        {
            PipelineOrchestrator p = Unlocked();
            BuildCompleted(p, OrbitalStationModuleKind.CoreModule);
            PipelineTestBed.Advance(p, 60.0, 0.05);
            string current = SaveSerializer.Serialize(p.ExportSaveSnapshot(77L));
            int station = current.IndexOf(",\"orbitalStation\":", StringComparison.Ordinal);
            Assert.That(station, Is.GreaterThan(0));
            string legacy = current.Substring(0, station) + "}";
            Assert.That(legacy, Does.Contain("\"schemaVersion\":6"));
            legacy = legacy.Replace("\"schemaVersion\":6", "\"schemaVersion\":4");
            SaveData migrated = SaveSerializer.Deserialize(legacy);
            Assert.That(migrated.SchemaVersion, Is.EqualTo(SaveMigrationPipeline.CurrentVersion));
            Assert.That(migrated.OrbitalStation, Is.Not.Null);
            Assert.That(migrated.OrbitalStation.Modules, Has.Count.EqualTo(4));
            for (int i = 0; i < 4; i++)
            {
                Assert.That(migrated.OrbitalStation.Modules[i].Status, Is.Zero);
                Assert.That(migrated.OrbitalStation.Modules[i].DeliveredLaunches, Is.Zero);
                Assert.That(migrated.OrbitalStation.Modules[i].RemainingBuildSeconds, Is.Zero);
            }
            Assert.That(migrated.OrbitalStation.StationedAstronautIds, Is.Empty);
            Assert.That(migrated.OrbitalStation.TotalScienceProduced, Is.Zero);
            Assert.That(migrated.OrbitalStation.TotalReputationProduced, Is.Zero);
            PipelineOrchestrator restored = Unlocked();
            restored.RestoreSaveSnapshot(migrated);
            Assert.That(restored.Station.IsUnlocked, Is.True);
            Assert.That(restored.Station.Module(OrbitalStationModuleKind.CoreModule).Status, Is.EqualTo(OrbitalStationModuleStatus.Available));
            Assert.That(restored.Station.CompletedModuleCount, Is.Zero);
            Assert.That(restored.Station.StationedCount, Is.Zero);
            Assert.That(restored.Station.TotalScienceProduced, Is.Zero);
            Assert.That(restored.Reputation, Is.EqualTo(migrated.CrewedProgram.Reputation), "Migration preserves earned reputation and adds no station reward.");
        }

        private static string FindConfigs()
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
