using System;
using System.Collections.Generic;
using System.Reflection;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Platform;
using Starbase.Presentation;
using Starbase.Presentation.HUD;
using Starbase.Presentation.Runtime;
using Starbase.Gameplay;
using Starbase.Simulation.Crew;
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Station;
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
    /// <summary>Real uGUI certification of orbital construction, berth bonuses, tri-resource offline rewards and v5 autosave.</summary>
    [InitializeOnLoad]
    public static class StarbaseOrbitalStationProbe
    {
        private const string SaveKey = "starbase.progression.v1";
        private const string ActiveKey = "StarbaseOrbitalStationProbe.Active";
        private const string StartedKey = "StarbaseOrbitalStationProbe.Started";
        private const string ScenePath = "Assets/_Project/Scenes/00_Bootstrap.unity";
        private static readonly List<RaycastResult> Hits = new List<RaycastResult>(24);

        private static SpaceportRuntime _runtime;
        private static PipelineOrchestrator _sim;
        private static TelemetryHud _hud;
        private static AsynchronousBootstrap _bootstrap;
        private static EditorMockPlatformService _mock;
        private static Button _stationTab, _crewTab, _post, _offlineDirect, _offlineRewarded;
        private static Button[] _modules, _primary;
        private static TextMeshProUGUI _summary, _crewText, _note, _feedback, _offlineBase, _offlineRewardedValue, _crewAction;
        private static TextMeshProUGUI _fundsHeader, _researchHeader;
        private static TextMeshProUGUI[] _moduleValues;
        private static ProfilerRecorder _batchesRecorder;
        private static int _phase, _stage, _steadySamples, _steadyPeak, _lastBatches = -1, _diagPhase = -1, _saveCountAtStart, _saveCountBeforeClaim;
        private static bool _exiting, _measureSteady, _concurrentDenied, _groundConflictDenied;
        private static float _playAt, _boundAt, _nextAt, _phaseAt, _steadyFrom, _lastDiagAt, _suppressMetricsUntil;
        private static double _initialCash, _initialScience, _coreCash, _coreScience, _solarCash, _solarScience, _labCash, _labScience, _dockCash, _dockScience, _fullRate, _baseRate, _repRate, _beforeOfflineCash, _beforeOfflineScience, _beforeOfflineRep, _offlineBasePreview, _offlineRewardPreview, _producedAtFull;
        private static string _offlineBaseText = "", _offlineRewardText = "", _offlineState = "", _lockedSummary = "", _deniedFeedback = "", _coreFeedback = "", _scientistId = "", _finalSummary = "", _savedSummary = "", _offlinePlacement = "";
        private static string _preClaimFunds = "", _preClaimResearch = "";
        private static OfflineEarningsSettlement _settlement;
        private static Func<bool> _assemblyGate;

        private const int Boot = 0, OpenStation = 1, LockedShot = 2, PrepareCrew = 3, OpenCrew = 4, RecruitScientist = 5, RecruitShot = 6, ReturnStation = 7, ReadyShot = 8,
            PostBeforeCore = 9, StartCore = 10, CoreShot = 11, WaitCore = 12, PostScientist = 13, CrewShot = 14, StartSolar = 15, DenySecond = 16, WaitSolar = 17,
            StartLab = 18, WaitLab = 19, StartDock = 20, DockShot = 21, WaitDock = 22, FullShot = 23, Offline = 24, OfflineShot = 25, ClaimReward = 26, ClaimShot = 27,
            Recall = 28, RecallCheck = 29, Repost = 30, RepostCheck = 31, WaitSaved = 32, FinalShot = 33, Steady = 34, Done = 35;

        static StarbaseOrbitalStationProbe() { EditorApplication.update -= Tick; EditorApplication.update += Tick; }

        [MenuItem("STARBASE/M4-T3 Validation/Orbital Station And Offline Rewards (GUI)")]
        public static void Begin()
        {
            if (EditorApplication.isPlaying) { throw new InvalidOperationException("Exit Play Mode before starting the orbital station probe."); }
            Time.timeScale = 1f; PlayerPrefs.DeleteKey(SaveKey); PlayerPrefs.Save();
            Reset(); ConfigurePortraitGameView();
            SessionState.SetBool(ActiveKey, true); SessionState.SetBool(StartedKey, false);
            EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single); EditorApplication.EnterPlaymode();
            Debug.Log("[STARBASE-M4T3] Queued real GUI validation: four modules, berth bonus, tri-resource offline claim and v5 autosave.");
        }

        private static float Now { get { return (float)EditorApplication.timeSinceStartup; } }
        private static double Cash { get { return _sim.Economy.Cash.ToDouble(); } }
        private static double Science { get { return _sim.Economy.Science; } }
        private static double Reputation { get { return _sim.Reputation; } }

        private static void Reset()
        {
            _runtime = null; _sim = null; _hud = null; _bootstrap = null; _mock = null; _stationTab = _crewTab = _post = _offlineDirect = _offlineRewarded = null; _modules = _primary = null;
            _summary = _crewText = _note = _feedback = _offlineBase = _offlineRewardedValue = _crewAction = null; _moduleValues = null;
            _fundsHeader = _researchHeader = null; _preClaimFunds = _preClaimResearch = "";
            _phase = Boot; _stage = 0; _steadySamples = _steadyPeak = 0; _lastBatches = -1; _diagPhase = -1; _saveCountAtStart = 0; _saveCountBeforeClaim = 0; _exiting = _measureSteady = _concurrentDenied = _groundConflictDenied = false;
            _playAt = _boundAt = _nextAt = _phaseAt = _steadyFrom = _lastDiagAt = _suppressMetricsUntil = 0f;
            _initialCash = _initialScience = _coreCash = _coreScience = _solarCash = _solarScience = _labCash = _labScience = _dockCash = _dockScience = _fullRate = _baseRate = _repRate = _beforeOfflineCash = _beforeOfflineScience = _beforeOfflineRep = _offlineBasePreview = _offlineRewardPreview = _producedAtFull = 0.0;
            _offlineBaseText = _offlineRewardText = _offlineState = _lockedSummary = _deniedFeedback = _coreFeedback = _scientistId = _finalSummary = _savedSummary = _offlinePlacement = ""; _settlement = default(OfflineEarningsSettlement);
        }

        private static void Tick()
        {
            if (!SessionState.GetBool(ActiveKey, false) || _exiting || !EditorApplication.isPlaying) { return; }
            try
            {
                if (!SessionState.GetBool(StartedKey, false)) { SessionState.SetBool(StartedKey, true); _playAt = Now; Debug.Log("[STARBASE-M4T3] GUI probe entered Play Mode."); }
                SpaceportSceneEntry entry = UnityEngine.Object.FindObjectOfType<SpaceportSceneEntry>();
                if (_runtime == null)
                {
                    _bootstrap = UnityEngine.Object.FindObjectOfType<AsynchronousBootstrap>();
                    SpaceportRuntime runtime = UnityEngine.Object.FindObjectOfType<SpaceportRuntime>();
                    if (entry != null && entry.BootFailed) { throw new InvalidOperationException("Bootstrap failed: " + entry.LastError); }
                    Require(Now - _playAt < 35f, "Bound runtime did not appear within 35 seconds.");
                    if (runtime == null || !runtime.IsBound || entry == null || entry.Orchestrator == null) { return; }
                    Bind(runtime, entry.Orchestrator);
                }
                SampleBatches(); Canvas.ForceUpdateCanvases();
                Require(Now - _boundAt < 260f, "GUI probe exceeded its 260 second wall budget in phase " + _phase + ".");
                if (_diagPhase != _phase || Now - _lastDiagAt >= 3f)
                {
                    _diagPhase = _phase; _lastDiagAt = Now;
                    Debug.Log("[STARBASE-M4T3] tick phase=" + _phase + " stage=" + _stage + " wall=" + (Now - _boundAt).ToString("F1") + " screen=" + Screen.width + "x" + Screen.height + " cash=" + Cash.ToString("F0") + " science=" + Science.ToString("F2") + " rep=" + Reputation.ToString("F2") + " modules=" + (_sim.Station != null ? _sim.Station.CompletedModuleCount.ToString() : "null"));
                }
                switch (_phase)
                {
                    case OpenStation: TickOpenStation(); break; case LockedShot: TickLockedShot(); break; case PrepareCrew: TickPrepareCrew(); break; case OpenCrew: TickOpenCrew(); break;
                    case RecruitScientist: TickRecruitScientist(); break; case RecruitShot: TickRecruitShot(); break; case ReturnStation: TickReturnStation(); break; case ReadyShot: TickReadyShot(); break;
                    case PostBeforeCore: TickPostBeforeCore(); break; case StartCore: TickStartCore(); break; case CoreShot: TickCoreShot(); break; case WaitCore: TickWaitCore(); break;
                    case PostScientist: TickPostScientist(); break; case CrewShot: TickCrewShot(); break; case StartSolar: TickStartSolar(); break; case DenySecond: TickDenySecond(); break;
                    case WaitSolar: TickWaitSolar(); break; case StartLab: TickStartLab(); break; case WaitLab: TickWaitLab(); break; case StartDock: TickStartDock(); break; case DockShot: TickDockShot(); break;
                    case WaitDock: TickWaitDock(); break; case FullShot: TickFullShot(); break; case Offline: TickOffline(); break; case OfflineShot: TickOfflineShot(); break;
                    case ClaimReward: TickClaimReward(); break; case ClaimShot: TickClaimShot(); break; case Recall: TickRecall(); break; case RecallCheck: TickRecallCheck(); break;
                    case Repost: TickRecallCheck(); break; case RepostCheck: TickRepostCheck(); break; case WaitSaved: TickWaitSaved(); break; case FinalShot: TickFinalShot(); break; case Steady: TickSteady(); break;
                }
            }
            catch (Exception error) { Fail(error.GetType().Name + ": " + error.Message + "\n" + error.StackTrace); }
        }

        private static T Read<T>(object owner, string name) where T : class
        {
            FieldInfo field = owner.GetType().GetField(name, BindingFlags.Instance | BindingFlags.NonPublic);
            Require(field != null, "Missing field " + owner.GetType().Name + "." + name + "."); T value = field.GetValue(owner) as T; Require(value != null, "Field " + name + " is not initialized."); return value;
        }

        private static void Bind(SpaceportRuntime runtime, PipelineOrchestrator simulation)
        {
            _runtime = runtime; _sim = simulation; _hud = runtime.Hud;
            Require(_hud != null && runtime.World != null && runtime.SaveManager != null && _sim.Station != null && _sim.Roster != null, "Bound runtime is missing HUD, save manager, station or roster.");
            _mock = Read<EditorMockPlatformService>(runtime, "_platform");
            _stationTab = Read<Button>(_hud, "_stationTabButton"); _crewTab = Read<Button>(_hud, "_crewTabButton"); _post = Read<Button>(_hud, "_stationPostButton");
            _modules = Read<Button[]>(_hud, "_stationModuleButtons"); _moduleValues = Read<TextMeshProUGUI[]>(_hud, "_stationModuleValues"); _primary = Read<Button[]>(_hud, "_officerPrimaryButtons");
            _summary = Read<TextMeshProUGUI>(_hud, "_stationSummaryValue"); _crewText = Read<TextMeshProUGUI>(_hud, "_stationCrewValue"); _note = Read<TextMeshProUGUI>(_hud, "_stationCrewNoteValue"); _feedback = Read<TextMeshProUGUI>(_hud, "_stationFeedbackValue"); _crewAction = Read<TextMeshProUGUI>(_hud, "_crewActionValue");
            _offlineBase = Read<TextMeshProUGUI>(_hud, "_offlineBaseValue"); _offlineRewardedValue = Read<TextMeshProUGUI>(_hud, "_offlineRewardedValue"); _offlineDirect = Read<Button>(_hud, "_offlineDirectButton"); _offlineRewarded = Read<Button>(_hud, "_offlineRewardedButton");
            _fundsHeader = Read<TextMeshProUGUI>(_hud, "_fundsValue"); _researchHeader = Read<TextMeshProUGUI>(_hud, "_scienceValue");
            _initialCash = Cash; _initialScience = Science; _saveCountAtStart = runtime.SaveManager.SaveCount;
            Require(_sim.Station.CompletedModuleCount == 0 && _sim.Station.StationedCount == 0 && _sim.Station.Modules.Count == 4, "Fresh orbital station must contain four unbuilt modules.");
            Require(_sim.Roster.StationedCount == 0 && _sim.Roster.RecruitedCount == 0 && _sim.Station.StationedScientistCount == 0, "Fresh roster must start without crew.");
            _assemblyGate = _sim.Vab.CanStartAssembly;
            _batchesRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Batches Count", 15);
            _boundAt = Now; Time.timeScale = 1f; _nextAt = Now + 0.8f; _phase = OpenStation;
            Debug.Log("[STARBASE-M4T3] Bound fresh v5 runtime cash=" + _initialCash.ToString("F0") + " science=" + _initialScience.ToString("F1") + " modules=" + _sim.Station.Modules.Count + " locked=" + (!_sim.Station.IsUnlocked));
        }

        private static void Later(int phase, float delay = 0.25f) { _phase = phase; _nextAt = Now + delay; }

        private static void TickOpenStation()
        {
            if (Now < _nextAt) { return; }
            bool hit; Require(TryPointerClick(_stationTab, out hit), "STATION tab was not clickable through GraphicRaycaster.");
            Later(LockedShot, 0.5f);
        }

        private static void TickLockedShot()
        {
            if (Now < _nextAt) { return; }
            _lockedSummary = _summary.text; Require(_lockedSummary.Contains("SCI +0.000 RP/MIN") && _lockedSummary.Contains("REP +0.000 REP/MIN"), "Locked station yield must be zero: " + _lockedSummary);
            Require(!_modules[0].interactable && !_modules[1].interactable && !_modules[2].interactable && !_modules[3].interactable && !_post.interactable, "Locked station exposed an actionable control: modules=" + _modules[0].interactable + "," + _modules[1].interactable + "," + _modules[2].interactable + "," + _modules[3].interactable + " post=" + _post.interactable);
            Require(_moduleValues[0].text.Contains("LOCKED") && _crewText.text.Contains("STATIONED 0/0"), "Locked station HUD does not expose locks and capacity: " + _moduleValues[0].text + " | " + _crewText.text);
            Capture("/tmp/starbase-m4t3-01-station-locked.png", "fresh locked orbital station"); Later(PrepareCrew, 0.55f);
        }

        private static void TickPrepareCrew()
        {
            if (Now < _nextAt) { return; }
            // Progression fixture only: equip the T2 crewed program so the real recruitment button can hire a scientist.
            _sim.Economy.Credit(BigDouble.FromLong(4000000)); _sim.Economy.CreditScience(800.0);
            Require(_sim.UnlockMilestone("ms_leo"), "Fixture could not unlock LEO."); Require(_sim.UnlockMilestone("ms_station"), "Fixture could not unlock the orbital station.");
            Require(_sim.TryUnlockCrewedModule(CrewedModuleKind.CrewPod) == CrewedModulePurchaseResult.Purchased, "Fixture could not install crew pod."); Require(_sim.TryUnlockCrewedModule(CrewedModuleKind.EscapeTower) == CrewedModulePurchaseResult.Purchased, "Fixture could not install escape tower.");
            while (_sim.EvaluateActiveRocketPerformance().Reliability < _sim.Rules.CrewedReliabilityThreshold) { Require(_sim.TryUpgradeRocketModule(RocketModuleKind.Avionics), "Fixture could not upgrade avionics to certification."); }
            Require(_sim.IsCrewedActiveRocketCertified, "T2 did not certify after fixture equipment and avionics upgrades.");
            bool hit; Require(TryPointerClick(_crewTab, out hit), "CREW tab was not clickable."); Later(OpenCrew, 0.4f);
        }

        private static void TickOpenCrew()
        {
            if (Now < _nextAt) { return; }
            AstronautRecord scientist = null; for (int i = 0; i < _sim.Roster.Records.Count; i++) { if (_sim.Roster.Records[i].Role == AstronautRole.PayloadScientist) { scientist = _sim.Roster.Records[i]; _scientistId = scientist.Id; break; } }
            Require(scientist != null && _primary[2].interactable && _primary[2].gameObject.activeInHierarchy, "Payload Scientist recruitment is not offered.");
            Later(RecruitScientist, 0.2f);
        }

        private static void TickRecruitScientist()
        {
            if (Now < _nextAt) { return; }
            AstronautRecord scientist = _sim.Roster.Find(_scientistId);
            double cash = Cash, science = Science; bool clicked; Require(TryPointerClick(_primary[2], out clicked) && scientist.IsRecruited, "Scientist RECRUIT click failed.");
            Require(Math.Abs(Cash - (cash - scientist.Config.RecruitCostFunds.ToDouble())) < 0.02 && Math.Abs(Science - science) < 1e-6, "Scientist recruitment did not debit exactly funds only.");
            Require(_sim.Station.StationedScientistCount == 0 && !scientist.IsStationed, "Recruitment must not post the scientist to the station.");
            Later(RecruitShot, 0.4f);
        }

        private static void TickRecruitShot()
        {
            if (Now < _nextAt) { return; }
            Require(_crewAction.text.Contains("ROSTER UPDATED"), "Crew action feedback missing after recruitment: " + _crewAction.text);
            Capture("/tmp/starbase-m4t3-02-scientist-recruited.png", "scientist hired through real CREW button"); Later(ReturnStation, 0.5f);
        }

        private static void TickReturnStation()
        {
            if (Now < _nextAt) { return; }
            bool hit; Require(TryPointerClick(_stationTab, out hit), "STATION tab was not clickable after recruitment."); Later(ReadyShot, 0.4f);
        }

        private static void TickReadyShot()
        {
            if (Now < _nextAt) { return; }
            Require(_sim.Station.IsUnlocked && _sim.Station.CompletedModuleCount == 0, "Station milestone did not unlock construction.");
            Require(_modules[0].interactable && _modules[0].gameObject.activeInHierarchy && !_modules[1].interactable && _post.interactable, "Station-ready controls wrong: core=" + _modules[0].interactable + " solar=" + _modules[1].interactable + " post=" + _post.interactable);
            Require(_moduleValues[0].text.Contains("READY TO BUILD") && _moduleValues[1].text.Contains("LOCKED"), "Station-ready module copy wrong: " + _moduleValues[0].text + " | " + _moduleValues[1].text);
            Require(_post.GetComponentInChildren<TextMeshProUGUI>().text.Contains("POST SCIENTIST"), "Unposted scientist button label wrong.");
            Capture("/tmp/starbase-m4t3-03-station-ready.png", "station unlocked, core available, others gated"); Later(PostBeforeCore, 0.5f);
        }

        private static void TickPostBeforeCore()
        {
            if (Now < _nextAt) { return; }
            if (_stage == 0) { bool hit; Require(TryPointerClick(_post, out hit), "POST SCIENTIST was not clickable."); Require(_sim.Station.StationedCount == 0 && !_sim.Roster.Find(_scientistId).IsStationed, "Scientist was posted without a pressurised core."); _stage = 1; _nextAt = Now + 0.2f; return; }
            Require(_feedback.text.Contains("UNPRESSURISED"), "Posting before core did not surface denial: " + _feedback.text);
            Require(_modules[0].interactable, "Core BUILD became unavailable after denied crew action."); _stage = 0; Later(StartCore, 0.3f);
        }

        private static void TickStartCore()
        {
            if (Now < _nextAt) { return; }
            _coreCash = Cash; _coreScience = Science; bool hit; Require(TryPointerClick(_modules[0], out hit) && _sim.Station.Modules[0].Status == OrbitalStationModuleStatus.UnderConstruction, "Core BUILD click did not start construction.");
            OrbitalStationModuleConfig c = _sim.Station.Modules[0].Config; Require(Math.Abs((_coreCash - Cash) - c.CashCost.ToDouble()) < 0.02 && Math.Abs((_coreScience - Science) - c.ScienceCost) < 1e-5, "Core did not atomically debit configured cash and science.");
            Require(_sim.Station.ActiveConstructionKind == 0 && _sim.Station.UnderConstructionCount == 1 && _sim.Station.CompletedModuleCount == 0, "Core construction state is wrong."); Time.timeScale = 8f; Later(CoreShot, 0.18f);
        }

        private static void TickCoreShot()
        {
            if (Now < _nextAt) { return; }
            _coreFeedback = _feedback.text; Require(_coreFeedback.Contains("CONSTRUCTION STARTED"), "Core build feedback missing: " + _coreFeedback);
            Require(_moduleValues[0].text.Contains("BUILDING") && _moduleValues[1].text.Contains("LOCKED"), "Core build HUD does not show progress and gated dependants.");
            Capture("/tmp/starbase-m4t3-04-core-building.png", "core under construction with progress"); Later(WaitCore, 0.5f);
        }

        private static void TickWaitCore()
        {
            if (Now < _nextAt) { return; }
            if (!_sim.Station.Modules[0].IsOperational) { Require(Now - _phaseAt < 50f || _phaseAt == 0f, "Core did not complete at accelerated simulation time."); if (_phaseAt == 0f) { _phaseAt = Now; } return; }
            _phaseAt = 0f; Require(_sim.Station.CompletedModuleCount == 1 && _sim.Station.Modules[1].Status == OrbitalStationModuleStatus.Available && _sim.Station.Modules[2].Status == OrbitalStationModuleStatus.Available, "Core completion did not unlock solar and lab.");
            Require(_sim.Station.Module(OrbitalStationModuleKind.CoreModule).DeliveredLaunches == 3, "Core hardware delivery count is not three.");
            Time.timeScale = 1f; Later(PostScientist, 0.25f);
        }

        private static void TickPostScientist()
        {
            if (Now < _nextAt) { return; }
            bool hit; Require(TryPointerClick(_post, out hit), "POST SCIENTIST was not clickable after core came online.");
            Require(_sim.Station.StationedCount == 1 && _sim.Station.StationedScientistCount == 1 && _sim.Roster.Find(_scientistId).IsStationed && !_sim.Roster.Find(_scientistId).IsAssigned, "Station berth did not assign the scientist exclusively to station duty.");
            _baseRate = _sim.Station.BaseSciencePerMinute; Require(_baseRate > 0.0 && _sim.Station.StationedScientistBonusPercent == _sim.Station.Rules.ScienceBonusPerStationedScientistPercent, "Stationed scientist bonus is not the configured per-officer bonus.");
            Require(Math.Abs(_sim.Station.SciencePerMinute - _baseRate * (1.0 + _sim.Station.StationedScientistBonusPercent * 0.01)) < 1e-9, "Stationed scientist bonus missing from live science yield.");
            Later(CrewShot, 0.35f);
        }

        private static void TickCrewShot()
        {
            if (Now < _nextAt) { return; }
            if (_stage == 0) { _sim.Vab.CanStartAssembly = () => false; _stage = 1; _nextAt = Now + 2.4f; return; }
            Require(_crewText.text.Contains("STATIONED 1/2") && _crewText.text.Contains("SCIENTISTS 1") && _crewText.text.Contains("CREW SCIENCE +15.0%"), "Station crew HUD does not expose berth and science bonus: " + _crewText.text);
            Require(_post.GetComponentInChildren<TextMeshProUGUI>().text.Contains("RECALL SCIENTIST"), "Station button did not switch to recall.");
            Capture("/tmp/starbase-m4t3-05-core-online-scientist-posted.png", "core online, scientist posted, +15% station science");
            _sim.Vab.CanStartAssembly = _assemblyGate; _stage = 0; Later(StartSolar, 0.5f);
        }

        private static void TickStartSolar()
        {
            if (Now < _nextAt) { return; }
            _solarCash = Cash; _solarScience = Science; bool hit; Require(TryPointerClick(_modules[1], out hit) && _sim.Station.Modules[1].Status == OrbitalStationModuleStatus.UnderConstruction, "Solar BUILD click did not start construction.");
            OrbitalStationModuleConfig c = _sim.Station.Modules[1].Config; Require(Math.Abs((_solarCash - Cash) - c.CashCost.ToDouble()) < 0.02 && Math.Abs((_solarScience - Science) - c.ScienceCost) < 1e-5, "Solar did not debit configured cash and science.");
            Time.timeScale = 8f; Later(DenySecond, 0.16f);
        }

        private static void TickDenySecond()
        {
            if (Now < _nextAt) { return; }
            Require(_modules[2].interactable && _modules[2].gameObject.activeInHierarchy, "Lab should remain visibly offered while solar is building, allowing the server guard to be exercised.");
            double cash = Cash, science = Science; bool hit; Require(TryPointerClick(_modules[2], out hit), "Lab pointer click was not dispatched while solar was building.");
            Require(_sim.Station.ActiveConstructionKind == 1 && _sim.Station.UnderConstructionCount == 1 && _sim.Station.Modules[2].Status == OrbitalStationModuleStatus.Available, "Second module started during active solar construction.");
            Require(Math.Abs(Cash - cash) < 0.02 && Math.Abs(Science - science) < 1e-6, "Denied second build still charged resources.");
            _stage = 1; _phase = WaitSolar; _nextAt = Now + 0.2f;
        }

        private static void TickWaitSolar()
        {
            if (Now < _nextAt) { return; }
            if (_stage == 1) { _concurrentDenied = _feedback.text.Contains("ONE BUILD CREW ONLY"); Require(_concurrentDenied, "Concurrent build denial was not surfaced: " + _feedback.text); _stage = 0; }
            if (!_sim.Station.Modules[1].IsOperational) { Require(Now - _phaseAt < 55f, "Solar did not complete at accelerated time."); if (_phaseAt == 0f) { _phaseAt = Now; } return; }
            _phaseAt = 0f; Require(_sim.Station.CompletedModuleCount == 2 && _sim.Station.Modules[2].Status == OrbitalStationModuleStatus.Available, "Solar completion did not make lab available."); Later(StartLab, 0.25f);
        }

        private static void TickStartLab()
        {
            if (Now < _nextAt) { return; }
            _labCash = Cash; _labScience = Science; bool hit; Require(TryPointerClick(_modules[2], out hit) && _sim.Station.Modules[2].Status == OrbitalStationModuleStatus.UnderConstruction, "Lab BUILD click did not start construction.");
            OrbitalStationModuleConfig c = _sim.Station.Modules[2].Config; Require(Math.Abs((_labCash - Cash) - c.CashCost.ToDouble()) < 0.02 && Math.Abs((_labScience - Science) - c.ScienceCost) < 1e-5, "Lab did not debit configured cash and science."); Later(WaitLab, 0.3f);
        }

        private static void TickWaitLab()
        {
            if (Now < _nextAt) { return; }
            if (!_sim.Station.Modules[2].IsOperational) { Require(Now - _phaseAt < 60f, "Lab did not complete at accelerated time."); if (_phaseAt == 0f) { _phaseAt = Now; } return; }
            _phaseAt = 0f; Require(_sim.Station.CompletedModuleCount == 3 && _sim.Station.Modules[3].Status == OrbitalStationModuleStatus.Available && _sim.Station.Module(OrbitalStationModuleKind.ScienceLab).DeliveredLaunches == 6, "Lab completion did not unlock dock or hardware count is wrong."); Later(StartDock, 0.25f);
        }

        private static void TickStartDock()
        {
            if (Now < _nextAt) { return; }
            _dockCash = Cash; _dockScience = Science; bool hit; Require(TryPointerClick(_modules[3], out hit) && _sim.Station.Modules[3].Status == OrbitalStationModuleStatus.UnderConstruction, "Dock BUILD click did not start construction.");
            OrbitalStationModuleConfig c = _sim.Station.Modules[3].Config; Require(Math.Abs((_dockCash - Cash) - c.CashCost.ToDouble()) < 0.02 && Math.Abs((_dockScience - Science) - c.ScienceCost) < 1e-5, "Dock did not debit configured cash and science."); Later(DockShot, 0.18f);
        }

        private static void TickDockShot()
        {
            if (Now < _nextAt) { return; }
            Require(_sim.Station.CompletedModuleCount == 3 && _sim.Station.ActiveConstructionKind == 3 && _moduleValues[3].text.Contains("BUILDING"), "Dock progress HUD/state missing.");
            Capture("/tmp/starbase-m4t3-06-dock-building.png", "three modules online, docking port under construction"); Later(WaitDock, 0.5f);
        }

        private static void TickWaitDock()
        {
            if (Now < _nextAt) { return; }
            if (!_sim.Station.Modules[3].IsOperational) { Require(Now - _phaseAt < 60f, "Dock did not complete at accelerated time."); if (_phaseAt == 0f) { _phaseAt = Now; } return; }
            _phaseAt = 0f; OrbitalStation st = _sim.Station;
            Require(st.CompletedModuleCount == 4 && st.UnderConstructionCount == 0 && st.Module(OrbitalStationModuleKind.DockingPort).DeliveredLaunches == 5, "Full station did not retain all four completed hardware counts.");
            Require(st.StationedCount == 1 && st.StationedScientistCount == 1 && st.StationedCapacity == 4, "Berth totals wrong on full station: " + st.StationedCount + "/" + st.StationedCapacity);
            _fullRate = st.SciencePerMinute; _repRate = st.ReputationPerMinute; _producedAtFull = st.TotalScienceProduced;
            Require(_fullRate > _baseRate && _repRate > 0.0 && _producedAtFull > 0.0, "Operational station is not producing science and reputation: sci=" + _fullRate + " rep=" + _repRate + " produced=" + _producedAtFull);
            Require(Math.Abs(_fullRate - st.BaseSciencePerMinute * (1.0 + (st.ScienceAmplifierPercent + st.StationedScientistBonusPercent) * 0.01)) < 1e-9, "Full-station science does not match additive module and berth bonuses.");
            Require(Math.Abs(_repRate - st.BaseReputationPerMinute * (1.0 + st.ReputationAmplifierPercent * 0.01)) < 1e-9, "Full-station reputation does not match configured module amplification.");
            Later(FullShot, 0.35f);
        }

        private static void TickFullShot()
        {
            if (Now < _nextAt) { return; }
            if (_stage == 0) { _sim.Vab.CanStartAssembly = () => false; _stage = 1; _nextAt = Now + 3.2f; return; }
            Require(_summary.text.Contains("SCI +1.710 RP/MIN") && _summary.text.Contains("REP +0.290 REP/MIN"), "Full station live yield HUD mismatch: " + _summary.text);
            Require(_crewText.text.Contains("STATIONED 1/4") && _crewText.text.Contains("CREW SCIENCE +15.0%"), "Full station berth HUD mismatch: " + _crewText.text);
            Require(_moduleValues[0].text.Contains("ONLINE") && _moduleValues[1].text.Contains("ONLINE") && _moduleValues[2].text.Contains("ONLINE") && _moduleValues[3].text.Contains("ONLINE"), "One or more completed module rows do not say ONLINE.");
            Require(_feedback.text.Contains("MODULE ONLINE") && !_feedback.text.Contains("CONSTRUCTION STARTED"), "Completed construction still shows a stale in-progress order: " + _feedback.text);
            _stage = 0; Capture("/tmp/starbase-m4t3-07-full-station-online.png", "all four modules online with stationed scientist"); Later(Offline, 0.65f);
        }

        private static void TickOffline()
        {
            if (Now < _nextAt) { return; }
            Time.timeScale = 0f; _sim.Tick(0f); Require(_sim.PendingOfflineOffer == null && _runtime.SaveManager.PendingOffer == null, "Offline offer already pending before controlled accrual.");
            _beforeOfflineCash = Cash; _beforeOfflineScience = Science; _beforeOfflineRep = Reputation;
            OfflineEarningsOffer offer = _sim.AccrueOfflineEarnings(3600.0); Require(offer != null && _sim.PendingOfflineOffer != null && _runtime.SaveManager.PendingOffer != null, "Accruing one hour did not create a pending offline offer.");
            _offlineBasePreview = offer.BaseCash.ToDouble(); _offlineRewardPreview = offer.RewardedCash.ToDouble();
            Require(_offlineRewardPreview > _offlineBasePreview && _offlineBasePreview > 0.0, "Offline offer cash previews are not positive with the rewarded multiplier.");
            Later(OfflineShot, 0.6f);
        }

        private static void TickOfflineShot()
        {
            if (Now < _nextAt) { return; }
            _hud.Tick(0f, _sim); Canvas.ForceUpdateCanvases();
            _offlineBaseText = _offlineBase.text; _offlineRewardText = _offlineRewardedValue.text; _offlineState = _runtime.SaveManager.OfflineState.ToString();
            Require(_offlineState == "Idle" && _offlineRewarded.interactable && _offlineDirect.interactable && _offlineRewarded.gameObject.activeInHierarchy, "Pending tri-resource offer did not enable claim controls: state=" + _offlineState + " rewarded=" + _offlineRewarded.interactable + " direct=" + _offlineDirect.interactable);
            Require(_offlineBaseText.Contains("RP") && _offlineBaseText.Contains("REP") && _offlineRewardText.Contains("RP") && _offlineRewardText.Contains("REP"), "Offline preview does not show all three resources: base=" + _offlineBaseText + " reward=" + _offlineRewardText);
            Capture("/tmp/starbase-m4t3-08-offline-three-resources.png", "pending offline report previews funds, research and reputation"); Later(ClaimReward, 0.55f);
        }

        private static void TickClaimReward()
        {
            if (Now < _nextAt) { return; }
            _preClaimFunds = _fundsHeader.text; _preClaimResearch = _researchHeader.text; _saveCountBeforeClaim = _runtime.SaveManager.SaveCount; Time.timeScale = 1f;
            bool hit; Require(TryPointerClick(_offlineRewarded, out hit), "Rewarded offline claim was not clickable.");
            OfflineEarningsSettlement s = _runtime.SaveManager.LastSettlement; _settlement = s; _offlinePlacement = _mock.LastAdPlacementId ?? "";
            Require(_runtime.SaveManager.OfflineState == OfflineRewardState.Claimed && s.WasRewarded && !string.IsNullOrEmpty(s.OfferId), "Rewarded offline claim was not settled as rewarded: state=" + _runtime.SaveManager.OfflineState + " granted=" + _mock.LastRewardGranted);
            Require(s.Cash.ToDouble() > 0.0 && s.Science > 0.0 && s.Reputation > 0.0, "Offline settlement is missing one of the three resources: cash=" + s.Cash + " science=" + s.Science + " rep=" + s.Reputation);
            Require(Math.Abs((Cash - _beforeOfflineCash) - s.Cash.ToDouble()) < 0.02, "Rewarded offline cash credit differs from receipt: before=" + _beforeOfflineCash + " after=" + Cash + " receipt=" + s.Cash);
            Require(Math.Abs((Science - _beforeOfflineScience) - s.Science) < 1e-6, "Rewarded offline science credit differs from receipt: before=" + _beforeOfflineScience + " after=" + Science + " receipt=" + s.Science);
            Require(Math.Abs((Reputation - _beforeOfflineRep) - s.Reputation) < 1e-6, "Rewarded offline reputation credit differs from receipt: before=" + _beforeOfflineRep + " after=" + Reputation + " receipt=" + s.Reputation);
            Require(_sim.PendingOfflineOffer == null && _runtime.SaveManager.PendingOffer == null, "Claimed offline offer remained pending.");
            Later(ClaimShot, 0.45f);
        }

        private static void TickClaimShot()
        {
            if (Now < _nextAt) { return; }
            _hud.Tick(0f, _sim); Canvas.ForceUpdateCanvases();
            Require(_runtime.SaveManager.OfflineState == OfflineRewardState.Claimed && _runtime.SaveManager.LastSettlement.WasRewarded, "Claim state did not persist after UI refresh.");
            Require(_fundsHeader.text != _preClaimFunds && _researchHeader.text != _preClaimResearch, "Tri-resource claim did not refresh the live funds and research header: funds=" + _fundsHeader.text + " research=" + _researchHeader.text);
            Require(_feedback.text.Contains("OFFLINE REWARD GRANTED") && _feedback.text.Contains("REP"), "Station page did not report the settled tri-resource reward: " + _feedback.text);
            Capture("/tmp/starbase-m4t3-09-offline-reward-claimed.png", "tri-resource reward granted, offer consumed"); Later(Recall, 0.55f);
        }

        private static void TickRecall()
        {
            if (Now < _nextAt) { return; }
            double rate = _sim.Station.SciencePerMinute; bool hit; Require(TryPointerClick(_post, out hit), "RECALL SCIENTIST was not clickable.");
            Require(_sim.Station.StationedCount == 0 && _sim.Station.StationedScientistCount == 0 && !_sim.Roster.Find(_scientistId).IsStationed, "Recall did not release the berth.");
            Require(_sim.Station.SciencePerMinute < rate && _sim.Station.StationedScientistBonusPercent == 0.0, "Recall did not remove the stationed science bonus.");
            _repRate = _sim.Station.ReputationPerMinute; Later(RecallCheck, 0.35f);
        }

        private static void TickRecallCheck()
        {
            if (Now < _nextAt) { return; }
            Require(_post.GetComponentInChildren<TextMeshProUGUI>().text.Contains("POST SCIENTIST") && _crewText.text.Contains("STATIONED 0/4") && _crewText.text.Contains("CREW SCIENCE +0.0%"), "Recall HUD did not return to unposted state: " + _crewText.text);
            bool hit; Require(TryPointerClick(_post, out hit), "Re-posting scientist was not clickable."); Require(_sim.Station.StationedCount == 1 && _sim.Station.StationedScientistCount == 1 && Math.Abs(_sim.Station.SciencePerMinute - _fullRate) < 1e-9, "Re-posting did not restore the original crew bonus."); Later(RepostCheck, 0.25f);
        }

        private static void TickRepostCheck()
        {
            if (Now < _nextAt) { return; }
            // Also prove the ground-post and station-berth exclusivity through the public simulation boundary.
            AstronautRecord scientist = _sim.Roster.Find(_scientistId); Require(_sim.TryStationAstronaut(_scientistId, false) == AstronautActionResult.Success && scientist.IsStationed == false, "Probe could not temporarily recall scientist for ground-post conflict check.");
            Require(_sim.TryAssignAstronaut(_scientistId, true) == AstronautActionResult.Success && scientist.IsAssigned && !scientist.IsStationed, "Probe could not assign scientist to ground post.");
            _groundConflictDenied = _sim.TryStationAstronaut(_scientistId, true) == AstronautActionResult.AlreadyAssigned && scientist.IsAssigned && !scientist.IsStationed;
            Require(_groundConflictDenied, "Ground-posted scientist was also posted to the station.");
            Require(_sim.TryAssignAstronaut(_scientistId, false) == AstronautActionResult.Success && _sim.TryStationAstronaut(_scientistId, true) == AstronautActionResult.Success && scientist.IsStationed && !scientist.IsAssigned, "Probe could not restore exclusive station posting.");
            Require(Math.Abs(_sim.Station.SciencePerMinute - _fullRate) < 1e-9, "Restored scientist bonus differs from measured station yield.");
            Later(WaitSaved, 0.2f);
        }

        private static void TickWaitSaved()
        {
            if (Now < _nextAt) { return; }
            Time.timeScale = 8f;
            string raw = PlayerPrefs.GetString(_runtime.SaveManager.SaveKey, ""); SaveData saved = null; try { if (!string.IsNullOrEmpty(raw)) { saved = SaveSerializer.Deserialize(raw); } } catch { }
            if (saved == null || saved.SchemaVersion != 5 || saved.Offline == null || saved.Offline.Pending != null || _runtime.SaveManager.SaveCount <= _saveCountBeforeClaim || saved.OrbitalStation == null || saved.OrbitalStation.Modules.Count != 4 || saved.OrbitalStation.StationedAstronautIds == null || !saved.OrbitalStation.StationedAstronautIds.Contains(_scientistId) || saved.OrbitalStation.TotalScienceProduced <= 0.0 || saved.OrbitalStation.TotalReputationProduced <= 0.0 || _runtime.SaveManager.LastSaveError != null)
            {
                if (_phaseAt == 0f) { _phaseAt = Now; }
                Require(Now - _phaseAt < 22f, "v5 station autosave did not settle within 22 seconds: raw=" + raw.Length + " schema=" + (saved != null ? saved.SchemaVersion.ToString() : "null") + " pending=" + (saved != null && saved.Offline != null && saved.Offline.Pending != null) + " saves=" + _saveCountBeforeClaim + "->" + _runtime.SaveManager.SaveCount + " dirty=" + _runtime.SaveManager.IsDirty + " error=" + _runtime.SaveManager.LastSaveError);
                return;
            }
            bool all = true; for (int i = 0; i < 4; i++) { SaveStationModuleData m = saved.OrbitalStation.Modules[i]; if (m.Status != 3 || m.DeliveredLaunches != _sim.Station.Modules[i].RequiredLaunches || m.RemainingBuildSeconds != 0.0) { all = false; } }
            Require(all, "v5 autosave did not persist all four online modules with delivered hardware counts and zero remaining time.");
            Require(saved.OrbitalStation.StationedAstronautIds.Count == 1 && saved.OrbitalStation.TotalScienceProduced >= _producedAtFull && _runtime.SaveManager.SaveCount > _saveCountAtStart, "v5 autosave lost station crew or production totals.");
            Require(saved.Offline.Pending == null && _runtime.SaveManager.LastSaveError == null, "Claimed offline offer was persisted as pending or autosave reported an error.");
            _savedSummary = "schema=" + saved.SchemaVersion + " modules=" + saved.OrbitalStation.Modules.Count + " stationed=" + string.Join(",", saved.OrbitalStation.StationedAstronautIds) + " producedSci=" + saved.OrbitalStation.TotalScienceProduced.ToString("F3") + " producedRep=" + saved.OrbitalStation.TotalReputationProduced.ToString("F3") + " savedCashMantissa=" + saved.Economy.CashMantissa.ToString("G6") + " savedCashExponent=" + saved.Economy.CashExponent + " savedSci=" + saved.Economy.Science.ToString("F2") + " revision=" + _runtime.SaveManager.Revision;
            _phaseAt = 0f; Later(FinalShot, 0.25f);
        }

        private static void TickFinalShot()
        {
            if (Now < _nextAt) { return; }
            _measureSteady = true; _steadyFrom = Now; Later(Steady, 0.3f);
        }

        private static void TickSteady()
        {
            if (Now < _nextAt) { return; }
            if (_steadySamples < 70) { Require(Now - _steadyFrom < 12f, "Steady render sampling stalled at " + _steadySamples + " samples."); return; }
            _measureSteady = false; _finalSummary = _summary.text;
            Debug.Log("[STARBASE-M4T3] COMPLETE: initial=[cash:" + _initialCash.ToString("F0") + ",science:" + _initialScience.ToString("F1") + "] locked=[" + _lockedSummary + "] scientist=" + _scientistId + " costs=[core:" + (_coreCash - Cash).ToString("F0") + "/" + (_coreScience - Science).ToString("F2") + "] station=[" + _finalSummary + "] berths=[" + _crewText.text + "] hardware=[3,4,6,5] recruitedButNotAutoPosted=true deniedConcurrent=" + _concurrentDenied + " deniedFeedback=[" + _deniedFeedback + "] groundConflict=" + _groundConflictDenied + " offline=[base:" + _offlineBaseText + "|reward:" + _offlineRewardText + "|placement:" + _offlinePlacement + "|state:" + _offlineState + "|settlementCash:" + _settlement.Cash.ToDouble().ToString("F2") + "|settlementScience:" + _settlement.Science.ToString("F3") + "|settlementRep:" + _settlement.Reputation.ToString("F3") + "] totals=[sci:" + _sim.Station.TotalScienceProduced.ToString("F3") + ",rep:" + _sim.Station.TotalReputationProduced.ToString("F3") + "] stored=[" + _savedSummary + "] steadySamples=" + _steadySamples + " steadyBatchesPeak=" + _steadyPeak + " raycastMisses=" + _raycastMisses);
            Finish(0);
        }

        private static int _raycastMisses;
        private static PointerEventData RaycastAt(GameObject target, string role)
        {
            if (target == null || EventSystem.current == null) { return null; }
            RectTransform rect = target.transform as RectTransform; if (rect == null) { return null; }
            Canvas canvas = target.GetComponentInParent<Canvas>(); Camera camera = canvas != null && canvas.renderMode != RenderMode.ScreenSpaceOverlay ? canvas.worldCamera : null;
            Vector3 worldPoint = rect.TransformPoint(rect.rect.center); Vector2 screenPoint = RectTransformUtility.WorldToScreenPoint(camera, worldPoint);
            if (camera == null)
            {
                Vector2 a = RectTransformUtility.WorldToScreenPoint(null, rect.TransformPoint(new Vector3(rect.rect.xMin, rect.rect.yMin, 0f))); Vector2 b = RectTransformUtility.WorldToScreenPoint(null, rect.TransformPoint(new Vector3(rect.rect.xMax, rect.rect.yMax, 0f)));
                float minX = Mathf.Min(a.x, b.x), maxX = Mathf.Max(a.x, b.x), minY = Mathf.Min(a.y, b.y), maxY = Mathf.Max(a.y, b.y);
                float visibleMinX = Mathf.Max(minX + 4f, 4f), visibleMaxX = Mathf.Min(maxX - 4f, Screen.width - 4f), visibleMinY = Mathf.Max(minY + 4f, 4f), visibleMaxY = Mathf.Min(maxY - 4f, Screen.height - 4f);
                float px = screenPoint.x < visibleMinX || screenPoint.x > visibleMaxX ? (visibleMinX + visibleMaxX) * 0.5f : screenPoint.x; float py = screenPoint.y < visibleMinY || screenPoint.y > visibleMaxY ? (visibleMinY + visibleMaxY) * 0.5f : screenPoint.y;
                float scale = canvas != null && canvas.scaleFactor > 0f ? canvas.scaleFactor : 1f; worldPoint.x += (px - screenPoint.x) / scale; worldPoint.y += (py - screenPoint.y) / scale; screenPoint = RectTransformUtility.WorldToScreenPoint(null, worldPoint);
            }
            PointerEventData pointer = new PointerEventData(EventSystem.current); pointer.position = screenPoint; pointer.button = PointerEventData.InputButton.Left; pointer.clickCount = 1;
            Hits.Clear(); EventSystem.current.RaycastAll(pointer, Hits);
            for (int i = 0; i < Hits.Count; i++) { if (Hits[i].gameObject == target) { pointer.pointerCurrentRaycast = Hits[i]; pointer.pointerPressRaycast = Hits[i]; return pointer; } }
            if (_raycastMisses < 32)
            {
                _raycastMisses++; string hitNames = ""; for (int i = 0; i < Hits.Count; i++) { hitNames += Hits[i].gameObject.name + ";"; }
                Debug.LogWarning("[STARBASE-M4T3] raycast miss " + role + ": screenPoint=" + screenPoint + " screen=" + Screen.width + "x" + Screen.height + " wall=" + (Now - _boundAt).ToString("F2") + " size=" + rect.rect.size + " active=" + target.activeInHierarchy + " hits=[" + hitNames + "]");
            }
            return null;
        }

        private static bool TryPointerClick(Button button, out bool raycastHit)
        {
            raycastHit = false; if (button == null || !button.interactable || !button.gameObject.activeInHierarchy || EventSystem.current == null) { return false; }
            PointerEventData pointer = RaycastAt(button.gameObject, button.name); if (pointer == null) { return false; }
            _raycastMisses = 0; raycastHit = true; GameObject handler = ExecuteEvents.GetEventHandler<IPointerClickHandler>(button.gameObject);
            return handler != null && ExecuteEvents.Execute(handler, pointer, ExecuteEvents.pointerClickHandler);
        }

        private static void Capture(string path, string label) { _suppressMetricsUntil = Now + 0.7f; ScreenCapture.CaptureScreenshot(path, 2); Debug.Log("[STARBASE-M4T3] capture requested: " + label + " -> " + path); }
        private static void Require(bool condition, string message) { if (!condition) { throw new InvalidOperationException(message); } }
        private static void Fail(string reason) { if (_exiting) { return; } _exiting = true; Time.timeScale = 1f; Debug.LogError("[STARBASE-M4T3] FAIL phase=" + _phase + " stage=" + _stage + ": " + reason); Finish(1); }
        private static void Finish(int exitCode) { _exiting = true; Time.timeScale = 1f; SessionState.SetBool(ActiveKey, false); if (_batchesRecorder.Valid) { _batchesRecorder.Dispose(); } EditorApplication.Exit(exitCode); }
        private static void SampleBatches() { if (_batchesRecorder.Valid) { long value = _batchesRecorder.LastValue; if (value > 0L) { _lastBatches = (int)value; if (Now >= _suppressMetricsUntil && _measureSteady) { _steadySamples++; _steadyPeak = Math.Max(_steadyPeak, _lastBatches); } } } }

        private static void ConfigurePortraitGameView()
        {
            try
            {
                Assembly editor = typeof(EditorWindow).Assembly; Type gameViewType = editor.GetType("UnityEditor.GameView"), sizesType = editor.GetType("UnityEditor.GameViewSizes"), sizeType = editor.GetType("UnityEditor.GameViewSize"), sizeKindType = editor.GetType("UnityEditor.GameViewSizeType");
                if (gameViewType == null || sizesType == null || sizeType == null || sizeKindType == null) { throw new InvalidOperationException("GameView sizing API is unavailable."); }
                const BindingFlags Instance = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic; EditorWindow gameView = EditorWindow.GetWindow(gameViewType);
                object sizes = sizesType.BaseType.GetProperty("instance", BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic).GetValue(null, null); object group = sizesType.GetProperty("currentGroup", Instance).GetValue(sizes, null);
                int count = (int)group.GetType().GetMethod("GetTotalCount", Instance).Invoke(group, null); int selected = -1;
                for (int i = 0; i < count; i++) { object item = group.GetType().GetMethod("GetGameViewSize", Instance).Invoke(group, new object[] { i }); if ((string)item.GetType().GetProperty("displayText", Instance).GetValue(item, null) == "STARBASE Portrait 1080x1920") { selected = i; break; } }
                if (selected < 0) { object size = Activator.CreateInstance(sizeType, Instance, null, new object[] { Enum.Parse(sizeKindType, "FixedResolution"), 1080, 1920, "STARBASE Portrait 1080x1920" }, null); group.GetType().GetMethod("AddCustomSize", Instance).Invoke(group, new[] { size }); selected = (int)group.GetType().GetMethod("GetTotalCount", Instance).Invoke(group, null) - 1; }
                gameViewType.GetMethod("SizeSelectionCallback", Instance).Invoke(gameView, new object[] { selected, null }); gameView.Repaint();
            }
            catch (Exception error) { Debug.LogWarning("[STARBASE-M4T3] Portrait GameView selection failed: " + error); }
        }
    }
}
