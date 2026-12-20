using System;
using System.Collections.Generic;
using System.Reflection;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Gameplay;
using Starbase.Platform;
using Starbase.Presentation;
using Starbase.Presentation.HUD;
using Starbase.Presentation.Runtime;
using Starbase.Presentation.Telemetry;
using Starbase.Simulation.Flight;
using Starbase.Simulation.Pipeline;
using TMPro;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.Profiling;
using Unity.Profiling;

namespace Starbase.EditorTools
{
    /// <summary>Drives the real GUI flight controls through the uGUI raycast pipeline for one clean and one unattended ascent.</summary>
    [InitializeOnLoad]
    public static class StarbaseManualFlightProbe
    {
        private const string ActiveKey = "Starbase.ManualFlightProbe.Active";
        private const string StartedKey = "Starbase.ManualFlightProbe.Started";
        private const string ScenePath = "Assets/_Project/Scenes/00_Bootstrap.unity";
        private const string SaveKey = "starbase.progression.v1";
        private const double Epsilon = 1e-6;
        private const int CaptureScale = 2;
        private const float ReadyDelaySec = 8.5f;
        private const float BaseSettleSec = 7f;
        private const float CaptureSettleSec = 0.6f;
        private const float SettlementHoldSec = 0.85f;
        private const int PhaseReady = 0;
        private const int PhaseIgnition = 1;
        private const int PhaseMaxQ = 2;
        private const int PhaseStaging = 3;
        private const int PhasePerfectSettlement = 4;
        private const int PhaseReturnFromPerfect = 5;
        private const int PhaseBeforeFailure = 6;
        private const int PhaseFailureFlight = 7;
        private const int PhaseFailureSettlement = 8;
        private const int PhaseReturnFromFailure = 9;
        private readonly struct Shot
        {
            public Shot(string path, string label) { Path = path; Label = label; }
            public string Path { get; }
            public string Label { get; }
        }
        private static readonly Shot PreferredBaseShot = new Shot("/tmp/starbase-m3t2-preferred-base.png", "preferred base HUD");
        private static readonly Shot IgnitionShot = new Shot("/tmp/starbase-m3t2-01-ignition.png", "IGNITION charge in green");
        private static readonly Shot MaxQShot = new Shot("/tmp/starbase-m3t2-02-maxq.png", "MAX-Q pressure in green");
        private static readonly Shot StagingShot = new Shot("/tmp/starbase-m3t2-03-hot-staging.png", "HOT STAGING QTE approaching green window");
        private static readonly Shot PerfectShot = new Shot("/tmp/starbase-m3t2-04-perfect-settlement.png", "perfect S settlement");
        private static readonly Shot ReturnedShot = new Shot("/tmp/starbase-m3t2-05-returned-base.png", "base HUD restored after perfect run");
        private static readonly Shot FailureShot = new Shot("/tmp/starbase-m3t2-06-failure-settlement.png", "unattended B floor settlement");
        private static readonly Shot FinalShot = new Shot("/tmp/starbase-m3t2-07-failure-returned-base.png", "final base HUD after failure run");
        private static readonly List<RaycastResult> Hits = new List<RaycastResult>(12);
        private static SpaceportRuntime _runtime;
        private static PipelineOrchestrator _observed;
        private static ManualFlightOverlay _overlay;
        private static ManualFlightController _flight;
        private static TelemetryHud _hud;
        private static EditorMockPlatformService _mock;
        private static ManualFlightSettlement _perfectReceipt;
        private static ManualFlightSettlement _failureReceipt;
        private static int _phase = -1;
        private static bool _exiting;
        private static bool _primaryHeld;
        private static bool _ignitionPressed;
        private static bool _ignitionShotRequested;
        private static bool _preferredCaptureRequested;
        private static bool _ignitionCaptured;
        private static bool _maxQCaptured;
        private static bool _stagingCaptured;
        private static bool _stagingTapped;
        private static double _stagingTapProgress;
        private static bool _perfectPersisted;
        private static bool _failurePersisted;
        private static float _playStartedAt;
        private static float _boundAt;
        private static float _nextActionAt;
        private static float _perfectSettledAt;
        private static float _failureSettledAt;
        private static float _returnDeadline;
        private static double _cashAtBind;
        private static double _scienceAtBind;
        private static double _cashBeforePerfect;
        private static double _scienceBeforePerfect;
        private static double _minimumPerfectCash;
        private static double _failureCashStart;
        private static double _failureScienceStart;
        private static double _minimumFailureCash;
        private static double _perfectMMaxQ;
        private static double _maxQPeakPressure;
        private static double _maxQMinPressureInBand = 1.0;
        private static double _maxQMaxPressureInBand;
        private static double _lastSmoothedAltitude;
        private static long _perfectAttemptId;
        private static long _failureAttemptId;
        private static long _backgroundEvents;
        private static long _backgroundAtPerfectStart;
        private static long _backgroundAtFailureStart;
        private static long _backgroundDuringPerfect;
        private static long _backgroundDuringFailure;
        private static int _cueIgnition;
        private static int _cueMaxQ;
        private static int _cueStaging;
        private static int _cueSettled;
        private static int _earlySettledReplayAttempts;
        private static string _hapticError = "";
        private static string _preferredFunds = "";
        private static ProfilerRecorder _batchesRecorder;
        private static int _flightPeakBatches;
        private static float _flightPeakAt;
        private static int _basePeakBatches;
        private static int _lastBatches;
        private static int _loggedBatches = -1;
        private static ManualFlightOverlayState _loggedState;
        private static float _baseWarmupUntil;
        private static bool _wasFocused;
        private static int _baseWarmupSamples;
        private static float _baseHoldStartedAt;
        private static float _metricsSuppressedUntil;

        static StarbaseManualFlightProbe()
        {
            EditorApplication.update -= Tick;
            EditorApplication.update += Tick;
        }

        [MenuItem("STARBASE/M3-T2 Validation/Perfect And Unattended Manual Flight (GUI)")]
        public static void Begin()
        {
            if (EditorApplication.isPlaying) { throw new InvalidOperationException("Exit Play Mode before starting the manual-flight probe."); }
            PlayerPrefs.DeleteKey(SaveKey);
            PlayerPrefs.Save();
            ResetState();
            ConfigurePortraitGameView();
            SessionState.SetBool(ActiveKey, true);
            SessionState.SetBool(StartedKey, false);
            EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);
            EditorApplication.EnterPlaymode();
            Debug.Log("[STARBASE-M3T2] Queued GUI Play Mode validation; real uGUI pointer handlers will be driven at their rendered centers.");
        }

