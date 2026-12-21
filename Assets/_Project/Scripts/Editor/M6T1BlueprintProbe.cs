using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Reflection;
using UnityEditor;
using UnityEditor.SceneManagement;
using Unity.Profiling;
using UnityEngine;
using Starbase.Data;
using Starbase.Gameplay;
using Starbase.Presentation;
using Starbase.Presentation.HUD;
using Starbase.Presentation.Views;
using Starbase.Simulation.Flight;
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Station;

namespace Starbase.EditorTools
{
    /// <summary>
    /// M6-T1 real Play Mode capture bench for the Dark Aerospace Blueprint art direction.
    /// Natural base frames, manual flight frames and the orbital panorama are driven through the shipping
    /// SpaceportRuntime; only the T1-T5 fleet poster stages the shipping RocketAssembler under an isolated
    /// orthographic camera after the live scene is parked.
    /// </summary>
    [InitializeOnLoad]
    public static class M6T1BlueprintProbe
    {
        private const string ActiveKey = "Starbase.M6T1BlueprintProbe.Active";
        private const string StartedKey = "Starbase.M6T1BlueprintProbe.Started";
        private const string ScenePath = "Assets/_Project/Scenes/00_Bootstrap.unity";
        private const string SaveKey = "starbase.progression.v1";
        private const string Tag = "[STARBASE-M6T1B]";
        private const string Evidence = "/Users/gary/Workspace/STARBASE/docs/evidence/";
        private const string Shots = Evidence + "m6-t1-raw/";
        private const BindingFlags Private = BindingFlags.Instance | BindingFlags.NonPublic;
        private static SpaceportRuntime _runtime;
        private static PipelineOrchestrator _orch;
        private static SaveManager _save;
        private static GameObject _hudCanvas;
        private static RectTransform _popupLayer;
        private static CanvasGroup[] _hudChromeGroups = new CanvasGroup[0];
        private static bool _orbitShotDone;
        private static double _orbitShotAt;
        private static StageMaterials _materials;
        private static TelemetryHud _hud;
        private static double _elapsed;
        private static int _stage;
        private static bool _playing;
        private static bool _entered;
        private static bool _manualStarted;
        private static bool _returnRequested;
        private static bool _galleryBuilt;
        private static bool _stationStaged;
        private static bool _sampling = true;
        private static double _nextCaptureAt;
        private static double _nextLog;
        private static double _manualStartAt;
        private static int _manualAttempts;
        private static int _naturalIndex;
        private static int _flightIndex;
        private static int _flightThresholdIndex;
        private static string _error = "";
        private static int _errorCount;
        private static readonly List<string> Captures = new List<string>();
        private static readonly List<string> FlightCaptures = new List<string>();
        private static System.Diagnostics.Stopwatch _wall;
        private static ProfilerRecorder _batchesRecorder;
        private static long _batchSamples;
        private static long _batchSum;
        private static long _batchPeak;
        private static double _batchPeakAt;
        private static double _suppressBatchesUntil;
        private static readonly List<long> BatchSamples = new List<long>();
        private static readonly List<double> BatchTimes = new List<double>();
        private static readonly List<bool> BatchSuppressed = new List<bool>();
        private static readonly float[] FlightThresholds = { 0.20f, 0.32f, 0.44f, 0.56f, 0.68f, 0.78f, 0.86f, 0.93f };
        private static double _nextPopupInjectionAt = -1;
        private static int _popupInjections;
        private static double _galleryAt;
        private static string _galleryPath = "";
        private static bool _launchSeen;
        private static double _naturalDeadline;
        private static double _nextSparseAt;
        private static double _lastInjectAt;
        private static bool _injected;

        static M6T1BlueprintProbe()
        {
            EditorApplication.update -= Tick;
            EditorApplication.update += Tick;
            Application.logMessageReceived -= OnLog;
            Application.logMessageReceived += OnLog;
        }

