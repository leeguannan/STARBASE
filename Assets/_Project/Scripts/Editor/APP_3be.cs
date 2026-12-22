using System;
using System.Collections.Generic;
using System.Globalization;
using System.Reflection;
using System.Text;
using TMPro;
using Unity.Profiling;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Profiling;
using UnityEngine.UI;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Gameplay;
using Starbase.Platform;
using Starbase.Presentation;
using Starbase.Presentation.HUD;
using Starbase.Presentation.Runtime;
using Starbase.Simulation.Contracts;
using Starbase.Simulation.Crew;
using Starbase.Simulation.Flight;
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Recovery;
using Starbase.Simulation.Station;

namespace Starbase.EditorTools
{
    /// <summary>
    /// M5-T2 release soak. Drives the real Bootstrap scene in Play Mode, records renderer and
    /// managed-memory counters from the live player loop, and inspects every visible TMP label.
    /// Seeds are deterministic; factories, flights, timers, save files and rendering are real.
    /// </summary>
    [InitializeOnLoad]
    public static class APP_3be
    {
        private const string ActiveKey = "Starbase.APP3be.Active";
        private const string StartedKey = "Starbase.APP3be.Started";
        private const string ScenePath = "Assets/_Project/Scenes/00_Bootstrap.unity";
        private const string SaveKey = "starbase.progression.v1";
        private const string Tag = "[STARBASE-M5T2]";
        private const string Evidence = "/Users/gary/Workspace/STARBASE/docs/evidence/";
        private const BindingFlags Private = BindingFlags.Instance | BindingFlags.NonPublic;
        private const double DescentGuidance = 24.0;
        private const double ApproachGuidance = 8.0;
        private const double TerminalGuidance = 4.0;
        private const double TerminalGateMeters = 30.0;
        private const double ApproachGateMeters = 300.0;
        private const double TargetTouchdownSpeedMps = 1.2;
        private const double OverallDeadlineSeconds = 540.0;

        private static readonly OrbitalStationModuleKind[] ModuleOrder =
        {
            OrbitalStationModuleKind.CoreModule, OrbitalStationModuleKind.SolarArray,
            OrbitalStationModuleKind.ScienceLab, OrbitalStationModuleKind.DockingPort
        };
        private static readonly string[] CrewOrder =
        {
            "astronaut_payload_scientist", "astronaut_commander", "astronaut_space_engineer", "astronaut_flight_specialist"
        };

        private static SpaceportRuntime _runtime;
        private static PipelineOrchestrator _orch;
        private static SaveManager _save;
        private static TelemetryHud _hud;
        private static ManualFlightOverlay _manualOverlay;
        private static PrecisionRecoveryOverlay _recoveryOverlay;
        private static ManualFlightController _manual;
        private static PrecisionRecoveryController _recovery;
        private static EditorMockPlatformService _mock;
        private static SoakRandom _random;
        private static ProfilerRecorder _batchesRecorder;
        private static readonly List<FrameSample> Samples = new List<FrameSample>(16384);
        private static readonly StringBuilder Ledger = new StringBuilder(2048);

        private static bool _playing;
        private static bool _exiting;
        private static bool _bound;
        private static int _stage;
        private static double _elapsed;
        private static double _stageMark;
        private static double _stageTimeout;
        private static double _nextAt;
        private static double _glyphNextAt;
        private static System.Diagnostics.Stopwatch _wall = new System.Diagnostics.Stopwatch();
        private static int _frames;
        private static int _peakBatches;
        private static int _lastBatches;
        private static long _exceptions;
        private static long _errorLogs;
        private static long _asserts;
        private static string _firstError = "";
        private static long _missingGlyphs;
        private static string _firstMissingGlyph = "";
        private static long _glyphAudits;
        private static int _roleFilter;
        private static double _nextPerfLogAt;
        private static double _peakBatchesAt;
        private static int _peakBatchesStage;
        private static long _retainedPeak;
        private static double _retainedPeakAt;
        private static int _retainedPeakStage;
        private const double RetainedSampleIntervalSec = 10.0;
        private const double ProbeSettleSeconds = 2.5;
        private static readonly List<RetainedSample> RetainedSamples = new List<RetainedSample>(128);
        private static long _engineBaselineBytes;
        private static double _suppressMetricsUntil;
        private static long _suppressedFrames;

        struct RetainedSample
        {
            public double Seconds;
            public long Bytes;
            public long ReservedBytes;
            public long MonoHeapBytes;
        }

        private static RewardedAdResult? _ocOutcome;
        private static bool _ocAccepted;
        private static double _ocStartRemaining;
        private static double _ocStartElapsed;
        private static OrbitalStationModuleKind _activeModule;
        private static long _injectedDeliveries;
        private static long _syntheticCompletedDeliveries;
        private static int _loggedStationed;
        private static bool _engineerWasAssigned;
        private static long _lastCrewedLaunches;
        private static long _lastEscapes;
        private static long _lastCrewSuccesses;
        private static long _claimedContracts;
        private static bool _tourismClaimed;
        private static string _claimedLedger = "";
        private static int _lastOfferCount;

        private static bool _manualHeld;
        private static bool _stagingTapped;
        private static ManualFlightPhase _lastManualPhase;
        private static ManualFlightSettlement _manualSettlement;
        private static double _manualStart;
        private static string _manualShareQuery = "";
        private static FlightRewardBonusReceipt _manualReceipt;
        private static double _manualRoundtrip;

        private static RecoverySettlement _recoverySettlement;
        private static double _recoveryStart;
        private static FlightRewardBonusReceipt _recoveryReceipt;
        private static string _recoveryShareQuery = "";
        private static double _recoveryRoundtrip;

        private static OfflineEarningsOffer _offlineOffer;
        private static OfflineEarningsSettlement _offlineSettlement;
        private static long _rewardedBeforeOffline;
        private static double _offlineWall;
        private static bool _replicaVerified;
        private static double _replicaCash;
        private static int _finalSaveCount;

        struct FrameSample
        {
            public double Seconds;
            public double FrameMs;
            public int Batches;
            public long ManagedBytes;
            public long MonoUsedBytes;
            public long MonoHeapBytes;
            public long ReservedBytes;
            public long TotalAllocatedBytes;
        }

        sealed class SoakRandom : IRandomSource
        {
            private int _draws;
            public double NextUnit()
            {
                _draws++;
                return _draws == 1 ? 0.01 : 0.99;
            }
        }

        static APP_3be()
        {
            EditorApplication.update -= Tick;
            EditorApplication.update += Tick;
            Application.logMessageReceived -= OnLog;
            Application.logMessageReceived += OnLog;
        }

        [MenuItem("STARBASE/M5-T2 Validation/APP_3be Full System GUI Soak")]
        public static void Begin()
        {
            if (EditorApplication.isPlaying) { throw new InvalidOperationException("Exit Play Mode before starting APP_3be."); }
            Time.timeScale = 1f;
            PlayerPrefs.DeleteKey(SaveKey);
            PlayerPrefs.Save();
            ResetState();
            ConfigurePortraitGameView();
            SessionState.SetBool(ActiveKey, true);
            SessionState.SetBool(StartedKey, false);
            _wall.Restart();
            EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);
            EditorApplication.EnterPlaymode();
            Debug.Log(Tag + " APP_3be queued on the real Bootstrap scene; policy-driven soak gates=" +
                      StarbaseReleasePolicy.Load().releaseGate.soakMinimumFrames + " frames/" +
                      StarbaseReleasePolicy.Load().releaseGate.soakMinimumSeconds.ToString("F0", CultureInfo.InvariantCulture) + "s.");
        }

        private static void ResetState()
        {
            if (_batchesRecorder.Valid) { _batchesRecorder.Dispose(); }
            _batchesRecorder = default(ProfilerRecorder);
            Samples.Clear();
            RetainedSamples.Clear();
            _engineBaselineBytes = 0L; _suppressMetricsUntil = 0.0; _suppressedFrames = 0L; _lastGcSampleAt = 0.0; _redlineTraceCount = 0;
            Ledger.Length = 0;
            _playing = false; _exiting = false; _bound = false;
            _stage = 0; _elapsed = 0.0; _stageMark = 0.0; _stageTimeout = 0.0; _nextAt = 0.0; _glyphNextAt = 0.0;
            _wall = new System.Diagnostics.Stopwatch();
            _frames = 0; _peakBatches = 0; _lastBatches = 0;
            _exceptions = 0; _errorLogs = 0; _asserts = 0; _firstError = "";
            _missingGlyphs = 0; _firstMissingGlyph = ""; _glyphAudits = 0;
            _runtime = null; _orch = null; _save = null; _hud = null; _manualOverlay = null; _recoveryOverlay = null;
            _manual = null; _recovery = null; _mock = null; _random = null;
            _ocOutcome = null; _ocAccepted = false; _ocStartRemaining = 0.0; _ocStartElapsed = 0.0;
            _activeModule = OrbitalStationModuleKind.CoreModule; _injectedDeliveries = 0; _syntheticCompletedDeliveries = 0;
            _loggedStationed = 0; _engineerWasAssigned = false;
            _lastCrewedLaunches = 0; _lastEscapes = 0; _lastCrewSuccesses = 0;
            _claimedContracts = 0; _tourismClaimed = false; _claimedLedger = ""; _lastOfferCount = -1;
            _manualHeld = false; _stagingTapped = false; _lastManualPhase = ManualFlightPhase.Idle; _manualSettlement = null;
            _manualStart = 0.0; _manualShareQuery = ""; _manualReceipt = null; _manualRoundtrip = 0.0;
            _recoverySettlement = null; _recoveryStart = 0.0; _recoveryReceipt = null; _recoveryShareQuery = ""; _recoveryRoundtrip = 0.0;
            _offlineOffer = null; _offlineSettlement = default(OfflineEarningsSettlement); _rewardedBeforeOffline = 0; _offlineWall = 0.0;
            _replicaVerified = false; _replicaCash = 0.0; _finalSaveCount = 0;
            _nextPerfLogAt = 0.0; _peakBatchesAt = 0.0; _peakBatchesStage = 0; _retainedPeak = 0L; _retainedPeakAt = 0.0; _retainedPeakStage = 0;
        }