        private static void ResetState()
        {
            _runtime = null; _observed = null; _overlay = null; _flight = null; _hud = null; _mock = null;
            _perfectReceipt = null; _failureReceipt = null; _phase = -1; _exiting = false; _primaryHeld = false; _ignitionPressed = false; _ignitionShotRequested = false;
            _preferredCaptureRequested = false; _ignitionCaptured = false; _maxQCaptured = false; _stagingCaptured = false; _stagingTapped = false; _stagingTapProgress = 0.0;
            _perfectPersisted = false; _failurePersisted = false; _playStartedAt = 0f; _boundAt = 0f;
            _nextActionAt = 0f; _perfectSettledAt = 0f; _failureSettledAt = 0f; _returnDeadline = 0f;
            _cashAtBind = 0.0; _scienceAtBind = 0.0; _cashBeforePerfect = 0.0; _scienceBeforePerfect = 0.0;
            _minimumPerfectCash = 0.0; _failureCashStart = 0.0; _failureScienceStart = 0.0; _minimumFailureCash = 0.0;
            _perfectMMaxQ = 0.0; _maxQPeakPressure = 0.0; _maxQMinPressureInBand = 1.0; _maxQMaxPressureInBand = 0.0;
            _lastSmoothedAltitude = 0.0; _perfectAttemptId = 0L; _failureAttemptId = 0L;
            _backgroundEvents = 0L; _backgroundAtPerfectStart = 0L; _backgroundAtFailureStart = 0L;
            _backgroundDuringPerfect = 0L; _backgroundDuringFailure = 0L;
            _cueIgnition = 0; _cueMaxQ = 0; _cueStaging = 0; _cueSettled = 0; _earlySettledReplayAttempts = 0;
            _hapticError = ""; _preferredFunds = ""; _flightPeakBatches = 0; _flightPeakAt = 0f; _basePeakBatches = 0; _lastBatches = -1;
            _baseWarmupUntil = 0f; _wasFocused = false; _baseWarmupSamples = 0; _loggedBatches = -1; _loggedState = ManualFlightOverlayState.Hidden;
            _baseHoldStartedAt = 0f;
            _metricsSuppressedUntil = 0f;
        }

        private static float Now { get { return (float)EditorApplication.timeSinceStartup; } }

        private static void Tick()
        {
            if (!SessionState.GetBool(ActiveKey, false) || _exiting) { return; }
            if (!EditorApplication.isPlaying) { return; }
            if (!SessionState.GetBool(StartedKey, false))
            {
                SessionState.SetBool(StartedKey, true);
                _playStartedAt = Now;
                Debug.Log("[STARBASE-M3T2] Entered real GUI Play Mode.");
            }
            try
            {
                if (_runtime == null) { BindWhenReady(); return; }
                Sample();
                switch (_phase)
                {
                    case PhaseReady: TickReady(); break;
                    case PhaseIgnition: TickIgnition(); break;
                    case PhaseMaxQ: TickMaxQ(); break;
                    case PhaseStaging: TickStaging(); break;
                    case PhasePerfectSettlement: TickPerfectSettlement(); break;
                    case PhaseReturnFromPerfect: TickReturnFromPerfect(); break;
                    case PhaseBeforeFailure: TickBeforeFailure(); break;
                    case PhaseFailureFlight: TickFailureFlight(); break;
                    case PhaseFailureSettlement: TickFailureSettlement(); break;
                    case PhaseReturnFromFailure: TickReturnFromFailure(); break;
                }
            }
            catch (Exception error)
            {
                Fail(error.GetType().Name + ": " + error.Message + "\n" + error.StackTrace);
            }
        }

        private static void BindWhenReady()
        {
            float elapsed = Now - _playStartedAt;
            SpaceportSceneEntry entry = UnityEngine.Object.FindObjectOfType<SpaceportSceneEntry>();
            SpaceportRuntime runtime = UnityEngine.Object.FindObjectOfType<SpaceportRuntime>();
            if (entry != null && entry.BootFailed) { throw new InvalidOperationException("Bootstrap failed: " + entry.LastError); }
            if (elapsed > 30f) { throw new TimeoutException("The bound SpaceportRuntime did not appear within 30 seconds."); }
            if (runtime == null || !runtime.IsBound || entry == null || entry.Orchestrator == null) { return; }
            _runtime = runtime; _observed = entry.Orchestrator; _overlay = runtime.ManualFlightOverlay; _flight = runtime.ManualFlight;
            _hud = runtime.Hud;
            Require(_overlay != null && _flight != null && _hud != null, "Bound runtime is missing manual-flight presentation components.");
            FieldInfo platform = typeof(SpaceportRuntime).GetField("_platform", BindingFlags.Instance | BindingFlags.NonPublic);
            _mock = platform != null ? platform.GetValue(runtime) as EditorMockPlatformService : null;
            Require(_mock != null, "Editor haptic sink is unavailable.");
            _observed.OnLaunchStageRevenue += OnBackgroundRevenue;
            _flight.OnCue += OnFlightCue;
            _boundAt = Now;
            _nextActionAt = _boundAt + ReadyDelaySec;
            _baseWarmupUntil = Now + BaseSettleSec;
            _cashAtBind = _observed.Economy.Cash.ToDouble();
            _scienceAtBind = _observed.Economy.Science;
            _phase = PhaseReady;
            Debug.Log("[STARBASE-M3T2] Bound runtime; cash=" + _cashAtBind.ToString("F2") + " science=" + _scienceAtBind.ToString("F1") +
                      " overlay=" + _overlay.State + " hudFolded=" + _hud.IsManuallyFolded + " zone=" + _runtime.ZoneDirector.TargetZone);
        }

        private static void OnBackgroundRevenue(object sender, LaunchStageRevenueEventArgs args)
        {
            _backgroundEvents++;
        }

        private static void OnFlightCue(ManualFlightCue cue)
        {
            HapticStyle expected = HapticStyle.Medium;
            if (cue == ManualFlightCue.IgnitionSuccess) { _cueIgnition++; expected = HapticStyle.Light; }
            else if (cue == ManualFlightCue.MaxQGreen) { _cueMaxQ++; expected = HapticStyle.Medium; }
            else if (cue == ManualFlightCue.StagingPerfect) { _cueStaging++; expected = HapticStyle.Heavy; }
            else if (cue == ManualFlightCue.Settled) { _cueSettled++; expected = HapticStyle.Medium; }
            if (_mock.LastHapticStyle != expected)
            {
                _hapticError = cue + " expected " + expected + " but editor platform recorded " + _mock.LastHapticStyle;
            }
            Debug.Log("[STARBASE-M3T2] cue=" + cue + " haptic=" + _mock.LastHapticStyle + " phase=" + _flight.Phase +
                      " attempt=" + _flight.AttemptId + " altitudeKm=" + _flight.CurrentAltitudeKm.ToString("F3"));
        }

        private static void Sample()
        {
            int batches = -1;
            int drawCalls = -1;
            RenderStats(out batches, out drawCalls);
            _lastBatches = batches;
            if (batches != _loggedBatches || _overlay.State != _loggedState)
            {
                _loggedBatches = batches;
                _loggedState = _overlay.State;
                Debug.Log("[STARBASE-M3T2] render t=" + (Now - _boundAt).ToString("F2") + " batches=" + batches + " drawCalls=" + drawCalls + " overlay=" + _overlay.State +
                          " phase=" + _flight.Phase + " focused=" + _overlay.IsFocused);
            }
            if (batches > 0)
            {
                if (_overlay.IsFocused)
                {
                    _wasFocused = true;
                    if (Now >= _metricsSuppressedUntil && batches > _flightPeakBatches) { _flightPeakBatches = batches; _flightPeakAt = Now - _boundAt; }
                }
                else
                {
                    if (_wasFocused)
                    {
                        // Exclude the editor's one-frame UGUI rebuild when the base HUD returns.
                        _wasFocused = false;
                        _baseWarmupUntil = Now + 0.25f;
                    }
                    if (Now < _baseWarmupUntil) { _baseWarmupSamples++; }
                    else if (Now >= _metricsSuppressedUntil && _hud != null && !_hud.IsManuallyFolded && batches > _basePeakBatches) { _basePeakBatches = batches; }
                }
            }
        }

