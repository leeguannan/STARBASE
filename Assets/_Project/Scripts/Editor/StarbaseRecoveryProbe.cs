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
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Recovery;
using TMPro;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.Profiling;
using Unity.Profiling;

namespace Starbase.EditorTools
{
    /// <summary>Drives the real landing HUD through earned cells, a piloted S catch, and an unattended RUD.</summary>
    [InitializeOnLoad]
    public static class StarbaseRecoveryProbe
    {
        private const string ActiveKey = "Starbase.RecoveryProbe.Active";
        private const string StartedKey = "Starbase.RecoveryProbe.Started";
        private const string ScenePath = "Assets/_Project/Scenes/00_Bootstrap.unity";
        private const string SaveKey = "starbase.progression.v1";
        private const double Epsilon = 1e-6;
        private const int CaptureScale = 2;
        private const float WaitTimeScale = 8f;
        private const double DescentGuidance = 24.0;
        private const double ApproachGuidance = 8.0;
        private const double TerminalGuidance = 4.0;
        private const double TerminalGateMeters = 30.0;
        private const double ApproachGateMeters = 300.0;
        private const double TargetTouchdownSpeedMps = 1.2;
        private const double CaptureSettleSec = 0.55;
        private const double SettlementHoldSec = 0.75;
        private const int PhaseWaiting = 0;
        private const int PhaseStartS = 1;
        private const int PhaseControlled = 2;
        private const int PhaseSettlementS = 3;
        private const int PhaseReturnS = 4;
        private const int PhaseStartRud = 5;
        private const int PhaseUnattended = 6;
        private const int PhaseSettlementRud = 7;
        private const int PhaseReturnRud = 8;
        private static readonly List<RaycastResult> Hits = new List<RaycastResult>(12);
        private static SpaceportRuntime _runtime;
        private static PipelineOrchestrator _observed;
        private static TelemetryHud _hud;
        private static PrecisionRecoveryOverlay _overlay;
        private static PrecisionRecoveryController _recovery;
        private static EditorMockPlatformService _mock;
        private static RecoverySettlement _sReceipt;
        private static RecoverySettlement _rudReceipt;
        private static int _phase = -1;
        private static bool _exiting;
        private static bool _primaryHeld;
        private static bool _chargeOneLogged;
        private static bool _preferredShotRequested;
        private static bool _preferredShotCaptured;
        private static bool _reentryShotRequested;
        private static bool _burnShotRequested;
        private static bool _sShotRequested;
        private static bool _returnedShotRequested;
        private static bool _rudShotRequested;
        private static bool _finalShotRequested;
        private static bool _sReplayChecked;
        private static bool _rudReplayChecked;
        private static bool _sPersisted;
        private static bool _rudPersisted;
        private static bool _flightAccounting;
        private static float _playStartedAt;
        private static float _boundAt;
        private static float _chargeReadyAt;
        private static float _preferredShotAt;
        private static float _nextActionAt;
        private static float _deadline;
        private static float _settledAt;
        private static float _shotAt;
        private static float _baseRestoredAt;
        private static double _initialCash;
        private static double _initialScience;
        private static double _minCash;
        private static double _startCash;
        private static double _startScience;
        private static double _minFlightCash;
        private static double _sCashMin;
        private static double _rudCashStart;
        private static double _rudScienceStart;
        private static double _rudCashMin;
        private static int _initialCharges;
        private static int _chargesBeforeSpend;
        private static int _rudChargesBeforeClick;
        private static long _backgroundAtStart;
        private static long _backgroundDuringS;
        private static long _backgroundDuringRud;
        private static long _launchesAtStart;
        private static long _launchesDuringS;
        private static long _launchesDuringRud;
        private static long _backgroundEvents;
        private static long _automaticLaunches;
        private static double _maxAbsLateral;
        private static double _maxDescentSpeed;
        private static double _minFuel;
        private static double _burnSeconds;
        private static bool _sawRetroS;
        private static bool _sawRetroRud;
        private static long _burnPresses;
        private static long _burnReleases;
        private static long _steeringDragEvents;
        private static long _steeringMisses;
        private static long _primaryMisses;
        private static long _raycastMissLogs;
        private static double _lastElapsed = -1.0;
        private static double _lastElapsedAt;
        private static double _maxFrameDt;
        private static long _controllerFrames;
        private static int _cueReentry;
        private static int _cueGate;
        private static int _cueEmptyS;
        private static int _cueEmptyRud;
        private static int _cueGradeS;
        private static int _cueGradeA;
        private static int _cueRud;
        private static string _hapticError = "";
        private static string _preferredFunds = "";
        private static string _afterSFunds = "";
        private static string _finalFunds = "";
        private static string _rudGradeText = "";
        private static string _sGradeText = "";
        private static ProfilerRecorder _batchesRecorder;
        private static int _flightPeakBatches;
        private static int _steadyBasePeakBatches;
        private static int _lastBatches = -1;
        private static int _baseWarmupSamples;
        private static int _saveCountBeforeS;
        private static int _saveCountBeforeRud;
        private static float _metricsSuppressedUntil;
        private static float _stableBaseFrom;
        private static bool _measureSteadyBase;

        static StarbaseRecoveryProbe()
        {
            EditorApplication.update -= Tick;
            EditorApplication.update += Tick;
        }

        [MenuItem("STARBASE/M3-T3 Validation/Precision Recovery S And Unattended RUD (GUI)")]
        public static void Begin()
        {
            if (EditorApplication.isPlaying) { throw new InvalidOperationException("Exit Play Mode before starting the recovery probe."); }
            Time.timeScale = 1f;
            PlayerPrefs.DeleteKey(SaveKey);
            PlayerPrefs.Save();
            ResetState();
            ConfigurePortraitGameView();
            SessionState.SetBool(ActiveKey, true);
            SessionState.SetBool(StartedKey, false);
            EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);
            EditorApplication.EnterPlaymode();
            Debug.Log("[STARBASE-M3T3] Queued GUI Play Mode validation; real uGUI pointer handlers will earn cells and fly two recoveries.");
        }

