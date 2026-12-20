using System;
using System.Collections.Generic;
using System.Reflection;
using Starbase.Data;
using Starbase.Data.Persistence;
using Starbase.Platform;
using Starbase.Presentation;
using Starbase.Presentation.HUD;
using Starbase.Presentation.Pooling;
using Starbase.Presentation.Runtime;
using Starbase.Presentation.Views;
using Starbase.Simulation.Pipeline;
using TMPro;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.Profiling;
using UnityEngine.UI;
using Unity.Profiling;

namespace Starbase.EditorTools
{
    /// <summary>Real uGUI play-mode certification, two crewed launches, deterministic LAS abort and v3 autosave.</summary>
    [InitializeOnLoad]
    public static class StarbaseCrewedProbe
    {
        private const string ActiveKey = "Starbase.CrewedProbe.Active";
        private const string StartedKey = "Starbase.CrewedProbe.Started";
        private const string ScenePath = "Assets/_Project/Scenes/00_Bootstrap.unity";
        private const string SaveKey = "starbase.progression.v1";
        private const double Epsilon = 1e-6;
        private static readonly List<RaycastResult> Hits = new List<RaycastResult>(16);
        private static readonly Dictionary<RocketInstance, double> RevenueTotals = new Dictionary<RocketInstance, double>();
        private static SpaceportRuntime _runtime;
        private static PipelineOrchestrator _sim;
        private static TelemetryHud _hud;
        private static AsynchronousBootstrap _bootstrap;
        private static EditorMockPlatformService _mock;
        private static ProbeEntropy _entropy;
        private static Button _humanTab;
        private static Button _assemblyTab;
        private static Button _researchPod;
        private static Button _researchTower;
        private static Button _modeToggle;
        private static Button[] _moduleButtons;
        private static TextMeshProUGUI _radioText;
        private static TextMeshProUGUI[] _gates;
        private static TextMeshProUGUI _feedback;
        private static TextMeshProUGUI _record;
        private static ProfilerRecorder _batchesRecorder;
        private static int _phase;
        private static bool _exiting;
        private static float _playAt;
        private static float _boundAt;
        private static float _nextAt;
        private static float _phaseAt;
        private static float _suppressMetricsUntil;
        private static float _steadyFrom;
        private static bool _measureSteady;
        private static int _steadySamples;
        private static int _steadyPeak;
        private static int _renderPeak;
        private static int _lastBatches = -1;
        private static int _saveCountAtStart;
        private static double _initialCash;
        private static double _initialScience;
        private static double _denialCash;
        private static double _denialScience;
        private static double _scienceAfterTower;
        private static double _abortCashBaseline;
        private static double _abortScienceBaseline;
        private static double _abortMinCash;
        private static double _cashAtEscape;
        private static double _scienceAtEscape;
        private static double _scienceAtCompletion;
        private static double _lastCargoRevenue;
        private static double _nominalRevenueSum;
        private static double _nominalMultiplier;
        private static double _nominalMissionValue;
        private static bool _nominalRevenueSeen;
        private static bool _trackAbortMinimum;
        private static bool _nominalValidated;
        private static RocketLaunchedEventArgs _nominalLaunch;
        private static RocketLaunchedEventArgs _abortLaunch;
        private static CrewedMissionCompletedEventArgs _completion;
        private static CrewEscapeTriggeredEventArgs _escape;
        private static int _missionCompleteEvents;
        private static int _escapeEvents;
        private static int _crewLaunchEvents;
        private static int _moduleClicks;
        private static long _randomCalls;
        private static float _escapeObservedAt;
        private static string _refusalVerdict = "";
        private static string _refusalFeedback = "";
        private static string _podDenial = "";
        private static string _nominalRadio = "";
        private static string _nominalHaptic = "";
        private static string _completionRadio = "";
        private static string _escapeRadio = "";
        private static string _escapeHaptic = "";
        private static string _finalRecord = "";
        private static string _finalVerdict = "";
        private static string _finalFeedback = "";
        private static string _popupLanding = "";
        private static long _raycastMisses;
        private static int _diagPhase = -1;
        private static float _lastDiagAt;

        private const int Boot = 0;
        private const int OpenHuman = 1;
        private const int CheckTab = 2;
        private const int RefusalShot = 3;
        private const int OpenAssembly = 4;
        private const int UpgradeAvionics = 5;
        private const int ReturnHuman = 6;
        private const int CheckReliability = 7;
        private const int ResearchPod = 8;
        private const int ResearchTower = 9;
        private const int Arm = 10;
        private const int CertifiedShot = 11;
        private const int WaitNominal = 12;
        private const int NominalShot = 13;
        private const int NominalComplete = 14;
        private const int WaitAbort = 15;
        private const int EscapeMid = 16;
        private const int EscapeLanding = 17;
        private const int LandingShot = 18;
        private const int WaitSaved = 19;
        private const int Steady = 20;
        private const int Done = 21;

        private sealed class ProbeEntropy : IRandomSource
        {
            public double Value = 0.5;
            public double NextUnit() { _randomCalls++; return Value; }
        }

        static StarbaseCrewedProbe()
        {
            EditorApplication.update -= Tick;
            EditorApplication.update += Tick;
        }

        [MenuItem("STARBASE/M4-T1 Validation/Human Rating, Crewed Launch And LAS Rescue (GUI)")]
        public static void Begin()
        {
            if (EditorApplication.isPlaying) { throw new InvalidOperationException("Exit Play Mode before starting the crewed probe."); }
            Time.timeScale = 1f;
            PlayerPrefs.DeleteKey(SaveKey);
            PlayerPrefs.Save();
            Reset();
            ConfigurePortraitGameView();
            SessionState.SetBool(ActiveKey, true);
            SessionState.SetBool(StartedKey, false);
            EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);
            EditorApplication.EnterPlaymode();
            Debug.Log("[STARBASE-M4T1] Queued GUI Play Mode validation: refusal, real research purchases, nominal crewed flight, forced LAS.");
        }