        private static void TickReady()
        {
            long background = _backgroundEvents;
            Require(_overlay.State == ManualFlightOverlayState.Hidden && !_overlay.IsFocused, "Manual-flight overlay must start hidden.");
            Require(!_hud.IsManuallyFolded && _runtime.ZoneDirector.IsAtBase && _runtime.World.IsStageVisible, "Base HUD or stage is not visible before takeoff.");
            Require(_hud.ManualFlightButton != null && _hud.ManualFlightButton.interactable, "MANUAL FLIGHT HUD entry is unavailable.");
            _preferredFunds = ProbeText("FundsValue");
            Require(_preferredFunds.Length > 3 && _preferredFunds != "$0.00", "Preferred base funds are not populated: " + _preferredFunds);
            if (Now < _nextActionAt) { return; }
            if (!_preferredCaptureRequested)
            {
                // The screenshot is emitted at the end of the frame; request it one
                // frame before pointer input so the captured scene is still BaseZone.
                Capture(PreferredBaseShot);
                _preferredCaptureRequested = true;
                _nextActionAt = Now + 0.15f;
                return;
            }
            bool hit;
            if (!TryPointerClick(_hud.ManualFlightButton, out hit) || !hit)
            {
                _nextActionAt = Now + 0.08f;
                return;
            }
            Require(_overlay.IsFocused && _overlay.State == ManualFlightOverlayState.Flying, "HUD entry did not enter the flying overlay.");
            Require(_runtime.IsManualFlightFocused && _hud.IsManuallyFolded, "HUD bottom drawers were not folded for immersive flight.");
            Require(_runtime.ZoneDirector.TargetZone == StageZone.Flight, "FlightZone was not requested by the HUD entry.");
            Require(_flight.IsActive && _flight.Phase == ManualFlightPhase.Ignition, "Ignition did not start from the HUD entry.");
            _perfectAttemptId = _flight.AttemptId;
            _cashBeforePerfect = _observed.Economy.Cash.ToDouble();
            _scienceBeforePerfect = _observed.Economy.Science;
            _minimumPerfectCash = _cashBeforePerfect;
            _backgroundAtPerfectStart = _backgroundEvents;
            _phase = PhaseIgnition;
            Debug.Log("[STARBASE-M3T2] HUD entry hit; attempt=" + _perfectAttemptId + " cashStart=" + _cashBeforePerfect.ToString("F2") +
                      " hudFolded=" + _hud.IsManuallyFolded + " targetZone=" + _runtime.ZoneDirector.TargetZone + " preferredFunds=" + _preferredFunds);
            _nextActionAt = Now + 0.12f;
        }

        private static void TickIgnition()
        {
            double cash = _observed.Economy.Cash.ToDouble();
            if (cash < _minimumPerfectCash) { _minimumPerfectCash = cash; }
            Require(cash + Epsilon >= _cashBeforePerfect, "Cash was deducted during ignition.");
            if (_flight.Phase == ManualFlightPhase.Ignition)
            {
                if (!_ignitionPressed)
                {
                    if (Now < _nextActionAt) { return; }
                    if (!PressPrimary())
                    {
                        // A screenshot composite or the first canvas layout can make
                        // GraphicRaycaster briefly miss; keep the real pointer retry alive.
                        Require(Now - _nextActionAt < 2f, "Raycast did not start the ignition thumb hold.");
                        return;
                    }
                    _ignitionPressed = true;
                }
                IgnitionRules rules = _flight.Rules.Ignition;
                double target = (rules.GreenMin + rules.GreenMax) * 0.5;
                // Capture while the charge is visibly spooling toward the green band;
                // a screenshot requested on the release frame is composited after handover.
                if (!_ignitionShotRequested && _flight.IgnitionCharge >= rules.GreenMin - 0.10 && _flight.IgnitionCharge < target && _primaryHeld)
                {
                    Capture(IgnitionShot);
                    _ignitionShotRequested = true;
                }
                if (!_ignitionCaptured && _flight.IgnitionCharge >= target && _primaryHeld && ReleasePrimary())
                {
                    _ignitionCaptured = true;
                    Debug.Log("[STARBASE-M3T2] IGNITION release requested: charge=" + _flight.IgnitionCharge.ToString("F3") +
                              " green=[" + rules.GreenMin + "," + rules.GreenMax + "] heldButton=" + !_primaryHeld);
                }
                Require(Now - _boundAt < 50f, "Ignition probe timed out.");
                return;
            }
            if (_primaryHeld) { ReleasePrimary(); }
            Require(_ignitionCaptured, "Ignition completed without the real hold/release sequence.");
            Require(_flight.Phase == ManualFlightPhase.MaxQ, "Unexpected phase after ignition: " + _flight.Phase);
            Require(_flight.MIgnition >= 1.0 - 1e-3, "Ignition green release did not score M_ignition=1: " + _flight.MIgnition);
            Debug.Log("[STARBASE-M3T2] IGNITION complete: M_ignition=" + _flight.MIgnition.ToString("F6") + " altitudeKm=" +
                      _flight.CurrentAltitudeKm.ToString("F3"));
            _phase = PhaseMaxQ;
            TickMaxQ();
        }

