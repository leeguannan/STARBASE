using System;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Platform;
using Starbase.Gameplay;
using Starbase.Presentation.Telemetry;
using Starbase.Presentation.Views;
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Recovery;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

namespace Starbase.Presentation.HUD
{
    public enum PrecisionRecoveryOverlayState
    {
        Hidden,
        Descending,
        Returning
    }

    /// <summary>
    /// Authored-once reentry instrument panel. The engine-free controller supplies the physics;
    /// this view renders short-burst guidance, a touch trim deck and one idempotent touchdown receipt.
    /// </summary>
    public sealed class PrecisionRecoveryOverlay : IDisposable
    {
        private const float DeckHeight = 456f;

        private readonly PresentationRules _rules;
        private readonly ZoneCameraDirector _director;
        private readonly GameObject _canvasRoot;
        private readonly GameObject _flightRoot;
        private readonly GameObject _settlementRoot;
        private readonly TextMeshProUGUI _altitudeLabel;
        private readonly TextMeshProUGUI _velocityLabel;
        private readonly TextMeshProUGUI _stageLabel;
        private readonly TextMeshProUGUI _gateLabel;
        private readonly TextMeshProUGUI _lateralLabel;
        private readonly TextMeshProUGUI _fuelLabel;
        private readonly TextMeshProUGUI _gimbalLabel;
        private readonly TextMeshProUGUI _feedbackLabel;
        private readonly TextMeshProUGUI _settlementGrade;
        private readonly TextMeshProUGUI _settlementDetail;
        private readonly TextMeshProUGUI _settlementLateral;
        private readonly TextMeshProUGUI _settlementSpeed;
        private readonly TextMeshProUGUI _settlementCombo;
        private readonly TextMeshProUGUI _settlementTolerance;
        private readonly TextMeshProUGUI _settlementCash;
        private readonly TextMeshProUGUI _settlementScience;
        private readonly TextMeshProUGUI _settlementOutcome;
        private readonly Image _lateralMarker;
        private readonly RectTransform _lateralWindowRect;
        private readonly Image _fuelFill;
        private readonly Image _gimbalMarker;
        private readonly Image _primaryImage;
        private readonly Button _returnButton;
        private readonly ManualFlightThrottleButton _throttle;
        private readonly RecoverySteeringPad _steering;
        private readonly Color _amber;
        private readonly Color _cyan;
        private readonly Color _green;
        private readonly Color _red;
        private readonly Color _hudText;
        private readonly Color _muted;
        private readonly Color _button;
        private readonly Color _disabled;
        private double _lateralSpanMeters = 1.0;
        private RecoveryGradingRules _gradingRules;
        private RecoveryDescentRules _descentRules;
        private FixedTextBuffer _altitudeLine;
        private FixedTextBuffer _velocityLine;
        private FixedTextBuffer _lateralLine;
        private FixedTextBuffer _fuelLine;
        private FixedTextBuffer _gimbalLine;
        private FixedTextBuffer _feedbackLine;
        private FixedTextBuffer _detailLine;
        private FixedTextBuffer _receiptLateralLine;
        private FixedTextBuffer _receiptSpeedLine;
        private FixedTextBuffer _receiptComboLine;
        private FixedTextBuffer _receiptToleranceLine;
        private FixedTextBuffer _cashLine;
        private FixedTextBuffer _scienceLine;
        private FixedTextBuffer _outcomeLine;
        private TelemetryHud _hud;
        private PipelineOrchestrator _orchestrator;
        private PrecisionRecoveryController _controller;
        private PrecisionRecoveryOverlayState _state = PrecisionRecoveryOverlayState.Hidden;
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
        private int _messageCode = -1;
        private bool _disposed;

        public PrecisionRecoveryOverlay(Transform parent, ZoneCameraDirector director, PresentationRules rules, TMP_FontAsset font)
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