        private static void Reset()
        {
            _runtime = null; _sim = null; _hud = null; _bootstrap = null; _mock = null; _entropy = null;
            _humanTab = null; _assemblyTab = null; _researchPod = null; _researchTower = null; _modeToggle = null; _moduleButtons = null;
            _radioText = null; _gates = null; _feedback = null; _record = null; _phase = Boot; _exiting = false;
            _playAt = 0f; _boundAt = 0f; _nextAt = 0f; _phaseAt = 0f; _suppressMetricsUntil = 0f; _steadyFrom = 0f; _measureSteady = false;
            _steadySamples = 0; _steadyPeak = 0; _renderPeak = 0; _lastBatches = -1; _saveCountAtStart = 0;
            _initialCash = 0; _initialScience = 0; _denialCash = 0; _denialScience = 0; _scienceAfterTower = 0; _abortCashBaseline = 0; _abortScienceBaseline = 0; _abortMinCash = 0;
            _cashAtEscape = 0; _scienceAtEscape = 0; _scienceAtCompletion = 0; _lastCargoRevenue = 0; _nominalRevenueSum = 0; _nominalMultiplier = 0; _nominalMissionValue = 0;
            _nominalRevenueSeen = false; _trackAbortMinimum = false; _nominalValidated = false; _nominalLaunch = null; _abortLaunch = null; _completion = null; _escape = null;
            _missionCompleteEvents = 0; _escapeEvents = 0; _crewLaunchEvents = 0; _moduleClicks = 0; _randomCalls = 0; _escapeObservedAt = 0f; _raycastMisses = 0;
            _refusalVerdict = ""; _refusalFeedback = ""; _podDenial = ""; _nominalRadio = ""; _nominalHaptic = ""; _completionRadio = ""; _escapeRadio = ""; _escapeHaptic = ""; _finalRecord = ""; _finalVerdict = ""; _finalFeedback = ""; _popupLanding = "";
            RevenueTotals.Clear();
        }

        private static float Now { get { return (float)EditorApplication.timeSinceStartup; } }
        private static double Cash { get { return _sim.Economy.Cash.ToDouble(); } }

        private static void Tick()
        {
            if (!SessionState.GetBool(ActiveKey, false) || _exiting || !EditorApplication.isPlaying) { return; }
            try
            {
                if (!SessionState.GetBool(StartedKey, false))
                {
                    SessionState.SetBool(StartedKey, true);
                    _playAt = Now;
                    Debug.Log("[STARBASE-M4T1] Entered real GUI Play Mode.");
                }
                SpaceportSceneEntry entry = UnityEngine.Object.FindObjectOfType<SpaceportSceneEntry>();
                if (_runtime == null)
                {
                    _bootstrap = UnityEngine.Object.FindObjectOfType<AsynchronousBootstrap>();
                    if (_bootstrap != null && _bootstrap.RandomSource == null)
                    {
                        _entropy = new ProbeEntropy();
                        _bootstrap.RandomSource = _entropy;
                    }
                    SpaceportRuntime runtime = UnityEngine.Object.FindObjectOfType<SpaceportRuntime>();
                    if (entry != null && entry.BootFailed) { throw new InvalidOperationException("Bootstrap failed: " + entry.LastError); }
                    Require(Now - _playAt < 35f, "Bound runtime did not appear in 35s.");
                    if (runtime == null || !runtime.IsBound || entry == null || entry.Orchestrator == null) { return; }
                    Bind(runtime, entry.Orchestrator);
                }
                Sample();
                // Batch-mode GameView may not dispatch willRenderCanvases; drive the real scaler/layout pass explicitly.
                Canvas.ForceUpdateCanvases();
                Require(Now - _boundAt < 120f, "GUI probe exceeded its 120 second wall budget in phase " + _phase + ".");
                if (_diagPhase != (int)_phase || Now - _lastDiagAt >= 2f)
                {
                    _diagPhase = (int)_phase;
                    _lastDiagAt = Now;
                    Canvas diagCanvas = _humanTab.GetComponentInParent<Canvas>();
                    RectTransform diagRect = (RectTransform)_humanTab.transform;
                    Vector2 diagPoint = RectTransformUtility.WorldToScreenPoint(null, diagRect.TransformPoint(diagRect.rect.center));
                    Debug.Log("[STARBASE-M4T1] tick phase=" + _phase + " wall=" + (Now - _boundAt).ToString("F2") + " screen=" + Screen.width + "x" + Screen.height + " canvas=" + (diagCanvas != null ? diagCanvas.scaleFactor.ToString("F3") : "null") + " point=" + diagPoint + " cash=" + Cash.ToString("F1"));
                }
                switch (_phase)
                {
                    case OpenHuman: TickOpenHuman(); break;
                    case CheckTab: TickCheckTab(); break;
                    case RefusalShot: TickRefusalShot(); break;
                    case OpenAssembly: TickOpenAssembly(); break;
                    case UpgradeAvionics: TickUpgradeAvionics(); break;
                    case ReturnHuman: TickReturnHuman(); break;
                    case CheckReliability: TickCheckReliability(); break;
                    case ResearchPod: TickResearchPod(); break;
                    case ResearchTower: TickResearchTower(); break;
                    case Arm: TickArm(); break;
                    case CertifiedShot: TickCertifiedShot(); break;
                    case WaitNominal: TickWaitNominal(); break;
                    case NominalShot: TickNominalShot(); break;
                    case NominalComplete: TickNominalComplete(); break;
                    case WaitAbort: TickWaitAbort(); break;
                    case EscapeMid: TickEscapeMid(); break;
                    case EscapeLanding: TickEscapeLanding(); break;
                    case LandingShot: TickLandingShot(); break;
                    case WaitSaved: TickWaitSaved(); break;
                    case Steady: TickSteady(); break;
                }
            }
            catch (Exception error) { Fail(error.GetType().Name + ": " + error.Message + "\n" + error.StackTrace); }
        }

        private static T Read<T>(object owner, string name) where T : class
        {
            FieldInfo field = owner.GetType().GetField(name, BindingFlags.Instance | BindingFlags.NonPublic);
            Require(field != null, "Missing field " + owner.GetType().Name + "." + name + ".");
            T value = field.GetValue(owner) as T;
            Require(value != null, "Field " + name + " is not initialized.");
            return value;
        }