        private static void TickMaxQ()
        {
            double cash = _observed.Economy.Cash.ToDouble();
            if (cash < _minimumPerfectCash) { _minimumPerfectCash = cash; }
            Require(cash + Epsilon >= _cashBeforePerfect, "Cash was deducted during Max-Q.");
            MaxQRules rules = _flight.Rules.MaxQ;
            if (_flight.Phase == ManualFlightPhase.MaxQ)
            {
                double pressure = _flight.MaxQPressure;
                if (pressure > _maxQPeakPressure) { _maxQPeakPressure = pressure; }
                Require(!_flight.IsOverheated, "Max-Q autopilot overheated: pressure=" + pressure.ToString("F4"));
                // Keep the synthetic thumb well inside the authored green band. The
                // editor-side raycast can miss for one frame while a screenshot is
                // composited; this control margin preserves a genuinely perfect run.
                double low = rules.GreenMin + (rules.GreenMax - rules.GreenMin) * 0.25;
                double high = rules.GreenMin + (rules.GreenMax - rules.GreenMin) * 0.62;
                if (!_primaryHeld && pressure <= low && !PressPrimary()) { return; }
                else if (_primaryHeld && pressure >= high && !ReleasePrimary()) { return; }
                if (pressure >= rules.GreenMin && pressure <= rules.GreenMax)
                {
                    if (pressure < _maxQMinPressureInBand) { _maxQMinPressureInBand = pressure; }
                    if (pressure > _maxQMaxPressureInBand) { _maxQMaxPressureInBand = pressure; }
                }
                if (!_maxQCaptured && _flight.PhaseElapsedSec >= 5.0 && pressure >= 0.68 && pressure <= 0.74)
                {
                    Capture(MaxQShot);
                    _maxQCaptured = true;
                }
                if ((int)(_flight.PhaseElapsedSec * 2.0) != (int)((_flight.PhaseElapsedSec - Time.deltaTime) * 2.0))
                {
                    Debug.Log("[STARBASE-M3T2] MAX-Q sample elapsed=" + _flight.PhaseElapsedSec.ToString("F2") + " pressure=" + pressure.ToString("F3") +
                              " held=" + _primaryHeld + " overheat=" + _flight.Overheat.ToString("F3") + " altitudeKm=" + _flight.CurrentAltitudeKm.ToString("F2") +
                              " cameraAltitudeKm=" + _runtime.ZoneDirector.AltitudeKm.ToString("F2") + " smoothed=" + _runtime.ZoneDirector.SmoothedAltitudeNormalized.ToString("F4") +
                              " batches=" + _lastBatches);
                }
                Require(Now - _boundAt < 80f, "Max-Q probe timed out.");
                return;
            }
            if (_primaryHeld) { ReleasePrimary(); }
            Require(_maxQCaptured, "Max-Q completed without capturing pressure control in the green band.");
            Require(_flight.Phase == ManualFlightPhase.HotStaging, "Unexpected phase after Max-Q: " + _flight.Phase);
            _perfectMMaxQ = _flight.MMaxQ;
            Require(_perfectMMaxQ >= 0.995, "Max-Q score below perfect tolerance: " + _perfectMMaxQ.ToString("F6") +
                    " observedBand=[" + _maxQMinPressureInBand.ToString("F4") + "," + _maxQMaxPressureInBand.ToString("F4") + "] peak=" + _maxQPeakPressure.ToString("F4"));
            Require(_runtime.ZoneDirector.IsAtFlight && _runtime.ZoneDirector.AltitudeKm > 0.0, "FlightZone was not driven to the ascent altitude.");
            _lastSmoothedAltitude = _runtime.ZoneDirector.SmoothedAltitudeNormalized;
            Require(_lastSmoothedAltitude > 0.0, "StageAtmosphere altitude input did not advance during Max-Q.");
            Debug.Log("[STARBASE-M3T2] MAX-Q complete: M_maxq=" + _perfectMMaxQ.ToString("F6") + " peakPressure=" + _maxQPeakPressure.ToString("F4") +
                      " greenBandObserved=[" + _maxQMinPressureInBand.ToString("F4") + "," + _maxQMaxPressureInBand.ToString("F4") + "] cameraSmoothed=" + _lastSmoothedAltitude.ToString("F4"));
            _phase = PhaseStaging;
            TickStaging();
        }

        private static void TickStaging()
        {
            double cash = _observed.Economy.Cash.ToDouble();
            if (cash < _minimumPerfectCash) { _minimumPerfectCash = cash; }
            Require(cash + Epsilon >= _cashBeforePerfect, "Cash was deducted during hot staging.");
            if (_primaryHeld)
            {
                if (!ReleasePrimary()) { return; }
                if (_stagingTapped)
                {
                    Debug.Log("[STARBASE-M3T2] HOT STAGING tap release delivered at progress=" + _stagingTapProgress.ToString("F4"));
                }
            }
            StagingRules rules = _flight.Rules.Staging;
            if (_flight.Phase == ManualFlightPhase.HotStaging)
            {
                double progress = _flight.StagingProgress;
                double middle = (rules.GreenMin + rules.GreenMax) * 0.5;
                if (!_stagingCaptured && progress >= rules.GreenMin + 0.035 && progress <= middle)
                {
                    Capture(StagingShot);
                    _stagingCaptured = true;
                }
                if (!_stagingTapped && progress >= middle && progress <= rules.GreenMax)
                {
                    if (!PressPrimary()) { return; }
                    _stagingTapped = true;
                    _stagingTapProgress = progress;
                    if (!ReleasePrimary()) { return; }
                    Debug.Log("[STARBASE-M3T2] HOT STAGING tap delivered at progress=" + progress.ToString("F4") + " green=[" + rules.GreenMin + "," + rules.GreenMax + "]");
                }
                if (_stagingTapped) { Require(Now - _boundAt < 80f, "Hot staging tap was not consumed."); }
                return;
            }
            if (_flight.Phase != ManualFlightPhase.Settlement) { throw new InvalidOperationException("Unexpected phase during staging: " + _flight.Phase); }
            Require(_stagingCaptured && _stagingTapped, "Staging settled without the green-window click sequence.");
            BeginPerfectSettlement();
        }

