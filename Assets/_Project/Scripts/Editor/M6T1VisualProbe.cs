using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Reflection;
using UnityEditor;
using UnityEditor.SceneManagement;
using Unity.Profiling;
using UnityEngine;
using UnityEngine.Rendering;
using Starbase.Data;
using Starbase.Gameplay;
using Starbase.Presentation;
using Starbase.Presentation.Runtime;
using Starbase.Presentation.Views;
using Starbase.Simulation.Flight;
using Starbase.Simulation.Pipeline;

namespace Starbase.EditorTools
{
    /// <summary>
    /// Real Play Mode capture bench. The coastal and manual-ascent frames are driven through the
    /// shipping runtime; the fleet frame stages the shipping rig with its real materials, meshes
    /// and lights under an isolated orthographic camera after the live scene has been parked.
    /// </summary>
    [InitializeOnLoad]
    public static class M6T1VisualProbe
    {
        private const string ActiveKey = "Starbase.M6T1Probe.Active";
        private const string StartedKey = "Starbase.M6T1Probe.Started";
        private const string ScenePath = "Assets/_Project/Scenes/00_Bootstrap.unity";
        private const string SaveKey = "starbase.progression.v1";
        private const string Tag = "[STARBASE-M6T1]";
        private const string Evidence = "/Users/gary/Workspace/STARBASE/docs/evidence/";
        private const BindingFlags Private = BindingFlags.Instance | BindingFlags.NonPublic;
        private static SpaceportRuntime _runtime;
        private static PipelineOrchestrator _orch;
        private static SaveManager _save;
        private static StageMaterials _materials;
        private static double _elapsed;
        private static double _nextAt;
        private static double _nextLog;
        private static int _stage;
        private static bool _playing;
        private static bool _entered;
        private static bool _manualStarted;
        private static bool _midCaptured;
        private static bool _highCaptured;
        private static bool _returnRequested;
        private static bool _galleryBuilt;
        private static string _error = "";
        private static int _errorCount;
        private static readonly List<string> Captures = new List<string>();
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
        private static readonly List<string> BatchOutliers = new List<string>();

        static M6T1VisualProbe()
        {
            EditorApplication.update -= Tick;
            EditorApplication.update += Tick;
            Application.logMessageReceived -= OnLog;
            Application.logMessageReceived += OnLog;
        }

        [MenuItem("STARBASE/M6-T1 Visual Capture")]
        public static void Begin()
        {
            if (EditorApplication.isPlaying) { throw new InvalidOperationException("Exit Play Mode first."); }
            Time.timeScale = 1f;
            PlayerPrefs.DeleteKey(SaveKey);
            PlayerPrefs.Save();
            _runtime = null; _orch = null; _save = null; _materials = null;
            _elapsed = 0; _nextAt = 0; _nextLog = 0; _stage = 0;
            _playing = false; _entered = false; _manualStarted = false; _midCaptured = false; _highCaptured = false;
            _returnRequested = false; _galleryBuilt = false; _error = ""; _errorCount = 0;
            _batchesRecorder = default(ProfilerRecorder);
            _batchSamples = 0; _batchSum = 0; _batchPeak = 0; _batchPeakAt = 0;
            _suppressBatchesUntil = 0;
            BatchSamples.Clear(); BatchTimes.Clear(); BatchSuppressed.Clear(); BatchOutliers.Clear();
            Captures.Clear();
            _wall = new System.Diagnostics.Stopwatch();
            ConfigurePortrait();
            SessionState.SetBool(ActiveKey, true);
            SessionState.SetBool(StartedKey, false);
            EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);
            EditorApplication.EnterPlaymode();
            Debug.Log(Tag + " queued clean coastal capture in real Play Mode.");
        }