        private static void Bind(SpaceportRuntime runtime, PipelineOrchestrator simulation)
        {
            _runtime = runtime; _sim = simulation; _hud = runtime.Hud;
            Require(_bootstrap != null && ReferenceEquals(_bootstrap.RandomSource, _entropy), "Boot did not consume the injected deterministic entropy source.");
            Require(_hud != null && runtime.World != null && runtime.SaveManager != null, "Bound runtime is missing HUD, world or save manager.");
            _mock = Read<EditorMockPlatformService>(runtime, "_platform");
            _humanTab = Read<Button>(_hud, "_humanRatingTabButton");
            _assemblyTab = Read<Button>(_hud, "_assemblyTabButton");
            _researchPod = Read<Button>(_hud, "_researchCrewPodButton");
            _researchTower = Read<Button>(_hud, "_researchEscapeTowerButton");
            _modeToggle = Read<Button>(_hud, "_crewedModeToggleButton");
            _moduleButtons = Read<Button[]>(_hud, "_moduleButtons");
            _radioText = Read<TextMeshProUGUI>(_hud, "_crewRadioText");
            _gates = Read<TextMeshProUGUI[]>(_hud, "_crewGateValues");
            _feedback = Read<TextMeshProUGUI>(_hud, "_crewFeedbackValue");
            _record = Read<TextMeshProUGUI>(_hud, "_crewRecordValue");
            _initialCash = Cash; _initialScience = _sim.Economy.Science;
            _saveCountAtStart = runtime.SaveManager.SaveCount;
            Require(!_sim.HasCrewPod && !_sim.HasEscapeTower && !_sim.CrewedModeEnabled, "Fresh save must start without crewed certification or equipment.");
            Require(_sim.CrewedLaunches == 0 && _sim.CrewedSuccesses == 0 && _sim.CrewEscapeSuccesses == 0 && _sim.CrewedReputation == 0.0, "Fresh save must start with an empty crewed record.");
            Require(_sim.ZeroCasualties == 0 && _sim.CrewedCasualties == 0, "Zero-casualty ledger must initialize at zero.");
            Require(_sim.ActiveRocket.Tier == 2 && _sim.AvionicsLevel == 1 && _sim.EvaluateActiveRocketPerformance().Reliability < _sim.Rules.CrewedReliabilityThreshold, "Fresh runtime is not the expected uncertified T2 configuration.");
            _sim.OnRocketLaunched += OnLaunched;
            _sim.OnLaunchStageRevenue += OnRevenue;
            _sim.OnCrewEscapeTriggered += OnEscape;
            _sim.OnCrewedMissionCompleted += OnCompleted;
            _batchesRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Batches Count", 15);
            _boundAt = Now;
            Time.timeScale = 1f;
            _nextAt = Now + 0.65f;
            _phase = OpenHuman;
            Debug.Log("[STARBASE-M4T1] Bound fresh runtime cash=" + _initialCash.ToString("F2") + " science=" + _initialScience.ToString("F1") + " avionics=" + _sim.AvionicsLevel + " reliability=" + _sim.EvaluateActiveRocketPerformance().Reliability.ToString("F3"));
        }

        private static void Sample()
        {
            double cash = Cash;
            if (_trackAbortMinimum && cash < _abortMinCash) { _abortMinCash = cash; }
            if (_batchesRecorder.Valid && Now >= _suppressMetricsUntil)
            {
                int batches = (int)_batchesRecorder.LastValue;
                if (batches > 0)
                {
                    _lastBatches = batches;
                    if (batches > _renderPeak) { _renderPeak = batches; }
                }
            }
            if (_measureSteady && _batchesRecorder.Valid && Now >= _steadyFrom)
            {
                int batches = (int)_batchesRecorder.LastValue;
                if (batches > 0)
                {
                    _steadySamples++;
                    if (batches > _steadyPeak) { _steadyPeak = batches; }
                }
            }
        }

        private static void TickOpenHuman()
        {
            if (Now < _nextAt) { return; }
            Canvas canvas = _humanTab.GetComponentInParent<Canvas>();
            RectTransform rect = (RectTransform)_humanTab.transform;
            Vector2 projected = RectTransformUtility.WorldToScreenPoint(null, rect.TransformPoint(rect.rect.center));
            if (canvas == null || projected.x >= Screen.width || projected.y < 0f || projected.y >= Screen.height)
            {
                // The Editor renders the first GameView frames lazily in batch mode; wait for the real overlay projection.
                return;
            }
            bool hit;
            if (!TryPointerClick(_humanTab, out hit)) { return; }
            _nextAt = Now + 0.35f;
            _phase = CheckTab;
        }

        private static void TickCheckTab()
        {
            if (Now < _nextAt) { return; }
            GameObject page = Read<GameObject>(_hud, "_humanRatingPage");
            Require(page.activeInHierarchy, "HUMAN RATING tab did not open its page.");
            Require(_gates[0].text.Contains("T2 // CREW-RATED"), "Airframe gate is not green for generation T2: " + _gates[0].text);
            Require(_gates[1].text.Contains("81.5% // FAIL"), "Expected T2 reliability 81.5% to fail: " + _gates[1].text);
            Require(_gates[2].text.Contains("MISSING // FAIL") && _gates[3].text.Contains("MISSING // FAIL"), "Missing research must show failed pod and tower gates.");
            _denialCash = Cash; _denialScience = _sim.Economy.Science;
            bool hit;
            Require(TryPointerClick(_modeToggle, out hit) && hit, "CREWED MODE button did not receive a real raycaster hit.");
            Require(!_sim.CrewedModeEnabled, "Certification must reject an uncertified vehicle.");
            Require(_sim.EvaluateCrewedCertification(_sim.ActiveRocket) == CrewedCertificationFailure.ReliabilityBelowThreshold, "Rejection must identify reliability first.");
            _refusalVerdict = Read<TextMeshProUGUI>(_hud, "_crewVerdictValue").text;
            _refusalFeedback = _feedback.text;
            Require(_refusalVerdict.Contains("NOT CERTIFIED"), "Verdict band did not show rejection: " + _refusalVerdict);
            Require(_refusalFeedback.Contains("DENIED") && _refusalFeedback.Contains("RELIABILITY BELOW THRESHOLD"), "HUD did not explain reliability denial: " + _refusalFeedback);
            Require(Cash >= _denialCash && _sim.Economy.Science >= _denialScience, "A refused arming changed player funds.");
            Time.timeScale = 1f;
            _phaseAt = Now;
            _nextAt = Now + 0.25f;
            _phase = RefusalShot;
        }