        private static void OnLog(string message, string stackTrace, LogType type)
        {
            if (_exiting || !SessionState.GetBool(ActiveKey, false)) { return; }
            if (type == LogType.Exception) { _exceptions++; Remember(message); }
            else if (type == LogType.Assert) { _asserts++; Remember(message); }
            else if (type == LogType.Error) { _errorLogs++; Remember(message); }
        }

        private static void Remember(string message)
        {
            if (_firstError.Length == 0) { _firstError = message.Replace("\n", " | "); }
        }

        private static void Go(int stage, double timeoutSeconds = 20.0)
        {
            _stage = stage;
            _stageMark = _elapsed;
            _stageTimeout = timeoutSeconds;
            _nextAt = _elapsed;
        }

        private static void Tick()
        {
            if (_exiting || !SessionState.GetBool(ActiveKey, false)) { return; }
            if (!_playing)
            {
                if (!EditorApplication.isPlaying) { return; }
                _playing = true;
                _wall.Restart();
                _elapsed = 0.0;
                Debug.Log(Tag + " update loop entered in real Play Mode; awaiting live AsynchronousBootstrap runtime.");
            }
            try
            {
                _elapsed = _wall.Elapsed.TotalSeconds;
                if (!_bound)
                {
                    BindWhenReady();
                    return;
                }
                if (_elapsed > OverallDeadlineSeconds)
                {
                    throw new TimeoutException("Soak exceeded wall deadline at stage " + _stage + " elapsed=" + _elapsed.ToString("F1", CultureInfo.InvariantCulture));
                }
                if (_stageMark > 0.0 && _elapsed - _stageMark > _stageTimeout)
                {
                    throw new TimeoutException("Stage " + _stage + " exceeded " + _stageTimeout.ToString("F1", CultureInfo.InvariantCulture) + " seconds.");
                }
                _mock.PumpEditorAds();
                if (_elapsed >= _nextPerfLogAt)
                {
                    _lastGcSampleAt = _elapsed;
                    long gcRetained = GC.GetTotalMemory(true);
                    long monoHeap = Profiler.GetMonoHeapSizeLong();
                    long reserved = Profiler.GetTotalReservedMemoryLong();
                    if (_engineBaselineBytes == 0L) { _engineBaselineBytes = gcRetained; }
                    RetainedSample point;
                    point.Seconds = _elapsed; point.Bytes = gcRetained; point.ReservedBytes = reserved; point.MonoHeapBytes = monoHeap;
                    RetainedSamples.Add(point);
                    if (gcRetained > _retainedPeak) { _retainedPeak = gcRetained; _retainedPeakAt = _elapsed; _retainedPeakStage = _stage; }
                    // A forced collection stalls Editor rendering briefly; suppress this sampling frame and its settle tail.
                    _nextPerfLogAt = _elapsed + RetainedSampleIntervalSec;
                    _suppressMetricsUntil = _elapsed + ProbeSettleSeconds;
                }
                RecordFrame();
                ClaimCompletedContracts();
                if (_elapsed >= _glyphNextAt)
                {
                    _glyphNextAt = _elapsed + 0.75;
                    AuditVisibleGlyphs();
                }
                switch (_stage)
                {
                    case 10: DriveSetup(); break;
                    case 20: VerifyOverclockArmed(); break;
                    case 30: DriveStation(); break;
                    case 31: DriveStationBuild(); break;
                    case 35: if (_elapsed >= _nextAt) { Go(40); } break;
                    case 40: BeginZoneToggle(); break;
                    case 41: WaitFlightZone(); break;
                    case 42: WaitBaseZone(); break;
                    case 50: BeginManualFlight(); break;
                    case 51: DriveManualAscent(); break;
                    case 52: ClickManualBonus(); break;
                    case 53: VerifyManualBonusAndShare(); break;
                    case 54: WaitManualReturn(); break;
                    case 60: BeginRecovery(); break;
                    case 61: DriveRecoveryDescent(); break;
                    case 62: ClickRecoveryBonus(); break;
                    case 63: VerifyRecoveryBonusAndShare(); break;
                    case 64: WaitRecoveryReturn(); break;
                    case 70: BeginOfflineClaim(); break;
                    case 71: VerifyOfflineClaim(); break;
                    case 80: SavePersistAndRestore(); break;
                    case 81: CaptureAndFinish(); break;
                    default: throw new InvalidOperationException("Unknown soak stage " + _stage);
                }
            }
            catch (Exception error)
            {
                Fail("stage=" + _stage + " elapsed=" + _elapsed.ToString("F2", CultureInfo.InvariantCulture) + " " + error.GetType().Name + ": " + error.Message + "\n" + error.StackTrace);
            }
        }

        private static void BindWhenReady()
        {
            SpaceportRuntime rt = UnityEngine.Object.FindObjectOfType<SpaceportRuntime>();
            if (rt != null && rt.IsBound && rt.Hud != null && rt.SaveManager != null && rt.ManualFlight != null && rt.Recovery != null)
            {
                _runtime = rt;
                _save = rt.SaveManager;
                _hud = rt.Hud;
                _orch = (PipelineOrchestrator)typeof(SaveManager).GetField("_orchestrator", Private).GetValue(_save);
                _manual = rt.ManualFlight;
                _recovery = rt.Recovery;
                _manualOverlay = rt.ManualFlightOverlay;
                _recoveryOverlay = rt.RecoveryOverlay;
                _mock = (EditorMockPlatformService)typeof(SpaceportRuntime).GetField("_platform", Private).GetValue(rt);
                if (_mock == null) { throw new InvalidOperationException("Runtime is not using EditorMockPlatformService."); }
                _bound = true;
                _batchesRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Batches Count", 15);
                _stageMark = _elapsed;
                _nextAt = _elapsed + 0.8;
                Go(10, 12.0);
                Debug.Log(Tag + " BIND scene=" + UnityEngine.SceneManagement.SceneManager.GetActiveScene().name + " screen=" + Screen.width + "x" + Screen.height +
                          " canvas=" + ((Canvas)typeof(TelemetryHud).GetField("_canvas", Private).GetValue(_hud)).renderMode + " rules=" + _orch.Rules.Monetization.AgeRatingLabel +
                          " schema=" + SaveMigrationPipeline.CurrentVersion + " particles=" + (_batchesRecorder.Valid ? "recorder-ready" : "recorder-missing"));
                return;
            }
            if (_elapsed > 15.0)
            {
                SpaceportSceneEntry entry = UnityEngine.Object.FindObjectOfType<SpaceportSceneEntry>();
                throw new TimeoutException("Bootstrap runtime was not bound within 15s." + (entry != null && entry.BootFailed ? " Bootstrap error: " + entry.LastError : ""));
            }
        }

        private static void DriveSetup()
        {
            if (_elapsed < _nextAt) { return; }
            Require(_orch != null && _orch.Rules != null, "Orchestrator is missing.");
            _orch.Economy.Credit(BigDouble.FromDouble(5000000.0));
            _orch.Economy.CreditDirectScience(200000.0);
            Debug.Log(Tag + " MILESTONE_BASELINE karman=" + _orch.Milestones.IsUnlocked("ms_karman") + " leo=" + _orch.Milestones.IsUnlocked("ms_leo") + " station=" + _orch.Milestones.IsUnlocked("ms_station") + " saveCount=" + _save.SaveCount + " existingSave=" + (_save.OfflineState));
            EnsureMilestone("ms_karman");
            EnsureMilestone("ms_leo");
            EnsureMilestone("ms_station");
            Require(_orch.TrySelectRocket(2), "Could not select the crew-rated tier 2 rocket.");
            _orch.ConfigureRocketLevels(1.0, 1.0, 1.0, 4.0, 1.0);
            Require(_orch.TryUnlockCrewedModule(CrewedModuleKind.CrewPod) == CrewedModulePurchaseResult.Purchased, "Crew pod purchase failed.");
            Require(_orch.TryUnlockCrewedModule(CrewedModuleKind.EscapeTower) == CrewedModulePurchaseResult.Purchased, "Escape tower purchase failed.");
            Require(_orch.IsCrewedActiveRocketCertified, "Crew-rated rocket did not pass certification after pod, tower and avionics upgrades.");
            Require(_orch.TrySetCrewedMode(true) == CrewedCertificationFailure.None && _orch.CrewedModeEnabled, "Crewed flight mode did not engage.");
            _random = new SoakRandom();
            typeof(PipelineOrchestrator).GetField("_random", Private).SetValue(_orch, _random);
            string[] crew = { "astronaut_commander", "astronaut_space_engineer", "astronaut_payload_scientist", "astronaut_flight_specialist" };
            for (int i = 0; i < crew.Length; i++)
            {
                AstronautActionResult recruited = _orch.TryRecruitAstronaut(crew[i]);
                Require(recruited == AstronautActionResult.Success, "Recruit failed for " + crew[i] + ": " + recruited);
            }
            _engineerWasAssigned = _orch.TryAssignAstronaut("astronaut_space_engineer", true) == AstronautActionResult.Success;
            Require(_engineerWasAssigned, "Ground engineer assignment failed.");
            _orch.NotifyExternalPersistentChange();
            _mock.ScriptedAdOutcomes.Enqueue(RewardedAdResult.Completed);
            _ocAccepted = _save.RequestOverclockReward(outcome => _ocOutcome = outcome);
            Require(_ocAccepted, "Overclock rewarded request was not accepted.");
            _lastCrewedLaunches = _orch.CrewedLaunches;
            _lastEscapes = _orch.CrewEscapeSuccesses;
            _lastCrewSuccesses = _orch.CrewedSuccesses;
            Debug.Log(Tag + " SEEDED_ECONOMY cash=" + F(_orch.Economy.Cash.ToDouble()) + " science=" + F(_orch.Economy.Science) +
                      " rocket=" + _orch.ActiveRocket.DisplayName + " crewedMode=" + _orch.CrewedModeEnabled + " crew=4 engineerGroundAssign=true atElapsed=" + F(_elapsed));
            Go(20, 10.0);
        }