        private static void OnLog(string message, string stack, LogType type)
        {
            if (!SessionState.GetBool(ActiveKey, false)) { return; }
            if (type == LogType.Error || type == LogType.Exception || type == LogType.Assert)
            {
                _errorCount++;
                if (_error.Length < 1800) { _error += message.Replace("\n", " | ") + " || "; }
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
                    _orch = (PipelineOrchestrator)typeof(SaveManager).GetField("_orchestrator", Private).GetValue(_save);
                    _materials = (StageMaterials)typeof(SpaceportRuntime).GetField("_materials", Private).GetValue(_runtime);
                    _playing = true; _wall.Restart(); _elapsed = 0; _stage = 10; _nextAt = 12.28; _nextLog = 0.0;
                    _batchesRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Batches Count", 15);
                    Debug.Log(Tag + " BOUND screen=" + Screen.width + "x" + Screen.height + " orientation=" + Screen.orientation + " cameraOrtho=" + _runtime.World.IsStageVisible + " cameraSize=" + _runtime.World.Camera.orthographicSize + " cameraCenter=" + _runtime.World.Camera.transform.position);
                    return;
                }
                _elapsed = _wall.Elapsed.TotalSeconds;
                // Shipping runtime only: stop before the staged fleet poster replaces the live stage.
                if (_batchesRecorder.Valid && _stage < 30 && _elapsed >= 1.0)
                {
                    long batches = _batchesRecorder.LastValue;
                    if (batches > 0)
                    {
                        _batchSamples++;
                        _batchSum += batches;
                        bool duringCapture = _elapsed <= _suppressBatchesUntil;
                        BatchSamples.Add(batches); BatchTimes.Add(_elapsed); BatchSuppressed.Add(duringCapture);
                        if (batches > _batchPeak) { _batchPeak = batches; _batchPeakAt = _elapsed; }
                        if (batches >= 30)
                        {
                            BatchOutliers.Add("{\"t\":" + F(_elapsed) + ",\"batches\":" + batches + ",\"screenCapturePass\":" + (duringCapture ? "true" : "false") + "}");
                        }
                    }
                }

                if (_stage >= 10 && _stage < 50)
                {
                    Counts(out int rockets, out int boosters);
                    if (_elapsed >= _nextLog)
                    {
                        Debug.Log(Tag + " FLOW t=" + F(_elapsed) + " rockets=" + rockets + " boosters=" + boosters + " funds=" + _orch.Economy.Cash + " vabBusy=" + _orch.Vab.BusyBayCount);
                        _nextLog = _elapsed + 1.0;
                    }
                    if (_elapsed >= _nextAt)
                    {
                        switch (_stage)
                        {
                            case 10: Capture("m6-t1-natural-12.28.png"); _stage = 11; _nextAt = _elapsed + 0.34; break;
                            case 11: Capture("m6-t1-natural-12.62.png"); _stage = 12; _nextAt = _elapsed + 0.36; break;
                            case 12: Capture("m6-t1-natural-12.98.png"); _stage = 13; _nextAt = _elapsed + 0.40; break;
                            case 13: Capture("m6-t1-natural-13.38.png"); _stage = 14; _nextAt = _elapsed + 0.48; break;
                            case 14: Capture("m6-t1-natural-13.86.png"); _stage = 20; _nextAt = 0; break;
                        }
                    }
                }

                if (_stage == 20)
                {
                    if (!_manualStarted)
                    {
                        _manualStarted = _runtime.StartManualFlight();
                        Debug.Log(Tag + " MANUAL_START ok=" + _manualStarted + " t=" + F(_elapsed));
                        if (!_manualStarted) { throw new InvalidOperationException("The live manual-flight overlay did not accept the ascent."); }
                        _stage = 21;
                    }
                }
                else if (_stage == 21)
                {
                    ManualFlightController flight = _runtime.ManualFlight;
                    if (flight != null)
                    {
                        DriveManual(flight);
                        if (!_midCaptured && flight.Phase == ManualFlightPhase.HotStaging && flight.StagingProgress >= 0.36)
                        {
                            _midCaptured = true;
                            Capture("m6-t1-flight-mid.png");
                            Debug.Log(Tag + " FLIGHT_MID altitudeKm=" + F(flight.CurrentAltitudeKm) + " staging=" + F(flight.StagingProgress) + " t=" + F(_elapsed));
                        }
                        if (!_highCaptured && flight.Phase == ManualFlightPhase.HotStaging && flight.StagingProgress >= 0.80)
                        {
                            _highCaptured = true;
                            Capture("m6-t1-flight-high.png");
                            Debug.Log(Tag + " FLIGHT_HIGH altitudeKm=" + F(flight.CurrentAltitudeKm) + " staging=" + F(flight.StagingProgress) + " t=" + F(_elapsed));
                        }
                        if (flight.Phase == ManualFlightPhase.Settlement)
                        {
                            ManualFlightSettlement result = flight.Settlement;
                            Debug.Log(Tag + " MANUAL_SETTLED grade=" + (result != null ? result.Grade.ToString() : "null") + " altitudeKm=" + F(flight.CurrentAltitudeKm) + " mIgn=" + F(flight.MIgnition) + " mMaxQ=" + F(flight.MMaxQ) + " mStg=" + F(flight.MStaging) + " t=" + F(_elapsed));
                            _stage = 30; _nextAt = _elapsed + 0.25;
                        }
                    }
                }
                else if (_stage == 30 && _elapsed >= _nextAt)
                {
                    if (!_returnRequested)
                    {
                        _runtime.ReturnFromManualFlight();
                        _returnRequested = true;
                        _nextAt = _elapsed + 1.5;
                    }
                    else if (_runtime.ZoneDirector.IsAtBase || _elapsed >= _nextAt)
                    {
                        BuildGallery();
                        _stage = 60; _nextAt = _elapsed + 0.60;
                    }
                }
                else if (_stage == 60 && _elapsed >= _nextAt)
                {
                    Capture("m6-t1-fleet-t1-t5.png");
                    _stage = 70; _nextAt = _elapsed + 1.10;
                }
                else if (_stage == 70 && _elapsed >= _nextAt)
                {
                    double meanBatches = _batchSamples > 0 ? (double)_batchSum / _batchSamples : 0;
                    long cleanSamples = 0, cleanSum = 0, cleanPeak = 0;
                    double cleanPeakAt = 0;
                    for (int i = 0; i < BatchSamples.Count; i++)
                    {
                        // Record the live renderer only; the screenshot compositor queues supersampled
                        // frames on its own schedule, so exclude the short capture cooldown explicitly.
                        if (BatchSuppressed[i]) { continue; }
                        cleanSamples++; cleanSum += BatchSamples[i];
                        if (BatchSamples[i] > cleanPeak) { cleanPeak = BatchSamples[i]; cleanPeakAt = BatchTimes[i]; }
                    }
                    double cleanMean = cleanSamples > 0 ? (double)cleanSum / cleanSamples : 0;
                    string metrics = "{\n  \"status\": \"complete\",\n  \"capture\": \"Unity Tuanjie Editor Play Mode, GameView STARBASE Portrait 1080x1920, ScreenCapture supersize 2\",\n  \"screenshots\": " + Captures.Count + ",\n  \"errors\": " + _errorCount + ",\n  \"windowStartSec\": 1.0,\n  \"windowEndSec\": " + F(_elapsed) + ",\n  \"allTickSamples\": " + _batchSamples + ",\n  \"allTickMean\": " + meanBatches.ToString("0.00", CultureInfo.InvariantCulture) + ",\n  \"allTickPeak\": " + _batchPeak + ",\n  \"allTickPeakAtSec\": " + F(_batchPeakAt) + ",\n  \"screenCaptureCooldownSec\": 0.9,\n  \"steadySamples\": " + cleanSamples + ",\n  \"steadyBatchMean\": " + cleanMean.ToString("0.00", CultureInfo.InvariantCulture) + ",\n  \"steadyBatchPeak\": " + cleanPeak + ",\n  \"steadyBatchPeakAtSec\": " + F(cleanPeakAt) + ",\n  \"targetBatches\": 50,\n  \"targetMet\": " + (cleanMean > 0 && cleanPeak < 50 ? "true" : "false") + ",\n  \"outliersAtOrAbove30\": [" + string.Join(",", BatchOutliers.ToArray()) + "]\n}\n";
                    File.WriteAllText(Path.Combine(Evidence, "m6-t1-visual-metrics.json"), metrics);
                    Debug.Log(Tag + " PERF mean=" + cleanMean.ToString("0.00", CultureInfo.InvariantCulture) + " peak=" + cleanPeak + " peakAt=" + F(cleanPeakAt) + " samples=" + cleanSamples + " allTickPeak=" + _batchPeak + " targetMet=" + (cleanMean > 0 && cleanPeak < 50));
                    Debug.Log(Tag + " COMPLETE errors=" + _errorCount + " captures=" + string.Join(",", Captures.ToArray()) + " elapsed=" + F(_elapsed));
                    Finish(0);
                }
            }
            catch (Exception e)
            {
                Debug.LogError(Tag + " FAIL " + e.GetType().Name + ": " + e.Message + "\n" + e.StackTrace);
                Finish(1);
            }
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