            _canvasRoot = new GameObject("RecoveryCanvas", typeof(RectTransform), typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            _canvasRoot.transform.SetParent(parent, false);
            Canvas canvas = _canvasRoot.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.pixelPerfect = false;
            canvas.sortingOrder = 101;
            CanvasScaler scaler = _canvasRoot.GetComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2((float)h.ReferenceWidth, (float)h.ReferenceHeight);
            scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.Expand;
            scaler.matchWidthOrHeight = 0f;

            float width = (float)h.ReferenceWidth;
            float pad = (float)h.SideMargin;
            float small = (float)h.SmallFontSize;
            _flightRoot = StretchObject(_canvasRoot.transform, "RecoveryControlLayer");

            // Low-contrast seascape markers leave the real rocket unobstructed and only suggest the drone ship.
            Image haze = Panel(_flightRoot.transform, "HorizonHaze", WithAlpha(_cyan, 0.13f));
            At(haze.rectTransform, 0f, 1064f, width, 3f);
            Image reflectionA = Panel(_flightRoot.transform, "SeaGlintA", WithAlpha(_cyan, 0.07f));
            At(reflectionA.rectTransform, 92f, 1112f, 896f, 2f);
            Image reflectionB = Panel(_flightRoot.transform, "SeaGlintB", WithAlpha(_cyan, 0.045f));
            At(reflectionB.rectTransform, 250f, 1150f, 580f, 2f);
            TextMeshProUGUI shipCaption = Text(_flightRoot.transform, "DroneShipCaption", font, small - 5f, _muted, TextAlignmentOptions.Center,
                "AUTONOMOUS DRONE SHIP  //  LANDING TARGET LZ-07", false);
            At(shipCaption.rectTransform, pad, 1242f, width - 2f * pad, 28f);
            Image hull = Panel(_flightRoot.transform, "DroneShipHull", WithAlpha(_disabled, 0.94f));
            At(hull.rectTransform, 104f, 1290f, 872f, 92f);
            Image deck = Panel(hull.transform, "LandingDeck", WithAlpha(_amber, 0.67f));
            At(deck.rectTransform, 32f, 10f, 808f, 24f);
            Image deckEdge = Panel(hull.transform, "DeckEdgeCyan", WithAlpha(_cyan, 0.7f));
            At(deckEdge.rectTransform, 32f, 38f, 808f, 3f);
            Image crossH = Panel(hull.transform, "LandingCrossH", _cyan);
            At(crossH.rectTransform, 496f, 58f, 88f, 5f);
            Image crossV = Panel(hull.transform, "LandingCrossV", _cyan);
            At(crossV.rectTransform, 538f, 48f, 5f, 24f);
            Image safetyA = Panel(hull.transform, "DeckStripeLeft", WithAlpha(_red, 0.6f));
            At(safetyA.rectTransform, 48f, 68f, 132f, 5f);
            Image safetyB = Panel(hull.transform, "DeckStripeRight", WithAlpha(_red, 0.6f));
            At(safetyB.rectTransform, 900f - 132f, 68f, 132f, 5f);

            Image top = Panel(_flightRoot.transform, "RecoveryTelemetryBand", WithAlpha(background, 0.87f));
            TopStretch(top.rectTransform, 0f, 286f, 0f, 0f);
            Image topRail = Panel(top.transform, "RecoveryCyanRail", _cyan);
            TopStretch(topRail.rectTransform, 0f, 5f, 0f, 0f);
            TextMeshProUGUI title = Text(top.transform, "RecoveryTitle", font, small + 1f, _amber, TextAlignmentOptions.Left,
                "PRECISION RECOVERY  //  BOOSTER RETURN", true);
            At(title.rectTransform, pad, 22f, width - 2f * pad, 36f);
            TextMeshProUGUI guidance = Text(top.transform, "GuidanceStatus", font, small - 3f, _muted, TextAlignmentOptions.Left,
                "AUTONOMOUS GUIDANCE ONLINE  //  DRONESHIP LOCK ACQUIRED", false);
            At(guidance.rectTransform, pad, 62f, width - 2f * pad, 28f);
            _altitudeLabel = Text(top.transform, "RecoveryAltitude", font, (float)h.ValueFontSize + 22f, _hudText, TextAlignmentOptions.Left, "5000.0 M AGL", true);
            At(_altitudeLabel.rectTransform, pad, 96f, 540f, 96f);
            _velocityLabel = Text(top.transform, "RecoveryVelocity", font, (float)h.ValueFontSize + 2f, _cyan, TextAlignmentOptions.Right, "V/S 180.0 M/S", true);
            At(_velocityLabel.rectTransform, 536f, 116f, width - pad - 536f, 62f);
            _stageLabel = Text(top.transform, "RecoveryStage", font, small + 4f, _cyan, TextAlignmentOptions.Left, "01  REENTRY COAST", true);
            At(_stageLabel.rectTransform, pad, 196f, width - 2f * pad, 40f);
            TextMeshProUGUI scaleCaption = Text(top.transform, "RecoveryScaleCaption", font, small - 4f, _muted, TextAlignmentOptions.Left,
                "LIVE GUIDANCE  //  ALTITUDE ABOVE THE DECK  //  FIN / PROPELLANT TELEMETRY", false);
            At(scaleCaption.rectTransform, pad, 244f, width - 2f * pad, 28f);

            Image alignment = Panel(_flightRoot.transform, "LateralAlignmentPanel", WithAlpha(background, 0.72f));
            At(alignment.rectTransform, pad, 326f, width - 2f * pad, 136f);
            _lateralLabel = Text(alignment.transform, "LateralGuidance", font, small - 2f, _amber, TextAlignmentOptions.Left, "LATERAL ALIGNMENT", true);
            At(_lateralLabel.rectTransform, 18f, 9f, width - 2f * pad - 36f, 28f);
            TextMeshProUGUI centreCaption = Text(alignment.transform, "CentreCaption", font, small - 5f, _muted, TextAlignmentOptions.Right,
                "DRAG RIGHT TO MOVE THE TARGET MARKER OVER CENTRE", false);
            centreCaption.alignment = TextAlignmentOptions.Left;
            At(centreCaption.rectTransform, 18f, 39f, width - 2f * pad - 36f, 24f);
            Image lateralTrack = Panel(alignment.transform, "LateralAlignmentTrack", WithAlpha(_disabled, 0.9f));
            At(lateralTrack.rectTransform, 22f, 80f, width - 2f * pad - 44f, 22f);
            Image lateralWindow = Panel(lateralTrack.transform, "CenterLandingWindow", WithAlpha(_green, 0.48f));
            RectTransform windowRect = lateralWindow.rectTransform;
            _lateralWindowRect = windowRect;
            windowRect.anchorMin = new Vector2(0.48f, 0f);
            windowRect.anchorMax = new Vector2(0.52f, 1f);
            windowRect.offsetMin = Vector2.zero; windowRect.offsetMax = Vector2.zero;
            Image lateralCentre = Panel(lateralTrack.transform, "TargetCenterCross", _cyan);
            RectTransform centreRect = lateralCentre.rectTransform;
            centreRect.anchorMin = new Vector2(0.5f, 0f); centreRect.anchorMax = new Vector2(0.5f, 1f);
            centreRect.pivot = new Vector2(0.5f, 0.5f); centreRect.sizeDelta = new Vector2(4f, 8f); centreRect.anchoredPosition = Vector2.zero;
            _lateralMarker = Panel(lateralTrack.transform, "LiveLateralMarker", _cyan);
            RectTransform marker = _lateralMarker.rectTransform;
            marker.anchorMin = new Vector2(0.5f, 0.5f); marker.anchorMax = new Vector2(0.5f, 0.5f);
            marker.pivot = new Vector2(0.5f, 0.5f); marker.sizeDelta = new Vector2(18f, 40f); marker.anchoredPosition = Vector2.zero;
            TextMeshProUGUI spanCaption = Text(alignment.transform, "SplashLimitCaption", font, small - 5f, _muted, TextAlignmentOptions.Left,
                "-30 M  //  SPLASH BOUNDARY", false);
            At(spanCaption.rectTransform, 22f, 106f, 400f, 24f);
            TextMeshProUGUI targetCaption = Text(alignment.transform, "TargetOffsetCaption", font, small - 5f, _green, TextAlignmentOptions.Right,
                "GREEN: NOMINAL OFFSET WINDOW  //  +30 M", false);
            At(targetCaption.rectTransform, 520f, 106f, width - 2f * pad - 542f, 24f);

            // The deck image is the steering surface; nested buttons consume their own pointer gestures first.
            Image bottom = Panel(_flightRoot.transform, "RecoveryControlDeck", WithAlpha(background, 0.95f), true);
            BottomStretch(bottom.rectTransform, DeckHeight, 0f, 0f, 0f);
            Image bottomRail = Panel(bottom.transform, "RecoveryControlRail", _cyan);
            TopStretch(bottomRail.rectTransform, 0f, 4f, 0f, 0f);
            _gateLabel = Text(bottom.transform, "RecoveryGuidancePrompt", font, small + 1f, _amber, TextAlignmentOptions.Left, "GUIDANCE STARTING", true);
            At(_gateLabel.rectTransform, pad + 4f, 16f, width - 2f * pad - 8f, 38f);
            _fuelLabel = Text(bottom.transform, "PropellantReadout", font, small - 1f, _cyan, TextAlignmentOptions.Right, "", true);
            At(_fuelLabel.rectTransform, pad + 4f, 54f, width - 2f * pad - 8f, 32f);
            Image fuelTrack = Panel(bottom.transform, "PropellantTrack", _disabled);
            TopStretch(fuelTrack.rectTransform, 94f, 30f, pad + 4f, pad + 4f);
            _fuelFill = Panel(fuelTrack.transform, "PropellantFill", _cyan);
            RectTransform fuelRect = _fuelFill.rectTransform;
            fuelRect.anchorMin = new Vector2(0f, 0f); fuelRect.anchorMax = new Vector2(1f, 1f);
            fuelRect.offsetMin = Vector2.zero; fuelRect.offsetMax = Vector2.zero;
            TextMeshProUGUI burnHint = Text(bottom.transform, "BurnGuidanceHint", font, small - 3f, _hudText, TextAlignmentOptions.Center,
                "COAST UNTIL THE BURN GATE  //  HOLD THE THRUSTER TO BRAKE  //  RELEASE TO TRIM SPEED", false);
            At(burnHint.rectTransform, pad + 4f, 134f, width - 2f * pad - 8f, 30f);
            _gimbalLabel = Text(bottom.transform, "FinGimbalReadout", font, small - 1f, _cyan, TextAlignmentOptions.Center, "", true);
            At(_gimbalLabel.rectTransform, pad + 4f, 172f, width - 2f * pad - 8f, 34f);
            Image gimbalTrack = Panel(bottom.transform, "FinGimbalTrack", _disabled);
            TopStretch(gimbalTrack.rectTransform, 218f, 20f, 190f, 190f);
            Image gimbalCentre = Panel(gimbalTrack.transform, "GimbalCentreTick", _cyan);
            RectTransform gimbalCentreRect = gimbalCentre.rectTransform;
            gimbalCentreRect.anchorMin = new Vector2(0.5f, 0f); gimbalCentreRect.anchorMax = new Vector2(0.5f, 1f);
            gimbalCentreRect.pivot = new Vector2(0.5f, 0.5f); gimbalCentreRect.sizeDelta = new Vector2(4f, 6f); gimbalCentreRect.anchoredPosition = Vector2.zero;
            _gimbalMarker = Panel(gimbalTrack.transform, "LiveGimbalMarker", _amber);
            RectTransform gimbalMarkerRect = _gimbalMarker.rectTransform;
            gimbalMarkerRect.anchorMin = new Vector2(0.5f, 0.5f); gimbalMarkerRect.anchorMax = new Vector2(0.5f, 0.5f);
            gimbalMarkerRect.pivot = new Vector2(0.5f, 0.5f); gimbalMarkerRect.sizeDelta = new Vector2(18f, 34f); gimbalMarkerRect.anchoredPosition = Vector2.zero;
            _feedbackLabel = Text(bottom.transform, "RecoveryCueFeedback", font, small - 2f, _green, TextAlignmentOptions.Center, "", true);
            At(_feedbackLabel.rectTransform, pad + 4f, 244f, width - 2f * pad - 8f, 34f);
            _primaryImage = Panel(bottom.transform, "RecoveryThrusterButton", _button, true);
            At(_primaryImage.rectTransform, pad + 92f, 286f, width - 2f * pad - 184f, 112f);
            _primaryImage.raycastTarget = true;
            TextMeshProUGUI primaryCaption = Text(_primaryImage.transform, "RecoveryThrusterCaption", font, (float)h.ButtonFontSize - 4f, Color.white,
                TextAlignmentOptions.Center, "HOLD TO BURN  //  RELEASE TO TRIM", true);
            At(primaryCaption.rectTransform, 12f, 0f, width - 2f * pad - 208f, 112f);
            _throttle = _primaryImage.gameObject.AddComponent<ManualFlightThrottleButton>();
            TextMeshProUGUI gestureHint = Text(bottom.transform, "RecoveryGestureHint", font, small - 5f, _muted, TextAlignmentOptions.Center,
                "ONE THUMB: DRAG THIS DECK LEFT / RIGHT TO MOVE THE FIN  //  HOLD THE THRUSTER TO BURN", false);
            At(gestureHint.rectTransform, pad + 4f, 410f, width - 2f * pad - 8f, 30f);
            _steering = bottom.gameObject.AddComponent<RecoverySteeringPad>();

            Image scrim = Panel(_canvasRoot.transform, "RecoverySettlementScrim", WithAlpha(background, 0.8f), true);
            Stretch(scrim.rectTransform);
            _settlementRoot = scrim.gameObject;
            Image card = Panel(scrim.transform, "TouchdownReceiptCard", _button, true);
            RectTransform cardRect = card.rectTransform;
            cardRect.anchorMin = new Vector2(0.5f, 0.5f); cardRect.anchorMax = new Vector2(0.5f, 0.5f);
            cardRect.pivot = new Vector2(0.5f, 0.5f); cardRect.anchoredPosition = Vector2.zero; cardRect.sizeDelta = new Vector2(960f, 1160f);
            Image cardRail = Panel(card.transform, "RecoveryReceiptRail", _cyan);
            TopStretch(cardRail.rectTransform, 0f, 7f, 0f, 0f);
            TextMeshProUGUI receiptTitle = Text(card.transform, "TouchdownReceiptTitle", font, small + 6f, _amber, TextAlignmentOptions.Center,
                "RECOVERY COMPLETE  //  TOUCHDOWN RECEIPT", true);
            At(receiptTitle.rectTransform, 32f, 34f, 896f, 52f);
            TextMeshProUGUI gradeCaption = Text(card.transform, "RecoveryGradeCaption", font, small - 3f, _muted, TextAlignmentOptions.Center, "TOUCHDOWN GRADE", false);
            At(gradeCaption.rectTransform, 32f, 98f, 896f, 32f);
            _settlementGrade = Text(card.transform, "RecoveryGradeLetter", font, 148f, _green, TextAlignmentOptions.Center, "S", true);
            At(_settlementGrade.rectTransform, 32f, 128f, 896f, 202f);
            _settlementDetail = Text(card.transform, "TouchdownGradeDetail", font, small + 2f, _cyan, TextAlignmentOptions.Center, "", true);
            At(_settlementDetail.rectTransform, 32f, 334f, 896f, 38f);
            _settlementLateral = Text(card.transform, "TouchdownLateralOffset", font, small + 4f, _hudText, TextAlignmentOptions.Center, "", true);
            At(_settlementLateral.rectTransform, 32f, 384f, 896f, 38f);
            _settlementSpeed = Text(card.transform, "TouchdownImpactSpeed", font, small + 4f, _hudText, TextAlignmentOptions.Center, "", true);
            At(_settlementSpeed.rectTransform, 32f, 426f, 896f, 38f);
            _settlementCombo = Text(card.transform, "RecoveryCombo", font, small, _amber, TextAlignmentOptions.Center, "", true);
            At(_settlementCombo.rectTransform, 32f, 472f, 896f, 36f);
            _settlementTolerance = Text(card.transform, "RecoveryToleranceAndMultiplier", font, small - 2f, _cyan, TextAlignmentOptions.Center, "", true);
            At(_settlementTolerance.rectTransform, 32f, 514f, 896f, 34f);
            TextMeshProUGUI payoutCaption = Text(card.transform, "RecoveryPayoutCaption", font, small - 4f, _muted, TextAlignmentOptions.Center,
                "RECOVERY PAYOUT  //  CREDITED ONCE TO THE LEDGER", false);
            At(payoutCaption.rectTransform, 32f, 568f, 896f, 30f);
            _settlementCash = Text(card.transform, "RecoveryCashReward", font, (float)h.ValueFontSize + 8f, _green, TextAlignmentOptions.Center, "$0.00", true);
            At(_settlementCash.rectTransform, 32f, 602f, 896f, 68f);
            _settlementScience = Text(card.transform, "RecoveryScienceReward", font, small + 8f, _cyan, TextAlignmentOptions.Center, "+0.0 RP", true);
            At(_settlementScience.rectTransform, 32f, 674f, 896f, 48f);
            Image outcomeBack = Panel(card.transform, "RecoveryOutcomeBannerBack", WithAlpha(background, 0.8f));
            At(outcomeBack.rectTransform, 54f, 744f, 852f, 76f);
            _settlementOutcome = Text(outcomeBack.transform, "RecoveryOutcomeBanner", font, small - 4f, _amber, TextAlignmentOptions.Center, "", true);
            Fill(_settlementOutcome.rectTransform);
            TextMeshProUGUI safety = Text(card.transform, "RecoveryNoDeductionNote", font, small - 5f, _muted, TextAlignmentOptions.Center,
                "RUD NEVER DEDUCTS CASH  //  BASE PRODUCTION AND AUTOSAVE STAY ONLINE", false);
            At(safety.rectTransform, 32f, 838f, 896f, 28f);
            _bonusButton = ActionButton(card.transform, font, "RecoveryOptionalDoubleRewardButton", 80f, 880f, 390f, 88f, 24f, "2x REWARD · OPTIONAL AD");
            _bonusLabel = _bonusButton.GetComponentInChildren<TextMeshProUGUI>();
            _bonusButton.onClick.AddListener(HandleBonusClicked);
            _shareButton = ActionButton(card.transform, font, "RecoveryShareRecordButton", 490f, 880f, 390f, 88f, 24f, "SHARE RECORD");
            _shareLabel = _shareButton.GetComponentInChildren<TextMeshProUGUI>();
            _shareButton.onClick.AddListener(HandleShareClicked);
            _bonusLine = new FixedTextBuffer(64);
            _shareLine = new FixedTextBuffer(64);
            _returnButton = ActionButton(card.transform, font, "RecoveryReturnToBaseButton", 80f, 990f, 800f, 100f, (float)h.ButtonFontSize + 2f, "RETURN TO BASE");
            _returnButton.onClick.AddListener(RequestReturn);
            TextMeshProUGUI footer = Text(card.transform, "RecoveryReceiptFooter", font, small - 5f, _muted, TextAlignmentOptions.Center,
                "ENERGY CELL SPENT ON LAUNCH  //  IDEMPOTENT SETTLEMENT", false);
            At(footer.rectTransform, 32f, 1108f, 896f, 26f);
            _settlementRoot.SetActive(false);

            _altitudeLine = new FixedTextBuffer(64);
            _velocityLine = new FixedTextBuffer(64);
            _lateralLine = new FixedTextBuffer(160);
            _fuelLine = new FixedTextBuffer(96);
            _gimbalLine = new FixedTextBuffer(128);
            _feedbackLine = new FixedTextBuffer(128);
            _detailLine = new FixedTextBuffer(128);
            _receiptLateralLine = new FixedTextBuffer(96);
            _receiptSpeedLine = new FixedTextBuffer(96);
            _receiptComboLine = new FixedTextBuffer(128);
            _receiptToleranceLine = new FixedTextBuffer(128);
            _cashLine = new FixedTextBuffer(48);
            _scienceLine = new FixedTextBuffer(64);
            _outcomeLine = new FixedTextBuffer(160);
            _canvasRoot.SetActive(false);
        }

