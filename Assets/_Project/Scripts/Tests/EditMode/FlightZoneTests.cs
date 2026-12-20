using System;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Gameplay;
using Starbase.Platform;
using Starbase.Presentation.Boot;
using Starbase.Presentation.Telemetry;
using Starbase.Simulation.Pipeline;

namespace Starbase.Tests.EditMode
{
    [TestFixture]
    public sealed class FlightZoneTests
    {
        private const double Epsilon = 1e-9;

        private static string Read(string name)
        {
            DirectoryInfo directory = new DirectoryInfo(TestContext.CurrentContext.TestDirectory);
            while (directory != null && !Directory.Exists(Path.Combine(directory.FullName, Path.Combine("Assets", "_Project", "Configs"))))
            { directory = directory.Parent; }
            Assert.That(directory, Is.Not.Null);
            return File.ReadAllText(Path.Combine(directory.FullName, Path.Combine("Assets", "_Project", "Configs", name)));
        }

        private static GameConfigDocuments Documents()
        {
            return new GameConfigDocuments(Read("rockets.json"), Read("facilities.json"), Read("milestones.json"), Read("pipeline.json"), Read("presentation.json"));
        }

        private static PresentationRules Rules() { return ConfigLoader.LoadPresentationRules(Read("presentation.json")); }

        private static void Advance(ZoneCameraDirector director, double seconds)
        {
            const double frame = 0.01;
            int frames = (int)Math.Ceiling(seconds / frame);
            for (int i = 0; i < frames; i++) { director.Tick(frame); }
            if (frames == 0) { director.Tick(seconds); }
        }

        [Test]
        public void FlightZoneRules_AreExternallyAuthoredAndRejectUnsafeAnchors()
        {
            PresentationRules rules = Rules();
            Assert.That(rules.FlightZone.Origin.Y, Is.EqualTo(1000.0).Within(Epsilon));
            Assert.That(rules.FlightZone.AltitudeStopsKm, Is.EqualTo(new double[] { 0.0, 50.0, 100.0, 400.0 }));
            string broken = Read("presentation.json").Replace("[0.0, 50.0, 100.0, 400.0]", "[0.0, 100.0, 100.0, 400.0]");
            Assert.Throws<ConfigException>((TestDelegate)(() => ConfigLoader.LoadPresentationRules(broken)));
            string missing = Read("presentation.json").Replace("\"flightZone\"", "\"flightZoneRemoved\"");
            Assert.Throws<ConfigException>((TestDelegate)(() => ConfigLoader.LoadPresentationRules(missing)));
        }

        [Test]
        public void Normalization_UsesFourEvenAltitudeBands_WithEndpointClamp()
        {
            double[] stops = Rules().FlightZone.AltitudeStopsKm;
            Assert.That(ZoneCameraDirector.NormalizeAltitude(0.0, stops), Is.EqualTo(0.0).Within(Epsilon));
            Assert.That(ZoneCameraDirector.NormalizeAltitude(-12.0, stops), Is.EqualTo(0.0).Within(Epsilon));
            Assert.That(ZoneCameraDirector.NormalizeAltitude(25.0, stops), Is.EqualTo(1.0 / 6.0).Within(Epsilon));
            Assert.That(ZoneCameraDirector.NormalizeAltitude(50.0, stops), Is.EqualTo(1.0 / 3.0).Within(Epsilon));
            Assert.That(ZoneCameraDirector.NormalizeAltitude(75.0, stops), Is.EqualTo(0.5).Within(Epsilon));
            Assert.That(ZoneCameraDirector.NormalizeAltitude(100.0, stops), Is.EqualTo(2.0 / 3.0).Within(Epsilon));
            Assert.That(ZoneCameraDirector.NormalizeAltitude(400.0, stops), Is.EqualTo(1.0).Within(Epsilon));
            Assert.That(ZoneCameraDirector.NormalizeAltitude(9999.0, stops), Is.EqualTo(1.0).Within(Epsilon));
            Assert.Throws<ArgumentOutOfRangeException>((TestDelegate)(() => ZoneCameraDirector.NormalizeAltitude(double.NaN, stops)));
            Assert.Throws<ArgumentException>((TestDelegate)(() => ZoneCameraDirector.NormalizeAltitude(1.0, new[] { 0.0, 50.0, 50.0 })));
        }

