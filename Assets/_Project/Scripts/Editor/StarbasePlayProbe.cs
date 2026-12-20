using System;
using System.Collections.Generic;
using System.Reflection;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Gameplay;
using Starbase.Platform;
using Starbase.Presentation;
using Starbase.Presentation.Runtime;
using Starbase.Presentation.Telemetry;
using Starbase.Presentation.Views;
using Starbase.Simulation.Pipeline;
using TMPro;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;
using UnityEngine.Profiling;
using Unity.Profiling;

namespace Starbase.EditorTools
{
    /// <summary>Developer smoke probe: plays the bootstrap scene in the GUI Editor and captures one frame.</summary>
    [InitializeOnLoad]
    public static class StarbasePlayProbe
    {
        private const string ActiveKey = "Starbase.PlayProbe.Active";
        private const string StartedKey = "Starbase.PlayProbe.Started";
        private const string CapturedKey = "Starbase.PlayProbe.Captured";
        private const string StartTimeKey = "Starbase.PlayProbe.StartTime";
        private const string DurationKey = "Starbase.PlayProbe.Duration";
        private const string IdleKey = "Starbase.PlayProbe.IdleBaseline";
        private const string AssemblerKey = "Starbase.PlayProbe.AssemblerValidation";
        private const string AssemblerCapturedKey = "Starbase.PlayProbe.AssemblerCaptured";
        private const string MilestoneKey = "Starbase.PlayProbe.MilestoneValidation";
        private const string MilestoneCapturePath = "/tmp/starbase-m2-milestones.png";
        private const string OfflineValidationKey = "Starbase.PlayProbe.OfflineValidation";
        private const string OfflineOfferCapturePath = "/tmp/starbase-m2t3-offline-offer.png";
        private const string OfflineSettledCapturePath = "/tmp/starbase-m2t3-offline-settled.png";
        private const string OfflineRestartCapturePath = "/tmp/starbase-m2t3-offline-restart.png";
        private const string FlightZoneKey = "Starbase.PlayProbe.FlightZoneValidation";
        private const string FlightBaseCapturePath = "/tmp/starbase-m3t1-base.png";
        private const string FlightReturnCapturePath = "/tmp/starbase-m3t1-return-base.png";
        private static readonly string[] FlightCapturePaths =
        {
            "/tmp/starbase-m3t1-flight-0km.png", "/tmp/starbase-m3t1-flight-50km.png",
            "/tmp/starbase-m3t1-flight-100km.png", "/tmp/starbase-m3t1-flight-400km.png"
        };
        private static readonly double[] FlightAltitudesKm = { 0.0, 50.0, 100.0, 400.0 };
        private const string SaveKey = "starbase.progression.v1";
        private const string CapturePath = "/tmp/starbase-t4-play.png";
        private const string AssemblerCapturePath = "/tmp/starbase-m2-assembler.png";
        private const string FacilityCapturePath = "/tmp/starbase-m2-facilities.png";
        private static readonly string[] FacilityButtons =
        {
            "VabSpeedButton", "VabBenefitButton", "VabSlotButton",
            "LaunchSpeedButton", "LaunchBenefitButton", "LaunchSlotButton",
            "RecoverySpeedButton", "RecoveryBenefitButton", "RecoverySlotButton"
        };
        private static readonly int[] FacilityClickTargets = { 10, 9, 2, 12, 9, 1, 12, 9, 1 };
        private static readonly string[] ModuleButtons =
        {
            "ENGINERowButton", "TANKRowButton", "FAIRINGRowButton", "AERODYNAMICSRowButton", "AVIONICSRowButton"
        };
        private static readonly int[] ModuleClickTargets = { 4, 2, 3, 2, 2 };
        private static readonly string[] GenerationButtons =
        {
            "Generation1TabButton", "Generation2TabButton", "Generation3TabButton", "Generation4TabButton"
        };
        private static readonly int[] FacilityClicks = new int[9];
        private static readonly int[] ModuleClicks = new int[5];
        private static readonly List<RaycastResult> UiHits = new List<RaycastResult>(8);
        private static int _validationPhase;
        private static float _phaseStartedAt;
        private static bool _assemblyTabClicked;
        private static float _modulesDoneAt = -1f;
        private static int _generationIndex;
        private static float _nextGenerationAt;
        private static string _pendingGenerationCapture;
        private static float _pendingGenerationCaptureAt;
        private static bool _validationGranted;
        private static bool _facilityDiagnosticLogged;
        private static bool _validationMilestones;
        private static PipelineOrchestrator _observed;
        private static long _assembled;
        private static long _launched;
        private static long _recovered;
        private static long _overflowed;
        private static long _stageRevenueEvents;
        private static float _nextSample;
        private static int _lastFrame;
        private static int _batches = -1;
        private static int _drawCalls = -1;
        private static ProfilerRecorder _batchesRecorder;
        private static ProfilerRecorder _drawCallsRecorder;
        private static ProfilerRecorder _gcAllocRecorder;
        private static ProfilerRecorder _mainThreadRecorder;
        private static float _boundAt;
        private static int _profiledFrame = -1;
        private static long _steadyFrames;
        private static long _steadyGcBytes;
        private static long _steadyGcMax;
        private static long _steadyCpuNs;
        private static long _steadyCpuMax;
        private static int _windowFrames;
        private static long _windowGcBytes;
        private static long _windowGcMax;
        private static long _windowCpuNs;
        private static long _windowCpuMax;
        private static float _milestoneCaptureAt = -1f;
        private static float _nextMilestoneLog;
        private static int _peakBatches;
        private static int _peakDrawCalls;
        private static float _peakBatchesAt;
        private static int _steadyPeakBatches;
        private static int _steadyPeakDrawCalls;
        private static float _steadyPeakBatchesAt;
        private static float _captureSettleUntil = -1f;
        private static int _milestoneEvents;
        private static int _offlinePhase;
        private static float _offlinePhaseAt;
        private static float _offlineBoundAt = -1f;
        private static string _offlineOfferId = "";
        private static double _offlineCashBefore;
        private static int _flightPhase;
        private static float _flightNextAt;
        private static float _flightEnteredAt;
        private static float _flightStableFrom;
        private static float _flightGraceUntil;
        private static int _flightAltitudeIndex;
        private static bool _flightComplete;
        private static bool _flightMilestoneSent;
        private static bool _flightBaseRecaptureIssued;
        private static double _flightCashAtEntry;
        private static double _flightScienceAtEntry;
        private static double _flightSimAtEntry;
        private static int _flightSavesAtEntry;
        private static long _flightLaunchedAtEntry;
        private static long _flightRevenueAtEntry;
        private static int _flightFrames;
        private static int _flightMaxBatches;
        private static int _flightMaxDrawCalls;
        private static int _flightSteadyPeakBatches;
        private static int _flightSteadyPeakDrawCalls;
        private static long _flightGcFrames;
        private static long _flightGcBytes;
        private static long _flightGcMax;
        private static int _flightInitialSceneCount;
        private static string _flightInitialSceneName = "";

        static StarbasePlayProbe() { EditorApplication.update += Tick; }

        [MenuItem("STARBASE/Run 12s Play Smoke And Capture")]
        public static void Begin()
        {
            Prepare(12f);
        }

        [MenuItem("STARBASE/Run 10 Minute Soak")]
        public static void BeginSoak()
        {
            Prepare(600f);
        }

        [MenuItem("STARBASE/Run 75s Render Counter Validation")]
        public static void BeginRenderCounterValidation()
        {
            Prepare(75f);
        }

        [MenuItem("STARBASE/Run 15s Editor Idle Allocation Baseline")]
        public static void BeginIdleAllocationBaseline()
        {
            Prepare(15f);
            SessionState.SetBool(IdleKey, true);
        }

        [MenuItem("STARBASE/Run 75s Assembler Upgrade Validation")]
        public static void BeginAssemblerValidation()
        {
            Prepare(75f);
            SessionState.SetBool(AssemblerKey, true);
        }

        [MenuItem("STARBASE/Run 55s Milestone Revenue Validation")]
        public static void BeginMilestoneValidation()
        {
            Prepare(55f);
            SessionState.SetBool(MilestoneKey, true);
        }

        [MenuItem("STARBASE/Run M2-T3 Offline Direct Claim Validation")]
        public static void BeginOfflineDirectValidation()
        {
            Prepare(8f);
            SessionState.SetString(OfflineValidationKey, "direct");
            SeedOfflineSave();
        }