        private static void BeginPerfectSettlement()
        {
            _perfectReceipt = _flight.Settlement;
            Require(_perfectReceipt != null, "Settlement receipt was not published.");
            ManualFlightRules rules = _flight.Rules;
            ManualFlightSettlementRules settlement = rules.Settlement;
            Require(_flight.Phase == ManualFlightPhase.Settlement && !_flight.IsActive, "Controller is not parked at settlement.");
            Require(_perfectReceipt.AttemptId == _perfectAttemptId, "Receipt belongs to a different attempt.");
            Require(_perfectReceipt.MIgnition >= 1.0 - 1e-3, "Receipt lost perfect ignition: " + _perfectReceipt.MIgnition);
            Require(_perfectReceipt.MMaxQ >= 0.995, "Receipt lost Max-Q green control: " + _perfectReceipt.MMaxQ);
            Require(Math.Abs(_perfectReceipt.MStaging - 1.0) <= Epsilon, "Receipt staging is not perfect: " + _perfectReceipt.MStaging.ToString("F6"));
            Require(Math.Abs(_perfectReceipt.HeightMultiplier - settlement.MaximumHeightFactor) <= 1e-6, "Perfect height multiplier is not capped at configured 1.5x: " + _perfectReceipt.HeightMultiplier);
            Require(_perfectReceipt.HeightMultiplier > 1.49 && _perfectReceipt.HeightMultiplier <= 1.5 + Epsilon, "Perfect multiplier did not reach configured cap.");
            Require(Math.Abs(_perfectReceipt.HManualKm - _perfectReceipt.HMaxKm * settlement.MaximumHeightFactor) <= 1e-6 * Math.Max(1.0, _perfectReceipt.HMaxKm), "H_manual does not equal H_max times configured multiplier.");
            Require(_perfectReceipt.Grade == ManualFlightGrade.S, "Perfect flight grade is not S: " + _perfectReceipt.Grade);
            Require(_perfectReceipt.CashReward.ToDouble() > 0.0 && _perfectReceipt.ScienceReward > 0.0, "Perfect flight did not award both currencies.");
            Require(_perfectReceipt.UnlockedMilestoneIds != null && _perfectReceipt.UnlockedMilestoneIds.Count == _perfectReceipt.MilestonesUnlocked,
                    "Perfect receipt milestone count and id list disagree.");
            // Automatic launches keep running during manual flight and normally bank the
            // 50 km / 100 km milestones before a 26-second ascent can settle. In that case
            // the receipt must truthfully report zero new unlocks while still advancing the
            // monotonic altitude record to the manual result. Isolated unlock behaviour is
            // covered by ManualFlightTests with a fresh tracker.
            Require(_observed.Milestones.MaxAltitudeReachedKm + Epsilon >= _perfectReceipt.HManualKm,
                    "Perfect ascent did not advance the live altitude record.");
            if (!_perfectReceipt.ReachedNewMilestone)
            {
                Require(_observed.Milestones.IsUnlocked("ms_stratosphere") && _observed.Milestones.IsUnlocked("ms_karman"),
                        "Receipt reported no new milestone even though automatic flights had not banked the early milestones.");
            }
            Require(_observed.Milestones.MaxAltitudeReachedKm + Epsilon >= _perfectReceipt.HManualKm, "MilestoneTracker did not persist the new maximum altitude.");
            double cash = _observed.Economy.Cash.ToDouble();
            double science = _observed.Economy.Science;
            if (cash < _minimumPerfectCash) { _minimumPerfectCash = cash; }
            Require(cash + Epsilon >= _cashBeforePerfect + _perfectReceipt.CashReward.ToDouble(), "Ledger did not credit the full perfect cash reward.");
            // Automatic launch rewards continue to arrive during the overlay, so the
            // observed balance can exceed the opening balance plus this receipt.
            Require(science + 1e-6 * Math.Max(1.0, science) >= _scienceBeforePerfect + _perfectReceipt.ScienceReward, "Ledger did not credit the full perfect science reward.");
            Require(_minimumPerfectCash + Epsilon >= _cashBeforePerfect, "Cash dipped below its preflight balance.");
            Require(_overlay.IsFocused && _overlay.State == ManualFlightOverlayState.Flying && _hud.IsManuallyFolded, "Settlement card was not presented inside the immersive overlay.");
            Require(_runtime.ZoneDirector.IsAtFlight, "FlightZone transition did not complete during ascent.");
            Require(_runtime.ZoneDirector.SmoothedAltitudeNormalized >= _lastSmoothedAltitude, "Atmosphere altitude input regressed during ascent.");
            _backgroundDuringPerfect = _backgroundEvents - _backgroundAtPerfectStart;
            Require(_backgroundDuringPerfect > 0, "No background launch-stage revenue arrived while the FlightZone overlay was active.");
            Require(_cueIgnition == 1 && _cueMaxQ == 1 && _cueStaging == 1 && _cueSettled == 1,
                    "Segmented gameplay cues are incomplete: ignition=" + _cueIgnition + " maxq=" + _cueMaxQ + " staging=" + _cueStaging + " settled=" + _cueSettled);
            Require(_hapticError.Length == 0, _hapticError);
            _perfectSettledAt = Now;
            _phase = PhasePerfectSettlement;
            Capture(PerfectShot);
            Debug.Log("[STARBASE-M3T2] PERFECT settled: attempt=" + _perfectReceipt.AttemptId + " coeff=[" + _perfectReceipt.MIgnition.ToString("F6") + "," +
                      _perfectReceipt.MMaxQ.ToString("F6") + "," + _perfectReceipt.MStaging.ToString("F6") + "] multiplier=" + _perfectReceipt.HeightMultiplier.ToString("F4") +
                      " hMaxKm=" + _perfectReceipt.HMaxKm.ToString("F4") + " hManualKm=" + _perfectReceipt.HManualKm.ToString("F4") + " grade=" + _perfectReceipt.Grade +
                      " cashReward=" + _perfectReceipt.CashReward.Format() + " scienceReward=" + _perfectReceipt.ScienceReward.ToString("F2") + " milestones=" + string.Join(",", _perfectReceipt.UnlockedMilestoneIds) +
                      " newMilestones=" + _perfectReceipt.MilestonesUnlocked + " autoBankedBeforeSettlement=" + (_perfectReceipt.ReachedNewMilestone ? "none" : "ms_stratosphere,ms_karman") +
                      " cash=" + cash.ToString("F2") + " science=" + science.ToString("F2") + " minCash=" + _minimumPerfectCash.ToString("F2") +
                      " backgroundPayouts=" + _backgroundDuringPerfect + " haptics=" + _mock.LastHapticStyle + " cameraSmoothed=" + _runtime.ZoneDirector.SmoothedAltitudeNormalized.ToString("F4"));
        }

        private static void TickPerfectSettlement()
        {
            Require(_perfectReceipt != null && _flight.Phase == ManualFlightPhase.Settlement && !_flight.IsActive, "Settled controller resumed unexpectedly.");
            if (!_isVisible(_overlay.ReturnButton)) { throw new InvalidOperationException("Settlement return button is not visible."); }
            if (!_perfectPersisted)
            {
                SaveData saved = ReadSaved();
                if (saved != null)
                {
                    double storedCash = BigDouble.FromComponents(saved.Economy.CashMantissa, saved.Economy.CashExponent).ToDouble();
                    bool hasMilestones = saved.Milestones.UnlockedMilestoneIds != null;
                    if (hasMilestones)
                    {
                        for (int i = 0; i < _perfectReceipt.UnlockedMilestoneIds.Count; i++)
                        {
                            bool found = false;
                            for (int j = 0; j < saved.Milestones.UnlockedMilestoneIds.Count; j++)
                            {
                                if (saved.Milestones.UnlockedMilestoneIds[j] == _perfectReceipt.UnlockedMilestoneIds[i]) { found = true; break; }
                            }
                            if (!found) { hasMilestones = false; break; }
                        }
                    }
                    _perfectPersisted = hasMilestones &&
                        saved.Milestones.MaxAltitudeReachedKm + Epsilon >= _perfectReceipt.HManualKm &&
                        storedCash + Epsilon >= _cashBeforePerfect + _perfectReceipt.CashReward.ToDouble() &&
                        saved.Economy.Science + 1e-6 >= _scienceBeforePerfect + _perfectReceipt.ScienceReward;
                    if (_perfectPersisted)
                    {
                        Debug.Log("[STARBASE-M3T2] PERFECT persisted: saves=" + _runtime.SaveManager.SaveCount + " dirty=" + _runtime.SaveManager.IsDirty +
                                  " storedCash=" + storedCash.ToString("F2") + " storedScience=" + saved.Economy.Science.ToString("F2") +
                                  " storedMaxAltitudeKm=" + saved.Milestones.MaxAltitudeReachedKm.ToString("F4") + " unlocked=" + string.Join(",", saved.Milestones.UnlockedMilestoneIds));
                    }
                }
            }
            if (Now < _perfectSettledAt + SettlementHoldSec || !_perfectPersisted)
            {
                if (Now - _boundAt > 120f) { throw new TimeoutException("Perfect reward was not autosaved/persisted in time; saves=" + _runtime.SaveManager.SaveCount + " dirty=" + _runtime.SaveManager.IsDirty); }
                return;
            }
            bool hit;
            Require(TryPointerClick(_overlay.ReturnButton, out hit) && hit, "GraphicRaycaster did not deliver the return-to-base click.");
            Require(_overlay.State == ManualFlightOverlayState.Returning, "Return click did not start the BaseZone transition.");
            _returnDeadline = Now + 14f;
            _phase = PhaseReturnFromPerfect;
            Debug.Log("[STARBASE-M3T2] Return-to-base click hit after perfect settlement; targetZone=" + _runtime.ZoneDirector.TargetZone);
        }

        private static bool _isVisible(Component component) { return component != null && component.gameObject.activeInHierarchy; }