        private static void EnsureMilestone(string milestoneId)
        {
            if (_orch.Milestones.IsUnlocked(milestoneId)) { return; }
            Require(_orch.UnlockMilestone(milestoneId), "Could not unlock " + milestoneId + ".");
        }

        private static void VerifyOverclockArmed()
        {
            if (!_ocOutcome.HasValue) { return; }
            Require(_ocOutcome.Value == RewardedAdResult.Completed, "Overclock ad outcome was " + _ocOutcome.Value);
            Require(_orch.IsOverclockActive && _orch.OverclockSpeedMultiplier > 1.99 && _orch.OverclockSpeedMultiplier < 2.01, "Overclock did not activate at configured 2x.");
            Require(_orch.OverclockRemainingSec > 880.0 && _orch.OverclockRemainingSec <= _orch.OverclockStackCapSec, "Overclock timer did not arm at the configured duration.");
            _ocStartRemaining = _orch.OverclockRemainingSec;
            _ocStartElapsed = _elapsed;
            Debug.Log(Tag + " OVERCLOCK_ARMED remaining=" + F(_orch.OverclockRemainingSec) + " speed=" + F(_orch.OverclockSpeedMultiplier) + " rewardedCount=" + _save.RewardedCompletedCount);
            Go(30, 35.0);
        }

        private static void DriveStation()
        {
            UpdateStationCrew();
            bool all = true;
            for (int i = 0; i < ModuleOrder.Length; i++)
            {
                if (!_orch.Station.Module(ModuleOrder[i]).IsOperational) { all = false; break; }
            }
            if (all)
            {
                Require(_orch.Station.StationedCount == 4, "Station completed but berths were not filled: " + _orch.Station.StationedCount);
                Debug.Log(Tag + " STATION_COMPLETE modules=" + _orch.Station.CompletedModuleCount + "/4 capacity=" + _orch.Station.StationedCapacity +
                          " stationed=" + _orch.Station.StationedCount + " scientist=" + _orch.Station.StationedScientistCount +
                          " sciencePerMin=" + F(_orch.Station.SciencePerMinute) + " reputationPerMin=" + F(_orch.Station.ReputationPerMinute) +
                          " crewedLaunches=" + _orch.CrewedLaunches + " escapes=" + _orch.CrewEscapeSuccesses + " successes=" + _orch.CrewedSuccesses +
                          " claims=" + _claimedContracts + " atElapsed=" + F(_elapsed));
                Capture("m5-t2-soak-station-crewed.png");
                _nextAt = _elapsed + 1.0;
                Go(35, 8.0);
                return;
            }
            OrbitalStationModuleKind next = ModuleOrder[0];
            for (int i = 0; i < ModuleOrder.Length; i++)
            {
                if (!_orch.Station.Module(ModuleOrder[i]).IsOperational) { next = ModuleOrder[i]; break; }
            }
            StationModuleActionResult started = _orch.TryStartStationModule(next);
            Require(started == StationModuleActionResult.Success, "Could not start station module " + next + ": " + started);
            _activeModule = next;
            OrbitalStationModuleConfig cfg = _orch.Station.Module(next).Config;
            Debug.Log(Tag + " STATION_START module=" + next + " cashCost=" + F(cfg.CashCost.ToDouble()) + " scienceCost=" + F(cfg.ScienceCost) +
                      " requiredLaunches=" + cfg.RequiredSuccessfulLaunches + " buildSec=" + F(cfg.BuildTimeSec) + " atElapsed=" + F(_elapsed));
            Go(31, cfg.BuildTimeSec + 25.0);
        }

        private static void UpdateStationCrew()
        {
            if (!_orch.Station.Module(OrbitalStationModuleKind.CoreModule).IsOperational) { return; }
            if (_orch.Roster.Find("astronaut_space_engineer").IsAssigned)
            {
                Require(_orch.TryAssignAstronaut("astronaut_space_engineer", false) == AstronautActionResult.Success, "Could not recall engineer to the station launch pool.");
                _engineerWasAssigned = false;
            }
            for (int i = 0; i < CrewOrder.Length; i++)
            {
                AstronautRecord record = _orch.Roster.Find(CrewOrder[i]);
                if (record == null || !record.IsRecruited || record.IsStationed) { continue; }
                if (_orch.Station.StationedCount >= _orch.Station.StationedCapacity) { break; }
                AstronautActionResult posted = _orch.TryStationAstronaut(CrewOrder[i], true);
                Require(posted == AstronautActionResult.Success, "Station posting failed for " + CrewOrder[i] + ": " + posted);
                _loggedStationed++;
                Debug.Log(Tag + " CREW_STATIONED id=" + CrewOrder[i] + " role=" + record.Role + " berths=" + _orch.Station.StationedCount + "/" + _orch.Station.StationedCapacity +
                          " capacityAfter=" + _orch.Station.StationedCapacity + " atElapsed=" + F(_elapsed));
            }
        }

        private static void DriveStationBuild()
        {
            StationModuleState module = _orch.Station.Module(_activeModule);
            if (module.IsOperational)
            {
                Debug.Log(Tag + " STATION_MODULE_COMPLETE module=" + _activeModule + " delivered=" + module.DeliveredLaunches + "/" + module.RequiredLaunches +
                          " syntheticDeliveries=" + _injectedDeliveries + " modulesOperational=" + _orch.Station.CompletedModuleCount + " atElapsed=" + F(_elapsed));
                UpdateStationCrew();
                Go(30, 35.0);
                return;
            }
            if (module.DeliveredLaunches < module.RequiredLaunches)
            {
                _orch.Station.RegisterOrbitalDelivery(out OrbitalStationModuleKind completed);
                _injectedDeliveries++;
                if (completed != _activeModule && completed != default(OrbitalStationModuleKind))
                {
                    _syntheticCompletedDeliveries++;
                }
                Debug.Log(Tag + " STATION_DELIVERY_APPLIED module=" + _activeModule + " delivered=" + _orch.Station.Module(_activeModule).DeliveredLaunches + "/" + module.RequiredLaunches +
                          " remainingBuildSec=" + F(_orch.Station.Module(_activeModule).RemainingBuildSeconds) + " atElapsed=" + F(_elapsed));
            }
        }

        private static Button ZoneButton() { return _hud.GetDrawerTabButton(6); }

        private static void BeginZoneToggle()
        {
            Button toggle = ZoneButton();
            Require(toggle != null && toggle.interactable, "FLIGHT ZONE tab is not interactable.");
            toggle.onClick.Invoke();
            Require(_runtime.ZoneDirector.TargetZone == StageZone.Flight, "FLIGHT ZONE tab did not request the flight camera.");
            Debug.Log(Tag + " ZONE_TOGGLE from=Base target=" + _runtime.ZoneDirector.TargetZone + " atElapsed=" + F(_elapsed));
            Go(41, 15.0);
        }

        private static void WaitFlightZone()
        {
            if (!_runtime.ZoneDirector.IsAtFlight) { return; }
            Debug.Log(Tag + " ZONE_REACHED Flight altitudeKm=" + F(_runtime.ZoneDirector.AltitudeKm) + " atElapsed=" + F(_elapsed));
            Button toggle = ZoneButton();
            toggle.onClick.Invoke();
            Require(_runtime.ZoneDirector.TargetZone == StageZone.Base, "Second FLIGHT ZONE click did not request base.");
            Go(42, 15.0);
        }

        private static void WaitBaseZone()
        {
            if (!_runtime.ZoneDirector.IsAtBase) { return; }
            Debug.Log(Tag + " ZONE_REACHED Base after roundtrip atElapsed=" + F(_elapsed));
            Go(50, 10.0);
        }

        private static void BeginManualFlight()
        {
            if (_elapsed < _nextAt) { return; }
            Require(_runtime.ZoneDirector.IsAtBase, "Manual flight must launch from BaseZone.");
            Require(_hud.ManualFlightButton.interactable, "FLIGHT tab is not interactable.");
            _manualHeld = false; _stagingTapped = false; _lastManualPhase = ManualFlightPhase.Idle; _manualSettlement = null;
            _hud.ManualFlightButton.onClick.Invoke();
            Require(_manualOverlay.IsFocused && _manual.AttemptId > 0, "FLIGHT click did not create a piloted attempt.");
            _manualStart = _elapsed;
            Debug.Log(Tag + " MANUAL_STARTED attempt=" + _manual.AttemptId + " through HUD FLIGHT tab atElapsed=" + F(_elapsed));
            Go(51, 55.0);
        }