        private static void TickRefusalShot()
        {
            if (Now < _nextAt) { return; }
            if (!_exiting && _phaseAt > 0f)
            {
                Capture("/tmp/starbase-m4t1-01-refused.png", "HUMAN RATING denies uncertified T2; real raycast click");
                _phaseAt = 0f; _nextAt = Now + 0.8f;
                return;
            }
            if (Now < _nextAt) { return; }
            _phase = OpenAssembly;
        }

        private static void TickOpenAssembly()
        {
            bool hit;
            if (!TryPointerClick(_assemblyTab, out hit)) { return; }
            _nextAt = Now + 0.2f;
            _phase = UpgradeAvionics;
        }

        private static void TickUpgradeAvionics()
        {
            if (Now < _nextAt) { return; }
            Time.timeScale = 1f;
            if (_sim.AvionicsLevel < 4)
            {
                double before = Cash;
                bool hit;
                if (!TryPointerClick(_moduleButtons[4], out hit)) { return; }
                Require(_sim.AvionicsLevel == _moduleClicks + 2, "Avionics click did not increase the actual module level.");
                _moduleClicks++;
                Require(Cash < before, "Avionics upgrade was not paid from the single ledger.");
                Debug.Log("[STARBASE-M4T1] Real ASSEMBLER click avionics=" + _sim.AvionicsLevel + " cashDelta=" + (Cash - before).ToString("F2"));
                _nextAt = Now + 0.16f;
                return;
            }
            Require(_moduleClicks == 3 && _sim.AvionicsLevel == 4, "Expected three paid avionics upgrades from level 1 to 4.");
            Require(_sim.EvaluateActiveRocketPerformance().Reliability >= _sim.Rules.CrewedReliabilityThreshold - Epsilon, "Avionics upgrades did not reach the reliability threshold.");
            _phase = ReturnHuman;
        }

        private static void TickReturnHuman()
        {
            bool hit;
            if (!TryPointerClick(_humanTab, out hit)) { return; }
            _nextAt = Now + 0.3f;
            _phase = CheckReliability;
        }

        private static void TickCheckReliability()
        {
            if (Now < _nextAt) { return; }
            Require(_gates[1].text.Contains("86.0% // PASS"), "HUD reliability gate did not turn green at 86.0%: " + _gates[1].text);
            Require(_gates[2].text.Contains("MISSING // FAIL") && _gates[3].text.Contains("MISSING // FAIL"), "Reliability alone must not grant crewed equipment.");
            bool hit;
            Require(TryPointerClick(_modeToggle, out hit) && hit, "Second arming attempt did not hit the toggle.");
            Require(!_sim.CrewedModeEnabled, "Reliability alone must not arm crewed mode.");
            _podDenial = _feedback.text;
            Require(_podDenial.Contains("DENIED") && _podDenial.Contains("CREW POD NOT INSTALLED"), "Next denial must identify missing Crew Pod: " + _podDenial);
            Debug.Log("[STARBASE-M4T1] Refused reliability-first=[" + _refusalFeedback + "] then pod=[" + _podDenial + "]");
            _phase = ResearchPod;
        }

        private static void TickResearchPod()
        {
            if (Now < _nextAt) { return; }
            if (!_sim.HasCrewPod)
            {
                if (Cash + Epsilon < 4500.0 || _sim.Economy.Science + Epsilon < 45.0) { Time.timeScale = 8f; return; }
                Time.timeScale = 1f;
                double cash = Cash; double science = _sim.Economy.Science;
                bool hit;
                if (!TryPointerClick(_researchPod, out hit)) { return; }
                Require(_sim.HasCrewPod, "Crew Pod click did not install the module.");
                Require(Math.Abs((Cash - cash) + 4500.0) < Epsilon && Math.Abs((_sim.Economy.Science - science) + 45.0) < 1e-6, "Crew Pod was not an atomic 4500 cash + 45 RP purchase.");
                Require(_gates[2].text.Contains("INSTALLED // PASS"), "HUD did not mark the installed Crew Pod green.");
                Debug.Log("[STARBASE-M4T1] Real research CrewPod cash=" + cash.ToString("F2") + "->" + Cash.ToString("F2") + " science=" + science.ToString("F1") + "->" + _sim.Economy.Science.ToString("F1"));
                _nextAt = Now + 0.22f;
                return;
            }
            Time.timeScale = 8f;
            _phase = ResearchTower;
        }

        private static void TickResearchTower()
        {
            if (Now < _nextAt) { return; }
            if (!_sim.HasEscapeTower)
            {
                if (Cash + Epsilon < 7500.0 || _sim.Economy.Science + Epsilon < 65.0) { Time.timeScale = 8f; return; }
                Time.timeScale = 1f;
                double cash = Cash; double science = _sim.Economy.Science;
                bool hit;
                if (!TryPointerClick(_researchTower, out hit)) { Time.timeScale = 8f; return; }
                Require(_sim.HasEscapeTower, "Escape Tower click did not install the module.");
                Require(Math.Abs((Cash - cash) + 7500.0) < Epsilon && Math.Abs((_sim.Economy.Science - science) + 65.0) < 1e-6, "Escape Tower was not an atomic 7500 cash + 65 RP purchase.");
                Require(_gates[3].text.Contains("INSTALLED // PASS"), "HUD did not mark the installed Escape Tower green.");
                _scienceAfterTower = _sim.Economy.Science;
                Debug.Log("[STARBASE-M4T1] Real research EscapeTower cash=" + cash.ToString("F2") + "->" + Cash.ToString("F2") + " science=" + science.ToString("F1") + "->" + _sim.Economy.Science.ToString("F1"));
                _nextAt = Now + 0.3f;
                return;
            }
            _phase = Arm;
        }

        private static void TickArm()
        {
            if (Now < _nextAt) { return; }
            Time.timeScale = 1f;
            double cash = Cash; double science = _sim.Economy.Science;
            bool hit;
            if (!TryPointerClick(_modeToggle, out hit)) { return; }
            Require(_sim.CrewedModeEnabled && _sim.IsCrewedActiveRocketCertified, "All four gates green did not allow real arming.");
            Require(Cash >= cash && _sim.Economy.Science >= science, "Enabling crewed mode charged an unexpected fee.");
            _nominalMultiplier = _sim.ActiveCrewedRevenueMultiplier;
            double expected = _sim.Rules.CrewedProgram.Revenue.MultiplierFor(2, _sim.EvaluateActiveRocketPerformance().Reliability);
            Require(Math.Abs(_nominalMultiplier - expected) < Epsilon && _nominalMultiplier >= 1.8 && _nominalMultiplier <= 3.5, "Active crewed revenue multiplier is outside the authored T2 band.");
            Require(_sim.CrewedSuccesses == 0 && _sim.CrewEscapeSuccesses == 0, "Arming mode must not fabricate flight achievements.");
            _phaseAt = Now;
            _nextAt = Now + 0.25f;
            _phase = CertifiedShot;
        }

