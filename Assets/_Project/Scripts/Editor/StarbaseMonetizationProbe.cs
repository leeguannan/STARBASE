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
using Starbase.Simulation.Flight;
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Recovery;
using TMPro;
using UnityEditor;
using UnityEditor.SceneManagement;
using Unity.Profiling;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.Profiling;
using UnityEngine.UI;

namespace Starbase.EditorTools
{
    /// <summary>
    /// M5-T1 real GUI Play Mode acceptance: drives the portrait GameView with GraphicRaycaster,
    /// inspects live layout geometry, watches the auto-save payload and flies two real settlements.
    /// </summary>
    [InitializeOnLoad]
    public static class StarbaseMonetizationProbe
    {
        private const string ActiveKey = "Starbase.MonetizationProbe.Active";
        private const string StartedKey = "Starbase.MonetizationProbe.Started";
        private const string ScenePath = "Assets/_Project/Scenes/00_Bootstrap.unity";
        private const string SaveKey = "starbase.progression.v1";
        private const string Tag = "[STARBASE-M5T1]";
        private const string Evidence = "/Users/gary/Workspace/STARBASE/docs/evidence/";
        private const BindingFlags Private = BindingFlags.Instance | BindingFlags.NonPublic;
        private const double DescentGuidance = 24.0;
        private const double ApproachGuidance = 8.0;
        private const double TerminalGuidance = 4.0;
        private const double TerminalGateMeters = 30.0;
        private const double ApproachGateMeters = 300.0;
        private const double TargetTouchdownSpeedMps = 1.2;

        private static readonly List<RaycastResult> Hits = new List<RaycastResult>(16);

        private static SpaceportRuntime _runtime;
        private static SaveManager _save;
        private static TelemetryHud _hud;
        private static ManualFlightOverlay _manualOverlay;
        private static PrecisionRecoveryOverlay _recoveryOverlay;
        private static ManualFlightController _manual;
        private static PrecisionRecoveryController _recovery;
        private static PipelineOrchestrator _orch;
        private static EditorMockPlatformService _mock;
        private static ProfilerRecorder _batchesRecorder;

        private static int _stage;
        private static bool _exiting;
        private static float _now;
        private static float _deadline;
        private static float _readyAt;
        private static float _stageAt;
        private static float _shotAt;
        private static float _ocStartWall;
        private static float _ocRequestWall;
        private static float _steadyStart;
        private static float _activeSteadyStart;
        private static double _ocStartRemaining;
        private static double _rateRemaining;
        private static long _saveCountAtBind;
        private static int _steadyPeak;
        private static int _activeSteadyPeak;
        private static int _steadySamples;
        private static bool _capturedTabs;
        private static bool _capturedFailure;
        private static bool _capturedActive;
        private static bool _capturedManual;
        private static bool _capturedRecovery;
        private static int _rayMisses;
        private static int _rayHits;
        private static int _claims;
        private static int _sharesVerified;
        private static string _report = "";
        private static long _ocRequestBefore;
        private static long _rewardedBeforeSuccess;
        private static long _rewardedBeforeManual;
        private static long _rewardedBeforeRecovery;
        private static long _manualReqBefore;
        private static long _manualShareBefore;
        private static long _recoveryReqBefore;
        private static long _recoveryShareBefore;
        private static bool _manualHeld;
        private static bool _stagingTapped;
        private static ManualFlightPhase _lastManualPhase;
        private static ManualFlightSettlement _manualSettlement;
        private static RecoverySettlement _recoverySettlement;
        private static bool _chargesSeeded;
        private static float _seedAt;
        private static float _manualStart;
        private static float _recoveryStart;
        private static float _returnAt;

        static StarbaseMonetizationProbe()
        {
            EditorApplication.update -= Tick;
            EditorApplication.update += Tick;
        }

        [MenuItem("STARBASE/M5-T1 Validation/WeChat IAA, Share, Haptics, Layout (GUI)")]
        public static void Begin()
        {
            if (EditorApplication.isPlaying) { throw new InvalidOperationException("Exit Play Mode before starting the M5-T1 probe."); }
            Time.timeScale = 1f;
            PlayerPrefs.DeleteKey(SaveKey);
            PlayerPrefs.Save();
            ResetState();
            ConfigurePortraitGameView();
            SessionState.SetBool(ActiveKey, true);
            SessionState.SetBool(StartedKey, false);
            EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);
            EditorApplication.EnterPlaymode();
            Debug.Log(Tag + " Queued M5-T1 GUI Play Mode validation on the real Bootstrap scene.");
        }

        private static void ResetState()
        {
            _runtime = null; _save = null; _hud = null; _manualOverlay = null; _recoveryOverlay = null;
            _manual = null; _recovery = null; _orch = null; _mock = null;
            if (_batchesRecorder.Valid) { _batchesRecorder.Dispose(); }
            _batchesRecorder = default(ProfilerRecorder);
            _stage = 0; _exiting = false; _now = 0f; _deadline = 0f; _readyAt = 0f; _stageAt = 0f; _shotAt = 0f;
            _ocStartWall = 0f; _steadyStart = 0f; _activeSteadyStart = 0f; _ocStartRemaining = 0.0; _rateRemaining = 0.0;
            _saveCountAtBind = 0L; _steadyPeak = 0; _activeSteadyPeak = 0; _steadySamples = 0;
            _capturedTabs = false; _capturedFailure = false; _capturedActive = false; _capturedManual = false; _capturedRecovery = false;
            _rayMisses = 0; _rayHits = 0; _claims = 0; _sharesVerified = 0; _report = "";
            _rewardedBeforeSuccess = 0L; _rewardedBeforeManual = 0L; _rewardedBeforeRecovery = 0L;
            _manualReqBefore = 0L; _manualShareBefore = 0L; _recoveryReqBefore = 0L; _recoveryShareBefore = 0L;
            _manualHeld = false; _stagingTapped = false; _lastManualPhase = ManualFlightPhase.Idle;
            _manualSettlement = null; _recoverySettlement = null; _chargesSeeded = false; _seedAt = 0f;
            _manualStart = 0f; _recoveryStart = 0f; _returnAt = 0f;
        }

        private static void Tick()
        {
            if (_exiting || !SessionState.GetBool(ActiveKey, false)) { return; }
            if (!EditorApplication.isPlaying) { return; }
            _now = (float)EditorApplication.timeSinceStartup;
            try
            {
                if (!SessionState.GetBool(StartedKey, false))
                {
                    SessionState.SetBool(StartedKey, true);
                    Debug.Log(Tag + " update loop entered; waiting for the real AsynchronousBootstrap runtime.");
                }
                if (_runtime == null)
                {
                    if (_now > _deadline)
                    {
                        _deadline = _now + 1f;
                        SpaceportRuntime found = UnityEngine.Object.FindObjectOfType<SpaceportRuntime>();
                        if (found == null) { return; }
                        SpaceportSceneEntry entry = UnityEngine.Object.FindObjectOfType<SpaceportSceneEntry>();
                        if (entry != null && entry.BootFailed) { throw new InvalidOperationException("Bootstrap failed: " + entry.LastError); }
                    }
                    BindWhenReady();
                    return;
                }
                _mock.PumpEditorAds();
                switch (_stage)
                {
                    case 10: DriveReady(); break;
                    default: DriveAfterBind(); break;
                }
            }
            catch (Exception error)
            {
                Fail("stage=" + _stage + " " + error.GetType().Name + ": " + error.Message + "\n" + error.StackTrace);
            }
        }