        private static void Counts(out int rockets, out int boosters)
        {
            object rocketPool = typeof(SpaceportWorldView).GetField("_rockets", Private).GetValue(_runtime.World);
            object boosterPool = typeof(SpaceportWorldView).GetField("_boosters", Private).GetValue(_runtime.World);
            rockets = (int)rocketPool.GetType().GetProperty("ActiveCount").GetValue(rocketPool, null);
            boosters = (int)boosterPool.GetType().GetProperty("ActiveCount").GetValue(boosterPool, null);
        }

        private static void BuildGallery()
        {
            if (_galleryBuilt) { return; }
            _galleryBuilt = true;
            // Park the live view. Keep its camera and warm key light; the fleet has its own clean backdrop.
            _runtime.Hud.SetManualFlightFocused(true);
            Transform stageRoot = (Transform)typeof(SpaceportWorldView).GetField("_stageRoot", Private).GetValue(_runtime.World);
            MeshRenderer[] liveRenderers = stageRoot.GetComponentsInChildren<MeshRenderer>(true);
            for (int i = 0; i < liveRenderers.Length; i++) { liveRenderers[i].enabled = false; }
            _runtime.enabled = false;

            GameObject root = new GameObject("M6T1_FleetGallery");
            root.transform.SetParent(_runtime.transform, false);
            StageMaterials materials = _materials;
            RocketAssembler assembler = _runtime.World.Assembler;
            BuildGalleryBackdrop(root.transform, materials);
            float[] slots = { -1.42f, -0.71f, 0f, 0.71f, 1.42f };
            for (int i = 0; i < slots.Length; i++)
            {
                int tier = i + 1;
                GameObject go = new GameObject("Fleet_T" + tier);
                go.transform.SetParent(root.transform, false);
                go.transform.localPosition = new Vector3(slots[i], 0.03f, 0f);
                go.transform.localRotation = Quaternion.identity;
                go.transform.localScale = Vector3.one * 0.66f;
                RocketRig rig = assembler.Build(go.transform);
                PooledVehicleView view = new PooledVehicleView(go.transform, rig.OuterPlumeRenderer, false)
                {
                    Rig = rig,
                    ThrustRenderers = rig.ThrustRenderers,
                    FlameBaseScale = rig.Flame.transform.localScale,
                    Mode = VehicleVisualMode.Ascent
                };
                assembler.Apply(view, tier, tier, tier, tier, tier, tier, false);
                view.SetThrust(true);
            }

            Camera camera = _runtime.World.Camera;
            camera.orthographic = true;
            camera.orthographicSize = 3.06f;
            camera.transform.position = new Vector3(0f, 0.72f, -14f);
            camera.transform.rotation = Quaternion.identity;
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = Linear("#59C0ED", 1f);
            Debug.Log(Tag + " GALLERY staged tiers=1..5 slots=" + string.Join(",", Array.ConvertAll(slots, value => F(value))) + " cameraSize=" + F(camera.orthographicSize) + " aspect=" + F(camera.aspect));
        }