        public PrecisionRecoveryOverlayState State { get { return _state; } }
        public PrecisionRecoveryController Controller { get { return _controller; } }
        public bool IsFocused { get { return _state != PrecisionRecoveryOverlayState.Hidden; } }
        public GameObject CanvasRoot { get { return _canvasRoot; } }
        public GameObject ThrusterButtonObject { get { return _primaryImage != null ? _primaryImage.gameObject : null; } }
        public Button ReturnButton { get { return _returnButton; } }
        public RecoverySteeringPad SteeringPad { get { return _steering; } }
        public double ThrottleVisual { get { return _controller != null && _state == PrecisionRecoveryOverlayState.Descending ? _controller.ThrustVisual : 0.0; } }
        public double ShakeVisual { get { return _controller != null && _state == PrecisionRecoveryOverlayState.Descending ? _controller.ShakeVisual : 0.0; } }
        public double GimbalVisual { get { return _controller != null && _state == PrecisionRecoveryOverlayState.Descending ? _controller.Gimbal : 0.0; } }

        public void Bind(PipelineOrchestrator orchestrator, TelemetryHud hud)
        {
            if (orchestrator == null) { throw new ArgumentNullException(nameof(orchestrator)); }
            if (_controller != null) { throw new InvalidOperationException("The recovery overlay is already bound."); }
            _hud = hud ?? throw new ArgumentNullException(nameof(hud));
            _orchestrator = orchestrator;
            PrecisionRecoveryRules recovery = orchestrator.Rules.PrecisionRecovery;
            _gradingRules = recovery.Grading;
            _descentRules = recovery.Descent;
            _lateralSpanMeters = Math.Max(1.0, _descentRules.SplashdownOffsetMeters);
            float bandHalf = (float)Math.Min(0.5, _gradingRules.BaseGradeSMaxOffsetMeters / _lateralSpanMeters);
            _lateralWindowRect.anchorMin = new Vector2(0.5f - bandHalf, 0f);
            _lateralWindowRect.anchorMax = new Vector2(0.5f + bandHalf, 1f);
            _controller = new PrecisionRecoveryController(orchestrator);
        }