        private static void BindWhenReady()
        {
            SpaceportRuntime rt = UnityEngine.Object.FindObjectOfType<SpaceportRuntime>();
            if (rt == null || !rt.IsBound || rt.Hud == null || rt.SaveManager == null || rt.ManualFlight == null || rt.Recovery == null) { return; }
            _runtime = rt;
            _save = rt.SaveManager;
            _hud = rt.Hud;
            _orch = (PipelineOrchestrator)typeof(SaveManager).GetField("_orchestrator", Private).GetValue(_save);
            _manual = rt.ManualFlight;
            _recovery = rt.Recovery;
            _manualOverlay = rt.ManualFlightOverlay;
            _recoveryOverlay = rt.RecoveryOverlay;
            _mock = (EditorMockPlatformService)typeof(SpaceportRuntime).GetField("_platform", Private).GetValue(rt);
            if (_mock == null) { throw new InvalidOperationException("Runtime is not using EditorMockPlatformService in the editor."); }
            _saveCountAtBind = _save.SaveCount;
            _readyAt = _now + 2.2f;
            _deadline = _now + 210f;
            _stage = 10;
            Debug.Log(Tag + " BOOTSTRAP READY scene=" + UnityEngine.SceneManagement.SceneManager.GetActiveScene().name +
                      " package=Spaceport/Simulate rules=" + _orch.Rules.Monetization.AgeRatingLabel +
                      " pipelineOverclockSec=" + _orch.Rules.Monetization.Overclock.DurationSec +
                      " stackCapSec=" + _orch.Rules.Monetization.Overclock.StackCapSec +
                      " speed=" + _orch.Rules.Monetization.Overclock.SpeedMultiplier +
                      " hapticsDefault=" + _save.HapticsEnabled + " schema=" + SaveMigrationPipeline.CurrentVersion);
        }

        private static void DriveReady()
        {
            if (_now < _readyAt) { return; }
            Vector2 mainView = Handles.GetMainGameViewSize();
            Debug.Log(Tag + " GAMEVIEW hostPreview=" + Screen.width + "x" + Screen.height + " mainGameView=" + mainView.x.ToString("F0") + "x" + mainView.y.ToString("F0") + " target=1080x1920 @2x screenshot=2160x3840");
            Require(Screen.width > 0 && Screen.height > 0 && Screen.height > Screen.width, "GameView is not in portrait orientation: " + Screen.width + "x" + Screen.height);
            AuditLayoutAndTabs();
            Capture("m5-t1-03-drawer-tabs.png");
            _stage = 20;
        }

        private static void DriveAfterBind()
        {
            if (_now > _deadline) { throw new TimeoutException("Probe deadline exceeded at stage " + _stage); }
            switch (_stage)
            {
                case 20:
                    if (_now - _shotAt < 0.7f) { return; }
                    _steadyStart = _now; _steadyPeak = 0; _steadySamples = 0; _stage = 30;
                    return;
                case 30: SampleSteady(); return;
                case 31: BeginHapticsToggle(); return;
                case 32: VerifyHapticsDisabled(); return;
                case 33: EnableHapticsAgain(); return;
                case 34: VerifyHapticsEnabled(); return;
                case 40: ClickOverclockWith(RewardedAdResult.LoadFailed); return;
                case 41: VerifyOverclockFailure(); return;
                case 42:
                    if (_now - _shotAt < 0.45f) { return; }
                    ClickOverclockWith(RewardedAdResult.Cancelled); return;
                case 43: VerifyOverclockCancelled(); return;
                case 44: ClickOverclockSuccess(); return;
                case 45: VerifyOverclockActive(); return;
                case 46: VerifyCountdownRealTime(); return;
                case 47: SampleActiveSteady(); return;
                case 48: BeginOverclockSavePoll(); return;
                case 49: PollAutosave(true); return;
                case 80: DriveManualAscent(); return;
                case 81: VerifyManualSettlementAndClickBonus(); return;
                case 82: VerifyManualBonusReceipt(); return;
                case 83: VerifyManualBonusSingleUse(); return;
                case 84:
                    if (_now - _shotAt < 0.45f) { return; }
                    ClickManualShare(); return;
                case 85: VerifyManualShareAndReturn(); return;
                case 86:
                    if (_runtime.IsManualFlightFocused) { return; }
                    Debug.Log(Tag + " manual settlement returned to base after " + (_now - _returnAt).ToString("F2") + "s");
                    _stage = 100;
                    return;
                case 100: StartRecovery(); return;
                case 101: DriveRecoveryDescent(); return;
                case 102: VerifyRecoverySettlementAndClickBonus(); return;
                case 103: VerifyRecoveryBonusReceipt(); return;
                case 104: VerifyRecoveryBonusSingleUse(); return;
                case 105:
                    if (_now - _shotAt < 0.45f) { return; }
                    ClickRecoveryShare(); return;
                case 106: VerifyRecoveryShareAndFinish(); return;
                case 107: PollFinalSave(); return;
                default: throw new InvalidOperationException("Unknown probe stage " + _stage);
            }
        }

        // ------------------------------------------------------------------ geometry and tabs

