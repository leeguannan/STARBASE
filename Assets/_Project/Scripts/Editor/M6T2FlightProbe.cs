using System;
using System.IO;
using System.Reflection;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using Starbase.Data.Configuration;
using Starbase.Gameplay;
using Starbase.Presentation;
using Starbase.Presentation.HUD;
using Starbase.Simulation.Flight;
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Recovery;

namespace Starbase.EditorTools
{
    /// <summary>Real Play Mode capture of the localized manual-flight and precision-recovery overlays.</summary>
    [InitializeOnLoad]
    public static class M6T2FlightProbe
    {
        private const string ActiveKey = "Starbase.M6T2FlightProbe.Active";
        private const string StartedKey = "Starbase.M6T2FlightProbe.Started";
        private const string ScenePath = "Assets/_Project/Scenes/00_Bootstrap.unity";
        private const string Tag = "[STARBASE-M6T2-FLIGHT]";
        private const string Out = "/Users/gary/Workspace/STARBASE/docs/evidence/m6-t2-raw/";
        private const BindingFlags Private = BindingFlags.Instance | BindingFlags.NonPublic;
        private static SpaceportRuntime _runtime;
        private static PipelineOrchestrator _orch;
        private static TelemetryHud _hud;
        private static System.Diagnostics.Stopwatch _wall;
        private static bool _playing;
        private static int _stage;
        private static double _next;
        private static double _until;
        private static int _errors;
        private static string _error = "";
        private static bool _ignitionShot, _maxQShot, _stagingShot, _settlementShot;
        private static bool _reentryShot, _burnShot, _recoverySettlementShot;
        private static double _finishAt;

        static M6T2FlightProbe()
        {
            EditorApplication.update -= Tick;
            EditorApplication.update += Tick;
            Application.logMessageReceived -= OnLog;
            Application.logMessageReceived += OnLog;
        }

        [MenuItem("STARBASE/M6-T2 Flight And Recovery Capture")]
        public static void Begin()
        {
            if (EditorApplication.isPlaying) { throw new InvalidOperationException("Exit Play Mode first."); }
            Time.timeScale = 1f;
            Directory.CreateDirectory(Out);
            _runtime = null; _orch = null; _hud = null; _wall = new System.Diagnostics.Stopwatch();
            _playing = false; _stage = 0; _next = 0; _until = 0; _errors = 0; _error = ""; _finishAt = 0;
            _ignitionShot = _maxQShot = _stagingShot = _settlementShot = false;
            _reentryShot = _burnShot = _recoverySettlementShot = false;
            SessionState.SetBool(ActiveKey, true);
            SessionState.SetBool(StartedKey, false);
            ConfigurePortrait();
            EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);
            EditorApplication.EnterPlaymode();
            Debug.Log(Tag + " queued localized flight capture");
        }

        private static void OnLog(string message, string stack, LogType type)
        {
            if (!SessionState.GetBool(ActiveKey, false)) { return; }
            if (type == LogType.Error || type == LogType.Exception || type == LogType.Assert)
            {
                _errors++;
                if (_error.Length < 2000) { _error += message.Replace("\n", " | ") + " || "; }
            }
        }

        private static string F(double value) { return value.ToString("0.000", System.Globalization.CultureInfo.InvariantCulture); }