        /// <summary>Connects the voluntary 2x / share controls to the host-backed save service.</summary>
        public void BindSaveManager(SaveManager saveManager)
        {
            if (saveManager == null) { throw new ArgumentNullException(nameof(saveManager)); }
            if (_saveManager != null) { throw new InvalidOperationException("The recovery overlay already has a save manager."); }
            _saveManager = saveManager;
            _shownBonusMode = -1;
            _shownShareCount = -1;
        }

        public bool StartRecovery()
        {
            if (_disposed || _controller == null || _state != PrecisionRecoveryOverlayState.Hidden) { return false; }
            if (!_orchestrator.CanBeginRecovery) { return false; }
            _controller.BeginRecovery();
            _presentedReceipt = -1L;
            _messageCode = -1;
            _shownBonusMode = -1;
            _state = PrecisionRecoveryOverlayState.Descending;
            _canvasRoot.SetActive(true);
            _flightRoot.SetActive(true);
            _settlementRoot.SetActive(false);
            _hud.SetManualFlightFocused(true);
            _director.RequestZone(StageZone.Flight);
            _throttle.Bind(HandleThrusterPressed, HandleThrusterReleased);
            _steering.Bind(HandleSteeringDrag);
            WriteFeedback("GUIDANCE ONLINE  //  HOLD COURSE UNTIL THE BURN GATE", _green);
            UpdateLiveView(0f);
            UpdateVehicleVisual();
            return true;
        }