        private static void AuditLayoutAndTabs()
        {
            Canvas hudCanvas = (Canvas)typeof(TelemetryHud).GetField("_canvas", Private).GetValue(_hud);
            Require(hudCanvas != null, "HUD canvas is missing.");
            RectTransform canvasRect = hudCanvas.transform as RectTransform;
            Rect canvas = WorldRect(canvasRect);
            Rect top = WorldRect(FindRect(canvasRect, "TelemetryPanel"));
            Rect ribbon = WorldRect(FindRect(canvasRect, "TelemetryRibbon"));
            Rect milestone = WorldRect(FindRect(canvasRect, "MilestoneProgressPanel"));
            Rect deck = WorldRect(FindRect(canvasRect, "FactoryControlDeck"));
            Require(_hud.MonetizationStrip != null && _hud.MonetizationStrip.activeInHierarchy, "MonetizationStrip is not active in the base HUD.");
            Rect strip = WorldRect((RectTransform)_hud.MonetizationStrip.transform);
            Require(Math.Abs(canvas.width - 1080f) <= 1f && Math.Abs(canvas.height - 1920f) <= 1f, "Canvas is not authored at 1080x1920: " + RectText(canvas));
            Require(strip.width > 900f && strip.height > 150f, "MonetizationStrip collapsed: " + RectText(strip));
            Require(!strip.Overlaps(top), "MonetizationStrip overlaps TelemetryPanel: strip=" + RectText(strip) + " top=" + RectText(top));
            Require(!strip.Overlaps(ribbon), "MonetizationStrip overlaps TelemetryRibbon: strip=" + RectText(strip) + " ribbon=" + RectText(ribbon));
            Require(!strip.Overlaps(milestone), "MonetizationStrip overlaps MilestoneProgressPanel: strip=" + RectText(strip) + " milestone=" + RectText(milestone));
            Require(!strip.Overlaps(deck), "MonetizationStrip overlaps FactoryControlDeck: strip=" + RectText(strip) + " deck=" + RectText(deck));
            Require(milestone.yMin >= ribbon.yMax - 0.5f || ribbon.yMin >= milestone.yMax - 0.5f || !milestone.Overlaps(ribbon), "Ribbon overlaps milestone.");
            Require(strip.yMax <= milestone.yMin + 0.5f, "Strip is not below the milestone panel: strip=" + RectText(strip) + " milestone=" + RectText(milestone));
            Require(strip.xMin >= canvas.xMin - 0.5f && strip.xMax <= canvas.xMax + 0.5f, "Strip extends outside the 1080 canvas: " + RectText(strip) + " canvas=" + RectText(canvas));
            Require(strip.yMin > deck.yMax, "Strip is not clearly above the bottom control deck.");
            Debug.Log(Tag + " LAYOUT canvas=" + RectText(canvas) + " top=" + RectText(top) + " ribbon=" + RectText(ribbon) +
                      " milestone=" + RectText(milestone) + " strip=" + RectText(strip) + " deck=" + RectText(deck) +
                      " overlapsTop=" + strip.Overlaps(top) + " overlapsRibbon=" + strip.Overlaps(ribbon) +
                      " overlapsMilestone=" + strip.Overlaps(milestone) + " overlapsDeck=" + strip.Overlaps(deck));

            TextMeshProUGUI age = _hud.AgeRatingText;
            Require(age != null && age.gameObject.activeInHierarchy, "Age rating label is missing.");
            age.ForceMeshUpdate();
            string ageText = age.GetParsedText();
            Require(ageText.Contains("CADPA 12+"), "CADPA 12+ label not visible in the top info strip: '" + ageText + "'");
            Require(!age.isTextTruncated, "CADPA label is truncated.");
            Debug.Log(Tag + " AGE_LABEL visible='" + ageText + "' truncated=" + age.isTextTruncated);

            Require(_hud.OverclockButton != null && _hud.OverclockButton.interactable, "Overclock button is not interactable.");
            Require(_hud.HapticsButton != null && _hud.HapticsButton.interactable, "Haptics button is not interactable.");
            string overclockCaption = Parsed(_hud.OverclockButton.GetComponentInChildren<TextMeshProUGUI>());
            Require(overclockCaption.Contains("WATCH AD") && overclockCaption.Contains("OPTIONAL"), "Overclock caption must mark WATCH AD / OPTIONAL: '" + overclockCaption + "'");
            Require(Parsed(_hud.HapticsButton.GetComponentInChildren<TextMeshProUGUI>()).Contains("VIBRATION: ON"), "Default haptics label is not ON.");
            Require(!_hud.AdFallbackToast.activeSelf, "Fallback toast should be hidden at rest.");
            Debug.Log(Tag + " CAPTION overclock='" + overclockCaption + "' haptics='" + Parsed(_hud.HapticsButton.GetComponentInChildren<TextMeshProUGUI>()) + "'");

            FieldInfo drawerPage = typeof(TelemetryHud).GetField("_drawerPage", Private);
            for (int i = 0; i < 8; i++)
            {
                Button tab = _hud.GetDrawerTabButton(i);
                TextMeshProUGUI label = _hud.GetDrawerTabLabel(i);
                Require(tab != null && label != null, "Drawer tab " + i + " is missing.");
                Require(tab.gameObject.activeInHierarchy && tab.interactable, "Drawer tab " + i + " is not clickable.");
                label.ForceMeshUpdate();
                Rect labelRect = WorldRect(label.rectTransform);
                Require(!label.isTextTruncated, "Drawer tab " + i + " '" + label.text + "' is truncated/ellipsized.");
                Require(label.text.Length > 0 && !label.text.Contains("…") && !label.text.Contains("..."), "Drawer tab " + i + " has ellipsis text: '" + label.text + "'");
                Require(labelRect.width > 0f && labelRect.height > 0f, "Drawer tab " + i + " label has no rendered box.");
                Require(labelRect.xMin >= canvas.xMin - 1f && labelRect.xMax <= canvas.xMax + 1f && labelRect.yMin >= canvas.yMin - 1f, "Drawer tab " + i + " label leaves the portrait canvas: " + RectText(labelRect));
                Require(label.rectTransform.rect.width > 0f && label.rectTransform.rect.height > 0f, "Drawer tab " + i + " rect is empty.");
                Require(label.rectTransform.rect.width >= label.preferredWidth - 0.5f || label.enableAutoSizing, "Drawer tab " + i + " preferred width " + label.preferredWidth + " exceeds rect " + label.rectTransform.rect.width);
                PointerEventData reach = RaycastAt(tab.gameObject, "tab" + i);
                Require(reach != null, "GraphicRaycaster cannot reach drawer tab " + i + " '" + label.text + "'.");
                _rayHits++;
                Debug.Log(Tag + " TAB index=" + i + " text='" + label.text + "' truncated=" + label.isTextTruncated + " interactable=" + tab.interactable +
                          " rect=" + RectText(labelRect) + " preferredW=" + label.preferredWidth.ToString("F1") + " raycast=hit");
            }
            // Six page tabs are switched through genuine uGUI pointer clicks. FLIGHT is exercised below through its real button; ZONE VIEW stays on one canvas.
            int[] pageTabs = new int[] { 1, 2, 3, 4, 5, 7 };
            for (int t = 0; t < pageTabs.Length; t++)
            {
                int i = pageTabs[t];
                Button tab = _hud.GetDrawerTabButton(i);
                bool hit;
                Require(TryPointerClick(tab, out hit) && hit, "Real pointer click failed on drawer tab " + i + ".");
                int page = (int)drawerPage.GetValue(_hud);
                int expectedPage = i == 7 ? 6 : i;
                Require(page == expectedPage, "Drawer tab " + i + " click selected page " + page + ", expected " + expectedPage + ".");
                Debug.Log(Tag + " TAB_CLICK index=" + i + " text='" + _hud.GetDrawerTabLabel(i).text + "' selectedPage=" + page);
            }
            bool restoredHit;
            Require(TryPointerClick(_hud.GetDrawerTabButton(5), out restoredHit) && restoredHit, "Could not restore FACTORIES page.");
            Require((int)drawerPage.GetValue(_hud) == 5, "FACTORIES page was not restored after the tab sweep.");
            _report += "GEOMETRY strip=" + RectText(strip) + " milestone=" + RectText(milestone) + " deck=" + RectText(deck) + " overlap=0; TABS 8/8 untruncated and reachable, six page tabs clicked; ";
        }

        private static void SampleSteady()
        {
            int batches;
            SampleBatches(out batches);
            if (batches > _steadyPeak) { _steadyPeak = batches; }
            _steadySamples++;
            if (_now - _steadyStart < 1.4f) { return; }
            Debug.Log(Tag + " STEADY_BASE samples=" + _steadySamples + " peakBatches=" + _steadyPeak + " limit=50");
            Require(_steadySamples >= 5 && _steadyPeak > 0, "No real render samples were recorded for the steady base HUD.");
            Require(_steadyPeak < 50, "Steady base HUD Batches " + _steadyPeak + " exceeded 49.");
            _report += "STEADY_BASE_BATCHES peak=" + _steadyPeak + "/" + _steadySamples + "samples; ";
            _stage = 31;
        }

        // ------------------------------------------------------------------ haptics and overclock

        private static void BeginHapticsToggle()
        {
            Require(_save.HapticsEnabled, "Haptics should start enabled.");
            int before = _mock.HapticCount;
            bool hit;
            Require(TryPointerClick(_hud.HapticsButton, out hit) && hit, "Real pointer click failed on VIBRATION toggle.");
            Require(!_save.HapticsEnabled, "VIBRATION toggle did not persist the OFF state.");
            Require(!_save.Vibrate(HapticStyle.Light), "Vibrate returned true while the user toggle was OFF.");
            Require(_mock.HapticCount == before, "Platform haptics fired while disabled.");
            _stage = 32;
        }

        private static void VerifyHapticsDisabled()
        {
            string caption = Parsed(_hud.HapticsButton.GetComponentInChildren<TextMeshProUGUI>());
            Require(caption.Contains("VIBRATION: OFF"), "Haptics caption did not update to OFF: '" + caption + "'");
            Debug.Log(Tag + " HAPTICS userToggle=OFF caption='" + caption + "' platformCalls=" + _mock.HapticCount + " vibrateBlocked=true");
            bool hit;
            Require(TryPointerClick(_hud.HapticsButton, out hit) && hit, "Second real pointer click failed on VIBRATION toggle.");
            Require(_save.HapticsEnabled, "VIBRATION toggle did not re-enable.");
            _stage = 33;
        }

        private static void EnableHapticsAgain()
        {
            // Let the HUD repaint the caption from the save generation before asserting it.
            _stage = 34;
        }

        private static void VerifyHapticsEnabled()
        {
            string caption = Parsed(_hud.HapticsButton.GetComponentInChildren<TextMeshProUGUI>());
            Require(caption.Contains("VIBRATION: ON"), "Haptics caption did not update back to ON: '" + caption + "'");
            int before = _mock.HapticCount;
            Require(_save.Vibrate(HapticStyle.Medium), "Vibrate should succeed when enabled.");
            Require(_mock.HapticCount == before + 1 && _mock.LastHapticStyle == HapticStyle.Medium, "Enabled haptics did not reach the platform.");
            _report += "HAPTICS toggle OFF/ON real clicks, platform gated; ";
            _stage = 40;
        }

        private static void ClickOverclockWith(RewardedAdResult outcome)
        {
            _ocRequestBefore = _mock.RewardedRequestCount;
            Require(_hud.OverclockButton.interactable, "Overclock button is not interactable before " + outcome + " attempt.");
            _mock.ScriptedAdOutcomes.Enqueue(outcome);
            bool hit;
            Require(TryPointerClick(_hud.OverclockButton, out hit) && hit, "GraphicRaycaster did not deliver the OVERCLOCK click.");
            Require(_mock.RewardedRequestCount == _ocRequestBefore + 1, "Expected exactly one SDK request for " + outcome + ".");
            _stage = outcome == RewardedAdResult.LoadFailed ? 41 : 43;
        }

