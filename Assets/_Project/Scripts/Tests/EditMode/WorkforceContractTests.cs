using System;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Simulation.Contracts;
using Starbase.Simulation.Crew;
using Starbase.Simulation.Flight;
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Recovery;

namespace Starbase.Tests.EditMode
{
    [TestFixture]
    public sealed class WorkforceContractTests
    {
        private const string Commander = "astronaut_commander";
        private const string Flight = "astronaut_flight_specialist";
        private const string Scientist = "astronaut_payload_scientist";
        private const string Engineer = "astronaut_space_engineer";

        private static PipelineOrchestrator Certified(BigDouble? cash = null, double science = 100000.0, IRandomSource random = null)
        {
            PipelineOrchestrator p = PipelineTestBed.CreateWithWorkforce(
                cash ?? BigDouble.FromLong(10000000), BigDouble.FromDouble(science), random ?? new FixedRandomSource(0.5));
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

        [Test]
        public void Config_LoadsFourSpecialistsAndMatureContractCategories_WithIntroductoryOffers()
        {
            Assert.That(PipelineTestBed.Astronauts.Astronauts.Count, Is.EqualTo(4));
            Assert.That(PipelineTestBed.Contracts.Contracts.Count, Is.EqualTo(7));
            Assert.That(PipelineTestBed.Contracts.Contracts[4].Id, Is.EqualTo("contract_starter_flight_test"));
            Assert.That(PipelineTestBed.Contracts.Contracts[4].IntroductoryOffer, Is.True);
            Assert.That(PipelineTestBed.Contracts.Contracts[0].IntroductoryOffer, Is.False);
            Assert.That(PipelineTestBed.Rules.CrewProgram.MaxAssignedSlots, Is.EqualTo(3));
            Assert.That(PipelineTestBed.Rules.ContractBoard.ActiveSlots, Is.EqualTo(3));
            Assert.That(PipelineTestBed.Rules.ContractBoard.AdRefreshCooldownSec, Is.EqualTo(30.0));
            Assert.That(PipelineTestBed.Astronauts.Astronauts[2].BaseScienceBonusPercent, Is.EqualTo(25.0));
            Assert.That(PipelineTestBed.Astronauts.Astronauts[3].BaseTrainingScienceCost, Is.EqualTo(20.0));
            Assert.That(PipelineTestBed.Contracts.Contracts[3].RewardScience, Is.EqualTo(1200.0));
        }

        [Test]
        public void RecruitTrainAssign_AreAtomic_AndRespectHumanRatingSlotsAndLevels()
        {
            PipelineOrchestrator unrated = PipelineTestBed.CreateWithWorkforce(BigDouble.FromLong(1000000), BigDouble.FromDouble(1000));
            Assert.That(unrated.UnlockMilestone("ms_station"), Is.True);
            double opening = unrated.Economy.Cash.ToDouble();
            Assert.That(unrated.TryRecruitAstronaut(Commander), Is.EqualTo(AstronautActionResult.HumanRatingRequired));
            Assert.That(unrated.Economy.Cash.ToDouble(), Is.EqualTo(opening));
            Assert.That(unrated.TryRecruitAstronaut("unknown"), Is.EqualTo(AstronautActionResult.UnknownAstronaut));

            PipelineOrchestrator p = Certified();
            double before = p.Economy.Cash.ToDouble();
            Assert.That(p.TryTrainAstronaut(Commander), Is.EqualTo(AstronautActionResult.NotRecruited));
            Assert.That(p.TryAssignAstronaut(Commander, true), Is.EqualTo(AstronautActionResult.NotRecruited));
            Assert.That(p.TryRecruitAstronaut(Commander), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.Economy.Cash.ToDouble(), Is.EqualTo(before - 250000.0).Within(1e-6));
            Assert.That(p.TryRecruitAstronaut(Commander), Is.EqualTo(AstronautActionResult.AlreadyRecruited));

            double cashBeforeTrain = p.Economy.Cash.ToDouble();
            double scienceBeforeTrain = p.Economy.Science;
            Assert.That(p.TryTrainAstronaut(Commander), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.Roster.Find(Commander).Level, Is.EqualTo(2));
            Assert.That(p.Roster.Find(Commander).OverloadTolerance, Is.EqualTo(90.0));
            Assert.That(p.Economy.Cash.ToDouble(), Is.EqualTo(cashBeforeTrain - 25000.0).Within(1e-6));
            Assert.That(p.Economy.Science, Is.EqualTo(scienceBeforeTrain - 25.0).Within(1e-9));
            Assert.That(p.Roster.Find(Commander).TrainingFundsCost.ToDouble(), Is.EqualTo(32000.0).Within(1e-6));
            Assert.That(p.Roster.Find(Commander).TrainingScienceCost, Is.EqualTo(32.0).Within(1e-9));

            Assert.That(p.TryRecruitAstronaut(Flight), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryRecruitAstronaut(Scientist), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryRecruitAstronaut(Engineer), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.Roster.RecruitedCount, Is.EqualTo(4));
            Assert.That(p.TryAssignAstronaut(Commander, true), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryAssignAstronaut(Flight, true), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryAssignAstronaut(Scientist, true), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryAssignAstronaut(Engineer, true), Is.EqualTo(AstronautActionResult.AssignmentSlotsFull));
            Assert.That(p.Roster.AssignedCount, Is.EqualTo(3));
            Assert.That(p.Roster.EngineerCycleSpeedMultiplier, Is.EqualTo(1.0));
            Assert.That(p.TryAssignAstronaut(Scientist, false), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryAssignAstronaut(Engineer, true), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.Roster.AssignedCount, Is.EqualTo(3));

            PipelineOrchestrator poor = Certified(BigDouble.FromLong(10000000), 0.0);
            Assert.That(poor.TryRecruitAstronaut(Commander), Is.EqualTo(AstronautActionResult.Success));
            while (poor.Roster.Find(Commander).Level < poor.Roster.Find(Commander).MaxLevel && poor.TryTrainAstronaut(Commander) == AstronautActionResult.Success) { }
            Assert.That(poor.Roster.Find(Commander).Level, Is.LessThan(poor.Roster.Find(Commander).MaxLevel), "Configured funds far exceed training needs.");
            double c0 = poor.Economy.Cash.ToDouble(); int level0 = poor.Roster.Find(Commander).Level;
            Assert.That(poor.TryTrainAstronaut(Commander), Is.EqualTo(AstronautActionResult.InsufficientScience));
            Assert.That(poor.Economy.Cash.ToDouble(), Is.EqualTo(c0));
            Assert.That(poor.Roster.Find(Commander).Level, Is.EqualTo(level0));
        }

        [Test]
        public void Engineer_ShortensPublishedAndActualVabBayCycle_AfterLiveAssignmentAndTraining()
        {
            PipelineOrchestrator p = Certified();
            double baseline = p.Vab.CycleTimeSeconds;
            Assert.That(p.TryRecruitAstronaut(Engineer), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryAssignAstronaut(Engineer, true), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.Vab.CycleTimeSeconds, Is.EqualTo(baseline / 1.03).Within(1e-10));
            Assert.That(p.Vab.Rpm, Is.GreaterThan(60.0 * p.Vab.Slots / baseline));
            Assert.That(p.TryTrainAstronaut(Engineer), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.Vab.CycleTimeSeconds, Is.EqualTo(baseline / 1.06).Within(1e-10));
            p.Tick(0.05);
            Assert.That(p.Vab.RemainingSeconds(0), Is.EqualTo(baseline / 1.06).Within(0.051));
            Assert.That(p.TryAssignAstronaut(Engineer, false), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.Vab.CycleTimeSeconds, Is.EqualTo(baseline).Within(1e-10));
        }

        [Test]
        public void Commander_OnlyImprovesCrewedReliabilityAndCrewedIncome_WithCappedStat()
        {
            PipelineOrchestrator p = Certified();
            double plainReliability = p.EvaluateActiveRocketPerformance().Reliability;
            Assert.That(plainReliability, Is.EqualTo(0.86).Within(1e-12));
            Assert.That(p.TryRecruitAstronaut(Commander), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryAssignAstronaut(Commander, true), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.EvaluateActiveRocketPerformance().Reliability, Is.EqualTo(plainReliability).Within(1e-12));
            RocketPerformanceResult crewed = p.EvaluatePerformance(p.Rockets.Tiers[1], true);
            Assert.That(crewed.Reliability, Is.EqualTo(0.864).Within(1e-12));
            Assert.That(p.ActiveCrewedRevenueMultiplier, Is.EqualTo(p.Rules.CrewedProgram.Revenue.MultiplierFor(2, 0.864) * 1.025).Within(1e-12));
            Assert.That(p.TryTrainAstronaut(Commander), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.ActiveCrewedRevenueMultiplier, Is.EqualTo(p.Rules.CrewedProgram.Revenue.MultiplierFor(2, 0.868) * 1.05).Within(1e-12));
            Assert.That(p.EvaluateActiveRocketPerformance().Reliability, Is.EqualTo(plainReliability).Within(1e-12));
        }

        [Test]
        public void FlightSpecialist_WidensLiveManualIgnitionBand_AndActuallyImprovesGrade()
        {
            double plainCharge = 0.719;
            PipelineOrchestrator plain = Certified();
            var a = new ManualFlightController(plain);
            a.BeginFlight(); a.PressPrimary();
            for (int i = 0; i < 15000 && a.IgnitionCharge < plainCharge; i++) { a.Tick(0.0005); }
            a.ReleasePrimary(); a.Tick(0.001);
            double plainScore = a.MIgnition;

            PipelineOrchestrator skilled = Certified();
            Assert.That(skilled.TryRecruitAstronaut(Flight), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(skilled.TryAssignAstronaut(Flight, true), Is.EqualTo(AstronautActionResult.Success));
            var b = new ManualFlightController(skilled);
            Assert.That(b.IgnitionGreenMin, Is.LessThan(a.IgnitionGreenMin));
            Assert.That(b.IgnitionGreenMax, Is.GreaterThan(a.IgnitionGreenMax));
            b.BeginFlight(); b.PressPrimary();
            for (int i = 0; i < 15000 && b.IgnitionCharge < plainCharge; i++) { b.Tick(0.0005); }
            b.ReleasePrimary(); b.Tick(0.001);
            Assert.That(b.MIgnition, Is.GreaterThan(plainScore));
            Assert.That(b.MIgnition, Is.EqualTo(1.0).Within(1e-9));
            Assert.That(b.Phase, Is.Not.EqualTo(ManualFlightPhase.Ignition));
        }

        [Test]
        public void FlightSpecialist_ImprovesPrecisionRecoveryGradeAndReward_OnSamePhysicalTouchdown()
        {
            PipelineOrchestrator plain = Certified();
            plain.ReportAltitude(100.0);
            for (int i = 0; i < 50000 && !plain.CanBeginRecovery; i++) { plain.Tick(0.05); }
            RecoverySettlement ordinary = plain.CommitRecovery(plain.BeginRecoveryAttempt(), 2.43, 2.0);
            Assert.That(ordinary.Grade, Is.EqualTo(RecoveryGrade.A));

            PipelineOrchestrator skilled = Certified();
            Assert.That(skilled.TryRecruitAstronaut(Flight), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(skilled.TryAssignAstronaut(Flight, true), Is.EqualTo(AstronautActionResult.Success));
            skilled.ReportAltitude(100.0);
            for (int i = 0; i < 50000 && !skilled.CanBeginRecovery; i++) { skilled.Tick(0.05); }
            RecoverySettlement assisted = skilled.CommitRecovery(skilled.BeginRecoveryAttempt(), 2.43, 2.0);
            Assert.That(assisted.Grade, Is.EqualTo(RecoveryGrade.S));
            Assert.That(assisted.ToleranceScale, Is.EqualTo(1.64).Within(1e-12));
            Assert.That(assisted.CashReward.ToDouble(), Is.GreaterThan(ordinary.CashReward.ToDouble()));
            Assert.That(assisted.ScienceReward, Is.EqualTo(15.0 * 1.02).Within(1e-9));
        }

        [Test]
        public void Scientist_GlobalScienceBonus_AppliesToRealManualSettlement()
        {
            PipelineOrchestrator plain = Certified();
            long id = plain.BeginManualFlightAttempt();
            double h = plain.EvaluateActiveRocketPerformance().TheoreticalMaxHeightKm * 1.0;
            ManualFlightRules r = plain.Rules.ManualFlight;
            double factor = r.Settlement.BaseHeightFactor + r.Settlement.IgnitionHeightWeight + r.Settlement.MaxQHeightWeight + r.Settlement.StagingHeightWeight;
            factor = Math.Max(r.Settlement.MinimumHeightFactor, Math.Min(r.Settlement.MaximumHeightFactor, factor));
            ManualFlightSettlement a = plain.CommitManualFlight(id, 1.0, 1.0, 1.0, plain.EvaluateActiveRocketPerformance().TheoreticalMaxHeightKm * factor);

            PipelineOrchestrator lab = Certified();
            Assert.That(lab.TryRecruitAstronaut(Scientist), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(lab.TryAssignAstronaut(Scientist, true), Is.EqualTo(AstronautActionResult.Success));
            ManualFlightSettlement b = lab.CommitManualFlight(lab.BeginManualFlightAttempt(), 1.0, 1.0, 1.0, lab.EvaluateActiveRocketPerformance().TheoreticalMaxHeightKm * factor);
            Assert.That(b.ScienceReward, Is.EqualTo(a.ScienceReward * 1.25).Within(1e-8));
            Assert.That(b.CashReward.ToDouble(), Is.EqualTo(a.CashReward.ToDouble()).Within(1e-6));
        }

        [Test]
        public void Board_AdRefreshRotatesSlots_EnforcesCooldown_AndExpiresWindows()
        {
            var board = new ContractBoard(PipelineTestBed.Contracts, PipelineTestBed.Rules.ContractBoard);
            board.BindEligibility(c => !c.IntroductoryOffer);
            board.FillVacancies();
            Assert.That(board.ActiveCount, Is.EqualTo(3));
            long[] before = new long[3]; string[] ids = new string[3];
            for (int i = 0; i < 3; i++) { before[i] = board.Slots[i].OfferId; ids[i] = board.Slots[i].Config.Id; }
            Assert.That(board.RefreshUnfinishedWithAd(), Is.True);
            Assert.That(board.AdRefreshCount, Is.EqualTo(1));
            Assert.That(board.AdRefreshCooldownRemainingSec, Is.EqualTo(30.0));
            Assert.That(board.CanRefreshWithAd, Is.False);
            Assert.That(board.Slots[0].OfferId, Is.GreaterThan(3));
            Assert.That(board.RefreshUnfinishedWithAd(), Is.False);
            board.Tick(29.99);
            Assert.That(board.CanRefreshWithAd, Is.False);
            board.Tick(0.02);
            Assert.That(board.CanRefreshWithAd, Is.True);
            Assert.That(board.RefreshUnfinishedWithAd(), Is.True);
            Assert.That(board.AdRefreshCount, Is.EqualTo(2));
            board.Tick(601.0);
            Assert.That(board.ExpiredCount, Is.GreaterThanOrEqualTo(3));
            Assert.That(board.ActiveCount, Is.EqualTo(3), "Expired slots are refilled from eligible offers.");
            Assert.That(board.CompletedClaimCount, Is.Zero);
        }

        [Test]
        public void Tourism_RealCrewedMissionCompletesOnce_PaysCashReputationScienceAtomically()
        {
            PipelineOrchestrator p = Certified();
            p.Tick(0.05);
            Assert.That(p.Contracts.ActiveCount, Is.EqualTo(2), "Only distinct currently eligible templates occupy three capacity slots.");
            int slot = -1;
            for (int i = 0; i < p.Contracts.Slots.Count; i++) { if (p.Contracts.Slots[i] != null && p.Contracts.Slots[i].Config.Category == ContractCategory.SpaceTourism) { slot = i; } }
            Assert.That(slot, Is.GreaterThanOrEqualTo(0), "Certified operator receives a tourism offer.");
            int claims = 0; p.OnContractClaimed += receipt => claims++;
            for (int i = 0; i < 200000 && p.Contracts.Slots[slot] != null && !p.Contracts.Slots[slot].IsCompleted; i++) { p.Tick(0.05); }
            Assert.That(p.Contracts.Slots[slot], Is.Not.Null);
            Assert.That(p.Contracts.Slots[slot].IsCompleted, Is.True);
            long offer = p.Contracts.Slots[slot].OfferId;
            double remaining = p.Contracts.Slots[slot].RemainingSeconds;
            p.Tick(5.0);
            Assert.That(p.Contracts.Slots[slot].RemainingSeconds, Is.EqualTo(remaining), "Completed offers freeze their countdown.");
            double cash = p.Economy.Cash.ToDouble(); double science = p.Economy.Science; double rep = p.Reputation;
            ContractClaimReceipt receipt;
            Assert.That(p.TryClaimContract(offer, out receipt), Is.EqualTo(ContractClaimFailure.None));
            Assert.That(receipt.Cash.ToDouble(), Is.EqualTo(600000.0));
            Assert.That(receipt.Reputation, Is.EqualTo(300.0));
            Assert.That(receipt.Science, Is.EqualTo(50.0));
            Assert.That(p.Economy.Cash.ToDouble(), Is.EqualTo(cash + 600000.0).Within(1e-6));
            Assert.That(p.Economy.Science, Is.EqualTo(science + 50.0).Within(1e-9));
            Assert.That(p.Reputation, Is.EqualTo(rep + 300.0).Within(1e-9));
            Assert.That(claims, Is.EqualTo(1));
            Assert.That(p.TryClaimContract(offer, out receipt), Is.EqualTo(ContractClaimFailure.UnknownOffer));
            Assert.That(p.Contracts.CompletedClaimCount, Is.EqualTo(1));
            Assert.That(p.Contracts.ActiveCount, Is.EqualTo(2));
        }

        [Test]
        public void SaveV4_RoundTripsRosterAndBoard_AndV3MigrationGrantsNothing()
        {
            PipelineOrchestrator p = Certified();
            Assert.That(p.TryRecruitAstronaut(Commander), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryTrainAstronaut(Commander), Is.EqualTo(AstronautActionResult.Success));
            Assert.That(p.TryAssignAstronaut(Commander, true), Is.EqualTo(AstronautActionResult.Success));
            p.Tick(0.05);
            Assert.That(p.TryRefreshContractsWithAd(), Is.True);
            SaveData saved = p.ExportSaveSnapshot(1234);
            string json = SaveSerializer.Serialize(saved);
            Assert.That(json, Does.Contain("\"schemaVersion\":7"));
            Assert.That(json, Does.Contain("\"crewRoster\""));
            Assert.That(json, Does.Contain("\"contractBoard\""));
                        SaveData parsed = SaveSerializer.Deserialize(json);
            PipelineOrchestrator restored = Certified();
            restored.RestoreSaveSnapshot(parsed);
            Assert.That(restored.Roster.Find(Commander).IsRecruited, Is.True);
            Assert.That(restored.Roster.Find(Commander).Level, Is.EqualTo(2));
            Assert.That(restored.Roster.Find(Commander).IsAssigned, Is.True);
            Assert.That(restored.Roster.CommanderReliabilityBonus, Is.EqualTo(0.008).Within(1e-12));
            Assert.That(restored.Contracts.AdRefreshCount, Is.EqualTo(1));
            Assert.That(restored.Contracts.AdRefreshCooldownRemainingSec, Is.EqualTo(p.Contracts.AdRefreshCooldownRemainingSec).Within(1e-9));
            Assert.That(restored.Contracts.NextOfferSerial, Is.EqualTo(p.Contracts.NextOfferSerial));
            Assert.That(restored.ActiveCrewedRevenueMultiplier, Is.EqualTo(p.ActiveCrewedRevenueMultiplier).Within(1e-12));

            var v3 = new SaveData { SchemaVersion = 3 };
            v3.CrewedProgram.Reputation = 77.0;
            v3.CrewRoster.Add(new SaveAstronautRecordData { Id = Commander, Level = 9, Assigned = true });
            v3.ContractBoard.Offers.Add(new SaveActiveContractData { ContractId = "contract_tourism", OfferId = 9, Progress = 1, RemainingSeconds = 500, Completed = true });
            SaveData migrated = SaveMigrationPipeline.CreateDefault().Migrate(v3);
            Assert.That(migrated.SchemaVersion, Is.EqualTo(SaveMigrationPipeline.CurrentVersion));
            Assert.That(migrated.CrewRoster, Is.Empty);
            Assert.That(migrated.ContractBoard.Offers, Is.Empty);
            Assert.That(migrated.ContractBoard.NextOfferSerial, Is.EqualTo(1));
            Assert.That(migrated.ContractBoard.ClaimedCount, Is.Zero);
            Assert.That(migrated.CrewedProgram.Reputation, Is.EqualTo(77.0));

            string current = SaveSerializer.Serialize(saved);
            Assert.Throws<SaveFormatException>((TestDelegate)(() => SaveSerializer.Deserialize(current.Replace(",\"crewRoster\":", ",\"obsoleteRoster\":", StringComparison.Ordinal))));
            string noBoard = current.Substring(0, current.IndexOf(",\"contractBoard\":", StringComparison.Ordinal)) + "}";
            Assert.Throws<SaveFormatException>((TestDelegate)(() => SaveSerializer.Deserialize(noBoard)));
        }
    }
}