        private static void TickCertifiedShot()
        {
            if (Now < _nextAt) { return; }
            if (!_exiting && _phaseAt > 0f)
            {
                _finalVerdict = Read<TextMeshProUGUI>(_hud, "_crewVerdictValue").text;
                _finalFeedback = _feedback.text;
                Require(_finalVerdict.Contains("CREW CERTIFIED") && _finalVerdict.Contains("CERTIFIED"), "Certified status band not refreshed: " + _finalVerdict);
                Require(_feedback.text.Contains("CREWED MODE ARMED"), "HUD did not report armed mode: " + _feedback.text);
                Require(_gates[0].text.Contains("CREW-RATED") && _gates[1].text.Contains("PASS") && _gates[2].text.Contains("INSTALLED // PASS") && _gates[3].text.Contains("INSTALLED // PASS"), "Four gate readouts are not all green before launch.");
                Capture("/tmp/starbase-m4t1-02-certified.png", "four gates green, real toggle armed CREWED MODE");
                _phaseAt = 0f; _nextAt = Now + 0.75f;
                return;
            }
            if (Now < _nextAt) { return; }
            Time.timeScale = 6f;
            _nextAt = Now + 40f;
            _phase = WaitNominal;
        }

        private static void TickWaitNominal()
        {
            if (_nominalLaunch == null)
            {
                Require(Now < _nextAt, "No nominal crewed launch arrived; launches=" + _sim.CrewedLaunches + " mode=" + _sim.CrewedModeEnabled);
                return;
            }
            Time.timeScale = 0.55f;
            RocketInstance rocket = _nominalLaunch.Rocket;
            Require(rocket.Crewed && rocket.CrewCount == 4 && !rocket.CrewedEscapeAborted, "Launched nominal rocket is not carrying the certified complement.");
            Require(_sim.CrewedLaunches == 1 && _sim.CrewedSuccesses == 0, "Launch counter must increment before success is settled.");
            Require(_hud.IsCrewRadioVisible, "Nominal radio banner was not shown for the crewed launch.");
            _nominalRadio = _radioText.text;
            Require(_nominalRadio.Contains("CREW DRAGON NOMINAL") && _nominalRadio.Contains("4 ABOARD"), "Nominal radio copy is missing: " + _nominalRadio);
            _nominalHaptic = _mock.LastHapticStyle.HasValue ? _mock.LastHapticStyle.Value.ToString() : "";
            Require(_mock.LastHapticStyle == HapticStyle.Medium, "Nominal launch did not trigger Medium haptic feedback: " + _nominalHaptic);
            Require(AnyCrewedRocketRig(), "Flying crewed rocket does not have the preallocated window ring and LAS tower active with cargo fairing hidden.");
            _phaseAt = Now;
            _nextAt = Now + 0.16f;
            _phase = NominalShot;
        }

        private static void TickNominalShot()
        {
            if (Now < _nextAt) { return; }
            if (!_exiting && _phaseAt > 0f)
            {
                Capture("/tmp/starbase-m4t1-03-crewed-nominal.png", "crewed ascent with window ring/LAS tower, +radio and Medium haptic");
                _phaseAt = 0f; _nextAt = Now + 0.7f;
                return;
            }
            if (Now < _nextAt) { return; }
            Time.timeScale = 4f;
            _nextAt = Now + 45f;
            _phase = NominalComplete;
        }

        private static void TickNominalComplete()
        {
            Require(Now < _nextAt, "Nominal crewed flight did not settle; launches=" + _sim.CrewedLaunches + " successes=" + _sim.CrewedSuccesses);
            if (_completion == null) { return; }
            Require(!_nominalValidated, "Nominal completion processed twice.");
            _nominalValidated = true;
            Require(_missionCompleteEvents == 1 && _completion.CrewedSuccessCount == 1, "Nominal success event/count mismatch.");
            Require(_completion.Rocket == _nominalLaunch.Rocket, "Completion belongs to a different rocket.");
            Require(Math.Abs(_completion.RevenueMultiplier - _nominalMultiplier) < 1e-9, "Settled crewed multiplier differs from the certified snapshot.");
            Require(Math.Abs(_completion.ReputationReward - 12.0) < Epsilon && Math.Abs(_completion.ScienceReward - 25.0) < Epsilon, "Success rewards differ from pipeline.json.");
            Require(Math.Abs(_scienceAtCompletion - (_scienceAfterTower + 25.0)) < 1e-6, "Success RP was not credited exactly once.");
            Require(Math.Abs(_nominalRevenueSum - _nominalMissionValue) <= Math.Max(1e-6, _nominalMissionValue * 1e-9), "Stage payouts do not sum to the crewed mission value.");
            Require(_lastCargoRevenue > 0.0, "No settled automatic cargo flight available as the revenue baseline.");
            double measuredRatio = _nominalRevenueSum / _lastCargoRevenue;
            Require(Math.Abs(measuredRatio - _nominalMultiplier) < 1e-5, "Paid crewed revenue / last cargo revenue " + measuredRatio.ToString("F6") + " differs from earned premium " + _nominalMultiplier.ToString("F6"));
            Require(_completionRadio.Contains("CREWED MISSION COMPLETE") && _completionRadio.Contains("CREW SAFE"), "Mission-complete radio copy missing: " + _completionRadio);
            _entropy.Value = 0.0;
            _abortCashBaseline = Cash; _abortMinCash = Cash; _abortScienceBaseline = _sim.Economy.Science;
            _trackAbortMinimum = true;
            Time.timeScale = 5f;
            _nextAt = Now + 40f;
            Debug.Log("[STARBASE-M4T1] Nominal settled: multiplier=" + _nominalMultiplier.ToString("F9") + " cargo=" + _lastCargoRevenue.ToString("F2") + " crewed=" + _nominalRevenueSum.ToString("F2") + " measuredRatio=" + measuredRatio.ToString("F6") + " rep=" + _sim.CrewedReputation.ToString("F1") + " science=" + _sim.Economy.Science.ToString("F1"));
            _phase = WaitAbort;
        }