        private static void VerifyOverclockFailure()
        {
            Require(_mock.LastRewardedOutcome == RewardedAdResult.LoadFailed && _save.LastRewardedOutcome == RewardedAdResult.LoadFailed, "LoadFailed was not propagated as a structured result.");
            Require(!_orch.IsOverclockActive && _orch.OverclockRemainingSec == 0.0, "LoadFailed must not activate overclock.");
            Require(_hud.OverclockButton.interactable, "Overclock offer was not kept after LoadFailed.");
            Require(_hud.AdFallbackToast.activeSelf, "LoadFailed did not show the fallback toast.");
            string toast = Parsed(_hud.AdFallbackToastText);
            Require(toast == "OVERCLOCK VIDEO UNAVAILABLE · FACTORIES NORMAL", "Unexpected LoadFailed toast: '" + toast + "'");
            Debug.Log(Tag + " OVERCLOCK_LOADFAILED toast='" + toast + "' active=" + _orch.IsOverclockActive + " remaining=" + _orch.OverclockRemainingSec.ToString("F1") + " retryInteractable=" + _hud.OverclockButton.interactable);
            Capture("m5-t1-01-overclock-loadfailed-toast.png");
            _report += "OVERCLOCK LoadFailed toast non-blocking + offer kept; ";
            _stage = 42;
        }

        private static void VerifyOverclockCancelled()
        {
            Require(_mock.LastRewardedOutcome == RewardedAdResult.Cancelled && _save.LastRewardedOutcome == RewardedAdResult.Cancelled, "Cancelled was not propagated as a structured result.");
            Require(!_orch.IsOverclockActive && _orch.OverclockRemainingSec == 0.0, "Cancelled must not activate overclock.");
            Require(_hud.AdFallbackToast.activeSelf, "Cancelled did not show the fallback toast.");
            string toast = Parsed(_hud.AdFallbackToastText);
            Require(toast == "OVERCLOCK CANCELLED · NO EFFECT · PLAY ON", "Unexpected Cancelled toast: '" + toast + "'");
            Debug.Log(Tag + " OVERCLOCK_CANCELLED toast='" + toast + "' active=" + _orch.IsOverclockActive + " remaining=" + _orch.OverclockRemainingSec.ToString("F1"));
            _report += "OVERCLOCK Cancelled toast; ";
            _stage = 44;
        }

        private static void ClickOverclockSuccess()
        {
            _ocRequestBefore = _mock.RewardedRequestCount;
            _rewardedBeforeSuccess = _save.RewardedCompletedCount;
            _ocRequestWall = _now;
            _mock.ScriptedAdOutcomes.Enqueue(RewardedAdResult.Completed);
            bool hit;
            Require(TryPointerClick(_hud.OverclockButton, out hit) && hit, "OVERCLOCK success click was not delivered.");
            Require(_mock.RewardedRequestCount == _ocRequestBefore + 1, "Success attempt did not reach the SDK exactly once.");
            _stage = 45;
        }

        private static void VerifyOverclockActive()
        {
            Require(_mock.LastRewardedOutcome == RewardedAdResult.Completed && _save.LastRewardedOutcome == RewardedAdResult.Completed, "Completed callback not observed by save manager.");
            Require(_orch.IsOverclockActive, "Completed overclock did not activate.");
            Require(_orch.OverclockRemainingSec > 895.0 && _orch.OverclockRemainingSec <= 900.0, "Overclock did not start at the configured 900s: " + _orch.OverclockRemainingSec);
            Require(Math.Abs(_orch.OverclockSpeedMultiplier - 2.0) < 1e-9, "Overclock speed multiplier is not 2x.");
            Require(_save.RewardedCompletedCount == _rewardedBeforeSuccess + 1, "Completed reward count was not credited exactly once.");
            string status = Parsed(_hud.OverclockStatusText);
            if (!status.Contains("OVERCLOCK x2"))
            {
                Require(_now - _ocRequestWall < 1.5f, "Overclock HUD status did not repaint to the live countdown: '" + status + "'");
                return;
            }
            Require(status.Contains(":"), "Overclock countdown lacks a clock: '" + status + "'");
            _ocStartRemaining = _orch.OverclockRemainingSec;
            _ocStartWall = _now;
            Debug.Log(Tag + " OVERCLOCK_ACTIVE remaining=" + _ocStartRemaining.ToString("F2") + " multiplier=" + _orch.OverclockSpeedMultiplier +
                      " status='" + status + "' rewardedCount=" + _save.RewardedCompletedCount + " sdkRequests=" + _mock.RewardedRequestCount);
            Capture("m5-t1-02-overclock-active.png");
            _report += "OVERCLOCK Completed 900s x2 status='" + status.Trim() + "'; ";
            _stage = 46;
        }

        private static void VerifyCountdownRealTime()
        {
            if (_now - _ocStartWall < 1.5f) { return; }
            double elapsed = _now - _ocStartWall;
            double remaining = _orch.OverclockRemainingSec;
            double drop = _ocStartRemaining - remaining;
            Require(_orch.IsOverclockActive && _orch.OverclockSpeedMultiplier == 2.0, "Overclock ended unexpectedly during the real-time sample.");
            Require(drop > elapsed * 0.70 && drop <= elapsed * 1.35 + 0.35, "Countdown did not track real elapsed seconds: wall=" + elapsed.ToString("F3") + " drop=" + drop.ToString("F3"));
            string status = Parsed(_hud.OverclockStatusText);
            Require(status.StartsWith("OVERCLOCK x2") && status.Contains(":"), "Countdown status disappeared while active: '" + status + "'");
            Debug.Log(Tag + " OVERCLOCK_COUNTDOWN wallElapsed=" + elapsed.ToString("F3") + "s remainingDrop=" + drop.ToString("F3") + "s remaining=" + remaining.ToString("F2") + " status='" + status + "'");
            _report += "countdown realtime drop=" + drop.ToString("F2") + "s/" + elapsed.ToString("F2") + "s; ";
            _activeSteadyStart = _now; _activeSteadyPeak = 0; _steadySamples = 0; _stage = 47;
        }

        private static void SampleActiveSteady()
        {
            int batches;
            SampleBatches(out batches);
            if (batches > _activeSteadyPeak) { _activeSteadyPeak = batches; }
            _steadySamples++;
            if (_now - _activeSteadyStart < 1.3f) { return; }
            Debug.Log(Tag + " STEADY_ACTIVE samples=" + _steadySamples + " peakBatches=" + _activeSteadyPeak + " limit=50");
            Require(_steadySamples >= 5 && _activeSteadyPeak > 0, "No render samples recorded while the overclock strip was live.");
            Require(_activeSteadyPeak < 50, "Steady HUD Batches with live overclock countdown was " + _activeSteadyPeak + ".");
            _report += "STEADY_ACTIVE_BATCHES peak=" + _activeSteadyPeak + "; ";
            _stage = 48;
        }

        private static void BeginOverclockSavePoll()
        {
            _stageAt = _now;
            _saveCountAtBind = _save.SaveCount;
            _stage = 49;
        }

        private static void PollAutosave(bool afterOverclock)
        {
            string raw = PlayerPrefs.GetString(SaveKey, "");
            bool ok = false;
            SaveData snapshot = null;
            if (!string.IsNullOrEmpty(raw) && _save.SaveCount > _saveCountAtBind && _save.LastSaveError == null)
            {
                try { snapshot = SaveSerializer.Deserialize(raw); ok = snapshot != null; }
                catch (Exception) { ok = false; }
            }
            if (!ok || snapshot.SchemaVersion != 6 || !snapshot.Monetization.HapticsEnabled || snapshot.Monetization.OverclockRemainingSec <= 0.0)
            {
                Require(_now - _stageAt < 8f, "Autosave did not persist a Schema v6 snapshot with remaining overclock and haptics. saves=" + _save.SaveCount + " error=" + _save.LastSaveError + " rawLen=" + raw.Length);
                return;
            }
            Debug.Log(Tag + " AUTOSAVE schema=" + snapshot.SchemaVersion + " saves=" + _save.SaveCount + " remaining=" + snapshot.Monetization.OverclockRemainingSec.ToString("F2") +
                      " haptics=" + snapshot.Monetization.HapticsEnabled + " rewarded=" + snapshot.Monetization.RewardedCompleted + " declines=" + snapshot.Monetization.RewardedDeclined +
                      " shares=" + snapshot.Monetization.SharesCount + " inviter='" + snapshot.Monetization.InviteSource + "' saveError=" + (_save.LastSaveError ?? "none"));
            _report += "AUTOSAVE schema=v6 remainingSaved=" + snapshot.Monetization.OverclockRemainingSec.ToString("F1") + " hapticsSaved=true saveError=none; ";
            _stage = 80;
        }