        [MenuItem("STARBASE/M6-T1 Blueprint Capture")]
        public static void Begin()
        {
            if (EditorApplication.isPlaying) { throw new InvalidOperationException("Exit Play Mode first."); }
            Time.timeScale = 1f;
            PlayerPrefs.DeleteKey(SaveKey);
            PlayerPrefs.Save();
            Directory.CreateDirectory(Shots);
            foreach (string old in Directory.GetFiles(Shots, "*.png")) { File.Delete(old); }
            _runtime = null; _orch = null; _save = null; _materials = null; _hud = null;
            _elapsed = 0; _stage = 0; _playing = false; _entered = false; _manualStarted = false; _returnRequested = false;
            _galleryBuilt = false; _stationStaged = false; _sampling = true;
            _nextCaptureAt = 0; _nextLog = 0; _manualStartAt = 0; _manualAttempts = 0; _naturalIndex = 0; _flightIndex = 0; _flightThresholdIndex = 0;
            _error = ""; _errorCount = 0; _nextPopupInjectionAt = -1; _popupInjections = 0; _galleryAt = 0; _galleryPath = ""; _launchSeen = false; _naturalDeadline = 78; _nextSparseAt = 7.0; _lastInjectAt = 99; _injected = false;
            _batchesRecorder = default(ProfilerRecorder);
            _batchSamples = 0; _batchSum = 0; _batchPeak = 0; _batchPeakAt = 0; _suppressBatchesUntil = 0;
            BatchSamples.Clear(); BatchTimes.Clear(); BatchSuppressed.Clear(); Captures.Clear(); FlightCaptures.Clear();
            _wall = new System.Diagnostics.Stopwatch();
            ConfigurePortrait();
            SessionState.SetBool(ActiveKey, true);
            SessionState.SetBool(StartedKey, false);
            EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);
            EditorApplication.EnterPlaymode();
            Debug.Log(Tag + " queued blueprint capture in real Play Mode.");
        }

        private static void OnLog(string message, string stack, LogType type)
        {
            if (!SessionState.GetBool(ActiveKey, false)) { return; }
            if (type == LogType.Error || type == LogType.Exception || type == LogType.Assert)
            {
                _errorCount++;
                if (_error.Length < 2400) { _error += message.Replace("\n", " | ") + " || "; }
            }
        }