        [Test]
        public void BaseStartup_MatchesAuthoredCameraExactly_WithoutShakeOrBackdrop()
        {
            PresentationRules rules = Rules();
            ZoneCameraDirector director = new ZoneCameraDirector(rules);
            ZoneCameraPose pose = director.CurrentPose;
            PresentationCameraConfig b = rules.Layout.Camera;
            Assert.That(pose.X, Is.EqualTo(b.X).Within(Epsilon));
            Assert.That(pose.Y, Is.EqualTo(b.Y).Within(Epsilon));
            Assert.That(pose.Z, Is.EqualTo(b.Z).Within(Epsilon));
            Assert.That(pose.TiltDeg, Is.EqualTo(b.TiltDeg).Within(Epsilon));
            Assert.That(pose.OrthographicSize, Is.EqualTo(b.OrthographicSize).Within(Epsilon));
            Assert.That(director.IsAtBase, Is.True);
            Assert.That(director.IsBaseStageVisible, Is.True);
            Assert.That(director.IsFlightBackdropVisible, Is.False);
            Advance(director, 0.2);
            Assert.That(director.CurrentPose.Y, Is.EqualTo(b.Y).Within(Epsilon), "Base does not inherit flight shake.");
        }

        [Test]
        public void RequestFlight_InterpolatesSmoothly_ThenSettlesAtIndependentCoordinates()
        {
            PresentationRules rules = Rules();
            PresentationFlightZoneConfig z = rules.FlightZone;
            PresentationCameraConfig b = rules.Layout.Camera;
            ZoneCameraDirector director = new ZoneCameraDirector(rules);
            Assert.That(director.RequestZone(StageZone.Flight), Is.True);
            director.Tick(z.TransitionDurationSec * 0.5);
            Assert.That(director.IsTransitioning, Is.True);
            Assert.That(director.TransitionProgress, Is.EqualTo(0.5).Within(1e-7));
            Assert.That(director.EasedProgress, Is.EqualTo(0.5).Within(1e-7));
            ZoneCameraPose mid = director.CurrentPose;
            Assert.That(mid.Z, Is.EqualTo((b.Z + z.Origin.Z + z.Camera.Z) * 0.5).Within(1e-7));
            Assert.That(mid.OrthographicSize, Is.EqualTo((b.OrthographicSize + z.Camera.OrthographicSize) * 0.5).Within(1e-7));
            Assert.That(mid.X, Is.EqualTo((b.X + z.Origin.X + z.Camera.X) * 0.5).Within(z.ShakeAmplitude + 1e-7));
            Assert.That(director.IsFlightBackdropVisible, Is.True);
            Assert.That(director.IsBaseStageVisible, Is.False);
            Advance(director, z.TransitionDurationSec);
            Assert.That(director.IsAtFlight, Is.True);
            Assert.That(director.IsTransitioning, Is.False);
            ZoneCameraPose end = director.CurrentPose;
            Assert.That(end.Z, Is.EqualTo(z.Origin.Z + z.Camera.Z).Within(Epsilon));
            Assert.That(end.TiltDeg, Is.EqualTo(z.Camera.TiltDeg).Within(Epsilon));
            Assert.That(end.OrthographicSize, Is.EqualTo(z.Camera.OrthographicSize).Within(Epsilon));
            Assert.That(end.Y, Is.EqualTo(z.Origin.Y + z.Camera.Y).Within(z.ShakeAmplitude * 1.6));
            Assert.That(rules.Layout.Vab.Y, Is.LessThan(z.Origin.Y), "The persisted base coordinates are untouched by the flight space.");
        }