        [MenuItem("STARBASE/Run M2-T3 Offline Rewarded Claim Validation")]
        public static void BeginOfflineRewardedValidation()
        {
            Prepare(8f);
            SessionState.SetString(OfflineValidationKey, "rewarded");
            SeedOfflineSave();
        }

        [MenuItem("STARBASE/Run M2-T3 Saved Progress Restart Validation")]
        public static void BeginOfflineRestartValidation()
        {
            Prepare(5f);
            SessionState.SetString(OfflineValidationKey, "verify");
        }

        [MenuItem("STARBASE/Run M3-T1 Flight Zone Validation")]
        public static void BeginFlightZoneValidation()
        {
            PlayerPrefs.DeleteKey(SaveKey);
            PlayerPrefs.Save();
            Prepare(55f);
            SessionState.SetBool(FlightZoneKey, true);
        }

        private static void Prepare(float seconds)
        {
            ConfigurePortraitGameView();
            StarbaseYooAssetPackageBuilder.EnsureCollectorSetting();
            AssetDatabase.SaveAssets();
            SessionState.SetBool(ActiveKey, true);
            SessionState.SetBool(StartedKey, false);
            SessionState.SetBool(CapturedKey, false);
            SessionState.SetFloat(DurationKey, seconds);
            SessionState.SetBool(IdleKey, false);
            SessionState.SetBool(AssemblerKey, false);
            SessionState.SetBool(MilestoneKey, false);
            SessionState.SetBool(AssemblerCapturedKey, false);
            SessionState.SetString(OfflineValidationKey, "");
            SessionState.SetBool(FlightZoneKey, false);
            Array.Clear(FacilityClicks, 0, FacilityClicks.Length);
            Array.Clear(ModuleClicks, 0, ModuleClicks.Length);
            UiHits.Clear();
            _validationPhase = 0;
            _phaseStartedAt = 0f;
            _assemblyTabClicked = false;
            _modulesDoneAt = -1f;
            _generationIndex = 0;
            _nextGenerationAt = 0f;
            _pendingGenerationCapture = null;
            _pendingGenerationCaptureAt = 0f;
            _validationGranted = false;
            _facilityDiagnosticLogged = false;
            _validationMilestones = false;
            _observed = null;
            _assembled = _launched = _recovered = _overflowed = _stageRevenueEvents = 0;
            _nextSample = 5f;
            _lastFrame = 0;
            _batches = -1;
            _drawCalls = -1;
            _batchesRecorder.Dispose();
            _drawCallsRecorder.Dispose();
            _gcAllocRecorder.Dispose();
            _mainThreadRecorder.Dispose();
            _profiledFrame = -1;
            _steadyFrames = _steadyGcBytes = _steadyGcMax = _steadyCpuNs = _steadyCpuMax = 0;
            _windowFrames = 0;
            _windowGcBytes = _windowGcMax = _windowCpuNs = _windowCpuMax = 0;
            _milestoneCaptureAt = -1f;
            _nextMilestoneLog = 0f;
            _peakBatches = 0;
            _peakDrawCalls = 0;
            _peakBatchesAt = 0f;
            _steadyPeakBatches = 0;
            _steadyPeakDrawCalls = 0;
            _steadyPeakBatchesAt = 0f;
            _captureSettleUntil = -1f;
            _milestoneEvents = 0;
            _offlinePhase = 0;
            _offlinePhaseAt = 0f;
            _offlineBoundAt = -1f;
            _offlineOfferId = "";
            _offlineCashBefore = 0.0;
            _flightPhase = 0;
            _flightNextAt = 0f;
            _flightEnteredAt = 0f;
            _flightStableFrom = 0f;
            _flightGraceUntil = 0f;
            _flightAltitudeIndex = 0;
            _flightComplete = false;
            _flightMilestoneSent = false;
            _flightBaseRecaptureIssued = false;
            _flightCashAtEntry = _flightScienceAtEntry = _flightSimAtEntry = 0.0;
            _flightSavesAtEntry = 0;
            _flightLaunchedAtEntry = _flightRevenueAtEntry = 0;
            _flightFrames = 0;
            _flightMaxBatches = _flightMaxDrawCalls = 0;
            _flightSteadyPeakBatches = _flightSteadyPeakDrawCalls = 0;
            _flightGcFrames = _flightGcBytes = _flightGcMax = 0;
            _flightInitialSceneCount = 0;
            _flightInitialSceneName = "";
            EditorSceneManager.OpenScene("Assets/_Project/Scenes/00_Bootstrap.unity");
            EditorApplication.EnterPlaymode();
        }

        private static void SeedOfflineSave()
        {
            long now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            var seed = new SaveData
            {
                SchemaVersion = SaveMigrationPipeline.CurrentVersion,
                LastSavedUnixSec = now - 7200L,
                ActiveRocketTier = 1,
                Economy = new SaveEconomyData { CashMantissa = 1.0, CashExponent = 3, Science = 0.0, MilestoneMultiplier = 1.0 },
                Vab = new SaveFacilityData { SpeedLevel = 1, BenefitLevel = 1, Slots = 1 },
                Launch = new SaveFacilityData { SpeedLevel = 1, BenefitLevel = 1, Slots = 1 },
                Recovery = new SaveFacilityData { SpeedLevel = 1, BenefitLevel = 1, Slots = 1 },
                Modules = new SaveRocketModulesData { Engine = 1.0, Tank = 1.0, Fairing = 1.0, Aerodynamics = 1.0, Avionics = 1.0 },
                Milestones = new SaveMilestoneData { MaxAltitudeReachedKm = 0.0 },
                Offline = new SaveOfflineLedgerData { NextOfferSequence = 1, LastClaimedOfferId = "" }
            };
            string payload = SaveSerializer.Serialize(seed);
            PlayerPrefs.SetString(SaveKey, payload);
            PlayerPrefs.Save();
            Debug.Log("[STARBASE-M2-T3] seed source=PlayerPrefs key=" + SaveKey + " savedAtUnix=" + seed.LastSavedUnixSec +
                      " awaySeconds=" + 7200 + " cash=1000 bytes=" + payload.Length);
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
                Debug.Log("[STARBASE-PROBE] GameView portrait size selected: index=" + selected);
            }
            catch (Exception error)
            {
                Debug.LogWarning("[STARBASE-PROBE] Portrait GameView selection failed: " + error);
            }
        }