        // ------------------------------------------------------------------ real manual flight settlement

        private static void DriveManualAscent()
        {
            if (_manualSettlement == null && !_manualOverlay.IsFocused)
            {
                if (_now - _stageAt < 0.25f) { return; }
                _manualStart = _now;
                Require(_hud.ManualFlightButton.interactable, "HUD FLIGHT tab is not interactable.");
                bool hit;
                Require(TryPointerClick(_hud.ManualFlightButton, out hit) && hit, "GraphicRaycaster did not deliver the FLIGHT tab click.");
                _stageAt = _now;
                Debug.Log(Tag + " MANUAL_FLIGHT clicked from the real bottom tab; attempt=" + _manual.AttemptId + " phase=" + _manual.Phase);
                return;
            }
            if (!_manualOverlay.IsFocused || _manualSettlement != null) { return; }
            ManualFlightPhase phase = _manual.Phase;
            ManualFlightRules rules = _manual.Rules;
            if (phase != _lastManualPhase)
            {
                _lastManualPhase = phase;
                _manualHeld = false;
                _stagingTapped = false;
                Debug.Log(Tag + " MANUAL_PHASE " + phase + " at +" + (_now - _manualStart).ToString("F2") + "s altitudeKm=" + _manual.CurrentAltitudeKm.ToString("F3"));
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
                Debug.Log(Tag + " MANUAL_SETTLED attempt=" + _manualSettlement.AttemptId + " grade=" + _manualSettlement.Grade + " heightKm=" + _manualSettlement.HManualKm.ToString("F2") +
                          " cashReward=" + _manualSettlement.CashReward.ToDouble().ToString("F2") + " scienceReward=" + _manualSettlement.ScienceReward.ToString("F1") +
                          " M_ignition=" + _manual.MIgnition.ToString("F4") + " M_maxQ=" + _manual.MMaxQ.ToString("F4") + " M_staging=" + _manual.MStaging.ToString("F4") +
                          " wall=" + (_now - _manualStart).ToString("F1") + "s");
                _stage = 81;
            }
        }

        private static void VerifyManualSettlementAndClickBonus()
        {
            Require(_manualSettlement != null && _manualOverlay.Controller.Settlement != null, "Manual settlement receipt is missing.");
            Require(_manualSettlement.Grade == ManualFlightGrade.S, "Piloted ascent did not reach an S grade: " + _manualSettlement.Grade);
            ManualFlightSettlement offer = _orch.PendingManualFlightBonusOffer;
            Require(offer != null && offer.AttemptId == _manualSettlement.AttemptId, "Manual settlement has no pending optional 2x offer.");
            Button bonus = _manualOverlay.OptionalDoubleRewardButton;
            Require(bonus != null && bonus.interactable && bonus.gameObject.activeInHierarchy, "Settlement OPTIONAL 2x button is not clickable.");
            string caption = Parsed(bonus.GetComponentInChildren<TextMeshProUGUI>());
            Require(caption.Contains("OPTIONAL") || caption.Contains("WATCH AD"), "Settlement bonus button does not advertise its optional ad: '" + caption + "'");
            Require(bonus.GetComponentInParent<Canvas>() != null && bonus.GetComponentInParent<Canvas>().rootCanvas != null, "Settlement button is outside the UI canvas.");
            _manualReqBefore = _mock.RewardedRequestCount;
            _rewardedBeforeManual = _save.RewardedCompletedCount;
            _mock.ScriptedAdOutcomes.Enqueue(RewardedAdResult.Completed);
            bool hit;
            Require(TryPointerClick(bonus, out hit) && hit, "GraphicRaycaster did not deliver the manual settlement OPTIONAL 2x click.");
            Require(_mock.RewardedRequestCount == _manualReqBefore + 1, "Manual bonus click did not reach the SDK once.");
            Debug.Log(Tag + " MANUAL_BONUS_CLICK caption='" + caption + "' sdkRequests=" + (_mock.RewardedRequestCount - _manualReqBefore));
            _stage = 82;
        }

        private static void VerifyManualBonusReceipt()
        {
            FlightRewardBonusReceipt receipt = _orch.LastFlightBonusReceipt;
            Require(receipt != null && receipt.AttemptId == _manualSettlement.AttemptId && !receipt.IsRecovery, "Manual 2x receipt missing or belongs to another attempt.");
            Require(Math.Abs(receipt.Multiplier - 2.0) < 1e-9, "Configured flight bonus multiplier is not 2x.");
            double baseCash = _manualSettlement.CashReward.ToDouble();
            double bonusCash = receipt.BonusCash.ToDouble();
            double totalCash = receipt.TotalCash.ToDouble();
            double baseScience = _manualSettlement.ScienceReward;
            Require(bonusCash > 0.0 && Math.Abs(bonusCash - baseCash) <= Math.Max(0.01, baseCash * 1e-9) && Math.Abs(totalCash - _orch.Economy.Cash.ToDouble()) <= Math.Max(0.01, totalCash * 1e-9) && Math.Abs(receipt.TotalScience - _orch.Economy.Science) <= Math.Max(1e-6, Math.Abs(receipt.TotalScience) * 1e-9), "Manual bonus receipt does not match the credited delta and wallet totals: base=" + baseCash + " bonus=" + bonusCash + " total=" + totalCash);
            Require(Math.Abs(receipt.BonusScience - baseScience) <= Math.Max(1e-6, baseScience * 1e-9), "Manual bonus science does not equal the credited base science.");
            Require(_orch.PendingManualFlightBonusOffer == null, "Manual 2x offer was not consumed.");
            Require(_save.RewardedCompletedCount == _rewardedBeforeManual + 1, "Manual Completed reward was not counted exactly once.");
            _claims++;
            Debug.Log(Tag + " MANUAL_BONUS_GRANTED attempt=" + receipt.AttemptId + " baseCash=" + baseCash.ToString("F2") + " bonusCash=" + bonusCash.ToString("F2") + " totalCash=" + totalCash.ToString("F2") +
                      " baseScience=" + baseScience.ToString("F1") + " bonusScience=" + receipt.BonusScience.ToString("F1") + " rewardedCount=" + _save.RewardedCompletedCount);
            _stage = 83;
        }

        private static void VerifyManualBonusSingleUse()
        {
            Button bonus = _manualOverlay.OptionalDoubleRewardButton;
            long requests = _mock.RewardedRequestCount;
            long rewarded = _save.RewardedCompletedCount;
            Require(!bonus.interactable, "Manual OPTIONAL 2x button stayed interactable after its single claim.");
            bool hit;
            Require(!TryPointerClick(bonus, out hit) && !hit, "Disabled manual bonus button still accepted a raycast click.");
            FlightRewardBonusReceipt replay;
            Require(!_orch.TryClaimManualFlightBonus(_manualSettlement.AttemptId, out replay) && replay == null, "Direct replay of the manual bonus attempt was granted again.");
            Require(_mock.RewardedRequestCount == requests && _save.RewardedCompletedCount == rewarded, "Replay touched the SDK or reward counters.");
            Debug.Log(Tag + " MANUAL_BONUS_REPLAY_BLOCKED interactable=" + bonus.interactable + " sdkDelta=0 rewardedDelta=0 directClaim=false");
            _report += "MANUAL_S grade=" + _manualSettlement.Grade + " baseCash=" + _manualSettlement.CashReward.ToDouble().ToString("F2") + " bonusCash=" + _orch.LastFlightBonusReceipt.BonusCash.ToDouble().ToString("F2") + " replayBlocked=true; ";
            Capture("m5-t1-04-manual-settlement-bonus.png");
            _stage = 84;
        }

