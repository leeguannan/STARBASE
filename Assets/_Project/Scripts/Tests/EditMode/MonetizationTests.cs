using System;
using System.Collections.Generic;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Gameplay;
using Starbase.Platform;
using Starbase.Simulation.Flight;
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Recovery;

namespace Starbase.Tests.EditMode
{
    [TestFixture]
    public sealed class MonetizationTests
    {
        private const long ClockStart = 1700000000L;

        private static PipelineOrchestrator Pipeline(long cash = 1000)
        {
            return PipelineTestBed.Create(BigDouble.FromLong(cash), new FixedRandomSource(0.5));
        }

        private static ManualFlightSettlement CommitManual(PipelineOrchestrator pipeline)
        {
            double hMax = pipeline.EvaluateActiveRocketPerformance().TheoreticalMaxHeightKm;
            double hManual = hMax * pipeline.Rules.ManualFlight.Settlement.BaseHeightFactor;
            long id = pipeline.BeginManualFlightAttempt();
            return pipeline.CommitManualFlight(id, 0.0, 0.0, 0.0, hManual);
        }

        private static RecoverySettlement CommitRecoveryS(PipelineOrchestrator pipeline)
        {
            pipeline.ReportAltitude(100.0);
            for (int i = 0; i < 40000 && pipeline.RecoveryCharges <= 0; i++) { pipeline.Tick(0.05); }
            Assert.That(pipeline.RecoveryCharges, Is.GreaterThan(0));
            long id = pipeline.BeginRecoveryAttempt();
            return pipeline.CommitRecovery(id, 1.0, 2.0);
        }

        [Test]
        public void PipelineConfig_ExposesFourVoluntaryPlacementsAndOverclockRules()
        {
            MonetizationConfig money = PipelineTestBed.Create().Rules.Monetization;
            Assert.That(RewardPlacements.All, Has.Length.EqualTo(4));
            Assert.That(money.Overclock.DurationSec, Is.EqualTo(900.0));
            Assert.That(money.Overclock.StackCapSec, Is.EqualTo(1800.0));
            Assert.That(money.Overclock.SpeedMultiplier, Is.EqualTo(2.0));
            Assert.That(money.FlightRewardBonusMultiplier, Is.EqualTo(2.0));
            Assert.That(money.AgeRatingLabel, Does.Contain("CADPA 12+"));
            for (int i = 0; i < RewardPlacements.All.Length; i++)
            {
                string unit = money.AdUnitId(RewardPlacements.All[i]);
                Assert.That(unit, Is.Not.Null);
            }
        }

        [Test]
        public void Overclock_LastsFifteenMinutesPerGrant_StacksOnlyToThirtyMinutes_AndTicksExplicitly()
        {
            PipelineOrchestrator pipeline = Pipeline();
            Assert.That(pipeline.IsOverclockActive, Is.False);
            Assert.That(pipeline.OverclockSpeedMultiplier, Is.EqualTo(1.0));
            pipeline.Tick(5.0);
            Assert.That(pipeline.OverclockRemainingSec, Is.EqualTo(0.0), "Inactive overclock never runs a countdown.");
            Assert.That(pipeline.ActivateOverclockReward(), Is.True);
            Assert.That(pipeline.OverclockRemainingSec, Is.EqualTo(900.0));
            Assert.That(pipeline.OverclockSpeedMultiplier, Is.EqualTo(2.0));
            Assert.That(pipeline.ActivateOverclockReward(), Is.True);
            Assert.That(pipeline.OverclockRemainingSec, Is.EqualTo(1800.0));
            Assert.That(pipeline.ActivateOverclockReward(), Is.False, "A third grant at the cap is refused.");
            Assert.That(pipeline.OverclockRemainingSec, Is.EqualTo(1800.0));
            pipeline.Tick(60.0);
            Assert.That(pipeline.OverclockRemainingSec, Is.EqualTo(1740.0).Within(1e-6));
            pipeline.Tick(1739.9);
            Assert.That(pipeline.IsOverclockActive, Is.True);
            Assert.That(pipeline.OverclockRemainingSec, Is.EqualTo(0.1).Within(1e-6));
            pipeline.Tick(0.2);
            Assert.That(pipeline.IsOverclockActive, Is.False);
            Assert.That(pipeline.OverclockRemainingSec, Is.EqualTo(0.0));
            Assert.That(pipeline.OverclockSpeedMultiplier, Is.EqualTo(1.0));
        }