        private static void Tick()
        {
            if (!SessionState.GetBool(ActiveKey, false)) { return; }
            if (!EditorApplication.isPlaying)
            {
                if (SessionState.GetBool(StartedKey, false)) { EditorApplication.Exit(0); }
                return;
            }
            if (!SessionState.GetBool(StartedKey, false))
            {
                SessionState.SetBool(StartedKey, true);
                SessionState.SetFloat(StartTimeKey, (float)EditorApplication.timeSinceStartup);
                Debug.Log("[STARBASE-PROBE] Play Mode entered.");
            }
            float elapsed = (float)(EditorApplication.timeSinceStartup - SessionState.GetFloat(StartTimeKey, 0f));
            float duration = Mathf.Max(1f, SessionState.GetFloat(DurationKey, 12f));
            SpaceportRuntime runtime = UnityEngine.Object.FindObjectOfType<SpaceportRuntime>();
            SpaceportSceneEntry entry = UnityEngine.Object.FindObjectOfType<SpaceportSceneEntry>();
            if (entry != null && entry.BootFailed)
            {
                SessionState.SetBool(ActiveKey, false);
                Debug.LogError("[STARBASE-PROBE] Async YooAsset boot failed: " + entry.LastError);
                EditorApplication.Exit(1);
                return;
            }
            if (_observed == null && runtime != null && runtime.IsBound && entry != null && entry.Orchestrator != null)
            {
                _observed = entry.Orchestrator;
                _observed.OnRocketAssembled += (sender, args) => _assembled++;
                _observed.OnRocketLaunched += (sender, args) => _launched++;
                _observed.OnBoosterRecovered += (sender, args) => _recovered++;
                _observed.OnBoosterRecoveryOverflowed += (sender, args) => _overflowed++;
                _observed.OnLaunchStageRevenue += (sender, args) =>
                {
                    _stageRevenueEvents++;
                    if (SessionState.GetBool(MilestoneKey, false))
                    {
                        Debug.Log("[STARBASE-M2-T2] stagePayout stage=" + args.StageId + " label=" +
                                  LaunchStageTelemetry.StageLabel(args.StageId) + " amount=" + args.Amount.Format() +
                                  " sim=" + args.EventTimeSec.ToString("F3"));
                    }
                };
                _observed.OnMilestoneUnlocked += (sender, args) =>
                {
                    _milestoneEvents++;
                    if (SessionState.GetBool(MilestoneKey, false))
                    {
                        Debug.Log("[STARBASE-M2-T2] milestoneUnlocked id=" + args.Milestone.Id + " displayName=" +
                                  args.Milestone.DisplayName + " scienceReward=" + args.ScienceReward.ToString("F1") +
                                  " incomeMultiplier=" + args.IncomeMultiplier.ToString("F2") + " unlocked=" + args.UnlockedCount +
                                  " features=" + string.Join(",", args.UnlockedFeatures) + " sim=" + args.UnlockedAtSec.ToString("F3"));
                        _milestoneCaptureAt = elapsed + 0.16f;
                    }
                };
                _boundAt = elapsed;
                if (SessionState.GetBool(IdleKey, false))
                {
                    Debug.Log("[STARBASE-PROFILE] Baseline stops the STARBASE runtime after binding; Editor and probe remain active.");
                    runtime.Dispose();
                }
            }
            string offlineMode = SessionState.GetString(OfflineValidationKey, "");
            if (_observed != null && offlineMode.Length > 0)
            {
                UpdateOfflineValidation(runtime, offlineMode, elapsed);
            }
            if (_observed != null && runtime != null && SessionState.GetBool(FlightZoneKey, false))
            {
                UpdateFlightZoneValidation(runtime, elapsed);
            }
            AccumulateProfiler(elapsed);
            if (SessionState.GetBool(MilestoneKey, false) && _observed != null && elapsed >= 5f)
            {
                RenderStats(out _batches, out _drawCalls);
                bool captureInFlight = _milestoneCaptureAt >= 0f || elapsed < _captureSettleUntil;
                if (_batches > _peakBatches) { _peakBatches = _batches; _peakBatchesAt = elapsed; }
                if (_drawCalls > _peakDrawCalls) { _peakDrawCalls = _drawCalls; }
                if (elapsed >= 7f && !captureInFlight && _batches > _steadyPeakBatches)
                {
                    _steadyPeakBatches = _batches;
                    _steadyPeakBatchesAt = elapsed;
                }
                if (elapsed >= 7f && !captureInFlight && _drawCalls > _steadyPeakDrawCalls) { _steadyPeakDrawCalls = _drawCalls; }
                if (_milestoneCaptureAt >= 0f && elapsed >= _milestoneCaptureAt)
                {
                    _milestoneCaptureAt = -1f;
                    _captureSettleUntil = elapsed + 0.75f;
                    ScreenCapture.CaptureScreenshot(MilestoneCapturePath, 2);
                    Debug.Log("[STARBASE-M2-T2] capture=" + MilestoneCapturePath + " elapsed=" + elapsed.ToString("F2"));
                }
                if (elapsed >= _nextMilestoneLog)
                {
                    _nextMilestoneLog = elapsed + 2f;
                    Debug.Log("[STARBASE-M2-T2] sample elapsed=" + elapsed.ToString("F2") + " sim=" +
                              _observed.ElapsedSeconds.ToString("F2") + " batches=" + _batches + " drawCalls=" + _drawCalls +
                              " peakBatches=" + _peakBatches + " peakDrawCalls=" + _peakDrawCalls + " unlocked=" +
                              _observed.Milestones.UnlockedCount + " maxAltitudeKm=" + _observed.MaxAltitudeReachedKm.ToString("F2") +
                              " multiplier=" + _observed.Economy.MilestoneMultiplier.ToString("F2") + " science=" +
                              _observed.Economy.Science.ToString("F2") + " assembled=" + _assembled + " launched=" + _launched +
                              " stageEvents=" + _stageRevenueEvents);
                }
            }
            if (SessionState.GetBool(AssemblerKey, false) && _observed != null && elapsed >= 5f)
            {
                TryUiUpgrades(elapsed);
            }
            if (elapsed >= 3f && !SessionState.GetBool(CapturedKey, false))
            {
                SessionState.SetBool(CapturedKey, true);
                bool bound = runtime != null && runtime.IsBound && entry != null && entry.Orchestrator != null;
                double simTime = entry != null && entry.Orchestrator != null ? entry.Orchestrator.ElapsedSeconds : -1d;
                Debug.Log("[STARBASE-PROBE] bound=" + bound + " simSeconds=" + simTime.ToString("F2") +
                          " pixels=" + Screen.width + "x" + Screen.height + " capture=" + CapturePath);
                ScreenCapture.CaptureScreenshot(CapturePath, 2);
            }
            if (_observed != null && elapsed >= _nextSample)
            {
                _nextSample = elapsed + 30f;
                // Measure retained managed memory, not the transient allocation sawtooth.
                long managed = GC.GetTotalMemory(true);
                long mono = Profiler.GetMonoUsedSizeLong();
                long native = Profiler.GetTotalAllocatedMemoryLong();
                long reserved = Profiler.GetTotalReservedMemoryLong();
                int transforms = Resources.FindObjectsOfTypeAll<Transform>().Length;
                int renderers = Resources.FindObjectsOfTypeAll<Renderer>().Length;
                RenderStats(out _batches, out _drawCalls);
                int frames = Time.frameCount - _lastFrame;
                _lastFrame = Time.frameCount;
                Debug.Log("[STARBASE-SOAK] elapsed=" + elapsed.ToString("F1") + " sim=" + _observed.ElapsedSeconds.ToString("F2") +
                          " assembled=" + _assembled + " launched=" + _launched + " recovered=" + _recovered +
                          " overflow=" + _overflowed + " revenueEvents=" + _stageRevenueEvents +
                          " managedBytes=" + managed + " monoUsedBytes=" + mono + " nativeBytes=" + native + " reservedBytes=" + reserved +
                          " batches=" + _batches + " drawCalls=" + _drawCalls + " frames=" + frames +
                          " transforms=" + transforms + " renderers=" + renderers);
                LogWindow("window30s");
                _windowFrames = 0;
                _windowGcBytes = _windowGcMax = _windowCpuNs = _windowCpuMax = 0;
            }
            if (elapsed >= duration)
            {
                if (SessionState.GetBool(FlightZoneKey, false) && !_flightComplete)
                {
                    FailFlightZone("GUI validation timed out in phase " + _flightPhase + " at " + elapsed.ToString("F2") + "s.");
                    return;
                }
                SessionState.SetBool(ActiveKey, false);
                RenderStats(out _batches, out _drawCalls);
                if (SessionState.GetBool(MilestoneKey, false))
                {
                    Debug.Log("[STARBASE-M2-T2] complete peakBatches=" + _peakBatches + " at=" + _peakBatchesAt.ToString("F3") +
                              " peakDrawCalls=" + _peakDrawCalls + " steadyPeakBatches=" + _steadyPeakBatches +
                              " steadyAt=" + _steadyPeakBatchesAt.ToString("F3") + " steadyPeakDrawCalls=" + _steadyPeakDrawCalls +
                              " milestoneEvents=" + _milestoneEvents + " unlocked=" + (_observed != null ? _observed.Milestones.UnlockedCount : 0) +
                              " maxAltitudeKm=" + (_observed != null ? _observed.MaxAltitudeReachedKm.ToString("F2") : "unbound") +
                              " multiplier=" + (_observed != null ? _observed.Economy.MilestoneMultiplier.ToString("F2") : "unbound") +
                              " science=" + (_observed != null ? _observed.Economy.Science.ToString("F2") : "unbound") + ".");
                }
                Debug.Log("[STARBASE-PROBE] GUI run finished: requestedSeconds=" + duration.ToString("F0") + " simSeconds=" +
                          (_observed != null ? _observed.ElapsedSeconds.ToString("F2") : "unbound") + " assembled=" + _assembled +
                          " launched=" + _launched + " recovered=" + _recovered + " overflow=" + _overflowed +
                          " revenueEvents=" + _stageRevenueEvents + " managedBytes=" + GC.GetTotalMemory(false) +
                          " monoUsedBytes=" + Profiler.GetMonoUsedSizeLong() + " batches=" + _batches + " drawCalls=" + _drawCalls +
                          " nativeBytes=" + Profiler.GetTotalAllocatedMemoryLong() + " reservedBytes=" + Profiler.GetTotalReservedMemoryLong() + ".");
                LogWindow("steady_total");
                EditorApplication.Exit(0);
            }
        }