        [Test]
        public void CommandDebounce_RejectsBounceButAcceptsIntentAfterCooldown()
        {
            PresentationRules rules = Rules();
            ZoneCameraDirector director = new ZoneCameraDirector(rules);
            Assert.That(director.Toggle(), Is.True);
            Assert.That(director.TargetZone, Is.EqualTo(StageZone.Flight));
            director.Tick(0.05);
            Assert.That(director.Toggle(), Is.False, "A rapid second press cannot bounce the camera.");
            Assert.That(director.TargetZone, Is.EqualTo(StageZone.Flight));
            Assert.That(director.RequestZone(StageZone.Flight), Is.False);
            Advance(director, rules.FlightZone.CommandDebounceSec);
            Assert.That(director.CommandCooldownSec, Is.EqualTo(0.0).Within(Epsilon));
            Assert.That(director.Toggle(), Is.True);
            Assert.That(director.TargetZone, Is.EqualTo(StageZone.Base));
            Advance(director, rules.FlightZone.TransitionDurationSec + 0.05);
            Assert.That(director.IsAtBase, Is.True);
            Assert.That(director.IsFlightBackdropVisible, Is.False);
        }

        [Test]
        public void AltitudeFollower_TracksNormalizedHeightWithBoundedMicroShake()
        {
            PresentationRules rules = Rules();
            PresentationFlightZoneConfig z = rules.FlightZone;
            ZoneCameraDirector director = new ZoneCameraDirector(rules);
            director.RequestZone(StageZone.Flight);
            Advance(director, z.TransitionDurationSec + 0.1);
            Assert.That(director.SetAltitudeKm(100.0), Is.True);
            Assert.That(director.AltitudeNormalized, Is.EqualTo(2.0 / 3.0).Within(Epsilon));
            Assert.That(director.SetAltitudeKm(100.0), Is.False);
            director.Tick(0.05);
            Assert.That(director.SmoothedAltitudeNormalized, Is.GreaterThan(0.0).And.LessThan(2.0 / 3.0));
            double previous = director.VehicleOffsetY;
            Advance(director, 2.0);
            Assert.That(director.SmoothedAltitudeNormalized, Is.EqualTo(2.0 / 3.0).Within(1e-6));
            Assert.That(director.VehicleOffsetY, Is.EqualTo(z.AltitudeFollowTravel * 2.0 / 3.0).Within(1e-4));
            Assert.That(director.VehicleOffsetY, Is.GreaterThan(previous));
            double centreY = z.Origin.Y + z.Camera.Y + director.VehicleOffsetY;
            for (int i = 0; i < 120; i++)
            {
                director.Tick(0.013);
                ZoneCameraPose pose = director.CurrentPose;
                Assert.That(Math.Abs(pose.X - (z.Origin.X + z.Camera.X)), Is.LessThanOrEqualTo(z.ShakeAmplitude * 1.22 + 1e-9));
                Assert.That(Math.Abs(pose.Y - centreY), Is.LessThanOrEqualTo(z.ShakeAmplitude * 1.22 + 1e-9));
            }
            Assert.That(director.SetAltitudeKm(400.0), Is.True);
            Assert.That(director.AltitudeNormalized, Is.EqualTo(1.0).Within(Epsilon));
            Assert.Throws<ArgumentOutOfRangeException>((TestDelegate)(() => director.SetAltitudeKm(double.NaN)));
            Assert.Throws<ArgumentOutOfRangeException>((TestDelegate)(() => director.SetAltitudeKm(double.PositiveInfinity)));
        }