        public void Tick(float deltaTime, PipelineOrchestrator orchestrator)
        {
            if (_disposed || _controller == null || orchestrator == null || !ReferenceEquals(_orchestrator, orchestrator)) { return; }
            if (_state == PrecisionRecoveryOverlayState.Hidden) { return; }
            float dt = deltaTime > 0f && !float.IsNaN(deltaTime) && !float.IsInfinity(deltaTime) ? deltaTime : 0f;
            if (_state == PrecisionRecoveryOverlayState.Returning)
            {
                if (_director.TargetZone != StageZone.Base) { _director.RequestZone(StageZone.Base); }
                UpdateVehicleVisual();
                if (_director.IsAtBase) { FinishReturn(); }
                return;
            }

            if (_controller.IsActive)
            {
                if (_director.TargetZone != StageZone.Flight) { _director.RequestZone(StageZone.Flight); }
                _controller.Tick(dt);
            }
            _director.SetAltitudeKm(Math.Max(0.0, _controller.AltitudeMeters) / 1000.0);
            UpdateVehicleVisual();
            RecoverySettlement result = _controller.Settlement;
            if (result != null) { PresentSettlement(result); RefreshBonusUi(); }
            else { UpdateLiveView(dt); }
        }

        public void HandleCue(RecoveryCue cue)
        {
            if (_disposed) { return; }
            if (cue == RecoveryCue.ReentryStarted)
            {
                WriteFeedback("GUIDANCE ONLINE  //  TRACK CROSSWIND, THEN ARM THE RETRO BURN", _green);
            }
            else if (cue == RecoveryCue.BurnGateReached)
            {
                WriteFeedback("BURN GATE REACHED  //  HOLD THE THRUSTER TO BRAKE", _amber);
            }
            else if (cue == RecoveryCue.FuelEmpty)
            {
                WriteFeedback("PROPELLANT DEPLETED  //  COASTING TO TOUCHDOWN", _red);
            }
            else if (cue == RecoveryCue.GradeS)
            {
                WriteFeedback("TOUCHDOWN  //  NOMINAL CATCH ON THE DRONESHIP", _green);
            }
            else if (cue == RecoveryCue.GradeA)
            {
                WriteFeedback("TOUCHDOWN  //  WITHIN THE A-GRADE WINDOWS", _cyan);
            }
            else if (cue == RecoveryCue.Rud)
            {
                WriteFeedback("VEHICLE LOST  //  RECOVERY PAYOUT CREDITED, NEVER A DEBIT", _red);
            }
        }