        [Test]
        public void Overclock_RealTimeTick_AcceleratesVabPadAndRecoveryRemainingCycles()
        {
            PipelineOrchestrator control = Pipeline();
            PipelineOrchestrator boosted = Pipeline();
            Assert.That(boosted.ActivateOverclockReward(), Is.True);

            // Warm both lines until the VAB is building and a prepared rocket is cycling on a pad.
            RocketInstance[] first = new RocketInstance[2];
            PipelineOrchestrator[] lines = { control, boosted };
            for (int n = 0; n < lines.Length; n++)
            {
                PipelineOrchestrator line = lines[n];
                int serial = n;
                line.OnRocketAssembled += (sender, args) => { if (first[serial] == null) { first[serial] = args.Rocket; } };
                line.Tick(0.0);
                int guard = 0;
                while ((first[n] == null || line.Launch.BusyPadCount == 0 || line.Vab.RemainingSeconds(0) <= 0.2) && guard++ < 40000)
                { line.Tick(0.05); }
                Assert.That(first[n], Is.Not.Null, "VAB must assemble a rocket during the warm-up.");
                Assert.That(line.Launch.BusyPadCount, Is.GreaterThan(0), "A prepared rocket must occupy a pad.");
                Assert.That(line.Vab.RemainingSeconds(0), Is.GreaterThan(0.2), "VAB must be building the next rocket.");
                line.Recovery.Unlock();
                Assert.That(line.Recovery.TryEnqueue(first[n]), Is.True, "Recovery bay must accept a booster.");
            }

            // One tiny tick lets every facility pick up its queued job and start its cycle timer.
            const double init = 0.001;
            control.Tick(init);
            boosted.Tick(init);
            Assert.That(boosted.IsOverclockActive, Is.True);
            int pad = -1;
            for (int i = 0; i < control.Launch.Slots; i++)
            { if (control.Launch.RemainingSeconds(i) > 0.2 && boosted.Launch.RemainingSeconds(i) > 0.2) { pad = i; break; } }
            Assert.That(pad, Is.GreaterThanOrEqualTo(0), "A pad cycle timer must be running on both lines.");
            Assert.That(control.Recovery.RemainingSeconds(0), Is.GreaterThan(0.2));
            Assert.That(boosted.Recovery.RemainingSeconds(0), Is.GreaterThan(0.2));

            double controlVab = control.Vab.RemainingSeconds(0);
            double boostedVab = boosted.Vab.RemainingSeconds(0);
            double controlPad = control.Launch.RemainingSeconds(pad);
            double boostedPad = boosted.Launch.RemainingSeconds(pad);
            double controlRecovery = control.Recovery.RemainingSeconds(0);
            double boostedRecovery = boosted.Recovery.RemainingSeconds(0);
            double overclockBefore = boosted.OverclockRemainingSec;
            double tick = Math.Min(0.1, Math.Min(boostedVab, Math.Min(boostedPad, boostedRecovery)) * 0.25);
            Assert.That(tick, Is.GreaterThan(0.0001));
            control.Tick(tick);
            boosted.Tick(tick);
            Assert.That(control.Vab.RemainingSeconds(0), Is.EqualTo(controlVab - tick).Within(1e-6), "Control VAB is real-time.");
            Assert.That(boosted.Vab.RemainingSeconds(0), Is.EqualTo(boostedVab - 2.0 * tick).Within(1e-6), "Overclocked VAB runs at 2x.");
            Assert.That(control.Launch.RemainingSeconds(pad), Is.EqualTo(controlPad - tick).Within(1e-6), "Control pad is real-time.");
            Assert.That(boosted.Launch.RemainingSeconds(pad), Is.EqualTo(boostedPad - 2.0 * tick).Within(1e-6), "Overclocked pad runs at 2x.");
            Assert.That(control.Recovery.RemainingSeconds(0), Is.EqualTo(controlRecovery - tick).Within(1e-6), "Control recovery bay is real-time.");
            Assert.That(boosted.Recovery.RemainingSeconds(0), Is.EqualTo(boostedRecovery - 2.0 * tick).Within(1e-6), "Overclocked recovery bay runs at 2x.");
            Assert.That(boosted.OverclockRemainingSec, Is.EqualTo(overclockBefore - tick).Within(1e-6), "Overclock countdown uses real seconds.");
        }