        private static void FailFlightZone(string reason)
        {
            SessionState.SetBool(ActiveKey, false);
            _flightPhase = 99;
            Debug.LogError("[STARBASE-M3-T1] FAIL " + reason);
            EditorApplication.Exit(1);
        }

        private static void UpdateFlightZoneValidation(SpaceportRuntime runtime, float elapsed)
        {
            ZoneCameraDirector director = runtime.ZoneDirector;
            FlightZoneView view = runtime.FlightZone;
            Camera stageCamera = runtime.StageCamera;
            if (director == null || view == null || stageCamera == null || runtime.SaveManager == null)
            {
                FailFlightZone("Composition root did not expose the camera director, flight view, stage camera and save manager.");
                return;
            }
            if (_flightPhase >= 3 && _flightPhase <= 6 && director.TargetZone == StageZone.Flight)
            {
                int batches;
                int drawCalls;
                RenderStats(out batches, out drawCalls);
                _flightFrames++;
                if (batches > _flightMaxBatches) { _flightMaxBatches = batches; }
                if (drawCalls > _flightMaxDrawCalls) { _flightMaxDrawCalls = drawCalls; }
                if (elapsed >= _flightStableFrom && elapsed >= _flightGraceUntil)
                {
                    if (batches > _flightSteadyPeakBatches) { _flightSteadyPeakBatches = batches; }
                    if (drawCalls > _flightSteadyPeakDrawCalls) { _flightSteadyPeakDrawCalls = drawCalls; }
                }
                if (_gcAllocRecorder.Valid)
                {
                    long gc = _gcAllocRecorder.LastValue;
                    if (gc >= 0) { _flightGcFrames++; _flightGcBytes += gc; _flightGcMax = Math.Max(_flightGcMax, gc); }
                }
            }
            if (_flightPhase == 0)
            {
                if (!runtime.IsBound || !runtime.SaveManager.IsStarted || elapsed < 3f) { return; }
                ZoneCameraPose pose = director.CurrentPose;
                bool baseState = director.IsAtBase && runtime.World.IsStageVisible && !view.IsVisible && director.TargetZone == StageZone.Base;
                Debug.Log("[STARBASE-M3-T1] base pose x=" + pose.X.ToString("F3") + " y=" + pose.Y.ToString("F3") + " z=" + pose.Z.ToString("F3") +
                          " tilt=" + pose.TiltDeg.ToString("F3") + " ortho=" + pose.OrthographicSize.ToString("F3") + " target=" + director.TargetZone +
                          " baseVisible=" + runtime.World.IsStageVisible + " flightVisible=" + view.IsVisible + " label=" + ProbeText("FlightZoneToggleButtonText") +
                          " scene=" + UnityEngine.SceneManagement.SceneManager.GetActiveScene().name + " loadedScenes=" + UnityEngine.SceneManagement.SceneManager.sceneCount + " stateOk=" + baseState);
                if (!baseState || ProbeText("FlightZoneToggleButtonText") != "FLIGHT ZONE")
                {
                    FailFlightZone("Base pose, visibility, caption or single-scene invariant failed.");
                    return;
                }
                _flightInitialSceneCount = UnityEngine.SceneManagement.SceneManager.sceneCount;
                _flightInitialSceneName = UnityEngine.SceneManagement.SceneManager.GetActiveScene().name;
                ScreenCapture.CaptureScreenshot(FlightBaseCapturePath, 2);
                Debug.Log("[STARBASE-M3-T1] capture=" + FlightBaseCapturePath + " sim=" + _observed.ElapsedSeconds.ToString("F3"));
                _flightPhase = 1;
                _flightNextAt = elapsed + 0.8f;
                return;
            }
            if (_flightPhase == 1)
            {
                if (elapsed < _flightNextAt) { return; }
                if (!_flightBaseRecaptureIssued)
                {
                    _flightBaseRecaptureIssued = true;
                    ScreenCapture.CaptureScreenshot(FlightBaseCapturePath, 2);
                    _flightNextAt = elapsed + 0.4f;
                    return;
                }
                Button toggle = FindButton("FlightZoneToggleButton");
                bool raycastHit;
                bool accepted = TryPointerClick(toggle, out raycastHit);
                string hits = "";
                for (int i = 0; i < UiHits.Count; i++) { hits += UiHits[i].gameObject.name + ","; }
                RectTransform rect = toggle != null ? toggle.transform as RectTransform : null;
                Vector2 screenPoint = rect != null ? RectTransformUtility.WorldToScreenPoint(null, rect.TransformPoint(rect.rect.center)) : Vector2.zero;
                Debug.Log("[STARBASE-M3-T1] click=FLIGHT_ZONE accepted=" + accepted + " raycastHit=" + raycastHit + " target=" + director.TargetZone +
                          " screen=" + Screen.width + "x" + Screen.height + " pointer=" + screenPoint.ToString("F1") + " rect=" + (rect != null ? rect.rect.ToString() : "missing") + " hits=" + hits);
                if (!accepted || !raycastHit || director.TargetZone != StageZone.Flight)
                {
                    FailFlightZone("Real pointer click did not request the flight zone.");
                    return;
                }
                _flightPhase = 2;
                _flightNextAt = elapsed + 0.18f;
                return;
            }
            if (_flightPhase == 2)
            {
                if (elapsed < _flightNextAt) { return; }
                ZoneCameraPose pose = director.CurrentPose;
                Debug.Log("[STARBASE-M3-T1] transit progress=" + director.TransitionProgress.ToString("F3") + " eased=" + director.EasedProgress.ToString("F3") +
                          " target=" + director.TargetZone + " transitioning=" + director.IsTransitioning + " cameraZ=" + stageCamera.transform.position.z.ToString("F3") +
                          " ortho=" + stageCamera.orthographicSize.ToString("F3") + " baseVisible=" + runtime.World.IsStageVisible + " flightVisible=" + view.IsVisible +
                          " label=" + ProbeText("FlightZoneToggleButtonText") + " sim=" + _observed.ElapsedSeconds.ToString("F3"));
                if (!director.IsAtFlight && !director.IsTransitioning) { FailFlightZone("Camera left the authored path before reaching flight."); return; }
                _flightPhase = 3;
                return;
            }
            if (_flightPhase == 3)
            {
                if (!director.IsAtFlight) { return; }
                PresentationRules rules = runtime.Rules;
                ZoneCameraPose pose = director.CurrentPose;
                bool cabin = view.IsVisible && !runtime.World.IsStageVisible && view.Rig != null && view.ActiveRendererCount > 0 && ProbeText("FlightZoneToggleButtonText") == "BASE";
                bool sameScene = UnityEngine.SceneManagement.SceneManager.sceneCount == _flightInitialSceneCount &&
                                 UnityEngine.SceneManagement.SceneManager.GetActiveScene().name == _flightInitialSceneName;
                Debug.Log("[STARBASE-M3-T1] entered flight visible=" + view.IsVisible + " baseVisible=" + runtime.World.IsStageVisible + " camera=" + stageCamera.transform.position.ToString("F3") +
                          " ortho=" + stageCamera.orthographicSize.ToString("F3") + " poseZ=" + pose.Z.ToString("F3") + " vehicleRenderers=" + view.ActiveRendererCount +
                          " plume=" + view.Rig.OuterPlumeRenderer.enabled + " label=" + ProbeText("FlightZoneToggleButtonText") + " sameScene=" + sameScene + " stateOk=" + cabin);
                if (!cabin || !sameScene || Math.Abs(stageCamera.orthographicSize - rules.FlightZone.Camera.OrthographicSize) > 1e-3f || Math.Abs(stageCamera.transform.position.z - (rules.FlightZone.Origin.Z + rules.FlightZone.Camera.Z)) > 0.04f)
                {
                    FailFlightZone("Flight zone did not settle on its independent camera or vehicle presentation.");
                    return;
                }
                _flightEnteredAt = elapsed;
                _flightStableFrom = elapsed + 1.0f;
                _flightGraceUntil = elapsed + 1.0f;
                _flightCashAtEntry = _observed.Economy.Cash.ToDouble();
                _flightScienceAtEntry = _observed.Economy.Science;
                _flightSimAtEntry = _observed.ElapsedSeconds;
                _flightSavesAtEntry = runtime.SaveManager.SaveCount;
                _flightLaunchedAtEntry = _launched;
                _flightRevenueAtEntry = _stageRevenueEvents;
                _flightFrames = _flightMaxBatches = _flightMaxDrawCalls = _flightSteadyPeakBatches = _flightSteadyPeakDrawCalls = 0;
                _flightGcFrames = _flightGcBytes = _flightGcMax = 0;
                bool accepted = director.SetAltitudeKm(FlightAltitudesKm[0]);
                _flightAltitudeIndex = 0;
                _flightPhase = 4;
                _flightNextAt = elapsed + 1.25f;
                Debug.Log("[STARBASE-M3-T1] flight ledger entry sim=" + _flightSimAtEntry.ToString("F3") + " cash=" + _flightCashAtEntry.ToString("F2") +
                          " science=" + _flightScienceAtEntry.ToString("F2") + " saves=" + _flightSavesAtEntry + " launches=" + _launched + " stageEvents=" + _stageRevenueEvents +
                          " altitudeHookAccepted=" + accepted);
                return;
            }
            if (_flightPhase == 4)
            {
                if (elapsed < _flightNextAt) { return; }
                PresentationRules rules = runtime.Rules;
                double altitude = FlightAltitudesKm[_flightAltitudeIndex];
                double expected = ZoneCameraDirector.NormalizeAltitude(altitude, rules.FlightZone.AltitudeStopsKm);
                double normalized = director.AltitudeNormalized;
                double smoothed = director.SmoothedAltitudeNormalized;
                GameObject atmosphere = GameObject.Find("AtmosphereBackdrop");
                Renderer atmosphereRenderer = atmosphere != null ? atmosphere.GetComponent<Renderer>() : null;
                float shaderAltitude = atmosphereRenderer != null && atmosphereRenderer.sharedMaterial != null ? atmosphereRenderer.sharedMaterial.GetFloat("_AltitudeNormalized") : -1f;
                int batches;
                int drawCalls;
                RenderStats(out batches, out drawCalls);
                Debug.Log("[STARBASE-M3-T1] altitudeCapture km=" + altitude.ToString("F0", System.Globalization.CultureInfo.InvariantCulture) + " normalized=" + normalized.ToString("F4") +
                          " smoothed=" + smoothed.ToString("F4") + " shaderAltitude=" + shaderAltitude.ToString("F4") + " vehicleOffsetY=" + director.VehicleOffsetY.ToString("F4") +
                          " camera=" + stageCamera.transform.position.ToString("F4") + " ortho=" + stageCamera.orthographicSize.ToString("F3") +
                          " batches=" + batches + " drawCalls=" + drawCalls + " sim=" + _observed.ElapsedSeconds.ToString("F3") +
                          " cash=" + _observed.Economy.Cash.ToDouble().ToString("F2") + " capture=" + FlightCapturePaths[_flightAltitudeIndex]);
                if (Math.Abs(normalized - expected) > 1e-6 || Math.Abs(smoothed - expected) > 0.01 || atmosphereRenderer == null || atmosphereRenderer.sharedMaterial == null ||
                    atmosphereRenderer.sharedMaterial.shader.name != "Starbase/StageAtmosphere" || Math.Abs(shaderAltitude - smoothed) > 1e-4 || !atmosphereRenderer.enabled || view.ActiveRendererCount <= 0)
                {
                    FailFlightZone("Atmosphere material or altitude mapping did not match at " + altitude + " km.");
                    return;
                }
                _flightGraceUntil = elapsed + 0.65f;
                ScreenCapture.CaptureScreenshot(FlightCapturePaths[_flightAltitudeIndex], 2);
                _flightPhase = 5;
                _flightNextAt = elapsed + 0.85f;
                return;
            }
            if (_flightPhase == 5)
            {
                if (elapsed < _flightNextAt) { return; }
                if (_flightAltitudeIndex < FlightAltitudesKm.Length - 1)
                {
                    _flightAltitudeIndex++;
                    bool accepted = director.SetAltitudeKm(FlightAltitudesKm[_flightAltitudeIndex]);
                    Debug.Log("[STARBASE-M3-T1] altitudeHook km=" + FlightAltitudesKm[_flightAltitudeIndex].ToString("F0", System.Globalization.CultureInfo.InvariantCulture) + " accepted=" + accepted);
                    if (!accepted) { FailFlightZone("Live altitude hook rejected a configured sample."); return; }
                    _flightPhase = 4;
                    _flightNextAt = elapsed + 0.8f;
                    return;
                }
                _flightPhase = 6;
                return;
            }
            if (_flightPhase == 6)
            {
                double cashNow = _observed.Economy.Cash.ToDouble();
                if (!_flightMilestoneSent && elapsed >= _flightEnteredAt + 1.0f)
                {
                    _flightMilestoneSent = true;
                    _observed.ReportAltitude(1000.0);
                    _flightNextAt = elapsed + 2.3f;
                    Debug.Log("[STARBASE-M3-T1] inFlightProgress altitudeKm=1000 sent at sim=" + _observed.ElapsedSeconds.ToString("F3") + " cash=" + cashNow.ToString("F2"));
                    return;
                }
                if (!_flightMilestoneSent || elapsed < _flightNextAt) { return; }
                bool cashAdvanced = cashNow > _flightCashAtEntry;
                bool savesAdvanced = runtime.SaveManager.SaveCount > _flightSavesAtEntry;
                if (!cashAdvanced || !savesAdvanced)
                {
                    if (elapsed > _flightEnteredAt + 44f)
                    {
                        FailFlightZone("No in-flight ledger/save progress: cashAdvanced=" + cashAdvanced + " savesAdvanced=" + savesAdvanced + " elapsed=" + elapsed.ToString("F2"));
                    }
                    return;
                }
                string raw = PlayerPrefs.GetString(SaveKey, "");
                if (string.IsNullOrEmpty(raw)) { FailFlightZone("Flight progress did not reach the platform save store."); return; }
                SaveData stored;
                try { stored = SaveSerializer.Deserialize(raw); }
                catch (Exception exception) { FailFlightZone("Stored snapshot is unreadable: " + exception.Message); return; }
                double storedCash = BigDouble.FromComponents(stored.Economy.CashMantissa, stored.Economy.CashExponent).ToDouble();
                if (storedCash <= _flightCashAtEntry || !ContainsMilestone(_observed.Milestones.UnlockedMilestoneIds, "ms_leo"))
                {
                    if (elapsed <= _flightEnteredAt + 44f) { return; }
                    FailFlightZone("Snapshot did not include the new flight progress: oldCash=" + _flightCashAtEntry.ToString("F2") +
                                   " newCash=" + cashNow.ToString("F2") + " storedCash=" + storedCash.ToString("F2") +
                                   " saves=" + runtime.SaveManager.SaveCount + " leo=" + ContainsMilestone(_observed.Milestones.UnlockedMilestoneIds, "ms_leo"));
                    return;
                }
                Debug.Log("[STARBASE-M3-T1] inFlightLedger oldCash=" + _flightCashAtEntry.ToString("F2") + " newCash=" + cashNow.ToString("F2") +
                          " oldScience=" + _flightScienceAtEntry.ToString("F2") + " newScience=" + _observed.Economy.Science.ToString("F2") +
                          " oldSim=" + _flightSimAtEntry.ToString("F3") + " newSim=" + _observed.ElapsedSeconds.ToString("F3") +
                          " oldSaves=" + _flightSavesAtEntry + " newSaves=" + runtime.SaveManager.SaveCount + " storedCash=" + storedCash.ToString("F2") +
                          " lastSavedUnix=" + runtime.SaveManager.LastSavedUnixSec + " launchesDelta=" + (_launched - _flightLaunchedAtEntry) +
                          " revenueEventsDelta=" + (_stageRevenueEvents - _flightRevenueAtEntry) + " flightVisible=" + view.IsVisible + " simDelta=" + (_observed.ElapsedSeconds - _flightSimAtEntry).ToString("F3"));
                Button toggle = FindButton("FlightZoneToggleButton");
                bool raycastHit;
                bool accepted = TryPointerClick(toggle, out raycastHit);
                Debug.Log("[STARBASE-M3-T1] click=BASE accepted=" + accepted + " raycastHit=" + raycastHit + " target=" + director.TargetZone + " label=" + ProbeText("FlightZoneToggleButtonText"));
                if (!accepted || !raycastHit || director.TargetZone != StageZone.Base)
                {
                    FailFlightZone("Real pointer click did not request the base.");
                    return;
                }
                _flightPhase = 7;
                _flightNextAt = elapsed + 0.18f;
                return;
            }
            if (_flightPhase == 7)
            {
                if (elapsed < _flightNextAt) { return; }
                if (!director.IsAtBase) { return; }
                ZoneCameraPose pose = director.CurrentPose;
                PresentationCameraConfig b = runtime.Rules.Layout.Camera;
                string funds = ProbeText("FundsValue");
                bool returned = director.IsAtBase && runtime.World.IsStageVisible && !view.IsVisible && runtime.StageCamera.orthographicSize == (float)b.OrthographicSize &&
                                ProbeText("FlightZoneToggleButtonText") == "FLIGHT ZONE" && funds != "$0.00" &&
                                UnityEngine.SceneManagement.SceneManager.sceneCount == _flightInitialSceneCount &&
                                UnityEngine.SceneManagement.SceneManager.GetActiveScene().name == _flightInitialSceneName;
                Debug.Log("[STARBASE-M3-T1] returned base pose=" + pose.X.ToString("F3") + "," + pose.Y.ToString("F3") + "," + pose.Z.ToString("F3") + " ortho=" + pose.OrthographicSize.ToString("F3") +
                          " camera=" + stageCamera.transform.position.ToString("F3") + " baseVisible=" + runtime.World.IsStageVisible + " flightVisible=" + view.IsVisible +
                          " label=" + ProbeText("FlightZoneToggleButtonText") + " hudFunds=" + funds + " ledgerCash=" + _observed.Economy.Cash.ToDouble().ToString("F2") +
                          " sim=" + _observed.ElapsedSeconds.ToString("F3") + " stateOk=" + returned);
                if (!returned || Math.Abs(pose.X - b.X) > 1e-9 || Math.Abs(pose.Y - b.Y) > 1e-9 || Math.Abs(pose.Z - b.Z) > 1e-9 || Math.Abs(pose.OrthographicSize - b.OrthographicSize) > 1e-9)
                {
                    FailFlightZone("Base camera, HUD caption, funds readout or visibility did not realign after return.");
                    return;
                }
                ScreenCapture.CaptureScreenshot(FlightReturnCapturePath, 2);
                Debug.Log("[STARBASE-M3-T1] capture=" + FlightReturnCapturePath);
                _flightPhase = 8;
                _flightNextAt = elapsed + 0.9f;
                return;
            }
            if (_flightPhase == 8)
            {
                if (elapsed < _flightNextAt) { return; }
                double gcMean = _flightGcFrames > 0 ? (double)_flightGcBytes / _flightGcFrames : -1.0;
                Debug.Log("[STARBASE-M3-T1] complete direct=" + runtime.World.IsStageVisible + " flightVisible=" + view.IsVisible + " bases=" + _observed.Milestones.UnlockedCount +
                          " cash=" + _observed.Economy.Cash.ToDouble().ToString("F2") + " sim=" + _observed.ElapsedSeconds.ToString("F3") +
                          " saves=" + runtime.SaveManager.SaveCount + " launches=" + _launched + " revenueEvents=" + _stageRevenueEvents +
                          " flightSamples=" + _flightFrames + " peakBatches=" + _flightMaxBatches + " peakDrawCalls=" + _flightMaxDrawCalls +
                          " steadyPeakBatches=" + _flightSteadyPeakBatches + " steadyPeakDrawCalls=" + _flightSteadyPeakDrawCalls +
                          " flightGcFrames=" + _flightGcFrames + " flightGcMeanBytes=" + gcMean.ToString("F1") + " flightGcMaxBytes=" + _flightGcMax +
                          " loadedScenes=" + UnityEngine.SceneManagement.SceneManager.sceneCount + ".");
                _flightComplete = true;
                SessionState.SetBool(ActiveKey, false);
                EditorApplication.Exit(0);
            }
        }