        private static void TickReturnFromPerfect()
        {
            Require(Now < _returnDeadline, "Timed out restoring BaseZone after perfect run.");
            if (_overlay.State != ManualFlightOverlayState.Hidden || _overlay.IsFocused) { return; }
            if (!_runtime.ZoneDirector.IsAtBase || _hud.IsManuallyFolded || !_runtime.World.IsStageVisible) { return; }
            if (_baseHoldStartedAt <= 0f) { _baseHoldStartedAt = Now; }
            if (Now - _baseHoldStartedAt < BaseSettleSec) { return; }
            Capture(ReturnedShot);
            double cash = _observed.Economy.Cash.ToDouble();
            Require(cash + Epsilon >= _cashBeforePerfect, "Returning to base changed the banked reward.");
            Require(_hud.ManualFlightButton != null && _hud.ManualFlightButton.interactable, "Manual-flight HUD entry was not restored.");
            _nextActionAt = Now + 0.8f;
            _phase = PhaseBeforeFailure;
            _baseHoldStartedAt = 0f;
            Debug.Log("[STARBASE-M3T2] BASE restored after perfect run: zone=" + _runtime.ZoneDirector.TargetZone + " isAtBase=" + _runtime.ZoneDirector.IsAtBase +
                      " hudFolded=" + _hud.IsManuallyFolded + " overlay=" + _overlay.State + " stageVisible=" + _runtime.World.IsStageVisible +
                      " funds=" + ProbeText("FundsValue") + " backgroundPayouts=" + _backgroundEvents);
        }

        private static void TickBeforeFailure()
        {
            if (Now < _nextActionAt) { return; }
            _failureCashStart = _observed.Economy.Cash.ToDouble();
            _failureScienceStart = _observed.Economy.Science;
            _minimumFailureCash = _failureCashStart;
            _backgroundAtFailureStart = _backgroundEvents;
            bool hit;
            Require(TryPointerClick(_hud.ManualFlightButton, out hit) && hit, "GraphicRaycaster did not deliver the second HUD MANUAL FLIGHT click.");
            Require(_overlay.IsFocused && _overlay.State == ManualFlightOverlayState.Flying && _hud.IsManuallyFolded && _runtime.IsManualFlightFocused, "Second attempt did not enter immersive flight.");
            Require(_flight.IsActive && _flight.Phase == ManualFlightPhase.Ignition && _flight.AttemptId != _perfectAttemptId, "Second attempt did not receive a fresh attempt id.");
            _failureAttemptId = _flight.AttemptId;
            _phase = PhaseFailureFlight;
            Debug.Log("[STARBASE-M3T2] FAILURE attempt started via HUD raycast: attempt=" + _failureAttemptId + " cashStart=" + _failureCashStart.ToString("F2") + "; no flight controls will be pressed.");
        }

        private static void TickFailureFlight()
        {
            double cash = _observed.Economy.Cash.ToDouble();
            if (cash < _minimumFailureCash) { _minimumFailureCash = cash; }
            Require(cash + Epsilon >= _failureCashStart, "An unattended flight deducted cash: before=" + _failureCashStart + " current=" + cash);
            Require(!_primaryHeld, "Failure run must be unattended.");
            if (_flight.Phase != ManualFlightPhase.Settlement) { return; }
            _failureReceipt = _flight.Settlement;
            Require(_failureReceipt != null, "Failure run did not publish a receipt.");
            ManualFlightRules rules = _flight.Rules;
            double floorFactor = Math.Max(rules.Settlement.MinimumHeightFactor,
                Math.Min(rules.Settlement.MaximumHeightFactor, rules.Settlement.BaseHeightFactor + rules.Settlement.StagingHeightWeight * rules.Staging.DepletedScore));
            Require(_failureReceipt.AttemptId == _failureAttemptId && _failureAttemptId != _perfectAttemptId, "Failure receipt is not for the second attempt.");
            Require(Math.Abs(_failureReceipt.MIgnition) <= Epsilon, "Unattended ignition was not zero: " + _failureReceipt.MIgnition);
            Require(Math.Abs(_failureReceipt.MMaxQ) <= Epsilon, "Unattended Max-Q was not zero: " + _failureReceipt.MMaxQ);
            Require(Math.Abs(_failureReceipt.MStaging - rules.Staging.DepletedScore) <= Epsilon, "Depleted staging did not receive configured floor score.");
            Require(Math.Abs(_failureReceipt.HeightMultiplier - floorFactor) <= Epsilon, "Unattended height factor is not the configured floor: " + _failureReceipt.HeightMultiplier + " expected=" + floorFactor);
            Require(Math.Abs(_failureReceipt.HManualKm - _failureReceipt.HMaxKm * floorFactor) <= 1e-6 * Math.Max(1.0, _failureReceipt.HMaxKm), "Failure H_manual differs from H_max times floor.");
            Require(_failureReceipt.HManualKm > 0.0 && _failureReceipt.HManualKm < _failureReceipt.HMaxKm, "Failure floor is not a positive sub-theoretical altitude.");
            Require(_failureReceipt.Grade == ManualFlightGrade.B, "Floor failure grade is not B: " + _failureReceipt.Grade);
            Require(_failureReceipt.CashReward.ToDouble() > 0.0 && _failureReceipt.ScienceReward >= rules.Settlement.ScienceMin - Epsilon && _failureReceipt.ScienceReward > 0.0, "Failure did not award basic cash and science.");
            Require(_failureReceipt.CashReward.ToDouble() < _perfectReceipt.CashReward.ToDouble(), "Failure basic cash should be lower than perfect cash.");
            Require(!_failureReceipt.ReachedNewMilestone && (_failureReceipt.UnlockedMilestoneIds == null || _failureReceipt.UnlockedMilestoneIds.Count == 0), "Lower failure altitude should not break a new milestone.");
            double settledCash = _observed.Economy.Cash.ToDouble();
            double settledScience = _observed.Economy.Science;
            Require(settledCash + Epsilon >= _failureCashStart + _failureReceipt.CashReward.ToDouble(), "Ledger did not credit the failure cash reward.");
            Require(settledScience + 1e-6 * Math.Max(1.0, settledScience) >= _failureScienceStart + _failureReceipt.ScienceReward, "Ledger did not credit the full failure science reward.");
            Require(_minimumFailureCash + Epsilon >= _failureCashStart, "Cash dipped below its balance at failure-flight start.");
            Require(_observed.Milestones.MaxAltitudeReachedKm + Epsilon >= _perfectReceipt.HManualKm, "A weaker manual attempt lowered the stored maximum altitude.");
            double replayCash = _observed.Economy.Cash.ToDouble();
            double replayScience = _observed.Economy.Science;
            ManualFlightSettlement replay = _observed.CommitManualFlight(_failureReceipt.AttemptId, 1.0, 1.0, 1.0, _failureReceipt.HManualKm * 10.0, true);
            _flight.Tick(0.05);
            double cashAfterReplay = _observed.Economy.Cash.ToDouble();
            double scienceAfterReplay = _observed.Economy.Science;
            Require(ReferenceEquals(replay, _failureReceipt), "Duplicate commit did not return the original immutable receipt.");
            Require(cashAfterReplay == replayCash && scienceAfterReplay == replayScience, "Duplicate settlement credited the ledger a second time.");
            Require(_observed.Economy.Cash.ToDouble() == replayCash && _observed.Economy.Science == replayScience, "Settled controller Tick changed the banked balances.");
            _earlySettledReplayAttempts++;
            _failureSettledAt = Now;
            _phase = PhaseFailureSettlement;
            Capture(FailureShot);
            Debug.Log("[STARBASE-M3T2] FAILURE settled: attempt=" + _failureReceipt.AttemptId + " coeff=[" + _failureReceipt.MIgnition.ToString("F6") + "," +
                      _failureReceipt.MMaxQ.ToString("F6") + "," + _failureReceipt.MStaging.ToString("F6") + "] multiplier=" + _failureReceipt.HeightMultiplier.ToString("F4") +
                      " hManualKm=" + _failureReceipt.HManualKm.ToString("F4") + " grade=" + _failureReceipt.Grade + " cashReward=" + _failureReceipt.CashReward.Format() +
                      " scienceReward=" + _failureReceipt.ScienceReward.ToString("F2") + " cash=" + settledCash.ToString("F2") + " science=" + settledScience.ToString("F2") +
                      " minCashDuringFlight=" + _minimumFailureCash.ToString("F2") + " cashStart=" + _failureCashStart.ToString("F2") +
                      " replayUnchanged=true receiptSameReference=true");
        }