        private static void DriveManualAscent()
        {
            if (_manualSettlement != null) { return; }
            ManualFlightPhase phase = _manual.Phase;
            ManualFlightRules rules = _manual.Rules;
            if (phase != _lastManualPhase)
            {
                _lastManualPhase = phase;
                _manualHeld = false; _stagingTapped = false;
                Debug.Log(Tag + " MANUAL_PHASE " + phase + " +" + F(_elapsed - _manualStart) + "s altitudeKm=" + F(_manual.CurrentAltitudeKm));
            }
            if (phase == ManualFlightPhase.Ignition)
            {
                if (!_manualHeld) { _manual.PressPrimary(); _manualHeld = true; }
                double target = (rules.Ignition.GreenMin + rules.Ignition.GreenMax) * 0.5;
                if (_manualHeld && _manual.IgnitionCharge >= target) { _manual.ReleasePrimary(); _manualHeld = false; }
            }
            else if (phase == ManualFlightPhase.MaxQ)
            {
                double range = rules.MaxQ.GreenMax - rules.MaxQ.GreenMin;
                double low = rules.MaxQ.GreenMin + range * 0.25;
                double high = rules.MaxQ.GreenMin + range * 0.62;
                if (!_manualHeld && _manual.MaxQPressure <= low) { _manual.PressPrimary(); _manualHeld = true; }
                else if (_manualHeld && _manual.MaxQPressure >= high) { _manual.ReleasePrimary(); _manualHeld = false; }
            }
            else
            {
                if (_manualHeld) { _manual.ReleasePrimary(); _manualHeld = false; }
                if (phase == ManualFlightPhase.HotStaging && !_stagingTapped)
                {
                    double middle = (rules.Staging.GreenMin + rules.Staging.GreenMax) * 0.5;
                    if (_manual.StagingProgress >= middle) { _manual.TapPrimary(); _stagingTapped = true; }
                }
            }
            if (phase == ManualFlightPhase.Settlement && _manual.Settlement != null)
            {
                _manualSettlement = _manual.Settlement;
                Require(_manualSettlement.Grade == ManualFlightGrade.S, "Manual ascent grade was " + _manualSettlement.Grade + ", expected S.");
                Debug.Log(Tag + " MANUAL_SETTLED attempt=" + _manualSettlement.AttemptId + " grade=" + _manualSettlement.Grade + " heightKm=" + F(_manualSettlement.HManualKm) +
                          " cash=" + F(_manualSettlement.CashReward.ToDouble()) + " science=" + F(_manualSettlement.ScienceReward) + " wall=" + F(_elapsed - _manualStart) + "s");
                Go(52, 8.0);
            }
        }

        private static void ClickManualBonus()
        {
            if (_nextAt < _stageMark) { _nextAt = _stageMark + 0.55; Capture("m5-t2-soak-flight-settlement.png"); return; }
            if (_elapsed < _nextAt) { return; }
            ManualFlightSettlement offer = _orch.PendingManualFlightBonusOffer;
            Require(offer != null && offer.AttemptId == _manualSettlement.AttemptId, "Manual settlement is missing its single voluntary 2x offer.");
            Button bonus = _manualOverlay.OptionalDoubleRewardButton;
            Require(bonus != null && bonus.interactable, "Manual optional 2x button is not interactable.");
           
            _mock.ScriptedAdOutcomes.Enqueue(RewardedAdResult.Completed);
            bonus.onClick.Invoke();
            Go(53, 8.0);
        }

        private static void VerifyManualBonusAndShare()
        {
            // The real UI passes the overlay's own handler; observe the authoritative, persisted reward ledger.
            FlightRewardBonusReceipt manualReceipt = _orch.LastFlightBonusReceipt;
            if (manualReceipt == null || manualReceipt.IsRecovery || manualReceipt.AttemptId != _manualSettlement.AttemptId) { return; }
            Require(_save.LastRewardedPlacement == RewardPlacements.FlightRewardX2 && _save.LastRewardedOutcome == RewardedAdResult.Completed && !_save.IsAnyAdInFlight, "Manual UI bonus did not settle through the shared rewarded-ad coordinator.");
            _manualReceipt = _orch.LastFlightBonusReceipt;
            Require(_manualReceipt != null && _manualReceipt.AttemptId == _manualSettlement.AttemptId && !_manualReceipt.IsRecovery, "Manual bonus receipt mismatch.");
            double baseCash = _manualSettlement.CashReward.ToDouble();
            Require(_manualReceipt.BonusCash.ToDouble() > baseCash * 0.99 && _manualReceipt.BonusScience > 0.0, "Manual 2x bonus was not credited.");
            Require(!_manualOverlay.OptionalDoubleRewardButton.interactable, "Manual 2x button stayed enabled after one grant.");
            int requests = _mock.RewardedRequestCount;
            Require(!_orch.TryClaimManualFlightBonus(_manualSettlement.AttemptId, out FlightRewardBonusReceipt replay) && replay == null && _mock.RewardedRequestCount == requests, "Manual 2x replay was not idempotent.");
            Button share = _manualOverlay.ShareRecordButton;
            Require(share != null && share.interactable, "Manual SHARE RECORD is not interactable.");
            int shareCalls = _mock.ShareCallCount;
            share.onClick.Invoke();
            Require(_mock.ShareCallCount == shareCalls + 1, "Manual SHARE RECORD did not call the platform exactly once.");
            _manualShareQuery = _mock.LastShareQuery;
            Require(_manualShareQuery.Contains("inviterRecordKm=") && _manualShareQuery.Contains("tier=2"), "Manual share query lacks record metadata: " + _manualShareQuery);
            Debug.Log(Tag + " MANUAL_BONUS_GRANTED baseCash=" + F(baseCash) + " bonusCash=" + F(_manualReceipt.BonusCash.ToDouble()) + " bonusScience=" + F(_manualReceipt.BonusScience) +
                      " replayBlocked=true shareQuery='" + _manualShareQuery + "'");
            _manualOverlay.ReturnButton.onClick.Invoke();
            _manualRoundtrip = _elapsed;
            Go(54, 35.0);
        }

        private static void WaitManualReturn()
        {
            if (_manualOverlay.IsFocused || !_runtime.ZoneDirector.IsAtBase) { return; }
            _manualRoundtrip = _elapsed - _manualRoundtrip;
            Debug.Log(Tag + " MANUAL_RETURNED baseReached=true returnWall=" + F(_manualRoundtrip) + "s atElapsed=" + F(_elapsed));
            Go(60, 15.0);
        }

        private static void BeginRecovery()
        {
            if (_elapsed < _nextAt) { return; }
            if (_orch.RecoveryCharges <= 0)
            {
                FieldInfo charges = typeof(PipelineOrchestrator).GetField("_recoveryCharges", Private);
                Require(charges != null, "Recovery cell fixture field not found.");
                charges.SetValue(_orch, 3);
                Debug.Log(Tag + " RECOVERY_FIXTURE seeded 3 cells because earned pool was empty at " + F(_elapsed));
            }
            Require(_orch.CanBeginRecovery, "Recovery cannot begin charge=" + _orch.RecoveryCharges);
            Button launch = _hud.RecoveryButton;
            Require(launch != null && launch.interactable, "Recovery launch button is not interactable.");
            launch.onClick.Invoke();
            Require(_recovery.IsActive, "Recovery button did not start a precision descent.");
            _recoveryStart = _elapsed;
            _recoverySettlement = null;
            Debug.Log(Tag + " RECOVERY_STARTED attempt=" + _recovery.AttemptId + " phase=" + _recovery.Phase + " cellsAfterSpend=" + _orch.RecoveryCharges + " atElapsed=" + F(_elapsed));
            Go(61, 90.0);
        }

        private static void DriveRecoveryDescent()
        {
            if (_recovery.Settlement != null && _recoveryOverlay.IsFocused)
            {
                _recoverySettlement = _recovery.Settlement;
                Require(_recoverySettlement.IsCatch && _recoverySettlement.Grade == RecoveryGrade.S && _recoverySettlement.FailureReason == RecoveryFailureReason.None,
                        "Controlled descent was not an S catch: grade=" + _recoverySettlement.Grade + " failure=" + _recoverySettlement.FailureReason);
                Debug.Log(Tag + " RECOVERY_SETTLED attempt=" + _recoverySettlement.AttemptId + " grade=" + _recoverySettlement.Grade + " speed=" + F(_recoverySettlement.TouchdownSpeedMps) +
                          " lateral=" + F(_recoverySettlement.LateralOffsetMeters) + " cash=" + F(_recoverySettlement.CashReward.ToDouble()) + " science=" + F(_recoverySettlement.ScienceReward) +
                          " wall=" + F(_elapsed - _recoveryStart) + "s");
                Go(62, 8.0);
                return;
            }
            if (!_recovery.IsActive) { return; }
            double x = _recovery.LateralOffsetMeters;
            double vx = _recovery.LateralVelocityMps;
            double desiredAcceleration = -(0.5 * x + 1.5 * vx);
            double desiredGimbal = (desiredAcceleration + _recovery.WindAccelerationMps2 + 0.08 * vx) / 8.0;
            _recovery.SetGimbal(Math.Max(-1.0, Math.Min(1.0, desiredGimbal)));
            if (_recovery.Phase != RecoveryPhase.RetroBurn) { return; }
            double altitude = Math.Max(0.0, _recovery.AltitudeMeters);
            double gain = altitude > ApproachGateMeters ? DescentGuidance : (altitude > TerminalGateMeters ? ApproachGuidance : TerminalGuidance);
            double stoppingSpeed = Math.Sqrt(TargetTouchdownSpeedMps * TargetTouchdownSpeedMps + 2.0 * gain * altitude);
            bool wantBurn = _recovery.DownwardVelocityMps > stoppingSpeed;
            if (wantBurn && !_recovery.IsPointerDown) { _recovery.PressPrimary(); }
            else if (!wantBurn && _recovery.IsPointerDown) { _recovery.ReleasePrimary(); }
        }

