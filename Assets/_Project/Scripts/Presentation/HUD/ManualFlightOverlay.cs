using System;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Platform;
using Starbase.Gameplay;
using Starbase.Presentation.Telemetry;
using Starbase.Presentation.Views;
using Starbase.Simulation.Flight;
using Starbase.Simulation.Pipeline;
using TMPro;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace Starbase.Presentation.HUD
{
    public enum ManualFlightOverlayState
    {
        Hidden,
        Flying,
        Returning
    }

    /// <summary>
    /// Authored-once immersive ascent HUD. The controller remains transport agnostic; this view
    /// bridges real pointer events, draws live telemetry with fixed buffers, and owns the smooth
    /// hand-off back to the factory HUD.
    /// </summary>
    public sealed class ManualFlightOverlay : IDisposable
    {
        private readonly PresentationRules _rules;
        private readonly ZoneCameraDirector _director;
        private readonly GameObject _canvasRoot;
        private readonly GameObject _flightRoot;
        private readonly GameObject _settlementRoot;
        private readonly TextMeshProUGUI _altitudeLabel;
        private readonly TextMeshProUGUI _targetLabel;
        private readonly TextMeshProUGUI _stageLabel;
        private readonly TextMeshProUGUI _gateLabel;
        private readonly TextMeshProUGUI _hintLabel;
        private readonly TextMeshProUGUI _feedbackLabel;
        private readonly TextMeshProUGUI _primaryCaption;
        private readonly TextMeshProUGUI _settlementGrade;
        private readonly TextMeshProUGUI _settlementHeight;
        private readonly TextMeshProUGUI _settlementCoefficient;
        private readonly TextMeshProUGUI _settlementCash;
        private readonly TextMeshProUGUI _settlementScience;
        private readonly TextMeshProUGUI _settlementMilestone;
        private readonly Image _primaryImage;
        private readonly Image _barTrack;
        private readonly Image _valueFill;
        private readonly Image _valueMarker;
        private readonly Image _greenBand;
        private readonly Image _lateBand;
        private readonly Image[] _stageChips = new Image[3];
        private readonly TextMeshProUGUI[] _stageChipLabels = new TextMeshProUGUI[3];
        private readonly Button _returnButton;
        private readonly ManualFlightThrottleButton _throttle;
        private readonly Color _amber;
        private readonly Color _cyan;
        private readonly Color _green;
        private readonly Color _red;
        private readonly Color _hudText;
        private readonly Color _muted;
        private readonly Color _button;
        private readonly Color _disabled;
        private FixedTextBuffer _altitudeLine;
        private FixedTextBuffer _targetLine;
        private FixedTextBuffer _gateLine;
        private FixedTextBuffer _feedbackLine;
        private FixedTextBuffer _coefficientLine;
        private FixedTextBuffer _cashLine;
        private FixedTextBuffer _scienceLine;
        private FixedTextBuffer _milestoneLine;
        private TelemetryHud _hud;
        private PipelineOrchestrator _orchestrator;
        private ManualFlightController _controller;
        private ManualFlightOverlayState _state = ManualFlightOverlayState.Hidden;
        private ManualFlightPhase _lastPhase = ManualFlightPhase.Idle;
        private long _presentedReceipt = -1L;
        private SaveManager _saveManager;
        private Button _bonusButton;
        private Button _shareButton;
        public Button OptionalDoubleRewardButton { get { return _bonusButton; } }
        public Button ShareRecordButton { get { return _shareButton; } }
        private TextMeshProUGUI _bonusLabel;
        private TextMeshProUGUI _shareLabel;
        private FixedTextBuffer _bonusLine;
        private FixedTextBuffer _shareLine;
        private BigDouble _displayedCash;
        private double _displayedScience;
        private int _shownBonusMode = -1;
        private int _shownShareCount = -1;
        private int _shownOutcomeRevision = -1;
        private int _lastFeedback = -1;

        public ManualFlightOverlay(Transform parent, ZoneCameraDirector director, PresentationRules rules, TMP_FontAsset font)
        {
            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
            _director = director ?? throw new ArgumentNullException(nameof(director));
            if (font == null) { throw new ArgumentNullException(nameof(font)); }
            PresentationHudConfig h = rules.Hud;
            Color background = ParseColor(rules.Palette.Background, "background");
            _amber = ParseColor(rules.Palette.Amber, "amber");
            _cyan = ParseColor(rules.Palette.Cyan, "cyan");
            _green = ParseColor(rules.Palette.Green, "green");
            _red = ParseColor(rules.Palette.Red, "red");
            _hudText = ParseColor(rules.Palette.HudText, "hudText");
            _muted = ParseColor(rules.Palette.HudMuted, "hudMuted");
            _button = ParseColor(rules.Palette.HudButton, "hudButton");
            _disabled = ParseColor(rules.Palette.HudButtonDisabled, "hudButtonDisabled");

            _canvasRoot = new GameObject("ManualFlightCanvas", typeof(RectTransform), typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            _canvasRoot.transform.SetParent(parent, false);
            Canvas canvas = _canvasRoot.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.pixelPerfect = false;
            canvas.sortingOrder = 100;
            CanvasScaler scaler = _canvasRoot.GetComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2((float)h.ReferenceWidth, (float)h.ReferenceHeight);
            scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.Expand;
            scaler.matchWidthOrHeight = 0f;

            float width = (float)h.ReferenceWidth;
            float pad = (float)h.SideMargin;
            float small = (float)h.SmallFontSize;
            Image top = Panel(_canvasRoot.transform, "FlightTelemetryBand", WithAlpha(background, 0.86f));
            TopStretch(top.rectTransform, 0f, 286f, 0f, 0f);
            Image topRail = Panel(top.transform, "FlightAmberRail", _amber);
            TopStretch(topRail.rectTransform, 0f, 5f, 0f, 0f);
            TextMeshProUGUI title = Text(top.transform, "FlightTitle", font, small + 1f, _amber, TextAlignmentOptions.Left, "MANUAL FLIGHT  //  SINGLE-THUMB ASCENT", true);
            At(title.rectTransform, pad, 22f, width - 2f * pad, 36f);
            _targetLabel = Text(top.transform, "FlightEnvelope", font, small - 3f, _muted, TextAlignmentOptions.Left, "", false);
            At(_targetLabel.rectTransform, pad, 62f, width - 2f * pad, 28f);
            _altitudeLabel = Text(top.transform, "LiveAltitude", font, (float)h.ValueFontSize + 26f, _hudText, TextAlignmentOptions.Left, "0.0 KM", true);
            At(_altitudeLabel.rectTransform, pad, 96f, width - 2f * pad, 100f);
            _stageLabel = Text(top.transform, "ActiveFlightStage", font, small + 4f, _cyan, TextAlignmentOptions.Left, "ENTERING FLIGHT ZONE", true);
            At(_stageLabel.rectTransform, pad, 196f, width - 2f * pad, 40f);
            float chipGap = 10f;
            float chipWidth = (width - 2f * pad - 2f * chipGap) / 3f;
            string[] chipCaptions = { "01  IGNITION", "02  MAX-Q", "03  HOT STAGING" };
            for (int i = 0; i < 3; i++)
            {
                Image chip = Panel(top.transform, "FlightStageChip" + (i + 1), _disabled);
                At(chip.rectTransform, pad + i * (chipWidth + chipGap), 238f, chipWidth, 36f);
                _stageChips[i] = chip;
                _stageChipLabels[i] = Text(chip.transform, "Caption", font, small - 4f, _muted, TextAlignmentOptions.Center, chipCaptions[i], false);
                Fill(_stageChipLabels[i].rectTransform);
            }

            _flightRoot = StretchObject(_canvasRoot.transform, "FlightControlLayer");
            // The top band belongs to the flight layer; re-parent it so settlement can hide it as one unit.
            top.transform.SetParent(_flightRoot.transform, true);
            Image bottom = Panel(_flightRoot.transform, "ThumbFloor", WithAlpha(background, 0.94f));
            BottomStretch(bottom.rectTransform, 430f, 0f, 0f, 0f);
            Image bottomRail = Panel(bottom.transform, "FlightControlRail", _amber);
            TopStretch(bottomRail.rectTransform, 0f, 4f, 0f, 0f);
            _gateLabel = Text(bottom.transform, "GreenWindowReadout", font, small + 1f, _amber, TextAlignmentOptions.Left, "", true);
            At(_gateLabel.rectTransform, pad + 4f, 22f, width - 2f * pad - 8f, 36f);
            _barTrack = Panel(bottom.transform, "GreenZoneTrack", _disabled, true);
            TopStretch(_barTrack.rectTransform, 70f, 58f, pad + 4f, pad + 4f);
            _lateBand = Panel(_barTrack.transform, "LateWindow", WithAlpha(_red, 0.42f));
            Stretch(_lateBand.rectTransform);
            _greenBand = Panel(_barTrack.transform, "SafeGreenWindow", WithAlpha(_green, 0.72f));
            Stretch(_greenBand.rectTransform);
            _valueFill = Panel(_barTrack.transform, "LiveValueFill", WithAlpha(_cyan, 0.28f));
            _valueFill.rectTransform.anchorMin = new Vector2(0f, 0f);
            _valueFill.rectTransform.anchorMax = new Vector2(0f, 1f);
            _valueFill.rectTransform.offsetMin = Vector2.zero;
            _valueFill.rectTransform.offsetMax = Vector2.zero;
            _valueMarker = Panel(_barTrack.transform, "LiveValueMarker", _cyan);
            _valueMarker.rectTransform.anchorMin = new Vector2(0f, 0.5f);
            _valueMarker.rectTransform.anchorMax = new Vector2(0f, 0.5f);
            _valueMarker.rectTransform.pivot = new Vector2(0.5f, 0.5f);
            _valueMarker.rectTransform.sizeDelta = new Vector2(16f, 78f);
            _valueMarker.rectTransform.anchoredPosition = Vector2.zero;
            _hintLabel = Text(bottom.transform, "GestureInstruction", font, small, _hudText, TextAlignmentOptions.Center, "", false);
            At(_hintLabel.rectTransform, pad, 148f, width - 2f * pad, 40f);
            _feedbackLabel = Text(bottom.transform, "FlightCueFeedback", font, small - 1f, _green, TextAlignmentOptions.Center, "", true);
            At(_feedbackLabel.rectTransform, pad, 192f, width - 2f * pad, 36f);
            _primaryImage = Panel(bottom.transform, "ThumbPrimaryButton", _button, true);
            At(_primaryImage.rectTransform, pad + 72f, 250f, width - 2f * pad - 144f, 124f);
            _primaryImage.raycastTarget = true;
            _primaryCaption = Text(_primaryImage.transform, "ThumbPrimaryCaption", font, (float)h.ButtonFontSize - 4f, Color.white, TextAlignmentOptions.Center, "", true);
            At(_primaryCaption.rectTransform, 10f, 0f, width - 2f * pad - 164f, 124f);
            _throttle = _primaryImage.gameObject.AddComponent<ManualFlightThrottleButton>();
            _throttle.Bind(HandlePrimaryPressed, HandlePrimaryReleased);

            Image scrim = Panel(_canvasRoot.transform, "SettlementScrim", WithAlpha(background, 0.78f), true);
            Stretch(scrim.rectTransform);
            _settlementRoot = scrim.gameObject;
            Image card = Panel(scrim.transform, "AscentSettlementCard", _button, true);
            RectTransform cardRect = card.rectTransform;
            cardRect.anchorMin = new Vector2(0.5f, 0.5f);
            cardRect.anchorMax = new Vector2(0.5f, 0.5f);
            cardRect.pivot = new Vector2(0.5f, 0.5f);
            cardRect.anchoredPosition = Vector2.zero;
            cardRect.sizeDelta = new Vector2(960f, 1110f);
            Image cardRail = Panel(card.transform, "SettlementAmberRail", _amber);
            TopStretch(cardRail.rectTransform, 0f, 7f, 0f, 0f);
            TextMeshProUGUI receiptTitle = Text(card.transform, "ReceiptTitle", font, small + 10f, _amber, TextAlignmentOptions.Center, "ASCENT COMPLETE  //  FLIGHT RECEIPT", true);
            At(receiptTitle.rectTransform, 32f, 34f, 896f, 52f);
            TextMeshProUGUI gradeCaption = Text(card.transform, "GradeCaption", font, small - 3f, _muted, TextAlignmentOptions.Center, "FLIGHT GRADE", false);
            At(gradeCaption.rectTransform, 32f, 102f, 896f, 32f);
            _settlementGrade = Text(card.transform, "GradeLetter", font, 148f, _amber, TextAlignmentOptions.Center, "S", true);
            At(_settlementGrade.rectTransform, 32f, 132f, 896f, 202f);
            TextMeshProUGUI altitudeCaption = Text(card.transform, "FinalAltitudeCaption", font, small - 2f, _muted, TextAlignmentOptions.Center, "FINAL ALTITUDE  /  H_MANUAL", false);
            At(altitudeCaption.rectTransform, 32f, 344f, 896f, 30f);
            _settlementHeight = Text(card.transform, "FinalAltitude", font, (float)h.ValueFontSize + 20f, _hudText, TextAlignmentOptions.Center, "0.0 KM", true);
            At(_settlementHeight.rectTransform, 32f, 376f, 896f, 78f);
            _settlementCoefficient = Text(card.transform, "CoefficientBreakdown", font, small - 1f, _cyan, TextAlignmentOptions.Center, "", true);
            At(_settlementCoefficient.rectTransform, 32f, 458f, 896f, 38f);
            TextMeshProUGUI payoutCaption = Text(card.transform, "PayoutCaption", font, small - 4f, _muted, TextAlignmentOptions.Center, "MISSION PAYOUT  //  CREDITED ONCE TO THE LEDGER", false);
            At(payoutCaption.rectTransform, 32f, 516f, 896f, 30f);
            _settlementCash = Text(card.transform, "CashReward", font, (float)h.ValueFontSize + 8f, _green, TextAlignmentOptions.Center, "$0.00", true);
            At(_settlementCash.rectTransform, 32f, 550f, 896f, 68f);
            _settlementScience = Text(card.transform, "ScienceReward", font, small + 8f, _cyan, TextAlignmentOptions.Center, "+0.0 RP", true);
            At(_settlementScience.rectTransform, 32f, 622f, 896f, 48f);
            Image milestoneBack = Panel(card.transform, "MilestoneBannerBack", WithAlpha(background, 0.8f));
            At(milestoneBack.rectTransform, 54f, 692f, 852f, 70f);
            _settlementMilestone = Text(milestoneBack.transform, "MilestoneOutcome", font, small, _amber, TextAlignmentOptions.Center, "", true);
            Fill(_settlementMilestone.rectTransform);
            TextMeshProUGUI safety = Text(card.transform, "NoDeductionNote", font, small - 5f, _muted, TextAlignmentOptions.Center, "FLIGHT ERRORS NEVER DEDUCT CASH  //  BASE PRODUCTION CONTINUES", false);
            At(safety.rectTransform, 32f, 774f, 896f, 28f);
            _bonusButton = ActionButton(card.transform, font, "OptionalDoubleRewardButton", 80f, 820f, 390f, 88f, 24f, "2x REWARD · OPTIONAL AD");
            _bonusLabel = _bonusButton.GetComponentInChildren<TextMeshProUGUI>();
            _bonusButton.onClick.AddListener(HandleBonusClicked);
            _shareButton = ActionButton(card.transform, font, "ShareRecordButton", 490f, 820f, 390f, 88f, 24f, "SHARE RECORD");
            _shareLabel = _shareButton.GetComponentInChildren<TextMeshProUGUI>();
            _shareButton.onClick.AddListener(HandleShareClicked);
            _returnButton = ActionButton(card.transform, font, "ReturnToBaseButton", 80f, 930f, 800f, 100f, (float)h.ButtonFontSize + 2f, "RETURN TO BASE");
            _returnButton.onClick.AddListener(RequestReturn);
            TextMeshProUGUI footer = Text(card.transform, "ReceiptFooter", font, small - 5f, _muted, TextAlignmentOptions.Center, "THE LEDGER IS IDEMPOTENT  //  THREE FACTORIES REMAIN ONLINE", false);
            At(footer.rectTransform, 32f, 1052f, 896f, 26f);
            _bonusLine = new FixedTextBuffer(64);
            _shareLine = new FixedTextBuffer(64);
            _settlementRoot.SetActive(false);
            _altitudeLine = new FixedTextBuffer(48);
            _targetLine = new FixedTextBuffer(96);
            _gateLine = new FixedTextBuffer(160);
            _feedbackLine = new FixedTextBuffer(80);
            _coefficientLine = new FixedTextBuffer(96);
            _cashLine = new FixedTextBuffer(48);
            _scienceLine = new FixedTextBuffer(64);
            _milestoneLine = new FixedTextBuffer(96);
            _canvasRoot.SetActive(false);
        }

        public ManualFlightOverlayState State { get { return _state; } }
        public ManualFlightController Controller { get { return _controller; } }
        public bool IsFocused { get { return _state != ManualFlightOverlayState.Hidden; } }
        public GameObject CanvasRoot { get { return _canvasRoot; } }
        public GameObject PrimaryButtonObject { get { return _primaryImage != null ? _primaryImage.gameObject : null; } }
        public Button ReturnButton { get { return _returnButton; } }
        public double ThrottleVisual { get { return _controller != null && _state == ManualFlightOverlayState.Flying ? _controller.ThrottleVisual : 0.0; } }
        public double ShakeVisual
        {
            get
            {
                if (_controller == null || _state != ManualFlightOverlayState.Flying) { return 0.0; }
                if (_controller.Phase == ManualFlightPhase.MaxQ) { return Math.Max(_controller.MaxQPressure, _controller.Overheat); }
                return _controller.ThrottleVisual;
            }
        }

        public void Bind(PipelineOrchestrator orchestrator, TelemetryHud hud)
        {
            if (orchestrator == null) { throw new ArgumentNullException(nameof(orchestrator)); }
            if (_controller != null) { throw new InvalidOperationException("The manual flight overlay is already bound."); }
            _hud = hud ?? throw new ArgumentNullException(nameof(hud));
            _orchestrator = orchestrator;
            _controller = new ManualFlightController(orchestrator);
        }

        /// <summary>Connects the voluntary 2x / share controls to the host-backed save service.</summary>
        public void BindSaveManager(SaveManager saveManager)
        {
            if (saveManager == null) { throw new ArgumentNullException(nameof(saveManager)); }
            if (_saveManager != null) { throw new InvalidOperationException("The flight overlay already has a save manager."); }
            _saveManager = saveManager;
            _shownOutcomeRevision = saveManager.RewardedOutcomeRevision;
            _shownBonusMode = -1;
            _shownShareCount = -1;
        }

        public bool StartFlight()
        {
            if (_controller == null || _state != ManualFlightOverlayState.Hidden) { return false; }
            if (_controller.Phase != ManualFlightPhase.Idle && _controller.Phase != ManualFlightPhase.Settlement) { return false; }
            _controller.BeginFlight();
            _presentedReceipt = -1L;
            _shownBonusMode = -1;
            _lastPhase = ManualFlightPhase.Idle;
            _lastFeedback = -1;
            _state = ManualFlightOverlayState.Flying;
            _canvasRoot.SetActive(true);
            _flightRoot.SetActive(true);
            _settlementRoot.SetActive(false);
            _hud.SetManualFlightFocused(true);
            _director.RequestZone(StageZone.Flight);
            _throttle.Bind(HandlePrimaryPressed, HandlePrimaryReleased);
            FormatTarget();
            ApplyPhase(ManualFlightPhase.Ignition, true);
            UpdateFlightView(0f);
            return true;
        }

        public void Tick(float deltaTime, PipelineOrchestrator orchestrator)
        {
            if (_controller == null || orchestrator == null || !ReferenceEquals(_orchestrator, orchestrator)) { return; }
            if (_state == ManualFlightOverlayState.Hidden) { return; }
            float dt = deltaTime > 0f && !float.IsNaN(deltaTime) && !float.IsInfinity(deltaTime) ? deltaTime : 0f;
            if (_state == ManualFlightOverlayState.Returning)
            {
                if (_director.TargetZone != StageZone.Base)
                {
                    _director.RequestZone(StageZone.Base);
                }
                UpdateVehicleVisual();
                if (_director.IsAtBase) { FinishReturn(); }
                return;
            }

            if (_controller.Phase != ManualFlightPhase.Settlement)
            {
                if (_director.TargetZone != StageZone.Flight) { _director.RequestZone(StageZone.Flight); }
                _controller.Tick(dt);
                _director.SetAltitudeKm(_controller.CurrentAltitudeKm);
            }
            ManualFlightPhase phase = _controller.Phase;
            if (phase != _lastPhase) { ApplyPhase(phase, false); }
            UpdateVehicleVisual();
            if (phase == ManualFlightPhase.Settlement) { PresentSettlement(); RefreshBonusUi(); }
            else { UpdateFlightView(dt); }
        }

        public void HandleCue(ManualFlightCue cue)
        {
            _lastFeedback = (int)cue;
            if (cue == ManualFlightCue.MaxQGreen)
            {
                _feedbackLine.Clear();
                _feedbackLine.Append("MAX-Q GREEN WINDOW  //  HOLD THE RATE");
                _feedbackLabel.SetCharArray(_feedbackLine.Raw, 0, _feedbackLine.Length);
            }
            else if (cue == ManualFlightCue.IgnitionSuccess)
            {
                _feedbackLine.Clear();
                _feedbackLine.Append("IGNITION SUCCESS  //  FULL THRUST");
                _feedbackLabel.SetCharArray(_feedbackLine.Raw, 0, _feedbackLine.Length);
                if (_saveManager != null) { _saveManager.Vibrate(HapticStyle.Light); }
            }
            else if (cue == ManualFlightCue.StagingPerfect)
            {
                if (_saveManager != null) { _saveManager.Vibrate(HapticStyle.Medium); }
            }
        }

        public void RequestReturn()
        {
            if (_state != ManualFlightOverlayState.Flying || _controller == null || _controller.Phase != ManualFlightPhase.Settlement) { return; }
            _state = ManualFlightOverlayState.Returning;
            _director.RequestZone(StageZone.Base);
        }

        public void Dispose()
        {
            if (_throttle != null) { _throttle.Unbind(); }
            if (_returnButton != null) { _returnButton.onClick.RemoveListener(RequestReturn); }
            if (_bonusButton != null) { _bonusButton.onClick.RemoveListener(HandleBonusClicked); }
            if (_shareButton != null) { _shareButton.onClick.RemoveListener(HandleShareClicked); }
            _saveManager = null;
            if (_canvasRoot != null) { UnityEngine.Object.Destroy(_canvasRoot); }
            _controller = null;
            _orchestrator = null;
            _hud = null;
            _state = ManualFlightOverlayState.Hidden;
        }

        private void HandlePrimaryPressed()
        {
            if (_state != ManualFlightOverlayState.Flying || _controller == null) { return; }
            _controller.PressPrimary();
            _primaryImage.color = Color.Lerp(_button, _amber, 0.42f);
        }

        private void HandlePrimaryReleased()
        {
            _primaryImage.color = _button;
            if (_state != ManualFlightOverlayState.Flying || _controller == null) { return; }
            _controller.ReleasePrimary();
        }

        private void ApplyPhase(ManualFlightPhase phase, bool initial)
        {
            _lastPhase = phase;
            int index = phase == ManualFlightPhase.Ignition ? 0 : (phase == ManualFlightPhase.MaxQ ? 1 : 2);
            for (int i = 0; i < 3; i++)
            {
                bool done = phase == ManualFlightPhase.Settlement || i < index;
                bool active = phase != ManualFlightPhase.Settlement && i == index;
                _stageChips[i].color = done ? _green : (active ? _amber : _disabled);
                _stageChipLabels[i].color = done ? Color.white : (active ? Color.black : _muted);
            }
            _feedbackLabel.color = _green;
            if (phase == ManualFlightPhase.Ignition)
            {
                _stageLabel.text = "PHASE 1 / 3  //  IGNITION CHARGE";
                _hintLabel.text = "HOLD TO SPOOL. RELEASE INSIDE THE GREEN BAND.";
                _primaryCaption.text = "HOLD TO CHARGE  //  RELEASE IN GREEN";
                _feedbackLabel.color = _amber;
                _feedbackLine.Clear(); _feedbackLine.Append("VALVE ARMED  //  AWAITING SPOOL");
            }
            else if (phase == ManualFlightPhase.MaxQ)
            {
                _stageLabel.text = "PHASE 2 / 3  //  MAX-Q THROTTLE";
                _hintLabel.text = "HOLD OR TAP THE THROTTLE. KEEP Q INSIDE GREEN; AVOID OVERHEAT.";
                _primaryCaption.text = "HOLD FOR THROTTLE  //  TAP FOR A BURST";
                _feedbackLine.Clear();
                _feedbackLine.Append(_controller.MIgnition >= 1.0 ? "IGNITION NOMINAL  //  THROTTLE HANDOVER" : "IGNITION OFF-NOMINAL  //  RECOVER IN MAX-Q");
            }
            else if (phase == ManualFlightPhase.HotStaging)
            {
                _stageLabel.text = "PHASE 3 / 3  //  HOT STAGING QTE";
                _hintLabel.text = "RELEASE, THEN TAP TO SEPARATE INSIDE THE GREEN FUEL WINDOW.";
                _primaryCaption.text = "TAP TO HOT-STAGE";
                _feedbackLine.Clear();
                _feedbackLine.Append(_controller.MMaxQ >= 1.0 ? "MAX-Q STABLE  //  CLEAN AIRFRAME" : "MAX-Q IMPERFECT  //  STAGE CLEANLY");
            }
            else
            {
                _stageLabel.text = "FLIGHT COMPLETE  //  SETTLEMENT";
            }
            if (phase != ManualFlightPhase.Settlement)
            {
                _feedbackLabel.SetCharArray(_feedbackLine.Raw, 0, _feedbackLine.Length);
            }
            _primaryImage.color = _button;
            if (initial) { _feedbackLabel.color = _amber; }
        }

        private void FormatTarget()
        {
            _targetLine.Clear();
            _targetLine.Append("H_MAX ");
            _targetLine.AppendFixed(_controller.TheoreticalMaxHeightKm, 1);
            _targetLine.Append(" KM  //  MAX ENVELOPE x");
            _targetLine.AppendFixed(_controller.Rules.Settlement.MaximumHeightFactor, 2);
            _targetLabel.SetCharArray(_targetLine.Raw, 0, _targetLine.Length);
        }

        private void UpdateFlightView(float dt)
        {
            double altitude = _controller.CurrentAltitudeKm;
            _altitudeLine.Clear();
            _altitudeLine.AppendFixed(altitude, 1);
            _altitudeLine.Append(" KM");
            _altitudeLabel.SetCharArray(_altitudeLine.Raw, 0, _altitudeLine.Length);

            double value;
            double min;
            double max;
            ManualFlightPhase phase = _controller.Phase;
            _gateLine.Clear();
            if (phase == ManualFlightPhase.Ignition)
            {
                value = _controller.IgnitionCharge;
                min = _controller.IgnitionGreenMin;
                max = _controller.IgnitionGreenMax;
                _gateLine.Append("IGNITION CHARGE x");
            }
            else if (phase == ManualFlightPhase.MaxQ)
            {
                value = _controller.MaxQPressure;
                min = _controller.MaxQGreenMin;
                max = _controller.MaxQGreenMax;
                _gateLine.Append("Q-PRESSURE x");
            }
            else
            {
                value = _controller.StagingProgress;
                min = _controller.StagingGreenMin;
                max = _controller.StagingGreenMax;
                _gateLine.Append("FUEL BURN x");
            }
            _gateLine.AppendFixed(value, 2);
            _gateLine.Append("  //  GREEN ");
            _gateLine.AppendFixed(min, 2);
            _gateLine.Append(" - ");
            _gateLine.AppendFixed(max, 2);
            if (phase == ManualFlightPhase.MaxQ)
            {
                _gateLine.Append("  //  HEAT x");
                _gateLine.AppendFixed(_controller.Overheat, 2);
                if (_controller.IsOverheated) { _gateLine.Append(" TRIP"); }
            }
            _gateLabel.SetCharArray(_gateLine.Raw, 0, _gateLine.Length);

            float clamped = (float)Math.Max(0.0, Math.Min(1.0, value));
            float safeMin = (float)min;
            float safeMax = (float)max;
            _greenBand.rectTransform.anchorMin = new Vector2(safeMin, 0f);
            _greenBand.rectTransform.anchorMax = new Vector2(safeMax, 1f);
            _lateBand.rectTransform.anchorMin = new Vector2(safeMax, 0f);
            _lateBand.rectTransform.anchorMax = new Vector2(1f, 1f);
            _valueFill.rectTransform.anchorMax = new Vector2(clamped, 1f);
            _valueMarker.rectTransform.anchorMin = new Vector2(clamped, 0.5f);
            _valueMarker.rectTransform.anchorMax = new Vector2(clamped, 0.5f);
            bool overheat = phase == ManualFlightPhase.MaxQ && _controller.IsOverheated;
            bool safe = clamped >= safeMin && clamped <= safeMax && !overheat;
            _valueMarker.color = overheat ? _red : (safe ? _green : _amber);
            _valueFill.color = overheat ? WithAlpha(_red, 0.26f) : WithAlpha(_cyan, 0.28f);
            _gateLabel.color = overheat ? _red : _amber;
        }

        private void UpdateVehicleVisual()
        {
            _director.SetAltitudeKm(_controller.CurrentAltitudeKm);
        }

        private void PresentSettlement()
        {
            ManualFlightSettlement result = _controller.Settlement;
            if (result == null || _presentedReceipt == result.AttemptId) { return; }
            _presentedReceipt = result.AttemptId;
            _displayedCash = result.CashReward;
            _displayedScience = result.ScienceReward;
            _shownBonusMode = -1;
            _shownShareCount = -1;
            RefreshBonusUi();
            if (_flightRoot.activeSelf)
            {
                _flightRoot.SetActive(false);
                _settlementRoot.SetActive(true);
                _settlementGrade.text = result.Grade == ManualFlightGrade.S ? "S" : (result.Grade == ManualFlightGrade.A ? "A" : "B");
                _settlementGrade.color = result.Grade == ManualFlightGrade.S ? _amber : _cyan;
            }

            _altitudeLine.Clear();
            _altitudeLine.AppendFixed(result.HManualKm, 1);
            _altitudeLine.Append(" KM");
            _settlementHeight.SetCharArray(_altitudeLine.Raw, 0, _altitudeLine.Length);
            _coefficientLine.Clear();
            _coefficientLine.Append("M_IGN x");
            _coefficientLine.AppendFixed(result.MIgnition, 2);
            _coefficientLine.Append("   M_MAXQ x");
            _coefficientLine.AppendFixed(result.MMaxQ, 2);
            _coefficientLine.Append("   M_STG x");
            _coefficientLine.AppendFixed(result.MStaging, 2);
            _coefficientLine.Append("   TOTAL x");
            _coefficientLine.AppendFixed(result.HeightMultiplier, 2);
            _settlementCoefficient.SetCharArray(_coefficientLine.Raw, 0, _coefficientLine.Length);
            _cashLine.Clear();
            _cashLine.Append('+');
            _cashLine.AppendCurrency(result.CashReward);
            _settlementCash.SetCharArray(_cashLine.Raw, 0, _cashLine.Length);
            _scienceLine.Clear();
            _scienceLine.Append('+');
            _scienceLine.AppendFixed(result.ScienceReward, 1);
            _scienceLine.Append(" RP");
            _settlementScience.SetCharArray(_scienceLine.Raw, 0, _scienceLine.Length);
            _milestoneLine.Clear();
            if (result.ReachedNewMilestone)
            {
                _milestoneLine.Append("NEW MILESTONE  //  ");
                _milestoneLine.AppendInt(result.MilestonesUnlocked);
                _milestoneLine.Append(" UNLOCKED");
                _settlementMilestone.color = _amber;
            }
            else
            {
                _milestoneLine.Append("NO NEW MILESTONE  //  TELEMETRY BANKED");
                _settlementMilestone.color = _muted;
            }
            _settlementMilestone.SetCharArray(_milestoneLine.Raw, 0, _milestoneLine.Length);
        }

        private void HandleBonusClicked()
        {
            if (_saveManager == null || _state != ManualFlightOverlayState.Flying) { return; }
            _saveManager.RequestFlightRewardBonus(HandleBonusOutcome);
        }

        private void HandleBonusOutcome(RewardedAdResult outcome)
        {
            if (outcome != RewardedAdResult.Completed || _orchestrator == null || _saveManager == null) { return; }
            FlightRewardBonusReceipt receipt = _orchestrator.LastFlightBonusReceipt;
            if (receipt == null || receipt.IsRecovery || receipt.AttemptId != _presentedReceipt) { return; }
            _displayedCash = _displayedCash + receipt.BonusCash;
            _displayedScience = _displayedScience + receipt.BonusScience;
            _cashLine.Clear();
            _cashLine.Append('+');
            _cashLine.AppendCurrency(_displayedCash);
            _settlementCash.SetCharArray(_cashLine.Raw, 0, _cashLine.Length);
            _scienceLine.Clear();
            _scienceLine.Append('+');
            _scienceLine.AppendFixed(_displayedScience, 1);
            _scienceLine.Append(" RP");
            _settlementScience.SetCharArray(_scienceLine.Raw, 0, _scienceLine.Length);
            _shownBonusMode = -1;
            RefreshBonusUi();
        }

        private void HandleShareClicked()
        {
            if (_saveManager == null || _state != ManualFlightOverlayState.Flying) { return; }
            _saveManager.ShareRecord();
            _shownShareCount = -1;
            RefreshBonusUi();
        }

        private void RefreshBonusUi()
        {
            if (_bonusButton == null) { return; }
            bool settlementVisible = _state == ManualFlightOverlayState.Flying && _controller != null && _controller.Phase == ManualFlightPhase.Settlement;
            int mode = 0;
            bool canClick = false;
            if (_saveManager != null && settlementVisible)
            {
                bool pending = _orchestrator != null && _orchestrator.PendingManualFlightBonusOffer != null;
                if (pending) { mode = 1; canClick = !_saveManager.IsAnyAdInFlight; }
                else if (_saveManager.LastRewardedPlacement == RewardPlacements.FlightRewardX2 && _saveManager.LastRewardedOutcome == RewardedAdResult.Completed) { mode = 2; }
                else { mode = 3; }
            }
            if (mode != _shownBonusMode)
            {
                _shownBonusMode = mode;
                _bonusLine.Clear();
                if (mode == 1) { _bonusLine.Append("2x REWARD · WATCH AD · OPTIONAL"); }
                else if (mode == 2) { _bonusLine.Append("2x BONUS CLAIMED"); }
                else if (mode == 3) { _bonusLine.Append("BASE PAYOUT BANKED · NO OFFER"); }
                else { _bonusLine.Append("2x REWARD · OPTIONAL AD"); }
                _bonusLabel.SetCharArray(_bonusLine.Raw, 0, _bonusLine.Length);
            }
            _bonusButton.interactable = canClick;
            _shareButton.interactable = _saveManager != null && settlementVisible && !_saveManager.IsAnyAdInFlight;
            int shares = _saveManager != null ? (int)_saveManager.ShareCount : 0;
            if (shares != _shownShareCount)
            {
                _shownShareCount = shares;
                _shareLine.Clear();
                _shareLine.Append("SHARE RECORD");
                if (shares > 0) { _shareLine.Append("  ·  SENT "); _shareLine.AppendInt(shares); }
                _shareLabel.SetCharArray(_shareLine.Raw, 0, _shareLine.Length);
            }
        }

        private void FinishReturn()
        {
            _state = ManualFlightOverlayState.Hidden;
            _lastPhase = ManualFlightPhase.Idle;
            _throttle.Unbind();
            _canvasRoot.SetActive(false);
            if (_hud != null)
            {
                _hud.SetManualFlightFocused(false);
                _hud.RequestRefresh();
            }
        }

        private static Color ParseColor(string hex, string name) { return StageMaterials.ParseColor(hex, name); }

        private static Color WithAlpha(Color color, float alpha)
        {
            color.a = alpha;
            return color;
        }

        private static GameObject StretchObject(Transform parent, string name)
        {
            GameObject go = new GameObject(name, typeof(RectTransform));
            go.transform.SetParent(parent, false);
            RectTransform rect = go.GetComponent<RectTransform>();
            Stretch(rect);
            return go;
        }

        private static void Stretch(RectTransform rect)
        {
            rect.anchorMin = Vector2.zero;
            rect.anchorMax = Vector2.one;
            rect.offsetMin = Vector2.zero;
            rect.offsetMax = Vector2.zero;
        }

        private static void Fill(RectTransform rect)
        {
            Stretch(rect);
        }

        private static void TopStretch(RectTransform rect, float top, float height, float left, float right)
        {
            rect.anchorMin = new Vector2(0f, 1f);
            rect.anchorMax = new Vector2(1f, 1f);
            rect.offsetMin = new Vector2(left, -top - height);
            rect.offsetMax = new Vector2(-right, -top);
        }

        private static void BottomStretch(RectTransform rect, float height, float bottom, float left, float right)
        {
            rect.anchorMin = new Vector2(0f, 0f);
            rect.anchorMax = new Vector2(1f, 0f);
            rect.offsetMin = new Vector2(left, bottom);
            rect.offsetMax = new Vector2(-right, bottom + height);
        }

        private static void At(RectTransform rect, float left, float top, float width, float height)
        {
            rect.anchorMin = new Vector2(0f, 1f);
            rect.anchorMax = new Vector2(0f, 1f);
            rect.pivot = new Vector2(0f, 1f);
            rect.anchoredPosition = new Vector2(left, -top);
            rect.sizeDelta = new Vector2(width, height);
        }

        private static Image Panel(Transform parent, string name, Color color, bool raycast = false)
        {
            GameObject go = new GameObject(name, typeof(RectTransform));
            go.transform.SetParent(parent, false);
            Image image = go.AddComponent<Image>();
            image.color = color;
            image.raycastTarget = raycast;
            return image;
        }

        private static TextMeshProUGUI Text(Transform parent, string name, TMP_FontAsset font, float size, Color color,
            TextAlignmentOptions alignment, string caption, bool bold)
        {
            GameObject go = new GameObject(name, typeof(RectTransform));
            go.transform.SetParent(parent, false);
            TextMeshProUGUI text = go.AddComponent<TextMeshProUGUI>();
            text.font = font;
            text.fontSize = size;
            text.color = color;
            text.alignment = alignment;
            text.enableWordWrapping = false;
            text.overflowMode = TextOverflowModes.Ellipsis;
            text.raycastTarget = false;
            if (bold) { text.fontStyle = FontStyles.Bold; }
            text.text = caption;
            return text;
        }

        private Button ActionButton(Transform parent, TMP_FontAsset font, string name, float left, float top, float width,
            float height, float fontSize, string caption)
        {
            Image image = Panel(parent, name, _button, true);
            At(image.rectTransform, left, top, width, height);
            Button button = image.gameObject.AddComponent<Button>();
            button.targetGraphic = image;
            ColorBlock colors = button.colors;
            colors.normalColor = _button;
            colors.highlightedColor = _cyan;
            colors.pressedColor = _amber;
            colors.selectedColor = _cyan;
            colors.disabledColor = _disabled;
            colors.colorMultiplier = 1f;
            colors.fadeDuration = 0.06f;
            button.colors = colors;
            image.color = Color.white;
            TextMeshProUGUI label = Text(image.transform, name + "Text", font, fontSize, Color.white, TextAlignmentOptions.Center, caption, true);
            Fill(label.rectTransform);
            return button;
        }
    }
}