        private static void TickFailureSettlement()
        {
            Require(_flight.Phase == ManualFlightPhase.Settlement && !_flight.IsActive, "Failure settlement is no longer parked.");
            Require(_cueIgnition == 1 && _cueMaxQ == 1 && _cueStaging == 1 && _cueSettled == 2, "Cue count changed during unattended run.");
            if (!_failurePersisted)
            {
                SaveData saved = ReadSaved();
                if (saved != null)
                {
                    double storedCash = BigDouble.FromComponents(saved.Economy.CashMantissa, saved.Economy.CashExponent).ToDouble();
                    _failurePersisted = storedCash + Epsilon >= _failureCashStart + _failureReceipt.CashReward.ToDouble() &&
                        saved.Economy.Science + 1e-6 >= _failureScienceStart + _failureReceipt.ScienceReward &&
                        saved.Milestones.MaxAltitudeReachedKm + Epsilon >= _perfectReceipt.HManualKm;
                    if (_failurePersisted)
                    {
                        Debug.Log("[STARBASE-M3T2] FAILURE persisted: saves=" + _runtime.SaveManager.SaveCount + " storedCash=" + storedCash.ToString("F2") +
                                  " storedScience=" + saved.Economy.Science.ToString("F2") + " storedMaxAltitudeKm=" + saved.Milestones.MaxAltitudeReachedKm.ToString("F4") +
                                  " unlocked=" + string.Join(",", saved.Milestones.UnlockedMilestoneIds));
                    }
                }
            }
            if (Now < _failureSettledAt + SettlementHoldSec || !_failurePersisted)
            {
                if (Now - _boundAt > 150f) { throw new TimeoutException("Failure reward was not autosaved/persisted in time; saves=" + _runtime.SaveManager.SaveCount + " dirty=" + _runtime.SaveManager.IsDirty); }
                return;
            }
            bool hit;
            Require(TryPointerClick(_overlay.ReturnButton, out hit) && hit, "GraphicRaycaster did not deliver the failure-card return click.");
            Require(_overlay.State == ManualFlightOverlayState.Returning, "Failure return click did not start the BaseZone transition.");
            _returnDeadline = Now + 14f;
            _phase = PhaseReturnFromFailure;
            Debug.Log("[STARBASE-M3T2] Return-to-base click hit after failure settlement.");
        }

        private static void TickReturnFromFailure()
        {
            Require(Now < _returnDeadline, "Timed out restoring BaseZone after failure run.");
            if (_overlay.State != ManualFlightOverlayState.Hidden || _overlay.IsFocused) { return; }
            if (!_runtime.ZoneDirector.IsAtBase || _hud.IsManuallyFolded || !_runtime.World.IsStageVisible) { return; }
            if (_baseHoldStartedAt <= 0f) { _baseHoldStartedAt = Now; }
            if (Now - _baseHoldStartedAt < BaseSettleSec) { return; }
            Capture(FinalShot);
            double finalCash = _observed.Economy.Cash.ToDouble();
            double finalScience = _observed.Economy.Science;
            _backgroundDuringFailure = _backgroundEvents - _backgroundAtFailureStart;
            string finalFunds = ProbeText("FundsValue");
            Require(finalCash + Epsilon >= _failureCashStart + _failureReceipt.CashReward.ToDouble(), "Final balance lost a manual-flight credit.");
            Require(finalScience + 1e-6 >= _scienceBeforePerfect + _perfectReceipt.ScienceReward + _failureReceipt.ScienceReward, "Final science lost a manual-flight credit.");
            Require(_backgroundDuringFailure > 0, "No background launch-stage revenue arrived during the unattended flight.");
            Require(finalFunds.Length > 3 && finalFunds != "$0.00" && finalFunds != _preferredFunds, "Restored HUD did not show the grown bank balance: " + finalFunds);
            Require(_hud.ManualFlightButton != null && _hud.ManualFlightButton.interactable && _runtime.IsBound, "Base HUD is not live after both returns.");
            Require(string.IsNullOrEmpty(_runtime.SaveManager.LastSaveError), "SaveManager reported an error: " + _runtime.SaveManager.LastSaveError);
            Require(_flightPeakBatches > 0 && _flightPeakBatches < 50, "Flight overlay peak Batches reached the red line: " + _flightPeakBatches);
            Require(_basePeakBatches > 0 && _basePeakBatches < 50, "Steady Base HUD peak Batches reached the red line: " + _basePeakBatches);
            Require(_hapticError.Length == 0, _hapticError);
            Debug.Log("[STARBASE-M3T2] COMPLETE: preferredCash=" + _cashAtBind.ToString("F2") + " finalCash=" + finalCash.ToString("F2") +
                      " finalScience=" + finalScience.ToString("F2") + " preferredFunds=" + _preferredFunds + " finalFunds=" + finalFunds +
                      " saves=" + _runtime.SaveManager.SaveCount + " dirty=" + _runtime.SaveManager.IsDirty + " replayAttempts=" + _earlySettledReplayAttempts +
                      " backgroundPayoutsDuringFlight=[" + _backgroundDuringPerfect + "," + _backgroundDuringFailure + "]" +
                      " flightPeakBatches=" + _flightPeakBatches + " steadyBasePeakBatches=" + _basePeakBatches + " excludedBaseWarmupSamples=" + _baseWarmupSamples + " finalBatches=" + _lastBatches +
                      " targetZone=" + _runtime.ZoneDirector.TargetZone + " overlay=" + _overlay.State + " hudFolded=" + _hud.IsManuallyFolded +
                      " cues=[Light:" + _cueIgnition + ",MediumMaxQ:" + _cueMaxQ + ",Heavy:" + _cueStaging + ",MediumSettle:" + _cueSettled + "].");
            Finish(0);
        }

        private static SaveData ReadSaved()
        {
            string raw = PlayerPrefs.GetString(SaveKey, "");
            if (string.IsNullOrEmpty(raw)) { return null; }
            return SaveSerializer.Deserialize(raw);
        }

        private static string ProbeText(string objectName)
        {
            GameObject go = GameObject.Find(objectName);
            if (go == null) { return ""; }
            TMP_Text text = go.GetComponent<TMP_Text>();
            return text != null ? text.text ?? "" : "";
        }

        private static void Capture(Shot shot)
        {
            // ScreenCapture re-enters the editor renderer; do not count its transient
            // offscreen/copy passes as gameplay draw batches.
            _metricsSuppressedUntil = Now + CaptureSettleSec;
            ScreenCapture.CaptureScreenshot(shot.Path, CaptureScale);
            Debug.Log("[STARBASE-M3T2] capture requested: " + shot.Label + " -> " + shot.Path + " phase=" + _flight.Phase + " attempt=" + _flight.AttemptId);
        }