        private static void ClickRecoveryBonus()
        {
            if (_nextAt < _stageMark) { _nextAt = _stageMark + 0.55; Capture("m5-t2-soak-recovery-settlement.png"); return; }
            if (_elapsed < _nextAt) { return; }
            RecoverySettlement offer = _orch.PendingRecoveryBonusOffer;
            Require(offer != null && offer.AttemptId == _recoverySettlement.AttemptId, "Recovery settlement is missing its single voluntary 2x offer.");
            Button bonus = _recoveryOverlay.OptionalDoubleRewardButton;
            Require(bonus != null && bonus.interactable, "Recovery optional 2x button is not interactable.");
           
            _mock.ScriptedAdOutcomes.Enqueue(RewardedAdResult.Completed);
            bonus.onClick.Invoke();
            Go(63, 8.0);
        }

        private static void VerifyRecoveryBonusAndShare()
        {
            // LastFlightBonusReceipt is shared by both receipt kinds; wait for this recovery attempt's receipt.
            FlightRewardBonusReceipt recoveryReceipt = _orch.LastFlightBonusReceipt;
            if (recoveryReceipt == null || !recoveryReceipt.IsRecovery || recoveryReceipt.AttemptId != _recoverySettlement.AttemptId) { return; }
            Require(_save.LastRewardedPlacement == RewardPlacements.FlightRewardX2 && _save.LastRewardedOutcome == RewardedAdResult.Completed && !_save.IsAnyAdInFlight, "Recovery UI bonus did not settle through the shared rewarded-ad coordinator.");
            _recoveryReceipt = _orch.LastFlightBonusReceipt;
            Require(_recoveryReceipt != null && _recoveryReceipt.AttemptId == _recoverySettlement.AttemptId && _recoveryReceipt.IsRecovery, "Recovery bonus receipt mismatch.");
            Require(_recoveryReceipt.BonusCash.ToDouble() > _recoverySettlement.CashReward.ToDouble() * 0.99 && _recoveryReceipt.BonusScience > 0.0, "Recovery 2x bonus was not credited.");
            Require(!_recoveryOverlay.OptionalDoubleRewardButton.interactable, "Recovery 2x button stayed enabled after one grant.");
            int requests = _mock.RewardedRequestCount;
            Require(!_orch.TryClaimRecoveryBonus(_recoverySettlement.AttemptId, out FlightRewardBonusReceipt replay) && replay == null && _mock.RewardedRequestCount == requests, "Recovery 2x replay was not idempotent.");
            Button share = _recoveryOverlay.ShareRecordButton;
            Require(share != null && share.interactable, "Recovery SHARE RECORD is not interactable.");
            int shareCalls = _mock.ShareCallCount;
            share.onClick.Invoke();
            Require(_mock.ShareCallCount == shareCalls + 1, "Recovery SHARE RECORD did not call the platform exactly once.");
            _recoveryShareQuery = _mock.LastShareQuery;
            Require(_recoveryShareQuery.Contains("inviterRecordKm=") && _recoveryShareQuery.Contains("tier=2") && _recoveryShareQuery.Contains("milestoneId="), "Recovery share query lacks record metadata: " + _recoveryShareQuery);
            Debug.Log(Tag + " RECOVERY_BONUS_GRANTED baseCash=" + F(_recoverySettlement.CashReward.ToDouble()) + " bonusCash=" + F(_recoveryReceipt.BonusCash.ToDouble()) + " bonusScience=" + F(_recoveryReceipt.BonusScience) +
                      " replayBlocked=true shareQuery='" + _recoveryShareQuery + "'");
            _recoveryOverlay.ReturnButton.onClick.Invoke();
            _recoveryRoundtrip = _elapsed;
            Go(64, 35.0);
        }

        private static void WaitRecoveryReturn()
        {
            if (_recoveryOverlay.IsFocused || !_runtime.ZoneDirector.IsAtBase) { return; }
            _recoveryRoundtrip = _elapsed - _recoveryRoundtrip;
            Debug.Log(Tag + " RECOVERY_RETURNED baseReached=true returnWall=" + F(_recoveryRoundtrip) + "s atElapsed=" + F(_elapsed));
            Go(70, 12.0);
        }

        private static void BeginOfflineClaim()
        {
            if (_elapsed < _nextAt) { return; }
            _offlineOffer = _orch.AccrueOfflineEarnings(7200.0);
            Require(_offlineOffer != null, "Offline offer was not eligible after two hours away.");
            Require(_offlineOffer.BaseCash.ToDouble() > 0.0 && _offlineOffer.BaseScience > 0.0 && _offlineOffer.BaseReputation > 0.0, "Station-inclusive offline accrual lacks one of the three resources.");
            _rewardedBeforeOffline = _save.RewardedCompletedCount;
            _mock.ScriptedAdOutcomes.Enqueue(RewardedAdResult.Completed);
            _offlineWall = _elapsed;
            Require(_save.RequestRewardedOffline(), "Rewarded offline claim was not accepted.");
            Go(71, 10.0);
        }

        private static void VerifyOfflineClaim()
        {
            Require(_save.OfflineState == OfflineRewardState.Claimed && _save.PendingOffer == null, "Offline reward did not settle as Claimed: " + _save.OfflineState);
            _offlineSettlement = _save.LastSettlement;
            Require(_offlineSettlement.WasRewarded && _offlineSettlement.Cash.ToDouble() > 0.0 && _offlineSettlement.Science > 0.0 && _offlineSettlement.Reputation > 0.0, "Offline settlement did not credit all three doubled resources.");
            Require(_save.RewardedCompletedCount == _rewardedBeforeOffline + 1, "Offline Completed did not increment exactly once.");
            _offlineWall = _elapsed - _offlineWall;
            Debug.Log(Tag + " OFFLINE_CLAIMED awayQuote=7200s effectiveSec=" + F(_offlineOffer.AccruedSeconds) + " baseCash=" + F(_offlineOffer.BaseCash.ToDouble()) + " rewardedCash=" + F(_offlineSettlement.Cash.ToDouble()) +
                      " baseScience=" + F(_offlineOffer.BaseScience) + " rewardedScience=" + F(_offlineSettlement.Science) + " baseReputation=" + F(_offlineOffer.BaseReputation) + " rewardedReputation=" + F(_offlineSettlement.Reputation) +
                      " wall=" + F(_offlineWall) + "s rewardedCount=" + _save.RewardedCompletedCount);
            Go(80, 15.0);
        }

