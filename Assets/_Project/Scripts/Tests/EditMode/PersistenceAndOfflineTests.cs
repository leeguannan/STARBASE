using System;
using System.Collections.Generic;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Gameplay;
using Starbase.Platform;
using Starbase.Presentation.Telemetry;
using Starbase.Simulation.Pipeline;

namespace Starbase.Tests.EditMode
{
    [TestFixture]
    public sealed class PersistenceAndOfflineTests
    {
        private const long ClockStart = 1700000000L;

        [Test]
        public void OfflineRules_AreLoadedFromRealConfig_AndProductionIsBoundedAndUnpaidUntilClaim()
        {
            OfflineEarningsConfig rules = PipelineTestBed.Rules.OfflineEarnings;
            PresentationPersistenceConfig persistence = PipelineTestBed.Presentation.Persistence;
            Assert.That(rules.MinimumOfflineSec, Is.EqualTo(60.0));
            Assert.That(rules.MaximumOfflineSec, Is.EqualTo(28800.0));
            Assert.That(rules.BaseIncomeShare, Is.EqualTo(0.6));
            Assert.That(rules.RewardedMultiplier, Is.EqualTo(2.0));
            Assert.That(persistence.SaveKey, Is.EqualTo("starbase.progression.v1"));
            Assert.That(persistence.AutoSaveIntervalSec, Is.EqualTo(30.0));
            Assert.That(persistence.EventSaveThrottleSec, Is.EqualTo(2.0));
            Assert.That(persistence.RewardedPlacementId, Is.EqualTo("offline_earnings_x2"));

            var pipeline = PipelineTestBed.Create(BigDouble.FromLong(1000), new FixedRandomSource(0.5));
            OfflineEarningsQuote tooShort = OfflineEarningsCalculator.Calculate(pipeline, 59.999);
            Assert.That(tooShort.IsEligible, Is.False);
            Assert.That(tooShort.BaseCash.Sign, Is.Zero);
            Assert.That(OfflineEarningsCalculator.Calculate(pipeline, double.NaN).IsEligible, Is.False);
            Assert.That(OfflineEarningsCalculator.Calculate(pipeline, double.PositiveInfinity).IsEligible, Is.False);
            Assert.That(OfflineEarningsCalculator.Calculate(pipeline, -10.0).IsEligible, Is.False);

            OfflineEarningsQuote hour = OfflineEarningsCalculator.Calculate(pipeline, 3600.0);
            Assert.That(hour.IsEligible, Is.True);
            Assert.That(hour.AccruedSeconds, Is.EqualTo(3600.0));
            Assert.That(hour.BaseCash.Sign, Is.GreaterThan(0));
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(1000.0), "Quoting must not credit cash.");
            OfflineEarningsQuote longer = OfflineEarningsCalculator.Calculate(pipeline, 7200.0);
            Assert.That(PipelineTestBed.Finite(longer.BaseCash), Is.EqualTo(PipelineTestBed.Finite(hour.BaseCash) * 2.0).Within(1e-8));
            OfflineEarningsQuote capped = OfflineEarningsCalculator.Calculate(pipeline, 999999.0);
            Assert.That(capped.AccruedSeconds, Is.EqualTo(28800.0));
            OfflineEarningsQuote atCap = OfflineEarningsCalculator.Calculate(pipeline, 28800.0);
            Assert.That(PipelineTestBed.Finite(capped.BaseCash), Is.EqualTo(PipelineTestBed.Finite(atCap.BaseCash)).Within(1e-8));
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(1000.0));
        }

        [Test]
        public void OfflineOffer_IsIdempotentPaysOnceAndRejectsWrongOrReplayedClaims()
        {
            var pipeline = PipelineTestBed.Create(BigDouble.FromLong(1000), new FixedRandomSource(0.5));
            Assert.That(pipeline.AccrueOfflineEarnings(30.0), Is.Null);
            OfflineEarningsOffer first = pipeline.AccrueOfflineEarnings(3600.0);
            Assert.That(first, Is.Not.Null);
            Assert.That(first.OfferId, Is.EqualTo("offline-1"));
            Assert.That(first.AccruedSeconds, Is.EqualTo(3600.0));
            Assert.That(first.RewardedMultiplier, Is.EqualTo(2.0));
            Assert.That(PipelineTestBed.Finite(first.RewardedCash), Is.EqualTo(PipelineTestBed.Finite(first.BaseCash) * 2.0).Within(1e-8));

            OfflineEarningsOffer merged = pipeline.AccrueOfflineEarnings(900.0);
            Assert.That(merged.OfferId, Is.EqualTo(first.OfferId));
            Assert.That(merged.AccruedSeconds, Is.EqualTo(4500.0));
            Assert.That(PipelineTestBed.Finite(merged.BaseCash), Is.GreaterThan(PipelineTestBed.Finite(first.BaseCash)));
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(1000.0));
            OfflineEarningsSettlement rejected;
            Assert.That(pipeline.TryClaimOfflineEarnings("offline-wrong", false, out rejected), Is.False);
            Assert.That(pipeline.TryClaimOfflineEarnings("", true, out rejected), Is.False);
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(1000.0));

            OfflineEarningsSettlement paid;
            Assert.That(pipeline.TryClaimOfflineEarnings(merged.OfferId, false, out paid), Is.True);
            Assert.That(paid.WasRewarded, Is.False);
            Assert.That(PipelineTestBed.Finite(paid.Cash), Is.EqualTo(PipelineTestBed.Finite(merged.BaseCash)));
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(1000.0 + PipelineTestBed.Finite(merged.BaseCash)).Within(1e-8));
            Assert.That(pipeline.PendingOfflineOffer, Is.Null);
            double afterClaim = PipelineTestBed.Finite(pipeline.Economy.Cash);
            Assert.That(pipeline.TryClaimOfflineEarnings(merged.OfferId, true, out paid), Is.False);
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(afterClaim));
            Assert.That(pipeline.AccrueOfflineEarnings(30.0), Is.Null, "A new absence still has to meet the minimum.");
            Assert.That(pipeline.AccrueOfflineEarnings(120.0).OfferId, Is.EqualTo("offline-2"));
        }

        [Test]
        public void SaveManager_LoadsRestoresFullProgress_AndAccruesTheSavedAbsenceWithoutDoubleCredit()
        {
            var fake = new FakePlatformService();
            long now = ClockStart;
            var pipeline = PipelineTestBed.Create(BigDouble.FromLong(500000), new FixedRandomSource(0.5));
            var manager = new SaveManager(pipeline, fake, PipelineTestBed.Presentation, () => now);
            manager.Start();
            Assert.That(manager.SaveCount, Is.Zero, "Starting on a clean store must not write a save.");
            Assert.That(manager.IsStarted, Is.True);
            Assert.That(pipeline.ReportAltitude(100.0), Is.True);
            Assert.That(pipeline.TryUpgradeRocketModule(RocketModuleKind.Engine), Is.True);
            Assert.That(pipeline.TryUpgradeRocketModule(RocketModuleKind.Fairing), Is.True);
            Assert.That(pipeline.Vab.TryUpgradeSpeed(), Is.True);
            Assert.That(pipeline.Vab.TryUpgradeBenefit(), Is.True);
            Assert.That(pipeline.Launch.TryUpgradeBenefit(), Is.True);
            Assert.That(pipeline.Recovery.IsUnlocked, Is.True);
            Assert.That(pipeline.Recovery.TryUpgradeBenefit(), Is.True);
            Assert.That(manager.SaveNow(), Is.True);
            Assert.That(manager.IsDirty, Is.False);
            double savedCash = PipelineTestBed.Finite(pipeline.Economy.Cash);
            double savedScience = pipeline.Economy.Science;
            double savedMultiplier = pipeline.Economy.MilestoneMultiplier;
            double savedEngine = pipeline.EngineLevel;
            double savedFairing = pipeline.FairingLevel;
            int savedVabSpeed = pipeline.Vab.SpeedLevel;
            int savedVabBenefit = pipeline.Vab.BenefitLevel;
            int savedLaunchBenefit = pipeline.Launch.BenefitLevel;
            int savedRecoveryBenefit = pipeline.Recovery.BenefitLevel;
            string payload = fake.Store[manager.SaveKey];
            Assert.That(payload, Does.StartWith("{\"schemaVersion\":" + SaveMigrationPipeline.CurrentVersion.ToString()));
            manager.Dispose();

            now += 3600L;
            var reloadedFake = new FakePlatformService();
            reloadedFake.Store[manager.SaveKey] = payload;
            var pipeline2 = PipelineTestBed.Create(BigDouble.FromLong(1000), new FixedRandomSource(0.5));
            var manager2 = new SaveManager(pipeline2, reloadedFake, PipelineTestBed.Presentation, () => now);
            manager2.Start();
            Assert.That(manager2.LastLoadError, Is.Null);
            Assert.That(PipelineTestBed.Finite(pipeline2.Economy.Cash), Is.EqualTo(savedCash).Within(1e-8));
            Assert.That(pipeline2.Economy.Science, Is.EqualTo(savedScience));
            Assert.That(pipeline2.Economy.MilestoneMultiplier, Is.EqualTo(savedMultiplier));
            Assert.That(pipeline2.MaxAltitudeReachedKm, Is.EqualTo(100.0));
            Assert.That(pipeline2.EngineLevel, Is.EqualTo(savedEngine));
            Assert.That(pipeline2.FairingLevel, Is.EqualTo(savedFairing));
            Assert.That(pipeline2.Vab.SpeedLevel, Is.EqualTo(savedVabSpeed));
            Assert.That(pipeline2.Vab.BenefitLevel, Is.EqualTo(savedVabBenefit));
            Assert.That(pipeline2.Launch.BenefitLevel, Is.EqualTo(savedLaunchBenefit));
            Assert.That(pipeline2.Recovery.IsUnlocked, Is.True);
            Assert.That(pipeline2.Recovery.BenefitLevel, Is.EqualTo(savedRecoveryBenefit));
            Assert.That(pipeline2.PendingOfflineOffer, Is.Not.Null);
            Assert.That(pipeline2.PendingOfflineOffer.AccruedSeconds, Is.EqualTo(3600.0));
            Assert.That(pipeline2.PendingOfflineOffer.OfferId, Is.EqualTo("offline-1"));
            Assert.That(PipelineTestBed.Finite(pipeline2.Economy.Cash), Is.EqualTo(savedCash).Within(1e-8), "Loading an offer never pays it.");
            double baseCash = PipelineTestBed.Finite(pipeline2.PendingOfflineOffer.BaseCash);
            Assert.That(baseCash, Is.GreaterThan(0.0));

            Assert.That(manager2.ClaimOfflineDirect(), Is.True);
            Assert.That(manager2.OfflineState, Is.EqualTo(OfflineRewardState.Claimed));
            Assert.That(PipelineTestBed.Finite(pipeline2.Economy.Cash), Is.EqualTo(savedCash + baseCash).Within(1e-8));
            Assert.That(pipeline2.PendingOfflineOffer, Is.Null);
            Assert.That(manager2.ClaimOfflineDirect(), Is.False);
            Assert.That(PipelineTestBed.Finite(pipeline2.Economy.Cash), Is.EqualTo(savedCash + baseCash).Within(1e-8));
            Assert.That(manager2.SaveNow(), Is.True);
            string claimedPayload = reloadedFake.Store[manager2.SaveKey];
            manager2.Dispose();

            var thirdFake = new FakePlatformService();
            thirdFake.Store[manager2.SaveKey] = claimedPayload;
            var pipeline3 = PipelineTestBed.Create(BigDouble.FromLong(1000), new FixedRandomSource(0.5));
            var manager3 = new SaveManager(pipeline3, thirdFake, PipelineTestBed.Presentation, () => now);
            manager3.Start();
            Assert.That(PipelineTestBed.Finite(pipeline3.Economy.Cash), Is.EqualTo(savedCash + baseCash).Within(1e-8));
            Assert.That(pipeline3.PendingOfflineOffer, Is.Null);
            Assert.That(pipeline3.AccrueOfflineEarnings(60.0).OfferId, Is.EqualTo("offline-2"),
                "The saved ledger must advance past both the settled and the claimed identifiers.");
            manager3.Dispose();
        }

        [Test]
        public void SaveManager_PersistsPendingLedger_MergesTheRemainingAbsenceAndKeepsSingleIdentity()
        {
            var fake = new FakePlatformService();
            long now = ClockStart;
            var pipeline = PipelineTestBed.Create(BigDouble.FromLong(1000), new FixedRandomSource(0.5));
            var manager = new SaveManager(pipeline, fake, PipelineTestBed.Presentation, () => now);
            manager.Start();
            now += 3600L;
            OfflineEarningsOffer first = pipeline.AccrueOfflineEarnings(3600.0);
            Assert.That(first, Is.Not.Null);
            Assert.That(manager.IsDirty, Is.False, "The first persistent event writes immediately.");
            string payload = fake.Store[manager.SaveKey];
            Assert.That(payload, Does.Contain("\"pending\":{"));
            Assert.That(payload, Does.Contain("\"offerId\":\"offline-1\""));
            manager.Dispose();

            now += 900L;
            var nextFake = new FakePlatformService();
            nextFake.Store[manager.SaveKey] = payload;
            var pipeline2 = PipelineTestBed.Create(BigDouble.FromLong(1000), new FixedRandomSource(0.5));
            var manager2 = new SaveManager(pipeline2, nextFake, PipelineTestBed.Presentation, () => now);
            manager2.Start();
            Assert.That(pipeline2.PendingOfflineOffer, Is.Not.Null);
            Assert.That(pipeline2.PendingOfflineOffer.OfferId, Is.EqualTo("offline-1"));
            Assert.That(pipeline2.PendingOfflineOffer.AccruedSeconds, Is.EqualTo(4500.0));
            Assert.That(PipelineTestBed.Finite(pipeline2.Economy.Cash), Is.EqualTo(1000.0));
            Assert.That(pipeline2.PendingOfflineOffer.RewardedMultiplier, Is.EqualTo(2.0));
            Assert.That(manager2.IsDirty, Is.True, "The newly accrued remainder has not yet been written.");
            manager2.Dispose();
        }

        [Test]
        public void SaveManager_EventSaveIsImmediateThenThrottled_AutoSaveIsCadencedAndHideFlushes()
        {
            var fake = new FakePlatformService();
            long now = ClockStart;
            var pipeline = PipelineTestBed.Create(BigDouble.FromLong(1000), new FixedRandomSource(0.5));
            var manager = new SaveManager(pipeline, fake, PipelineTestBed.Presentation, () => now);
            manager.Start();
            manager.Tick(30.0);
            Assert.That(manager.SaveCount, Is.Zero, "Clean state does not allocate writes on the autosave interval.");

            Assert.That(pipeline.TryUpgradeRocketModule(RocketModuleKind.Engine), Is.True);
            Assert.That(manager.SaveCount, Is.EqualTo(1));
            Assert.That(manager.IsDirty, Is.False);
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(880.0).Within(1e-8));
            Assert.That(pipeline.TryUpgradeRocketModule(RocketModuleKind.Tank), Is.True);
            Assert.That(manager.SaveCount, Is.EqualTo(1), "The second event is coalesced inside the throttle window.");
            Assert.That(manager.IsDirty, Is.True);
            manager.Tick(1.0);
            Assert.That(manager.SaveCount, Is.EqualTo(1));
            manager.Tick(1.0);
            Assert.That(manager.SaveCount, Is.EqualTo(2));
            Assert.That(manager.IsDirty, Is.False);
            manager.Tick(30.0);
            Assert.That(manager.SaveCount, Is.EqualTo(2));

            Assert.That(pipeline.TryUpgradeRocketModule(RocketModuleKind.Fairing), Is.True);
            Assert.That(manager.SaveCount, Is.EqualTo(3));
            now += 120L;
            manager.OnApplicationHidden();
            Assert.That(manager.SaveCount, Is.EqualTo(4));
            Assert.That(manager.LastSavedUnixSec, Is.EqualTo(now));
            Assert.That(manager.PendingOffer, Is.Null, "Foreground time is not banked as absence.");
            manager.OnApplicationShown();
            Assert.That(manager.PendingOffer, Is.Null);
            manager.Dispose();
        }

        [Test]
        public void SaveManager_FailedWritesStayDirty_RetryWithoutLosingProgress_AndReportError()
        {
            var fake = new FakePlatformService();
            long now = ClockStart;
            var pipeline = PipelineTestBed.Create(BigDouble.FromLong(1000), new FixedRandomSource(0.5));
            var manager = new SaveManager(pipeline, fake, PipelineTestBed.Presentation, () => now);
            manager.Start();
            fake.FailWrites = true;
            Assert.That(pipeline.TryUpgradeRocketModule(RocketModuleKind.Engine), Is.True);
            Assert.That(manager.SaveCount, Is.Zero);
            Assert.That(manager.IsDirty, Is.True);
            Assert.That(manager.LastSaveError, Does.Contain("simulated storage failure"));
            Assert.That(manager.LastSavedUnixSec, Is.EqualTo(ClockStart));
            fake.FailWrites = false;
            manager.Tick(2.0);
            Assert.That(manager.SaveCount, Is.EqualTo(1));
            Assert.That(manager.IsDirty, Is.False);
            Assert.That(manager.LastSaveError, Is.Null);
            SaveData written = SaveSerializer.Deserialize(fake.Store[manager.SaveKey]);
            Assert.That(written.Modules.Engine, Is.EqualTo(2.0));
            Assert.That(written.Economy.CashMantissa, Is.EqualTo(pipeline.Economy.Cash.Mantissa));
            Assert.That(written.Economy.CashExponent, Is.EqualTo(pipeline.Economy.Cash.Exponent));
            manager.Dispose();
        }

        [Test]
        public void SaveManager_RewardedCallbackGrantsExactlyOnce_DeclineKeepsOffer_DuplicateCallbacksAreIgnored()
        {
            var fake = new FakePlatformService();
            long now = ClockStart;
            var pipeline = PipelineTestBed.Create(BigDouble.FromLong(1000), new FixedRandomSource(0.5));
            var manager = new SaveManager(pipeline, fake, PipelineTestBed.Presentation, () => now);
            manager.Start();
            now += 3600L;
            OfflineEarningsOffer offer = pipeline.AccrueOfflineEarnings(3600.0);
            double before = PipelineTestBed.Finite(pipeline.Economy.Cash);
            Assert.That(manager.RequestRewardedOffline(), Is.True);
            Assert.That(manager.OfflineState, Is.EqualTo(OfflineRewardState.Loading));
            Assert.That(fake.RewardedRequestCount, Is.EqualTo(1));
            Assert.That(fake.LastPlacementId, Is.EqualTo("offline_earnings_x2"));
            Assert.That(manager.RequestRewardedOffline(), Is.False, "Double tap cannot open a second ad.");
            Assert.That(fake.RewardedRequestCount, Is.EqualTo(1));
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(before));

            fake.CompleteReward(false);
            Assert.That(manager.OfflineState, Is.EqualTo(OfflineRewardState.Declined));
            Assert.That(manager.PendingOffer, Is.SameAs(offer));
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(before));

            Assert.That(manager.RequestRewardedOffline(), Is.True);
            Assert.That(fake.RewardedRequestCount, Is.EqualTo(2));
            Action<RewardedAdResult> completed = fake.LastStructuredRewardCallback;
            fake.CompleteReward(true);
            Assert.That(manager.OfflineState, Is.EqualTo(OfflineRewardState.Claimed));
            Assert.That(manager.PendingOffer, Is.Null);
            Assert.That(manager.LastSettlement.WasRewarded, Is.True);
            Assert.That(manager.LastSettlement.OfferId, Is.EqualTo("offline-1"));
            double rewarded = PipelineTestBed.Finite(offer.RewardedCash);
            Assert.That(rewarded, Is.EqualTo(PipelineTestBed.Finite(offer.BaseCash) * 2.0).Within(1e-8));
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(before + rewarded).Within(1e-8));
            completed(RewardedAdResult.Completed);
            completed(RewardedAdResult.Cancelled);
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(before + rewarded).Within(1e-8),
                "Repeated host callbacks must not pay the same offer again.");
            Assert.That(manager.RequestRewardedOffline(), Is.False);
            Assert.That(manager.ClaimOfflineDirect(), Is.False);
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(before + rewarded).Within(1e-8));
            manager.Dispose();
        }

        [Test]
        public void SaveManager_PlatformAdFailureLeavesOfferClaimableDirectly()
        {
            var fake = new FakePlatformService();
            long now = ClockStart;
            var pipeline = PipelineTestBed.Create(BigDouble.FromLong(1000), new FixedRandomSource(0.5));
            var manager = new SaveManager(pipeline, fake, PipelineTestBed.Presentation, () => now);
            manager.Start();
            now += 3600L;
            OfflineEarningsOffer offer = pipeline.AccrueOfflineEarnings(3600.0);
            fake.FailAds = true;
            Assert.That(manager.RequestRewardedOffline(), Is.False);
            Assert.That(manager.OfflineState, Is.EqualTo(OfflineRewardState.PlatformError));
            Assert.That(manager.IsRewardedRequestPending, Is.False);
            Assert.That(manager.PendingOffer, Is.SameAs(offer));
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(1000.0));
            Assert.That(manager.ClaimOfflineDirect(), Is.True);
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(1000.0 + PipelineTestBed.Finite(offer.BaseCash)).Within(1e-8));
            manager.Dispose();
        }

        [Test]
        public void SaveManager_RejectedPayloadIsQuarantinedAndStartsClean_ThenSubsequentSaveIsValid()
        {
            var fake = new FakePlatformService();
            const string damaged = "{\"schemaVersion\":1,\"broken\":";
            fake.Store["starbase.progression.v1"] = damaged;
            var pipeline = PipelineTestBed.Create(BigDouble.FromLong(1000), new FixedRandomSource(0.5));
            var manager = new SaveManager(pipeline, fake, PipelineTestBed.Presentation, () => ClockStart);
            Assert.DoesNotThrow((TestDelegate)(() => manager.Start()));
            Assert.That(manager.LastLoadError, Does.StartWith("Save rejected:"));
            Assert.That(fake.Store["starbase.progression.v1.rejected"], Is.EqualTo(damaged));
            Assert.That(PipelineTestBed.Finite(pipeline.Economy.Cash), Is.EqualTo(1000.0));
            Assert.That(pipeline.PendingOfflineOffer, Is.Null);
            Assert.That(manager.SaveNow(), Is.True);
            Assert.DoesNotThrow((TestDelegate)(() => SaveSerializer.Deserialize(fake.Store["starbase.progression.v1"])));
            manager.Dispose();
        }

        [Test]
        public void Restore_FreshOrchestratorValidatesSelectedGenerationAgainstSnapshotMilestones()
        {
            var source = PipelineTestBed.Create(BigDouble.FromLong(50000), new FixedRandomSource(0.5));
            Assert.That(source.UnlockMilestone("ms_karman"), Is.True);
            Assert.That(source.TrySelectRocket(2), Is.True);
            SaveData snapshot = source.ExportSaveSnapshot(ClockStart);

            var replica = PipelineTestBed.Create(BigDouble.FromLong(1000), new FixedRandomSource(0.5));
            Assert.That(replica.Milestones.IsUnlocked("ms_karman"), Is.False);
            Assert.DoesNotThrow((TestDelegate)(() => replica.RestoreSaveSnapshot(snapshot)));
            Assert.That(replica.ActiveRocket.Tier, Is.EqualTo(2));
            Assert.That(replica.Milestones.IsUnlocked("ms_karman"), Is.True);

            SaveData tampered = source.ExportSaveSnapshot(ClockStart);
            tampered.Milestones.UnlockedMilestoneIds.Remove("ms_karman");
            var victim = PipelineTestBed.Create(BigDouble.FromLong(1000), new FixedRandomSource(0.5));
            Assert.Throws<SaveFormatException>((TestDelegate)(() => victim.RestoreSaveSnapshot(tampered)));
            Assert.That(victim.ActiveRocket.Tier, Is.EqualTo(1));
            Assert.That(victim.Milestones.IsUnlocked("ms_karman"), Is.False);
        }

        [Test]
        public void SaveFormat_LegacyV0MigratesWithoutWindfall_FutureVersionAndTruncatedJsonFailExplicitly()
        {
            var pipeline = PipelineTestBed.Create(BigDouble.FromLong(1000), new FixedRandomSource(0.5));
            string json = SaveSerializer.Serialize(pipeline.ExportSaveSnapshot(ClockStart));
            string current = "\"schemaVersion\":" + SaveMigrationPipeline.CurrentVersion.ToString();
            string legacy = json.Replace(current, "\"schemaVersion\":0");
            int offlineIndex = legacy.IndexOf(",\"offline\":", StringComparison.Ordinal);
            Assert.That(offlineIndex, Is.GreaterThan(0));
            legacy = legacy.Substring(0, offlineIndex) + "}";
            SaveData migrated = SaveSerializer.Deserialize(legacy);
            Assert.That(migrated.SchemaVersion, Is.EqualTo(SaveMigrationPipeline.CurrentVersion));
            Assert.That(migrated.Offline, Is.Not.Null);
            Assert.That(migrated.Offline.Pending, Is.Null);
            Assert.That(migrated.Offline.NextOfferSequence, Is.EqualTo(1L));
            Assert.That(migrated.LastSavedUnixSec, Is.EqualTo(ClockStart));
            Assert.That(migrated.Economy.CashMantissa, Is.EqualTo(pipeline.Economy.Cash.Mantissa));
            Assert.That(migrated.Economy.CashExponent, Is.EqualTo(pipeline.Economy.Cash.Exponent));
            string future = json.Replace(current, "\"schemaVersion\":" + (SaveMigrationPipeline.CurrentVersion + 1).ToString());
            Assert.Throws<SaveFormatException>((TestDelegate)(() => SaveSerializer.Deserialize(future)));
            Assert.Throws<SaveFormatException>((TestDelegate)(() => SaveSerializer.Deserialize(json.Substring(0, json.Length / 2))));
            Assert.Throws<SaveFormatException>((TestDelegate)(() => SaveSerializer.Deserialize("{}")));
        }

        [Test]
        public void OfflineTelemetry_UsesFixedBuffersConfiguredPercentagesAndExplicitAdStates()
        {
            var buffer = new FixedTextBuffer(128);
            OfflineEarningsTelemetry.WriteDuration(ref buffer, 3661.9);
            Assert.That(buffer.ToString(), Is.EqualTo("TIME AWAY  01:01:01  //  OFFLINE PRODUCTION"));
            OfflineEarningsTelemetry.WriteDuration(ref buffer, double.NaN);
            Assert.That(buffer.ToString(), Is.EqualTo("TIME AWAY  00:00:00  //  OFFLINE PRODUCTION"));
            OfflineEarningsTelemetry.WriteDuration(ref buffer, 999999.0);
            Assert.That(buffer.ToString(), Is.EqualTo("TIME AWAY  99:59:59  //  OFFLINE PRODUCTION"));
            BigDouble direct = BigDouble.FromLong(100);
            BigDouble rewarded = BigDouble.FromLong(200);
            OfflineEarningsTelemetry.WriteBaseAmount(ref buffer, direct);
            Assert.That(buffer.ToString(), Is.EqualTo("BASE  $100.00  //  +0.00 RP  //  +0.00 REP"));
            OfflineEarningsTelemetry.WriteRewardedAmount(ref buffer, 2.0, rewarded);
            Assert.That(buffer.ToString(), Is.EqualTo("FULL x2.00  $200.00  //  +0.00 RP  //  +0.00 REP"));
            OfflineEarningsTelemetry.WriteDirectButton(ref buffer, 0.6, direct);
            Assert.That(buffer.ToString(), Is.EqualTo("CLAIM DIRECT  60%  +$100.00 // +0.00 RP // +0.00 REP"));
            OfflineEarningsTelemetry.WriteRewardedButton(ref buffer, 2.0, rewarded);
            Assert.That(buffer.ToString(), Is.EqualTo("WATCH AD  x2  +$200.00 // +0.00 RP // +0.00 REP"));
            OfflineEarningsTelemetry.WriteBaseAmount(ref buffer, direct, 12.5, 0.25);
            Assert.That(buffer.ToString(), Is.EqualTo("BASE  $100.00  //  +12.50 RP  //  +0.25 REP"));
            OfflineEarningsTelemetry.WriteRewardedAmount(ref buffer, 2.0, rewarded, 25.0, 0.5);
            Assert.That(buffer.ToString(), Is.EqualTo("FULL x2.00  $200.00  //  +25.00 RP  //  +0.50 REP"));
            OfflineEarningsTelemetry.WriteDirectButton(ref buffer, 0.6, direct, 12.5, 0.25);
            Assert.That(buffer.ToString(), Is.EqualTo("CLAIM DIRECT  60%  +$100.00 // +12.50 RP // +0.25 REP"));
            OfflineEarningsTelemetry.WriteRewardedButton(ref buffer, 2.0, rewarded, 25.0, 0.5);
            Assert.That(buffer.ToString(), Is.EqualTo("WATCH AD  x2  +$200.00 // +25.00 RP // +0.50 REP"));
            Assert.That(OfflineEarningsTelemetry.StatusLabel(OfflineRewardState.Loading), Is.EqualTo("OPENING REWARDED VIDEO..."));
            Assert.That(OfflineEarningsTelemetry.StatusLabel(OfflineRewardState.Declined), Does.Contain("DIRECT CLAIM IS STILL AVAILABLE"));
            Assert.That(OfflineEarningsTelemetry.StatusLabel(OfflineRewardState.PlatformError), Does.Contain("DIRECT CLAIM IS STILL AVAILABLE"));
            Assert.That(OfflineEarningsTelemetry.StatusLabel(OfflineRewardState.Expired), Does.Contain("OFFER EXPIRED"));
            Assert.That(OfflineEarningsTelemetry.StatusLabel(OfflineRewardState.Claimed), Is.EqualTo("REWARD DELIVERED"));
            Assert.That(buffer.Length, Is.LessThanOrEqualTo(buffer.Raw.Length));
        }

        private sealed class FakePlatformService : IPlatformService
        {
            public readonly Dictionary<string, string> Store = new Dictionary<string, string>();
            public bool FailWrites;
            public bool FailAds;
            public int RewardedRequestCount;
            public string LastPlacementId = "";
            public Action<bool> LastRewardCallback;
            public Action<RewardedAdResult> LastStructuredRewardCallback;
            public RewardedAdResult ScriptedOutcome = RewardedAdResult.Completed;
            public bool DeferRewards = true;
            public string LastShareTitle = "";
            public string LastShareImageUrl = "";
            public string LastShareQuery = "";
            public int HapticCount;
            public LaunchAttribution Attribution = LaunchAttribution.Empty;
            public ICloudSaveProvider CloudProvider;

            public void Initialize(Action onReady) { if (onReady != null) { onReady(); } }
            public void SaveString(string key, string value)
            {
                if (FailWrites) { throw new InvalidOperationException("simulated storage failure"); }
                Store[key] = value;
            }
            public string LoadString(string key, string defaultValue = "")
            {
                string value;
                return Store.TryGetValue(key, out value) ? value : defaultValue;
            }
            public void ShowRewardedVideoAd(string placementId, Action<bool> onComplete)
            {
                RewardedRequestCount++;
                LastPlacementId = placementId;
                if (FailAds) { throw new InvalidOperationException("simulated ad service offline"); }
                LastRewardCallback = onComplete;
            }
            public void CompleteReward(bool granted)
            {
                Action<bool> callback = LastRewardCallback;
                LastRewardCallback = null;
                if (callback != null) { callback(granted); }
                Action<RewardedAdResult> structured = LastStructuredRewardCallback;
                LastStructuredRewardCallback = null;
                if (structured != null) { structured(granted ? RewardedAdResult.Completed : RewardedAdResult.Cancelled); }
            }
            public void CompleteStructured(RewardedAdResult outcome)
            {
                Action<RewardedAdResult> structured = LastStructuredRewardCallback;
                LastStructuredRewardCallback = null;
                if (structured != null) { structured(outcome); }
            }
            public void RequestRewardedAd(string placementKey, Action<RewardedAdResult> onComplete)
            {
                RewardedRequestCount++;
                LastPlacementId = placementKey;
                if (FailAds) { onComplete?.Invoke(RewardedAdResult.LoadFailed); return; }
                if (LastStructuredRewardCallback != null && DeferRewards) { onComplete?.Invoke(RewardedAdResult.Busy); return; }
                LastStructuredRewardCallback = onComplete;
                if (!DeferRewards)
                {
                    Action<RewardedAdResult> pending = LastStructuredRewardCallback;
                    LastStructuredRewardCallback = null;
                    pending(ScriptedOutcome);
                }
            }
            public void ShareAppMessage(string title, string imageUrl, string query)
            {
                LastShareTitle = title; LastShareImageUrl = imageUrl; LastShareQuery = query;
            }
            public LaunchAttribution ReadLaunchAttribution() { return Attribution ?? LaunchAttribution.Empty; }
            public ICloudSaveProvider CloudSave { get { return CloudProvider; } }
            public void ShareGame(string title, string imageUrl, string query = "") { }
            public void VibrateShort(HapticStyle style) { HapticCount++; }
            public void TriggerGC() { }
            public event Action OnAppHide;
            public event Action OnAppShow;
            public void RaiseHide() { Action handler = OnAppHide; if (handler != null) { handler(); } }
            public void RaiseShow() { Action handler = OnAppShow; if (handler != null) { handler(); } }
        }
    }
}