        private static bool PressPrimary()
        {
            if (_primaryHeld) { return true; }
            if (_overlay.PrimaryButtonObject == null || !_overlay.PrimaryButtonObject.activeInHierarchy) { return false; }
            PointerEventData pointer = RaycastAtCenter(_overlay.PrimaryButtonObject);
            if (pointer == null) { return false; }
            GameObject handler = ExecuteEvents.GetEventHandler<IPointerDownHandler>(_overlay.PrimaryButtonObject);
            if (handler == null || !ExecuteEvents.Execute(handler, pointer, ExecuteEvents.pointerDownHandler)) { return false; }
            _primaryHeld = true;
            return true;
        }

        private static bool ReleasePrimary()
        {
            if (!_primaryHeld) { return true; }
            if (_overlay.PrimaryButtonObject == null || !_overlay.PrimaryButtonObject.activeInHierarchy) { return false; }
            PointerEventData pointer = RaycastAtCenter(_overlay.PrimaryButtonObject);
            if (pointer == null) { return false; }
            GameObject handler = ExecuteEvents.GetEventHandler<IPointerUpHandler>(_overlay.PrimaryButtonObject);
            if (handler == null || !ExecuteEvents.Execute(handler, pointer, ExecuteEvents.pointerUpHandler)) { return false; }
            _primaryHeld = false;
            return true;
        }

        private static PointerEventData RaycastAtCenter(GameObject target)
        {
            if (target == null || EventSystem.current == null) { return null; }
            RectTransform rect = target.transform as RectTransform;
            if (rect == null) { return null; }
            Canvas canvas = target.GetComponentInParent<Canvas>();
            Camera camera = canvas != null && canvas.renderMode != RenderMode.ScreenSpaceOverlay ? canvas.worldCamera : null;
            Vector3 worldPoint = rect.TransformPoint(rect.rect.center);
            Vector2 screenPoint = RectTransformUtility.WorldToScreenPoint(camera, worldPoint);
            PointerEventData pointer = new PointerEventData(EventSystem.current);
            pointer.position = screenPoint;
            pointer.button = PointerEventData.InputButton.Left;
            pointer.clickCount = 1;
            Hits.Clear();
            EventSystem.current.RaycastAll(pointer, Hits);
            for (int i = 0; i < Hits.Count; i++)
            {
                if (Hits[i].gameObject == target)
                {
                    pointer.pointerCurrentRaycast = Hits[i];
                    pointer.pointerPressRaycast = Hits[i];
                    return pointer;
                }
            }
            if (target.name == "ThumbPrimaryButton" || target.name == "ManualFlightButton" || target.name == "ManualFlightReturnButton")
            {
                string hitNames = "";
                for (int i = 0; i < Hits.Count; i++) { hitNames += Hits[i].gameObject.name + ";"; }
                Debug.LogWarning("[STARBASE-M3T2] raycast miss " + target.name + ": screenPoint=" + screenPoint + " center=" + rect.rect.center +
                                 " size=" + rect.rect.size + " active=" + target.activeInHierarchy + " screen=" + Screen.width + "x" + Screen.height +
                                 " scale=" + (canvas != null ? canvas.scaleFactor : -1f) + " hits=[" + hitNames + "]");
            }
            return null;
        }

        private static bool TryPointerClick(UnityEngine.UI.Button button, out bool raycastHit)
        {
            raycastHit = false;
            if (button == null || !button.interactable || !button.gameObject.activeInHierarchy || EventSystem.current == null) { return false; }
            PointerEventData pointer = RaycastAtCenter(button.gameObject);
            if (pointer == null) { return false; }
            raycastHit = true;
            GameObject handler = ExecuteEvents.GetEventHandler<IPointerClickHandler>(button.gameObject);
            return handler != null && ExecuteEvents.Execute(handler, pointer, ExecuteEvents.pointerClickHandler);
        }

        private static void Require(bool condition, string message)
        {
            if (!condition) { throw new InvalidOperationException(message); }
        }

        private static void Fail(string reason)
        {
            if (_exiting) { return; }
            _exiting = true;
            Debug.LogError("[STARBASE-M3T2] FAIL phase=" + _phase + " flightPhase=" + (_flight != null ? _flight.Phase.ToString() : "unbound") + ": " + reason);
            Finish(1);
        }

        private static void Finish(int exitCode)
        {
            _exiting = true;
            SessionState.SetBool(ActiveKey, false);
            EditorApplication.Exit(exitCode);
        }

        private static void ConfigurePortraitGameView()
        {
            try
            {
                Assembly editor = typeof(EditorWindow).Assembly;
                Type gameViewType = editor.GetType("UnityEditor.GameView");
                Type sizesType = editor.GetType("UnityEditor.GameViewSizes");
                Type sizeType = editor.GetType("UnityEditor.GameViewSize");
                Type sizeKindType = editor.GetType("UnityEditor.GameViewSizeType");
                if (gameViewType == null || sizesType == null || sizeType == null || sizeKindType == null)
                {
                    throw new InvalidOperationException("GameView sizing API is unavailable.");
                }
                const BindingFlags Instance = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;
                EditorWindow gameView = EditorWindow.GetWindow(gameViewType);
                object sizes = sizesType.BaseType.GetProperty("instance", BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic).GetValue(null, null);
                object group = sizesType.GetProperty("currentGroup", Instance).GetValue(sizes, null);
                int count = (int)group.GetType().GetMethod("GetTotalCount", Instance).Invoke(group, null);
                int selected = -1;
                for (int i = 0; i < count; i++)
                {
                    object item = group.GetType().GetMethod("GetGameViewSize", Instance).Invoke(group, new object[] { i });
                    if ((string)item.GetType().GetProperty("displayText", Instance).GetValue(item, null) == "STARBASE Portrait 1080x1920")
                    {
                        selected = i;
                        break;
                    }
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
                Debug.Log("[STARBASE-M3T2] GameView portrait size selected: index=" + selected);
            }
            catch (Exception error)
            {
                Debug.LogWarning("[STARBASE-M3T2] Portrait GameView selection failed: " + error);
            }
        }

        private static void RenderStats(out int batches, out int drawCalls)
        {
            batches = -1;
            drawCalls = -1;
            if (!_batchesRecorder.Valid)
            {
                _batchesRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Batches Count", 15);
            }
            if (_batchesRecorder.Valid) { batches = (int)_batchesRecorder.LastValue; }
            Type stats = null;
            foreach (Assembly assembly in AppDomain.CurrentDomain.GetAssemblies())
            {
                stats = assembly.GetType("UnityEditor.UnityStats", false);
                if (stats != null) { break; }
            }
            if (stats != null)
            {
                PropertyInfo callsProperty = stats.GetProperty("drawCalls", BindingFlags.Public | BindingFlags.Static);
                if (callsProperty != null) { drawCalls = Convert.ToInt32(callsProperty.GetValue(null, null)); }
                if (batches < 0)
                {
                    PropertyInfo batchesProperty = stats.GetProperty("batches", BindingFlags.Public | BindingFlags.Static);
                    if (batchesProperty != null) { batches = Convert.ToInt32(batchesProperty.GetValue(null, null)); }
                }
            }
        }
    }
}