        private static bool ContainsMilestone(IReadOnlyList<string> ids, string id)
        {
            for (int i = 0; i < ids.Count; i++) { if (ids[i] == id) { return true; } }
            return false;
        }

        private static void UpdateOfflineValidation(SpaceportRuntime runtime, string mode, float elapsed)
        {
            SaveManager manager = runtime.SaveManager;
            if (manager == null) { return; }
            if (_offlineBoundAt < 0f)
            {
                _offlineBoundAt = elapsed;
                _offlinePhaseAt = elapsed + 0.9f;
                OfflineEarningsOffer pending = manager.PendingOffer;
                string raw = PlayerPrefs.GetString(SaveKey, "");
                SaveData saved = raw.Length > 0 ? SaveSerializer.Deserialize(raw) : null;
                Debug.Log("[STARBASE-M2-T3] bound mode=" + mode + " started=" + manager.IsStarted + " loadError='" + manager.LastLoadError +
                          "' pendingId=" + (pending != null ? pending.OfferId : "none") + " awaySec=" +
                          (pending != null ? pending.AccruedSeconds.ToString("F1") : "0") + " base=" +
                          (pending != null ? pending.BaseCash.Format() : "0") + " rewarded=" +
                          (pending != null ? pending.RewardedCash.Format() : "0") + " cash=" + _observed.Economy.Cash.Format() +
                          " storedSavedAt=" + (saved != null ? saved.LastSavedUnixSec.ToString() : "none") + " storedLastClaimed='" +
                          (saved != null ? saved.Offline.LastClaimedOfferId : "") + "' saveCount=" + manager.SaveCount);
                return;
            }
            if (elapsed < _offlinePhaseAt) { return; }
            if (mode == "verify")
            {
                if (_offlinePhase != 0) { return; }
                _offlinePhase = 1;
                string raw = PlayerPrefs.GetString(SaveKey, "");
                SaveData saved = raw.Length > 0 ? SaveSerializer.Deserialize(raw) : null;
                GameObject verifyModal = GameObject.Find("OfflineEarningsModal");
                bool modalVisible = verifyModal != null && verifyModal.activeSelf;
                Debug.Log("[STARBASE-M2-T3] restart mode=verify pending=" + (manager.PendingOffer != null) + " modalVisible=" + modalVisible +
                          " loadError='" + manager.LastLoadError + "' cash=" + _observed.Economy.Cash.Format() + " storedLastClaimed='" +
                          (saved != null ? saved.Offline.LastClaimedOfferId : "") + "' storedPending=" + (saved != null && saved.Offline.Pending != null) +
                          " storedCash=" + (saved != null ? saved.Economy.CashMantissa.ToString("R") + "e" + saved.Economy.CashExponent : "none") +
                          " saveCount=" + manager.SaveCount + " capture=" + OfflineRestartCapturePath);
                ScreenCapture.CaptureScreenshot(OfflineRestartCapturePath, 2);
                return;
            }
            if (mode != "direct" && mode != "rewarded") { return; }
            if (_offlinePhase == 0)
            {
                _offlinePhase = 1;
                _offlinePhaseAt = elapsed + 0.35f;
                OfflineEarningsOffer offer = manager.PendingOffer;
                if (offer != null) { _offlineOfferId = offer.OfferId; }
                _offlineCashBefore = _observed.Economy.Cash.ToDouble();
                GameObject modal = GameObject.Find("OfflineEarningsModal");
                Button directButton = FindButton("OfflineDirectClaimButton");
                Button rewardedButton = FindButton("OfflineRewardedClaimButton");
                Debug.Log("[STARBASE-M2-T3] offer mode=" + mode + " modalVisible=" + (modal != null && modal.activeSelf) + " id=" + _offlineOfferId +
                          " duration='" + ProbeText("OfflineDurationValue") + "' base='" + ProbeText("OfflineBaseValue") +
                          "' rewarded='" + ProbeText("OfflineRewardedValue") + "' status='" + ProbeText("OfflineStatus") +
                          "' directLabel='" + ProbeText("OfflineDirectClaimButton") + "' rewardedLabel='" + ProbeText("OfflineRewardedClaimButton") +
                          "' directReady=" + (directButton != null && directButton.interactable) + " rewardedReady=" +
                          (rewardedButton != null && rewardedButton.interactable) + " cash=" + _observed.Economy.Cash.Format() +
                          " capture=" + OfflineOfferCapturePath);
                ScreenCapture.CaptureScreenshot(OfflineOfferCapturePath, 2);
                return;
            }
            if (_offlinePhase == 1)
            {
                _offlinePhase = 2;
                _offlinePhaseAt = elapsed + 0.4f;
                string buttonName = mode == "direct" ? "OfflineDirectClaimButton" : "OfflineRewardedClaimButton";
                Button button = FindButton(buttonName);
                bool raycastHit;
                bool dispatched = TryPointerClick(button, out raycastHit);
                OfflineEarningsSettlement settlement = manager.LastSettlement;
                bool hasSettlement = !string.IsNullOrEmpty(settlement.OfferId);
                string raw = PlayerPrefs.GetString(SaveKey, "");
                SaveData saved = raw.Length > 0 ? SaveSerializer.Deserialize(raw) : null;
                bool persisted = saved != null && saved.Offline.Pending == null && saved.Offline.LastClaimedOfferId == _offlineOfferId;
                Debug.Log("[STARBASE-M2-T3] claim mode=" + mode + " button=" + buttonName + " dispatched=" + dispatched + " raycastHit=" + raycastHit +
                          " offerId=" + _offlineOfferId + " settledId=" + (hasSettlement ? settlement.OfferId : "none") + " wasRewarded=" +
                          (hasSettlement && settlement.WasRewarded) + " payout=" + (hasSettlement ? settlement.Cash.Format() : "0") +
                          " cashBefore=" + _offlineCashBefore.ToString("R") + " cashAfter=" + _observed.Economy.Cash.Format() +
                          " pendingAfter=" + (manager.PendingOffer != null) + " state=" + manager.OfflineState + " saves=" + manager.SaveCount +
                          " persisted=" + persisted + " storedLastClaimed='" + (saved != null ? saved.Offline.LastClaimedOfferId : "") + "'");
                PlayerPrefs.Save();
                return;
            }
            if (_offlinePhase == 2)
            {
                _offlinePhase = 3;
                _offlinePhaseAt = elapsed + 0.25f;
                GameObject modal = GameObject.Find("OfflineEarningsModal");
                Debug.Log("[STARBASE-M2-T3] settled mode=" + mode + " modalVisible=" + (modal != null && modal.activeSelf) + " cash=" +
                          _observed.Economy.Cash.Format() + " saveCount=" + manager.SaveCount + " capture=" + OfflineSettledCapturePath);
                ScreenCapture.CaptureScreenshot(OfflineSettledCapturePath, 2);
                return;
            }
            if (_offlinePhase == 3)
            {
                _offlinePhase = 4;
                Debug.Log("[STARBASE-M2-T3] complete mode=" + mode + " offerId=" + _offlineOfferId + " pending=" + (manager.PendingOffer != null) +
                          " lastRewarded=" + (!string.IsNullOrEmpty(manager.LastSettlement.OfferId) && manager.LastSettlement.WasRewarded) + ".");
            }
        }