        public void RequestReturn()
        {
            if (_disposed || _state != PrecisionRecoveryOverlayState.Descending || _controller == null || _controller.Settlement == null) { return; }
            _state = PrecisionRecoveryOverlayState.Returning;
            _throttle.Unbind();
            _steering.Unbind();
            _director.RequestZone(StageZone.Base);
        }

        public void Dispose()
        {
            if (_disposed) { return; }
            _disposed = true;
            _throttle.Unbind();
            _steering.Unbind();
            _returnButton.onClick.RemoveListener(RequestReturn);
            _bonusButton.onClick.RemoveListener(HandleBonusClicked);
            _shareButton.onClick.RemoveListener(HandleShareClicked);
            _saveManager = null;
            _hud = null;
            _orchestrator = null;
            _controller = null;
            if (_canvasRoot != null) { UnityEngine.Object.Destroy(_canvasRoot); }
        }

        private void HandleThrusterPressed() { if (_controller != null && _controller.IsActive) { _controller.PressPrimary(); } }
        private void HandleThrusterReleased() { if (_controller != null && _controller.IsActive) { _controller.ReleasePrimary(); } }
        private void HandleSteeringDrag(float delta) { if (_controller != null && _controller.IsActive) { _controller.DragHorizontal(delta); } }

        private void UpdateVehicleVisual()
        {
            if (_flightRoot.activeSelf)
            {
                // The flight view samples this on the same frame; no material or transform allocations per tick.
                _ = ThrottleVisual;
            }
        }

        private void UpdateLiveView(float dt)
        {
            _altitudeLine.Clear();
            _altitudeLine.AppendFixed(_controller.AltitudeMeters, 1);
            _altitudeLine.Append(" M AGL");
            _altitudeLabel.SetCharArray(_altitudeLine.Raw, 0, _altitudeLine.Length);

            _velocityLine.Clear();
            _velocityLine.Append("V/S ");
            _velocityLine.AppendFixed(_controller.DownwardVelocityMps, 1);
            _velocityLine.Append(" M/S");
            _velocityLabel.SetCharArray(_velocityLine.Raw, 0, _velocityLine.Length);
            _velocityLabel.color = _controller.DownwardVelocityMps > _gradingRules.BaseGradeAMaxSpeedMps ? _amber : _cyan;

            _lateralLine.Clear();
            _lateralLine.Append("X ");
            _lateralLine.AppendFixed(_controller.LateralOffsetMeters, 1);
            _lateralLine.Append(" M  //  VX ");
            _lateralLine.AppendFixed(_controller.LateralVelocityMps, 2);
            _lateralLine.Append(" M/S  //  WIND ");
            _lateralLine.AppendFixed(_controller.WindAccelerationMps2, 2);
            _lateralLine.Append(" M/S2");
            _lateralLabel.color = Math.Abs(_controller.LateralOffsetMeters) >= _controller.SplashdownLimitMeters ? _red : _amber;
            _lateralLabel.SetCharArray(_lateralLine.Raw, 0, _lateralLine.Length);
            double normalizedX = Math.Max(-1.0, Math.Min(1.0, _controller.LateralOffsetMeters / _lateralSpanMeters));
            float markerX = (float)(0.5 + 0.5 * normalizedX);
            Vector2 markerMin = _lateralMarker.rectTransform.anchorMin;
            markerMin.x = markerX; markerMin.y = 0.5f;
            _lateralMarker.rectTransform.anchorMin = markerMin;
            _lateralMarker.rectTransform.anchorMax = markerMin;
            _lateralMarker.color = Math.Abs(_controller.LateralOffsetMeters) >= _controller.SplashdownLimitMeters ? _red
                : (Math.Abs(_controller.LateralOffsetMeters) <= _gradingRules.BaseGradeAMaxOffsetMeters ? _green : _cyan);

            double fuel = _controller.Fuel;
            double fuelFraction = _controller.FuelNormalized;
            _fuelLine.Clear();
            _fuelLine.Append("PROPELLANT ");
            _fuelLine.AppendFixed(fuel, 1);
            _fuelLine.Append(" / ");
            _fuelLine.AppendInt((long)Math.Round(_descentRules.FuelCapacity));
            _fuelLine.Append(" KG");
            _fuelLabel.SetCharArray(_fuelLine.Raw, 0, _fuelLine.Length);
            Vector2 fuelMax = _fuelFill.rectTransform.anchorMax;
            fuelMax.x = (float)fuelFraction;
            _fuelFill.rectTransform.anchorMax = fuelMax;
            _fuelFill.rectTransform.offsetMax = Vector2.zero;
            Color fuelColor = fuel <= 1e-9 ? _red : (fuelFraction < 0.25 ? _amber : _cyan);
            _fuelFill.color = fuelColor;
            _fuelLabel.color = fuelColor;

            _gimbalLine.Clear();
            _gimbalLine.Append("FIN DEFLECTION ");
            _gimbalLine.AppendFixed(_controller.Gimbal, 2);
            _gimbalLine.Append("  //  DRAG LEFT / RIGHT TO STEER");
            _gimbalLabel.SetCharArray(_gimbalLine.Raw, 0, _gimbalLine.Length);
            Vector2 gimbalAnchors = _gimbalMarker.rectTransform.anchorMin;
            gimbalAnchors.x = (float)(0.5 + 0.5 * Math.Max(-1.0, Math.Min(1.0, _controller.Gimbal)));
            gimbalAnchors.y = 0.5f;
            _gimbalMarker.rectTransform.anchorMin = gimbalAnchors;
            _gimbalMarker.rectTransform.anchorMax = gimbalAnchors;

            RecoveryPhase phase = _controller.Phase;
            bool burning = _controller.IsBurning;
            int code = (int)phase * 2 + (burning ? 1 : 0);
            if (code != _messageCode)
            {
                _messageCode = code;
                if (phase == RecoveryPhase.Reentry)
                {
                    _stageLabel.text = "01  REENTRY COAST  //  GUIDANCE LOCKED";
                    _stageLabel.color = _cyan;
                    _gateLabel.text = "RETRO BURN GATE AT 2200 M  //  FIN TRIM ACTIVE";
                    _gateLabel.color = _amber;
                }
                else if (phase == RecoveryPhase.RetroBurn)
                {
                    _stageLabel.text = burning ? "02  RETRO BURN  //  THRUSTER FIRING" : "02  RETRO BURN WINDOW  //  THRUSTER ARMED";
                    _stageLabel.color = burning ? _amber : _green;
                    _gateLabel.text = burning ? "RETRO BURN ACTIVE  //  RELEASE TO TRIM TOUCHDOWN SPEED" : "RETRO BURN ARMED  //  HOLD THE THRUSTER TO BRAKE";
                    _gateLabel.color = burning ? _green : _amber;
                }
                else
                {
                    _stageLabel.text = "03  TOUCHDOWN  //  GRADE CONFIRMED";
                    _stageLabel.color = _green;
                    _gateLabel.text = "TOUCHDOWN CAPTURE  //  RECOVERY COMPLETE";
                    _gateLabel.color = _green;
                }
            }
        }