        private static void ClickManualShare()
        {
            Button share = _manualOverlay.ShareRecordButton;
            Require(share != null && share.interactable && share.gameObject.activeInHierarchy, "Manual SHARE RECORD button is not clickable.");
            _manualShareBefore = _mock.ShareCallCount;
            bool hit;
            Require(TryPointerClick(share, out hit) && hit, "GraphicRaycaster did not deliver the manual SHARE RECORD click.");
            Debug.Log(Tag + " MANUAL_SHARE_CLICK caption='" + Parsed(share.GetComponentInChildren<TextMeshProUGUI>()) + "' calls=" + (_mock.ShareCallCount - _manualShareBefore));
            _stage = 85;
        }

        private static void VerifyManualShareAndReturn()
        {
            Require(_mock.ShareCallCount == _manualShareBefore + 1, "Manual SHARE RECORD did not call ShareAppMessage exactly once.");
            Require(_mock.LastShareTitle.Length > 0 && _mock.LastSharePlacement == "record", "Manual share title/placement not recorded by EditorMockPlatformService.");
            Require(_mock.LastShareQuery.Contains("inviterRecordKm=") && _mock.LastShareQuery.Contains("tier="), "Manual share query lacks inviterRecordKm/tier: '" + _mock.LastShareQuery + "'");
            _sharesVerified++;
            Debug.Log(Tag + " MANUAL_SHARE_RECORDED title='" + _mock.LastShareTitle + "' query='" + _mock.LastShareQuery + "' mockShareCalls=" + _mock.ShareCallCount);
            _report += "MANUAL_SHARE query='" + _mock.LastShareQuery + "'; ";
            Button back = _manualOverlay.ReturnButton;
            _returnAt = _now;
            bool hit;
            Require(TryPointerClick(back, out hit) && hit, "GraphicRaycaster did not deliver the manual RETURN click.");
            _stage = 86;
        }

        // ------------------------------------------------------------------ real recovery settlement

        private static void StartRecovery()
        {
            if (!_chargesSeeded)
            {
                _chargesSeeded = true;
                _seedAt = _now;
                FieldInfo charges = typeof(PipelineOrchestrator).GetField("_recoveryCharges", Private);
                Require(charges != null, "Recovery charge fixture field not found.");
                charges.SetValue(_orch, 3);
                Debug.Log(Tag + " RECOVERY_FIXTURE seeded 3 earned-style cells for the controlled descent.");
                return;
            }
            if (_now - _seedAt < 0.25f) { return; }
            Require(_orch.RecoveryCharges > 0, "Recovery fixture did not hold a charge.");
            Button launch = _hud.RecoveryButton;
            Require(launch != null && launch.interactable && launch.gameObject.activeInHierarchy, "HUD LAUNCH RECOVERY is not clickable.");
            int before = _orch.RecoveryCharges;
            _mock.ScriptedAdOutcomes.Clear();
            bool hit;
            Require(TryPointerClick(launch, out hit) && hit, "GraphicRaycaster did not deliver the LAUNCH RECOVERY click.");
            Require(_orch.RecoveryCharges == before - 1, "Starting recovery did not spend exactly one cell.");
            _recoveryStart = _now;
            Debug.Log(Tag + " RECOVERY_STARTED from real HUD button; attempt=" + _recovery.AttemptId + " phase=" + _recovery.Phase + " cells=" + _orch.RecoveryCharges);
            _stage = 101;
        }

