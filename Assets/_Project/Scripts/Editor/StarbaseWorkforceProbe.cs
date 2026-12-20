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
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Contracts;
using Starbase.Simulation.Crew;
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
    /// <summary>Real uGUI certification of recruitment, training, assignments, rewarded board refresh, claims and v4 autosave.</summary>
    [InitializeOnLoad]
    public static class StarbaseWorkforceProbe
    {
        private const string ActiveKey = "Starbase.WorkforceProbe.Active";
        private const string StartedKey = "Starbase.WorkforceProbe.Started";
        private const string ScenePath = "Assets/_Project/Scenes/00_Bootstrap.unity";
        private const string SaveKey = "starbase.progression.v1";
        private const double Epsilon = 1e-5;
        private static readonly List<RaycastResult> Hits = new List<RaycastResult>(16);
        private static SpaceportRuntime _runtime;
        private static PipelineOrchestrator _sim;
        private static TelemetryHud _hud;
        private static AsynchronousBootstrap _bootstrap;
        private static EditorMockPlatformService _mock;
        private static ProbeEntropy _entropy;
        private static Button _crewTab, _contractsTab, _adButton;
        private static Button[] _primary, _assign, _claim;
        private static TextMeshProUGUI _crewSummary, _contractsSummary, _cooldown, _crewAction, _contractsAction;
        private static ProfilerRecorder _batchesRecorder;
        private static int _phase, _stage, _diagPhase = -1, _steadySamples, _steadyPeak, _renderPeak, _lastBatches = -1;
        private static bool _exiting, _measureSteady;
        private static float _playAt, _boundAt, _nextAt, _phaseAt, _steadyFrom, _lastDiagAt, _suppressMetricsUntil;
        private static long _raycastMisses, _crewSuccessEvents, _randomCalls;
        private static int _claimEvents, _saveCountAtStart;
        private static double _initialCash, _initialScience, _vabBaseline, _hiredCash, _trainedCash, _hiredScience, _trainedScience, _expectedCommanderReliability, _expectedScienceMultiplier;
        private static long _offerSerialBeforeAd;
        private static string _crewInitialText = "", _trainText = "", _assignDenied = "", _passivesText = "", _contractsInitialText = "", _adText = "", _leoAction = "", _tourAction = "", _finalCash = "", _savedSummary = "";
        private static ContractClaimReceipt _leoReceipt, _tourReceipt;
        private static double _cashBeforeLeo, _scienceBeforeLeo, _repBeforeLeo, _cashBeforeTour, _scienceBeforeTour, _repBeforeTour;

        private const int Boot = 0, OpenCrew = 1, CrewInitial = 2, Hire = 3, HiredShot = 4, Train = 5, TrainedShot = 6, AssignCore = 7, CheckFull = 8, Reassign = 9, PassivesShot = 10, OpenContracts = 11, ContractsInitial = 12, AdClick = 13, AdShot = 14, WaitLeo = 15, ClaimLeo = 16, ArmCrewed = 17, WaitTour = 18, ClaimTour = 19, FinalShot = 20, WaitSaved = 21, Steady = 22, Done = 23;

        private sealed class ProbeEntropy : IRandomSource { public double Value = 0.5; public double NextUnit() { _randomCalls++; return Value; } }

        static StarbaseWorkforceProbe() { EditorApplication.update -= Tick; EditorApplication.update += Tick; }

        [MenuItem("STARBASE/M4-T2 Validation/Astronaut Corps And Contract Board (GUI)")]
        public static void Begin()
        {
            if (EditorApplication.isPlaying) { throw new InvalidOperationException("Exit Play Mode before starting the workforce probe."); }
            Time.timeScale = 1f;
            PlayerPrefs.DeleteKey(SaveKey); PlayerPrefs.Save();
            Reset(); ConfigurePortraitGameView();
            SessionState.SetBool(ActiveKey, true); SessionState.SetBool(StartedKey, false);
            EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);
            EditorApplication.EnterPlaymode();
            Debug.Log("[STARBASE-M4T2] Queued real GUI validation: four officers, training, assignment limit, rewarded ad, two paid contracts, v4 autosave.");
        }

        private static float Now { get { return (float)EditorApplication.timeSinceStartup; } }
        private static double Cash { get { return _sim.Economy.Cash.ToDouble(); } }
        private static double Science { get { return _sim.Economy.Science; } }

        private static void Reset()
        {
            _runtime = null; _sim = null; _hud = null; _bootstrap = null; _mock = null; _entropy = null;
            _crewTab = _contractsTab = _adButton = null; _primary = _assign = _claim = null; _crewSummary = _contractsSummary = _cooldown = _crewAction = _contractsAction = null;
            _phase = Boot; _stage = 0; _diagPhase = -1; _steadySamples = 0; _steadyPeak = 0; _renderPeak = 0; _lastBatches = -1; _exiting = false; _measureSteady = false;
            _playAt = _boundAt = _nextAt = _phaseAt = _steadyFrom = _lastDiagAt = _suppressMetricsUntil = 0f; _raycastMisses = 0; _crewSuccessEvents = 0; _randomCalls = 0; _claimEvents = 0; _saveCountAtStart = 0;
            _initialCash = _initialScience = _vabBaseline = _hiredCash = _trainedCash = _hiredScience = _trainedScience = _expectedCommanderReliability = _expectedScienceMultiplier = 0.0;
            _offerSerialBeforeAd = 0; _leoReceipt = null; _tourReceipt = null;
            _crewInitialText = _trainText = _assignDenied = _passivesText = _contractsInitialText = _adText = _leoAction = _tourAction = _finalCash = _savedSummary = "";
        }

        private static void Tick()
        {
            if (!SessionState.GetBool(ActiveKey, false) || _exiting || !EditorApplication.isPlaying) { return; }
            try
            {
                if (!SessionState.GetBool(StartedKey, false)) { SessionState.SetBool(StartedKey, true); _playAt = Now; Debug.Log("[STARBASE-M4T2] GUI probe entered Play Mode."); }
                SpaceportSceneEntry entry = UnityEngine.Object.FindObjectOfType<SpaceportSceneEntry>();
                if (_runtime == null)
                {
                    _bootstrap = UnityEngine.Object.FindObjectOfType<AsynchronousBootstrap>();
                    if (_bootstrap != null && _bootstrap.RandomSource == null) { _entropy = new ProbeEntropy(); _bootstrap.RandomSource = _entropy; }
                    SpaceportRuntime runtime = UnityEngine.Object.FindObjectOfType<SpaceportRuntime>();
                    if (entry != null && entry.BootFailed) { throw new InvalidOperationException("Bootstrap failed: " + entry.LastError); }
                    Require(Now - _playAt < 35f, "Bound runtime did not appear within 35 seconds.");
                    if (runtime == null || !runtime.IsBound || entry == null || entry.Orchestrator == null) { return; }
                    Bind(runtime, entry.Orchestrator);
                }
                SampleBatches();
                Canvas.ForceUpdateCanvases();
                Require(Now - _boundAt < 220f, "GUI probe exceeded its 220 second wall budget in phase " + _phase + ".");
                if (_diagPhase != _phase || Now - _lastDiagAt >= 3f)
                {
                    _diagPhase = _phase; _lastDiagAt = Now;
                    Debug.Log("[STARBASE-M4T2] tick phase=" + _phase + " stage=" + _stage + " wall=" + (Now - _boundAt).ToString("F1") + " screen=" + Screen.width + "x" + Screen.height + " cash=" + Cash.ToString("F0") + " science=" + Science.ToString("F1") + " offers=" + (_sim.Contracts != null ? _sim.Contracts.ActiveCount.ToString() : "null"));
                }
                switch (_phase)
                {
                    case OpenCrew: TickOpenCrew(); break;
                    case CrewInitial: TickCrewInitial(); break;
                    case Hire: TickHire(); break;
                    case HiredShot: TickHiredShot(); break;
                    case Train: TickTrain(); break;
                    case TrainedShot: TickTrainedShot(); break;
                    case AssignCore: TickAssignCore(); break;
                    case CheckFull: TickCheckFull(); break;
                    case Reassign: TickReassign(); break;
                    case PassivesShot: TickPassivesShot(); break;
                    case OpenContracts: TickOpenContracts(); break;
                    case ContractsInitial: TickContractsInitial(); break;
                    case AdClick: TickAdClick(); break;
                    case AdShot: TickAdShot(); break;
                    case WaitLeo: TickWaitLeo(); break;
                    case ClaimLeo: TickClaimLeo(); break;
                    case ArmCrewed: TickArmCrewed(); break;
                    case WaitTour: TickWaitTour(); break;
                    case ClaimTour: TickClaimTour(); break;
                    case FinalShot: TickFinalShot(); break;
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
            T value = field.GetValue(owner) as T; Require(value != null, "Field " + name + " is not initialized."); return value;
        }

        private static void Bind(SpaceportRuntime runtime, PipelineOrchestrator simulation)
        {
            _runtime = runtime; _sim = simulation; _hud = runtime.Hud;
            Require(_bootstrap != null && ReferenceEquals(_bootstrap.RandomSource, _entropy), "Boot did not consume the deterministic entropy source.");
            Require(_hud != null && runtime.World != null && runtime.SaveManager != null && _sim.Roster != null && _sim.Contracts != null, "Bound runtime is missing HUD, save manager, roster or contract board.");
            _mock = Read<EditorMockPlatformService>(runtime, "_platform");
            _crewTab = Read<Button>(_hud, "_crewTabButton"); _contractsTab = Read<Button>(_hud, "_contractsTabButton"); _adButton = Read<Button>(_hud, "_contractsAdButton");
            _primary = Read<Button[]>(_hud, "_officerPrimaryButtons"); _assign = Read<Button[]>(_hud, "_officerAssignButtons"); _claim = Read<Button[]>(_hud, "_contractClaimButtons");
            _crewSummary = Read<TextMeshProUGUI>(_hud, "_crewRosterSummaryValue"); _contractsSummary = Read<TextMeshProUGUI>(_hud, "_contractsSummaryValue"); _cooldown = Read<TextMeshProUGUI>(_hud, "_contractsCooldownValue"); _crewAction = Read<TextMeshProUGUI>(_hud, "_crewActionValue"); _contractsAction = Read<TextMeshProUGUI>(_hud, "_contractsActionValue");
            _initialCash = Cash; _initialScience = Science; _saveCountAtStart = runtime.SaveManager.SaveCount;
            Require(_sim.Roster.RecruitedCount == 0 && _sim.Roster.AssignedCount == 0 && _sim.Roster.Records.Count == 4, "Fresh roster must contain four unrecruited officers.");
            Require(_sim.Reputation == 0.0 && _sim.Contracts.CompletedClaimCount == 0 && _sim.Contracts.AdRefreshCount == 0, "Fresh workforce ledger must be empty.");
            _sim.OnContractClaimed += OnContractClaimed; _sim.OnCrewedMissionCompleted += OnCrewedMissionCompleted;
            _batchesRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Batches Count", 15);
            _boundAt = Now; Time.timeScale = 1f; _nextAt = Now + 0.75f; _phase = OpenCrew;
            Debug.Log("[STARBASE-M4T2] Bound fresh v4 runtime cash=" + _initialCash.ToString("F0") + " science=" + _initialScience.ToString("F1") + " officers=" + _sim.Roster.Records.Count + " boardSlots=" + _sim.Contracts.ActiveSlots);
        }

        private static void TickOpenCrew()
        {
            if (Now < _nextAt) { return; }
            bool hit; Require(TryPointerClick(_crewTab, out hit), "CREW tab was not clickable through GraphicRaycaster at wall " + (Now - _boundAt).ToString("F1") + ".");
            _phaseAt = Now; _phase = CrewInitial;
        }

        private static void TickCrewInitial()
        {
            if (Now < _phaseAt + 0.45f) { return; }
            Require(IsPageActive("_crewPage"), "CREW pointer click did not reveal the crew roster page.");
            _crewInitialText = _crewSummary.text;
            Require(_crewInitialText.Contains("ROSTER 0/4") && _crewInitialText.Contains("ASSIGNED 0/3") && _crewInitialText.Contains("REP 0"), "Locked roster HUD is wrong: " + _crewInitialText);
            Capture("/tmp/starbase-m4t2-01-crew-roster-empty.png", "fresh crew roster before hiring");
            // Fixture progression only: make the orbital station / certification era available, then every workforce action below is a real uGUI click.
            _sim.Economy.Credit(BigDouble.FromLong(2000000)); _sim.Economy.CreditScience(300.0);
            Require(_sim.UnlockMilestone("ms_leo"), "Fixture could not unlock LEO.");
            Require(_sim.UnlockMilestone("ms_station"), "Fixture could not unlock the orbital station.");
            Require(_sim.TryUnlockCrewedModule(CrewedModuleKind.CrewPod) == CrewedModulePurchaseResult.Purchased, "Fixture could not install crew pod.");
            Require(_sim.TryUnlockCrewedModule(CrewedModuleKind.EscapeTower) == CrewedModulePurchaseResult.Purchased, "Fixture could not install escape tower.");
            while (_sim.EvaluateActiveRocketPerformance().Reliability < _sim.Rules.CrewedReliabilityThreshold) { Require(_sim.TryUpgradeRocketModule(RocketModuleKind.Avionics), "Fixture could not upgrade avionics to certification."); }
            Require(_sim.IsCrewedActiveRocketCertified, "T2 did not certify after fixture equipment and avionics upgrades.");
            _vabBaseline = _sim.Vab.CycleTimeSeconds; _hiredCash = Cash; _hiredScience = Science; _stage = 0; _nextAt = Now + 0.45f; _phase = Hire;
        }

        private static void TickHire()
        {
            if (Now < _nextAt) { return; }
            if (_stage < 4)
            {
                int i = _stage; double cash = Cash, science = Science; BigDouble cost = _sim.Roster.Records[i].Config.RecruitCostFunds;
                Require(TryPointerClick(_primary[i], out _) && _sim.Roster.Records[i].IsRecruited, "Recruit pointer click did not hire officer index " + i + ".");
                Require(Math.Abs(Cash - (cash - cost.ToDouble())) < 0.01 && Math.Abs(Science - science) < 1e-6, "Recruit did not debit exactly the configured cash cost.");
                Require(_sim.Roster.RecruitedCount == i + 1, "Recruited count did not advance for officer " + i + ".");
                Debug.Log("[STARBASE-M4T2] GUI recruited " + _sim.Roster.Records[i].Id + " for $" + cost.ToDouble().ToString("F0"));
                _stage++; _nextAt = Now + 0.16f; return;
            }
            Require(Now >= _nextAt - 0.02f, "hire settle"); _hiredCash = Cash; _hiredScience = Science; _phaseAt = Now; _phase = HiredShot;
        }

        private static void TickHiredShot()
        {
            if (Now < _phaseAt + 0.55f) { return; }
            Require(_crewSummary.text.Contains("ROSTER 4/4") && _crewSummary.text.Contains("ASSIGNED 0/3"), "HUD does not show four hired reserves: " + _crewSummary.text);
            Capture("/tmp/starbase-m4t2-02-four-recruited.png", "four professions hired with live funds and science debits");
            _stage = 0; _nextAt = Now + 0.8f; _phase = Train;
        }

        private static void TickTrain()
        {
            if (Now < _nextAt) { return; }
            if (_stage < 4)
            {
                int i = _stage; AstronautRecord record = _sim.Roster.Records[i]; double cash = Cash, science = Science;
                Require(TryPointerClick(_primary[i], out _) && record.Level == 2, "Train pointer click did not advance officer index " + i + " to level 2.");
                Require(Math.Abs(Cash - (cash - record.Config.BaseTrainingCostFunds.ToDouble())) < 0.02, "Training cash debit mismatch for " + record.Id + ".");
                Require(Math.Abs(Science - (science - record.Config.BaseTrainingScienceCost)) < 1e-5, "Training science debit mismatch for " + record.Id + ".");
                Require(record.IsRecruited && !record.IsAssigned, "Reserve training changed assignment state.");
                _stage++; _nextAt = Now + 0.16f; return;
            }
            _trainedCash = Cash; _trainedScience = Science; _phaseAt = Now; _phase = TrainedShot;
        }

        private static void TickTrainedShot()
        {
            if (Now < _phaseAt + 0.55f) { return; }
            Require(Math.Abs((_hiredCash - _trainedCash) - 85000.0) < 0.02 && Math.Abs((_hiredScience - _trainedScience) - 85.0) < 1e-6, "Training did not remove both configured resources.");
            for (int i = 0; i < 4; i++)
            {
                AstronautRecord r = _sim.Roster.Records[i];
                Require(r.Level == 2 && Math.Abs(r.OverloadTolerance - (r.Config.BaseOverloadTolerance + r.Config.OverloadTolerancePerLevel)) < 1e-6 && Math.Abs(r.ControlPrecision - (r.Config.BaseControlPrecision + r.Config.ControlPrecisionPerLevel)) < 1e-6 && Math.Abs(r.ScienceBonusPercent - (r.Config.BaseScienceBonusPercent + r.Config.ScienceBonusPerLevelPercent)) < 1e-6, "Training did not grow attributes for " + r.Id + ".");
            }
            _trainText = _crewSummary.text + " | " + _sim.Roster.Records[0].Id + " L" + _sim.Roster.Records[0].Level + " OL" + _sim.Roster.Records[0].OverloadTolerance.ToString("F0") + " CTRL" + _sim.Roster.Records[0].ControlPrecision.ToString("F0") + " SCI+" + _sim.Roster.Records[0].ScienceBonusPercent.ToString("F1");
            Capture("/tmp/starbase-m4t2-03-trained-level2.png", "four level-2 officers after research and cash training costs");
            _stage = 0; _nextAt = Now + 0.8f; _phase = AssignCore;
        }

        private static void TickAssignCore()
        {
            if (Now < _nextAt) { return; }
            int[] order = { 0, 1, 3 };
            if (_stage < order.Length)
            {
                int i = order[_stage]; AstronautRecord record = _sim.Roster.Records[i];
                Require(TryPointerClick(_assign[i], out _) && record.IsAssigned, "Assign pointer click failed for officer " + i + ".");
                Require(_sim.Roster.AssignedCount == _stage + 1, "Assigned count did not advance.");
                _stage++; _nextAt = Now + 0.16f; return;
            }
            Require(_sim.Roster.FlightManualToleranceMultiplier > 1.0 && _sim.Roster.FlightManualRewardMultiplier > 1.0 && _sim.Roster.FlightRecoveryToleranceMultiplier > 1.0 && _sim.Roster.FlightRecoveryRewardMultiplier > 1.0, "Flight specialist passives are not live.");
            Require(Math.Abs(_sim.Roster.CommanderReliabilityBonus - 0.008) < 1e-7 && Math.Abs(_sim.Roster.CommanderCrewedRevenueMultiplier - 1.05) < 1e-7, "Commander L2 reliability/revenue bonuses are wrong.");
            Require(Math.Abs(_sim.Vab.CycleTimeSeconds - _vabBaseline / 1.06) < 1e-6, "Engineer assignment did not actually accelerate the VAB cycle: base=" + _vabBaseline + " live=" + _sim.Vab.CycleTimeSeconds);
            Require(Math.Abs(_sim.Roster.ScienceRewardMultiplier - 1.0) < 1e-9 && Math.Abs(_sim.Economy.ScienceRewardMultiplier - 1.0) < 1e-9, "Reserve scientist must not be active yet.");
            Require(Now + 0.22f >= _nextAt, "assign settle"); _nextAt = Now + 0.22f; _phase = CheckFull;
        }

        private static void TickCheckFull()
        {
            if (Now < _nextAt) { return; }
            AstronautRecord scientist = _sim.Roster.Records[2];
            Require(_assign[2].interactable && TryPointerClick(_assign[2], out _) && !scientist.IsAssigned && _sim.Roster.AssignedCount == 3, "Fourth assignment was not rejected by the three-slot rule.");
            StartCoroutineLikeRefresh(); _assignDenied = _crewAction.text;
            Require(_assignDenied.Contains("ASSIGNMENT DENIED") && _assignDenied.Contains("THREE ACTIVE SLOTS FULL"), "HUD did not report the full assignment limit: " + _assignDenied);
            _stage = 0; _nextAt = Now + 0.28f; _phase = Reassign;
        }

        private static void TickReassign()
        {
            if (Now < _nextAt) { return; }
            if (_stage == 0)
            {
                AstronautRecord engineer = _sim.Roster.Records[3];
                Require(TryPointerClick(_assign[3], out _) && !engineer.IsAssigned && _sim.Roster.AssignedCount == 2, "RECALL did not release the engineer.");
                Require(Math.Abs(_sim.Vab.CycleTimeSeconds - _vabBaseline) < 1e-6 && _sim.Roster.EngineerCycleSpeedMultiplier == 1.0, "Recalling engineer did not restore the base cycle.");
                _stage = 1; _nextAt = Now + 0.25f; return;
            }
            if (_stage == 1)
            {
                AstronautRecord scientist = _sim.Roster.Records[2];
                Require(TryPointerClick(_assign[2], out _) && scientist.IsAssigned && _sim.Roster.AssignedCount == 3, "Assign scientist did not fill the released slot.");
                StartCoroutineLikeRefresh();
                _expectedCommanderReliability = _sim.Roster.CommanderReliabilityBonus;
                _expectedScienceMultiplier = _sim.Roster.ScienceRewardMultiplier;
                Require(Math.Abs(_expectedScienceMultiplier - 1.28) < 1e-7 && Math.Abs(_sim.Economy.ScienceRewardValue(100.0) - 128.0) < 1e-6, "Scientist L2 did not raise all science credits to +28%.");
                Require(_sim.EvaluateActiveRocketPerformance().Reliability > 0.0 && _sim.FlightToleranceMultiplier > 1.0 && _sim.FlightRecoveryToleranceMultiplier > 1.0, "Assigned passive projection is inconsistent.");
                _stage = 2; _nextAt = Now + 0.4f; return;
            }
            _phaseAt = Now; _phase = PassivesShot;
        }

        private static void StartCoroutineLikeRefresh() { _hud.Tick(0f, _sim); }
        private static bool IsPageActive(string fieldName) { FieldInfo f = typeof(TelemetryHud).GetField(fieldName, BindingFlags.Instance | BindingFlags.NonPublic); GameObject go = f != null ? f.GetValue(_hud) as GameObject : null; return go != null && go.activeInHierarchy; }

        private static void TickPassivesShot()
        {
            if (Now < _phaseAt + 0.55f) { return; }
            Require(_crewSummary.text.Contains("ASSIGNED 3/3"), "HUD assigned count is not live: " + _crewSummary.text);
            _passivesText = _crewSummary.text + " | CMD REL+" + (_expectedCommanderReliability * 100.0).ToString("F1") + "% PAYx" + _sim.Roster.CommanderCrewedRevenueMultiplier.ToString("F3") + " | FLT manual x" + _sim.FlightToleranceMultiplier.ToString("F3") + " recovery x" + _sim.FlightRecoveryToleranceMultiplier.ToString("F3") + " | SCI x" + _expectedScienceMultiplier.ToString("F3") + " | VAB " + _sim.Vab.CycleTimeSeconds.ToString("F3") + "s baseline " + _vabBaseline.ToString("F3") + "s";
            Capture("/tmp/starbase-m4t2-04-passives-live.png", "three command staff assigned, engineer recalled, scientist duty live");
            _nextAt = Now + 0.75f; _phase = OpenContracts;
        }

        private static void TickOpenContracts()
        {
            if (Now < _nextAt) { return; }
            Require(TryPointerClick(_contractsTab, out _), "CONTRACTS tab was not clickable through GraphicRaycaster.");
            _phaseAt = Now; _phase = ContractsInitial;
        }

        private static void TickContractsInitial()
        {
            if (Now < _phaseAt + 0.45f) { return; }
            Require(IsPageActive("_contractsPage"), "CONTRACTS pointer click did not reveal the mission board.");
            ContractBoard board = _sim.Contracts;
            Require(board.ActiveCount >= 2, "Expected constellation and tourism offers after station unlock, got " + board.ActiveCount + ".");
            bool leo = false, tour = false;
            for (int i = 0; i < board.Slots.Count; i++) { ActiveContract a = board.Slots[i]; if (a == null) { continue; } if (a.Config.Id == "contract_leo_constellation") { leo = true; } if (a.Config.Id == "contract_space_tourism") { tour = true; } }
            Require(leo && tour, "The eligible constellation and tourism templates did not rotate onto the board.");
            _contractsInitialText = _contractsSummary.text;
            Require(_contractsInitialText.Contains("OFFERS " + board.ActiveCount + "/3") && _contractsInitialText.Contains("CLAIMED 0"), "Contract HUD summary mismatch: " + _contractsInitialText);
            Capture("/tmp/starbase-m4t2-05-contract-board.png", "eligible constellation and crewed tourism offers with live countdowns");
            _nextAt = Now + 0.75f; _phase = AdClick;
        }

        private static void TickAdClick()
        {
            if (Now < _nextAt) { return; }
            ContractBoard board = _sim.Contracts; Require(_adButton.interactable && board.CanRefreshWithAd, "AD REFRESH should be available before cooldown.");
            _offerSerialBeforeAd = board.NextOfferSerial;
            Require(TryPointerClick(_adButton, out _), "AD REFRESH was not hit through GraphicRaycaster.");
            Require(board.AdRefreshCount == 1 && board.AdRefreshCooldownRemainingSec > 29.9 && _runtime.SaveManager.ContractAdGrantedCount == 1 && _runtime.SaveManager.ContractAdRequestCount == 1, "Rewarded ad grant did not roll offers and start the cooldown.");
            Require(board.NextOfferSerial > _offerSerialBeforeAd, "Refresh did not rotate to fresh offer serials.");
            Require(_mock.LastAdPlacementId == "contract_board_refresh" && _mock.LastRewardGranted == true, "Contract refresh did not use its own rewarded placement.");
            _phaseAt = Now; _phase = AdShot;
        }

        private static void TickAdShot()
        {
            if (Now < _phaseAt + 0.55f) { return; }
            Require(!_adButton.interactable && !TryPointerClick(_adButton, out _), "AD REFRESH remained interactive during its cooldown.");
            Require(_sim.Contracts.AdRefreshCount == 1 && _runtime.SaveManager.ContractAdRequestCount == 1 && _runtime.SaveManager.ContractAdGrantedCount == 1, "Cooldown click was not rejected before reaching the platform.");
            _adText = _contractsAction.text + " | " + _cooldown.text;
            Capture("/tmp/starbase-m4t2-06-ad-cooldown.png", "granted rewarded refresh with cooldown and disabled ad button");
            Time.timeScale = 8f; _phaseAt = Now; _phase = WaitLeo;
        }

        private static int FindOffer(string id, out ActiveContract match)
        {
            match = null; ContractBoard b = _sim.Contracts;
            for (int i = 0; i < b.Slots.Count; i++) { ActiveContract a = b.Slots[i]; if (a != null && a.Config.Id == id) { match = a; return i; } }
            return -1;
        }

        private static void TickWaitLeo()
        {
            ActiveContract leo; int idx = FindOffer("contract_leo_constellation", out leo);
            if (leo != null && leo.IsCompleted) { _phase = ClaimLeo; return; }
            Require(_sim.Contracts.ExpiredCount == 0, "Constellation offer expired before ten automatic launches completed.");
            Require(Now - _phaseAt < 95f, "Constellation did not complete at accelerated simulation time. active=" + _sim.Contracts.ActiveCount + " progress=" + (leo != null ? leo.Progress.ToString() : "none") + " crewMode=" + _sim.CrewedModeEnabled);
        }

        private static void TickClaimLeo()
        {
            ActiveContract leo; int idx = FindOffer("contract_leo_constellation", out leo);
            Require(leo != null && leo.IsCompleted && idx >= 0 && _claim[idx].interactable, "Completed constellation is not claimable in the HUD.");
            _cashBeforeLeo = Cash; _scienceBeforeLeo = Science; _repBeforeLeo = _sim.Reputation;
            Require(TryPointerClick(_claim[idx], out _), "CLAIM pointer click failed for constellation.");
            Require(_leoReceipt != null && _leoReceipt.ContractId == "contract_leo_constellation" && _claimEvents == 1, "Constellation claim receipt was not raised.");
            Require(Math.Abs(Cash - _cashBeforeLeo - 25000.0) < 0.02 && Math.Abs(Science - _scienceBeforeLeo - 25.0 * 1.28) < 1e-5 && Math.Abs(_sim.Reputation - _repBeforeLeo - 50.0) < 1e-6, "Constellation did not pay exactly funds, reputation and scientist-adjusted science once.");
            Require(Math.Abs(_leoReceipt.Science - 32.0) < 1e-6, "Claim receipt science diverged from the ledger.");
            Require(_sim.Contracts.CompletedClaimCount == 1, "Claimed counter did not advance exactly once.");
            StartCoroutineLikeRefresh(); _leoAction = _contractsAction.text; Require(_leoAction.Contains("CONTRACT SETTLED"), "HUD did not confirm constellation settlement: " + _leoAction);
            _phaseAt = Now; _phase = ArmCrewed;
        }

        private static void TickArmCrewed()
        {
            if (Now < _phaseAt + 0.5f) { return; }
            Require(_sim.TrySetCrewedMode(true) == CrewedCertificationFailure.None && _sim.CrewedModeEnabled, "Certified fixture could not arm crewed launches for tourism.");
            _phaseAt = Now; _phase = WaitTour;
        }

        private static void TickWaitTour()
        {
            ActiveContract tour; int idx = FindOffer("contract_space_tourism", out tour);
            if (tour != null && tour.IsCompleted) { Require(_crewSuccessEvents >= 1, "Tourism completed without a successful crewed flight."); _phase = ClaimTour; return; }
            Require(_sim.Contracts.ExpiredCount == 0, "Tourism window expired before the commanded crewed launch completed.");
            Require(Now - _phaseAt < 80f, "Tourism did not complete at accelerated simulation time. active=" + _sim.Contracts.ActiveCount + " progress=" + (tour != null ? tour.Progress.ToString() : "none") + " crewedLaunches=" + _sim.CrewedLaunches + " successes=" + _sim.CrewedSuccesses + " crewSuccessEvents=" + _crewSuccessEvents);
        }

        private static void TickClaimTour()
        {
            ActiveContract tour; int idx = FindOffer("contract_space_tourism", out tour);
            Require(tour != null && tour.IsCompleted && idx >= 0 && _claim[idx].interactable, "Completed tourism is not claimable in the HUD.");
            _cashBeforeTour = Cash; _scienceBeforeTour = Science; _repBeforeTour = _sim.Reputation; double beforeCash = Cash, beforeScience = Science;
            Require(TryPointerClick(_claim[idx], out _), "CLAIM pointer click failed for tourism.");
            Require(_tourReceipt != null && _tourReceipt.ContractId == "contract_space_tourism" && _claimEvents == 2, "Tourism claim receipt was not raised.");
            Require(Math.Abs(Cash - beforeCash - 600000.0) < 0.1 && Math.Abs(Science - beforeScience - 50.0 * 1.28) < 1e-5 && Math.Abs(_sim.Reputation - _repBeforeTour - 300.0) < 1e-6, "Tourism did not pay 600000 funds, 300 reputation and 64 adjusted science once.");
            Require(_sim.Contracts.CompletedClaimCount == 2 && _crewSuccessEvents == 1 && _sim.CrewedSuccesses == 1 && _sim.CrewedCasualties == 0, "Final three-ledger counters or zero-casualty crew record are wrong.");
            StartCoroutineLikeRefresh(); _tourAction = _contractsAction.text; Require(_tourAction.Contains("CONTRACT SETTLED"), "HUD did not confirm tourism settlement: " + _tourAction);
            _phaseAt = Now; _phase = FinalShot;
        }

        private static void TickFinalShot()
        {
            if (Now < _phaseAt + 0.65f) { return; }
            _finalCash = "cash=" + Cash.ToString("F2") + " science=" + Science.ToString("F2") + " reputation=" + _sim.Reputation.ToString("F2") + " claimed=" + _sim.Contracts.CompletedClaimCount + " adRefreshes=" + _sim.Contracts.AdRefreshCount;
            Capture("/tmp/starbase-m4t2-07-both-contracts-claimed.png", "constellation and crewed tourism paid once into the unified ledger");
            Time.timeScale = 1f; _phaseAt = Now; _phase = WaitSaved;
        }

        private static void TickWaitSaved()
        {
            Require(Now - _phaseAt < 12f, "Autosave did not settle; dirty=" + _runtime.SaveManager.IsDirty + " error=" + _runtime.SaveManager.LastSaveError);
            Require(string.IsNullOrEmpty(_runtime.SaveManager.LastSaveError), "SaveManager error: " + _runtime.SaveManager.LastSaveError);
            if (_runtime.SaveManager.IsDirty || _runtime.SaveManager.SaveCount <= _saveCountAtStart) { return; }
            SaveData saved = ReadSaved(); Require(saved != null && saved.SchemaVersion == 4, "Autosave is not schema v4.");
            Require(saved.CrewRoster != null && saved.CrewRoster.Count == 4 && saved.ContractBoard != null, "Saved v4 workforce sections are missing.");
            for (int i = 0; i < 4; i++)
            {
                SaveAstronautRecordData row = saved.CrewRoster[i]; AstronautRecord live = _sim.Roster.Records[i];
                Require(row.Id == live.Id && row.Level == 2 && row.Assigned == live.IsAssigned, "Saved officer mismatch at index " + i + ".");
            }
            Require(!saved.CrewRoster[3].Assigned && saved.CrewRoster[0].Assigned && saved.CrewRoster[1].Assigned && saved.CrewRoster[2].Assigned, "Saved assignment roster is wrong.");
            Require(saved.ContractBoard.ClaimedCount == 2 && saved.ContractBoard.AdRefreshCount == 1 && saved.ContractBoard.NextOfferSerial >= _sim.Contracts.NextOfferSerial, "Saved contract counters are wrong.");
            Require(saved.CrewedProgram != null && saved.CrewedProgram.CrewedModeEnabled && saved.CrewedProgram.CrewedLaunches >= 1 && saved.CrewedProgram.CrewedSuccesses == 1 && Math.Abs(saved.CrewedProgram.Reputation - _sim.Reputation) < 1e-6, "v4 save did not preserve native M4-T1 crewed state and unified reputation.");
            _savedSummary = "schema=" + saved.SchemaVersion + " roster=" + saved.CrewRoster.Count + " allLevel2=" + (saved.CrewRoster[0].Level == 2 && saved.CrewRoster[1].Level == 2 && saved.CrewRoster[2].Level == 2 && saved.CrewRoster[3].Level == 2) + " assigned=0,1,2 engineerReserve=true claimed=" + saved.ContractBoard.ClaimedCount + " adRefreshes=" + saved.ContractBoard.AdRefreshCount + " offers=" + saved.ContractBoard.Offers.Count + " nextSerial=" + saved.ContractBoard.NextOfferSerial + " reputation=" + saved.CrewedProgram.Reputation.ToString("F1") + " saves=" + _runtime.SaveManager.SaveCount;
            _measureSteady = true; _steadyFrom = Now + 0.8f; _steadyPeak = 0; _steadySamples = 0; _lastDiagAt = Now; _phase = Steady;
        }

        private static void TickSteady()
        {
            if (Now < _steadyFrom + 1.25f) { return; }
            Require(_steadySamples > 0 && _steadyPeak > 0 && _steadyPeak < 50, "Steady UI Batches reached the red line: peak=" + _steadyPeak + " samples=" + _steadySamples + " last=" + _lastBatches);
            Require(!_runtime.SaveManager.IsDirty && string.IsNullOrEmpty(_runtime.SaveManager.LastSaveError), "Runtime is not clean at steady measurement.");
            string summary = "[STARBASE-M4T2] COMPLETE: initialCash=" + _initialCash.ToString("F0") + " initialScience=" + _initialScience.ToString("F0") + " crewInitial=[" + _crewInitialText + "] trained=[" + _trainText + "] trainedScienceSpent=" + (_hiredScience - _trainedScience).ToString("F1") + " assignDenied=[" + _assignDenied + "] passives=[" + _passivesText + "] contractsInitial=[" + _contractsInitialText + "] ad=[" + _adText + "] adPlacement=" + _mock.LastAdPlacementId + " leoAction=[" + _leoAction + "] leoReward=[cash:" + _leoReceipt.Cash.ToDouble().ToString("F0") + ",rep:" + _leoReceipt.Reputation.ToString("F0") + ",science:" + _leoReceipt.Science.ToString("F2") + "] tourismAction=[" + _tourAction + "] tourismReward=[cash:" + _tourReceipt.Cash.ToDouble().ToString("F0") + ",rep:" + _tourReceipt.Reputation.ToString("F0") + ",science:" + _tourReceipt.Science.ToString("F2") + "] final=[" + _finalCash + "] crewSuccessEvents=" + _crewSuccessEvents + " crewedLaunches=" + _sim.CrewedLaunches + " crewedSuccesses=" + _sim.CrewedSuccesses + " casualties=" + _sim.CrewedCasualties + " stored=[" + _savedSummary + "] steadyBatchesPeak=" + _steadyPeak + " samples=" + _steadySamples + " renderPeak=" + _renderPeak + " raycastMisses=" + _raycastMisses;
            Debug.Log(summary); _phase = Done; Finish(0);
        }

        private static void OnContractClaimed(ContractClaimReceipt receipt) { _claimEvents++; if (receipt.ContractId == "contract_leo_constellation") { _leoReceipt = receipt; } else if (receipt.ContractId == "contract_space_tourism") { _tourReceipt = receipt; } }
        private static void OnCrewedMissionCompleted(object sender, CrewedMissionCompletedEventArgs e) { if (e != null && e.RevenueMultiplier > 0.0) { _crewSuccessEvents++; } }
        private static SaveData ReadSaved() { string raw = PlayerPrefs.GetString(SaveKey, ""); return string.IsNullOrEmpty(raw) ? null : SaveSerializer.Deserialize(raw); }
        private static void SampleBatches() { if (_batchesRecorder.Valid) { long value = _batchesRecorder.LastValue; if (value > 0L) { _lastBatches = (int)value; if (Now >= _suppressMetricsUntil) { _renderPeak = Math.Max(_renderPeak, _lastBatches); if (_measureSteady) { _steadySamples++; _steadyPeak = Math.Max(_steadyPeak, _lastBatches); } } } } }

        private static PointerEventData RaycastAt(GameObject target, string role)
        {
            if (target == null || EventSystem.current == null) { return null; }
            RectTransform rect = target.transform as RectTransform; if (rect == null) { return null; }
            Canvas canvas = target.GetComponentInParent<Canvas>(); Camera camera = canvas != null && canvas.renderMode != RenderMode.ScreenSpaceOverlay ? canvas.worldCamera : null;
            Vector3 worldPoint = rect.TransformPoint(rect.rect.center); Vector2 screenPoint = RectTransformUtility.WorldToScreenPoint(camera, worldPoint);
            if (camera == null)
            {
                Vector2 a = RectTransformUtility.WorldToScreenPoint(null, rect.TransformPoint(new Vector3(rect.rect.xMin, rect.rect.yMin, 0f)));
                Vector2 b = RectTransformUtility.WorldToScreenPoint(null, rect.TransformPoint(new Vector3(rect.rect.xMax, rect.rect.yMax, 0f)));
                float minX = Mathf.Min(a.x, b.x), maxX = Mathf.Max(a.x, b.x), minY = Mathf.Min(a.y, b.y), maxY = Mathf.Max(a.y, b.y);
                float visibleMinX = Mathf.Max(minX + 4f, 4f), visibleMaxX = Mathf.Min(maxX - 4f, Screen.width - 4f);
                float visibleMinY = Mathf.Max(minY + 4f, 4f), visibleMaxY = Mathf.Min(maxY - 4f, Screen.height - 4f);
                float px = screenPoint.x < visibleMinX || screenPoint.x > visibleMaxX ? (visibleMinX + visibleMaxX) * 0.5f : screenPoint.x;
                float py = screenPoint.y < visibleMinY || screenPoint.y > visibleMaxY ? (visibleMinY + visibleMaxY) * 0.5f : screenPoint.y;
                float scale = canvas != null && canvas.scaleFactor > 0f ? canvas.scaleFactor : 1f;
                worldPoint.x += (px - screenPoint.x) / scale; worldPoint.y += (py - screenPoint.y) / scale; screenPoint = RectTransformUtility.WorldToScreenPoint(null, worldPoint);
            }
            PointerEventData pointer = new PointerEventData(EventSystem.current); pointer.position = screenPoint; pointer.button = PointerEventData.InputButton.Left; pointer.clickCount = 1;
            Hits.Clear(); EventSystem.current.RaycastAll(pointer, Hits);
            for (int i = 0; i < Hits.Count; i++) { if (Hits[i].gameObject == target) { pointer.pointerCurrentRaycast = Hits[i]; pointer.pointerPressRaycast = Hits[i]; return pointer; } }
            if (_raycastMisses < 32)
            {
                _raycastMisses++; string hitNames = ""; for (int i = 0; i < Hits.Count; i++) { hitNames += Hits[i].gameObject.name + ";"; }
                Debug.LogWarning("[STARBASE-M4T2] raycast miss " + role + ": screenPoint=" + screenPoint + " screen=" + Screen.width + "x" + Screen.height + " wall=" + (Now - _boundAt).ToString("F2") + " size=" + rect.rect.size + " active=" + target.activeInHierarchy + " hits=[" + hitNames + "]");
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

        private static void Capture(string path, string label) { _suppressMetricsUntil = Now + 0.7f; ScreenCapture.CaptureScreenshot(path, 2); Debug.Log("[STARBASE-M4T2] capture requested: " + label + " -> " + path); }
        private static void Require(bool condition, string message) { if (!condition) { throw new InvalidOperationException(message); } }
        private static void Fail(string reason) { if (_exiting) { return; } _exiting = true; Time.timeScale = 1f; Debug.LogError("[STARBASE-M4T2] FAIL phase=" + _phase + " stage=" + _stage + ": " + reason); Finish(1); }
        private static void Finish(int exitCode) { _exiting = true; Time.timeScale = 1f; SessionState.SetBool(ActiveKey, false); if (_batchesRecorder.Valid) { _batchesRecorder.Dispose(); } EditorApplication.Exit(exitCode); }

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
            catch (Exception error) { Debug.LogWarning("[STARBASE-M4T2] Portrait GameView selection failed: " + error); }
        }
    }
}