        private void PresentSettlement(RecoverySettlement result)
        {
            if (_presentedReceipt == result.AttemptId) { return; }
            _presentedReceipt = result.AttemptId;
            _displayedCash = result.CashReward;
            _displayedScience = result.ScienceReward;
            _shownBonusMode = -1;
            _shownShareCount = -1;
            if (result.Grade == RecoveryGrade.S && _saveManager != null) { _saveManager.Vibrate(HapticStyle.Heavy); }
            if (_flightRoot.activeSelf)
            {
                _throttle.Unbind();
                _steering.Unbind();
                _flightRoot.SetActive(false);
                _settlementRoot.SetActive(true);
            }

            Color gradeColor = result.Grade == RecoveryGrade.S ? _green : (result.Grade == RecoveryGrade.A ? _cyan : _red);
            _settlementGrade.color = gradeColor;
            _settlementGrade.text = result.Grade == RecoveryGrade.S ? "S" : (result.Grade == RecoveryGrade.A ? "A" : "RUD");
            _settlementGrade.fontSize = result.Grade == RecoveryGrade.Rud ? 112f : 148f;
            _detailLine.Clear();
            if (result.Grade == RecoveryGrade.S)
            {
                _detailLine.Append("TOUCHDOWN CONFIRMED  //  CAUGHT BY THE DRONESHIP");
                _settlementDetail.color = _green;
            }
            else if (result.Grade == RecoveryGrade.A)
            {
                _detailLine.Append("TOUCHDOWN CONFIRMED  //  INSIDE A-GRADE LIMITS");
                _settlementDetail.color = _cyan;
            }
            else
            {
                _detailLine.Append("VEHICLE LOST  //  RESCUE AND SALVAGE COMPLETE");
                _settlementDetail.color = _red;
            }
            _settlementDetail.SetCharArray(_detailLine.Raw, 0, _detailLine.Length);

            _receiptLateralLine.Clear();
            _receiptLateralLine.Append("LATERAL OFFSET  ");
            _receiptLateralLine.AppendFixed(result.LateralOffsetMeters, 2);
            _receiptLateralLine.Append(" M");
            _settlementLateral.SetCharArray(_receiptLateralLine.Raw, 0, _receiptLateralLine.Length);
            _receiptSpeedLine.Clear();
            _receiptSpeedLine.Append("TOUCHDOWN SPEED  ");
            _receiptSpeedLine.AppendFixed(result.TouchdownSpeedMps, 2);
            _receiptSpeedLine.Append(" M/S");
            _settlementSpeed.SetCharArray(_receiptSpeedLine.Raw, 0, _receiptSpeedLine.Length);

            _receiptComboLine.Clear();
            _receiptComboLine.Append("S CATCH COMBO  x");
            _receiptComboLine.AppendInt(result.ComboCount);
            _receiptComboLine.Append("  //  +");
            _receiptComboLine.AppendFixed(result.ComboBonusMultiplier * 100.0, 1);
            _receiptComboLine.Append("% CASH BONUS");
            _settlementCombo.color = result.ComboBonusMultiplier > 0.0 ? _amber : _muted;
            _settlementCombo.SetCharArray(_receiptComboLine.Raw, 0, _receiptComboLine.Length);
            _receiptToleranceLine.Clear();
            _receiptToleranceLine.Append("AVIONICS TOLERANCE x");
            _receiptToleranceLine.AppendFixed(result.ToleranceScale, 2);
            _receiptToleranceLine.Append("  //  TOTAL CASH x");
            _receiptToleranceLine.AppendFixed(result.CashMultiplier, 2);
            _settlementTolerance.SetCharArray(_receiptToleranceLine.Raw, 0, _receiptToleranceLine.Length);

            _cashLine.Clear();
            _cashLine.Append('+');
            _cashLine.AppendCurrency(result.CashReward);
            _settlementCash.SetCharArray(_cashLine.Raw, 0, _cashLine.Length);
            _scienceLine.Clear();
            _scienceLine.Append('+');
            _scienceLine.AppendFixed(result.ScienceReward, 1);
            _scienceLine.Append(" RP");
            _settlementScience.SetCharArray(_scienceLine.Raw, 0, _scienceLine.Length);

            _outcomeLine.Clear();
            if (result.IsRud)
            {
                _outcomeLine.Append(result.FailureReason == RecoveryFailureReason.Splashdown ? "RUD  //  SPLASHDOWN OUTSIDE THE DRONESHIP"
                    : (result.FailureReason == RecoveryFailureReason.Overspeed ? "RUD  //  IMPACT OVERSPEED" : "RUD  //  OUTSIDE LANDING LIMITS"));
                _outcomeLine.Append("  //  RESCUE CREDITED");
                _settlementOutcome.color = _red;
            }
            else if (result.Grade == RecoveryGrade.S)
            {
                _outcomeLine.Append("NOMINAL CATCH  //  BOOSTER RECOVERED FOR REUSE");
                _settlementOutcome.color = _green;
            }
            else
            {
                _outcomeLine.Append("A-GRADE TOUCHDOWN  //  BOOSTER RECOVERED FOR REUSE");
                _settlementOutcome.color = _cyan;
            }
            _settlementOutcome.SetCharArray(_outcomeLine.Raw, 0, _outcomeLine.Length);
        }