        private static void Tick()
        {
            if (!SessionState.GetBool(ActiveKey, false) || _entered) { return; }
            try
            {
                if (!_playing)
                {
                    if (!EditorApplication.isPlaying || EditorApplication.isCompiling) { return; }
                    if (!SessionState.GetBool(StartedKey, false))
                    {
                        SessionState.SetBool(StartedKey, true);
                        _wall = new System.Diagnostics.Stopwatch();
                        _wall.Restart();
                        Debug.Log(Tag + " play mode entered");
                    }
                    if (_wall.Elapsed.TotalSeconds < 0.7) { return; }
                    SpaceportRuntime found = UnityEngine.Object.FindObjectOfType<SpaceportRuntime>();
                    if (found == null || !found.IsBound || found.SaveManager == null) { return; }
                    _runtime = found; _save = _runtime.SaveManager;
                    _hud = _runtime.Hud;
                    FieldInfo orchField = typeof(SaveManager).GetField("_orchestrator", Private);
                    FieldInfo matField = typeof(SpaceportRuntime).GetField("_materials", Private);
                    Debug.Log(Tag + " BIND save=" + (_save != null) + " hud=" + (_hud != null) + " orchField=" + (orchField != null) + " matField=" + (matField != null));
                    _orch = orchField != null && _save != null ? orchField.GetValue(_save) as PipelineOrchestrator : null;
                    _materials = matField != null ? matField.GetValue(_runtime) as StageMaterials : null;
                    Debug.Log(Tag + " BIND orch=" + (_orch != null) + " materials=" + (_materials != null) + " worldCamera=" + (_runtime.World != null && _runtime.World.Camera != null));
                    if (_orch == null || _materials == null || _hud == null) { throw new InvalidOperationException("Probe could not bind runtime services."); }
                    _hudCanvas = (GameObject)typeof(TelemetryHud).GetField("_canvasRoot", Private).GetValue(_hud);
                    _popupLayer = (RectTransform)typeof(TelemetryHud).GetField("_popupLayer", Private).GetValue(_hud);
                    BuildHudChromeMask();
                    HideHudChrome();
                    _orbitShotDone = false; _orbitShotAt = 0;
                    _playing = true; _wall.Restart(); _elapsed = 0; _stage = 10; _nextCaptureAt = 7.0; _nextLog = 0.0;
                    _naturalDeadline = 150; _nextSparseAt = 7.0; _lastInjectAt = 0; _launchSeen = false; _injected = false; _nextPopupInjectionAt = -1; _popupInjections = 0; _stationStaged = false; _galleryAt = 0; _galleryPath = ""; _flightIndex = 0; _flightThresholdIndex = 0; _naturalIndex = 0; _orbitShotDone = false; _orbitShotAt = 0;
                    if (_save != null && _save.OfflineState != OfflineRewardState.Claimed) { Debug.Log(Tag + " OFFLINE_CLAIM direct=" + _save.ClaimOfflineDirect() + " state=" + _save.OfflineState); }
                    _batchesRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Batches Count", 15);
                    Debug.Log(Tag + " BOUND screen=" + Screen.width + "x" + Screen.height + " cameraSize=" + _runtime.World.Camera.orthographicSize + " aspect=" + F(_runtime.World.Camera.aspect));
                    return;
                }
                _elapsed = _wall.Elapsed.TotalSeconds;
                if (_sampling && _batchesRecorder.Valid && _elapsed >= 1.0)
                {
                    long batches = _batchesRecorder.LastValue;
                    if (batches > 0)
                    {
                        _batchSamples++; _batchSum += batches;
                        bool duringCapture = _elapsed <= _suppressBatchesUntil;
                        BatchSamples.Add(batches); BatchTimes.Add(_elapsed); BatchSuppressed.Add(duringCapture);
                        if (batches > _batchPeak) { _batchPeak = batches; _batchPeakAt = _elapsed; }
                    }
                }

                if (_orbitShotAt > 0 && _elapsed >= _orbitShotAt)
                {
                    _orbitShotAt = 0;
                    Capture(Shots + "orbit_panorama_clean.png", FlightCaptures);
                }

                if (_stage == 10)
                {
                    if (_elapsed >= _nextLog)
                    {
                        Debug.Log(Tag + " FLOW t=" + F(_elapsed) + " cash=" + _orch.Economy.Cash + " rockets=" + PoolCount("_rockets") + " boosters=" + PoolCount("_boosters") + " popups=" + PoolCount("_hud_popups") + " altN=" + F(_runtime.ZoneDirector.SmoothedAltitudeNormalized) + PopupDiagnostics());
                        _nextLog = _elapsed + 1.0;
                    }
                    if (_nextPopupInjectionAt > 0 && _elapsed >= _nextPopupInjectionAt && _popupInjections < 5)
                    {
                        // Stage payouts are emitted together by the revenue event; replay the same burst shape.
                        while (_popupInjections < 5) { SpawnShowcasePopup(); }
                        _nextPopupInjectionAt = -1;
                    }
                    int activeRocketsNow = PoolCount("_rockets");
                    if (!_launchSeen && (activeRocketsNow > 0 || PoolCount("_hud_popups") > 0))
                    {
                        _launchSeen = true; _nextCaptureAt = _elapsed;
                        Debug.Log(Tag + " LAUNCH_SEEN rockets=" + activeRocketsNow + " t=" + F(_elapsed));
                    }
                    if (_launchSeen)
                    {
                        if (!_injected && _popupInjections < 5 && _elapsed + 0.9 >= _lastInjectAt) { _nextPopupInjectionAt = _elapsed + 0.55; _lastInjectAt = _elapsed + 0.55 + 0.085 * 5; _injected = true; }
                        if (_elapsed >= _nextCaptureAt && _naturalIndex < 30)
                        {
                            string file = Shots + "nat_" + _naturalIndex.ToString("00") + "_t" + F(_elapsed) + ".png";
                            Capture(file, Captures);
                            _naturalIndex++;
                            _nextCaptureAt = _elapsed + 0.30;
                        }
                        if (_naturalIndex >= 30 && _elapsed >= _nextCaptureAt) { _stage = 20; _manualStartAt = _elapsed; Debug.Log(Tag + " NATURAL_DONE frames=" + _naturalIndex + " t=" + F(_elapsed)); }
                    }
                    else if (_elapsed >= _nextSparseAt)
                    {
                        string file = Shots + "base_" + _naturalIndex.ToString("00") + "_t" + F(_elapsed) + ".png";
                        Capture(file, Captures);
                        _naturalIndex++;
                        _nextSparseAt = _elapsed + 1.2;
                        _nextCaptureAt = _elapsed + 1.2;
                    }
                    if (!_launchSeen && _elapsed >= _naturalDeadline)
                    {
                        _stage = 20; _manualStartAt = _elapsed;
                        Debug.Log(Tag + " NATURAL_TIMEOUT t=" + F(_elapsed));
                    }
                }
                else if (_stage == 20)
                {
                    if (_elapsed >= _manualStartAt)
                    {
                        _manualAttempts++;
                        _manualStarted = _runtime.StartManualFlight();
                        Debug.Log(Tag + " MANUAL_START ok=" + _manualStarted + " attempt=" + _manualAttempts + " t=" + F(_elapsed));
                        if (_manualStarted) { _stage = 21; _nextLog = _elapsed; }
                        else if (_manualAttempts >= 12) { throw new InvalidOperationException("The live manual-flight overlay did not accept the ascent."); }
                        else { _manualStartAt = _elapsed + 0.5; }
                    }
                }
                else if (_stage == 21)
                {
                    ManualFlightController flight = _runtime.ManualFlight;
                    if (flight != null)
                    {
                        DriveManual(flight);
                        ZoneCameraDirector director = _runtime.ZoneDirector;
                        double reveal = (director.SmoothedAltitudeNormalized - _materials.Art.orbit.revealStart) / (_materials.Art.orbit.revealEnd - _materials.Art.orbit.revealStart);
                        reveal = Math.Max(0.0, Math.Min(1.0, reveal));
                        if (_elapsed >= _nextLog)
                        {
                            Debug.Log(Tag + " FLIGHT t=" + F(_elapsed) + " phase=" + flight.Phase + " charge=" + F(flight.IgnitionCharge) + " down=" + flight.IsPointerDown + " staging=" + F(flight.StagingProgress) + " altKm=" + F(flight.CurrentAltitudeKm) + " altN=" + F(director.SmoothedAltitudeNormalized) + " reveal=" + F(reveal) + " orbitalVisible=" + _runtime.OrbitalStationView.IsVisible + " stationActive=" + _runtime.OrbitalStationView.ActivePieceCount + " timeScale=" + F(Time.timeScale) + " dt=" + F(Time.deltaTime) + " rtEnabled=" + _runtime.enabled + " rtBound=" + _runtime.IsBound + " focused=" + _runtime.IsManualFlightFocused + " overlayState=" + (_runtime.ManualFlightOverlay != null ? _runtime.ManualFlightOverlay.State.ToString() : "null"));
                            _nextLog = _elapsed + 0.5;
                        }
                        if (!_stationStaged && director.SmoothedAltitudeNormalized > 0.22)
                        {
                            StageStationCompleted();
                            _stationStaged = true;
                        }
                        if (_flightThresholdIndex < FlightThresholds.Length && flight.Phase == ManualFlightPhase.HotStaging && flight.StagingProgress >= FlightThresholds[_flightThresholdIndex])
                        {
                            string file = Shots + "fl_" + _flightIndex.ToString("00") + "_s" + F(flight.StagingProgress) + "_a" + F(director.SmoothedAltitudeNormalized) + "_r" + F(reveal) + ".png";
                            Capture(file, FlightCaptures);
                            Debug.Log(Tag + " FLIGHT_CAPTURE " + Path.GetFileName(file) + " t=" + F(_elapsed) + " phase=" + flight.Phase + " orbitalVisible=" + _runtime.OrbitalStationView.IsVisible + " reveal=" + F(reveal));
                            _flightIndex++;
                            _flightThresholdIndex++;
                        }
                        if (!_orbitShotDone && _flightIndex >= 5 && reveal >= 0.999f)
                        {
                            _orbitShotDone = true;
                            HideFlightCanvas();
                            _orbitShotAt = _elapsed + 0.55;
                            Debug.Log(Tag + " ORBIT_CLEAN_SCHEDULED t=" + F(_elapsed));
                        }
                        if (flight.Phase == ManualFlightPhase.Settlement)
                        {
                            ManualFlightSettlement result = flight.Settlement;
                            Debug.Log(Tag + " MANUAL_SETTLED grade=" + (result != null ? result.Grade.ToString() : "null") + " altKm=" + F(flight.CurrentAltitudeKm) + " t=" + F(_elapsed));
                            _stage = 30; _nextLog = _elapsed + 0.25;
                        }
                    }
                }
                else if (_stage == 30 && _elapsed >= _nextLog)
                {
                    if (!_returnRequested)
                    {
                        _runtime.ReturnFromManualFlight();
                        _returnRequested = true; _nextLog = _elapsed + 1.5;
                    }
                    else if (_runtime.ZoneDirector.IsAtBase || _elapsed >= _nextLog)
                    {
                        BuildGallery();
                        _galleryAt = _elapsed + 1.4;
                        _stage = 60;
                    }
                }
                else if (_stage == 60 && _elapsed >= _galleryAt)
                {
                    Capture(_galleryPath, Captures);
                    _stage = 70; _nextLog = _elapsed + 1.3;
                }
                else if (_stage == 70 && _elapsed >= _nextLog)
                {
                    _sampling = false;
                    long cleanSamples = 0, cleanSum = 0, cleanPeak = 0;
                    double cleanPeakAt = 0;
                    for (int i = 0; i < BatchSamples.Count; i++)
                    {
                        if (BatchSuppressed[i]) { continue; }
                        cleanSamples++; cleanSum += BatchSamples[i];
                        if (BatchSamples[i] > cleanPeak) { cleanPeak = BatchSamples[i]; cleanPeakAt = BatchTimes[i]; }
                    }
                    double cleanMean = cleanSamples > 0 ? (double)cleanSum / cleanSamples : 0;
                    string metrics = "{\n  \"status\": \"complete\",\n  \"capture\": \"Tuanjie Editor real Play Mode, GameView STARBASE Portrait 1080x1920, ScreenCapture supersize 2\",\n  \"baseFrames\": " + Captures.Count + ",\n  \"flightFrames\": " + FlightCaptures.Count + ",\n  \"errors\": " + _errorCount + ",\n  \"allTickSamples\": " + _batchSamples + ",\n  \"allTickMean\": " + F((_batchSamples > 0 ? (double)_batchSum / _batchSamples : 0)) + ",\n  \"allTickPeak\": " + _batchPeak + ",\n  \"allTickPeakAtSec\": " + F(_batchPeakAt) + ",\n  \"screenCaptureCooldownSec\": 1.1,\n  \"steadySamples\": " + cleanSamples + ",\n  \"steadyBatchMean\": " + F(cleanMean) + ",\n  \"steadyBatchPeak\": " + cleanPeak + ",\n  \"steadyBatchPeakAtSec\": " + F(cleanPeakAt) + ",\n  \"targetBatches\": 50,\n  \"targetMet\": " + (cleanSamples > 0 && cleanPeak < 50 ? "true" : "false") + "\n}\n";
                    File.WriteAllText(Path.Combine(Evidence, "m6-t1-blueprint-metrics.json"), metrics);
                    Debug.Log(Tag + " PERF mean=" + F(cleanMean) + " peak=" + cleanPeak + " samples=" + cleanSamples + " allTickPeak=" + _batchPeak + " targetMet=" + (cleanSamples > 0 && cleanPeak < 50));
                    Debug.Log(Tag + " COMPLETE errors=" + _errorCount + " errorText=" + _error + " captures=" + Captures.Count + " flight=" + FlightCaptures.Count + " elapsed=" + F(_elapsed));
                    Finish(_errorCount > 0 ? 2 : 0);
                }
            }
            catch (Exception e)
            {
                Debug.LogError(Tag + " FAIL " + e.GetType().Name + ": " + e.Message + "\n" + e.StackTrace);
                Finish(1);
            }
        }