        private static void ResetState()
        {
            _runtime = null; _observed = null; _hud = null; _overlay = null; _recovery = null; _mock = null;
            _sReceipt = null; _rudReceipt = null; _phase = -1; _exiting = false; _primaryHeld = false;
            _chargeOneLogged = false; _preferredShotRequested = false; _preferredShotCaptured = false;
            _reentryShotRequested = false; _burnShotRequested = false; _sShotRequested = false;
            _returnedShotRequested = false; _rudShotRequested = false; _finalShotRequested = false;
            _sReplayChecked = false; _rudReplayChecked = false; _sPersisted = false; _rudPersisted = false;
            _flightAccounting = false; _playStartedAt = 0f; _boundAt = 0f; _chargeReadyAt = 0f; _preferredShotAt = 0f;
            _nextActionAt = 0f; _deadline = 0f; _settledAt = 0f; _shotAt = 0f; _baseRestoredAt = 0f;
            _initialCash = 0.0; _initialScience = 0.0; _minCash = 0.0; _startCash = 0.0; _startScience = 0.0; _minFlightCash = 0.0;
            _sCashMin = 0.0; _rudCashStart = 0.0; _rudScienceStart = 0.0; _rudCashMin = 0.0;
            _initialCharges = 0; _chargesBeforeSpend = 0; _rudChargesBeforeClick = 0;
            _backgroundAtStart = 0L; _backgroundDuringS = 0L; _backgroundDuringRud = 0L; _launchesAtStart = 0L;
            _launchesDuringS = 0L; _launchesDuringRud = 0L; _backgroundEvents = 0L; _automaticLaunches = 0L;
            _maxAbsLateral = 0.0; _maxDescentSpeed = 0.0; _minFuel = 160.0; _burnSeconds = 0.0; _sawRetroS = false; _sawRetroRud = false;
            _burnPresses = 0L; _burnReleases = 0L; _steeringDragEvents = 0L; _steeringMisses = 0L; _primaryMisses = 0L; _raycastMissLogs = 0L;
            _lastElapsed = -1.0; _lastElapsedAt = 0.0; _maxFrameDt = 0.0; _controllerFrames = 0L;
            _cueReentry = 0; _cueGate = 0; _cueEmptyS = 0; _cueEmptyRud = 0; _cueGradeS = 0; _cueGradeA = 0; _cueRud = 0;
            _hapticError = ""; _preferredFunds = ""; _afterSFunds = ""; _finalFunds = ""; _rudGradeText = ""; _sGradeText = "";
            _flightPeakBatches = 0; _steadyBasePeakBatches = 0; _lastBatches = -1; _baseWarmupSamples = 0;
            _saveCountBeforeS = 0; _saveCountBeforeRud = 0; _metricsSuppressedUntil = 0f; _stableBaseFrom = 0f; _measureSteadyBase = false;
        }

        private static float Now { get { return (float)EditorApplication.timeSinceStartup; } }