        private static string ProbeText(string objectName)
        {
            GameObject target = GameObject.Find(objectName);
            if (target == null) { return "<missing>"; }
            TextMeshProUGUI text = target.GetComponentInChildren<TextMeshProUGUI>(true);
            return text != null ? text.text : "<no-text>";
        }

        private static void TryUiUpgrades(float elapsed)
        {
            if (!_validationGranted)
            {
                // Validation-only budget; production still starts with the configured 1000 credits.
                _observed.Economy.Credit(BigDouble.FromLong(250000));
                _validationGranted = true;
                Debug.Log("[STARBASE-ASSEMBLER] validationBudgetGranted=250000 cash=" + _observed.Economy.Cash.ToDouble().ToString("F2"));
            }
            if (!_validationMilestones)
            {
                bool geo = _observed.UnlockMilestone("ms_geo");
                bool lunar = _observed.UnlockMilestone("ms_lunar");
                _validationMilestones = true;
                Debug.Log("[STARBASE-ASSEMBLER] validationMilestones ms_geo=" + geo + " ms_lunar=" + lunar);
            }
            if (_validationPhase == 0)
            {
                for (int i = 0; i < FacilityButtons.Length; i++)
                {
                    if (FacilityClicks[i] >= FacilityClickTargets[i]) { continue; }
                    Button button = FindButton(FacilityButtons[i]);
                    bool raycastHit;
                    if (!TryPointerClick(button, out raycastHit)) { continue; }
                    FacilityClicks[i]++;
                    Debug.Log("[STARBASE-ASSEMBLER] kind=facility elapsed=" + elapsed.ToString("F2") + " button=" + FacilityButtons[i] +
                              " click=" + FacilityClicks[i] + " raycastHit=" + raycastHit + " cash=" + _observed.Economy.Cash.ToDouble().ToString("F2"));
                }
                if (!_facilityDiagnosticLogged && elapsed >= 5.5f)
                {
                    _facilityDiagnosticLogged = true;
                    ScreenCapture.CaptureScreenshot(FacilityCapturePath, 2);
                    Button vabSlot = FindButton(FacilityButtons[2]);
                    Button padSlot = FindButton(FacilityButtons[5]);
                    Button recoverySlot = FindButton(FacilityButtons[8]);
                    Debug.Log("[STARBASE-FACILITY-DIAG] vabLevel=" + _observed.Vab.Level + " vabNext=" + (_observed.Vab.NextSlotUpgrade == null ? "none" : _observed.Vab.NextSlotUpgrade.RequiredFacilityLevel.ToString()) +
                              " button=" + (vabSlot == null ? "missing" : vabSlot.interactable.ToString()) + " padLevel=" + _observed.Launch.Level +
                              " padNext=" + (_observed.Launch.NextSlotUpgrade == null ? "none" : _observed.Launch.NextSlotUpgrade.RequiredFacilityLevel.ToString()) +
                              " button=" + (padSlot == null ? "missing" : padSlot.interactable.ToString()) + " recoveryLevel=" + _observed.Recovery.Level +
                              " recoveryNext=" + (_observed.Recovery.NextSlotUpgrade == null ? "none" : _observed.Recovery.NextSlotUpgrade.RequiredFacilityLevel.ToString()) +
                              " button=" + (recoverySlot == null ? "missing" : recoverySlot.interactable.ToString()));
                }
                if (FacilityClicksDone())
                {
                    _validationPhase = 1;
                    _phaseStartedAt = elapsed;
                }
                return;
            }
            if (_validationPhase == 1)
            {
                if (elapsed - _phaseStartedAt < 0.8f) { return; }
                ScreenCapture.CaptureScreenshot(FacilityCapturePath, 2);
                Debug.Log("[STARBASE-FACTORY] capture=" + FacilityCapturePath + " cash=" + _observed.Economy.Cash.ToDouble().ToString("F2") +
                          " vabSpeed=" + _observed.Vab.SpeedLevel + " vabBenefit=" + _observed.Vab.BenefitLevel + " vabSlots=" + _observed.Vab.Slots +
                          " padSpeed=" + _observed.Launch.SpeedLevel + " padBenefit=" + _observed.Launch.BenefitLevel + " padSlots=" + _observed.Launch.Slots +
                          " recoverySpeed=" + _observed.Recovery.SpeedLevel + " recoveryBenefit=" + _observed.Recovery.BenefitLevel + " recoverySlots=" + _observed.Recovery.Slots);
                _validationPhase = 2;
                _phaseStartedAt = elapsed;
                return;
            }
            if (!_assemblyTabClicked)
            {
                bool raycastHit;
                if (!TryPointerClick(FindButton("AssemblyTabButton"), out raycastHit)) { return; }
                _assemblyTabClicked = true;
                Debug.Log("[STARBASE-ASSEMBLER] kind=page elapsed=" + elapsed.ToString("F2") + " button=AssemblyTabButton raycastHit=" + raycastHit);
                return;
            }
            if (_modulesDoneAt < 0f)
            {
                for (int i = 0; i < ModuleButtons.Length; i++)
                {
                    if (ModuleClicks[i] >= ModuleClickTargets[i]) { continue; }
                    Button button = FindButton(ModuleButtons[i]);
                    RocketModuleKind kind = (RocketModuleKind)i;
                    double levelBefore = _observed.RocketModuleLevel(kind);
                    bool raycastHit;
                    if (!TryPointerClick(button, out raycastHit)) { continue; }
                    double levelAfter = _observed.RocketModuleLevel(kind);
                    if (levelAfter > levelBefore)
                    {
                        ModuleClicks[i]++;
                        Debug.Log("[STARBASE-ASSEMBLER] kind=module elapsed=" + elapsed.ToString("F2") + " button=" + ModuleButtons[i] +
                                  " level=" + levelBefore.ToString("F0") + "->" + levelAfter.ToString("F0") + " raycastHit=" + raycastHit +
                                  " cash=" + _observed.Economy.Cash.ToDouble().ToString("F2"));
                    }
                }
                if (ModuleClicksDone())
                {
                    _modulesDoneAt = elapsed;
                    _nextGenerationAt = elapsed + 0.9f;
                    Debug.Log("[STARBASE-ASSEMBLER] modulesComplete elapsed=" + elapsed.ToString("F2") +
                              " engine=" + _observed.RocketModuleLevel(RocketModuleKind.Engine) + " tank=" + _observed.RocketModuleLevel(RocketModuleKind.Tank) +
                              " fairing=" + _observed.RocketModuleLevel(RocketModuleKind.Fairing) + " aero=" + _observed.RocketModuleLevel(RocketModuleKind.Aerodynamics) +
                              " avionics=" + _observed.RocketModuleLevel(RocketModuleKind.Avionics));
                }
                return;
            }
            if (_pendingGenerationCapture != null)
            {
                if (elapsed < _pendingGenerationCaptureAt) { return; }
                ScreenCapture.CaptureScreenshot(_pendingGenerationCapture, 2);
                Debug.Log("[STARBASE-GENERATION] elapsed=" + elapsed.ToString("F2") + " renderedTier=" + _observed.ActiveRocket.Tier +
                          " displayName=" + _observed.ActiveRocket.DisplayName + " capture=" + _pendingGenerationCapture);
                _pendingGenerationCapture = null;
                _nextGenerationAt = elapsed + 0.95f;
                return;
            }
            if (_generationIndex >= GenerationButtons.Length || elapsed < _nextGenerationAt) { return; }
            // Screenshot each silhouette while a real pooled rocket is visible in the main scene.
            if (GameObject.Find("PooledRocket") == null) { return; }
            Button generation = FindButton(GenerationButtons[_generationIndex]);
            bool generationHit;
            if (!TryPointerClick(generation, out generationHit)) { return; }
            int wantedTier = _generationIndex + 1;
            if (_observed.ActiveRocket.Tier != wantedTier) { return; }
            string capture = wantedTier == 4 ? AssemblerCapturePath : "/tmp/starbase-m2-tier" + wantedTier + ".png";
            _pendingGenerationCapture = capture;
            _pendingGenerationCaptureAt = elapsed + 0.16f;
            Debug.Log("[STARBASE-GENERATION] elapsed=" + elapsed.ToString("F2") + " button=" + GenerationButtons[_generationIndex] +
                      " selectedTier=" + _observed.ActiveRocket.Tier + " displayName=" + _observed.ActiveRocket.DisplayName +
                      " raycastHit=" + generationHit);
            _generationIndex++;
        }