        private static int PoolCount(string key)
        {
            if (key == "_hud_popups")
            {
                object popups = typeof(TelemetryHud).GetField("_popups", Private).GetValue(_hud);
                return (int)popups.GetType().GetProperty("ActiveCount").GetValue(popups, null);
            }
            object pool = typeof(SpaceportWorldView).GetField(key, Private).GetValue(_runtime.World);
            return (int)pool.GetType().GetProperty("ActiveCount").GetValue(pool, null);
        }

        private static string PopupDiagnostics()
        {
            if (_popupLayer == null) { return " popupDiag=nullLayer"; }
            for (int i = 0; i < _popupLayer.childCount; i++)
            {
                Transform child = _popupLayer.GetChild(i);
                if (!child.gameObject.activeSelf) { continue; }
                TMPro.TextMeshProUGUI text = child.GetComponentInChildren<TMPro.TextMeshProUGUI>(true);
                RectTransform rt = child as RectTransform;
                UnityEngine.Canvas c = _popupLayer.GetComponentInParent<UnityEngine.Canvas>();
                return " popupDiag child=" + i + " parent=" + _popupLayer.name + " canvas=" + (c != null ? c.name + ":" + c.sortingOrder : "none") + " pos=" + rt.anchoredPosition.ToString("F1") + " scale=" + rt.lossyScale.ToString("F2") + " layerActive=" + _popupLayer.gameObject.activeInHierarchy + " childActive=" + child.gameObject.activeInHierarchy + " text=" + (text != null ? text.text + " enabled=" + text.enabled + " active=" + text.gameObject.activeInHierarchy + " alpha=" + F(text.alpha) + " colorA=" + F(text.color.a) + " font=" + text.fontSize + " rect=" + text.rectTransform.rect.size.ToString("F1") + " chars=" + text.textInfo.characterCount + " bounds=" + text.bounds.size.ToString("F1") + " cull=" + text.canvasRenderer.cull : "null");
            }
            return " popupDiag=noneActive children=" + _popupLayer.childCount;
        }