        private static void BuildGalleryBackdrop(Transform root, StageMaterials materials)
        {
            // A quiet, sunlit flight-line poster using the same painted ribbon and brushed-metal rockets as the game.
            CleanMeshBatch sky = new CleanMeshBatch(true);
            Color[] colors =
            {
                Linear("#1688C6", 1f), Linear("#32A7DD", 1f), Linear("#6CC9EF", 1f), Linear("#BDE6FF", 1f), Linear("#FFF3D6", 1f),
                Linear("#E7F4FF", 1f), Linear("#A2DFFF", 1f), Linear("#63C4F8", 1f), Linear("#258FDC", 1f)
            };
            float[] rows = { -3.5f, -1.45f, -0.45f, 0.04f, 0.19f, 0.36f, 0.92f, 1.72f, 4.0f };
            for (int i = 0; i < rows.Length - 1; i++) { sky.GradientRect(-4.5f, 4.5f, rows[i], rows[i + 1], 3.8f, colors[i], colors[i + 1]); }
            sky.Commit(root, "GallerySky", materials.SkyPaint);

            CleanMeshBatch clouds = new CleanMeshBatch(true);
            Color white = Linear("#FFFFFF", 0.54f);
            Color cool = Linear("#D8EEFF", 0.42f);
            Color clear = Linear("#FFFFFF", 0f);
            GalleryCloud(clouds, -1.22f, 2.72f, 0.56f, 0.17f, white, cool, clear);
            GalleryCloud(clouds, 1.00f, 3.02f, 0.68f, 0.18f, white, cool, clear);
            GalleryCloud(clouds, 1.53f, 2.36f, 0.36f, 0.105f, white, cool, clear);
            GalleryCloud(clouds, -0.20f, 3.22f, 0.34f, 0.095f, white, cool, clear);
            clouds.Commit(root, "GalleryClouds", materials.CloudPaint);

            CleanMeshBatch glow = new CleanMeshBatch(true);
            glow.SoftDisc(new Vector2(0f, -0.17f), new Vector2(1.70f, 0.13f), 2.8f, Linear("#FFF4D6", 0.38f), Linear("#FFF4D6", 0f));
            glow.SoftDisc(new Vector2(0f, -0.14f), new Vector2(1.53f, 0.035f), 2.79f, Linear("#FFFFFF", 0.48f), Linear("#FFFFFF", 0f));
            for (int i = 0; i < 5; i++)
            {
                float x = (i - 2) * 0.71f;
                glow.SoftDisc(new Vector2(x, 0.01f), new Vector2(0.24f, 0.052f), 2.70f, Linear("#FFF0C0", 0.34f), Linear("#FFF0C0", 0f));
                glow.SoftDisc(new Vector2(x - 0.19f, 0.61f), new Vector2(0.043f, 0.043f), 2.60f, Linear("#FFFFFF", 0.20f), clear);
            }
            glow.Commit(root, "GalleryGroundGlow", materials.LuminousPaint);
        }