        [Test]
        public void Overclock_ProducesMoreLaunchesThanControlOverTheSameRealTime()
        {
            PipelineOrchestrator control = Pipeline(1000000);
            PipelineOrchestrator boosted = Pipeline(1000000);
            int controlLaunches = 0;
            int boostedLaunches = 0;
            control.OnRocketLaunched += (sender, args) => controlLaunches++;
            boosted.OnRocketLaunched += (sender, args) => boostedLaunches++;
            boosted.ActivateOverclockReward();
            for (int i = 0; i < 1200; i++)
            {
                control.Tick(0.05);
                boosted.Tick(0.05);
                if (i == 600) { boosted.ActivateOverclockReward(); }
            }
            Assert.That(boostedLaunches, Is.GreaterThan(controlLaunches), "60 real seconds of 2x overclock must yield more completed launches.");
        }

        [Test]
        public void ManualFlightBonus_GrantsOnlyTheDifferenceOnce_AndReplayOrNewFlightCannotReclaim()
        {
            PipelineOrchestrator pipeline = Pipeline();
            ManualFlightSettlement settlement = CommitManual(pipeline);
            BigDouble cashAfterBase = pipeline.Economy.Cash;
            Assert.That(cashAfterBase.ToDouble(), Is.EqualTo(1000.0 + PipelineTestBed.Finite(settlement.CashReward)).Within(1e-6));
            Assert.That(pipeline.HasPendingFlightBonusOffer, Is.True);
            FlightRewardBonusReceipt receipt;
            Assert.That(pipeline.TryClaimManualFlightBonus(settlement.AttemptId, out receipt), Is.True);
            Assert.That(PipelineTestBed.Finite(receipt.BonusCash), Is.EqualTo(PipelineTestBed.Finite(settlement.CashReward)).Within(1e-9));
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(1000.0 + 2.0 * PipelineTestBed.Finite(settlement.CashReward)).Within(1e-6));
            Assert.That(pipeline.TryClaimManualFlightBonus(settlement.AttemptId, out receipt), Is.False, "The same flight can never be doubled twice.");
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(1000.0 + 2.0 * PipelineTestBed.Finite(settlement.CashReward)).Within(1e-6));
            Assert.That(pipeline.BonusedFlightCount, Is.EqualTo(1));
            pipeline.BeginManualFlightAttempt();
            Assert.That(pipeline.HasPendingFlightBonusOffer, Is.False, "Starting a new flight drops the old pending offer.");
            Assert.That(pipeline.TryClaimManualFlightBonus(settlement.AttemptId, out receipt), Is.False);
        }

        [Test]
        public void RecoveryBonus_GrantsOnce_ClearedOnReturnToBase_AndBaseRewardSurvivesDecline()
        {
            PipelineOrchestrator pipeline = Pipeline();
            RecoverySettlement settlement = CommitRecoveryS(pipeline);
            Assert.That(settlement.Grade, Is.EqualTo(RecoveryGrade.S));
            double cashAfterBase = PipelineTestBed.Finite(pipeline.Economy.Cash);
            FlightRewardBonusReceipt receipt;
            pipeline.ClearFlightRewardOffer();
            Assert.That(pipeline.TryClaimRecoveryBonus(settlement.AttemptId, out receipt), Is.False);
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(cashAfterBase));

            PipelineOrchestrator second = Pipeline();
            RecoverySettlement recovery = CommitRecoveryS(second);
            double baseCash = PipelineTestBed.Finite(second.Economy.Cash);
            Assert.That(second.HasPendingFlightBonusOffer, Is.True);
            Assert.That(second.TryClaimRecoveryBonus(recovery.AttemptId, out receipt), Is.True);
            Assert.That(PipelineTestBed.Finite(receipt.BonusCash), Is.EqualTo(PipelineTestBed.Finite(recovery.CashReward)).Within(1e-9));
            Assert.That(PipelineTestBed.Finite(second.Economy.Cash), Is.EqualTo(baseCash + PipelineTestBed.Finite(recovery.CashReward)).Within(1e-6));
            Assert.That(second.TryClaimRecoveryBonus(recovery.AttemptId, out receipt), Is.False);
            Assert.That(second.BonusedFlightCount, Is.EqualTo(1));
        }

        [Test]
        public void ShareRecord_IsStructuredAndLaunchAttributionParsesColdStartQuery()
        {
            PipelineOrchestrator pipeline = Pipeline();
            pipeline.ReportAltitude(321.5);
            ShareRecordData record = pipeline.CreateShareRecord();
            Assert.That(record.Query, Does.Contain("inviterRecordKm=321.5"));
            Assert.That(record.Query, Does.Contain("tier="));
            Assert.That(record.Title, Does.Contain("321.5 KM"));
            LaunchAttribution attribution = LaunchAttribution.Parse(record.Query);
            Assert.That(attribution.HasRecord, Is.True);
            Assert.That(attribution.InviterRecordKm, Is.EqualTo(321.5).Within(1e-9));
            Assert.That(attribution.Tier, Is.EqualTo(record.Tier));
            Assert.That(attribution.MilestoneId, Is.EqualTo(record.MilestoneId));
            LaunchAttribution hostile = LaunchAttribution.Parse("inviterRecordKm=abc&tier=-7&milestoneId=../../etc/passwd&grantCash=999999");
            Assert.That(hostile.HasRecord, Is.False);
            Assert.That(hostile.Tier, Is.LessThanOrEqualTo(0));
            Assert.That(hostile.MilestoneId, Does.Not.Contain("/"));
            Assert.That(LaunchAttribution.Parse((string)null), Is.SameAs(LaunchAttribution.Empty));
        }

        [Test]
        public void SaveManager_StructuredRewards_MapCancelAndLoadFailureWithoutConsumingBase()
        {
            var fake = new FakePlatform();
            long now = ClockStart;
            PipelineOrchestrator pipeline = Pipeline();
            var manager = new SaveManager(pipeline, fake, PipelineTestBed.Presentation, () => now);
            manager.Start();
            RewardedAdResult observed = RewardedAdResult.Completed;
            Assert.That(manager.RequestOverclockReward(o => observed = o), Is.True);
            Assert.That(fake.LastPlacementId, Is.EqualTo(RewardPlacements.FacilityOverclock15m));
            fake.CompleteStructured(RewardedAdResult.Cancelled);
            Assert.That(observed, Is.EqualTo(RewardedAdResult.Cancelled));
            Assert.That(pipeline.OverclockRemainingSec, Is.EqualTo(0.0));
            Assert.That(manager.LastRewardedOutcome, Is.EqualTo(RewardedAdResult.Cancelled));
            Assert.That(manager.RewardedDeclinedCount, Is.EqualTo(1));
            Assert.That(manager.RequestOverclockReward(o => observed = o), Is.True);
            fake.CompleteStructured(RewardedAdResult.LoadFailed);
            Assert.That(observed, Is.EqualTo(RewardedAdResult.LoadFailed));
            Assert.That(pipeline.OverclockRemainingSec, Is.EqualTo(0.0));
            Assert.That(manager.RequestOverclockReward(o => observed = o), Is.True);
            fake.CompleteStructured(RewardedAdResult.Completed);
            Assert.That(observed, Is.EqualTo(RewardedAdResult.Completed));
            Assert.That(pipeline.OverclockRemainingSec, Is.EqualTo(900.0));
            Assert.That(manager.RewardedCompletedCount, Is.EqualTo(1));
            Assert.That(manager.RequestOverclockReward(o => observed = o), Is.True);
            fake.CompleteStructured(RewardedAdResult.Completed);
            Assert.That(pipeline.OverclockRemainingSec, Is.EqualTo(1800.0));
            Assert.That(manager.CanStackOverclock, Is.False);
            int requests = fake.RewardedRequestCount;
            Assert.That(manager.RequestOverclockReward(o => observed = o), Is.False);
            Assert.That(observed, Is.EqualTo(RewardedAdResult.Unavailable), "At the cap no SDK request is made.");
            Assert.That(fake.RewardedRequestCount, Is.EqualTo(requests));

            ManualFlightSettlement flight = CommitManual(pipeline);
            double baseCash = PipelineTestBed.Finite(pipeline.Economy.Cash);
            Assert.That(manager.RequestFlightRewardBonus(o => observed = o), Is.True);
            Assert.That(fake.LastPlacementId, Is.EqualTo(RewardPlacements.FlightRewardX2));
            fake.CompleteStructured(RewardedAdResult.Cancelled);
            Assert.That(observed, Is.EqualTo(RewardedAdResult.Cancelled));
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(baseCash), "Cancelled keeps the already-paid base reward.");
            Assert.That(pipeline.PendingManualFlightBonusOffer, Is.SameAs(flight));
            Assert.That(manager.RequestFlightRewardBonus(o => observed = o), Is.True);
            fake.CompleteStructured(RewardedAdResult.LoadFailed);
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(baseCash));
            Assert.That(manager.RequestFlightRewardBonus(o => observed = o), Is.True);
            fake.CompleteStructured(RewardedAdResult.Completed);
            Assert.That(observed, Is.EqualTo(RewardedAdResult.Completed));
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(baseCash + PipelineTestBed.Finite(flight.CashReward)).Within(1e-6));
            requests = fake.RewardedRequestCount;
            Assert.That(manager.RequestFlightRewardBonus(o => observed = o), Is.False);
            Assert.That(observed, Is.EqualTo(RewardedAdResult.Unavailable));
            Assert.That(fake.RewardedRequestCount, Is.EqualTo(requests), "No second request for an already doubled flight.");
            manager.Dispose();
        }

        [Test]
        public void SaveManager_GlobalInFlightLock_ReturnsBusyForEveryOtherPlacementWithoutSdkCall()
        {
            var fake = new FakePlatform();
            long now = ClockStart;
            PipelineOrchestrator pipeline = Pipeline();
            var manager = new SaveManager(pipeline, fake, PipelineTestBed.Presentation, () => now);
            manager.Start();
            now += 3600L;
            pipeline.AccrueOfflineEarnings(3600.0);
            Assert.That(manager.RequestRewardedOffline(), Is.True);
            int requests = fake.RewardedRequestCount;
            RewardedAdResult overclockOutcome = RewardedAdResult.Completed;
            Assert.That(manager.RequestOverclockReward(o => overclockOutcome = o), Is.False);
            Assert.That(overclockOutcome, Is.EqualTo(RewardedAdResult.Busy));
            RewardedAdResult contractOutcome = RewardedAdResult.Completed;
            Assert.That(manager.Ads.TryRequest(RewardPlacements.ContractRefresh, o => contractOutcome = o, out RewardedAdResult immediate), Is.False);
            Assert.That(contractOutcome, Is.EqualTo(RewardedAdResult.Busy));
            Assert.That(immediate, Is.EqualTo(RewardedAdResult.Busy));
            Assert.That(manager.Ads.TryRequest(RewardPlacements.FlightRewardX2, o => { }, out _), Is.False);
            Assert.That(fake.RewardedRequestCount, Is.EqualTo(requests), "Busy taps never reach the SDK.");
            Assert.That(manager.IsAnyAdInFlight, Is.True);
            Assert.That(pipeline.OverclockRemainingSec, Is.EqualTo(0.0));
            fake.CompleteStructured(RewardedAdResult.Cancelled);
            Assert.That(manager.IsAnyAdInFlight, Is.False);
            Assert.That(manager.OfflineState, Is.EqualTo(OfflineRewardState.Declined));
            Assert.That(manager.PendingOffer, Is.Not.Null, "Decline never swallows the offline offer.");
            Assert.That(manager.RequestOverclockReward(o => overclockOutcome = o), Is.True);
            Assert.That(fake.RewardedRequestCount, Is.EqualTo(requests + 1), "Lock releases after settlement.");
            fake.CompleteStructured(RewardedAdResult.Completed);
            Assert.That(pipeline.OverclockRemainingSec, Is.EqualTo(900.0));
            manager.Dispose();
        }

        [Test]
        public void SaveManager_ContractRefresh_CompletedRotatesBoard_FailureKeepsOffers()
        {
            var fake = new FakePlatform();
            long now = ClockStart;
            PipelineOrchestrator pipeline = PipelineTestBed.CreateWithWorkforce(
                BigDouble.FromLong(10000000), BigDouble.FromDouble(100000), new FixedRandomSource(0.5));
            pipeline.SelectRocket(2);
            Assert.That(pipeline.UnlockMilestone("ms_karman"), Is.True);
            Assert.That(pipeline.UnlockMilestone("ms_leo"), Is.True);
            pipeline.Tick(0.05);
            var manager = new SaveManager(pipeline, fake, PipelineTestBed.Presentation, () => now);
            manager.Start();
            Assert.That(pipeline.Contracts, Is.Not.Null);
            Assert.That(pipeline.Contracts.ActiveCount, Is.GreaterThan(0), "Board must offer unfinished contracts before an ad refresh.");
            Assert.That(manager.RequestContractAdRefresh(), Is.True);
            Assert.That(fake.LastPlacementId, Is.EqualTo(RewardPlacements.ContractRefresh));
            Assert.That(manager.RequestContractAdRefresh(), Is.False, "Second tap while in flight is rejected.");
            fake.CompleteStructured(RewardedAdResult.LoadFailed);
            Assert.That(manager.ContractAdGrantedCount, Is.EqualTo(0));
            Assert.That(manager.LastContractAdError, Does.Contain("LoadFailed"));
            Assert.That(pipeline.Contracts.AdRefreshCount, Is.EqualTo(0));
            Assert.That(manager.RequestContractAdRefresh(), Is.True);
            fake.CompleteStructured(RewardedAdResult.Completed);
            Assert.That(manager.ContractAdGrantedCount, Is.EqualTo(1));
            Assert.That(pipeline.Contracts.AdRefreshCount, Is.EqualTo(1));
            Assert.That(manager.LastContractAdError, Is.Null.Or.Empty);
            manager.Dispose();
        }

        [Test]
        public void SaveManager_HapticsToggleIsUserControlledAndPersists_SharePassesStructuredQuery()
        {
            var fake = new FakePlatform();
            fake.Attribution = LaunchAttribution.Parse("inviterRecordKm=88.5&tier=2&milestoneId=ms_leo");
            long now = ClockStart;
            PipelineOrchestrator pipeline = Pipeline();
            pipeline.ReportAltitude(123.4);
            var manager = new SaveManager(pipeline, fake, PipelineTestBed.Presentation, () => now);
            manager.Start();
            Assert.That(manager.HapticsEnabled, Is.True);
            Assert.That(manager.InviteSource, Does.Contain("km=88.5"));
            Assert.That(manager.Vibrate(HapticStyle.Light), Is.True);
            Assert.That(fake.HapticCount, Is.EqualTo(1));
            manager.SetHapticsEnabled(false);
            Assert.That(manager.Vibrate(HapticStyle.Heavy), Is.False);
            Assert.That(fake.HapticCount, Is.EqualTo(1));
            Assert.That(manager.ShareRecord(), Is.True);
            Assert.That(fake.LastShareQuery, Does.Contain("inviterRecordKm=123.4"));
            Assert.That(fake.LastShareTitle, Does.Contain("123.4 KM"));
            Assert.That(manager.ShareCount, Is.EqualTo(1));
            manager.Tick(3.0);
            Assert.That(fake.LastSavedPayload, Does.Contain("\"sharesCount\":1"), "Share stats persist on the next throttled autosave.");

            var reloadedFake = new FakePlatform();
            foreach (KeyValuePair<string, string> pair in fake.Store) { reloadedFake.Store[pair.Key] = pair.Value; }
            var reloaded = new SaveManager(Pipeline(), reloadedFake, PipelineTestBed.Presentation, () => now + 10);
            reloaded.Start();
            Assert.That(reloaded.HapticsEnabled, Is.False, "Haptics opt-out survives restart.");
            Assert.That(reloaded.InviteSource, Does.Contain("tier=2"), "Persisted invite source wins over empty attribution.");
            Assert.That(reloaded.ShareCount, Is.EqualTo(1));
            Assert.That(reloaded.Vibrate(HapticStyle.Medium), Is.False);
            manager.Dispose();
            reloaded.Dispose();
        }

        [Test]
        public void SaveMigration_V5ToV6_GrantsNothing_AndInitializesDefaults()
        {
            PipelineOrchestrator pipeline = Pipeline();
            string current = SaveSerializer.Serialize(pipeline.ExportSaveSnapshot(ClockStart));
            int mono = current.IndexOf(",\"monetization\":", StringComparison.Ordinal);
            Assert.That(mono, Is.GreaterThan(0));
            string v5 = current.Substring(0, mono) + "}";
            v5 = v5.Replace("\"schemaVersion\":7", "\"schemaVersion\":5");
            Assert.That(v5, Does.Contain("\"schemaVersion\":5"));
            SaveData migrated = SaveSerializer.Deserialize(v5);
            Assert.That(migrated.SchemaVersion, Is.EqualTo(SaveMigrationPipeline.CurrentVersion));
            Assert.That(migrated.SchemaVersion, Is.EqualTo(7));
            Assert.That(migrated.Starport.BuiltFacilityIds.Count, Is.EqualTo(5), "A legacy full starport stays built after migration.");
            Assert.That(migrated.Monetization.OverclockRemainingSec, Is.EqualTo(0.0));
            Assert.That(migrated.Monetization.HapticsEnabled, Is.True);
            Assert.That(migrated.Monetization.InviteSource, Is.EqualTo(""));
            Assert.That(migrated.Monetization.RewardedCompleted, Is.EqualTo(0L));
            Assert.That(migrated.Monetization.RewardedDeclined, Is.EqualTo(0L));
            Assert.That(migrated.Monetization.SharesCount, Is.EqualTo(0L));
            Assert.That(migrated.Economy.CashExponent, Is.EqualTo(pipeline.Economy.Cash.Exponent));
            Assert.That(migrated.Economy.CashMantissa, Is.EqualTo(pipeline.Economy.Cash.Mantissa));
            pipeline.RestoreSaveSnapshot(migrated);
            Assert.That(pipeline.OverclockRemainingSec, Is.EqualTo(0.0));
            Assert.That(pipeline.IsOverclockActive, Is.False);

            string bad = current.Replace("\"overclockRemainingSec\":0", "\"overclockRemainingSec\":-5");
            Assert.Throws<SaveFormatException>((TestDelegate)(() => SaveSerializer.Deserialize(bad)));
            string tooLong = current.Replace("\"overclockRemainingSec\":0", "\"overclockRemainingSec\":99999999");
            Assert.Throws<SaveFormatException>((TestDelegate)(() => SaveSerializer.Deserialize(tooLong)));
        }

        [Test]
        public void SaveRoundTrip_PersistsRemainingOverclockSeconds()
        {
            PipelineOrchestrator pipeline = Pipeline();
            pipeline.ActivateOverclockReward();
            pipeline.Tick(12.5);
            double remaining = pipeline.OverclockRemainingSec;
            SaveData data = SaveSerializer.Deserialize(SaveSerializer.Serialize(pipeline.ExportSaveSnapshot(ClockStart)));
            Assert.That(data.Monetization.OverclockRemainingSec, Is.EqualTo(remaining).Within(1e-6));
            PipelineOrchestrator restored = Pipeline();
            restored.RestoreSaveSnapshot(data);
            Assert.That(restored.OverclockRemainingSec, Is.EqualTo(remaining).Within(1e-6));
            Assert.That(restored.OverclockSpeedMultiplier, Is.EqualTo(2.0));
        }

        [Test]
        public void CloudSave_IsLocalFirst_Async_AntiRollback_AndSilentlyDegradesWhenAbsent()
        {
            var fake = new FakePlatform();
            long now = ClockStart;
            PipelineOrchestrator pipeline = Pipeline(500);
            var manager = new SaveManager(pipeline, fake, PipelineTestBed.Presentation, () => now);
            manager.Start();
            Assert.That(manager.IsCloudSaveAvailable, Is.False);
            Assert.That(manager.SaveNow(), Is.True, "Local save never depends on cloud.");
            Assert.That(manager.RequestCloudUpload(), Is.False);
            Assert.That(manager.RequestCloudDownload(), Is.False);
            Assert.That(manager.LastCloudError, Does.Contain("unavailable"));
            Assert.That(manager.SaveCount, Is.EqualTo(1));

            var cloud = new FakeCloud();
            fake.CloudProvider = cloud;
            Assert.That(manager.IsCloudSaveAvailable, Is.True);
            Assert.That(manager.RequestCloudUpload(), Is.True);
            Assert.That(manager.IsCloudOperationPending, Is.True);
            Assert.That(cloud.UploadPayload, Does.Contain("\"schemaVersion\":7"));
            Assert.That(cloud.UploadTimestamp, Is.EqualTo(now));
            Assert.That(manager.RequestCloudUpload(), Is.False, "Second upload while pending is rejected.");
            cloud.CompleteUpload(CloudSaveReceipt.Success("", cloud.UploadTimestamp));
            Assert.That(manager.IsCloudOperationPending, Is.False);
            Assert.That(manager.CloudUploadCount, Is.EqualTo(1));

            PipelineOrchestrator remotePipeline = Pipeline(7777);
            remotePipeline.ActivateOverclockReward();
            SaveData remoteData = remotePipeline.ExportSaveSnapshot(now + 100);
            string remotePayload = SaveSerializer.Serialize(remoteData);
            Assert.That(manager.RequestCloudDownload(), Is.True);
            cloud.CompleteDownload(CloudSaveReceipt.Success(remotePayload, now + 100));
            Assert.That(manager.CloudDownloadCount, Is.EqualTo(1));
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(7777.0).Within(1e-6), "Newer remote snapshot is adopted.");
            Assert.That(pipeline.OverclockRemainingSec, Is.EqualTo(900.0));
            Assert.That(fake.Store[manager.SaveKey], Does.Contain("\"overclockRemainingSec\":900"), "Adopted cloud state is written locally.");

            PipelineOrchestrator olderPipeline = Pipeline(1);
            string olderPayload = SaveSerializer.Serialize(olderPipeline.ExportSaveSnapshot(now));
            Assert.That(manager.RequestCloudDownload(), Is.True);
            cloud.CompleteDownload(CloudSaveReceipt.Success(olderPayload, now));
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(7777.0).Within(1e-6), "Older cloud snapshot cannot roll back newer local progress.");
            Assert.That(manager.LastCloudError, Does.Contain("not newer"));

            Assert.That(manager.RequestCloudDownload(), Is.True);
            cloud.CompleteDownload(CloudSaveReceipt.Success("{broken", now + 999));
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(7777.0).Within(1e-6), "Corrupt remote payload is rejected atomically.");
            Assert.That(manager.LastCloudError, Does.Contain("rejected"));
            Assert.That(manager.CloudDownloadCount, Is.EqualTo(1));
            manager.Dispose();
        }

        private sealed class FakeCloud : ICloudSaveProvider
        {
            public bool IsAvailable { get { return true; } }
            public string UploadPayload = "";
            public long UploadTimestamp;
            public Action<CloudSaveReceipt> UploadCallback;
            public Action<CloudSaveReceipt> DownloadCallback;
            public void Upload(string key, string payload, long timestampUnixSec, Action<CloudSaveReceipt> onComplete)
            {
                UploadPayload = payload; UploadTimestamp = timestampUnixSec; UploadCallback = onComplete;
            }
            public void Download(string key, Action<CloudSaveReceipt> onComplete) { DownloadCallback = onComplete; }
            public void CompleteUpload(CloudSaveReceipt receipt) { Action<CloudSaveReceipt> cb = UploadCallback; UploadCallback = null; cb?.Invoke(receipt); }
            public void CompleteDownload(CloudSaveReceipt receipt) { Action<CloudSaveReceipt> cb = DownloadCallback; DownloadCallback = null; cb?.Invoke(receipt); }
        }

        private sealed class FakePlatform : IPlatformService
        {
            public readonly Dictionary<string, string> Store = new Dictionary<string, string>();
            public int RewardedRequestCount;
            public string LastPlacementId = "";
            public Action<RewardedAdResult> LastStructuredRewardCallback;
            public string LastShareTitle = "";
            public string LastShareImageUrl = "";
            public string LastShareQuery = "";
            public int HapticCount;
            public LaunchAttribution Attribution = LaunchAttribution.Empty;
            public ICloudSaveProvider CloudProvider;
            public void Initialize(Action onReady) { onReady?.Invoke(); }
            public string LastSavedPayload = "";
            public void SaveString(string key, string value) { Store[key] = value; LastSavedPayload = value; }
            public string LoadString(string key, string defaultValue = "") { string value; return Store.TryGetValue(key, out value) ? value : defaultValue; }
            public void ShowRewardedVideoAd(string placementId, Action<bool> onComplete) { onComplete?.Invoke(false); }
            public void RequestRewardedAd(string placementKey, Action<RewardedAdResult> onComplete)
            {
                RewardedRequestCount++;
                LastPlacementId = placementKey;
                LastStructuredRewardCallback = onComplete;
            }
            public void CompleteStructured(RewardedAdResult outcome)
            {
                Action<RewardedAdResult> callback = LastStructuredRewardCallback;
                LastStructuredRewardCallback = null;
                callback?.Invoke(outcome);
            }
            public void ShareGame(string title, string imageUrl, string query = "") { }
            public void ShareAppMessage(string title, string imageUrl, string query) { LastShareTitle = title; LastShareImageUrl = imageUrl; LastShareQuery = query; }
            public LaunchAttribution ReadLaunchAttribution() { return Attribution ?? LaunchAttribution.Empty; }
            public ICloudSaveProvider CloudSave { get { return CloudProvider; } }
            public void VibrateShort(HapticStyle style) { HapticCount++; }
            public void TriggerGC() { }
            public event Action OnAppHide;
            public event Action OnAppShow;
        }
    }
}