        private static void DriveRecoveryDescent()
        {
            if (_recovery.Settlement != null && _recoveryOverlay.IsFocused)
            {
                _recoverySettlement = _recovery.Settlement;
                Debug.Log(Tag + " RECOVERY_SETTLED attempt=" + _recoverySettlement.AttemptId + " grade=" + _recoverySettlement.Grade + " failure=" + _recoverySettlement.FailureReason +
                          " speed=" + _recoverySettlement.TouchdownSpeedMps.ToString("F3") + " lateral=" + _recoverySettlement.LateralOffsetMeters.ToString("F3") +
                          " fuel=" + _recovery.Fuel.ToString("F2") + " cashReward=" + _recoverySettlement.CashReward.ToDouble().ToString("F2") + " scienceReward=" + _recoverySettlement.ScienceReward.ToString("F1") +
                          " wall=" + (_now - _recoveryStart).ToString("F1") + "s");
                _stage = 102;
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

        private static void VerifyRecoverySettlementAndClickBonus()
        {
            Require(_recoverySettlement != null && _recoveryOverlay.Controller.Settlement != null, "Recovery settlement receipt is missing.");
            Require(_recoverySettlement.IsCatch && _recoverySettlement.Grade == RecoveryGrade.S && _recoverySettlement.FailureReason == RecoveryFailureReason.None, "Controlled descent was not a clean S recovery: " + _recoverySettlement.Grade + "/" + _recoverySettlement.FailureReason);
            RecoverySettlement offer = _orch.PendingRecoveryBonusOffer;
            Require(offer != null && offer.AttemptId == _recoverySettlement.AttemptId, "Recovery settlement has no pending optional 2x offer.");
            Button bonus = _recoveryOverlay.OptionalDoubleRewardButton;
            Require(bonus != null && bonus.interactable && bonus.gameObject.activeInHierarchy, "Recovery OPTIONAL 2x button is not clickable.");
            string caption = Parsed(bonus.GetComponentInChildren<TextMeshProUGUI>());
            Require(caption.Contains("OPTIONAL") || caption.Contains("WATCH AD"), "Recovery bonus button does not advertise its optional ad: '" + caption + "'");
            _recoveryReqBefore = _mock.RewardedRequestCount;
            _rewardedBeforeRecovery = _save.RewardedCompletedCount;
            _mock.ScriptedAdOutcomes.Enqueue(RewardedAdResult.Completed);
            bool hit;
            Require(TryPointerClick(bonus, out hit) && hit, "GraphicRaycaster did not deliver the recovery OPTIONAL 2x click.");
            Require(_mock.RewardedRequestCount == _recoveryReqBefore + 1, "Recovery bonus click did not reach the SDK once.");
            Debug.Log(Tag + " RECOVERY_BONUS_CLICK caption='" + caption + "' sdkRequests=" + (_mock.RewardedRequestCount - _recoveryReqBefore));
            _stage = 103;
        }

        private static void VerifyRecoveryBonusReceipt()
        {
            FlightRewardBonusReceipt receipt = _orch.LastFlightBonusReceipt;
            Require(receipt != null && receipt.AttemptId == _recoverySettlement.AttemptId && receipt.IsRecovery, "Recovery 2x receipt missing or belongs to another attempt.");
            Require(Math.Abs(receipt.Multiplier - 2.0) < 1e-9, "Configured recovery bonus multiplier is not 2x.");
            double baseCash = _recoverySettlement.CashReward.ToDouble();
            double bonusCash = receipt.BonusCash.ToDouble();
            double totalCash = receipt.TotalCash.ToDouble();
            Require(bonusCash > 0.0 && Math.Abs(bonusCash - baseCash) <= Math.Max(0.01, baseCash * 1e-9) && Math.Abs(totalCash - _orch.Economy.Cash.ToDouble()) <= Math.Max(0.01, totalCash * 1e-9) && Math.Abs(receipt.TotalScience - _orch.Economy.Science) <= Math.Max(1e-6, Math.Abs(receipt.TotalScience) * 1e-9), "Recovery bonus receipt does not match the credited delta and wallet totals: base=" + baseCash + " bonus=" + bonusCash + " total=" + totalCash);
            Require(Math.Abs(receipt.BonusScience - _recoverySettlement.ScienceReward) <= Math.Max(1e-6, _recoverySettlement.ScienceReward * 1e-9), "Recovery bonus science does not equal the credited base science.");
            Require(_orch.PendingRecoveryBonusOffer == null, "Recovery 2x offer was not consumed.");
            Require(_save.RewardedCompletedCount == _rewardedBeforeRecovery + 1, "Recovery Completed reward was not counted exactly once.");
            _claims++;
            Debug.Log(Tag + " RECOVERY_BONUS_GRANTED attempt=" + receipt.AttemptId + " baseCash=" + baseCash.ToString("F2") + " bonusCash=" + bonusCash.ToString("F2") + " totalCash=" + totalCash.ToString("F2") +
                      " baseScience=" + _recoverySettlement.ScienceReward.ToString("F1") + " bonusScience=" + receipt.BonusScience.ToString("F1") + " rewardedCount=" + _save.RewardedCompletedCount);
            _stage = 104;
        }

        private static void VerifyRecoveryBonusSingleUse()
        {
            Button bonus = _recoveryOverlay.OptionalDoubleRewardButton;
            long requests = _mock.RewardedRequestCount;
            long rewarded = _save.RewardedCompletedCount;
            Require(!bonus.interactable, "Recovery OPTIONAL 2x button stayed interactable after its single claim.");
            bool hit;
            Require(!TryPointerClick(bonus, out hit) && !hit, "Disabled recovery bonus button still accepted a raycast click.");
            FlightRewardBonusReceipt replay;
            Require(!_orch.TryClaimRecoveryBonus(_recoverySettlement.AttemptId, out replay) && replay == null, "Direct replay of the recovery bonus attempt was granted again.");
            Require(_mock.RewardedRequestCount == requests && _save.RewardedCompletedCount == rewarded, "Recovery replay touched the SDK or reward counters.");
            Debug.Log(Tag + " RECOVERY_BONUS_REPLAY_BLOCKED interactable=" + bonus.interactable + " sdkDelta=0 rewardedDelta=0 directClaim=false");
            _report += "RECOVERY_S grade=" + _recoverySettlement.Grade + " baseCash=" + _recoverySettlement.CashReward.ToDouble().ToString("F2") + " bonusCash=" + _orch.LastFlightBonusReceipt.BonusCash.ToDouble().ToString("F2") +
                       " speed=" + _recoverySettlement.TouchdownSpeedMps.ToString("F2") + " lateral=" + _recoverySettlement.LateralOffsetMeters.ToString("F2") + " replayBlocked=true; ";
            _mock.ScriptedAdOutcomes.Clear();
            Capture("m5-t1-05-recovery-settlement-bonus.png");
            _stage = 105;
        }

        private static void ClickRecoveryShare()
        {
            Button share = _recoveryOverlay.ShareRecordButton;
            Require(share != null && share.interactable && share.gameObject.activeInHierarchy, "Recovery SHARE RECORD button is not clickable.");
            _recoveryShareBefore = _mock.ShareCallCount;
            bool hit;
            Require(TryPointerClick(share, out hit) && hit, "GraphicRaycaster did not deliver the recovery SHARE RECORD click.");
            Debug.Log(Tag + " RECOVERY_SHARE_CLICK caption='" + Parsed(share.GetComponentInChildren<TextMeshProUGUI>()) + "' calls=" + (_mock.ShareCallCount - _recoveryShareBefore));
            _stage = 106;
        }

        private static void VerifyRecoveryShareAndFinish()
        {
            Require(_mock.ShareCallCount == _recoveryShareBefore + 1, "Recovery SHARE RECORD did not call ShareAppMessage exactly once.");
            Require(_mock.LastShareTitle.Length > 0 && _mock.LastSharePlacement == "record", "Recovery share title/placement not recorded by EditorMockPlatformService.");
            Require(_mock.LastShareQuery.Contains("inviterRecordKm=") && _mock.LastShareQuery.Contains("tier=") && _mock.LastShareQuery.Contains("milestoneId="), "Recovery share query lacks inviterRecordKm/tier/milestoneId: '" + _mock.LastShareQuery + "'");
            _sharesVerified++;
            Require(_claims == 2 && _sharesVerified == 2, "Expected exactly two successful optional claims and two shares, got claims=" + _claims + " shares=" + _sharesVerified);
            Debug.Log(Tag + " RECOVERY_SHARE_RECORDED title='" + _mock.LastShareTitle + "' query='" + _mock.LastShareQuery + "' mockShareCalls=" + _mock.ShareCallCount);
            _report += "RECOVERY_SHARE query='" + _mock.LastShareQuery + "'; ";
            _stageAt = _now;
            _stage = 107;
        }

        private static void PollFinalSave()
        {
            string raw = PlayerPrefs.GetString(SaveKey, "");
            SaveData snapshot = null;
            bool ok = false;
            if (!string.IsNullOrEmpty(raw) && _save.SaveCount > _saveCountAtBind && _save.LastSaveError == null)
            {
                try { snapshot = SaveSerializer.Deserialize(raw); ok = snapshot != null; }
                catch (Exception) { ok = false; }
            }
            if (!ok || snapshot.SchemaVersion != 6 || snapshot.Monetization.SharesCount < 2 || snapshot.Monetization.RewardedCompleted < 3 || !snapshot.Monetization.HapticsEnabled || snapshot.Monetization.OverclockRemainingSec <= 0.0)
            {
                Require(_now - _stageAt < 10f, "Final autosave did not persist share/reward counters and live overclock. saves=" + _save.SaveCount + " error=" + _save.LastSaveError + " rawLen=" + raw.Length);
                return;
            }
            Require(_rayMisses == 0, "GraphicRaycaster misses were recorded: " + _rayMisses);
            Debug.Log(Tag + " AUTOSAVE_FINAL schema=" + snapshot.SchemaVersion + " saves=" + _save.SaveCount + " remaining=" + snapshot.Monetization.OverclockRemainingSec.ToString("F2") +
                      " haptics=" + snapshot.Monetization.HapticsEnabled + " rewardedCompleted=" + snapshot.Monetization.RewardedCompleted + " declined=" + snapshot.Monetization.RewardedDeclined +
                      " shares=" + snapshot.Monetization.SharesCount + " inviter='" + snapshot.Monetization.InviteSource + "' saveError=" + (_save.LastSaveError ?? "none"));
            _report += "FINAL_AUTOSAVE shares=" + snapshot.Monetization.SharesCount + " rewardedCompleted=" + snapshot.Monetization.RewardedCompleted + " declined=" + snapshot.Monetization.RewardedDeclined + "; ";
            Debug.Log(Tag + " PASS rayHits=" + _rayHits + " previewMappedClicks=" + _zoomedPointerFrames + " rayMisses=" + _rayMisses + " sdkRewardedRequests=" + _mock.RewardedRequestCount + " mockShareCalls=" + _mock.ShareCallCount +
                      " platformHaptics=" + _mock.HapticCount + " claims=" + _claims + " shares=" + _sharesVerified + " | " + _report);
            Finish(0);
        }

        // ------------------------------------------------------------------ helpers

        private static RectTransform FindRect(Transform root, string name)
        {
            Transform found = FindDeep(root, name);
            Require(found != null, "HUD object '" + name + "' not found.");
            RectTransform rect = found as RectTransform;
            Require(rect != null, "HUD object '" + name + "' has no RectTransform.");
            return rect;
        }

        private static Transform FindDeep(Transform root, string name)
        {
            if (root == null) { return null; }
            if (root.name == name) { return root; }
            for (int i = 0; i < root.childCount; i++)
            {
                Transform found = FindDeep(root.GetChild(i), name);
                if (found != null) { return found; }
            }
            return null;
        }

        private static Rect WorldRect(RectTransform rect)
        {
            Vector3[] corners = new Vector3[4];
            rect.GetWorldCorners(corners);
            float minX = corners[0].x, maxX = corners[0].x, minY = corners[0].y, maxY = corners[0].y;
            for (int i = 1; i < 4; i++)
            {
                minX = Math.Min(minX, corners[i].x); maxX = Math.Max(maxX, corners[i].x);
                minY = Math.Min(minY, corners[i].y); maxY = Math.Max(maxY, corners[i].y);
            }
            return new Rect(minX, minY, maxX - minX, maxY - minY);
        }

        private static string RectText(Rect rect)
        {
            return "[x=" + rect.xMin.ToString("F1") + ".." + rect.xMax.ToString("F1") + ",y=" + rect.yMin.ToString("F1") + ".." + rect.yMax.ToString("F1") + "]";
        }

        private static string Parsed(TextMeshProUGUI text)
        {
            Require(text != null, "Expected a TMP label.");
            text.ForceMeshUpdate();
            return text.GetParsedText();
        }

        private static void SampleBatches(out int batches)
        {
            if (!_batchesRecorder.Valid)
            {
                _batchesRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Batches Count", 15);
            }
            batches = _batchesRecorder.Valid ? (int)_batchesRecorder.LastValue : -1;
        }

        private static void Capture(string fileName)
        {
            string path = Evidence + fileName;
            _shotAt = _now;
            ScreenCapture.CaptureScreenshot(path, 2);
            Debug.Log(Tag + " SHOT " + path + " at=" + _now.ToString("F2"));
        }

        private static PointerEventData RaycastAt(GameObject target, string role)
        {
            if (target == null || EventSystem.current == null) { _rayMisses++; return null; }
            RectTransform rect = target.transform as RectTransform;
            if (rect == null) { _rayMisses++; return null; }
            Canvas canvas = target.GetComponentInParent<Canvas>();
            Camera camera = canvas != null && canvas.renderMode != RenderMode.ScreenSpaceOverlay ? canvas.worldCamera : null;
            Vector3 worldPoint = rect.TransformPoint(rect.rect.center);
            Vector2 screenPoint = RectTransformUtility.WorldToScreenPoint(camera, worldPoint);
            string clampInfo = "";
            if (camera == null && (screenPoint.x < 4f || screenPoint.x > Screen.width - 4f || screenPoint.y < 4f || screenPoint.y > Screen.height - 4f))
            {
                // The headless Tuanjie GameView previews only a 642x1146 host crop. For controls authored outside that crop,
                // temporarily zoom the real overlay canvas just for the pointer frame so GraphicRaycaster receives an in-viewport ray.
                PointerEventData zoomed = RaycastThroughZoomedCanvas(target, rect, canvas, role, screenPoint);
                if (zoomed != null) { _zoomedPointerFrames++; }
                return zoomed;
            }
            if (camera == null)
            {
                // Tuanjie's batch GameView previews the authored 1080x1920 canvas inside a smaller host window.
                // Map the logical pointer into the visible preview rectangle before feeding the real raycaster.
                Vector2 a = RectTransformUtility.WorldToScreenPoint(null, rect.TransformPoint(new Vector3(rect.rect.xMin, rect.rect.yMin, 0f)));
                Vector2 b = RectTransformUtility.WorldToScreenPoint(null, rect.TransformPoint(new Vector3(rect.rect.xMax, rect.rect.yMax, 0f)));
                float minX = Mathf.Min(a.x, b.x), maxX = Mathf.Max(a.x, b.x), minY = Mathf.Min(a.y, b.y), maxY = Mathf.Max(a.y, b.y);
                float visibleMinX = Mathf.Max(minX + 4f, 4f), visibleMaxX = Mathf.Min(maxX - 4f, Screen.width - 4f);
                float visibleMinY = Mathf.Max(minY + 4f, 4f), visibleMaxY = Mathf.Min(maxY - 4f, Screen.height - 4f);
                float px = screenPoint.x < visibleMinX || screenPoint.x > visibleMaxX ? (visibleMinX + visibleMaxX) * 0.5f : screenPoint.x;
                float py = screenPoint.y < visibleMinY || screenPoint.y > visibleMaxY ? (visibleMinY + visibleMaxY) * 0.5f : screenPoint.y;
                Vector2 stepX = RectTransformUtility.WorldToScreenPoint(null, worldPoint + new Vector3(1f, 0f, 0f));
                Vector2 stepY = RectTransformUtility.WorldToScreenPoint(null, worldPoint + new Vector3(0f, 1f, 0f));
                float dxPerWorld = stepX.x - screenPoint.x, dyPerWorld = stepY.y - screenPoint.y;
                if (Mathf.Abs(dxPerWorld) > 1e-6f) { worldPoint.x += (px - screenPoint.x) / dxPerWorld; }
                if (Mathf.Abs(dyPerWorld) > 1e-6f) { worldPoint.y += (py - screenPoint.y) / dyPerWorld; }
                screenPoint = RectTransformUtility.WorldToScreenPoint(null, worldPoint);
                clampInfo = " clampA=" + a + " clampB=" + b + " visibleX=" + visibleMinX + ".." + visibleMaxX + " visibleY=" + visibleMinY + ".." + visibleMaxY + " px=" + px + " py=" + py + " dx=" + dxPerWorld + " dy=" + dyPerWorld + " adjustedWorld=" + worldPoint;
            }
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
            _rayMisses++;
            string names = "";
            for (int i = 0; i < Hits.Count && i < 6; i++) { names += Hits[i].gameObject.name + ";"; }
            Debug.LogWarning(Tag + " RAYCAST_MISS role=" + role + " screenPoint=" + screenPoint + " targetCenter=" + rect.rect.center + " rectSize=" + rect.rect.size + " worldPos=" + rect.position + " lossy=" + rect.lossyScale + " canvasScale=" + (canvas != null ? canvas.scaleFactor : -1f) + " screen=" + Screen.width + "x" + Screen.height + clampInfo + " hits=[" + names + "]");
            return null;
        }

        private static int _zoomedPointerFrames;

        private static PointerEventData RaycastThroughZoomedCanvas(GameObject target, RectTransform rect, Canvas canvas, string role, Vector2 originalScreenPoint)
        {
            if (canvas == null) { _rayMisses++; return null; }
            // Keep scale=1 and the authored 1080x1920 layout untouched. Pan the overlay root only for this pointer frame so the
            // control's own center lands inside the headless host viewport; the real GraphicRaycaster resolves the same widget.
            Vector3 originalPosition = canvas.transform.position;
            Vector2 desired = new Vector2(Mathf.Clamp(originalScreenPoint.x, 40f, Screen.width - 40f), Mathf.Clamp(originalScreenPoint.y, 40f, Screen.height - 40f));
            try
            {
                canvas.transform.position = originalPosition + new Vector3(desired.x - originalScreenPoint.x, desired.y - originalScreenPoint.y, 0f);
                Canvas.ForceUpdateCanvases();
                Vector3 worldPoint = rect.TransformPoint(rect.rect.center);
                Vector2 pointerPos = RectTransformUtility.WorldToScreenPoint(null, worldPoint);
                if (pointerPos.x < 2f || pointerPos.x > Screen.width - 2f || pointerPos.y < 2f || pointerPos.y > Screen.height - 2f)
                {
                    _rayMisses++;
                    Debug.LogWarning(Tag + " RAYCAST_MISS role=" + role + " preview pan pointer outside host viewport: " + pointerPos + " host=" + Screen.width + "x" + Screen.height);
                    return null;
                }
                PointerEventData probe = new PointerEventData(EventSystem.current);
                probe.position = pointerPos;
                probe.button = PointerEventData.InputButton.Left;
                probe.clickCount = 1;
                Hits.Clear();
                EventSystem.current.RaycastAll(probe, Hits);
                string hitNames = "";
                for (int i = 0; i < Hits.Count; i++)
                {
                    hitNames += Hits[i].gameObject.name + ";";
                    if (Hits[i].gameObject != target) { continue; }
                    probe.pointerCurrentRaycast = Hits[i];
                    probe.pointerPressRaycast = Hits[i];
                    Debug.Log(Tag + " RAYCAST_PREVIEW_MAP role=" + role + " rawLogical=" + originalScreenPoint + " hostPreview=" + Screen.width + "x" + Screen.height + " tempCanvasPan=" + (desired - originalScreenPoint) + " pointer=" + pointerPos + " hit=" + target.name + " layoutScale=1");
                    return probe;
                }
                _rayMisses++;
                Debug.LogWarning(Tag + " RAYCAST_MISS role=" + role + " after preview pan; rawLogical=" + originalScreenPoint + " pointer=" + pointerPos + " hits=[" + hitNames + "]");
                return null;
            }
            finally
            {
                canvas.transform.position = originalPosition;
                Canvas.ForceUpdateCanvases();
            }
        }

        private static bool TryPointerClick(Button button, out bool raycastHit)
        {
            raycastHit = false;
            if (button == null || !button.interactable || !button.gameObject.activeInHierarchy || EventSystem.current == null) { return false; }
            PointerEventData pointer = RaycastAt(button.gameObject, button.name);
            if (pointer == null) { return false; }
            raycastHit = true;
            _rayHits++;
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
            Debug.LogError(Tag + " FAIL " + reason);
            Finish(1);
        }

        private static void Finish(int exitCode)
        {
            if (_exiting && exitCode == 0) { return; }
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
                Debug.Log(Tag + " GameView portrait size selected: index=" + selected);
            }
            catch (Exception error)
            {
                Debug.LogWarning(Tag + " Portrait GameView selection failed: " + error);
            }
        }
    }
}