        [Test]
        public void ReturnToBase_RestoresExactPoseAndVisibilityWithNoResidualShake()
        {
            PresentationRules rules = Rules();
            PresentationFlightZoneConfig z = rules.FlightZone;
            PresentationCameraConfig b = rules.Layout.Camera;
            ZoneCameraDirector director = new ZoneCameraDirector(rules);
            director.RequestZone(StageZone.Flight);
            Advance(director, z.TransitionDurationSec * 0.25 + 0.001);
            Assert.That(director.IsBaseStageVisible, Is.False);
            Assert.That(director.IsFlightBackdropVisible, Is.True);
            Advance(director, z.TransitionDurationSec);
            director.SetAltitudeKm(250.0);
            Advance(director, 0.3);
            Assert.That(director.RequestZone(StageZone.Base), Is.True);
            director.Tick(z.TransitionDurationSec * 0.5);
            Assert.That(director.IsTransitioning, Is.True);
            Assert.That(director.EasedProgress, Is.GreaterThan(0.0).And.LessThan(1.0));
            Advance(director, z.TransitionDurationSec * 0.75 + 0.02);
            Assert.That(director.IsAtBase, Is.True);
            Assert.That(director.IsBaseStageVisible, Is.True);
            Assert.That(director.IsFlightBackdropVisible, Is.False);
            ZoneCameraPose pose = director.CurrentPose;
            Assert.That(pose.X, Is.EqualTo(b.X).Within(Epsilon));
            Assert.That(pose.Y, Is.EqualTo(b.Y).Within(Epsilon));
            Assert.That(pose.Z, Is.EqualTo(b.Z).Within(Epsilon));
            Assert.That(pose.TiltDeg, Is.EqualTo(b.TiltDeg).Within(Epsilon));
            Assert.That(pose.OrthographicSize, Is.EqualTo(b.OrthographicSize).Within(Epsilon));
        }

        [Test]
        public void SimulationAndAutoSave_TickContinuouslyDuringFlight_AndMatchBaseControl()
        {
            PresentationRules presentation;
            PipelineOrchestrator flight = GameBootFactory.CreateOrchestrator(Documents(), out presentation, new FixedRandom());
            PipelineOrchestrator baseControl = GameBootFactory.CreateOrchestrator(Documents(), out presentation, new FixedRandom());
            ZoneCameraDirector director = new ZoneCameraDirector(presentation);
            FakePlatform platform = new FakePlatform();
            SaveManager saves = new SaveManager(flight, platform, presentation, () => 1700000000L);
            saves.Start();
            int launchFlight = 0;
            int launchBase = 0;
            flight.OnRocketLaunched += (s, e) => launchFlight++;
            baseControl.OnRocketLaunched += (s, e) => launchBase++;
            Assert.That(director.RequestZone(StageZone.Flight), Is.True);
            for (int i = 0; i < 420; i++)
            {
                const float dt = 0.1f;
                flight.Tick(dt);
                director.Tick(dt);
                saves.Tick(dt);
                baseControl.Tick(dt);
            }
            Assert.That(director.IsAtFlight, Is.True);
            Assert.That(flight.ElapsedSeconds, Is.EqualTo(baseControl.ElapsedSeconds).Within(1e-6));
            Assert.That(flight.Economy.Cash.Equals(baseControl.Economy.Cash), Is.True, "Zone selection must not change production or income.");
            Assert.That(flight.Economy.Science, Is.EqualTo(baseControl.Economy.Science).Within(Epsilon));
            Assert.That(launchFlight, Is.EqualTo(launchBase).And.GreaterThan(0));
            Assert.That(flight.Economy.Cash.ToDouble(), Is.GreaterThan(1000.0));
            Assert.That(saves.SaveCount, Is.GreaterThan(0), "Production revenue during flight is checkpointed by the save manager.");
            SaveData productionCheckpoint = SaveSerializer.Deserialize(platform.Values[presentation.Persistence.SaveKey]);
            Assert.That(BigDouble.FromComponents(productionCheckpoint.Economy.CashMantissa, productionCheckpoint.Economy.CashExponent).ToDouble(),
                Is.GreaterThan(1000.0), "The checkpoint contains revenue earned while the flight zone was active.");
            int savesBefore = saves.SaveCount;
            flight.ReportAltitude(1000.0);
            Assert.That(saves.IsDirty, Is.True, "The critical event marks progress for persistence.");
            for (int i = 0; i < 25; i++) { saves.Tick(0.1); }
            Assert.That(saves.SaveCount, Is.GreaterThan(savesBefore), "A progress event during flight is persisted without leaving the zone.");
            Assert.That(platform.Values.ContainsKey(presentation.Persistence.SaveKey), Is.True);
            SaveData stored = SaveSerializer.Deserialize(platform.Values[presentation.Persistence.SaveKey]);
            Assert.That(BigDouble.FromComponents(stored.Economy.CashMantissa, stored.Economy.CashExponent).ToDouble(), Is.GreaterThan(1000.0));
            Assert.That(stored.Milestones.UnlockedMilestoneIds.Count, Is.GreaterThan(0));
            Assert.That(saves.LastLoadError, Is.Null);
        }