        private static void TickWaitAbort()
        {
            if (_escape == null)
            {
                Require(Now < _nextAt, "No forced LAS event arrived; launches=" + _sim.CrewedLaunches + " randomCalls=" + _randomCalls);
                return;
            }
            Time.timeScale = 1f;
            Require(_escapeEvents == 1 && _missionCompleteEvents == 1, "Abort must emit only the LAS event and never a mission-completed event.");
            Require(_abortLaunch != null && _abortLaunch.Rocket.CrewedEscapeAborted, "Aborted rocket was not marked before launch notification.");
            Require(_sim.CrewedLaunches == 2 && _sim.CrewedSuccesses == 1 && _sim.CrewEscapeSuccesses == 1, "Crewed ledger totals are wrong after abort.");
            Require(_sim.ZeroCasualties == 0 && _sim.CrewedCasualties == 0, "Zero-casualty guarantee was violated.");
            Require(_escape.CrewSurvivors == 4 && _escape.CrewCasualties == 0 && _escape.ZeroCasualties && _escape.EscapeSuccessCount == 1, "LAS event does not certify four survivors and zero casualties.");
            Require(Math.Abs(_escape.FailureProbability - (1.0 - _escape.Reliability)) < 1e-12 && _escape.RandomDraw == 0.0 && _escape.RandomDraw < _escape.FailureProbability, "LAS event did not use the injected abnormal draw against 1-reliability.");
            Require(Math.Abs((_escape.InsurancePayout.ToDouble() / _nominalMissionValue) - 0.65) < 1e-9 && Math.Abs(_escape.ScienceReward - 25.0) < Epsilon, "LAS payout or safety telemetry differs from authored rules.");
            Require(_cashAtEscape + 1e-5 >= _abortCashBaseline + _escape.InsurancePayout.ToDouble(), "Abort did not add the 65% insurance credit without a debit.");
            Require(Math.Abs(_scienceAtEscape - (_abortScienceBaseline + 25.0)) < 1e-6, "LAS did not add exactly 25 safety-telemetry RP.");
            Require(_hud.IsCrewRadioVisible, "LAS abort radio banner is not visible.");
            _escapeRadio = _radioText.text;
            Require(_escapeRadio.Contains("LAS ABORT") && _escapeRadio.Contains("CREW SAFE") && _escapeRadio.Contains("ZERO CASUALTIES"), "LAS radio copy is missing: " + _escapeRadio);
            _escapeHaptic = _mock.LastHapticStyle.HasValue ? _mock.LastHapticStyle.Value.ToString() : "";
            Require(_mock.LastHapticStyle == HapticStyle.Heavy, "LAS abort did not trigger Heavy haptic feedback: " + _escapeHaptic);
            Require(_runtime.World.CrewEscapeDispatches == 1 && _runtime.World.ActiveCrewEscapeCount == 1, "Pooled escape capsule was not dispatched from the real event.");
            _escapeObservedAt = Now;
            _phase = EscapeMid;
        }

        private static void TickEscapeMid()
        {
            Time.timeScale = 1f;
            if (Now < _escapeObservedAt + 0.78f) { return; }
            Require(_runtime.World.CrewEscapeSafeLandings == 0 && _runtime.World.ActiveCrewEscapeCount == 1, "Pooled escape capsule should be mid-arc before touchdown.");
            Capture("/tmp/starbase-m4t1-04-las-escape.png", "LAS separation capsule mid-parabola with CREW SAFE radio and Heavy haptic");
            _phase = EscapeLanding;
        }

        private static void TickEscapeLanding()
        {
            Time.timeScale = 1f;
            Require(Now - _escapeObservedAt < 9f, "Pooled escape capsule did not reach safe landing.");
            if (_runtime.World.CrewEscapeSafeLandings < 1) { return; }
            Require(_runtime.World.CrewEscapeSafeLandings == 1 && _runtime.World.ActiveCrewEscapeCount == 0 && _runtime.World.CrewEscapeDispatches == 1, "LAS capsule was not safely released and recycled exactly once.");
            if (!_hud.IsCrewRadioVisible) { return; }
            _popupLanding = _radioText.text;
            if (!_popupLanding.Contains("CREW SAFE // SOFT LANDING")) { return; }
            Require(_sim.CrewedSuccesses == 1 && _sim.CrewEscapeSuccesses == 1 && _missionCompleteEvents == 1 && _escapeEvents == 1, "Landing presentation changed the crewed ledger.");
            Require(_sim.ZeroCasualties == 0 && _sim.CrewedCasualties == 0, "Crew was lost after LAS landing.");
            Capture("/tmp/starbase-m4t1-05-crew-safe-landing.png", "recycled escape capsule touchdown with CREW SAFE // SOFT LANDING");
            _phaseAt = Now;
            _phase = LandingShot;
        }

        private static void TickLandingShot()
        {
            if (Now < _phaseAt + 0.8f) { return; }
            _trackAbortMinimum = false;
            Require(_abortMinCash + 1e-5 >= _abortCashBaseline, "Cash dipped below its pre-abort baseline: baseline=" + _abortCashBaseline.ToString("F2") + " min=" + _abortMinCash.ToString("F2"));
            Require(Cash + 1e-5 >= _abortCashBaseline + _escape.InsurancePayout.ToDouble(), "Final ledger did not preserve both insurance and zero debit.");
            Time.timeScale = 1f;
            _phaseAt = Now;
            _phase = WaitSaved;
        }