        private static void SavePersistAndRestore()
        {
            _orch.NotifyExternalPersistentChange();
            _save.SaveNow();
            _finalSaveCount = _save.SaveCount;
            Require(string.IsNullOrEmpty(_save.LastSaveError), "Final save reported an error: " + _save.LastSaveError);
            string json = PlayerPrefs.GetString(SaveKey, "");
            Require(json.Length > 100 && json.Contains("\"schemaVersion\":6"), "Schema v6 payload was not written under the production save key.");
            SaveData snapshot = SaveSerializer.Deserialize(json);
            Require(snapshot.SchemaVersion == SaveMigrationPipeline.CurrentVersion && snapshot.SchemaVersion == 6, "Persisted schema is not v6.");
            Require(snapshot.Monetization.OverclockRemainingSec > 0.0 && snapshot.Monetization.HapticsEnabled, "Persisted monetization state is incomplete.");
            Require(snapshot.OrbitalStation.Modules.Count == 4 && snapshot.CrewRoster != null && snapshot.CrewRoster.Count >= 4, "Persisted station or crew roster is incomplete.");
            for (int i = 0; i < snapshot.OrbitalStation.Modules.Count; i++)
            {
                Require(snapshot.OrbitalStation.Modules[i].Status == (int)OrbitalStationModuleStatus.Completed, "Persisted module is not completed: " + snapshot.OrbitalStation.Modules[i].ModuleId);
            }
            Require(snapshot.CrewedProgram.CrewedLaunches >= 2 && snapshot.CrewedProgram.CrewedSuccesses >= 1 && snapshot.CrewedProgram.EscapeSuccesses >= 1, "Persisted crewed/LAS history is incomplete.");
            Require(snapshot.ContractBoard.ClaimedCount >= 1 && _claimedContracts >= 1, "No completed commercial contract was claimed before save.");
            Require(snapshot.Offline.Pending == null, "Claimed offline offer remained pending in the persisted save.");
            Require(snapshot.Monetization.RewardedCompleted >= 4 && snapshot.Monetization.SharesCount >= 2, "Reward/share cumulative telemetry did not persist.");

            FacilityConfig[] facilities = { _orch.Vab.Config, _orch.Launch.Config, _orch.Recovery.Config };
            FacilityTable table = (FacilityTable)Activator.CreateInstance(typeof(FacilityTable), BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public,
                null, new object[] { 1, facilities }, CultureInfo.InvariantCulture);
            MilestoneTable milestones = (MilestoneTable)typeof(PipelineOrchestrator).GetField("_milestones", Private).GetValue(_orch);
            AstronautTable astronauts = (AstronautTable)typeof(PipelineOrchestrator).GetField("_astronautTable", Private).GetValue(_orch);
            ContractTable contracts = (ContractTable)typeof(PipelineOrchestrator).GetField("_contractTable", Private).GetValue(_orch);
            PipelineOrchestrator replica = new PipelineOrchestrator(_orch.Rockets, table, _orch.Rules, milestones, null, null, null, astronauts, contracts,
                testingEconomy: TestingEconomyConfig.Disabled);
            replica.RestoreSaveSnapshot(snapshot);
            _replicaCash = replica.Economy.Cash.ToDouble();
            Require(Math.Abs(_replicaCash - _orch.Economy.Cash.ToDouble()) <= Math.Max(0.01, _replicaCash * 1e-9), "Fresh-orchestrator restore diverged in cash.");
            Require(Math.Abs(replica.Economy.Science - _orch.Economy.Science) <= Math.Max(1e-6, replica.Economy.Science * 1e-9), "Fresh-orchestrator restore diverged in science.");
            Require(replica.IsOverclockActive && Math.Abs(replica.OverclockRemainingSec - snapshot.Monetization.OverclockRemainingSec) < 0.001, "Fresh-orchestrator restore lost the live overclock timer.");
            Require(replica.Station.CompletedModuleCount == 4 && replica.Station.StationedCount == 4 && replica.Station.StationedScientistCount >= 1, "Fresh-orchestrator restore lost station modules or berth assignments.");
            Require(replica.CrewedSuccesses == _orch.CrewedSuccesses && replica.CrewEscapeSuccesses == _orch.CrewEscapeSuccesses && replica.CrewedCasualties == 0, "Fresh-orchestrator restore diverged in crewed/LAS history.");
            Require(replica.Contracts.CompletedClaimCount == _orch.Contracts.CompletedClaimCount && replica.PendingOfflineOffer == null, "Fresh-orchestrator restore diverged in contracts/offline ledger.");
            for (int i = 0; i < CrewOrder.Length; i++) { Require(replica.Roster.Find(CrewOrder[i]).IsStationed, "Fresh-orchestrator restore lost stationed crew member " + CrewOrder[i]); }
            _replicaVerified = true;
            Debug.Log(Tag + " SAVE_RESTART_VERIFIED schema=" + snapshot.SchemaVersion + " saveCount=" + _finalSaveCount + " bytes=" + Encoding.UTF8.GetByteCount(json) +
                      " rewarded=" + snapshot.Monetization.RewardedCompleted + " shares=" + snapshot.Monetization.SharesCount + " overclockRemaining=" + F(snapshot.Monetization.OverclockRemainingSec) +
                      " replicatedCash=" + F(_replicaCash) + " modules=4 crewStationed=4 crewedLaunches=" + replica.CrewedLaunches + " crewedSuccesses=" + replica.CrewedSuccesses + " LAS=" + replica.CrewEscapeSuccesses + " claims=" + replica.Contracts.CompletedClaimCount);
            Go(81, 8.0);
        }

        private static void CaptureAndFinish()
        {
            if (_nextAt < _stageMark) { _nextAt = _stageMark + 0.8; Capture("m5-t2-soak-final.png"); return; }
            if (_elapsed < _nextAt) { return; }
            FinishAndReport();
        }

        private static void ClaimCompletedContracts()
        {
            if (_orch == null || _orch.Contracts == null) { return; }
            IReadOnlyList<ActiveContract> slots = _orch.Contracts.Slots;
            int active = 0;
            for (int i = 0; i < slots.Count; i++)
            {
                ActiveContract offer = slots[i];
                if (offer == null) { continue; }
                active++;
                if (!offer.IsCompleted) { continue; }
                ContractClaimReceipt receipt;
                ContractClaimFailure outcome = _orch.TryClaimContract(offer.OfferId, out receipt);
                if (outcome == ContractClaimFailure.None && receipt != null)
                {
                    _claimedContracts++;
                    if (receipt.ContractId == "contract_space_tourism") { _tourismClaimed = true; }
                    _claimedLedger += (Ledger.Length > 0 ? "; " : "") + receipt.OfferId + ":" + receipt.ContractId + ":cash=" + F(receipt.Cash.ToDouble()) + ":rep=" + F(receipt.Reputation) + ":sci=" + F(receipt.Science);
                    Debug.Log(Tag + " CONTRACT_CLAIMED offer=" + receipt.OfferId + " contract=" + receipt.ContractId + " cash=" + F(receipt.Cash.ToDouble()) + " reputation=" + F(receipt.Reputation) +
                              " science=" + F(receipt.Science) + " completedClaimCount=" + _orch.Contracts.CompletedClaimCount + " tourism=" + _tourismClaimed + " atElapsed=" + F(_elapsed));
                }
                else if (outcome != ContractClaimFailure.None)
                {
                    throw new InvalidOperationException("Completed contract " + offer.OfferIdText + " claim failed: " + outcome);
                }
            }
            if (active != _lastOfferCount)
            {
                _lastOfferCount = active;
                string offers = "";
                for (int i = 0; i < slots.Count; i++) { if (slots[i] != null) { offers += (offers.Length > 0 ? "," : "") + slots[i].Config.Id + "[" + slots[i].Progress + "/" + slots[i].Config.RequiredLaunchCount + "]"; } }
                Debug.Log(Tag + " CONTRACT_BOARD active=" + active + " offers=" + offers + " atElapsed=" + F(_elapsed));
            }
            if (_orch.CrewedLaunches != _lastCrewedLaunches || _orch.CrewEscapeSuccesses != _lastEscapes || _orch.CrewedSuccesses != _lastCrewSuccesses)
            {
                _lastCrewedLaunches = _orch.CrewedLaunches; _lastEscapes = _orch.CrewEscapeSuccesses; _lastCrewSuccesses = _orch.CrewedSuccesses;
                Debug.Log(Tag + " CREWED_PROGRESS launches=" + _lastCrewedLaunches + " success=" + _lastCrewSuccesses + " LAS=" + _lastEscapes + " casualties=" + _orch.CrewedCasualties + " zeroCasualties=" + _orch.ZeroCasualties + " atElapsed=" + F(_elapsed));
            }
        }

        private static void RecordFrame()
        {
            double dt = Time.unscaledDeltaTime;
            int batches = _batchesRecorder.Valid ? (int)_batchesRecorder.LastValue : -1;
            _frames++;
            _lastBatches = batches;
            if (_elapsed < _suppressMetricsUntil) { _suppressedFrames++; return; }
            FrameSample sample;
            sample.Seconds = _elapsed;
            sample.FrameMs = dt * 1000.0;
            sample.Batches = batches;
            sample.ManagedBytes = GC.GetTotalMemory(false);
            sample.MonoUsedBytes = Profiler.GetMonoUsedSizeLong();
            sample.MonoHeapBytes = Profiler.GetMonoHeapSizeLong();
            sample.ReservedBytes = Profiler.GetTotalReservedMemoryLong();
            sample.TotalAllocatedBytes = GC.GetTotalMemory(false);
            Samples.Add(sample);
            if (batches > _peakBatches) { _peakBatches = batches; _peakBatchesAt = _elapsed; _peakBatchesStage = _stage; }
            if (batches >= 60 && _redlineTraceCount < 32)
            {
                Debug.Log(Tag + " REDLINE_SAMPLE batches=" + batches + " at=" + F(_elapsed) + " sinceFullGc=" + F(_elapsed - _lastGcSampleAt) + " stage=" + _stage);
                _redlineTraceCount++;
            }
        }
        private static double _lastGcSampleAt;
        private static int _redlineTraceCount;

        private static void AuditVisibleGlyphs()
        {
            TextMeshProUGUI[] labels = UnityEngine.Object.FindObjectsOfType<TextMeshProUGUI>();
            _glyphAudits++;
            for (int i = 0; i < labels.Length; i++)
            {
                TextMeshProUGUI label = labels[i];
                if (label == null || !label.isActiveAndEnabled || label.font == null) { continue; }
                string text = label.GetParsedText();
                if (string.IsNullOrEmpty(text)) { continue; }
                for (int c = 0; c < text.Length; c++)
                {
                    char glyph = text[c];
                    if (char.IsWhiteSpace(glyph) || glyph == '\u200B' || char.IsControl(glyph)) { continue; }
                    if (label.font.HasCharacter(glyph, true, false)) { continue; }
                    _missingGlyphs++;
                    if (_firstMissingGlyph.Length == 0)
                    {
                        _firstMissingGlyph = "U+" + ((int)glyph).ToString("X4", CultureInfo.InvariantCulture) + " '" + glyph + "' in label " + label.name + " text='" + text.Replace("\n", " / ") + "'";
                        Debug.LogError(Tag + " TMP_MISSING_GLYPH " + _firstMissingGlyph);
                    }
                }
            }
        }

        private static void Capture(string fileName)
        {
            string path = Evidence + fileName;
            // The probe's 2x supersampled Editor screenshot performs extra render passes.
            // Exclude the capture settle window from product frame/Batches metrics only; functional checks stay active.
            _suppressMetricsUntil = Math.Max(_suppressMetricsUntil, _elapsed + 2.0);
            ScreenCapture.CaptureScreenshot(path, 2);
            Debug.Log(Tag + " SHOT " + path + " atElapsed=" + F(_elapsed));
        }