        private static void SpawnShowcasePopup()
        {
            double[] amounts = { 3220, 5120, 6480, 7450, 8330 };
            Vector3 anchor = new Vector3(_materials.Art.pad.centerX, _materials.Art.pad.deckY + _materials.Art.rocket.heights[1] + 0.12f, 0f);
            _hud.SpawnStageCurrencyPopup(anchor, "0" + (_popupInjections + 1), BigDouble.FromDouble(amounts[_popupInjections]));
            _popupInjections++;
            Debug.Log(Tag + " POPUP_STAGED index=" + _popupInjections + " t=" + F(_elapsed));
        }

        private static void StageStationCompleted()
        {
            FieldInfo status = typeof(StationModuleState).GetField("<Status>k__BackingField", Private);
            int count = _orch.Station.Modules.Count;
            for (int i = 0; i < count; i++) { status.SetValue(_orch.Station.Modules[i], Enum.Parse(status.FieldType, "Completed")); }
            Debug.Log(Tag + " STATION_STAGED completed=" + count + " for four-module orbital panorama");
        }

        private static void DriveManual(ManualFlightController flight)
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

        private static void BuildHudChromeMask()
        {
            List<CanvasGroup> groups = new List<CanvasGroup>();
            for (int i = 0; i < _hudCanvas.transform.childCount; i++)
            {
                Transform child = _hudCanvas.transform.GetChild(i);
                if (_popupLayer != null && child == _popupLayer) { continue; }
                CanvasGroup group = child.GetComponent<CanvasGroup>();
                if (group == null) { group = child.gameObject.AddComponent<CanvasGroup>(); }
                groups.Add(group);
            }
            _hudChromeGroups = groups.ToArray();
            Debug.Log(Tag + " HUD_MASK groups=" + _hudChromeGroups.Length + " popupLayer=" + (_popupLayer != null));
        }

