using System;
using System.Collections;
using System.Collections.Generic;
using System.Reflection;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Gameplay;
using Starbase.Platform;
using Starbase.Presentation.Audio;
using Starbase.Presentation.HUD;
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Starport;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace Starbase.Tests.EditMode
{
    /// <summary>Exercises the same GraphicRaycaster + EventSystem dispatch path as a real touch on the Blueprint canvas.</summary>
    public sealed class StarportTouchAndFeedbackTests
    {
        private const BindingFlags Private = BindingFlags.Instance | BindingFlags.NonPublic;

        [Test]
        public void ProceduralBgm_IsStereoLoop_UnlocksOnGesture_AndHonoursPauseAndToggle()
        {
            var engine = new StarbaseAudioEngine(null);
            try
            {
                Assert.IsNotNull(engine.BgmClip);
                Assert.AreEqual(2, engine.BgmClip.channels);
                Assert.That(engine.BgmClip.frequency, Is.EqualTo(StarbaseAudioEngine.SampleRate));
                Assert.That(engine.DurationBgm, Is.GreaterThan(15.5f));
                Assert.That(engine.BgmClip.samples, Is.EqualTo(engine.BgmClip.length * engine.BgmClip.frequency).Within(2f));
                AudioSource source = (AudioSource)typeof(StarbaseAudioEngine).GetField("_bgmSource", Private).GetValue(engine);
                AudioSource cues = (AudioSource)typeof(StarbaseAudioEngine).GetField("_source", Private).GetValue(engine);
                Assert.AreNotSame(cues, source);
                Assert.IsTrue(source.loop);
                Assert.IsFalse(source.playOnAwake);
                Assert.That(source.volume, Is.EqualTo(StarbaseAudioEngine.BgmLevel));
                Assert.AreEqual(0, engine.BgmStartCount);
                engine.NotifyUserGesture();
                Assert.AreEqual(1, engine.BgmStartCount);
                engine.NotifyUserGesture();
                Assert.AreEqual(1, engine.BgmStartCount, "Repeated gestures must not restart the loop.");
                engine.SetAppPaused(true);
                Assert.AreEqual(1, engine.BgmStartCount);
                engine.NotifyUserGesture();
                Assert.AreEqual(1, engine.BgmStartCount, "Background gestures stay silent.");
                engine.SetAppPaused(false);
                Assert.That(engine.BgmStartCount, Is.GreaterThanOrEqualTo(1));
                int beforeMute = engine.BgmStartCount;
                engine.SetBgmMuted(true);
                Assert.IsTrue(engine.IsBgmMuted);
                engine.NotifyUserGesture();
                Assert.AreEqual(beforeMute, engine.BgmStartCount);
                Assert.IsFalse(cues.mute, "Muting music must not silence flight cues.");
                engine.SetBgmMuted(false);
                Assert.That(engine.BgmStartCount, Is.EqualTo(beforeMute + 1));
                engine.SetSfxMuted(true);
                engine.PlayClick();
                Assert.AreEqual(0, engine.PlayedCueCount);
                engine.SetSfxMuted(false);
                engine.PlayClick();
                Assert.AreEqual(1, engine.PlayedCueCount);
            }
            finally { DestroyEngineObjects(engine); }
        }

        [Test]
        public void SaveManager_HapticGate_ZeroVendorCallsWhenDisabled_AndPersistsIndependentToggles()
        {
            var platform = new RecordingPlatform();
            var rules = PipelineTestBed.Presentation;
            PipelineOrchestrator pipeline = PipelineTestBed.Create(BigDouble.FromLong(1000000), legacyStarport: false);
            var save = new SaveManager(pipeline, platform, rules, () => 1700000000L);
            try
            {
                save.Start();
                Assert.IsTrue(save.HapticsEnabled);
                Assert.IsTrue(save.Vibrate(HapticStyle.Light));
                Assert.IsTrue(save.Vibrate(HapticStyle.Medium));
                Assert.IsTrue(save.Vibrate(HapticStyle.Heavy));
                CollectionAssert.AreEqual(new[] { HapticStyle.Light, HapticStyle.Medium, HapticStyle.Heavy }, platform.Styles);
                save.SetHapticsEnabled(false);
                Assert.IsFalse(save.Vibrate(HapticStyle.Heavy));
                Assert.AreEqual(3, platform.Styles.Count, "Disabled haptics must make zero platform calls.");
                save.SetBgmEnabled(false);
                Assert.IsTrue(save.SfxEnabled);
                Assert.IsFalse(save.BgmEnabled);
                save.SetSfxEnabled(false);
                save.SaveNow();
                string payload = platform.LastSavedPayload;
                StringAssert.Contains("\"hapticsenabled\":false", payload.ToLowerInvariant());
                StringAssert.Contains("\"bgmenabled\":false", payload.ToLowerInvariant());
                StringAssert.Contains("\"sfxenabled\":false", payload.ToLowerInvariant());
            }
            finally { save.Dispose(); }
        }

        [Test]
        public void BlueprintTouch_RaycasterHitsEveryTabShortcutSettingsBuildUpgrade_AndRoutesFeedback()
        {
            var platform = new RecordingPlatform();
            var rules = PipelineTestBed.Presentation;
            // Match GameBootFactory: production always supplies contracts and the astronaut roster to the HUD.
            PipelineOrchestrator pipeline = PipelineTestBed.CreateWithWorkforce(BigDouble.FromLong(1000000), legacyStarport: false);
            var save = new SaveManager(pipeline, platform, rules, () => 1700000000L);
            save.Start();
            var engine = new StarbaseAudioEngine(null);
            Type runtimeType = typeof(TelemetryHud).Assembly.GetType("Starbase.Presentation.SpaceportRuntime", true);
            MethodInfo resolveFont = runtimeType.GetMethod("ResolveTelemetryFont", BindingFlags.Static | BindingFlags.NonPublic);
            UnityEngine.Object font = (UnityEngine.Object)resolveFont.Invoke(null, null);
            Assert.IsNotNull(font, "The same runtime TMP settings bootstrap used in production must supply the HUD font.");
            var host = new GameObject("TouchTestHost");
            Camera camera = new GameObject("TouchTestCamera", typeof(Camera)).GetComponent<Camera>();
            camera.transform.SetParent(host.transform, false);
            camera.orthographic = true;
            camera.clearFlags = CameraClearFlags.SolidColor;
            var target = new RenderTexture(1080, 1920, 0, RenderTextureFormat.ARGB32);
            camera.targetTexture = target;
            TelemetryHud hud = null;
            bool manualRequested = false;
            Action onManual = delegate { manualRequested = true; };
            try
            {
                hud = (TelemetryHud)Activator.CreateInstance(typeof(TelemetryHud), BindingFlags.Instance | BindingFlags.Public, null, new object[] { host.transform, camera, rules, font }, null);
                hud.Bind(pipeline);
                hud.BindSaveManager(save);
                hud.BindAudio(engine);
                hud.ManualFlightRequested += onManual;
                EventSystem events = UnityEngine.Object.FindObjectOfType<EventSystem>();
                if (events == null) { events = new GameObject("TouchTestEventSystem", typeof(EventSystem), typeof(StandaloneInputModule)).GetComponent<EventSystem>(); }
                if (EventSystem.current == null) { typeof(EventSystem).GetMethod("OnEnable", Private).Invoke(events, null); }
                foreach (GraphicRaycaster registered in host.GetComponentsInChildren<GraphicRaycaster>(true))
                {
                    if (!RaycasterManager.GetRaycasters().Contains(registered)) { typeof(GraphicRaycaster).GetMethod("OnEnable", Private).Invoke(registered, null); }
                }
                EventSystem.current = events;
                Canvas canvas = Field<GameObject>(hud, "_bpCanvasRoot").GetComponent<Canvas>();
                GraphicRaycaster raycaster = canvas.GetComponent<GraphicRaycaster>();
                canvas.renderMode = RenderMode.ScreenSpaceCamera;
                canvas.worldCamera = camera;
                canvas.planeDistance = 10f;
                Tick(hud, pipeline, 0.1f, camera);
                Canvas.ForceUpdateCanvases();

                Button[] nav = Field<Button[]>(hud, "_bpNavButtons");
                int[] expected = { 0, 1, 3, 2, 4 };
                for (int i = 0; i < nav.Length; i++)
                {
                    Button button = nav[i];
                    if (Field<int>(hud, "_bpTab") != expected[i])
                    {
                        int beforeHaptic = platform.Styles.Count;
                        Tap(canvas, camera, button, "BottomNav" + i);
                        Assert.AreEqual(expected[i], Field<int>(hud, "_bpTab"), "Bottom tab " + i + " must switch the active page.");
                        Assert.AreEqual(beforeHaptic + 1, platform.Styles.Count);
                        Assert.AreEqual(HapticStyle.Light, platform.Styles[platform.Styles.Count - 1]);
                    }
                }
                // Click every remaining tab in reverse order, including a deliberate return to home.
                for (int i = nav.Length - 1; i >= 0; i--)
                {
                    Button button = nav[i];
                    if (Field<int>(hud, "_bpTab") == expected[i]) { continue; }
                    int beforeHaptic = platform.Styles.Count;
                    Tap(canvas, camera, button, "BottomNav" + i);
                    Assert.AreEqual(expected[i], Field<int>(hud, "_bpTab"));
                    Assert.AreEqual(beforeHaptic + 1, platform.Styles.Count);
                }
                Assert.AreEqual(0, Field<int>(hud, "_bpTab"));
                Assert.That(engine.BgmStartCount, Is.GreaterThanOrEqualTo(1), "The first real raycast click unlocks WebAudio BGM.");
                Assert.That(engine.PlayedCueCount, Is.GreaterThan(0));

                Button assist = Field<Button>(hud, "_bpRecoveryShortcut");
                Button upgrade = Field<Button>(hud, "_bpTaskShortcut");
                Button challenge = Field<Button>(hud, "_bpStationShortcut");
                Button build = Field<Button>(hud, "_bpBuildButton");
                Tick(hud, pipeline, 0.1f, camera);
                Assert.IsTrue(build.interactable, "Affordable next facility must expose the primary build action. cash=" + pipeline.Economy.Cash + " cost=" + pipeline.Starport.NextCost + " built=" + pipeline.Starport.BuiltCount + " all=" + pipeline.Starport.AllBuilt + " canvas=" + canvas.isActiveAndEnabled + " btnActive=" + build.gameObject.activeInHierarchy + " tab=" + Field<int>(hud, "_bpTab") + " dirty=" + Field<bool>(hud, "_bpDirty"));
                int beforeBuild = platform.Styles.Count;
                Tap(canvas, camera, build, "BuildNextFacility");
                Assert.IsTrue(pipeline.Starport.IsBuilt(StarportFacilityKind.Manufacturing));
                Assert.AreEqual(beforeBuild + 1, platform.Styles.Count);
                Assert.AreEqual(HapticStyle.Medium, platform.Styles[platform.Styles.Count - 1]);

                Tick(hud, pipeline, 0.1f, camera);
                BigDouble fundsBeforeUpgrade = pipeline.Economy.Cash;
                int beforeUpgrade = platform.Styles.Count;
                Tap(canvas, camera, upgrade, "FacilityUpgradeShortcut");
                Assert.That(pipeline.Economy.Cash.ToDouble(), Is.LessThan(fundsBeforeUpgrade.ToDouble()));
                Assert.AreEqual(beforeUpgrade + 1, platform.Styles.Count);
                Assert.AreEqual(HapticStyle.Medium, platform.Styles[platform.Styles.Count - 1]);

                for (int i = 0; i < 2000 && pipeline.Launch.RemainingSeconds(0) <= 0.0; i++) { pipeline.Tick(0.1); }
                Assert.That(pipeline.Launch.RemainingSeconds(0), Is.GreaterThan(0.0));
                Tick(hud, pipeline, 0.1f, camera);
                double remaining = pipeline.Launch.RemainingSeconds(0);
                int beforeAssist = platform.Styles.Count;
                Tap(canvas, camera, assist, "AssistPadShortcut");
                Assert.That(pipeline.Launch.RemainingSeconds(0), Is.LessThan(remaining));
                Assert.That(pipeline.ManualAssistCooldownRemainingSec, Is.GreaterThan(0.0));
                Assert.AreEqual(beforeAssist + 1, platform.Styles.Count);
                Assert.AreEqual(HapticStyle.Light, platform.Styles[platform.Styles.Count - 1]);

                int beforeChallenge = platform.Styles.Count;
                Tap(canvas, camera, challenge, "ChallengeFlightShortcut");
                Assert.IsTrue(manualRequested, "Challenge shortcut must reach the runtime manual-flight request.");
                Assert.AreEqual(beforeChallenge + 1, platform.Styles.Count);
                Assert.AreEqual(HapticStyle.Heavy, platform.Styles[platform.Styles.Count - 1]);

                Button gear = FindButton(Field<RectTransform>(hud, "_bpHeader"), "SettingsGear");
                GameObject overlay = Field<GameObject>(hud, "_bpSettingsOverlay");
                Assert.IsFalse(overlay.activeSelf);
                Tap(canvas, camera, gear, "SettingsGear");
                Assert.IsTrue(overlay.activeSelf);
                Tick(hud, pipeline, 0.1f, camera);
                Button bgm = Field<Button>(hud, "_bpSettingsBgmButton");
                Button sfx = Field<Button>(hud, "_bpSettingsAudioButton");
                Button haptics = Field<Button>(hud, "_bpSettingsHapticsButton");
                Tap(canvas, camera, bgm, "BgmToggle");
                Assert.IsFalse(save.BgmEnabled); Assert.IsTrue(engine.IsBgmMuted); Assert.IsTrue(save.SfxEnabled);
                Tap(canvas, camera, bgm, "BgmToggle");
                Assert.IsTrue(save.BgmEnabled); Assert.IsFalse(engine.IsBgmMuted);
                Tap(canvas, camera, sfx, "AudioToggle");
                Assert.IsFalse(save.SfxEnabled); Assert.IsTrue(engine.IsMuted); Assert.IsTrue(save.BgmEnabled);
                Tap(canvas, camera, sfx, "AudioToggle");
                Assert.IsTrue(save.SfxEnabled); Assert.IsFalse(engine.IsMuted);

                int beforeOff = platform.Styles.Count;
                Tap(canvas, camera, haptics, "HapticsToggleOff");
                Assert.IsFalse(save.HapticsEnabled);
                Assert.AreEqual(beforeOff, platform.Styles.Count, "Switching haptics off is itself silent.");
                Tap(canvas, camera, bgm, "BgmToggleWhileHapticsOff");
                Assert.IsFalse(save.BgmEnabled);
                Assert.AreEqual(beforeOff, platform.Styles.Count, "Haptics off must guarantee zero vendor calls.");
                Tap(canvas, camera, bgm, "BgmToggleWhileHapticsOff");
                Assert.AreEqual(beforeOff, platform.Styles.Count);
                Tap(canvas, camera, haptics, "HapticsToggleOn");
                Assert.IsTrue(save.HapticsEnabled);
                Assert.AreEqual(beforeOff, platform.Styles.Count);
                Button done = FindButton((RectTransform)overlay.transform, "Done");
                Tap(canvas, camera, done, "SettingsDone");
                Assert.IsFalse(overlay.activeSelf);
                Assert.AreEqual(beforeOff + 1, platform.Styles.Count);
                Assert.AreEqual(HapticStyle.Light, platform.Styles[platform.Styles.Count - 1]);
            }
            finally
            {
                if (hud != null) { hud.ManualFlightRequested -= onManual; }
                DestroyEngineObjects(engine);
                if (camera != null) { camera.targetTexture = null; }
                UnityEngine.Object.DestroyImmediate(host);
                target.Release();
                UnityEngine.Object.DestroyImmediate(target);
                save.Dispose();
            }
        }

        private static void Tick(TelemetryHud hud, PipelineOrchestrator pipeline, float dt, Camera camera)
        {
            hud.Tick(dt, pipeline);
            Canvas.ForceUpdateCanvases();
            // EditMode has no player loop: one explicit camera render produces the same CanvasRenderer depths a play-mode frame gets.
            camera.Render();
        }

        private static Button FindButton(RectTransform root, string name)
        {
            foreach (Button button in root.GetComponentsInChildren<Button>(true))
            {
                if (button.gameObject.name == name) { return button; }
            }
            throw new AssertionException("Button not found: " + name);
        }

        /// <summary>Cast from the rendered screen-space center; fail if any other graphic intercepts the finger.</summary>
        private static void Tap(Canvas canvas, Camera camera, Button button, string label)
        {
            Assert.IsNotNull(button, label);
            Assert.IsTrue(button.interactable, label + " must be interactable.");
            Assert.IsTrue(button.isActiveAndEnabled, label + " must be visible and enabled.");
            Assert.IsTrue(button.targetGraphic != null && button.targetGraphic.raycastTarget, label + " target graphic must accept raycasts.");
            RectTransform rect = (RectTransform)button.transform;
            Vector3 world = rect.TransformPoint(rect.rect.center);
            Vector2 screen = RectTransformUtility.WorldToScreenPoint(camera, world);
            Assert.That(screen.x, Is.InRange(0f, 1080f), label + " screen X");
            Assert.That(screen.y, Is.InRange(0f, 1920f), label + " screen Y");
            var pointer = new PointerEventData(EventSystem.current)
            {
                pointerId = -1, button = PointerEventData.InputButton.Left, position = screen, delta = Vector2.zero,
                pointerPressRaycast = new RaycastResult { gameObject = button.gameObject }
            };
            var hits = new List<RaycastResult>();
            canvas.GetComponent<GraphicRaycaster>().Raycast(pointer, hits);
            Assert.That(hits.Count, Is.GreaterThan(0), label + " must be hit by GraphicRaycaster at " + screen + " canvasRect=" + canvas.pixelRect + " camRect=" + camera.pixelRect + " camPixels=" + camera.pixelWidth + "x" + camera.pixelHeight + " scale=" + canvas.scaleFactor + " canvasCam=" + (canvas.worldCamera != null ? canvas.worldCamera.name : "null") + " rect=" + rect.rect + " world=" + world + " graphics=" + GraphicRegistry.GetGraphicsForCanvas(canvas).Count + " bgRT=" + (button.targetGraphic != null && button.targetGraphic.raycastTarget) + " bgDepth=" + button.targetGraphic.canvasRenderer.absoluteDepth + " bgEnabled=" + button.targetGraphic.isActiveAndEnabled);
            GameObject expected = button.targetGraphic.gameObject;
            bool hitTarget = hits[0].gameObject == expected || hits[0].gameObject.transform.IsChildOf(button.transform) || hits[0].gameObject.transform.IsChildOf(expected.transform);
            Assert.IsTrue(hitTarget, label + " top raycast hit was " + hits[0].gameObject.name + " instead of " + expected.name);
            var all = new List<RaycastResult>();
            EventSystem.current.RaycastAll(pointer, all);
            Assert.That(all.Count, Is.GreaterThan(0), label + " EventSystem hit");
            Assert.IsTrue(all[0].gameObject == expected || all[0].gameObject.transform.IsChildOf(button.transform) || all[0].gameObject.transform.IsChildOf(expected.transform),
                label + " was intercepted by " + all[0].gameObject.name + " (" + all[0].gameObject.transform.root.name + ")");
            GameObject handler = ExecuteEvents.GetEventHandler<IPointerClickHandler>(hits[0].gameObject);
            Assert.IsNotNull(handler, label + " pointer click handler");
            pointer.pointerCurrentRaycast = hits[0];
            ExecuteEvents.Execute(handler, pointer, ExecuteEvents.pointerClickHandler);
        }

        [Test]
        public void TopSafeArea_CombinesNotchAndCapsuleBottom_WithBreathingRoom()
        {
            // 1080x2340 framebuffer, 375x812 CSS viewport. Canvas Expand scale is 1 against 1080x1920.
            // Normalised capsule bottom = (48+34) * 2340/812 = 236.30 px; breathing = 10 reference px.
            Rect capsule = new Rect(280f * 1080f / 375f, 48f * 2340f / 812f, 87f * 1080f / 375f, 34f * 2340f / 812f);
            float inset = Starbase.Presentation.HUD.TopSafeAreaLayout.ComputeTopInset(1080f, 2340f, 1080f, 1920f, new Rect(0f, 0f, 1080f, 2184f), capsule, true);
            Assert.That(inset, Is.EqualTo(236.30f + Starbase.Presentation.HUD.TopSafeAreaLayout.CapsuleBreathingPx).Within(0.02f));
            Assert.That(inset - 156f, Is.GreaterThanOrEqualTo(8f), "Capsule plus breathing must clear the larger safe-area crop.");
            Assert.That(Starbase.Presentation.HUD.TopSafeAreaLayout.HeaderShift(inset), Is.GreaterThan(0f));
            Assert.That(Starbase.Presentation.HUD.TopSafeAreaLayout.FlightShift(inset), Is.LessThan(Starbase.Presentation.HUD.TopSafeAreaLayout.HeaderShift(inset)));
            // A tall notch can dominate the capsule.
            float notch = Starbase.Presentation.HUD.TopSafeAreaLayout.ComputeTopInset(1080f, 2340f, 1080f, 1920f, new Rect(0f, 0f, 1080f, 2000f), capsule, true);
            Assert.That(notch, Is.EqualTo(340f).Within(0.001f));
            // Editor/non-WeChat path and degenerate metrics remain safe.
            float editor = Starbase.Presentation.HUD.TopSafeAreaLayout.ComputeTopInset(1080f, 1920f, 1080f, 1920f, new Rect(0f, 0f, 1080f, 1920f), new Rect(), false);
            Assert.AreEqual(0f, editor);
            Assert.AreEqual(0f, Starbase.Presentation.HUD.TopSafeAreaLayout.ComputeTopInset(0f, 0f, 1080f, 1920f, new Rect(), new Rect(), true));
        }

        [Test]
        public void TopSafeArea_FlightBandStaysInFrame_AndMovesDownForCapsule()
        {
            var go = new GameObject("FlightTelemetryBandRegression", typeof(RectTransform));
            try
            {
                RectTransform band = go.GetComponent<RectTransform>();
                band.anchorMin = new Vector2(0f, 1f); band.anchorMax = new Vector2(1f, 1f);
                band.offsetMin = new Vector2(0f, -286f); band.offsetMax = Vector2.zero;
                Assert.That(band.anchoredPosition.y, Is.EqualTo(-143f).Within(0.01f), "A top-stretched band is authored centred at half its height.");
                Starbase.Presentation.HUD.TopSafeAreaLayout.PlaceFlightBand(band, 1080f, 1920f, 0f);
                Assert.That(band.anchoredPosition.y, Is.EqualTo(-143f).Within(0.01f), "Editor placement must keep the full title, altitude and phase chips on screen.");
                Starbase.Presentation.HUD.TopSafeAreaLayout.PlaceFlightBand(band, 1080f, 1920f, 0f);
                Assert.That(band.anchoredPosition.y, Is.EqualTo(-143f).Within(0.01f), "Per-frame placement is idempotent.");

                float inset = 236.3f;
                float expectedShift = inset - Starbase.Presentation.HUD.TopSafeAreaLayout.FlightContentTop;
                float placed = Starbase.Presentation.HUD.TopSafeAreaLayout.FlightBandAnchoredY(286f, 0.5f, inset, 0f);
                Assert.That(placed, Is.EqualTo(-143f - expectedShift).Within(0.01f), "A notch/capsule shifts the complete band downward by the safe inset beyond its authored margin.");
            }
            finally
            {
                UnityEngine.Object.DestroyImmediate(go);
            }
        }

        private static T Field<T>(object target, string name)
        {
            for (Type type = target.GetType(); type != null; type = type.BaseType)
            {
                FieldInfo field = type.GetField(name, Private | BindingFlags.DeclaredOnly);
                if (field != null) { return (T)field.GetValue(target); }
            }
            throw new MissingFieldException(target.GetType().FullName, name);
        }

        private static void DestroyEngineObjects(StarbaseAudioEngine engine)
        {
            foreach (string name in new[] { "_root", "_bgm", "_click", "_upgrade", "_ignition", "_milestone" })
            {
                FieldInfo field = typeof(StarbaseAudioEngine).GetField(name, Private);
                UnityEngine.Object value = field != null ? field.GetValue(engine) as UnityEngine.Object : null;
                if (value != null) { UnityEngine.Object.DestroyImmediate(value); }
            }
            AudioClip[] payout = typeof(StarbaseAudioEngine).GetField("_payout", Private).GetValue(engine) as AudioClip[];
            if (payout != null) { foreach (AudioClip clip in payout) { if (clip != null) { UnityEngine.Object.DestroyImmediate(clip); } } }
        }

        private sealed class RecordingPlatform : IPlatformService
        {
            public readonly List<HapticStyle> Styles = new List<HapticStyle>();
            public readonly Dictionary<string, string> Store = new Dictionary<string, string>();
            public string LastSavedPayload = "";
            public void Initialize(Action onReady) { onReady?.Invoke(); }
            public void SaveString(string key, string value) { Store[key] = value; LastSavedPayload = value; }
            public string LoadString(string key, string defaultValue = "") { string value; return Store.TryGetValue(key, out value) ? value : defaultValue; }
            public void ShowRewardedVideoAd(string placementId, Action<bool> onComplete) { onComplete?.Invoke(false); }
            public void RequestRewardedAd(string placementKey, Action<RewardedAdResult> onComplete) { onComplete?.Invoke(RewardedAdResult.Cancelled); }
            public void ShareGame(string title, string imageUrl, string query = "") { }
            public void ShareAppMessage(string title, string imageUrl, string query) { }
            public LaunchAttribution ReadLaunchAttribution() { return LaunchAttribution.Empty; }
            public ICloudSaveProvider CloudSave { get { return null; } }
            public void VibrateShort(Starbase.Platform.HapticStyle style) { Styles.Add(style); }
            public void TriggerGC() { }
            public event Action OnAppHide { add { } remove { } }
            public event Action OnAppShow { add { } remove { } }
        }
    }
}