        private static void TickWaitSaved()
        {
            Require(Now - _phaseAt < 8f, "Autosave did not settle; dirty=" + _runtime.SaveManager.IsDirty + " error=" + _runtime.SaveManager.LastSaveError);
            Require(string.IsNullOrEmpty(_runtime.SaveManager.LastSaveError), "SaveManager reported error: " + _runtime.SaveManager.LastSaveError);
            if (_runtime.SaveManager.IsDirty || _runtime.SaveManager.SaveCount <= _saveCountAtStart) { return; }
            SaveData saved = SaveSerializer.Deserialize(PlayerPrefs.GetString(SaveKey, ""));
            Require(saved != null && saved.SchemaVersion == 3 && saved.CrewedProgram != null, "Autosave is not a populated schema v3 snapshot.");
            SaveCrewedProgramData crew = saved.CrewedProgram;
            Require(crew.HasCrewPod && crew.HasEscapeTower && crew.CrewedModeEnabled, "Saved certification/equipment/armed mode is incomplete.");
            Require(crew.CrewedLaunches == 2 && crew.CrewedSuccesses == 1 && crew.EscapeSuccesses == 1 && Math.Abs(crew.Reputation - 12.0) < 1e-6, "Saved crewed counters or reputation are wrong.");
            Require(saved.LastSavedUnixSec >= 0, "Saved timestamp is invalid.");
            _finalRecord = _record.text;
            Require(_finalRecord.Contains("LAUNCHES 2") && _finalRecord.Contains("SUCCESS 1") && _finalRecord.Contains("LAS 1") && _finalRecord.Contains("CREW LOST 0") && _finalRecord.Contains("REP 12.0"), "HUD flight record did not update from the single ledger: " + _finalRecord);
            Require(_sim.ZeroCasualties == 0 && _sim.CrewedCasualties == 0 && _sim.CrewedModeEnabled && _sim.IsCrewedActiveRocketCertified, "Final live crewed state is inconsistent.");
            _measureSteady = true; _steadyFrom = Now + 0.9f; _steadyPeak = 0; _steadySamples = 0;
            _phaseAt = Now; _phase = Steady;
        }

        private static void TickSteady()
        {
            if (Now < _steadyFrom + 1.3f) { return; }
            Require(_runtime.SaveManager.IsStarted && !_runtime.SaveManager.IsDirty && string.IsNullOrEmpty(_runtime.SaveManager.LastSaveError), "Runtime is not cleanly autosaved at steady measurement.");
            Require(_steadySamples > 0 && _steadyPeak > 0 && _steadyPeak < 50, "Steady UI Batches reached the red line: peak=" + _steadyPeak + " samples=" + _steadySamples + " last=" + _lastBatches);
            SaveData persisted = ReadSaved();
            string summary = "[STARBASE-M4T1] COMPLETE: initialCash=" + _initialCash.ToString("F2") + " initialScience=" + _initialScience.ToString("F1") + " finalCash=" + Cash.ToString("F2") + " finalScience=" + _sim.Economy.Science.ToString("F1") +
                " avionicsClicks=" + _moduleClicks + " avionics=" + _sim.AvionicsLevel + " reliability=" + _sim.EvaluateActiveRocketPerformance().Reliability.ToString("F3") +
                " refusal=[" + _refusalFeedback + "] podDenial=[" + _podDenial + "] certified=[" + _finalVerdict + "] armed=[" + _finalFeedback + "]" +
                " nominalMultiplier=" + _nominalMultiplier.ToString("F9") + " cargoRevenue=" + _lastCargoRevenue.ToString("F2") + " crewedRevenue=" + _nominalRevenueSum.ToString("F2") + " ratio=" + (_nominalRevenueSum / _lastCargoRevenue).ToString("F6") +
                " nominalRadio=[" + _nominalRadio + "] haptic=" + _nominalHaptic + " completeRadio=[" + _completionRadio + "]" +
                " escapes=" + _escapeEvents + " ESCradio=[" + _escapeRadio + "] escapeHaptic=" + _escapeHaptic + " randomCalls=" + _randomCalls +
                " casualtyLedger=[zero:" + _sim.ZeroCasualties + ",lost:" + _sim.CrewedCasualties + ",survivors:" + _escape.CrewSurvivors + "]" +
                " insurance=" + _escape.InsurancePayout.ToDouble().ToString("F2") + " scienceReward=" + _escape.ScienceReward.ToString("F1") + " abortCashBaseline=" + _abortCashBaseline.ToString("F2") + " abortMinCash=" + _abortMinCash.ToString("F2") + " cashAtEscape=" + _cashAtEscape.ToString("F2") +
                " capsuleDispatches=" + _runtime.World.CrewEscapeDispatches + " safeLandings=" + _runtime.World.CrewEscapeSafeLandings + " active=" + _runtime.World.ActiveCrewEscapeCount + " landingPopup=[" + _popupLanding + "]" +
                " record=[" + _finalRecord + "] saves=" + _runtime.SaveManager.SaveCount + " dirty=" + _runtime.SaveManager.IsDirty + " stored=[schema:" + persisted.SchemaVersion + ",pod:" + persisted.CrewedProgram.HasCrewPod + ",tower:" + persisted.CrewedProgram.HasEscapeTower + ",mode:" + persisted.CrewedProgram.CrewedModeEnabled + ",launches:" + persisted.CrewedProgram.CrewedLaunches + ",success:" + persisted.CrewedProgram.CrewedSuccesses + ",escapes:" + persisted.CrewedProgram.EscapeSuccesses + ",rep:" + persisted.CrewedProgram.Reputation.ToString("F1") + "]" +
                " steadyBatchesPeak=" + _steadyPeak + " samples=" + _steadySamples + " renderPeak=" + _renderPeak + " raycastMisses=" + _raycastMisses;
            Debug.Log(summary);
            _phase = Done;
            Finish(0);
        }

        private static void OnLaunched(object sender, RocketLaunchedEventArgs e)
        {
            if (e == null || e.Rocket == null || !e.Rocket.Crewed) { return; }
            _crewLaunchEvents++;
            if (e.Rocket.CrewedEscapeAborted)
            {
                _abortLaunch = e;
            }
            else
            {
                _nominalLaunch = e;
                _nominalMissionValue = e.Rocket.BaseLaunchValue.ToDouble();
                Time.timeScale = 0.55f;
            }
        }

        private static void OnRevenue(object sender, LaunchStageRevenueEventArgs e)
        {
            double total;
            RevenueTotals.TryGetValue(e.Rocket, out total);
            total += e.Amount.ToDouble();
            RevenueTotals[e.Rocket] = total;
            if (!e.IsFinalStage) { return; }
            if (e.Rocket.Crewed)
            {
                if (!e.Rocket.CrewedEscapeAborted) { _nominalRevenueSum = total; _nominalRevenueSeen = true; }
            }
            else { _lastCargoRevenue = total; }
            RevenueTotals.Remove(e.Rocket);
        }

        private static void OnCompleted(object sender, CrewedMissionCompletedEventArgs e)
        {
            _completion = e; _missionCompleteEvents++;
            _scienceAtCompletion = _sim.Economy.Science;
            _completionRadio = _radioText.text;
        }