        [Test]
        public void FlightTelemetry_UsesOnlyFixedBufferAsciiCaptions()
        {
            FixedTextBuffer buffer = new FixedTextBuffer(64);
            FlightZoneTelemetry.WriteToggle(ref buffer, StageZone.Base);
            Assert.That(buffer.ToString(), Is.EqualTo("FLIGHT ZONE"));
            FlightZoneTelemetry.WriteToggle(ref buffer, StageZone.Flight);
            Assert.That(buffer.ToString(), Is.EqualTo("BASE"));
            FlightZoneTelemetry.WriteReadout(ref buffer, StageZone.Flight, 100.0);
            Assert.That(buffer.ToString(), Is.EqualTo("FLIGHT ZONE  //  100 KM  //  SIM ACTIVE"));
            FlightZoneTelemetry.WriteReadout(ref buffer, StageZone.Base, 100.0);
            Assert.That(buffer.ToString(), Is.EqualTo("BASE OPERATIONS  //  SIM ACTIVE"));
            FlightZoneTelemetry.WriteRoute(ref buffer, StageZone.Flight, 0.5);
            Assert.That(buffer.ToString(), Is.EqualTo("ENTERING FLIGHT ZONE  //  50%"));
            FlightZoneTelemetry.WriteRoute(ref buffer, StageZone.Base, 1.0);
            Assert.That(buffer.ToString(), Is.EqualTo("RETURNING TO BASE  //  100%"));
        }

        private sealed class FixedRandom : IRandomSource
        {
            public double NextUnit() { return 0.25; }
        }

        private sealed class FakePlatform : IPlatformService
        {
            public readonly Dictionary<string, string> Values = new Dictionary<string, string>();
            public event Action OnAppHide;
            public event Action OnAppShow;
            public void Initialize(Action onReady) { if (onReady != null) { onReady(); } }
            public void SaveString(string key, string value) { Values[key] = value; }
            public string LoadString(string key, string defaultValue = "") { string value; return Values.TryGetValue(key, out value) ? value : defaultValue; }
            public void ShowRewardedVideoAd(string placementId, Action<bool> onComplete) { if (onComplete != null) { onComplete(false); } }
            public void ShareGame(string title, string imageUrl, string query = "") { }
            public void VibrateShort(HapticStyle style) { }
            public void TriggerGC() { }
            public void RequestRewardedAd(string placementKey, Action<RewardedAdResult> onComplete) { onComplete?.Invoke(RewardedAdResult.Unavailable); }
            public void ShareAppMessage(string title, string imageUrl, string query) { }
            public LaunchAttribution ReadLaunchAttribution() { return LaunchAttribution.Empty; }
            public ICloudSaveProvider CloudSave { get { return null; } }
            public void RaiseHide() { if (OnAppHide != null) { OnAppHide(); } }
            public void RaiseShow() { if (OnAppShow != null) { OnAppShow(); } }
        }
    }
}
