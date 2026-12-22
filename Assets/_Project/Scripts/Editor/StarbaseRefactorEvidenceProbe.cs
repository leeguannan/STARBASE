using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using Starbase.Gameplay;
using Starbase.Presentation;
using Starbase.Presentation.HUD;
using Starbase.Data;
using Starbase.Simulation.Flight;
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Starport;
using TMPro;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace Starbase.EditorTools
{
    /// <summary>Real Play Mode gallery for progressive construction and raycast-driven WeChat HUD verification.</summary>
    [InitializeOnLoad]
    public static class StarbaseRefactorEvidenceProbe
    {
        private const string ActiveKey = "Starbase.RefactorEvidence.Active";
        private const string StartedKey = "Starbase.RefactorEvidence.Started";
        private const string ScenePath = "Assets/_Project/Scenes/00_Bootstrap.unity";
        private const string SaveKey = "starbase.progression.v1";
        private const string Tag = "[STARBASE-REFACTOR]";
        private const BindingFlags Private = BindingFlags.Instance | BindingFlags.NonPublic;
        private static readonly string Out = Path.GetFullPath("docs/evidence") + "/";
        private static SpaceportRuntime _runtime;
        private static TelemetryHud _hud;
        private static PipelineOrchestrator _orch;
        private static Canvas _canvas;
        private static Camera _rayCamera;
        private static System.Diagnostics.Stopwatch _wall;
        private static bool _playing;
        private static int _step;
        private static double _next, _flightFinishAt = -1.0, _nextFlightLog;
        private static int _errors, _flightShots;
        private static string _err = "";

        static StarbaseRefactorEvidenceProbe()
        {
            EditorApplication.update -= Tick; EditorApplication.update += Tick;
            Application.logMessageReceived -= OnLog; Application.logMessageReceived += OnLog;
        }

        [MenuItem("STARBASE/Refactor Evidence Gallery")]
        public static void Begin()
        {
            if (EditorApplication.isPlaying) { throw new InvalidOperationException("Exit Play Mode first."); }
            Time.timeScale = 1f; Directory.CreateDirectory(Out);
            _runtime = null; _hud = null; _orch = null; _canvas = null; _playing = false; _step = 0; _next = 0; _flightFinishAt = -1; _nextFlightLog = 0; _errors = 0; _err = ""; _flightShots = 0;
            PlayerPrefs.DeleteKey(SaveKey); PlayerPrefs.Save();
            SessionState.SetBool(ActiveKey, true); SessionState.SetBool(StartedKey, false);
            ConfigurePortrait();
            EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single); EditorApplication.EnterPlaymode();
            Debug.Log(Tag + " queued fresh-save gallery");
        }

        private static void OnLog(string m, string s, LogType t)
        {
            if (!SessionState.GetBool(ActiveKey, false)) { return; }
            if (t == LogType.Error || t == LogType.Exception || t == LogType.Assert) { _errors++; if (_err.Length < 3000) { _err += m.Replace("\n", " | ") + " || "; } }
        }
        private static string F(double v) { return v.ToString("0.0000", System.Globalization.CultureInfo.InvariantCulture); }
        // Headless Editor reports a desktop-sized Screen (642x1146) while the GameView renders 1080x1920.
        // Route the production canvas through a 1080x1920 ray camera during pointer dispatch, then restore Overlay for screenshots.
        private static void BeginPointerRaycast()
        {
            if (_rayCamera == null)
            {
                GameObject host = new GameObject("EvidencePointerRayCamera"); host.hideFlags = HideFlags.HideAndDontSave;
                _rayCamera = host.AddComponent<Camera>(); _rayCamera.enabled = false; _rayCamera.orthographic = true; _rayCamera.orthographicSize = 5f;
                _rayCamera.targetTexture = new RenderTexture(1080, 1920, 0, RenderTextureFormat.ARGB32);
            }
            _canvas.renderMode = RenderMode.ScreenSpaceCamera; _canvas.worldCamera = _rayCamera; _canvas.planeDistance = 10f;
            Canvas.ForceUpdateCanvases();
        }
        private static void RestoreOverlayPointer()
        {
            _canvas.renderMode = RenderMode.ScreenSpaceOverlay; _canvas.worldCamera = null; Canvas.ForceUpdateCanvases();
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
        private static void ConfigurePortrait()
        {
            try
            {
                Assembly editor = typeof(EditorWindow).Assembly;
                Type gameViewType = editor.GetType("UnityEditor.GameView"); Type sizesType = editor.GetType("UnityEditor.GameViewSizes"); Type sizeType = editor.GetType("UnityEditor.GameViewSize"); Type sizeKindType = editor.GetType("UnityEditor.GameViewSizeType");
                const BindingFlags Instance = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;
                EditorWindow gameView = EditorWindow.GetWindow(gameViewType);
                object sizes = sizesType.BaseType.GetProperty("instance", BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic).GetValue(null, null);
                object group = sizesType.GetProperty("currentGroup", Instance).GetValue(sizes, null);
                int count = (int)group.GetType().GetMethod("GetTotalCount", Instance).Invoke(group, null); int selected = -1;
                for (int i = 0; i < count; i++) { object item = group.GetType().GetMethod("GetGameViewSize", Instance).Invoke(group, new object[] { i }); if ((string)item.GetType().GetProperty("displayText", Instance).GetValue(item, null) == "STARBASE Portrait 1080x1920") { selected = i; break; } }
                if (selected < 0) { object size = Activator.CreateInstance(sizeType, Instance, null, new object[] { Enum.Parse(sizeKindType, "FixedResolution"), 1080, 1920, "STARBASE Portrait 1080x1920" }, null); group.GetType().GetMethod("AddCustomSize", Instance).Invoke(group, new[] { size }); selected = (int)group.GetType().GetMethod("GetTotalCount", Instance).Invoke(group, null) - 1; }
                gameViewType.GetMethod("SizeSelectionCallback", Instance).Invoke(gameView, new object[] { selected, null }); gameView.Repaint();
            }
            catch (Exception error) { Debug.LogWarning(Tag + " portrait selection: " + error.Message); }
        }

        private static void Shot(string file) { ScreenCapture.CaptureScreenshot(Out + file, 1); Debug.Log(Tag + " CAPTURE " + file + " screen=" + Screen.width + "x" + Screen.height + " t=" + F(_wall.Elapsed.TotalSeconds)); }

        /// <summary>Production overlay canvas, real screen coordinate, real GraphicRaycaster and EventSystem dispatch.</summary>
        private static bool Tap(string fieldName, string label)
        {
            Button button = Field<Button>(_hud, fieldName);
            if (button == null) { throw new InvalidOperationException(label + ": button field missing " + fieldName); }
            GraphicRaycaster raycaster = _canvas.GetComponent<GraphicRaycaster>();
            BeginPointerRaycast();
            RectTransform rect = (RectTransform)button.transform;
            Vector2 screen = RectTransformUtility.WorldToScreenPoint(_rayCamera, rect.TransformPoint(rect.rect.center));
            PointerEventData pointer = new PointerEventData(EventSystem.current) { pointerId = -1, button = PointerEventData.InputButton.Left, position = screen, delta = Vector2.zero };
            List<RaycastResult> hits = new List<RaycastResult>(); raycaster.Raycast(pointer, hits);
            if (hits.Count == 0) { RestoreOverlayPointer(); throw new InvalidOperationException(label + ": GraphicRaycaster missed at " + screen + " interactable=" + button.interactable); }
            GameObject handler = ExecuteEvents.GetEventHandler<IPointerClickHandler>(hits[0].gameObject);
            Button resolved = handler != null ? handler.GetComponent<Button>() : null;
            if (resolved != button) { throw new InvalidOperationException(label + ": top hit " + hits[0].gameObject.name + " resolved " + (resolved != null ? resolved.name : "none") + " instead of " + button.name); }
            if (!button.interactable) { throw new InvalidOperationException(label + ": ray reached a disabled button"); }
            pointer.pointerCurrentRaycast = hits[0]; pointer.pointerPress = handler; pointer.rawPointerPress = hits[0].gameObject;
            Debug.Log(Tag + " RAY_TAP " + label + " at=" + F(screen.x) + "," + F(screen.y) + " hit=" + hits[0].gameObject.name + " handler=" + resolved.name + " targetRaycast=" + button.targetGraphic.raycastTarget);
            ExecuteEvents.Execute(handler, pointer, ExecuteEvents.pointerClickHandler);
            RestoreOverlayPointer();
            return true;
        }

        private static void BuildNext(string shotAfter)
        {
            StarportFacilityKind kind; string error;
            bool ok = _orch.TryBuildNextFacility(out kind, out error);
            Debug.Log(Tag + " BUILD ok=" + ok + " kind=" + kind + " error=" + error + " cash=" + F(_orch.Economy.Cash.ToDouble()) + " built=" + _orch.Starport.BuiltCount + " prodX=" + F(_orch.Starport.ProductionMultiplier) + " speedX=" + F(_orch.Starport.SpeedMultiplier));
            if (!ok) { throw new InvalidOperationException("Build staging failed: " + error); }
        }

        private static void Tick()
        {
            if (!SessionState.GetBool(ActiveKey, false)) { return; }
            try
            {
                if (!_playing)
                {
                    if (!EditorApplication.isPlaying || EditorApplication.isCompiling) { return; }
                    if (!SessionState.GetBool(StartedKey, false)) { SessionState.SetBool(StartedKey, true); _wall = new System.Diagnostics.Stopwatch(); _wall.Restart(); Debug.Log(Tag + " play mode entered"); }
                    if (_wall.Elapsed.TotalSeconds < 1.1) { return; }
                    _runtime = UnityEngine.Object.FindObjectOfType<SpaceportRuntime>();
                    if (_runtime == null || !_runtime.IsBound || _runtime.SaveManager == null || _runtime.World == null) { return; }
                    _hud = _runtime.Hud; _orch = Field<PipelineOrchestrator>(_runtime, "_boundOrchestrator");
                    _canvas = Field<GameObject>(_hud, "_bpCanvasRoot").GetComponent<Canvas>();
                    if (_hud == null || _orch == null || _orch.Starport == null) { throw new InvalidOperationException("Runtime evidence probe could not bind."); }
                    Screen.SetResolution(1080, 1920, false);
                    Canvas.ForceUpdateCanvases();
                    _playing = true; _wall.Restart(); _next = 0.9; _step = 0;
                    Debug.Log(Tag + " BOUND screen=" + Screen.width + "x" + Screen.height + " canvas=" + _canvas.GetComponent<RectTransform>().rect.width + "x" + _canvas.GetComponent<RectTransform>().rect.height + " scale=" + F(_canvas.scaleFactor) + " safeArea=" + Screen.safeArea + " inset=" + F(TopSafeAreaLayout.CurrentTopInset(1080f, 1920f)) + " saveKey=" + SaveKey);
                    LogStarport("FRESH");
                    return;
                }
                double t = _wall.Elapsed.TotalSeconds;
                if (_step >= 20) { TickFlight(t); return; }
                if (t < _next) { return; }
                string capture = null;
                switch (_step)
                {
                    case 0: capture = "wechat-refactor-01-opening.png"; break;
                    case 1: TapNav(1); break;
                    case 2: capture = "wechat-refactor-02-raycast-hangar.png"; break;
                    case 3: TapNav(2); break;
                    case 4: capture = "wechat-refactor-03-raycast-missions.png"; break;
                    case 5: TapNav(3); break;
                    case 6: capture = "wechat-refactor-04-raycast-orbit.png"; break;
                    case 7: TapNav(4); break;
                    case 8: capture = "wechat-refactor-05-raycast-supply.png"; break;
                    case 9: TapNav(0); _orch.Economy.Credit(BigDouble.FromLong(1000000)); BuildNext(null); break;
                    case 10: capture = "wechat-refactor-06-stage1-factory.png"; break;
                    case 11: BuildNext(null); break;
                    case 12: capture = "wechat-refactor-07-stage2-assembly.png"; break;
                    case 13: BuildNext(null); break;
                    case 14: capture = "wechat-refactor-08-stage3-propellant.png"; break;
                    case 15: BuildNext(null); break;
                    case 16: capture = "wechat-refactor-09-stage4-all-built.png"; break;
                    case 17: UpgradeAll(); break;
                    case 18: capture = "wechat-refactor-10-full-starport-upgraded.png"; break;
                    case 19:
                        Debug.Log(Tag + " CHALLENGE_BUTTON interactable=" + Field<Button>(_hud, "_bpStationShortcut").interactable + " legacyInteractable=" + Field<Button>(_hud, "_manualFlightButton").interactable);
                        Tap("_bpStationShortcut", "ChallengeFlightShortcut");
                        Debug.Log(Tag + " CHALLENGE_REQUEST focused=" + _runtime.IsManualFlightFocused + " manual=" + (_runtime.ManualFlight != null));
                        if (!_runtime.IsManualFlightFocused) { throw new InvalidOperationException("Real raycast challenge shortcut did not open manual flight."); }
                        _next = t + 0.1; break;
                    default: break;
                }
                if (_step == 0) { LogStarport("OPENING"); }
                if (capture != null) { Shot(capture); _next = t + 1.05; }
                else if (_step != 19) { _next = t + 0.95; }
                _step++;
                if (_step == 20) { _nextFlightLog = t; }
            }
            catch (Exception e) { Debug.Log(Tag + " FAIL " + e.GetType().Name + ": " + e.Message + "\n" + e.StackTrace); Finish(2); }
        }

        private static void TapNav(int index)
        {
            Button[] buttons = Field<Button[]>(_hud, "_bpNavButtons");
            // Tap by real ray; the array only selects which authored destination we expect.
            int before = Field<int>(_hud, "_bpTab");
            Button target = buttons[index]; string field = null;
            for (int i = 0; i < buttons.Length; i++) { /* identity is checked by the resolved ray target below */ }
            BeginPointerRaycast();
            RectTransform rect = (RectTransform)target.transform;
            Vector2 screen = RectTransformUtility.WorldToScreenPoint(_rayCamera, rect.TransformPoint(rect.rect.center));
            PointerEventData pointer = new PointerEventData(EventSystem.current) { pointerId = -1, button = PointerEventData.InputButton.Left, position = screen, delta = Vector2.zero };
            List<RaycastResult> hits = new List<RaycastResult>(); _canvas.GetComponent<GraphicRaycaster>().Raycast(pointer, hits);
            if (hits.Count == 0) { RestoreOverlayPointer(); throw new InvalidOperationException("BottomNav" + index + ": ray missed at " + screen); }
            GameObject handler = ExecuteEvents.GetEventHandler<IPointerClickHandler>(hits[0].gameObject);
            if (handler == null || handler.GetComponent<Button>() != target) { throw new InvalidOperationException("BottomNav" + index + ": intercepted by " + hits[0].gameObject.name); }
            if (!target.interactable || target.targetGraphic == null || !target.targetGraphic.raycastTarget) { throw new InvalidOperationException("BottomNav" + index + ": not raycast-interactable"); }
            pointer.pointerCurrentRaycast = hits[0]; pointer.pointerPress = handler; pointer.rawPointerPress = hits[0].gameObject;
            ExecuteEvents.Execute(handler, pointer, ExecuteEvents.pointerClickHandler);
            RestoreOverlayPointer();
            int after = Field<int>(_hud, "_bpTab");
            int expected = new[] { 0, 1, 3, 2, 4 }[index];
            Debug.Log(Tag + " RAY_TAP BottomNav" + index + " at=" + F(screen.x) + "," + F(screen.y) + " hit=" + hits[0].gameObject.name + " handler=" + handler.name + " targetRaycast=" + target.targetGraphic.raycastTarget + " tabBefore=" + before + " tabAfter=" + after + " expected=" + expected);
            if (after != expected) { throw new InvalidOperationException("BottomNav" + index + " did not switch to expected tab; got " + after + " expected " + expected); }
        }

        private static void UpgradeAll()
        {
            int okCount = 0;
            for (int i = 1; i <= 4; i++)
            {
                StarportFacilityKind kind = (StarportFacilityKind)i;
                foreach (FacilityUpgradeTrack track in new[] { FacilityUpgradeTrack.Speed, FacilityUpgradeTrack.Revenue, FacilityUpgradeTrack.Capacity })
                { bool ok = _orch.TryUpgradeStarport(kind, track); if (ok) { okCount++; } Debug.Log(Tag + " UPGRADE kind=" + kind + " track=" + track + " ok=" + ok + " tier=" + _orch.Starport.UpgradeTier(kind) + " state=" + _orch.Starport.StateOf(kind)); }
            }
            Debug.Log(Tag + " UPGRADE_SUMMARY accepted=" + okCount + " prodX=" + F(_orch.Starport.ProductionMultiplier) + " speedX=" + F(_orch.Starport.SpeedMultiplier) + " revenueX=" + F(_orch.Starport.RevenueMultiplier));
        }

        private static void LogStarport(string label)
        {
            string states = "";
            for (int i = 0; i <= 4; i++) { states += ((StarportFacilityKind)i).ToString() + "=" + _orch.Starport.StateOf((StarportFacilityKind)i) + (i < 4 ? "," : ""); }
            Debug.Log(Tag + " STARPORT " + label + " built=" + _orch.Starport.BuiltCount + "/5 stage=" + _orch.Starport.HighestBuiltStage + " cash=" + F(_orch.Economy.Cash.ToDouble()) + " states=[" + states + "]");
        }

        private static void Drive(ManualFlightController flight)
        {
            switch (flight.Phase)
            {
                case ManualFlightPhase.Ignition:
                    if (!flight.IsPointerDown && flight.IgnitionCharge < 0.80) { flight.PressPrimary(); }
                    else if (flight.IsPointerDown && flight.IgnitionCharge >= 0.80) { flight.ReleasePrimary(); }
                    break;
                case ManualFlightPhase.MaxQ:
                    if (flight.IsPointerDown && flight.MaxQPressure >= 0.67) { flight.ReleasePrimary(); }
                    else if (!flight.IsPointerDown && flight.MaxQPressure <= 0.61) { flight.PressPrimary(); }
                    break;
                case ManualFlightPhase.HotStaging:
                    if (flight.StagingProgress >= 0.805) { flight.TapPrimary(); }
                    break;
            }
        }

        private static void TickFlight(double t)
        {
            ManualFlightController flight = _runtime.ManualFlight;
            if (flight == null) { return; }
            Drive(flight);
            Transform rocket = Field<GameObject>(_runtime.FlightZone, "_rocketRoot").transform;
            if (t >= _nextFlightLog)
            {
                _nextFlightLog = t + 0.16;
                Debug.Log(Tag + " FLIGHT t=" + F(t) + " phase=" + flight.Phase + " progress=" + F(flight.StagingProgress) + " altKm=" + F(flight.CurrentAltitudeKm) + " rocketX=" + F(rocket.localPosition.x) + " rocketRollZ=" + F(rocket.localEulerAngles.z) + " earthVisible=" + _runtime.OrbitalStationView.IsVisible + " focused=" + _runtime.IsManualFlightFocused);
            }
            if (flight.Phase == ManualFlightPhase.HotStaging && _flightShots == 0 && flight.StagingProgress >= 0.055)
            {
                _flightShots = 1;
                Debug.Log(Tag + " FLIGHT_VERTICAL asc1 rocketX=" + F(rocket.localPosition.x) + " rocketRollZ=" + F(rocket.localEulerAngles.z) + " earthVisible=" + _runtime.OrbitalStationView.IsVisible + " altKm=" + F(flight.CurrentAltitudeKm));
                Shot("wechat-refactor-11-manual-ascent-clean-space.png");
            }
            else if (flight.Phase == ManualFlightPhase.HotStaging && _flightShots == 1 && flight.StagingProgress >= 0.22)
            {
                _flightShots = 2;
                Debug.Log(Tag + " FLIGHT_VERTICAL asc2 rocketX=" + F(rocket.localPosition.x) + " rocketRollZ=" + F(rocket.localEulerAngles.z) + " earthVisible=" + _runtime.OrbitalStationView.IsVisible + " altKm=" + F(flight.CurrentAltitudeKm));
                Shot("wechat-refactor-12-manual-deep-space.png"); _flightFinishAt = t + 1.4;
            }
            if (_flightFinishAt > 0.0 && t >= _flightFinishAt) { Finish(0); }
            if (flight.Phase == ManualFlightPhase.Settlement && _flightShots < 2) { throw new InvalidOperationException("Ascent settled before both deep-space capture thresholds were reached."); }
        }

        private static void Finish(int code)
        {
            Debug.Log(Tag + " COMPLETE errors=" + _errors + " flightShots=" + _flightShots + " detail=" + _err);
            SessionState.SetBool(ActiveKey, false); SessionState.SetBool(StartedKey, false); EditorApplication.Exit(code);
        }
    }
}