        private static Button FindButton(string name)
        {
            GameObject target = GameObject.Find(name);
            return target != null ? target.GetComponent<Button>() : null;
        }

        private static bool FacilityClicksDone()
        {
            for (int i = 0; i < FacilityClicks.Length; i++) { if (FacilityClicks[i] < FacilityClickTargets[i]) { return false; } }
            return true;
        }

        private static bool ModuleClicksDone()
        {
            for (int i = 0; i < ModuleClicks.Length; i++) { if (ModuleClicks[i] < ModuleClickTargets[i]) { return false; } }
            return true;
        }

        /// <summary>Validation-only click injection; uses GraphicRaycaster when the batch GameView exposes the point, otherwise the Button's own onClick handler.</summary>
        private static bool TryPointerClick(Button button, out bool raycastHit)
        {
            raycastHit = false;
            if (button == null || !button.interactable || EventSystem.current == null) { return false; }
            RectTransform rect = button.transform as RectTransform;
            if (rect == null) { return false; }
            Canvas canvas = button.GetComponentInParent<Canvas>();
            Camera camera = canvas != null && canvas.renderMode != RenderMode.ScreenSpaceOverlay ? canvas.worldCamera : null;
            Vector3 worldPoint = rect.TransformPoint(rect.rect.center);
            Vector2 screenPoint = RectTransformUtility.WorldToScreenPoint(camera, worldPoint);
            PointerEventData pointer = new PointerEventData(EventSystem.current);
            pointer.position = screenPoint;
            pointer.button = PointerEventData.InputButton.Left;
            UiHits.Clear();
            EventSystem.current.RaycastAll(pointer, UiHits);
            for (int i = 0; i < UiHits.Count; i++)
            {
                if (UiHits[i].gameObject == button.gameObject) { raycastHit = true; break; }
            }
            if (!raycastHit)
            {
                // In batchmode Screen is 642x1146 while the overlay Canvas stays 1080x1920.
                // GraphicRaycaster clips the third column at Screen.width; the real uGUI Button
                // still exposes the same onClick event that a device pointer would dispatch.
                button.onClick.Invoke();
                return true;
            }
            GameObject handler = ExecuteEvents.GetEventHandler<IPointerClickHandler>(button.gameObject);
            return handler != null && ExecuteEvents.Execute(handler, pointer, ExecuteEvents.pointerClickHandler);
        }