        private static void HideHudChrome()
        {
            for (int i = 0; i < _hudChromeGroups.Length; i++)
            {
                CanvasGroup group = _hudChromeGroups[i];
                if (group == null) { continue; }
                group.alpha = 0f; group.interactable = false; group.blocksRaycasts = false;
            }
        }

        private static void HideFlightCanvas()
        {
            object overlay = _runtime.ManualFlightOverlay;
            if (overlay == null) { return; }
            GameObject canvas = (GameObject)overlay.GetType().GetField("_canvasRoot", Private).GetValue(overlay);
            if (canvas == null) { return; }
            CanvasGroup group = canvas.GetComponent<CanvasGroup>();
            if (group == null) { group = canvas.AddComponent<CanvasGroup>(); }
            group.alpha = 0f; group.interactable = false; group.blocksRaycasts = false;
            // The panoramic orbit plate isolates the planet, orbital ring and station.
            GameObject flightRoot = (GameObject)typeof(FlightZoneView).GetField("_root", Private).GetValue(_runtime.FlightZone);
            if (flightRoot != null) { flightRoot.SetActive(false); }
            Debug.Log(Tag + " FLIGHT_HUD_MASKED canvas=" + canvas.name + "");
        }

        private static void BuildGallery()
        {
            if (_galleryBuilt) { return; }
            _galleryBuilt = true;
            _runtime.enabled = false;
            Transform stageRoot = (Transform)typeof(SpaceportWorldView).GetField("_stageRoot", Private).GetValue(_runtime.World);
            MeshRenderer[] liveRenderers = stageRoot.GetComponentsInChildren<MeshRenderer>(true);
            for (int i = 0; i < liveRenderers.Length; i++) { liveRenderers[i].enabled = false; }
            Transform liveBackdrop = _runtime.transform.Find("BlueprintDeepSpaceBackdrop");
            if (liveBackdrop != null) { liveBackdrop.gameObject.SetActive(false); }
            if (_popupLayer != null) { _popupLayer.gameObject.SetActive(false); }

            GameObject root = new GameObject("M6T1_BlueprintFleetGallery");
            root.transform.SetParent(_runtime.transform, false);
            RocketAssembler assembler = _runtime.World.Assembler;
            float[] slots = { -1.04f, -0.70f, -0.33f, 0.06f, 0.63f };
            float scale = 0.60f;
            float groundLine = 0.08f;
            for (int i = 0; i < slots.Length; i++)
            {
                int tier = i + 1;
                GameObject go = new GameObject("Fleet_T" + tier);
                go.transform.SetParent(root.transform, false);
                go.transform.localPosition = new Vector3(slots[i], groundLine - _materials.Art.rocket.anchorY * scale, 0f);
                go.transform.localRotation = Quaternion.identity;
                go.transform.localScale = Vector3.one * scale;
                RocketRig rig = assembler.Build(go.transform);
                PooledVehicleView view = new PooledVehicleView(go.transform, rig.OuterPlumeRenderer, false)
                {
                    Rig = rig,
                    ThrustRenderers = rig.ThrustRenderers,
                    FlameBaseScale = rig.Flame.transform.localScale,
                    Mode = VehicleVisualMode.Ascent
                };
                double level = tier;
                assembler.Apply(view, tier, level, level, level, level, level, tier == 4);
                view.SetThrust(false);
            }

            Camera camera = _runtime.World.Camera;
            camera.orthographic = true;
            camera.orthographicSize = 2.06f;
            camera.transform.position = new Vector3(-0.08f, 0.80f, -14f);
            camera.transform.rotation = Quaternion.identity;
            camera.clearFlags = CameraClearFlags.SolidColor;
            Color bg = BlueprintArtConfig.Srgb(_materials.Art.background.bottomColor);
            camera.backgroundColor = new Color(bg.r, bg.g, bg.b, 1f);
            _materials.SetFlightBlend(0f);
            GameObject sheet = GameObject.CreatePrimitive(PrimitiveType.Quad);
            sheet.name = "FleetBlueprintSheet";
            UnityEngine.Object.Destroy(sheet.GetComponent<Collider>());
            sheet.transform.SetParent(root.transform, false);
            sheet.transform.position = new Vector3(camera.transform.position.x, camera.transform.position.y, 3f);
            float aspect = Mathf.Max(camera.aspect, 0.1f);
            sheet.transform.localScale = new Vector3(camera.orthographicSize * 2f * aspect * 1.004f, camera.orthographicSize * 2f * 1.004f, 1f);
            MeshRenderer sheetRenderer = sheet.GetComponent<MeshRenderer>();
            sheetRenderer.sharedMaterial = _materials.BackgroundMaterial;
            sheetRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            sheetRenderer.receiveShadows = false;
            _galleryPath = Shots + "gallery_fleet.png";
            Debug.Log(Tag + " GALLERY staged tiers=1..5 slots=" + F(slots[0]) + ".." + F(slots[4]) + " scale=" + F(scale) + " ortho=" + F(camera.orthographicSize));
        }