        private static void GalleryCloud(CleanMeshBatch sky, float x, float y, float width, float height, Color white, Color cool, Color clear)
        {
            sky.SoftDisc(new Vector2(x - width * 0.22f, y - height * 0.10f), new Vector2(width * 0.45f, height * 0.45f), 3.20f, cool, clear);
            sky.SoftDisc(new Vector2(x + width * 0.18f, y - height * 0.08f), new Vector2(width * 0.46f, height * 0.42f), 3.19f, cool, clear);
            sky.SoftDisc(new Vector2(x - width * 0.04f, y + height * 0.19f), new Vector2(width * 0.30f, height * 0.62f), 3.18f, white, clear);
            sky.SoftDisc(new Vector2(x + width * 0.25f, y + height * 0.05f), new Vector2(width * 0.24f, height * 0.44f), 3.17f, white, clear);
            sky.SoftDisc(new Vector2(x - width * 0.28f, y + height * 0.02f), new Vector2(width * 0.22f, height * 0.34f), 3.16f, white, clear);
        }

        private static Color Linear(string hex, float alpha)
        {
            Color color = StageMaterials.ParseColor(hex, "M6-T1 gallery").linear;
            color.a = alpha;
            return color;
        }

        private static string F(double value) { return value.ToString("0.###", CultureInfo.InvariantCulture); }

        private static void Capture(string file)
        {
            ScreenCapture.CaptureScreenshot(Path.Combine(Evidence, file), 2);
            _suppressBatchesUntil = Math.Max(_suppressBatchesUntil, _elapsed + 0.9);
            Captures.Add(file);
            Debug.Log(Tag + " CAPTURE " + file + " t=" + F(_elapsed));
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