        private static void AccumulateProfiler(float elapsed)
        {
            if (_observed == null || elapsed - _boundAt < 3f) { return; }
            int frame = Time.frameCount;
            if (frame == _profiledFrame) { return; }
            _profiledFrame = frame;
            if (!_gcAllocRecorder.Valid)
            {
                _gcAllocRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Memory, "GC Allocated In Frame", 1);
                _mainThreadRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Internal, "Main Thread", 1);
                Debug.Log("[STARBASE-PROFILE] gcValid=" + _gcAllocRecorder.Valid + " mainThreadValid=" + _mainThreadRecorder.Valid);
            }
            long gc = _gcAllocRecorder.Valid ? _gcAllocRecorder.LastValue : -1;
            long cpu = _mainThreadRecorder.Valid ? _mainThreadRecorder.LastValue : -1;
            if (gc < 0 || cpu < 0) { return; }
            _steadyFrames++;
            _steadyGcBytes += gc;
            _steadyGcMax = Math.Max(_steadyGcMax, gc);
            _steadyCpuNs += cpu;
            _steadyCpuMax = Math.Max(_steadyCpuMax, cpu);
            _windowFrames++;
            _windowGcBytes += gc;
            _windowGcMax = Math.Max(_windowGcMax, gc);
            _windowCpuNs += cpu;
            _windowCpuMax = Math.Max(_windowCpuMax, cpu);
        }

        private static void LogWindow(string label)
        {
            long meanGc = _windowFrames > 0 ? _windowGcBytes / _windowFrames : -1;
            long meanCpu = _windowFrames > 0 ? _windowCpuNs / _windowFrames : -1;
            Debug.Log("[STARBASE-PROFILE] " + label + " frames=" + _windowFrames + " gcAllocBytes=" + _windowGcBytes +
                      " gcAllocMeanBytesPerFrame=" + meanGc + " gcAllocMaxBytes=" + _windowGcMax +
                      " mainThreadNs=" + _windowCpuNs + " mainThreadMeanNs=" + meanCpu + " mainThreadMaxNs=" + _windowCpuMax +
                      " steadyFrames=" + _steadyFrames + " steadyGcAllocBytes=" + _steadyGcBytes +
                      " steadyGcAllocMeanBytesPerFrame=" + (_steadyFrames > 0 ? _steadyGcBytes / _steadyFrames : -1));
        }

        private static void RenderStats(out int batches, out int drawCalls)
        {
            batches = -1;
            drawCalls = -1;
            if (!_batchesRecorder.Valid)
            {
                _batchesRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Batches Count", 15);
                _drawCallsRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Draw Calls Count", 15);
            }
            if (_batchesRecorder.Valid) { batches = (int)_batchesRecorder.LastValue; }
            if (_drawCallsRecorder.Valid) { drawCalls = (int)_drawCallsRecorder.LastValue; }
            if (batches >= 0 && drawCalls >= 0) { return; }
            Type stats = null;
            foreach (Assembly assembly in AppDomain.CurrentDomain.GetAssemblies())
            {
                stats = assembly.GetType("UnityEditor.UnityStats", false);
                if (stats != null) { break; }
            }
            if (stats == null) { return; }
            PropertyInfo batchesProperty = stats.GetProperty("batches", BindingFlags.Public | BindingFlags.Static);
            PropertyInfo callsProperty = stats.GetProperty("drawCalls", BindingFlags.Public | BindingFlags.Static);
            if (batchesProperty != null) { batches = Convert.ToInt32(batchesProperty.GetValue(null, null)); }
            if (callsProperty != null) { drawCalls = Convert.ToInt32(callsProperty.GetValue(null, null)); }
        }
    }
}