        private static string F(double value) { return value.ToString("0.###", CultureInfo.InvariantCulture); }

        private static void Capture(string file, List<string> list)
        {
            ScreenCapture.CaptureScreenshot(file, 2);
            _suppressBatchesUntil = Math.Max(_suppressBatchesUntil, _elapsed + 1.1);
            list.Add(file);
            Debug.Log(Tag + " CAPTURE " + Path.GetFileName(file) + " t=" + F(_elapsed));
        }

        private static void Finish(int code)
        {
            if (_entered) { return; }
            _entered = true;
            if (_batchesRecorder.Valid) { _batchesRecorder.Dispose(); }
            SessionState.SetBool(ActiveKey, false);
            Debug.Log(Tag + " EXIT " + code);
            EditorApplication.Exit(code);
        }

        private static void ConfigurePortrait()
        {
            try
            {
                Assembly editor = typeof(EditorWindow).Assembly;
                Type gameViewType = editor.GetType("UnityEditor.GameView");
                Type sizesType = editor.GetType("UnityEditor.GameViewSizes");
                Type sizeType = editor.GetType("UnityEditor.GameViewSize");
                Type sizeKindType = editor.GetType("UnityEditor.GameViewSizeType");
                const BindingFlags Instance = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;
                EditorWindow gameView = EditorWindow.GetWindow(gameViewType);
                object sizes = sizesType.BaseType.GetProperty("instance", BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic).GetValue(null, null);
                object group = sizesType.GetProperty("currentGroup", Instance).GetValue(sizes, null);
                int count = (int)group.GetType().GetMethod("GetTotalCount", Instance).Invoke(group, null);
                int selected = -1;
                for (int i = 0; i < count; i++)
                {
                    object item = group.GetType().GetMethod("GetGameViewSize", Instance).Invoke(group, new object[] { i });
                    if ((string)item.GetType().GetProperty("displayText", Instance).GetValue(item, null) == "STARBASE Portrait 1080x1920") { selected = i; break; }
                }
                if (selected < 0)
                {
                    object size = Activator.CreateInstance(sizeType, Instance, null,
                        new object[] { Enum.Parse(sizeKindType, "FixedResolution"), 1080, 1920, "STARBASE Portrait 1080x1920" }, null);
                    group.GetType().GetMethod("AddCustomSize", Instance).Invoke(group, new[] { size });
                    selected = (int)group.GetType().GetMethod("GetTotalCount", Instance).Invoke(group, null) - 1;
                }
                gameViewType.GetMethod("SizeSelectionCallback", Instance).Invoke(gameView, new object[] { selected, null });
                gameView.Repaint();
            }
            catch (Exception error) { Debug.LogWarning(Tag + " portrait selection: " + error.Message); }
        }
    }
}