        private static void Tick()
        {
            if (!SessionState.GetBool(ActiveKey, false) || _exiting || !EditorApplication.isPlaying) { return; }
            try
            {
                if (!SessionState.GetBool(StartedKey, false))
                {
                    SessionState.SetBool(StartedKey, true);
                    _playStartedAt = Now;
                    Debug.Log("[STARBASE-M3T3] Entered real GUI Play Mode.");
                }
                if (_runtime == null) { BindWhenReady(); return; }
                Sample();
                switch (_phase)
                {
                    case PhaseWaiting: TickWaiting(); break;
                    case PhaseStartS: TickStartS(); break;
                    case PhaseControlled: TickControlled(); break;
                    case PhaseSettlementS: TickSettlementS(); break;
                    case PhaseReturnS: TickReturnS(); break;
                    case PhaseStartRud: TickStartRud(); break;
                    case PhaseUnattended: TickUnattended(); break;
                    case PhaseSettlementRud: TickSettlementRud(); break;
                    case PhaseReturnRud: TickReturnRud(); break;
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
            _runtime = runtime; _observed = entry.Orchestrator; _hud = runtime.Hud; _overlay = runtime.RecoveryOverlay; _recovery = runtime.Recovery;
            Require(_overlay != null && _recovery != null && _hud != null, "Bound runtime is missing precision-recovery presentation components.");
            FieldInfo platform = typeof(SpaceportRuntime).GetField("_platform", BindingFlags.Instance | BindingFlags.NonPublic);
            _mock = platform != null ? platform.GetValue(runtime) as EditorMockPlatformService : null;
            Require(_mock != null, "Editor haptic sink is unavailable.");
            _observed.OnLaunchStageRevenue += OnBackgroundRevenue;
            _observed.OnRocketLaunched += OnAutomaticLaunch;
            _recovery.OnCue += OnRecoveryCue;
            _batchesRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Batches Count", 15);
            _boundAt = Now;
            _initialCash = _observed.Economy.Cash.ToDouble();
            _initialScience = _observed.Economy.Science;
            _initialCharges = _observed.RecoveryCharges;
            _saveCountBeforeS = _runtime.SaveManager.SaveCount;
            Require(_initialCharges == 0 && _recovery.Phase == RecoveryPhase.Idle, "A fresh save must open idle with no energy cells.");
            Time.timeScale = WaitTimeScale;
            _phase = PhaseWaiting;
            Debug.Log("[STARBASE-M3T3] Bound fresh runtime; cash=" + _initialCash.ToString("F2") + " science=" + _initialScience.ToString("F1") +
                      " charges=" + _initialCharges + "/" + _observed.RecoveryMaximumCharges + " launchesPerCharge=" + _observed.RecoveryLaunchesPerCharge +
                      " entryInteractable=" + _hud.RecoveryButton.interactable + " waitingAtTimeScale=" + WaitTimeScale);
        }

        private static void OnAutomaticLaunch(object sender, RocketLaunchedEventArgs args) { _automaticLaunches++; }
        private static void OnBackgroundRevenue(object sender, LaunchStageRevenueEventArgs args) { _backgroundEvents++; }

        private static void OnRecoveryCue(RecoveryCue cue)
        {
            HapticStyle expected;
            if (cue == RecoveryCue.ReentryStarted) { _cueReentry++; expected = HapticStyle.Light; }
            else if (cue == RecoveryCue.BurnGateReached) { _cueGate++; expected = HapticStyle.Medium; }
            else if (cue == RecoveryCue.FuelEmpty)
            {
                if (_phase == PhaseControlled) { _cueEmptyS++; } else { _cueEmptyRud++; }
                expected = HapticStyle.Heavy;
            }
            else if (cue == RecoveryCue.GradeS) { _cueGradeS++; expected = HapticStyle.Heavy; }
            else if (cue == RecoveryCue.GradeA) { _cueGradeA++; expected = HapticStyle.Medium; }
            else { _cueRud++; expected = HapticStyle.Heavy; }
            if (_mock.LastHapticStyle != expected)
            {
                _hapticError += cue + ":expected=" + expected + ",actual=" + (_mock.LastHapticStyle.HasValue ? _mock.LastHapticStyle.Value.ToString() : "none") + ";";
            }
        }

        private static void Sample()
        {
            double cash = _observed.Economy.Cash.ToDouble();
            if (_flightAccounting && cash < _minCash) { _minCash = cash; }
            if (_overlay.IsFocused && _batchesRecorder.Valid && Now >= _metricsSuppressedUntil)
            {
                int batches = (int)_batchesRecorder.LastValue;
                if (batches >= 0) { _lastBatches = batches; if (batches > _flightPeakBatches) { _flightPeakBatches = batches; } }
            }
            if (_measureSteadyBase && _batchesRecorder.Valid && Now >= _stableBaseFrom && !_overlay.IsFocused && !_hud.IsManuallyFolded && _runtime.ZoneDirector.IsAtBase)
            {
                int batches = (int)_batchesRecorder.LastValue;
                if (batches >= 0)
                {
                    _lastBatches = batches;
                    _steadyBasePeakBatches = Math.Max(_steadyBasePeakBatches, batches);
                    _baseWarmupSamples++;
                }
            }
            if (_recovery.IsActive && _observed.RecoveryCharges >= 1 && !_preferredShotRequested) { }
            if (_recovery.IsActive)
            {
                if (_lastElapsed >= 0.0 && _recovery.ElapsedSec > _lastElapsed && Now > _lastElapsedAt)
                {
                    double dt = Now - _lastElapsedAt;
                    if (dt > _maxFrameDt) { _maxFrameDt = dt; }
                    _controllerFrames++;
                }
                _lastElapsed = _recovery.ElapsedSec;
                _lastElapsedAt = Now;
            }
            else if (_lastElapsed >= 0.0) { _lastElapsed = -1.0; }
        }

        private static void TickWaiting()
        {
            Require(Now - _boundAt < 100f, "Timed out waiting for ten automatic launches to bank two energy cells.");
            int charges = _observed.RecoveryCharges;
            if (charges >= 1 && !_chargeOneLogged)
            {
                _chargeOneLogged = true;
                Debug.Log("[STARBASE-M3T3] First energy cell earned at wall=" + (Now - _boundAt).ToString("F1") + "s launches=" + _automaticLaunches +
                          " progress=" + _observed.RecoveryLaunchProgress + " entryInteractable=" + _hud.RecoveryButton.interactable);
            }
            if (charges < 2) { return; }
            if (!_preferredShotRequested)
            {
                Time.timeScale = 1f;
                _preferredShotRequested = true;
                _chargeReadyAt = Now;
                _stableBaseFrom = Now + 1.0f;
                _measureSteadyBase = true;
                Debug.Log("[STARBASE-M3T3] Earned two cells: launches=" + _automaticLaunches + " charges=" + charges + " progress=" + _observed.RecoveryLaunchProgress +
                          " wall=" + (Now - _boundAt).ToString("F1") + "s; returning timeScale to 1 for flight.");
            }
            if (Now < _chargeReadyAt + 0.45f) { return; }
            if (!_preferredShotCaptured)
            {
                _measureSteadyBase = false;
                _preferredFunds = ProbeText("FundsValue");
                Capture("/tmp/starbase-m3t3-preferred-base.png", "fresh base with two earned recovery cells");
                _preferredShotCaptured = true;
                _preferredShotAt = Now;
                return;
            }
            if (Now < _preferredShotAt + 0.8f) { return; }
            Require(_hud.RecoveryEntryEnabled && _hud.RecoveryButton.interactable, "LAUNCH RECOVERY is not interactable after earning cells.");
            bool hit;
            if (!TryPointerClick(_hud.RecoveryButton, out hit)) { return; }
            _phase = PhaseStartS;
        }

        private static void TickStartS()
        {
            if (_overlay.State != PrecisionRecoveryOverlayState.Descending || !_recovery.IsActive)
            {
                Require(Now - _chargeReadyAt < 5f, "The real HUD click did not start the S recovery.");
                return;
            }
            BeginAttempt(true);
        }

        private static void BeginAttempt(bool controlled)
        {
            _attemptStart = Now;
            _deadline = Now + 68f;
            _minCash = _observed.Economy.Cash.ToDouble();
            if (controlled)
            {
                _startCash = _minCash; _startScience = _observed.Economy.Science; _minFlightCash = _minCash;
                _chargesBeforeSpend = _observed.RecoveryCharges + 1;
                _saveCountBeforeS = _runtime.SaveManager.SaveCount;
                _phase = PhaseControlled;
            }
            else
            {
                Require(_observed.RecoveryCharges == _rudChargesBeforeClick - 1, "Starting an unattended recovery did not spend exactly one cell.");
                _rudCashStart = _minCash; _rudScienceStart = _observed.Economy.Science; _rudCashMin = _minCash;
                _saveCountBeforeRud = _runtime.SaveManager.SaveCount;
                _phase = PhaseUnattended;
            }
            _flightAccounting = true;
            _backgroundAtStart = _backgroundEvents; _launchesAtStart = _automaticLaunches;
            _maxAbsLateral = 0.0; _maxDescentSpeed = 0.0; _minFuel = _observed.Rules.PrecisionRecovery.Descent.FuelCapacity; _burnSeconds = 0.0;
            _sawRetroS = false; _sawRetroRud = false; _burnPresses = 0L; _burnReleases = 0L; _steeringDragEvents = 0L;
            _steeringMisses = 0L; _primaryMisses = 0L; _controllerFrames = 0L; _lastElapsed = -1.0; _lastElapsedAt = 0.0; _maxFrameDt = 0.0;
            _primaryHeld = false; _reentryShotRequested = false; _burnShotRequested = false; _sShotRequested = false; _settledAt = 0f; _shotAt = 0f;
            int previousProgress = controlled ? _observed.RecoveryLaunchProgress : 0;
            if (controlled)
            {
                Require(_observed.RecoveryCharges == _chargesBeforeSpend - 1, "Starting an S recovery did not spend exactly one cell.");
            }
            Debug.Log("[STARBASE-M3T3] " + (controlled ? "S" : "RUD") + " attempt opened id=" + _recovery.AttemptId + " chargesBefore=" + (controlled ? _chargesBeforeSpend : _rudChargesBeforeClick) +
                      " chargesNow=" + _observed.RecoveryCharges + " progress=" + previousProgress + " cashStart=" + _minCash.ToString("F2") + " scienceStart=" + _observed.Economy.Science.ToString("F1") +
                      " hudFolded=" + _hud.IsManuallyFolded + " zone=" + _runtime.ZoneDirector.TargetZone);
            if (controlled) { _maxAbsLateral = Math.Abs(_recovery.LateralOffsetMeters); _maxDescentSpeed = _recovery.DownwardVelocityMps; }
        }

        private static float _attemptStart;

        private static void TickControlled()
        {
            Require(Now < _deadline, "Controlled recovery timed out at altitude=" + _recovery.AltitudeMeters.ToString("F1"));
            if (_recovery.Settlement != null) { FinishControlled(); return; }
            if (!_recovery.IsActive) { return; }
            double x = _recovery.LateralOffsetMeters;
            double xAbs = Math.Abs(x);
            if (xAbs > _maxAbsLateral) { _maxAbsLateral = xAbs; }
            if (_recovery.DownwardVelocityMps > _maxDescentSpeed) { _maxDescentSpeed = _recovery.DownwardVelocityMps; }
            if (_recovery.Fuel < _minFuel) { _minFuel = _recovery.Fuel; }
            if (_recovery.IsBurning) { _burnSeconds += 0.0; }
            IssueSteering(x);
            if (_recovery.Phase == RecoveryPhase.RetroBurn)
            {
                _sawRetroS = true;
                // Three increasingly cautious speed envelopes: conserve propellant during
                // the long braking arc, then tighten the allowed speed near the deck.
                // Each pointer press/release is still a real uGUI raycast.
                double altitude = Math.Max(0.0, _recovery.AltitudeMeters);
                double gain = altitude > ApproachGateMeters ? DescentGuidance
                    : (altitude > TerminalGateMeters ? ApproachGuidance : TerminalGuidance);
                double stoppingSpeed = Math.Sqrt(TargetTouchdownSpeedMps * TargetTouchdownSpeedMps + 2.0 * gain * altitude);
                bool wantBurn = _recovery.DownwardVelocityMps > stoppingSpeed;
                if (wantBurn && !_recovery.IsPointerDown)
                {
                    if (PressPrimary()) { _burnPresses++; }
                }
                else if (!wantBurn && _recovery.IsPointerDown)
                {
                    if (ReleasePrimary()) { _burnReleases++; }
                }
            }
            if (!_reentryShotRequested && _recovery.Phase == RecoveryPhase.Reentry && _recovery.ElapsedSec > 0.55 && _recovery.AltitudeMeters < 4750.0)
            {
                _reentryShotRequested = true;
                Capture("/tmp/starbase-m3t3-01-reentry-coast.png", "pilot coasting through crosswind");
            }
            if (!_burnShotRequested && _recovery.IsBurning && _recovery.Phase == RecoveryPhase.RetroBurn)
            {
                _burnShotRequested = true;
                Capture("/tmp/starbase-m3t3-02-retro-burn.png", "pilot tapping thruster in retro-burn guidance");
            }
            if (Now - _attemptStart < 0f) { return; }
        }

        private static void IssueSteering(double x)
        {
            double vx = _recovery.LateralVelocityMps;
            double desiredAcceleration = -(0.5 * x + 1.5 * vx);
            double desiredGimbal = (desiredAcceleration + _recovery.WindAccelerationMps2 + 0.08 * vx) / 8.0;
            desiredGimbal = Math.Max(-1.0, Math.Min(1.0, desiredGimbal));
            double delta = desiredGimbal - _recovery.Gimbal;
            if (Math.Abs(delta) < 0.000001) { return; }
            GameObject pad = _overlay.SteeringPad.gameObject;
            RectTransform surface = pad.transform as RectTransform;
            PointerEventData pointer = RaycastAt(pad, "RecoverySteeringPad");
            if (pointer == null || surface == null) { _steeringMisses++; return; }
            pointer.delta = new Vector2((float)(delta * surface.rect.width * 0.5), 0f);
            GameObject handler = ExecuteEvents.GetEventHandler<IDragHandler>(pad);
            if (handler == null || !ExecuteEvents.Execute(handler, pointer, ExecuteEvents.dragHandler)) { _steeringMisses++; return; }
            _steeringDragEvents++;
        }

        private static void FinishControlled()
        {
            RecoverySettlement result = _recovery.Settlement;
            _sReceipt = result;
            _flightAccounting = false;
            _backgroundDuringS = _backgroundEvents - _backgroundAtStart;
            _launchesDuringS = _automaticLaunches - _launchesAtStart;
            double cashNow = _observed.Economy.Cash.ToDouble();
            double scienceNow = _observed.Economy.Science;
            _sCashMin = _minCash;
            Require(!_recovery.IsActive && _recovery.Phase == RecoveryPhase.Touchdown && _sawRetroS, "S descent did not finish through the retro-burn gate.");
            Require(result.IsCatch && result.Grade == RecoveryGrade.S && result.FailureReason == RecoveryFailureReason.None, "Piloted descent was not a clean S catch: " + result.Grade + "/" + result.FailureReason +
                " speed=" + result.TouchdownSpeedMps.ToString("F3") + " lateral=" + result.LateralOffsetMeters.ToString("F3") + " fuel=" + _recovery.Fuel.ToString("F2") +
                " presses=" + _burnPresses + " releases=" + _burnReleases + " primaryMisses=" + _primaryMisses);
            double sOffset = _observed.Rules.PrecisionRecovery.Grading.GradeSMaxOffsetMetersFor(_observed.AvionicsLevel);
            double sSpeed = _observed.Rules.PrecisionRecovery.Grading.GradeSMaxSpeedMpsFor(_observed.AvionicsLevel);
            Require(result.LateralOffsetMeters <= sOffset, "S lateral offset exceeded its live tolerance: " + result.LateralOffsetMeters + " > " + sOffset);
            Require(result.TouchdownSpeedMps <= sSpeed, "S touchdown speed exceeded its live tolerance: " + result.TouchdownSpeedMps + " > " + sSpeed);
            Require(result.ComboCount == 1 && result.CashMultiplier == 4.0 && result.ComboBonusMultiplier == 0.0 && result.ToleranceScale == 1.0, "First S catch accounting multipliers differ from the configured values.");
            Require(result.ScienceReward == 15.0 && result.CashReward.ToDouble() > 0.0, "First S catch research or recovery value is invalid.");
            Require(cashNow + Epsilon >= _startCash + result.CashReward.ToDouble() && _minCash + Epsilon >= _startCash, "S cash ledger did not credit the receipt without debiting the player.");
            Require(scienceNow + 1e-6 >= _startScience + 15.0, "S science ledger lost the recovery research credit.");
            Require(_backgroundDuringS > 0 && _launchesDuringS > 0, "Background automatic launches did not continue during the piloted descent.");
            Require(_burnPresses > 0 && _burnReleases > 0 && _steeringDragEvents > 0, "Piloted descent did not deliver real thruster taps and steering drags.");
            double cashBeforeReplay = _observed.Economy.Cash.ToDouble();
            double scienceBeforeReplay = _observed.Economy.Science;
            RecoverySettlement replay = _observed.CommitRecovery(result.AttemptId, result.LateralOffsetMeters, result.TouchdownSpeedMps, result.FailureReason);
            _sReplayChecked = ReferenceEquals(result, replay) && _observed.Economy.Cash.ToDouble() == cashBeforeReplay && _observed.Economy.Science == scienceBeforeReplay;
            Require(_sReplayChecked, "Replaying the S settlement changed the balance or returned a different receipt.");
            _settledAt = Now;
            _phase = PhaseSettlementS;
            Debug.Log("[STARBASE-M3T3] S touchdown: lateral=" + result.LateralOffsetMeters.ToString("F4") + "m speed=" + result.TouchdownSpeedMps.ToString("F4") + "m/s maxAbsLateral=" + _maxAbsLateral.ToString("F2") +
                      " maxDescentSpeed=" + _maxDescentSpeed.ToString("F2") + " fuelRemaining=" + _recovery.Fuel.ToString("F2") + "kg burnPresses=" + _burnPresses + " releases=" + _burnReleases +
                      " dragEvents=" + _steeringDragEvents + " steeringMisses=" + _steeringMisses + " primaryMisses=" + _primaryMisses + " frames=" + _controllerFrames + " maxFrameDt=" + _maxFrameDt.ToString("F4") +
                      " grade=" + result.Grade + " cashReward=" + result.CashReward.ToDouble().ToString("F2") + " cashMultiplier=" + result.CashMultiplier + " combo=" + result.ComboCount +
                      " scienceReward=" + result.ScienceReward + " cashNow=" + cashNow.ToString("F2") + " scienceNow=" + scienceNow.ToString("F2") + " backgroundPayouts=" + _backgroundDuringS + " launches=" + _launchesDuringS +
                      " replayUnchanged=" + _sReplayChecked);
        }

        private static void TickSettlementS()
        {
            if (_settledAt <= 0f) { return; }
            if (!_sShotRequested)
            {
                if (Now < _settledAt + 0.45f || ProbeText("RecoveryGradeLetter") != "S") { return; }
                _sGradeText = ProbeText("RecoveryGradeLetter");
                Capture("/tmp/starbase-m3t3-03-s-grade-settlement.png", "piloted S-grade touchdown receipt");
                _sShotRequested = true;
                _shotAt = Now;
                return;
            }
            if (!_sPersisted)
            {
                _sPersisted = PersistedRecovery(_sReceipt, 1, _startCash, _startScience, _sReceipt.CashReward.ToDouble(), _saveCountBeforeS);
                if (!_sPersisted)
                {
                    Require(Now - _settledAt < 18f, "S touchdown reward was not autosaved with its recovery cell and combo state.");
                    return;
                }
                Debug.Log("[STARBASE-M3T3] S persisted: saves=" + _runtime.SaveManager.SaveCount + " dirty=" + _runtime.SaveManager.IsDirty +
                          " storedCharges=" + ReadSaved().PrecisionRecovery.StoredCharges + " progress=" + ReadSaved().PrecisionRecovery.LaunchProgress +
                          " combo=" + ReadSaved().PrecisionRecovery.ComboCount + " liveCharges=" + _observed.RecoveryCharges);
            }
            if (Now < _shotAt + CaptureSettleSec) { return; }
            bool hit;
            if (!TryPointerClick(_overlay.ReturnButton, out hit)) { return; }
            Require(_overlay.State == PrecisionRecoveryOverlayState.Returning, "S return click did not start the BaseZone transition.");
            _deadline = Now + 14f;
            _phase = PhaseReturnS;
        }

        private static bool PersistedRecovery(RecoverySettlement receipt, int expectedCombo, double startCash, double startScience, double rewardCash, int previousSaves)
        {
            if (_runtime.SaveManager.IsDirty || string.IsNullOrEmpty(ProbeText("RecoveryGradeLetter"))) { return false; }
            SaveData saved = ReadSaved();
            if (saved == null || saved.PrecisionRecovery == null || saved.Economy == null) { return false; }
            if (saved.PrecisionRecovery.ComboCount != expectedCombo || saved.PrecisionRecovery.StoredCharges != _observed.RecoveryCharges || saved.PrecisionRecovery.LaunchProgress != _observed.RecoveryLaunchProgress) { return false; }
            double savedCash = BigDouble.FromComponents(saved.Economy.CashMantissa, saved.Economy.CashExponent).ToDouble();
            Require(savedCash + Epsilon >= startCash + rewardCash, "Autosave lost the recovery cash reward.");
            Require(saved.Economy.Science + 1e-6 >= startScience + receipt.ScienceReward, "Autosave lost the recovery science reward.");
            Require(_runtime.SaveManager.SaveCount > previousSaves, "SaveManager did not persist a new recovery revision.");
            Require(string.IsNullOrEmpty(_runtime.SaveManager.LastSaveError), "SaveManager reported an error: " + _runtime.SaveManager.LastSaveError);
            return true;
        }

        private static void TickReturnS()
        {
            Require(Now < _deadline, "Timed out restoring BaseZone after S recovery.");
            if (_overlay.State != PrecisionRecoveryOverlayState.Hidden || _overlay.IsFocused) { return; }
            if (!_runtime.ZoneDirector.IsAtBase || _hud.IsManuallyFolded || !_runtime.World.IsStageVisible) { return; }
            if (_baseRestoredAt <= 0f)
            {
                _baseRestoredAt = Now;
                _afterSFunds = ProbeText("FundsValue");
                _stableBaseFrom = Now + 1.0f;
                _measureSteadyBase = true;
                Debug.Log("[STARBASE-M3T3] S base restored: funds=" + _afterSFunds + " charges=" + _observed.RecoveryCharges + " combo=" + _observed.RecoveryComboCount +
                          " entryInteractable=" + _hud.RecoveryButton.interactable + " targetZone=" + _runtime.ZoneDirector.TargetZone);
            }
            if (!_returnedShotRequested && Now >= _baseRestoredAt + 0.4f)
            {
                _returnedShotRequested = true;
                Capture("/tmp/starbase-m3t3-04-base-after-s.png", "factory HUD restored with first S recovery credited");
                _shotAt = Now;
                return;
            }
            if (!_returnedShotRequested || Now < _shotAt + CaptureSettleSec || Now < _baseRestoredAt + 1.25f) { return; }
            Require(_observed.RecoveryCharges > 0 && _hud.RecoveryButton.interactable && _hud.RecoveryEntryEnabled, "No earned cell is available for the unattended second attempt.");
            _rudChargesBeforeClick = _observed.RecoveryCharges;
            _measureSteadyBase = false;
            bool hit;
            if (!TryPointerClick(_hud.RecoveryButton, out hit)) { return; }
            _phase = PhaseStartRud;
        }

        private static void TickStartRud()
        {
            if (_overlay.State != PrecisionRecoveryOverlayState.Descending || !_recovery.IsActive)
            {
                Require(Now - _baseRestoredAt < 7f, "The real HUD click did not start the unattended recovery.");
                return;
            }
            BeginAttempt(false);
            Time.timeScale = 1f;
        }

        private static void TickUnattended()
        {
            Require(Now < _deadline, "Unattended recovery timed out at altitude=" + _recovery.AltitudeMeters.ToString("F1"));
            if (_recovery.Settlement != null) { FinishUnattended(); return; }
            if (!_recovery.IsActive) { return; }
            Require(!_recovery.IsPointerDown, "Unattended recovery unexpectedly has the thruster held.");
            Require(_recovery.Gimbal == 0.0 && _steeringDragEvents == 0 && _burnPresses == 0, "Unattended recovery was sent steering or throttle input.");
            if (_recovery.Phase == RecoveryPhase.RetroBurn) { _sawRetroRud = true; }
            if (Math.Abs(_recovery.LateralOffsetMeters) > _maxAbsLateral) { _maxAbsLateral = Math.Abs(_recovery.LateralOffsetMeters); }
            if (_recovery.DownwardVelocityMps > _maxDescentSpeed) { _maxDescentSpeed = _recovery.DownwardVelocityMps; }
            if (_recovery.Fuel < _minFuel) { _minFuel = _recovery.Fuel; }
        }

        private static void FinishUnattended()
        {
            RecoverySettlement result = _recovery.Settlement;
            _rudReceipt = result;
            _flightAccounting = false;
            _backgroundDuringRud = _backgroundEvents - _backgroundAtStart;
            _launchesDuringRud = _automaticLaunches - _launchesAtStart;
            double cashNow = _observed.Economy.Cash.ToDouble();
            double scienceNow = _observed.Economy.Science;
            _rudCashMin = _minCash;
            Require(!_recovery.IsActive && !_recovery.IsPointerDown, "Unattended descent did not finish with no input.");
            Require(result.IsRud && result.Grade == RecoveryGrade.Rud && result.FailureReason != RecoveryFailureReason.None, "Unattended impact was not an RUD: " + result.Grade + "/" + result.FailureReason);
            Require((result.FailureReason != RecoveryFailureReason.Overspeed || result.TouchdownSpeedMps > 7.0) && result.ComboCount == 0 && result.CashMultiplier == 0.5 && result.ComboBonusMultiplier == 0.0 && result.ToleranceScale == 1.0, "RUD accounting does not match the configured failure multipliers.");
            Require(result.ScienceReward == 20.0 && result.CashReward.ToDouble() > 0.0, "RUD salvage or research value is invalid.");
            Require(cashNow + Epsilon >= _rudCashStart + result.CashReward.ToDouble() && _minCash + Epsilon >= _rudCashStart, "RUD deducted cash or lost its salvage credit.");
            Require(scienceNow + 1e-6 >= _rudScienceStart + 20.0, "RUD salvage research was not credited.");
            Require(_backgroundDuringRud > 0, "Background factory production did not continue during the unattended descent.");
            double cashBeforeReplay = _observed.Economy.Cash.ToDouble();
            double scienceBeforeReplay = _observed.Economy.Science;
            RecoverySettlement replay = _observed.CommitRecovery(result.AttemptId, result.LateralOffsetMeters, result.TouchdownSpeedMps, result.FailureReason);
            _rudReplayChecked = ReferenceEquals(result, replay) && _observed.Economy.Cash.ToDouble() == cashBeforeReplay && _observed.Economy.Science == scienceBeforeReplay;
            Require(_rudReplayChecked, "Replaying the RUD settlement changed the balance or returned a different receipt.");
            _settledAt = Now;
            _shotAt = 0f;
            _phase = PhaseSettlementRud;
            Debug.Log("[STARBASE-M3T3] RUD touchdown: lateral=" + result.LateralOffsetMeters.ToString("F2") + "m speed=" + result.TouchdownSpeedMps.ToString("F4") + "m/s fuelRemaining=" + _recovery.Fuel.ToString("F1") +
                      "kg burnPresses=" + _burnPresses + " steeringDragEvents=" + _steeringDragEvents + " reason=" + result.FailureReason + " grade=" + result.Grade +
                      " cashReward=" + result.CashReward.ToDouble().ToString("F2") + " cashMultiplier=" + result.CashMultiplier + " scienceReward=" + result.ScienceReward +
                      " cashStart=" + _rudCashStart.ToString("F2") + " cashNow=" + cashNow.ToString("F2") + " minCash=" + _minCash.ToString("F2") + " scienceStart=" + _rudScienceStart.ToString("F2") +
                      " scienceNow=" + scienceNow.ToString("F2") + " backgroundPayouts=" + _backgroundDuringRud + " launches=" + _launchesDuringRud + " replayUnchanged=" + _rudReplayChecked);
        }

        private static void TickSettlementRud()
        {
            if (_settledAt <= 0f) { return; }
            if (!_rudShotRequested)
            {
                if (Now < _settledAt + 0.45f || ProbeText("RecoveryGradeLetter") != "RUD") { return; }
                _rudGradeText = ProbeText("RecoveryGradeLetter");
                Capture("/tmp/starbase-m3t3-05-unattended-rud-settlement.png", "unattended RUD receipt with salvage and no debit");
                _rudShotRequested = true;
                _shotAt = Now;
                return;
            }
            if (!_rudPersisted)
            {
                _rudPersisted = PersistedRecovery(_rudReceipt, 0, _rudCashStart, _rudScienceStart, _rudReceipt.CashReward.ToDouble(), _saveCountBeforeRud);
                if (!_rudPersisted)
                {
                    Require(Now - _settledAt < 18f, "RUD salvage and reset combo were not autosaved.");
                    return;
                }
                Debug.Log("[STARBASE-M3T3] RUD persisted: saves=" + _runtime.SaveManager.SaveCount + " dirty=" + _runtime.SaveManager.IsDirty +
                          " storedCharges=" + ReadSaved().PrecisionRecovery.StoredCharges + " progress=" + ReadSaved().PrecisionRecovery.LaunchProgress +
                          " combo=" + ReadSaved().PrecisionRecovery.ComboCount + " liveCharges=" + _observed.RecoveryCharges);
            }
            if (Now < _shotAt + CaptureSettleSec) { return; }
            bool hit;
            if (!TryPointerClick(_overlay.ReturnButton, out hit)) { return; }
            Require(_overlay.State == PrecisionRecoveryOverlayState.Returning, "RUD return click did not start the BaseZone transition.");
            _deadline = Now + 14f;
            _phase = PhaseReturnRud;
        }

        private static void TickReturnRud()
        {
            Require(Now < _deadline, "Timed out restoring BaseZone after RUD recovery.");
            if (_overlay.State != PrecisionRecoveryOverlayState.Hidden || _overlay.IsFocused) { return; }
            if (!_runtime.ZoneDirector.IsAtBase || _hud.IsManuallyFolded || !_runtime.World.IsStageVisible) { return; }
            if (_baseRestoredAt <= 0f)
            {
                _baseRestoredAt = Now;
                _stableBaseFrom = Now + 1.0f;
                _measureSteadyBase = true;
            }
            _finalFunds = ProbeText("FundsValue");
            if (string.IsNullOrEmpty(_finalFunds)) { return; }
            if (!_finalShotRequested && Now >= _baseRestoredAt + 0.45f)
            {
                _finalShotRequested = true;
                Capture("/tmp/starbase-m3t3-06-final-base.png", "final factory HUD after S catch and unattended RUD");
                _shotAt = Now;
                return;
            }
            if (!_finalShotRequested || Now < _shotAt + CaptureSettleSec || Now < _baseRestoredAt + 1.25f) { return; }
            double finalCash = _observed.Economy.Cash.ToDouble();
            double finalScience = _observed.Economy.Science;
            Require(finalCash + Epsilon >= _rudCashStart + _rudReceipt.CashReward.ToDouble(), "Final cash lost a recovery credit.");
            Require(finalScience + 1e-6 >= _rudScienceStart + 20.0, "Final science lost a recovery research credit.");
            Require(_finalFunds.Length > 3 && _finalFunds != "$0.00" && _finalFunds != _afterSFunds, "Final HUD did not show the updated bank balance: " + _finalFunds);
            Require(_hud.RecoveryButton != null && _runtime.IsBound && _runtime.SaveManager.IsStarted, "Base HUD is not live after both recoveries.");
            SaveData finalSave = ReadSaved();
            Require(finalSave != null && finalSave.PrecisionRecovery != null && finalSave.PrecisionRecovery.ComboCount == 0, "Final saved recovery state is missing.");
            Require(_flightPeakBatches > 0 && _flightPeakBatches < 50, "Guided flight peak Batches reached the red line: " + _flightPeakBatches);
            Require(_baseWarmupSamples > 0 && _steadyBasePeakBatches > 0 && _steadyBasePeakBatches < 50, "Steady Base HUD peak Batches reached the red line: " + _steadyBasePeakBatches +
                    " samples=" + _baseWarmupSamples + " recorderValid=" + _batchesRecorder.Valid);
            Require(_hapticError.Length == 0, _hapticError);
            Require(_cueReentry == 2 && _cueGate == 2 && _cueGradeS == 1 && _cueGradeA == 0 && _cueRud == 1, "Recovery cue counts differ from the two attempts: reentry=" + _cueReentry + " gate=" + _cueGate + " S=" + _cueGradeS + " A=" + _cueGradeA + " RUD=" + _cueRud);
            Require(string.IsNullOrEmpty(_runtime.SaveManager.LastSaveError), "SaveManager reported an error: " + _runtime.SaveManager.LastSaveError);
            Debug.Log("[STARBASE-M3T3] COMPLETE: initialCash=" + _initialCash.ToString("F2") + " finalCash=" + finalCash.ToString("F2") + " finalScience=" + finalScience.ToString("F2") +
                      " freshCharges=" + _initialCharges + " cellsBeforeFirstSpend=" + _chargesBeforeSpend + " finalCharges=" + _observed.RecoveryCharges +
                      " firstFunds=[" + _preferredFunds + "] afterS=[" + _afterSFunds + "] final=[" + _finalFunds + "] SGrade=" + _sGradeText + " RudGrade=" + _rudGradeText +
                      " saves=" + _runtime.SaveManager.SaveCount + " dirty=" + _runtime.SaveManager.IsDirty + " saveRevision=" + _runtime.SaveManager.Revision +
                      " storedCharges=" + finalSave.PrecisionRecovery.StoredCharges + " storedProgress=" + finalSave.PrecisionRecovery.LaunchProgress + " storedCombo=" + finalSave.PrecisionRecovery.ComboCount +
                      " haptics=[reentry:" + _cueReentry + ",gate:" + _cueGate + ",emptyS:" + _cueEmptyS + ",emptyRud:" + _cueEmptyRud + ",S:" + _cueGradeS + ",RUD:" + _cueRud + "] error=[" + _hapticError + "]" +
                      " backgrounds=[S:" + _backgroundDuringS + ",RUD:" + _backgroundDuringRud + "] autoLaunches=[" + _backgroundDuringS + "/" + _launchesDuringS + "," + _backgroundDuringRud + "/" + _launchesDuringRud + "]" +
                      " flightPeakBatches=" + _flightPeakBatches + " steadyBasePeakBatches=" + _steadyBasePeakBatches + " lastBatches=" + _lastBatches + " frameSamples=" + _controllerFrames + " maxFrameDt=" + _maxFrameDt.ToString("F4") +
                      " replayUnchanged=[S:" + _sReplayChecked + ",RUD:" + _rudReplayChecked + "] cues=[reentry:" + _cueReentry + ",gate:" + _cueGate + ",emptyS:" + _cueEmptyS + ",emptyRud:" + _cueEmptyRud + ",S:" + _cueGradeS + ",A:" + _cueGradeA + ",RUD:" + _cueRud + "].");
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

        private static void Capture(string path, string label)
        {
            _metricsSuppressedUntil = Now + 0.7f;
            ScreenCapture.CaptureScreenshot(path, CaptureScale);
            Debug.Log("[STARBASE-M3T3] capture requested: " + label + " -> " + path + " phase=" + _recovery.Phase + " attempt=" + _recovery.AttemptId);
        }

        private static bool PressPrimary()
        {
            if (_primaryHeld) { return true; }
            GameObject target = _overlay.ThrusterButtonObject;
            if (target == null || !target.activeInHierarchy) { _primaryMisses++; return false; }
            PointerEventData pointer = RaycastAt(target, "RecoveryThrusterButton");
            if (pointer == null) { _primaryMisses++; return false; }
            GameObject handler = ExecuteEvents.GetEventHandler<IPointerDownHandler>(target);
            if (handler == null || !ExecuteEvents.Execute(handler, pointer, ExecuteEvents.pointerDownHandler)) { _primaryMisses++; return false; }
            _primaryHeld = true;
            return true;
        }

        private static bool ReleasePrimary()
        {
            if (!_primaryHeld) { return _recovery != null && !_recovery.IsPointerDown; }
            GameObject target = _overlay.ThrusterButtonObject;
            if (target == null || !target.activeInHierarchy) { _primaryMisses++; return false; }
            PointerEventData pointer = RaycastAt(target, "RecoveryThrusterButton");
            if (pointer == null) { _primaryMisses++; return false; }
            GameObject handler = ExecuteEvents.GetEventHandler<IPointerUpHandler>(target);
            if (handler == null || !ExecuteEvents.Execute(handler, pointer, ExecuteEvents.pointerUpHandler)) { _primaryMisses++; return false; }
            _primaryHeld = false;
            return true;
        }

        private static PointerEventData RaycastAt(GameObject target, string role)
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
            if (_raycastMissLogs < 18)
            {
                _raycastMissLogs++;
                string hitNames = "";
                for (int i = 0; i < Hits.Count; i++) { hitNames += Hits[i].gameObject.name + ";"; }
                Debug.LogWarning("[STARBASE-M3T3] raycast miss " + role + ": screenPoint=" + screenPoint + " center=" + rect.rect.center +
                                 " size=" + rect.rect.size + " active=" + target.activeInHierarchy + " screen=" + Screen.width + "x" + Screen.height +
                                 " scale=" + (canvas != null ? canvas.scaleFactor : -1f) + " hits=[" + hitNames + "]");
            }
            return null;
        }

        private static bool TryPointerClick(UnityEngine.UI.Button button, out bool raycastHit)
        {
            raycastHit = false;
            if (button == null || !button.interactable || !button.gameObject.activeInHierarchy || EventSystem.current == null) { return false; }
            PointerEventData pointer = RaycastAt(button.gameObject, button.name);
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
            Time.timeScale = 1f;
            Debug.LogError("[STARBASE-M3T3] FAIL phase=" + _phase + " recoveryPhase=" + (_recovery != null ? _recovery.Phase.ToString() : "unbound") + ": " + reason);
            Finish(1);
        }

        private static void Finish(int exitCode)
        {
            _exiting = true;
            Time.timeScale = 1f;
            SessionState.SetBool(ActiveKey, false);
            if (_batchesRecorder.Valid) { _batchesRecorder.Dispose(); }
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
                if (gameViewType == null || sizesType == null || sizeType == null || sizeKindType == null) { throw new InvalidOperationException("GameView sizing API is unavailable."); }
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
                Debug.Log("[STARBASE-M3T3] GameView portrait size selected: index=" + selected);
            }
            catch (Exception error) { Debug.LogWarning("[STARBASE-M3T3] Portrait GameView selection failed: " + error); }
        }
    }
}