        private void HandleBonusClicked()
        {
            if (_saveManager == null || _state != PrecisionRecoveryOverlayState.Descending) { return; }
            _saveManager.RequestFlightRewardBonus(HandleBonusOutcome);
        }

        private void HandleBonusOutcome(RewardedAdResult outcome)
        {
            if (outcome != RewardedAdResult.Completed || _orchestrator == null) { return; }
            FlightRewardBonusReceipt receipt = _orchestrator.LastFlightBonusReceipt;
            if (receipt == null || !receipt.IsRecovery || receipt.AttemptId != _presentedReceipt) { return; }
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
            if (_saveManager == null || _state != PrecisionRecoveryOverlayState.Descending) { return; }
            _saveManager.ShareRecord();
            _shownShareCount = -1;
            RefreshBonusUi();
        }

        private void RefreshBonusUi()
        {
            if (_bonusButton == null) { return; }
            bool settlementVisible = _state == PrecisionRecoveryOverlayState.Descending && _controller != null && _controller.Settlement != null;
            int mode = 0;
            bool canClick = false;
            if (_saveManager != null && settlementVisible)
            {
                bool pending = _orchestrator != null && _orchestrator.PendingRecoveryBonusOffer != null;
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
                if (shares > 0) { _shareLine.Append(" · SENT "); _shareLine.AppendInt(shares); }
                _shareLabel.SetCharArray(_shareLine.Raw, 0, _shareLine.Length);
            }
        }

        private void WriteFeedback(string message, Color color)
        {
            _feedbackLine.Clear();
            _feedbackLine.Append(message);
            _feedbackLabel.color = color;
            _feedbackLabel.SetCharArray(_feedbackLine.Raw, 0, _feedbackLine.Length);
        }

        private void FinishReturn()
        {
            _state = PrecisionRecoveryOverlayState.Hidden;
            _messageCode = -1;
            _throttle.Unbind();
            _steering.Unbind();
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
            Stretch(go.GetComponent<RectTransform>());
            return go;
        }

        private static void Stretch(RectTransform rect)
        {
            rect.anchorMin = Vector2.zero; rect.anchorMax = Vector2.one;
            rect.offsetMin = Vector2.zero; rect.offsetMax = Vector2.zero;
        }

        private static void Fill(RectTransform rect) { Stretch(rect); }

        private static void TopStretch(RectTransform rect, float top, float height, float left, float right)
        {
            rect.anchorMin = new Vector2(0f, 1f); rect.anchorMax = new Vector2(1f, 1f);
            rect.offsetMin = new Vector2(left, -top - height); rect.offsetMax = new Vector2(-right, -top);
        }

        private static void BottomStretch(RectTransform rect, float height, float bottom, float left, float right)
        {
            rect.anchorMin = new Vector2(0f, 0f); rect.anchorMax = new Vector2(1f, 0f);
            rect.offsetMin = new Vector2(left, bottom); rect.offsetMax = new Vector2(-right, bottom + height);
        }

        private static void At(RectTransform rect, float left, float top, float width, float height)
        {
            rect.anchorMin = new Vector2(0f, 1f); rect.anchorMax = new Vector2(0f, 1f); rect.pivot = new Vector2(0f, 1f);
            rect.anchoredPosition = new Vector2(left, -top); rect.sizeDelta = new Vector2(width, height);
        }

        private static Image Panel(Transform parent, string name, Color color, bool raycast = false)
        {
            GameObject go = new GameObject(name, typeof(RectTransform));
            go.transform.SetParent(parent, false);
            Image image = go.AddComponent<Image>();
            image.color = color; image.raycastTarget = raycast;
            return image;
        }

        private static TextMeshProUGUI Text(Transform parent, string name, TMP_FontAsset font, float size, Color color,
            TextAlignmentOptions alignment, string caption, bool bold)
        {
            GameObject go = new GameObject(name, typeof(RectTransform));
            go.transform.SetParent(parent, false);
            TextMeshProUGUI text = go.AddComponent<TextMeshProUGUI>();
            text.font = font; text.fontSize = size; text.color = color; text.alignment = alignment;
            text.enableWordWrapping = false; text.overflowMode = TextOverflowModes.Ellipsis; text.raycastTarget = false;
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
            colors.normalColor = _button; colors.highlightedColor = _cyan; colors.pressedColor = _amber;
            colors.selectedColor = _cyan; colors.disabledColor = _disabled; colors.colorMultiplier = 1f; colors.fadeDuration = 0.06f;
            button.colors = colors;
            image.color = Color.white;
            TextMeshProUGUI label = Text(image.transform, name + "Text", font, fontSize, Color.white, TextAlignmentOptions.Center, caption, true);
            Fill(label.rectTransform);
            return button;
        }
    }
}