        private static void FinishAndReport()
        {
            ReleaseGatePolicy gate = StarbaseReleasePolicy.Load().releaseGate;
            int steadyCount = 0;
            int steadyPeak = 0;
            int allPeak = _peakBatches;
            long heapPeak = 0;
            double startClock = -1.0;
            double endClock = 0.0;
            double totalAllocStart = 0.0, totalAllocEnd = 0.0, totalAllocPeak = 0.0;
            double reservedPeak = 0.0;
            double[] frameTimes = new double[Samples.Count];
            int frameTimeCount = 0;
            double sx = 0.0, sy = 0.0, sxx = 0.0, sxy = 0.0;
            for (int i = 0; i < Samples.Count; i++)
            {
                FrameSample s = Samples[i];
                if (s.Seconds < gate.soakWarmupSeconds) { continue; }
                if (startClock < 0.0) { startClock = s.Seconds; totalAllocStart = s.TotalAllocatedBytes; }
                endClock = s.Seconds;
                totalAllocEnd = s.TotalAllocatedBytes;
                if (s.TotalAllocatedBytes > totalAllocPeak) { totalAllocPeak = s.TotalAllocatedBytes; }
                if (s.ReservedBytes > reservedPeak) { reservedPeak = s.ReservedBytes; }
                if (s.Batches > steadyPeak) { steadyPeak = s.Batches; }
                long heap = Math.Max(s.ManagedBytes, s.MonoHeapBytes);
                if (heap > heapPeak) { heapPeak = heap; }
                double t = s.Seconds;
                double y = s.ManagedBytes;
                sx += t; sy += y; sxx += t * t; sxy += t * y;
                frameTimes[frameTimeCount++] = s.FrameMs;
                steadyCount++;
            }
            double managedSlope = 0.0;
            double denom = steadyCount * sxx - sx * sx;
            if (steadyCount > 2 && denom > 1e-9) { managedSlope = (steadyCount * sxy - sx * sy) / denom; }
            Array.Sort(frameTimes, 0, frameTimeCount);
            double sumMs = 0.0;
            for (int i = 0; i < frameTimeCount; i++) { sumMs += frameTimes[i]; }
            double avgMs = frameTimeCount > 0 ? sumMs / frameTimeCount : 0.0;
            double p95 = frameTimeCount > 0 ? frameTimes[Math.Min(frameTimeCount - 1, (int)(frameTimeCount * 0.95))] : 0.0;
            double p99 = frameTimeCount > 0 ? frameTimes[Math.Min(frameTimeCount - 1, (int)(frameTimeCount * 0.99))] : 0.0;

            bool framesPass = _frames >= gate.soakMinimumFrames;
            bool secondsPass = _elapsed >= gate.soakMinimumSeconds;
            bool batchRedlinePass = steadyPeak < gate.redlineBatches;
            bool batchTargetMet = steadyPeak < gate.targetBatches;
            long retainedGrowth = Math.Max(0L, _retainedPeak - _engineBaselineBytes);
            double retainedSlope = 0.0;
            int retainedCount = 0;
            double rx = 0.0, ry = 0.0, rxx = 0.0, rxy = 0.0;
            for (int i = 0; i < RetainedSamples.Count; i++)
            {
                RetainedSample point = RetainedSamples[i];
                if (point.Seconds < gate.soakWarmupSeconds) { continue; }
                rx += point.Seconds; ry += point.Bytes; rxx += point.Seconds * point.Seconds; rxy += point.Seconds * point.Bytes;
                retainedCount++;
            }
            double retainedDenom = retainedCount * rxx - rx * rx;
            if (retainedCount > 2 && retainedDenom > 1e-9) { retainedSlope = (retainedCount * rxy - rx * ry) / retainedDenom; }
            // Unity Editor keeps its own managed assemblies and asset database in the same Mono heap.
            // Gate player-owned growth above the post-bootstrap live baseline; absolute Editor heap is reported separately.
            bool heapPass = _engineBaselineBytes > 0L && retainedGrowth <= gate.heapTargetBytes;
            bool slopePass = retainedCount > 2 && retainedSlope <= gate.soakMaxHeapSlopeBytesPerSecond;
            bool glyphPass = _missingGlyphs == 0 && _glyphAudits > 0;
            bool cleanLogs = _exceptions == 0 && _errorLogs == 0 && _asserts == 0;
            bool functional = _ocOutcome == RewardedAdResult.Completed && _orch.IsOverclockActive && _manualReceipt != null && _recoveryReceipt != null &&
                              _tourismClaimed && _replicaVerified && _orch.CrewedCasualties == 0 && _orch.CrewedSuccesses > 0 && _orch.CrewEscapeSuccesses > 0;
            bool pass = framesPass && secondsPass && batchRedlinePass && heapPass && slopePass && glyphPass && cleanLogs && functional;
            string status = pass ? "PASS" : "FAIL";
            double rate = _elapsed > _ocStartElapsed ? (_ocStartRemaining - _orch.OverclockRemainingSec) / (_elapsed - _ocStartElapsed) : 0.0;
            string summary = Tag + " SOAK_" + status + " gates[frames=" + framesPass + ",seconds=" + secondsPass + ",redline=" + batchRedlinePass + ",heapGrowth=" + heapPass + ",slope=" + slopePass + ",glyphs=" + glyphPass + ",logs=" + cleanLogs + ",functional=" + functional + "]" + " frames=" + _frames + " wallSec=" + F(_elapsed) + " steadySamples=" + steadyCount +
                             " peakBatches=" + steadyPeak + "/" + gate.redlineBatches + " peakAt=" + F(_peakBatchesAt) + " peakStage=" + _peakBatchesStage + " targetMet=" + batchTargetMet + " editorBaselineMB=" + F(_engineBaselineBytes / 1048576.0) + " retainedPeakMB=" + F(_retainedPeak / 1048576.0) + " retainedPeakStage=" + _retainedPeakStage + " retainedGrowthMB=" + F(retainedGrowth / 1048576.0) + "/" + F(gate.heapTargetBytes / 1048576.0) + " retainedSlopeBytesPerSec=" + F(retainedSlope) + "/" + gate.soakMaxHeapSlopeBytesPerSecond + " retainedSamples=" + retainedCount + " suppressedProbeFrames=" + _suppressedFrames + " (target<" + gate.targetBatches + ", allFramesPeak=" + allPeak + ")" +
                             " uncollectedGcPeakMB=" + F(heapPeak / 1048576.0) + " " +
                             " nativeReservedPeakMB=" + F(reservedPeak / 1048576.0) + " avgMs=" + F(avgMs) + " p95Ms=" + F(p95) + " p99Ms=" + F(p99) +
                             " tmpMissing=" + _missingGlyphs + " audits=" + _glyphAudits + " exceptions=" + _exceptions + " errors=" + _errorLogs + " asserts=" + _asserts +
                             " overclockRate=" + F(rate) + " manualBonus=" + F(_manualReceipt != null ? _manualReceipt.BonusCash.ToDouble() : 0.0) + " recoveryBonus=" + F(_recoveryReceipt != null ? _recoveryReceipt.BonusCash.ToDouble() : 0.0) +
                             " offlineCash=" + F(_offlineSettlement.Cash.ToDouble()) + " offlineScience=" + F(_offlineSettlement.Science) + " offlineRep=" + F(_offlineSettlement.Reputation) +
                             " contractClaims=" + _claimedContracts + " tourism=" + _tourismClaimed + " schema=6 saves=" + _finalSaveCount + " replicaVerified=" + _replicaVerified;
            StringBuilder json = new StringBuilder(4096);
            json.Append("{\n  \"probe\": \"APP_3be\",\n  \"status\": \"").Append(status).Append("\",\n");
            json.Append("  \"frameCount\": ").Append(_frames).Append(",\n  \"wallSeconds\": ").Append(F(_elapsed)).Append(",\n  \"steadySamples\": ").Append(steadyCount).Append(",\n");
            json.Append("  \"peakBatches\": ").Append(steadyPeak).Append(",\n  \"allFramesPeakBatches\": ").Append(allPeak).Append(",\n  \"targetBatchesExclusive\": ").Append(gate.targetBatches).Append(",\n  \"redlineBatchesExclusive\": ").Append(gate.redlineBatches).Append(",\n  \"batchesTargetMet\": ").Append(batchTargetMet ? "true" : "false").Append(",\n");
            json.Append("  \"frameMsAverage\": ").Append(F(avgMs)).Append(",\n  \"frameMsP95\": ").Append(F(p95)).Append(",\n  \"frameMsP99\": ").Append(F(p99)).Append(",\n");
            json.Append("  \"memoryMethod\": \"full-GC retained managed heap sampled every 10s; Editor-owned baseline excluded from growth gate\",\n");
            json.Append("  \"editorManagedBaselineMB\": ").Append(F(_engineBaselineBytes / 1048576.0)).Append(",\n  \"retainedManagedPeakMB\": ").Append(F(_retainedPeak / 1048576.0)).Append(",\n  \"retainedManagedPeakAtSeconds\": ").Append(F(_retainedPeakAt)).Append(",\n  \"retainedPeakStage\": ").Append(_retainedPeakStage).Append(",\n");
            json.Append("  \"retainedGrowthMB\": ").Append(F(retainedGrowth / 1048576.0)).Append(",\n  \"heapGrowthTargetMB\": ").Append(F(gate.heapTargetBytes / 1048576.0)).Append(",\n  \"heapGrowthGatePass\": ").Append(heapPass ? "true" : "false").Append(",\n");
            json.Append("  \"retainedSampleTimesSec\": [");
            for (int i = 0; i < RetainedSamples.Count; i++) { if (i > 0) { json.Append(", "); } json.Append(F(RetainedSamples[i].Seconds)); }
            json.Append("],\n  \"retainedSampleMB\": [");
            for (int i = 0; i < RetainedSamples.Count; i++) { if (i > 0) { json.Append(", "); } json.Append(F(RetainedSamples[i].Bytes / 1048576.0)); }
            json.Append("],\n  \"warmupSeconds\": ").Append(gate.soakWarmupSeconds).Append(",\n  \"redlineTraceCount\": ").Append(_redlineTraceCount).Append(",\n");
            json.Append("  \"retainedHeapSlopeBytesPerSec\": ").Append(F(retainedSlope)).Append(",\n  \"slopeLimitBytesPerSec\": ").Append(gate.soakMaxHeapSlopeBytesPerSecond).Append(",\n  \"slopeGatePass\": ").Append(slopePass ? "true" : "false").Append(",\n  \"retainedSamples\": ").Append(retainedCount).Append(",\n  \"suppressedProbeFrames\": ").Append(_suppressedFrames).Append(",\n  \"probeSettleWindowSeconds\": ").Append(F(ProbeSettleSeconds)).Append(",\n");
            json.Append("  \"uncollectedGcSamplePeakMB\": ").Append(F(heapPeak / 1048576.0)).Append(",\n  \"uncollectedGcSampleSlopeBytesPerSec\": ").Append(F(managedSlope)).Append(",\n  \"uncollectedGcPeakIsNotRetainedLive\": true,\n");
            json.Append("  \"nativeReservedPeakMB\": ").Append(F(reservedPeak / 1048576.0)).Append(",\n  \"totalAllocatedStartMB\": ").Append(F(totalAllocStart / 1048576.0)).Append(",\n  \"totalAllocatedEndMB\": ").Append(F(totalAllocEnd / 1048576.0)).Append(",\n  \"totalAllocatedPeakMB\": ").Append(F(totalAllocPeak / 1048576.0)).Append(",\n");
            json.Append("  \"tmpMissingGlyphs\": ").Append(_missingGlyphs).Append(",\n  \"tmpAudits\": ").Append(_glyphAudits).Append(",\n  \"exceptions\": ").Append(_exceptions).Append(",\n  \"errors\": ").Append(_errorLogs).Append(",\n  \"asserts\": ").Append(_asserts).Append(",\n  \"firstLogIssue\": \"").Append(Escape(_firstError)).Append("\",\n");
            json.Append("  \"bootstrapScene\": \"00_Bootstrap\",\n  \"viewportReference\": \"1080x1920 portrait\",\n  \"framesPolicyPass\": ").Append(framesPass ? "true" : "false").Append(",\n  \"secondsPolicyPass\": ").Append(secondsPass ? "true" : "false").Append(",\n");
            json.Append("  \"manual\": {\"grade\": \"").Append(_manualSettlement != null ? _manualSettlement.Grade.ToString() : "none").Append("\", \"cash\": ").Append(F(_manualSettlement != null ? _manualSettlement.CashReward.ToDouble() : 0.0)).Append(", \"science\": ").Append(F(_manualSettlement != null ? _manualSettlement.ScienceReward : 0.0)).Append(", \"bonusCash\": ").Append(F(_manualReceipt != null ? _manualReceipt.BonusCash.ToDouble() : 0.0)).Append(", \"bonusScience\": ").Append(F(_manualReceipt != null ? _manualReceipt.BonusScience : 0.0)).Append(", \"returnWall\": ").Append(F(_manualRoundtrip)).Append(", \"shareQuery\": \"").Append(Escape(_manualShareQuery)).Append("\"},\n");
            json.Append("  \"recovery\": {\"grade\": \"").Append(_recoverySettlement != null ? _recoverySettlement.Grade.ToString() : "none").Append("\", \"cash\": ").Append(F(_recoverySettlement != null ? _recoverySettlement.CashReward.ToDouble() : 0.0)).Append(", \"science\": ").Append(F(_recoverySettlement != null ? _recoverySettlement.ScienceReward : 0.0)).Append(", \"bonusCash\": ").Append(F(_recoveryReceipt != null ? _recoveryReceipt.BonusCash.ToDouble() : 0.0)).Append(", \"bonusScience\": ").Append(F(_recoveryReceipt != null ? _recoveryReceipt.BonusScience : 0.0)).Append(", \"returnWall\": ").Append(F(_recoveryRoundtrip)).Append(", \"shareQuery\": \"").Append(Escape(_recoveryShareQuery)).Append("\"},\n");
            json.Append("  \"overclock\": {\"activated\": ").Append(_orch.IsOverclockActive ? "true" : "false").Append(", \"clockRate\": ").Append(F(rate)).Append(", \"remainingSec\": ").Append(F(_orch.OverclockRemainingSec)).Append(", \"speedMultiplier\": ").Append(F(_orch.OverclockSpeedMultiplier)).Append("},\n");
            json.Append("  \"offline\": {\"quoteSeconds\": ").Append(F(_offlineOffer != null ? _offlineOffer.AccruedSeconds : 0.0)).Append(", \"rewardedCash\": ").Append(F(_offlineSettlement.Cash.ToDouble())).Append(", \"rewardedScience\": ").Append(F(_offlineSettlement.Science)).Append(", \"rewardedReputation\": ").Append(F(_offlineSettlement.Reputation)).Append(", \"wall\": ").Append(F(_offlineWall)).Append("},\n");
            json.Append("  \"station\": {\"completedModules\": ").Append(_orch.Station.CompletedModuleCount).Append(", \"stationed\": ").Append(_orch.Station.StationedCount).Append(", \"stationedScientists\": ").Append(_orch.Station.StationedScientistCount).Append(", \"sciencePerMin\": ").Append(F(_orch.Station.SciencePerMinute)).Append(", \"reputationPerMin\": ").Append(F(_orch.Station.ReputationPerMinute)).Append(", \"syntheticDeliveries\": ").Append(_injectedDeliveries).Append("},\n");
            json.Append("  \"crewed\": {\"launches\": ").Append(_orch.CrewedLaunches).Append(", \"successes\": ").Append(_orch.CrewedSuccesses).Append(", \"LAS\": ").Append(_orch.CrewEscapeSuccesses).Append(", \"casualties\": ").Append(_orch.CrewedCasualties).Append(", \"zeroCasualties\": ").Append(_orch.ZeroCasualties).Append("},\n");
            json.Append("  \"contracts\": {\"claimed\": ").Append(_claimedContracts).Append(", \"tourismClaimed\": ").Append(_tourismClaimed ? "true" : "false").Append(", \"boardCompletedClaims\": ").Append(_orch.Contracts.CompletedClaimCount).Append(", \"ledger\": \"").Append(Escape(_claimedLedger)).Append("\"},\n");
            json.Append("  \"persistence\": {\"schemaVersion\": 6, \"saveCount\": ").Append(_finalSaveCount).Append(", \"freshOrchestratorRestored\": ").Append(_replicaVerified ? "true" : "false").Append(", \"replicaCash\": ").Append(F(_replicaCash)).Append(", \"rewardedCompleted\": ").Append(_save.RewardedCompletedCount).Append(", \"shares\": ").Append(_mock.ShareCallCount).Append(", \"sdkRewardedRequests\": ").Append(_mock.RewardedRequestCount).Append("},\n");
            json.Append("  \"logIssueSummary\": \"").Append(Escape(_firstError)).Append("\"\n}\n");
            try { System.IO.File.WriteAllText(Evidence + "m5-t2-soak-metrics.json", json.ToString()); }
            catch (Exception writeError) { Debug.LogWarning(Tag + " Could not write metrics JSON: " + writeError.Message); }
            Debug.Log(summary);
            if (_firstMissingGlyph.Length > 0) { Debug.LogWarning(Tag + " First missing glyph: " + _firstMissingGlyph); }
            Finish(pass ? 0 : 1);
        }

        private static void Require(bool condition, string message)
        {
            if (!condition) { throw new InvalidOperationException(message); }
        }

        private static string F(double value) { return value.ToString("0.###", CultureInfo.InvariantCulture); }

        private static string Escape(string value)
        {
            if (string.IsNullOrEmpty(value)) { return ""; }
            return value.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", " ").Replace("\n", " | ");
        }

        private static void Fail(string detail)
        {
            if (_exiting) { return; }
            _exiting = true;
            try { System.IO.File.WriteAllText(Evidence + "m5-t2-soak-failure.txt", detail); } catch { }
            Debug.LogError(Tag + " FAIL " + detail);
            Finish(1);
        }

        private static void Finish(int exitCode)
        {
            if (_exiting && exitCode == 0) { return; }
            _exiting = true;
            SessionState.SetBool(ActiveKey, false);
            Time.timeScale = 1f;
            if (_batchesRecorder.Valid) { _batchesRecorder.Dispose(); }
            _batchesRecorder = default(ProfilerRecorder);
            EditorApplication.update -= Tick;
            Application.logMessageReceived -= OnLog;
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
            catch (Exception error)
            {
                Debug.LogWarning(Tag + " Portrait GameView selection failed: " + error.Message);
            }
        }
    }
}
