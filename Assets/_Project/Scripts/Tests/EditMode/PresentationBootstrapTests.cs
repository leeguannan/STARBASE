using System;
using System.IO;
using NUnit.Framework;
using Starbase.Data.Configuration;
using Starbase.Presentation.Boot;
using Starbase.Presentation.Pooling;
using Starbase.Presentation.Telemetry;
using Starbase.Simulation.Pipeline;

namespace Starbase.Tests.EditMode
{
    [TestFixture]
    public sealed class PresentationBootstrapTests
    {
        private static T Throws<T>(Action action) where T : Exception
        {
            return Assert.Throws<T>((TestDelegate)(() => { action(); }));
        }

        private static string ConfigDirectory()
        {
            DirectoryInfo directory = new DirectoryInfo(TestContext.CurrentContext.TestDirectory);
            while (directory != null && !Directory.Exists(Path.Combine(directory.FullName, Path.Combine("Assets", "_Project", "Configs"))))
            { directory = directory.Parent; }
            Assert.That(directory, Is.Not.Null, "Could not locate Assets/_Project/Configs.");
            return Path.Combine(directory.FullName, Path.Combine("Assets", "_Project", "Configs"));
        }

        private static string Read(string fileName)
        {
            return File.ReadAllText(Path.Combine(ConfigDirectory(), fileName));
        }

        private static GameConfigDocuments Documents()
        {
            return new GameConfigDocuments(Read("rockets.json"), Read("facilities.json"), Read("milestones.json"), Read("pipeline.json"), Read("presentation.json"));
        }

        [Test]
        public void PresentationRules_LoadArtDirectionFromJson()
        {
            PresentationRules rules = ConfigLoader.LoadPresentationRules(Read("presentation.json"));
            Assert.That(rules.Runtime.StartingFunds, Is.EqualTo(120L));
            Assert.That(rules.Runtime.StartRocketTier, Is.EqualTo(1));
            Assert.That(rules.Runtime.AutoUnlockMilestoneId, Is.EqualTo(""));
            Assert.That(rules.Layout.Vab.X, Is.LessThan(rules.Layout.Pad.X));
            Assert.That(rules.Layout.Pad.X, Is.LessThan(rules.Layout.Recovery.X));
            Assert.That(rules.DirectionalLightIntensity, Is.EqualTo(1.15).Within(0.0001));
            Assert.That(rules.Timing.LandingFlameCutoffProgress, Is.EqualTo(0.88).Within(0.0001));
            Assert.That(rules.Pools.PopupCount, Is.GreaterThan(0));
            Assert.That(rules.Palette.HudPanel, Does.StartWith("#"));
            Assert.That(rules.Palette.FlameOuter, Does.StartWith("#"));
        }

        [Test]
        public void BootFactory_ComposesConfiguredEconomyAndRecoveryState()
        {
            PresentationRules presentation;
            PipelineOrchestrator orchestrator = GameBootFactory.CreateOrchestrator(Documents(), out presentation);
            Assert.That(orchestrator, Is.Not.Null);
            Assert.That(orchestrator.Economy.Cash.Equals(Data.BigDouble.FromLong(120)), Is.True);
            Assert.That(orchestrator.Economy.Science, Is.EqualTo(0.0).Within(0.0001));
            Assert.That(orchestrator.Economy.MilestoneMultiplier, Is.EqualTo(1.0).Within(0.0001));
            Assert.That(orchestrator.ActiveRocket.Tier, Is.EqualTo(1));
            Assert.That(orchestrator.Recovery.IsUnlocked, Is.False);
            Assert.That(orchestrator.Starport.IsBuilt(Starbase.Simulation.Starport.StarportFacilityKind.LaunchPad), Is.True);
            Assert.That(orchestrator.Starport.BuiltCount, Is.EqualTo(1));
            Assert.That(orchestrator.Vab.SpeedLevel, Is.EqualTo(1));
        }