        private static void OnEscape(object sender, CrewEscapeTriggeredEventArgs e)
        {
            _escape = e; _escapeEvents++;
            _cashAtEscape = Cash; _scienceAtEscape = _sim.Economy.Science;
        }

        private static bool AnyCrewedRocketRig()
        {
            ObjectPool<PooledVehicleView> pool = Read<ObjectPool<PooledVehicleView>>(_runtime.World, "_rockets");
            for (int i = 0; i < pool.Capacity; i++)
            {
                if (!pool.IsInUse(i)) { continue; }
                PooledVehicleView view = pool.GetAt(i);
                RocketRig rig = view.Rig;
                if (rig == null) { continue; }
                if (rig.CrewPod.activeSelf && rig.CrewPortholeRing.activeSelf && rig.LaunchAbortTower.activeSelf && rig.LaunchAbortTip.activeSelf && !rig.FairingShell.activeSelf && !rig.FairingBand.activeSelf) { return true; }
            }
            return false;
        }

        private static SaveData ReadSaved()
        {
            string raw = PlayerPrefs.GetString(SaveKey, "");
            return string.IsNullOrEmpty(raw) ? null : SaveSerializer.Deserialize(raw);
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
            if (camera == null)
            {
                // Batch-mode's native window is narrower than the reference canvas. Use a genuine visible
                // portion of the control rather than sending a pointer outside the physical viewport.
                Vector2 a = RectTransformUtility.WorldToScreenPoint(null, rect.TransformPoint(new Vector3(rect.rect.xMin, rect.rect.yMin, 0f)));
                Vector2 b = RectTransformUtility.WorldToScreenPoint(null, rect.TransformPoint(new Vector3(rect.rect.xMax, rect.rect.yMax, 0f)));
                float minX = Mathf.Min(a.x, b.x), maxX = Mathf.Max(a.x, b.x), minY = Mathf.Min(a.y, b.y), maxY = Mathf.Max(a.y, b.y);
                float visibleMinX = Mathf.Max(minX + 4f, 4f), visibleMaxX = Mathf.Min(maxX - 4f, Screen.width - 4f);
                float visibleMinY = Mathf.Max(minY + 4f, 4f), visibleMaxY = Mathf.Min(maxY - 4f, Screen.height - 4f);
                float px = screenPoint.x < visibleMinX || screenPoint.x > visibleMaxX ? (visibleMinX + visibleMaxX) * 0.5f : screenPoint.x;
                float py = screenPoint.y < visibleMinY || screenPoint.y > visibleMaxY ? (visibleMinY + visibleMaxY) * 0.5f : screenPoint.y;
                float scale = canvas != null && canvas.scaleFactor > 0f ? canvas.scaleFactor : 1f;
                worldPoint.x += (px - screenPoint.x) / scale;
                worldPoint.y += (py - screenPoint.y) / scale;
                screenPoint = RectTransformUtility.WorldToScreenPoint(null, worldPoint);
            }
            PointerEventData pointer = new PointerEventData(EventSystem.current);
            pointer.position = screenPoint; pointer.button = PointerEventData.InputButton.Left; pointer.clickCount = 1;
            Hits.Clear();
            EventSystem.current.RaycastAll(pointer, Hits);
            for (int i = 0; i < Hits.Count; i++)
            {
                if (Hits[i].gameObject == target)
                {
                    pointer.pointerCurrentRaycast = Hits[i]; pointer.pointerPressRaycast = Hits[i];
                    return pointer;
                }
            }
            if (_raycastMisses < 24)
            {
                _raycastMisses++;
                string hitNames = "";
                for (int i = 0; i < Hits.Count; i++) { hitNames += Hits[i].gameObject.name + ";"; }
                GraphicRaycaster raycaster = canvas != null ? canvas.GetComponent<GraphicRaycaster>() : null;
                string canvasState = canvas != null ? " canvasEnabled=" + canvas.enabled + " canvasObject=" + canvas.gameObject.activeInHierarchy + " raycaster=" + (raycaster != null ? raycaster.enabled.ToString() : "null") + " canvasScale=" + canvas.scaleFactor + " canvasMode=" + canvas.renderMode + " canvasRoot=" + canvas.transform.root.name : " canvas=null";
                string eventState = EventSystem.current != null ? " eventSystem=" + EventSystem.current.name + " eventEnabled=" + EventSystem.current.enabled + " eventActive=" + EventSystem.current.gameObject.activeInHierarchy + " selection=" + (EventSystem.current.currentSelectedGameObject != null ? EventSystem.current.currentSelectedGameObject.name : "none") : " eventSystem=null";
                Debug.LogWarning("[STARBASE-M4T1] raycast miss " + role + ": screenPoint=" + screenPoint + " screen=" + Screen.width + "x" + Screen.height + " wall=" + (Now - _boundAt).ToString("F2") + " size=" + rect.rect.size + " active=" + target.activeInHierarchy + " interactable=" + (target.GetComponent<UnityEngine.UI.Button>() != null && target.GetComponent<UnityEngine.UI.Button>().interactable) + " hits=[" + hitNames + "]" + canvasState + eventState);
            }
            return null;
        }

        private static bool TryPointerClick(Button button, out bool raycastHit)
        {
            raycastHit = false;
            if (button == null || !button.interactable || !button.gameObject.activeInHierarchy || EventSystem.current == null) { return false; }
            PointerEventData pointer = RaycastAt(button.gameObject, button.name);
            if (pointer == null) { return false; }
            _raycastMisses = 0;
            raycastHit = true;
            GameObject handler = ExecuteEvents.GetEventHandler<IPointerClickHandler>(button.gameObject);
            return handler != null && ExecuteEvents.Execute(handler, pointer, ExecuteEvents.pointerClickHandler);
        }

        private static void Capture(string path, string label)
        {
            _suppressMetricsUntil = Now + 0.7f;
            ScreenCapture.CaptureScreenshot(path, 2);
            Debug.Log("[STARBASE-M4T1] capture requested: " + label + " -> " + path);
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
            Debug.LogError("[STARBASE-M4T1] FAIL phase=" + _phase + ": " + reason);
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
                Debug.Log("[STARBASE-M4T1] GameView portrait size selected: index=" + selected);
            }
            catch (Exception error) { Debug.LogWarning("[STARBASE-M4T1] Portrait GameView selection failed: " + error); }
        }
    }
}