        private static void Shot(string file)
        {
            ScreenCapture.CaptureScreenshot(Out + file, 2);
            Debug.Log(Tag + " CAPTURE " + file + " t=" + F(_wall.Elapsed.TotalSeconds));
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
                    object size = Activator.CreateInstance(sizeType, Instance, null, new object[] { Enum.Parse(sizeKindType, "FixedResolution"), 1080, 1920, "STARBASE Portrait 1080x1920" }, null);
                    group.GetType().GetMethod("AddCustomSize", Instance).Invoke(group, new[] { size });
                    selected = (int)group.GetType().GetMethod("GetTotalCount", Instance).Invoke(group, null) - 1;
                }
                gameViewType.GetMethod("SizeSelectionCallback", Instance).Invoke(gameView, new object[] { selected, null });
                gameView.Repaint();
            }
            catch (Exception error) { Debug.LogWarning(Tag + " portrait selection: " + error.Message); }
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

        private static void DriveRecovery(PrecisionRecoveryController recovery)
        {
            if (!recovery.IsActive) { return; }
            RecoveryDescentRules d = recovery.Rules.Descent;
            recovery.SetGimbal((-2.0 * recovery.LateralOffsetMeters - 2.2 * recovery.LateralVelocityMps + recovery.WindAccelerationMps2) / d.FinAuthorityMps2);
            double velocityTarget = Math.Max(1.4, Math.Sqrt(40.0 * Math.Max(0.0, recovery.AltitudeMeters)));
            if (recovery.Phase == RecoveryPhase.RetroBurn && recovery.DownwardVelocityMps > velocityTarget) { recovery.PressPrimary(); }
            else { recovery.ReleasePrimary(); }
        }

        private static void Tick()
        {
            if (!SessionState.GetBool(ActiveKey, false)) { return; }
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
                    if (_wall.Elapsed.TotalSeconds < 0.8) { return; }
                    SpaceportRuntime runtime = UnityEngine.Object.FindObjectOfType<SpaceportRuntime>();
                    if (runtime == null || !runtime.IsBound || runtime.SaveManager == null) { return; }
                    _runtime = runtime;
                    _hud = runtime.Hud;
                    _orch = typeof(SaveManager).GetField("_orchestrator", Private).GetValue(runtime.SaveManager) as PipelineOrchestrator;
                    if (_orch == null || _hud == null) { throw new InvalidOperationException("Flight probe could not bind."); }
                    _playing = true; _wall.Restart(); _stage = 10; _next = 1.6;
                    Debug.Log(Tag + " BOUND screen=" + Screen.width + "x" + Screen.height + " cash=" + _orch.Economy.Cash + " charges=" + _orch.RecoveryCharges + " recoveryUnlocked=" + _orch.Recovery.IsUnlocked);
                    return;
                }
                double t = _wall.Elapsed.TotalSeconds;
                if (_finishAt > 0) { if (t >= _finishAt) { Finish(0); } return; }
                if (_stage == 10)
                {
                    if (t < _next) { return; }
                    if (_runtime.StartManualFlight()) { _stage = 11; _next = t + 0.1; Debug.Log(Tag + " MANUAL_START t=" + F(t)); }
                    else { _next = t + 0.4; }
                }
                else if (_stage == 11)
                {
                    ManualFlightController flight = _runtime.ManualFlight;
                    if (flight == null) { return; }
                    DriveManual(flight);
                    if (!_ignitionShot && flight.Phase == ManualFlightPhase.Ignition && flight.IgnitionCharge >= 0.55 && flight.IsPointerDown)
                    {
                        _ignitionShot = true; Shot("09-manual-ignition.png");
                    }
                    if (!_maxQShot && flight.Phase == ManualFlightPhase.MaxQ && flight.MaxQPressure >= 0.69 && flight.IsPointerDown)
                    {
                        _maxQShot = true; Shot("10-manual-maxq.png");
                    }
                    if (!_stagingShot && flight.Phase == ManualFlightPhase.HotStaging && flight.StagingProgress >= 0.62)
                    {
                        _stagingShot = true; Shot("11-manual-staging.png");
                    }
                    if (t >= _next)
                    {
                        Debug.Log(Tag + " MANUAL phase=" + flight.Phase + " charge=" + F(flight.IgnitionCharge) + " pressure=" + F(flight.MaxQPressure) + " staging=" + F(flight.StagingProgress) + " altKm=" + F(flight.CurrentAltitudeKm) + " focused=" + _runtime.IsManualFlightFocused);
                        _next = t + 1.2;
                    }
                    if (flight.Phase == ManualFlightPhase.Settlement)
                    {
                        if (!_settlementShot) { _settlementShot = true; _until = t + 1.4; Debug.Log(Tag + " MANUAL_SETTLEMENT t=" + F(t) + " grade=" + (flight.Settlement != null ? flight.Settlement.Grade.ToString() : "null")); }
                        if (t >= _until) { Shot("12-manual-settlement.png"); _stage = 12; _until = t + 1.6; }
                    }
                }
                else if (_stage == 12)
                {
                    if (t < _until) { return; }
                    _runtime.ReturnFromManualFlight(); _stage = 13; _until = t + 2.5;
                }
                else if (_stage == 13)
                {
                    if (t < _until || _runtime.IsManualFlightFocused || !_runtime.ZoneDirector.IsAtBase) { return; }
                    if (_orch.RecoveryCharges < 1) { typeof(PipelineOrchestrator).GetField("_recoveryCharges", Private).SetValue(_orch, 3); }
                    if (!_orch.Recovery.IsUnlocked) { _orch.Recovery.Unlock(); }
                    if (_runtime.StartPrecisionRecovery()) { _stage = 14; _next = t + 0.1; Debug.Log(Tag + " RECOVERY_START t=" + F(t) + " charges=" + _orch.RecoveryCharges + " state=" + _runtime.RecoveryOverlay.State); }
                    else { _until = t + 0.4; }
                }
                else if (_stage == 14)
                {
                    PrecisionRecoveryController recovery = _runtime.Recovery;
                    if (recovery == null) { return; }
                    DriveRecovery(recovery);
                    if (t >= _next)
                    {
                        Debug.Log(Tag + " RECOVERY phase=" + recovery.Phase + " elapsed=" + F(recovery.ElapsedSec) + " altM=" + F(recovery.AltitudeMeters) + " speed=" + F(recovery.DownwardVelocityMps) + " lateral=" + F(recovery.LateralOffsetMeters) + " fuel=" + F(recovery.Fuel) + " focused=" + _runtime.IsRecoveryFocused + " overlay=" + _runtime.RecoveryOverlay.State);
                        _next = t + 1.0;
                    }
                    if (!_reentryShot && recovery.Phase == RecoveryPhase.Reentry && recovery.ElapsedSec >= 0.55)
                    {
                        _reentryShot = true; Shot("13-recovery-reentry.png");
                    }
                    if (!_burnShot && recovery.IsBurning && recovery.Phase == RecoveryPhase.RetroBurn && recovery.ElapsedSec >= 2.0)
                    {
                        _burnShot = true; Shot("14-recovery-retro-burn.png");
                    }
                    if (recovery.Settlement != null)
                    {
                        if (!_recoverySettlementShot) { _recoverySettlementShot = true; _until = t + 1.5; Debug.Log(Tag + " RECOVERY_SETTLEMENT t=" + F(t) + " grade=" + recovery.Settlement.Grade + " speed=" + F(recovery.TouchdownSpeedMps) + " lateral=" + F(recovery.LateralOffsetMeters)); }
                        if (t >= _until) { Shot("15-recovery-settlement.png"); _stage = 15; _finishAt = t + 8.5; }
                    }
                }
            }
            catch (Exception e)
            {
                Debug.Log(Tag + " FAIL " + e.GetType().Name + ": " + e.Message + "\n" + e.StackTrace);
                Finish(1);
            }
        }

        private static void Finish(int code)
        {
            Debug.Log(Tag + " COMPLETE errors=" + _errors + " detail=" + _error + " stage=" + _stage + " ignition=" + _ignitionShot + " maxq=" + _maxQShot + " staging=" + _stagingShot + " settlement=" + _settlementShot + " reentry=" + _reentryShot + " burn=" + _burnShot + " recoverySettlement=" + _recoverySettlementShot);
            SessionState.SetBool(ActiveKey, false);
            SessionState.SetBool(StartedKey, false);
            EditorApplication.Exit(code);
        }
    }
}