        [Test]
        public void BootFactory_RejectsUnknownStartupMilestone()
        {
            string presentation = Read("presentation.json").Replace("\"autoUnlockMilestoneId\": \"\"", "\"autoUnlockMilestoneId\": \"missing_milestone\"");
            GameConfigDocuments documents = new GameConfigDocuments(Read("rockets.json"), Read("facilities.json"), Read("milestones.json"), Read("pipeline.json"), presentation);
            PresentationRules ignored;
            Throws<ConfigException>(() => GameBootFactory.CreateOrchestrator(documents, out ignored));
        }

        [Test]
        public void Telemetry_DirtyFlagCollapsesUnchangedFramesAndPublishesIncome()
        {
            PresentationRules presentation;
            PipelineOrchestrator orchestrator = GameBootFactory.CreateOrchestrator(Documents(), out presentation);
            TelemetryViewModel telemetry = new TelemetryViewModel();
            Assert.That(telemetry.IsDirty, Is.True);
            Assert.That(telemetry.BottleneckText, Is.EqualTo("BALANCED / 1.10x"));
            Assert.That(telemetry.Refresh(orchestrator), Is.True);
            telemetry.MarkApplied();
            int revision = telemetry.Revision;
            Assert.That(telemetry.IsDirty, Is.False);
            Assert.That(telemetry.FundsText, Is.EqualTo("$120.00"));
            Assert.That(telemetry.BottleneckText, Is.EqualTo(TelemetryViewModel.BottleneckLabel(orchestrator.CurrentBottleneck)));
            Assert.That(telemetry.Refresh(orchestrator), Is.False);
            Assert.That(telemetry.Revision, Is.EqualTo(revision));
            Assert.That(telemetry.IsDirty, Is.False);
            orchestrator.Economy.Credit(Starbase.Data.BigDouble.FromLong(250));
            Assert.That(telemetry.Refresh(orchestrator), Is.True);
            Assert.That(telemetry.Revision, Is.EqualTo(revision + 1));
            Assert.That(telemetry.IsDirty, Is.True);
            Assert.That(telemetry.FundsText, Is.Not.EqualTo("$1.00K"));
        }

        [Test]
        public void ObjectPool_PrewarmsReusesAndIsExhaustionSafe()
        {
            int created = 0;
            int released = 0;
            ObjectPool<object> pool = new ObjectPool<object>(3, () => { created++; return new object(); }, null, item => released++);
            Assert.That(created, Is.EqualTo(3));
            Assert.That(released, Is.EqualTo(3));
            object first = pool.Acquire();
            object second = pool.Acquire();
            object third = pool.Acquire();
            Assert.That(pool.Acquire(), Is.Null);
            Assert.That(pool.AvailableCount, Is.Zero);
            Assert.That(pool.ActiveCount, Is.EqualTo(3));
            Assert.That(created, Is.EqualTo(3));
            Assert.That(pool.Release(second), Is.True);
            Assert.That(pool.Release(second), Is.False);
            Assert.That(pool.Acquire(), Is.SameAs(second));
            Assert.That(created, Is.EqualTo(3));
            Assert.That(pool.Release(first) && pool.Release(second) && pool.Release(third), Is.True);
            Assert.That(pool.ActiveCount, Is.Zero);
            Assert.That(pool.AvailableCount, Is.EqualTo(3));
        }

        [Test]
        public void ObjectPool_RejectsForeignItemsAndInvalidRequests()
        {
            Throws<ArgumentOutOfRangeException>(() => new ObjectPool<object>(0, () => new object()));
            Throws<ArgumentNullException>(() => new ObjectPool<object>(1, null));
            ObjectPool<object> pool = new ObjectPool<object>(1, () => new object());
            Assert.That(pool.Release(new object()), Is.False);
            Throws<ArgumentOutOfRangeException>(() => pool.GetAt(1));
            Throws<ArgumentOutOfRangeException>(() => pool.GetAt(-1));
            Assert.That(pool.IsInUse(-1), Is.False);
            Assert.That(pool.IsInUse(1), Is.False);
        }
    }
}
