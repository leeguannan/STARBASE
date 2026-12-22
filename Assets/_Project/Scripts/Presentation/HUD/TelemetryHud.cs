using System;
using System.Collections.Generic;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Gameplay;
using Starbase.Presentation.Pooling;
using Starbase.Presentation.Telemetry;
using Starbase.Presentation.Views;
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Contracts;
using Starbase.Simulation.Crew;
using Starbase.Simulation.Station;
using TMPro;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace Starbase.Presentation.HUD
{
    /// <summary>
    /// Runtime-built uGUI drawer. Factory and assembly pages share one canvas;
    /// text changes use preallocated buffers and all pointer targets are pooled or authored once.
    /// </summary>
    public sealed partial class TelemetryHud
    {
        private enum FacilityTrack { Speed = 0, Benefit = 1, Slot = 2 }

        private const int FacilityCount = 3;
        private const int TrackCount = 3;
        private const int GenerationCount = 4;
        private const int CrewGateCount = 4;
        private const int OfficerCount = 4;
        private const int ContractSlotCount = 3;

        private enum CrewFeedback
        {
            None = 0, Enabled, Disabled, DeniedUnsupported, DeniedReliability, DeniedPod, DeniedTower,
            PurchasedPod, PurchasedTower, InsufficientCash, InsufficientScience, AlreadyOwned
        }

        private readonly PresentationRules _rules;
        private readonly PresentationPaletteConfig _palette;
        private readonly TelemetryViewModel _telemetry = new TelemetryViewModel();
        private readonly Camera _camera;
        private readonly GameObject _canvasRoot;
        private readonly Canvas _canvas;
        private readonly RectTransform _popupLayer;
        private readonly ObjectPool<PooledPopupView> _popups;
        private readonly TextMeshProUGUI _fundsValue;
        private readonly TextMeshProUGUI _scienceValue;
        private readonly TextMeshProUGUI _bottleneckValue;
        private readonly TextMeshProUGUI _vabRpmValue;
        private readonly TextMeshProUGUI _padRpmValue;
        private readonly TextMeshProUGUI _recoveryRpmValue;
        private readonly TextMeshProUGUI _milestoneValue;
        private readonly Image _milestoneFill;
        private readonly MilestoneCelebrationQueue<MilestoneCelebrationSlot> _celebrations;
        private readonly MilestoneCelebrationSlot[] _celebrationSlots;
        private readonly PooledPopupView _celebrationBanner;
        private readonly GameObject _offlineModal;
        private readonly TextMeshProUGUI _offlineDurationValue;
        private readonly TextMeshProUGUI _offlineBaseValue;
        private readonly TextMeshProUGUI _offlineRewardedValue;
        private readonly TextMeshProUGUI _offlineStatus;
        private readonly Button _offlineDirectButton;
        private readonly Button _offlineRewardedButton;
        private readonly TextMeshProUGUI _offlineDirectLabel;
        private readonly TextMeshProUGUI _offlineRewardedLabel;
        private readonly Button _zoneToggleButton;
        private readonly TextMeshProUGUI _zoneToggleLabel;
        private readonly Button _manualFlightButton;
        private readonly TextMeshProUGUI _manualFlightLabel;
        private readonly Button _recoveryButton;
        private readonly TextMeshProUGUI _recoveryButtonLabel;
        private readonly TextMeshProUGUI _recoveryEnergyLabel;
        private readonly RectTransform[] _recoveryFillRects = new RectTransform[8];
        private int _recoveryCellCount;
        private Image _recoveryEnergyStrip;
        private Button _humanRatingTabButton;
        private TextMeshProUGUI _humanRatingTabLabel;
        private GameObject _humanRatingPage;
        private Image _crewStatusBand;
        private Image _crewStatusRail;
        private TextMeshProUGUI _crewVerdictValue;
        private TextMeshProUGUI _crewSummaryValue;
        private TextMeshProUGUI _crewBonusValue;
        private TextMeshProUGUI _crewModeBadge;
        private TextMeshProUGUI _crewReliabilityGateCaption;
        private readonly TextMeshProUGUI[] _crewGateValues = new TextMeshProUGUI[CrewGateCount];
        private readonly Image[] _crewGateRails = new Image[CrewGateCount];
        private Button _researchCrewPodButton;
        private Button _researchEscapeTowerButton;
        private TextMeshProUGUI _researchCrewPodLabel;
        private TextMeshProUGUI _researchEscapeTowerLabel;
        private TextMeshProUGUI _crewFeedbackValue;
        private Button _crewedModeToggleButton;
        private TextMeshProUGUI _crewedModeToggleLabel;
        private TextMeshProUGUI _crewRecordValue;
        private TextMeshProUGUI _crewTermsValue;
        private GameObject _crewRadioBanner;
        private Image _crewRadioRail;
        private TextMeshProUGUI _crewRadioText;
        private CrewFeedback _crewFeedback = CrewFeedback.None;
        private float _crewRadioRemaining;
        private FixedTextBuffer _crewVerdictLine;
        private FixedTextBuffer _crewSummaryLine;
        private FixedTextBuffer _crewBonusLine;
        private FixedTextBuffer _crewModeLine;
        private FixedTextBuffer _crewGenerationLine;
        private FixedTextBuffer _crewReliabilityLine;
        private FixedTextBuffer _crewReliabilityCaption;
        private FixedTextBuffer _crewPodLine;
        private FixedTextBuffer _crewTowerLine;
        private FixedTextBuffer _crewPodButtonLine;
        private FixedTextBuffer _crewTowerButtonLine;
        private FixedTextBuffer _crewToggleLine;
        private FixedTextBuffer _crewFeedbackLine;
        private FixedTextBuffer _crewRecordLine;
        private FixedTextBuffer _crewTermsLine;
        private FixedTextBuffer _crewRadioLine;
        private sealed class MilestoneCelebrationSlot
        {
            public FixedTextBuffer Text = new FixedTextBuffer(128);
        }
        private readonly Color _hudText;
        private readonly Color _muted;
        private readonly Color _dark;
        private readonly Color _hudButton;
        private readonly Color _hudDisabled;
        private readonly Color _amber;
        private readonly Color _green;
        private readonly Color _red;
        private readonly Color _cyan;
        private readonly Color _orange;
        private readonly BlueprintArtConfig.PopupSpec _popupArt;
        private readonly Color _popupYield;
        private readonly Color _popupRecovered;
        private readonly Color _popupSalvage;
        private readonly Color _popupAlert;
        private readonly Color _popupInformation;
        private readonly Color _popupOutline;
        private int _yieldLaneCursor;
        private FixedTextBuffer _vabLine;
        private FixedTextBuffer _padLine;
        private FixedTextBuffer _recoveryLine;
        // Mutable buffers: readonly struct fields would mutate a defensive copy and stay empty.
        private FixedTextBuffer _moduleLine;
        private FixedTextBuffer _rocketStatsLine;
        private FixedTextBuffer _facilitySummaryLine;
        private FixedTextBuffer _offlineLine;
        private readonly FixedTextBuffer[] _facilityButtonLines = new FixedTextBuffer[FacilityCount * TrackCount];
        private readonly BigDouble[] _facilityCostCache = new BigDouble[FacilityCount * TrackCount];
        private readonly int[] _facilityButtonStateCache = new int[FacilityCount * TrackCount];
        private readonly int[] _facilitySummaryStateCache = new int[FacilityCount];
        private readonly Button[] _facilityButtons = new Button[FacilityCount * TrackCount];
        private readonly TextMeshProUGUI[] _facilityButtonLabels = new TextMeshProUGUI[FacilityCount * TrackCount];
        private readonly TextMeshProUGUI[] _facilitySummaries = new TextMeshProUGUI[FacilityCount];
        private readonly Button[] _moduleButtons = new Button[RocketModuleRules.ModuleCount];
        private readonly TextMeshProUGUI[] _moduleButtonLabels = new TextMeshProUGUI[RocketModuleRules.ModuleCount];
        private readonly TextMeshProUGUI[] _moduleCaptions = new TextMeshProUGUI[RocketModuleRules.ModuleCount];
        private readonly BigDouble[] _moduleCostCache = new BigDouble[RocketModuleRules.ModuleCount];
        private readonly double[] _moduleLevelCache = new double[RocketModuleRules.ModuleCount];
        private readonly FixedTextBuffer[] _moduleCostLines = new FixedTextBuffer[RocketModuleRules.ModuleCount];
        private readonly Button[] _generationButtons = new Button[GenerationCount];
        private readonly TextMeshProUGUI[] _generationLabels = new TextMeshProUGUI[GenerationCount];
        private Button _facilitiesTabButton;
        private Button _assemblyTabButton;
        private TextMeshProUGUI _facilitiesTabLabel;
        private TextMeshProUGUI _assemblyTabLabel;
        private Button _crewTabButton;
        private TextMeshProUGUI _crewTabLabel;
        private Button _contractsTabButton;
        private TextMeshProUGUI _contractsTabLabel;
        private GameObject _crewPage;
        private GameObject _contractsPage;
        private readonly Button[] _officerPrimaryButtons = new Button[OfficerCount];
        private readonly TextMeshProUGUI[] _officerPrimaryLabels = new TextMeshProUGUI[OfficerCount];
        private readonly Button[] _officerAssignButtons = new Button[OfficerCount];
        private readonly TextMeshProUGUI[] _officerAssignLabels = new TextMeshProUGUI[OfficerCount];
        private readonly TextMeshProUGUI[] _officerNameValues = new TextMeshProUGUI[OfficerCount];
        private readonly TextMeshProUGUI[] _officerStatusValues = new TextMeshProUGUI[OfficerCount];
        private readonly FixedTextBuffer[] _officerStatusLines = new FixedTextBuffer[OfficerCount];
        private readonly Button[] _contractClaimButtons = new Button[ContractSlotCount];
        private readonly TextMeshProUGUI[] _contractClaimLabels = new TextMeshProUGUI[ContractSlotCount];
        private readonly TextMeshProUGUI[] _contractOfferValues = new TextMeshProUGUI[ContractSlotCount];
        private readonly TextMeshProUGUI[] _contractStateValues = new TextMeshProUGUI[ContractSlotCount];
        private readonly TextMeshProUGUI[] _contractRewardValues = new TextMeshProUGUI[ContractSlotCount];
        private readonly FixedTextBuffer[] _contractStateLines = new FixedTextBuffer[ContractSlotCount];
        private readonly FixedTextBuffer[] _contractOfferLines = new FixedTextBuffer[ContractSlotCount];
        private readonly FixedTextBuffer[] _contractRewardLines = new FixedTextBuffer[ContractSlotCount];
        private TextMeshProUGUI _crewRosterSummaryValue;
        private TextMeshProUGUI _crewActionValue;
        private TextMeshProUGUI _contractsSummaryValue;
        private TextMeshProUGUI _contractsCooldownValue;
        private TextMeshProUGUI _contractsActionValue;
        private Button _contractsAdButton;
        private TextMeshProUGUI _contractsAdLabel;
        private FixedTextBuffer _crewRosterSummaryLine;
        private FixedTextBuffer _crewActionLine;
        private FixedTextBuffer _contractsSummaryLine;
        private FixedTextBuffer _contractsCooldownLine;
        private FixedTextBuffer _contractsActionLine;
        private AstronautActionResult _lastCrewAction = AstronautActionResult.Success;
        private bool _hasCrewAction;
        private string _lastCrewActionId = "";
        private ContractClaimFailure _lastClaimResult = ContractClaimFailure.None;
        private bool _hasClaimResult;
        private int _seenContractAdGrants = -1;
        private TextMeshProUGUI _statsValue;
        private GameObject _facilitiesPage;
        private GameObject _assemblyPage;
        private PipelineOrchestrator _boundOrchestrator;
        private double _refreshTimer;
        private bool _forceRefresh;
        private bool _facilityCacheValid;
        private bool _moduleCacheValid;
        private bool _generationCacheValid;
        private PooledPopupView _noticePopup;
        private int _drawerPage;
        private bool _showingHumanRating;
        private int _generationStateCache;
        private int _selectedTierCache;
        private int _nextCelebrationSlot;
        private bool _celebrationActive;
        private float _celebrationRemaining;
        private SaveManager _saveManager;
        private bool _offlineUiCacheValid;
        private int _offlineStateCache;
        private int _offlineRevisionCache;
        private string _offlineOfferIdCache = "";
        private ZoneCameraDirector _zoneDirector;
        private bool _zoneUiCacheValid;
        private int _zoneStateCache = -1;
        private FixedTextBuffer _zoneLine;
        private FixedTextBuffer _recoveryChargeLine;
        private int _recoveryChargesCache = -1;
        private int _recoveryProgressCache = -1;
        private const int StationModuleCount = 4;
        private Button _stationTabButton;
        private TextMeshProUGUI _stationTabLabel;
        private GameObject _stationPage;
        private readonly Button[] _stationModuleButtons = new Button[StationModuleCount];
        private readonly TextMeshProUGUI[] _stationModuleLabels = new TextMeshProUGUI[StationModuleCount];
        private readonly TextMeshProUGUI[] _stationModuleValues = new TextMeshProUGUI[StationModuleCount];
        private readonly FixedTextBuffer[] _stationModuleLines = new FixedTextBuffer[StationModuleCount];
        private TextMeshProUGUI _stationSummaryValue;
        private TextMeshProUGUI _stationCrewValue;
        private TextMeshProUGUI _stationCrewNoteValue;
        private TextMeshProUGUI _stationFeedbackValue;
        private Button _stationPostButton;
        private TextMeshProUGUI _stationPostLabel;
        private FixedTextBuffer _stationSummaryLine;
        private FixedTextBuffer _stationCrewLine;
        private FixedTextBuffer _stationCrewNoteLine;
        private FixedTextBuffer _stationFeedbackLine;
        private FixedTextBuffer _offlineClaimFeedbackLine;
        private string _shownOfflineClaimId = "";
        private bool _hasOfflineClaimFeedback;
        private StationModuleActionResult _lastStationModuleAction = StationModuleActionResult.Success;
        private AstronautActionResult _lastStationCrewAction = AstronautActionResult.Success;
        private bool _hasStationModuleAction;
        private bool _hasStationCrewAction;
        private int _stationCompletedWhenOrdered;

        /// <summary>Raised by the authored HUD entry; the presentation runtime owns the flight session.</summary>
        public event Action ManualFlightRequested;
        /// <summary>Raised by the energy-cell entry; the runtime opens the precision descent session.</summary>
        public event Action RecoveryRequested;
        /// <summary>Raised by the contract board; the persistence service owns the isolated rewarded-ad gate.</summary>
        public event Action ContractAdRefreshRequested;

        public TelemetryHud(Transform parent, Camera camera, PresentationRules rules, TMP_FontAsset font)
        {
            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
            _palette = rules.Palette;
            _camera = camera ?? throw new ArgumentNullException(nameof(camera));
            if (font == null) { throw new InvalidOperationException("TMP default font is missing. Import TMP Essential Resources first."); }
            PresentationHudConfig h = rules.Hud;
            _hudText = StageMaterials.ParseColor(_palette.HudText, "hudText");
            _muted = StageMaterials.ParseColor(_palette.HudMuted, "hudMuted");
            _dark = StageMaterials.ParseColor(_palette.Background, "background");
            _hudButton = StageMaterials.ParseColor(_palette.HudButton, "hudButton");
            _hudDisabled = StageMaterials.ParseColor(_palette.HudButtonDisabled, "hudButtonDisabled");
            _amber = StageMaterials.ParseColor(_palette.Amber, "amber");
            _green = StageMaterials.ParseColor(_palette.Green, "green");
            _red = StageMaterials.ParseColor(_palette.Red, "red");
            _cyan = StageMaterials.ParseColor(_palette.Cyan, "cyan");
            _orange = StageMaterials.ParseColor(_palette.Orange, "orange");
            _popupArt = BlueprintArtConfig.Shared.popup;
            _popupYield = BlueprintArtConfig.Srgb(_popupArt.yieldColor);
            _popupRecovered = BlueprintArtConfig.Srgb(_popupArt.recoveredColor);
            _popupSalvage = BlueprintArtConfig.Srgb(_popupArt.salvageColor);
            _popupAlert = BlueprintArtConfig.Srgb(_popupArt.alertColor);
            _popupInformation = BlueprintArtConfig.Srgb(_popupArt.informationColor);
            _popupOutline = BlueprintArtConfig.Srgb(_popupArt.outlineColor);

            _canvasRoot = new GameObject("TelemetryCanvas", typeof(RectTransform), typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            _canvasRoot.transform.SetParent(parent, false);
            Canvas canvas = _canvasRoot.GetComponent<Canvas>();
            _canvas = canvas;
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.pixelPerfect = false;
            CanvasScaler scaler = _canvasRoot.GetComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2((float)h.ReferenceWidth, (float)h.ReferenceHeight);
            // Expand fits the complete authored composition on portrait devices and wide editor views.
            scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.Expand;
            scaler.matchWidthOrHeight = 0f;
            if (EventSystem.current == null)
            {
                new GameObject("EventSystem", typeof(EventSystem), typeof(StandaloneInputModule));
            }

            float pad = (float)h.Padding;
            Image top = MakePanel(_canvasRoot.transform, "TelemetryPanel", _palette.HudPanel);
            RectTransform topRect = top.rectTransform;
            topRect.anchorMin = new Vector2(0f, 1f); topRect.anchorMax = new Vector2(1f, 1f); topRect.pivot = new Vector2(0.5f, 1f);
            topRect.anchoredPosition = new Vector2(0f, -(float)h.TopMargin);
            topRect.sizeDelta = new Vector2(-2f * (float)h.SideMargin, (float)h.PanelHeight);
            Image topAccent = MakePanel(top.transform, "AmberRail", _palette.Amber);
            topAccent.rectTransform.anchorMin = new Vector2(0f, 1f); topAccent.rectTransform.anchorMax = new Vector2(1f, 1f);
            topAccent.rectTransform.offsetMin = new Vector2(0f, -4f); topAccent.rectTransform.offsetMax = Vector2.zero;

            TextMeshProUGUI title = MakeText(top.transform, "Title", font, (float)h.TitleFontSize, _amber, TextAlignmentOptions.Left, "STARBASE  /  FLIGHT OPERATIONS");
            title.fontStyle = FontStyles.Bold;
            Anchor(title.rectTransform, 0f, 0.68f, 1f, 1f, pad, 0f, pad, 8f);
            TextMeshProUGUI fundsLabel = MakeText(top.transform, "FundsLabel", font, (float)h.LabelFontSize, _muted, TextAlignmentOptions.Left, "FUNDS");
            Anchor(fundsLabel.rectTransform, 0f, 0.47f, 0.38f, 0.68f, pad, 0f, 4f, 4f);
            _fundsValue = MakeText(top.transform, "FundsValue", font, (float)h.ValueFontSize, _hudText, TextAlignmentOptions.Left, "$0.00");
            _fundsValue.fontStyle = FontStyles.Bold;
            Anchor(_fundsValue.rectTransform, 0f, 0.08f, 0.38f, 0.47f, pad, 0f, 4f, 0f);
            TextMeshProUGUI scienceLabel = MakeText(top.transform, "ScienceLabel", font, (float)h.LabelFontSize, _muted, TextAlignmentOptions.Left, "RESEARCH");
            Anchor(scienceLabel.rectTransform, 0.38f, 0.47f, 0.64f, 0.68f, pad, 0f, 4f, 4f);
            _scienceValue = MakeText(top.transform, "ScienceValue", font, (float)h.ValueFontSize, _cyan, TextAlignmentOptions.Left, "0.0 RP");
            _scienceValue.fontStyle = FontStyles.Bold;
            Anchor(_scienceValue.rectTransform, 0.38f, 0.08f, 0.64f, 0.47f, pad, 0f, 4f, 0f);
            TextMeshProUGUI bottleneckLabel = MakeText(top.transform, "BottleneckLabel", font, (float)h.LabelFontSize, _muted, TextAlignmentOptions.Left, "FLOW STATUS");
            Anchor(bottleneckLabel.rectTransform, 0.64f, 0.47f, 1f, 0.68f, pad, 0f, pad, 4f);
            _bottleneckValue = MakeText(top.transform, "BottleneckValue", font, (float)h.SmallFontSize + 4f, _green, TextAlignmentOptions.Left, "BALANCED / 1.10x");
            _bottleneckValue.fontStyle = FontStyles.Bold;
            Anchor(_bottleneckValue.rectTransform, 0.64f, 0.08f, 1f, 0.47f, pad, 0f, pad, 0f);

            // A narrow manifest ribbon keeps the three live facility rates visible above the drawer.
            Image ribbon = MakePanel(_canvasRoot.transform, "TelemetryRibbon", _palette.HudPanel);
            RectTransform ribbonRect = ribbon.rectTransform;
            ribbonRect.anchorMin = new Vector2(0f, 1f); ribbonRect.anchorMax = new Vector2(1f, 1f); ribbonRect.pivot = new Vector2(0.5f, 1f);
            ribbonRect.anchoredPosition = new Vector2(0f, -(float)h.TopMargin - (float)h.PanelHeight - 10f);
            ribbonRect.sizeDelta = new Vector2(-2f * (float)h.SideMargin, (float)h.PanelHeight * 0.38f);
            _vabRpmValue = MakeText(ribbon.transform, "VabRpm", font, (float)h.SmallFontSize, _hudText, TextAlignmentOptions.Left, "VAB   0.00 RPM");
            Anchor(_vabRpmValue.rectTransform, 0f, 0f, 0.333f, 1f, pad, 0f, 0f, 0f);
            _padRpmValue = MakeText(ribbon.transform, "PadRpm", font, (float)h.SmallFontSize, _hudText, TextAlignmentOptions.Center, "PAD   0.00 RPM");
            Anchor(_padRpmValue.rectTransform, 0.333f, 0f, 0.666f, 1f, 0f, 0f, 0f, 0f);
            _recoveryRpmValue = MakeText(ribbon.transform, "RecoveryRpm", font, (float)h.SmallFontSize, _hudText, TextAlignmentOptions.Right, "RECOVERY   0.00 RPM");
            Anchor(_recoveryRpmValue.rectTransform, 0.666f, 0f, 1f, 1f, 0f, 0f, pad, 0f);

            PresentationMilestoneHudConfig milestone = rules.MilestoneHud;
            float ribbonHeight = (float)h.PanelHeight * 0.38f;
            float ribbonBottom = (float)h.TopMargin + (float)h.PanelHeight + 10f + ribbonHeight;
            float milestoneTop = ribbonBottom + (float)milestone.PanelGap;
            Image milestonePanel = MakePanel(_canvasRoot.transform, "MilestoneProgressPanel", _palette.HudPanel);
            RectTransform milestoneRect = milestonePanel.rectTransform;
            milestoneRect.anchorMin = new Vector2(0f, 1f); milestoneRect.anchorMax = new Vector2(1f, 1f); milestoneRect.pivot = new Vector2(0.5f, 1f);
            milestoneRect.anchoredPosition = new Vector2(0f, -milestoneTop);
            milestoneRect.sizeDelta = new Vector2(-2f * (float)h.SideMargin, (float)milestone.PanelHeight);
            Image milestoneRail = MakePanel(milestonePanel.transform, "MilestoneRail", _palette.Amber);
            Anchor(milestoneRail.rectTransform, 0f, 0f, 0f, 1f, 0f, 0f, -5f, 0f);
            float milestoneInnerWidth = (float)h.ReferenceWidth - 2f * (float)h.SideMargin - 2f * pad;
            TextMeshProUGUI milestoneTitle = MakeText(milestonePanel.transform, "MilestoneTitle", font, (float)h.SmallFontSize - 3f, _muted,
                TextAlignmentOptions.Left, "ALTITUDE RECORD  //  NEXT MILESTONE  //  TOTAL PAYOUT");
            AnchorAt(milestoneTitle.rectTransform, pad, 8f, milestoneInnerWidth, 28f);
            _milestoneValue = MakeText(milestonePanel.transform, "MilestoneValue", font, (float)h.SmallFontSize + 4f, _cyan,
                TextAlignmentOptions.Left, "PEAK 0.0 KM  //  NEXT --  //  TOTAL 1.00x");
            _milestoneValue.fontStyle = FontStyles.Bold;
            AnchorAt(_milestoneValue.rectTransform, pad, 34f, milestoneInnerWidth, 38f);
            float progressTop = (float)milestone.PanelHeight - (float)milestone.ProgressBarHeight - 12f;
            Image progressTrack = MakePanel(milestonePanel.transform, "MilestoneProgressTrack", _palette.HudButtonDisabled);
            AnchorAt(progressTrack.rectTransform, pad, progressTop, milestoneInnerWidth, (float)milestone.ProgressBarHeight);
            _milestoneFill = MakePanel(progressTrack.transform, "MilestoneProgressFill", _palette.Amber);
            RectTransform fillRect = _milestoneFill.rectTransform;
            fillRect.anchorMin = Vector2.zero;
            fillRect.anchorMax = new Vector2(0f, 1f);
            fillRect.pivot = new Vector2(0f, 0.5f);
            fillRect.offsetMin = Vector2.zero;
            fillRect.offsetMax = Vector2.zero;

            Image bottom = MakePanel(_canvasRoot.transform, "FactoryControlDeck", _palette.HudPanel);
            RectTransform bottomRect = bottom.rectTransform;
            bottomRect.anchorMin = new Vector2(0f, 0f); bottomRect.anchorMax = new Vector2(1f, 0f); bottomRect.pivot = new Vector2(0.5f, 0f);
            bottomRect.anchoredPosition = new Vector2(0f, (float)h.BottomMargin);
            bottomRect.sizeDelta = new Vector2(-2f * (float)h.SideMargin, (float)h.BottomPanelHeight + DeckTabExtraHeight);
            Image bottomRail = MakePanel(bottom.transform, "ControlRail", _palette.HudBorder);
            bottomRail.rectTransform.anchorMin = new Vector2(0f, 1f); bottomRail.rectTransform.anchorMax = new Vector2(1f, 1f);
            bottomRail.rectTransform.offsetMin = new Vector2(0f, -3f); bottomRail.rectTransform.offsetMax = Vector2.zero;

            float tabHeight = 50f;
            float tabGap = 8f;
            float tabWidth = ((float)h.ReferenceWidth - 2f * (float)h.SideMargin - 2f * pad - 3f * tabGap) / 4f;
            float tabFontSize = 30f;
            float rowOneTop = 12f;
            float rowTwoTop = rowOneTop + tabHeight + tabGap;
            float colStep = tabWidth + tabGap;
            // Two compact rows keep every portrait drawer label intact at 1080 reference width.
            _manualFlightButton = CreateActionButton(bottom.transform, font, "ManualFlightButton", pad, rowOneTop, tabWidth, tabHeight,
                tabFontSize, "FLIGHT", out _manualFlightLabel);
            ColorBlock manualColors = _manualFlightButton.colors;
            manualColors.normalColor = _amber;
            manualColors.highlightedColor = _orange;
            manualColors.selectedColor = _amber;
            _manualFlightButton.colors = manualColors;
            _crewTabButton = CreateActionButton(bottom.transform, font, "CrewTabButton", pad + colStep, rowOneTop, tabWidth, tabHeight,
                tabFontSize, "CREW", out _crewTabLabel);
            _contractsTabButton = CreateActionButton(bottom.transform, font, "ContractsTabButton", pad + 2f * colStep, rowOneTop, tabWidth, tabHeight,
                tabFontSize, "CONTRACTS", out _contractsTabLabel);
            _stationTabButton = CreateActionButton(bottom.transform, font, "OrbitalStationTabButton", pad + 3f * colStep, rowOneTop, tabWidth, tabHeight,
                tabFontSize, "STATION", out _stationTabLabel);
            _humanRatingTabButton = CreateActionButton(bottom.transform, font, "HumanRatingTabButton", pad, rowTwoTop, tabWidth, tabHeight,
                tabFontSize, "RATING", out _humanRatingTabLabel);
            _assemblyTabButton = CreateActionButton(bottom.transform, font, "AssemblyTabButton", pad + colStep, rowTwoTop, tabWidth, tabHeight,
                tabFontSize, "ASSEMBLY", out _assemblyTabLabel);
            _facilitiesTabButton = CreateActionButton(bottom.transform, font, "FacilitiesTabButton", pad + 2f * colStep, rowTwoTop, tabWidth, tabHeight,
                tabFontSize, "FACTORIES", out _facilitiesTabLabel);
            _zoneToggleButton = CreateActionButton(bottom.transform, font, "FlightZoneToggleButton", pad + 3f * colStep, rowTwoTop, tabWidth, tabHeight,
                tabFontSize, "ZONE VIEW", out _zoneToggleLabel);

            RectTransform facilities = CreatePage(bottom.transform, "FacilitiesPage");
            _facilitiesPage = facilities.gameObject;
            TextMeshProUGUI factoryTitle = MakeText(facilities, "FactoryTitle", font, (float)h.SmallFontSize - 1f, _amber, TextAlignmentOptions.Left, "FACTORY CONTROL  //  SPEED, BENEFIT AND SLOT TRACKS");
            AnchorAt(factoryTitle.rectTransform, pad, 82f, 964f, 30f);
            float facilityBlockTop = 118f;
            float facilityBlockStep = 178f;
            float blockHeight = 166f;
            float blockWidth = 964f;
            float buttonLeft = 12f;
            float buttonGap = 10f;
            float buttonWidth = (blockWidth - 2f * buttonLeft - 2f * buttonGap) / TrackCount;
            float buttonHeight = 58f;
            for (int facilityIndex = 0; facilityIndex < FacilityCount; facilityIndex++)
            {
                string prefix = FacilityPrefix(facilityIndex);
                Image block = CreateFacilityBlock(facilities, prefix + "Block", facilityBlockTop + facilityBlockStep * facilityIndex, blockHeight);
                _facilitySummaries[facilityIndex] = MakeText(block.transform, prefix + "Summary", font, (float)h.SmallFontSize + 1f, _hudText, TextAlignmentOptions.Left, FacilityInitialSummary(facilityIndex));
                Anchor(_facilitySummaries[facilityIndex].rectTransform, 0f, 1f, 1f, 1f, 14f, -48f, 14f, 10f);
                for (int trackIndex = 0; trackIndex < TrackCount; trackIndex++)
                {
                    int index = facilityIndex * TrackCount + trackIndex;
                    FacilityTrack track = (FacilityTrack)trackIndex;
                    string buttonName = prefix + track + "Button";
                    _facilityButtons[index] = CreateActionButton(block.transform, font, buttonName,
                        buttonLeft + trackIndex * (buttonWidth + buttonGap), 54f, buttonWidth, buttonHeight,
                        (float)h.SmallFontSize + 2f, track.ToString().ToUpperInvariant(), out _facilityButtonLabels[index]);
                    _facilityButtonLines[index] = new FixedTextBuffer(48);
                }
            }
            TextMeshProUGUI factoryLegend = MakeText(facilities, "FactoryLegend", font, (float)h.SmallFontSize - 5f, _muted, TextAlignmentOptions.Left,
                "SPEED: RATE   //   BENEFIT: QUALITY / PAYLOAD / REUSE   //   SLOT: PARALLEL BAYS");
            AnchorAt(factoryLegend.rectTransform, pad, facilityBlockTop + facilityBlockStep * FacilityCount - 8f, 964f, 28f);

            RectTransform assembly = CreatePage(bottom.transform, "AssemblyPage");
            _assemblyPage = assembly.gameObject;
            TextMeshProUGUI moduleTitle = MakeText(assembly, "AssemblerTitle", font, (float)h.SmallFontSize - 1f, _amber, TextAlignmentOptions.Left, "ROCKET ASSEMBLER  //  FIVE-MODULE UPGRADES");
            AnchorAt(moduleTitle.rectTransform, pad, 82f, 964f, 30f);
            _rocketStatsLine = new FixedTextBuffer(144);
            _statsValue = MakeText(assembly, "ActiveVehicleTelemetry", font, (float)h.SmallFontSize - 2f, _cyan, TextAlignmentOptions.Left, "VEHICLE --  //  ALT 0.0 KM  //  REL 0.0%  //  FAIRING 1.00x");
            AnchorAt(_statsValue.rectTransform, pad, 117f, 964f, 32f);
            TextMeshProUGUI generationTitle = MakeText(assembly, "GenerationTitle", font, (float)h.SmallFontSize - 3f, _muted, TextAlignmentOptions.Left, "GENERATION SWITCH  //  TIER I-IV  //  LOCKED TABS REQUIRE MILESTONES");
            AnchorAt(generationTitle.rectTransform, pad, 153f, 964f, 26f);
            float generationGap = 8f;
            float generationWidth = (964f - generationGap * (GenerationCount - 1)) / GenerationCount;
            for (int i = 0; i < GenerationCount; i++)
            {
                _generationButtons[i] = CreateActionButton(assembly, font, "Generation" + (i + 1) + "TabButton",
                    pad + i * (generationWidth + generationGap), 183f, generationWidth, 46f, (float)h.SmallFontSize - 1f,
                    GenerationLabel(i + 1), out _generationLabels[i]);
            }
            float moduleStart = 242f;
            float moduleRowHeight = 70f;
            for (int i = 0; i < RocketModuleRules.ModuleCount; i++)
            {
                RocketModuleKind kind = (RocketModuleKind)i;
                string name = ModuleDisplayName(kind) + "Row";
                CreateModuleRow(assembly, font, kind, name, ModuleInitialCaption(kind), moduleStart + moduleRowHeight * i,
                    moduleRowHeight, out _moduleButtons[i], out _moduleButtonLabels[i], out _moduleCaptions[i]);
                _moduleCostLines[i] = new FixedTextBuffer(48);
            }
            _moduleLine = new FixedTextBuffer(96);
            TextMeshProUGUI assemblyLegend = MakeText(assembly, "AssemblyLegend", font, (float)h.SmallFontSize - 5f, _muted, TextAlignmentOptions.Left,
                "UPGRADES UPDATE THE ACTIVE GENERATION: THRUST / PROPELLANT / PAYLOAD / CONTROL SURFACES / GUIDANCE");
            AnchorAt(assemblyLegend.rectTransform, pad, moduleStart + moduleRowHeight * RocketModuleRules.ModuleCount + 4f, 964f, 28f);

            // Booster recovery bank: one authored cell per spendable charge, with a live partial fill.
            Image recoveryStrip = MakePanel(bottom.transform, "RecoveryEnergyStrip", _palette.HudButtonDisabled);
            _recoveryEnergyStrip = recoveryStrip;
            AnchorAt(recoveryStrip.rectTransform, pad, 688f + DeckTabExtraHeight, 964f, 86f);
            Color stripColor = recoveryStrip.color; stripColor.a = 0.42f; recoveryStrip.color = stripColor;
            _recoveryEnergyLabel = MakeText(recoveryStrip.transform, "RecoveryEnergyLabel", font, (float)h.SmallFontSize - 5f, _amber, TextAlignmentOptions.Left, "RECOVERY CELLS");
            AnchorAt(_recoveryEnergyLabel.rectTransform, 352f, 8f, 540f, 28f);
            _recoveryChargeLine = new FixedTextBuffer(96);
            _recoveryCellCount = _recoveryFillRects.Length;
            for (int i = 0; i < _recoveryCellCount && i < _recoveryFillRects.Length; i++)
            {
                Image cell = MakePanel(recoveryStrip.transform, "RecoveryEnergyCell" + (i + 1), _palette.HudButton);
                AnchorAt(cell.rectTransform, 352f + i * 50f, 42f, 42f, 26f);
                Image charge = MakePanel(cell.transform, "ChargeFill", _palette.Amber);
                RectTransform fill = charge.rectTransform;
                fill.anchorMin = new Vector2(0f, 0f); fill.anchorMax = new Vector2(0f, 1f);
                fill.offsetMin = Vector2.zero; fill.offsetMax = Vector2.zero;
                _recoveryFillRects[i] = fill;
            }
            _recoveryButton = CreateActionButton(recoveryStrip.transform, font, "LaunchRecoveryButton", 20f, 12f, 316f, 58f,
                (float)h.SmallFontSize + 3f, "LAUNCH RECOVERY", out _recoveryButtonLabel);
            ColorBlock recoveryColors = _recoveryButton.colors;
            recoveryColors.normalColor = _amber;
            recoveryColors.highlightedColor = _orange;
            recoveryColors.selectedColor = _amber;
            recoveryColors.pressedColor = _orange;
            _recoveryButton.colors = recoveryColors;
            CreateHumanRatingPage(bottom.transform, font);
            CreateCrewPage(bottom.transform, font);
            CreateContractsPage(bottom.transform, font);
            CreateStationPage(bottom.transform, font);

            GameObject popupLayer = new GameObject("PooledYieldLayer", typeof(RectTransform));
            popupLayer.transform.SetParent(_canvasRoot.transform, false);
            _popupLayer = popupLayer.GetComponent<RectTransform>();
            _popupLayer.anchorMin = Vector2.zero; _popupLayer.anchorMax = Vector2.one; _popupLayer.offsetMin = Vector2.zero; _popupLayer.offsetMax = Vector2.zero;
            _popups = new ObjectPool<PooledPopupView>(rules.Pools.PopupCount, () => CreatePopup(font), null, PooledPopupView.Hide);
            _celebrationSlots = new MilestoneCelebrationSlot[milestone.CelebrationQueueCapacity];
            for (int i = 0; i < _celebrationSlots.Length; i++) { _celebrationSlots[i] = new MilestoneCelebrationSlot(); }
            _celebrations = new MilestoneCelebrationQueue<MilestoneCelebrationSlot>(milestone.CelebrationQueueCapacity);
            _celebrationBanner = CreateCelebrationBanner(font, milestoneTop + (float)milestone.PanelHeight + (float)milestone.PanelGap);
            CreateCrewRadioBanner(font, milestoneTop + (float)milestone.PanelHeight + (float)milestone.PanelGap + (float)milestone.BannerHeight + 8f);
            CreateOfflineModal(font, out _offlineModal, out _offlineDurationValue, out _offlineBaseValue, out _offlineRewardedValue,
                out _offlineStatus, out _offlineDirectButton, out _offlineRewardedButton, out _offlineDirectLabel, out _offlineRewardedLabel);
            _vabLine = new FixedTextBuffer(48);
            _padLine = new FixedTextBuffer(48);
            _recoveryLine = new FixedTextBuffer(48);
            _facilitySummaryLine = new FixedTextBuffer(128);
            _offlineLine = new FixedTextBuffer(128);
            _offlineClaimFeedbackLine = new FixedTextBuffer(192);
            _zoneLine = new FixedTextBuffer(32);
            _crewRosterSummaryLine = new FixedTextBuffer(128);
            _crewBonusLine = new FixedTextBuffer(256);
            _crewActionLine = new FixedTextBuffer(128);
            _contractsSummaryLine = new FixedTextBuffer(128);
            _contractsCooldownLine = new FixedTextBuffer(96);
            _contractsActionLine = new FixedTextBuffer(128);
            _vabLine.Append("VAB   ");
            _padLine.Append("PAD   ");
            _recoveryLine.Append("RECOVERY   ");
            InitializeMonetizationUi(font);
            InitializeBlueprintUi(font);
            SetDrawerPage(true);
        }

        public TelemetryViewModel Telemetry { get { return _telemetry; } }

        public void Bind(PipelineOrchestrator orchestrator)
        {
            _boundOrchestrator = orchestrator ?? throw new ArgumentNullException(nameof(orchestrator));
            _facilitiesTabButton.onClick.AddListener(ShowFacilitiesPage);
            _assemblyTabButton.onClick.AddListener(ShowAssemblyPage);
            _humanRatingTabButton.onClick.AddListener(ShowHumanRatingPage);
            _crewTabButton.onClick.AddListener(ShowCrewPage);
            _contractsTabButton.onClick.AddListener(ShowContractsPage);
            _stationTabButton.onClick.AddListener(ShowStationPage);
            _stationModuleButtons[0].onClick.AddListener(StartStationCore);
            _stationModuleButtons[1].onClick.AddListener(StartStationSolar);
            _stationModuleButtons[2].onClick.AddListener(StartStationLab);
            _stationModuleButtons[3].onClick.AddListener(StartStationDock);
            _stationPostButton.onClick.AddListener(ToggleStationScientist);
            _officerPrimaryButtons[0].onClick.AddListener(HandleOfficerPrimary0);
            _officerPrimaryButtons[1].onClick.AddListener(HandleOfficerPrimary1);
            _officerPrimaryButtons[2].onClick.AddListener(HandleOfficerPrimary2);
            _officerPrimaryButtons[3].onClick.AddListener(HandleOfficerPrimary3);
            _officerAssignButtons[0].onClick.AddListener(HandleOfficerAssign0);
            _officerAssignButtons[1].onClick.AddListener(HandleOfficerAssign1);
            _officerAssignButtons[2].onClick.AddListener(HandleOfficerAssign2);
            _officerAssignButtons[3].onClick.AddListener(HandleOfficerAssign3);
            _contractClaimButtons[0].onClick.AddListener(HandleContractClaim0);
            _contractClaimButtons[1].onClick.AddListener(HandleContractClaim1);
            _contractClaimButtons[2].onClick.AddListener(HandleContractClaim2);
            _contractsAdButton.onClick.AddListener(RequestContractRefresh);
            _researchCrewPodButton.onClick.AddListener(ResearchCrewPod);
            _researchEscapeTowerButton.onClick.AddListener(ResearchEscapeTower);
            _crewedModeToggleButton.onClick.AddListener(ToggleCrewedMode);
            _manualFlightButton.onClick.AddListener(RequestManualFlight);
            _recoveryButton.onClick.AddListener(RequestRecovery);
            _facilityButtons[0].onClick.AddListener(UpgradeVabSpeed);
            _facilityButtons[1].onClick.AddListener(UpgradeVabBenefit);
            _facilityButtons[2].onClick.AddListener(UpgradeVabSlot);
            _facilityButtons[3].onClick.AddListener(UpgradePadSpeed);
            _facilityButtons[4].onClick.AddListener(UpgradePadBenefit);
            _facilityButtons[5].onClick.AddListener(UpgradePadSlot);
            _facilityButtons[6].onClick.AddListener(UpgradeRecoverySpeed);
            _facilityButtons[7].onClick.AddListener(UpgradeRecoveryBenefit);
            _facilityButtons[8].onClick.AddListener(UpgradeRecoverySlot);
            _generationButtons[0].onClick.AddListener(SelectGeneration1);
            _generationButtons[1].onClick.AddListener(SelectGeneration2);
            _generationButtons[2].onClick.AddListener(SelectGeneration3);
            _generationButtons[3].onClick.AddListener(SelectGeneration4);
            _moduleButtons[0].onClick.AddListener(UpgradeEngine);
            _moduleButtons[1].onClick.AddListener(UpgradeTank);
            _moduleButtons[2].onClick.AddListener(UpgradeFairing);
            _moduleButtons[3].onClick.AddListener(UpgradeAerodynamics);
            _moduleButtons[4].onClick.AddListener(UpgradeAvionics);
            _boundOrchestrator.OnMilestoneUnlocked += HandleMilestoneUnlocked;
            _forceRefresh = true;
        }

        public void RequestRefresh() { _forceRefresh = true; }

        /// <summary>Temporarily folds the factory HUD away for an immersive flight overlay.</summary>
        public void SetManualFlightFocused(bool focused)
        {
            if (_canvas.enabled == !focused) { return; }
            // Stop drawing the factory HUD without tearing down its UGUI layout.
            // Re-activating a full canvas causes a costly one-frame rebuild on return.
            _canvas.enabled = !focused;
            BpSetChromeVisible(!focused);
            if (!focused) { _forceRefresh = true; }
        }

        public bool IsManuallyFolded { get { return !_canvas.enabled; } }

        public Button ManualFlightButton { get { return _manualFlightButton; } }
        public Button RecoveryButton { get { return _recoveryButton; } }
        public bool RecoveryEntryEnabled { get { return _recoveryButton.interactable; } }

        private void RequestManualFlight()
        {
            Action handler = ManualFlightRequested;
            if (handler != null) { handler(); }
        }

        private void RequestRecovery()
        {
            Action handler = RecoveryRequested;
            if (handler != null) { handler(); }
        }

        /// <summary>Connects the modal to the host-backed save service after the HUD is bound.</summary>
        public void BindSaveManager(SaveManager saveManager)
        {
            if (saveManager == null) { throw new ArgumentNullException(nameof(saveManager)); }
            if (_saveManager != null) { throw new InvalidOperationException("The HUD already has a save manager."); }
            _saveManager = saveManager;
            _offlineDirectButton.onClick.AddListener(ClaimOfflineDirect);
            _offlineRewardedButton.onClick.AddListener(ClaimOfflineRewarded);
            _offlineUiCacheValid = false;
            WireMonetizationSaveManager();
        }

        /// <summary>Connects the authored zone switch to the engine-free camera director.</summary>
        public void BindZoneDirector(ZoneCameraDirector director)
        {
            if (director == null) { throw new ArgumentNullException(nameof(director)); }
            if (_zoneDirector != null) { throw new InvalidOperationException("The HUD already has a zone director."); }
            _zoneDirector = director;
            _zoneToggleButton.onClick.AddListener(ToggleZone);
            _zoneUiCacheValid = false;
        }

        public void Tick(float deltaTime, PipelineOrchestrator orchestrator)
        {
            float safeDelta = deltaTime > 0f ? deltaTime : 0f;
            _refreshTimer += safeDelta;
            if ((_forceRefresh || _refreshTimer >= _rules.Runtime.TelemetryRefreshIntervalSec) && orchestrator != null)
            {
                _refreshTimer = 0.0;
                _forceRefresh = false;
                _telemetry.Refresh(orchestrator);
            }
            if (_telemetry.IsDirty)
            {
                ApplyTelemetry(orchestrator);
            }
            if (orchestrator != null)
            {
                if (_drawerPage == 1) { RefreshCrew(orchestrator); }
                else if (_drawerPage == 2) { RefreshContracts(orchestrator); }
                else if (_drawerPage == 6) { RefreshStation(orchestrator); }
            }
            UpdatePopups(safeDelta);
            UpdateCelebrations(safeDelta);
            RefreshOfflineModal();
            RefreshZoneControl();
            RefreshRecoveryControl(orchestrator);
            UpdateCrewRadio(safeDelta);
            RefreshMonetizationUi(safeDelta, orchestrator);
            BpTickBlueprint(safeDelta, orchestrator);
        }

        public void SpawnPopup(Vector3 worldPosition, string text, PopupTone tone)
        {
            if (string.IsNullOrEmpty(text)) { return; }
            PooledPopupView popup = _noticePopup;
            if (popup != null && popup.Root.activeSelf && popup.IsNotice)
            {
                ResetPopup(popup, worldPosition, tone);
            }
            else
            {
                popup = AcquirePopup(worldPosition, tone);
                if (popup == null) { return; }
                _noticePopup = popup;
            }
            popup.IsNotice = true;
            popup.FadeOutFraction = _popupArt.noticeFadeOutFraction;
            popup.Lane = 0;
            popup.Delay = 0f;
            popup.OffsetX = 0f;
            popup.StartAnchoredPosition = popup.Rect.anchoredPosition;
            popup.Label.alpha = 1f;
            popup.Label.text = text;
            popup.Root.SetActive(true);
            popup.Label.enabled = true;
            popup.Label.ForceMeshUpdate(true, true);
            popup.Announced = true;
        }

        /// <summary>Presents an event payout without formatting a temporary currency string.</summary>
        public void SpawnCurrencyPopup(Vector3 worldPosition, string prefix, BigDouble amount, PopupTone tone)
        {
            PooledPopupView popup = AcquirePopup(worldPosition, tone);
            if (popup == null) { return; }
            popup.WriteCurrency(prefix, amount);
            popup.Root.SetActive(true);
            popup.Label.enabled = true;
            popup.Label.ForceMeshUpdate(true, true);
            popup.Announced = true;
        }

        public void SpawnStageCurrencyPopup(Vector3 worldPosition, string stageId, BigDouble amount)
        {
            PooledPopupView popup = AcquirePopup(worldPosition, PopupTone.Yield);
            if (popup == null) { return; }
            int lanes = Mathf.Max(1, _popupArt.maxLanes);
            int slot = _yieldLaneCursor % lanes;
            _yieldLaneCursor = (_yieldLaneCursor + 1) % (lanes * 1024);
            // Rewards arrive top-down: earlier (and therefore higher-rising) callouts
            // occupy the upper lanes, so staggered ascent only widens lane spacing.
            int lane = lanes - 1 - slot;
            popup.Lane = lane;
            popup.Delay = slot * _popupArt.delayPerLaneSec;
            popup.OffsetX = _popupArt.columnOffsetX * lane + _popupArt.riseStartOffsetX;
            popup.FadeOutFraction = _popupArt.fadeOutFraction;
            popup.Label.alpha = 0f;
            popup.WriteStagePayout(stageId, amount);
            popup.Root.SetActive(true);
        }

        private PooledPopupView AcquirePopup(Vector3 worldPosition, PopupTone tone)
        {
            PooledPopupView popup = _popups.Acquire();
            if (popup == null) { return null; }
            popup.IsNotice = false;
            ResetPopup(popup, worldPosition, tone);
            return popup;
        }

        private void ResetPopup(PooledPopupView popup, Vector3 worldPosition, PopupTone tone)
        {
            Vector3 screen = _camera.WorldToScreenPoint(worldPosition);
            Vector2 local;
            RectTransformUtility.ScreenPointToLocalPointInRectangle(_popupLayer, new Vector2(screen.x, screen.y), null, out local);
            // Reserve the authored header band: float anchors below the chrome, then rise through open sky.
            local.y += _popupArt.startOffsetY;
            popup.Age = 0f;
            popup.Duration = (float)_rules.Timing.PopupDurationSec;
            popup.Rise = (float)_rules.Timing.PopupRise;
            popup.StartAnchoredPosition = local;
            popup.Rect.anchoredPosition = local;
            popup.Lane = 0;
            popup.Delay = 0f;
            popup.OffsetX = 0f;
            popup.FadeOutFraction = _popupArt.fadeOutFraction;
            popup.Label.color = ToneColor(tone);
            popup.Label.alpha = 1f;
            popup.Label.fontSize = _popupArt.fontSize;
            popup.Label.outlineColor = _popupOutline;
            popup.Label.outlineWidth = _popupArt.outlineWidth;
        }

        public void Dispose()
        {
            if (_bpCanvasRoot != null) { UnityEngine.Object.Destroy(_bpCanvasRoot); _bpCanvasRoot = null; }
            if (_boundOrchestrator != null)
            {
                _facilitiesTabButton.onClick.RemoveListener(ShowFacilitiesPage);
                _assemblyTabButton.onClick.RemoveListener(ShowAssemblyPage);
                _humanRatingTabButton.onClick.RemoveListener(ShowHumanRatingPage);
                _crewTabButton.onClick.RemoveListener(ShowCrewPage);
                _contractsTabButton.onClick.RemoveListener(ShowContractsPage);
                _stationTabButton.onClick.RemoveListener(ShowStationPage);
                _stationModuleButtons[0].onClick.RemoveListener(StartStationCore);
                _stationModuleButtons[1].onClick.RemoveListener(StartStationSolar);
                _stationModuleButtons[2].onClick.RemoveListener(StartStationLab);
                _stationModuleButtons[3].onClick.RemoveListener(StartStationDock);
                _stationPostButton.onClick.RemoveListener(ToggleStationScientist);
                _officerPrimaryButtons[0].onClick.RemoveListener(HandleOfficerPrimary0);
                _officerPrimaryButtons[1].onClick.RemoveListener(HandleOfficerPrimary1);
                _officerPrimaryButtons[2].onClick.RemoveListener(HandleOfficerPrimary2);
                _officerPrimaryButtons[3].onClick.RemoveListener(HandleOfficerPrimary3);
                _officerAssignButtons[0].onClick.RemoveListener(HandleOfficerAssign0);
                _officerAssignButtons[1].onClick.RemoveListener(HandleOfficerAssign1);
                _officerAssignButtons[2].onClick.RemoveListener(HandleOfficerAssign2);
                _officerAssignButtons[3].onClick.RemoveListener(HandleOfficerAssign3);
                _contractClaimButtons[0].onClick.RemoveListener(HandleContractClaim0);
                _contractClaimButtons[1].onClick.RemoveListener(HandleContractClaim1);
                _contractClaimButtons[2].onClick.RemoveListener(HandleContractClaim2);
                _contractsAdButton.onClick.RemoveListener(RequestContractRefresh);
                _researchCrewPodButton.onClick.RemoveListener(ResearchCrewPod);
                _researchEscapeTowerButton.onClick.RemoveListener(ResearchEscapeTower);
                _crewedModeToggleButton.onClick.RemoveListener(ToggleCrewedMode);
                _manualFlightButton.onClick.RemoveListener(RequestManualFlight);
                _recoveryButton.onClick.RemoveListener(RequestRecovery);
                _facilityButtons[0].onClick.RemoveListener(UpgradeVabSpeed);
                _facilityButtons[1].onClick.RemoveListener(UpgradeVabBenefit);
                _facilityButtons[2].onClick.RemoveListener(UpgradeVabSlot);
                _facilityButtons[3].onClick.RemoveListener(UpgradePadSpeed);
                _facilityButtons[4].onClick.RemoveListener(UpgradePadBenefit);
                _facilityButtons[5].onClick.RemoveListener(UpgradePadSlot);
                _facilityButtons[6].onClick.RemoveListener(UpgradeRecoverySpeed);
                _facilityButtons[7].onClick.RemoveListener(UpgradeRecoveryBenefit);
                _facilityButtons[8].onClick.RemoveListener(UpgradeRecoverySlot);
                _generationButtons[0].onClick.RemoveListener(SelectGeneration1);
                _generationButtons[1].onClick.RemoveListener(SelectGeneration2);
                _generationButtons[2].onClick.RemoveListener(SelectGeneration3);
                _generationButtons[3].onClick.RemoveListener(SelectGeneration4);
                _moduleButtons[0].onClick.RemoveListener(UpgradeEngine);
                _moduleButtons[1].onClick.RemoveListener(UpgradeTank);
                _moduleButtons[2].onClick.RemoveListener(UpgradeFairing);
                _moduleButtons[3].onClick.RemoveListener(UpgradeAerodynamics);
                _moduleButtons[4].onClick.RemoveListener(UpgradeAvionics);
                _boundOrchestrator.OnMilestoneUnlocked -= HandleMilestoneUnlocked;
                _boundOrchestrator = null;
            }
            if (_saveManager != null)
            {
                _offlineDirectButton.onClick.RemoveListener(ClaimOfflineDirect);
                _offlineRewardedButton.onClick.RemoveListener(ClaimOfflineRewarded);
                UnwireMonetizationSaveManager();
                _saveManager = null;
            }
            if (_zoneDirector != null)
            {
                _zoneToggleButton.onClick.RemoveListener(ToggleZone);
                _zoneDirector = null;
            }
            if (_canvasRoot != null) { UnityEngine.Object.Destroy(_canvasRoot); }
            ManualFlightRequested = null;
            RecoveryRequested = null;
        }

        private void ToggleZone()
        {
            if (_zoneDirector != null && _zoneDirector.Toggle()) { _zoneUiCacheValid = false; }
        }

        private void RefreshZoneControl()
        {
            if (_zoneDirector == null) { return; }
            StageZone target = _zoneDirector.TargetZone;
            int state = ((int)target << 1) | (_zoneDirector.IsTransitioning ? 1 : 0);
            if (_zoneUiCacheValid && state == _zoneStateCache) { return; }
            _zoneUiCacheValid = true;
            _zoneStateCache = state;
            FlightZoneTelemetry.WriteToggle(ref _zoneLine, target);
            _zoneToggleLabel.SetCharArray(_zoneLine.Raw, 0, _zoneLine.Length);
            ColorBlock colors = _zoneToggleButton.colors;
            Color normal = target == StageZone.Flight ? _amber : _hudButton;
            colors.normalColor = normal;
            colors.highlightedColor = _cyan;
            colors.pressedColor = _orange;
            colors.selectedColor = normal;
            colors.disabledColor = _hudDisabled;
            _zoneToggleButton.colors = colors;
            _zoneToggleLabel.color = target == StageZone.Flight ? _dark : Color.white;
        }

        private void RefreshRecoveryControl(PipelineOrchestrator orchestrator)
        {
            if (orchestrator == null) { return; }
            int charges = orchestrator.RecoveryCharges;
            int progress = orchestrator.RecoveryLaunchProgress;
            if (charges == _recoveryChargesCache && progress == _recoveryProgressCache) { return; }
            _recoveryChargesCache = charges;
            _recoveryProgressCache = progress;
            int maximum = Math.Max(1, orchestrator.RecoveryMaximumCharges);
            int perCharge = Math.Max(1, orchestrator.RecoveryLaunchesPerCharge);
            for (int i = 0; i < _recoveryCellCount; i++)
            {
                double fillAmount = i < charges ? 1.0 : (i == charges ? (double)progress / perCharge : 0.0);
                RectTransform fill = _recoveryFillRects[i];
                Vector2 anchorMax = fill.anchorMax;
                anchorMax.x = (float)fillAmount;
                fill.anchorMax = anchorMax;
                fill.offsetMax = Vector2.zero;
            }
            _recoveryChargeLine.Clear();
            _recoveryChargeLine.Append("CHARGE ");
            _recoveryChargeLine.AppendInt(charges);
            _recoveryChargeLine.Append('/');
            _recoveryChargeLine.AppendInt(maximum);
            if (charges < maximum)
            {
                _recoveryChargeLine.Append("  //  NEXT IN ");
                _recoveryChargeLine.AppendInt(Math.Max(0, perCharge - progress));
                _recoveryChargeLine.Append(" LAUNCHES");
            }
            else
            {
                _recoveryChargeLine.Append("  //  READY TO LAUNCH");
            }
            _recoveryEnergyLabel.SetCharArray(_recoveryChargeLine.Raw, 0, _recoveryChargeLine.Length);
            bool available = orchestrator.CanBeginRecovery;
            _recoveryButton.interactable = available;
            _recoveryButtonLabel.color = available ? _dark : _muted;
        }

        private void ResearchCrewPod() { PurchaseCrewedModule(CrewedModuleKind.CrewPod); }
        private void ResearchEscapeTower() { PurchaseCrewedModule(CrewedModuleKind.EscapeTower); }

        private void PurchaseCrewedModule(CrewedModuleKind module)
        {
            if (_boundOrchestrator == null) { return; }
            CrewedModulePurchaseResult result = _boundOrchestrator.TryUnlockCrewedModule(module);
            switch (result)
            {
                case CrewedModulePurchaseResult.Purchased:
                    _crewFeedback = module == CrewedModuleKind.CrewPod ? CrewFeedback.PurchasedPod : CrewFeedback.PurchasedTower;
                    break;
                case CrewedModulePurchaseResult.AlreadyOwned: _crewFeedback = CrewFeedback.AlreadyOwned; break;
                case CrewedModulePurchaseResult.InsufficientCash: _crewFeedback = CrewFeedback.InsufficientCash; break;
                default: _crewFeedback = CrewFeedback.InsufficientScience; break;
            }
            RefreshHumanRating(_boundOrchestrator);
            _forceRefresh = true;
        }

        private void ToggleCrewedMode()
        {
            if (_boundOrchestrator == null) { return; }
            if (_boundOrchestrator.CrewedModeEnabled)
            {
                _boundOrchestrator.TrySetCrewedMode(false);
                _crewFeedback = CrewFeedback.Disabled;
            }
            else
            {
                CrewedCertificationFailure failure = _boundOrchestrator.TrySetCrewedMode(true);
                switch (failure)
                {
                    case CrewedCertificationFailure.None: _crewFeedback = CrewFeedback.Enabled; break;
                    case CrewedCertificationFailure.UnsupportedGeneration: _crewFeedback = CrewFeedback.DeniedUnsupported; break;
                    case CrewedCertificationFailure.ReliabilityBelowThreshold: _crewFeedback = CrewFeedback.DeniedReliability; break;
                    case CrewedCertificationFailure.MissingCrewPod: _crewFeedback = CrewFeedback.DeniedPod; break;
                    default: _crewFeedback = CrewFeedback.DeniedTower; break;
                }
            }
            RefreshHumanRating(_boundOrchestrator);
            _forceRefresh = true;
        }

        private void HandleOfficerPrimary0() { HandleOfficerPrimary(0); }
        private void HandleOfficerPrimary1() { HandleOfficerPrimary(1); }
        private void HandleOfficerPrimary2() { HandleOfficerPrimary(2); }
        private void HandleOfficerPrimary3() { HandleOfficerPrimary(3); }
        private void HandleOfficerAssign0() { HandleOfficerAssign(0); }
        private void HandleOfficerAssign1() { HandleOfficerAssign(1); }
        private void HandleOfficerAssign2() { HandleOfficerAssign(2); }
        private void HandleOfficerAssign3() { HandleOfficerAssign(3); }
        private void HandleContractClaim0() { HandleContractClaim(0); }
        private void HandleContractClaim1() { HandleContractClaim(1); }
        private void HandleContractClaim2() { HandleContractClaim(2); }

        private void HandleOfficerPrimary(int index)
        {
            if (_boundOrchestrator == null || _boundOrchestrator.Roster == null || index < 0 || index >= _boundOrchestrator.Roster.Records.Count) { return; }
            AstronautRecord record = _boundOrchestrator.Roster.Records[index];
            _lastCrewAction = record.IsRecruited ? _boundOrchestrator.TryTrainAstronaut(record.Id) : _boundOrchestrator.TryRecruitAstronaut(record.Id);
            _lastCrewActionId = record.Id;
            _hasCrewAction = true;
            RefreshCrew(_boundOrchestrator);
            _forceRefresh = true;
        }

        private void HandleOfficerAssign(int index)
        {
            if (_boundOrchestrator == null || _boundOrchestrator.Roster == null || index < 0 || index >= _boundOrchestrator.Roster.Records.Count) { return; }
            AstronautRecord record = _boundOrchestrator.Roster.Records[index];
            _lastCrewAction = _boundOrchestrator.TryAssignAstronaut(record.Id, !record.IsAssigned);
            _lastCrewActionId = record.Id;
            _hasCrewAction = true;
            RefreshCrew(_boundOrchestrator);
            _forceRefresh = true;
        }

        private void HandleContractClaim(int index)
        {
            if (_boundOrchestrator == null || _boundOrchestrator.Contracts == null) { return; }
            IReadOnlyList<ActiveContract> slots = _boundOrchestrator.Contracts.Slots;
            ContractClaimReceipt receipt;
            if (index < 0 || index >= slots.Count || slots[index] == null)
            { _lastClaimResult = ContractClaimFailure.UnknownOffer; }
            else { _lastClaimResult = _boundOrchestrator.TryClaimContract(slots[index].OfferId, out receipt); }
            _hasClaimResult = true;
            RefreshContracts(_boundOrchestrator);
            _forceRefresh = true;
        }

        private void RequestContractRefresh()
        {
            Action handler = ContractAdRefreshRequested;
            if (handler != null) { handler(); }
            if (_boundOrchestrator != null) { RefreshContracts(_boundOrchestrator); }
            _forceRefresh = true;
        }

        private void RefreshCrew(PipelineOrchestrator orchestrator)
        {
            if (orchestrator == null || _crewRosterSummaryValue == null) { return; }
            AstronautRoster roster = orchestrator.Roster;
            if (roster == null)
            {
                _crewRosterSummaryLine.Clear(); _crewRosterSummaryLine.Append("ROSTER NOT CONFIGURED");
                _crewRosterSummaryValue.SetCharArray(_crewRosterSummaryLine.Raw, 0, _crewRosterSummaryLine.Length);
                return;
            }
            _crewRosterSummaryLine.Clear();
            _crewRosterSummaryLine.Append("ROSTER ");
            _crewRosterSummaryLine.AppendInt(roster.RecruitedCount);
            _crewRosterSummaryLine.Append('/');
            _crewRosterSummaryLine.AppendInt(roster.Records.Count);
            _crewRosterSummaryLine.Append("  //  ASSIGNED ");
            _crewRosterSummaryLine.AppendInt(roster.AssignedCount);
            _crewRosterSummaryLine.Append('/');
            _crewRosterSummaryLine.AppendInt(roster.MaxAssignedSlots);
            _crewRosterSummaryLine.Append("  //  REP ");
            _crewRosterSummaryLine.AppendFixed(orchestrator.Reputation, 0);
            _crewRosterSummaryValue.SetCharArray(_crewRosterSummaryLine.Raw, 0, _crewRosterSummaryLine.Length);

            _crewBonusLine.Clear();
            _crewBonusLine.Append("COMMANDER  REL +");
            _crewBonusLine.AppendFixed(roster.CommanderReliabilityBonus * 100.0, 1);
            _crewBonusLine.Append("%  //  CREW PAY x");
            _crewBonusLine.AppendFixed(roster.CommanderCrewedRevenueMultiplier, 3);
            _crewBonusLine.Append('\n');
            _crewBonusLine.Append("FLIGHT  MANUAL TOL x");
            _crewBonusLine.AppendFixed(roster.FlightManualToleranceMultiplier, 3);
            _crewBonusLine.Append("  //  PAY x");
            _crewBonusLine.AppendFixed(roster.FlightManualRewardMultiplier, 3);
            _crewBonusLine.Append('\n');
            _crewBonusLine.Append("FLIGHT  RECOVERY TOL x");
            _crewBonusLine.AppendFixed(roster.FlightRecoveryToleranceMultiplier, 3);
            _crewBonusLine.Append("  //  PAY x");
            _crewBonusLine.AppendFixed(roster.FlightRecoveryRewardMultiplier, 3);
            _crewBonusLine.Append('\n');
            _crewBonusLine.Append("ENGINEER  CYCLE SPEED x");
            _crewBonusLine.AppendFixed(roster.EngineerCycleSpeedMultiplier, 3);
            _crewBonusLine.Append("\nSCIENTIST  ALL SCIENCE x");
            _crewBonusLine.AppendFixed(roster.ScienceRewardMultiplier, 3);
            _crewBonusValue.SetCharArray(_crewBonusLine.Raw, 0, _crewBonusLine.Length);

            for (int i = 0; i < OfficerCount && i < roster.Records.Count; i++)
            {
                AstronautRecord record = roster.Records[i];
                bool available = (orchestrator.Milestones != null && orchestrator.Milestones.IsUnlocked(record.Config.UnlockMilestoneId))
                    && (!record.Config.RequiresHumanRating || (orchestrator.HasCrewPod && orchestrator.HasEscapeTower && orchestrator.IsCrewedActiveRocketCertified));
                _officerPrimaryLabels[i].text = !record.IsRecruited ? "RECRUIT" : (record.Level >= record.MaxLevel ? "MAX LEVEL" : "TRAIN");
                _officerPrimaryButtons[i].interactable = !record.IsRecruited || record.Level < record.MaxLevel;
                _officerAssignLabels[i].text = record.IsAssigned ? "RECALL" : "ASSIGN";
                _officerAssignButtons[i].interactable = record.IsRecruited;
                _officerStatusLines[i].Clear();
                if (!record.IsRecruited)
                {
                    _officerStatusLines[i].Append(available ? "READY TO HIRE  //  " : "LOCKED  //  MS STATION + HUMAN RATING  //  ");
                    _officerStatusLines[i].AppendCurrency(record.Config.RecruitCostFunds);
                }
                else
                {
                    _officerStatusLines[i].Append("LV ");
                    _officerStatusLines[i].AppendInt(record.Level);
                    _officerStatusLines[i].Append('/');
                    _officerStatusLines[i].AppendInt(record.MaxLevel);
                    _officerStatusLines[i].Append(record.IsAssigned ? " // ON DUTY // " : " // RESERVE // ");
                    if (record.Level < record.MaxLevel)
                    {
                        _officerStatusLines[i].Append("TRAIN ");
                        _officerStatusLines[i].AppendCurrency(record.TrainingFundsCost);
                        _officerStatusLines[i].Append(" + ");
                        _officerStatusLines[i].AppendFixed(record.TrainingScienceCost, 0);
                        _officerStatusLines[i].Append(" RP // ");
                    }
                    _officerStatusLines[i].Append("OL ");
                    _officerStatusLines[i].AppendFixed(record.OverloadTolerance, 0);
                    _officerStatusLines[i].Append(" // CTRL ");
                    _officerStatusLines[i].AppendFixed(record.ControlPrecision, 0);
                    _officerStatusLines[i].Append(" // SCI +");
                    _officerStatusLines[i].AppendFixed(record.ScienceBonusPercent, 1);
                    _officerStatusLines[i].Append('%');
                }
                _officerStatusValues[i].SetCharArray(_officerStatusLines[i].Raw, 0, _officerStatusLines[i].Length);
            }
            if (_hasCrewAction && _crewActionValue != null)
            {
                _crewActionLine.Clear();
                switch (_lastCrewAction)
                {
                    case AstronautActionResult.Success:
                        _crewActionLine.Append("ORDER ACCEPTED  //  ROSTER UPDATED AND PASSIVES LIVE"); _crewActionValue.color = _green; break;
                    case AstronautActionResult.Locked:
                        _crewActionLine.Append("RECRUIT DENIED  //  REACH ORBITAL STATION MILESTONE"); _crewActionValue.color = _orange; break;
                    case AstronautActionResult.HumanRatingRequired:
                        _crewActionLine.Append("RECRUIT DENIED  //  HUMAN RATING CERTIFICATION REQUIRED"); _crewActionValue.color = _orange; break;
                    case AstronautActionResult.InsufficientCash:
                        _crewActionLine.Append("ORDER DENIED  //  INSUFFICIENT FUNDS"); _crewActionValue.color = _orange; break;
                    case AstronautActionResult.InsufficientScience:
                        _crewActionLine.Append("TRAINING DENIED  //  INSUFFICIENT SCIENCE"); _crewActionValue.color = _orange; break;
                    case AstronautActionResult.AssignmentSlotsFull:
                        _crewActionLine.Append("ASSIGNMENT DENIED  //  THREE ACTIVE SLOTS FULL"); _crewActionValue.color = _orange; break;
                    case AstronautActionResult.MaxLevel:
                        _crewActionLine.Append("OFFICER IS ALREADY AT MAXIMUM LEVEL"); _crewActionValue.color = _cyan; break;
                    default:
                        _crewActionLine.Append("ORDER NOT APPLIED  //  CHECK OFFICER STATE"); _crewActionValue.color = _orange; break;
                }
                _crewActionValue.SetCharArray(_crewActionLine.Raw, 0, _crewActionLine.Length);
            }
        }

        private void StartStationCore() { StartStation(OrbitalStationModuleKind.CoreModule); }
        private void StartStationSolar() { StartStation(OrbitalStationModuleKind.SolarArray); }
        private void StartStationLab() { StartStation(OrbitalStationModuleKind.ScienceLab); }
        private void StartStationDock() { StartStation(OrbitalStationModuleKind.DockingPort); }

        private void StartStation(OrbitalStationModuleKind kind)
        {
            if (_boundOrchestrator == null) { return; }
            _hasOfflineClaimFeedback = false;
            _lastStationModuleAction = _boundOrchestrator.TryStartStationModule(kind);
            if (_lastStationModuleAction == StationModuleActionResult.Success)
            {
                _stationCompletedWhenOrdered = _boundOrchestrator.Station.CompletedModuleCount;
            }
            _hasStationModuleAction = true;
            _hasStationCrewAction = false;
            _forceRefresh = true;
        }

        private void ToggleStationScientist()
        {
            if (_boundOrchestrator == null || _boundOrchestrator.Roster == null) { return; }
            AstronautRecord scientist = null;
            IReadOnlyList<AstronautRecord> records = _boundOrchestrator.Roster.Records;
            for (int i = 0; i < records.Count; i++)
            {
                if (records[i].Role == AstronautRole.PayloadScientist) { scientist = records[i]; break; }
            }
            if (scientist == null || !scientist.IsRecruited) { return; }
            _hasOfflineClaimFeedback = false;
            _lastStationCrewAction = _boundOrchestrator.TryStationAstronaut(scientist.Id, !scientist.IsStationed);
            _hasStationCrewAction = true;
            _hasStationModuleAction = false;
            _forceRefresh = true;
        }

        private void RefreshStation(PipelineOrchestrator orchestrator)
        {
            OrbitalStation station = orchestrator != null ? orchestrator.Station : null;
            if (station == null || _stationSummaryValue == null) { return; }
            _stationSummaryLine.Clear();
            _stationSummaryLine.Append("SCI +");
            _stationSummaryLine.AppendFixed(station.SciencePerMinute, 3);
            _stationSummaryLine.Append(" RP/MIN  //  REP +");
            _stationSummaryLine.AppendFixed(station.ReputationPerMinute, 3);
            _stationSummaryLine.Append(" REP/MIN");
            _stationSummaryValue.SetCharArray(_stationSummaryLine.Raw, 0, _stationSummaryLine.Length);

            _stationCrewLine.Clear();
            _stationCrewLine.Append("STATIONED ");
            _stationCrewLine.AppendInt(station.StationedCount);
            _stationCrewLine.Append('/');
            _stationCrewLine.AppendInt(station.StationedCapacity);
            _stationCrewLine.Append("  //  SCIENTISTS ");
            _stationCrewLine.AppendInt(station.StationedScientistCount);
            _stationCrewLine.Append("  //  CREW SCIENCE +");
            _stationCrewLine.AppendFixed(station.StationedScientistBonusPercent, 1);
            _stationCrewLine.Append("%  //  MODULE SCIENCE +");
            _stationCrewLine.AppendFixed(station.ScienceAmplifierPercent, 1);
            _stationCrewLine.Append("%");
            _stationCrewValue.SetCharArray(_stationCrewLine.Raw, 0, _stationCrewLine.Length);

            _stationCrewNoteLine.Clear();
            _stationCrewNoteLine.Append("JOB: PAYLOAD SCIENTIST  //  CREW SCIENCE AMPLIFIER  //  TOTAL +");
            _stationCrewNoteLine.AppendFixed(station.TotalScienceProduced, 2);
            _stationCrewNoteLine.Append(" RP / +");
            _stationCrewNoteLine.AppendFixed(station.TotalReputationProduced, 2);
            _stationCrewNoteLine.Append(" REP");
            _stationCrewNoteValue.SetCharArray(_stationCrewNoteLine.Raw, 0, _stationCrewNoteLine.Length);

            for (int i = 0; i < StationModuleCount && i < station.Modules.Count; i++)
            {
                StationModuleState module = station.Modules[i];
                OrbitalStationModuleConfig config = module.Config;
                _stationModuleLines[i].Clear();
                _stationModuleLines[i].Append(config.DisplayName);
                _stationModuleLines[i].Append("  //  HARDWARE ");
                _stationModuleLines[i].AppendInt(module.DeliveredLaunches);
                _stationModuleLines[i].Append('/');
                _stationModuleLines[i].AppendInt(module.RequiredLaunches);
                switch (module.Status)
                {
                    case OrbitalStationModuleStatus.Completed:
                        _stationModuleLines[i].Append("  //  ONLINE  //  ");
                        if (config.SciencePerMinute > 0.0)
                        {
                            _stationModuleLines[i].Append('+');
                            _stationModuleLines[i].AppendFixed(config.SciencePerMinute, 3);
                            _stationModuleLines[i].Append(" RP/MIN");
                        }
                        if (config.ReputationPerMinute > 0.0)
                        {
                            if (config.SciencePerMinute > 0.0) { _stationModuleLines[i].Append(' '); }
                            _stationModuleLines[i].Append('+');
                            _stationModuleLines[i].AppendFixed(config.ReputationPerMinute, 3);
                            _stationModuleLines[i].Append(" REP/MIN");
                        }
                        if (config.AstronautCapacity > 0)
                        {
                            if (config.SciencePerMinute > 0.0 || config.ReputationPerMinute > 0.0) { _stationModuleLines[i].Append("  //  "); }
                            _stationModuleLines[i].Append("BERTHS ");
                            _stationModuleLines[i].AppendInt(config.AstronautCapacity);
                        }
                        if (config.ScienceAmplifierPercent > 0.0 || config.ReputationAmplifierPercent > 0.0)
                        {
                            if (config.SciencePerMinute > 0.0 || config.ReputationPerMinute > 0.0 || config.AstronautCapacity > 0) { _stationModuleLines[i].Append("  //  "); }
                            _stationModuleLines[i].Append("AMP");
                            if (config.ScienceAmplifierPercent > 0.0)
                            {
                                _stationModuleLines[i].Append(" SCI+");
                                _stationModuleLines[i].AppendFixed(config.ScienceAmplifierPercent, 0);
                                _stationModuleLines[i].Append('%');
                            }
                            if (config.ReputationAmplifierPercent > 0.0)
                            {
                                _stationModuleLines[i].Append(" REP+");
                                _stationModuleLines[i].AppendFixed(config.ReputationAmplifierPercent, 0);
                                _stationModuleLines[i].Append('%');
                            }
                        }
                        _stationModuleLabels[i].text = "ONLINE";
                        _stationModuleButtons[i].interactable = false;
                        break;
                    case OrbitalStationModuleStatus.UnderConstruction:
                        _stationModuleLines[i].Append("  //  BUILDING  //  ");
                        _stationModuleLines[i].AppendFixed(module.RemainingBuildSeconds, 1);
                        _stationModuleLines[i].Append(" SEC REMAINING");
                        _stationModuleLabels[i].text = "BUILDING";
                        _stationModuleButtons[i].interactable = false;
                        break;
                    case OrbitalStationModuleStatus.Available:
                        _stationModuleLines[i].Append("  //  READY TO BUILD  //  ");
                        _stationModuleLines[i].AppendCurrency(config.CashCost);
                        _stationModuleLines[i].Append(" + ");
                        _stationModuleLines[i].AppendFixed(config.ScienceCost, 0);
                        _stationModuleLines[i].Append(" RP  //  ");
                        _stationModuleLines[i].AppendFixed(config.BuildTimeSec, 0);
                        _stationModuleLines[i].Append(" SEC");
                        _stationModuleLabels[i].text = "BUILD";
                        _stationModuleButtons[i].interactable = true;
                        break;
                    default:
                        _stationModuleLines[i].Append("  //  LOCKED  //  COMPLETE PREREQUISITE MODULE");
                        _stationModuleLabels[i].text = "LOCKED";
                        _stationModuleButtons[i].interactable = false;
                        break;
                }
                _stationModuleValues[i].SetCharArray(_stationModuleLines[i].Raw, 0, _stationModuleLines[i].Length);
            }

            AstronautRecord scientistRecord = null;
            IReadOnlyList<AstronautRecord> records = orchestrator.Roster != null ? orchestrator.Roster.Records : null;
            if (records != null)
            {
                for (int i = 0; i < records.Count; i++)
                {
                    if (records[i].Role == AstronautRole.PayloadScientist) { scientistRecord = records[i]; break; }
                }
            }
            bool canToggle = scientistRecord != null && scientistRecord.IsRecruited;
            _stationPostLabel.text = !canToggle ? "NO SCIENTIST" : scientistRecord.IsStationed ? "RECALL SCIENTIST" : "POST SCIENTIST";
            _stationPostButton.interactable = canToggle;

            if (_hasOfflineClaimFeedback)
            {
                _stationFeedbackLine.Clear();
                _stationFeedbackLine.Append(_offlineClaimFeedbackLine.Raw, 0, _offlineClaimFeedbackLine.Length);
                _stationFeedbackValue.color = _green;
            }
            else if (!_hasStationModuleAction && !_hasStationCrewAction)
            {
                _stationFeedbackLine.Clear();
                _stationFeedbackLine.Append("DELIVER HARDWARE BY ORBITAL LAUNCHES  //  BUILD MODULES  //  POST CREW FOR BONUSES");
                _stationFeedbackValue.color = _muted;
            }
            else if (_hasStationModuleAction)
            {
                _stationFeedbackLine.Clear();
                switch (_lastStationModuleAction)
                {
                    case StationModuleActionResult.Success:
                        if (station.CompletedModuleCount > _stationCompletedWhenOrdered)
                        {
                            _stationFeedbackLine.Append("MODULE ONLINE  //  OUTPUT AND AMPLIFIERS UPDATED");
                        }
                        else
                        {
                            _stationFeedbackLine.Append("CONSTRUCTION STARTED  //  FUNDS AND RESEARCH DEBITED");
                        }
                        _stationFeedbackValue.color = _green; break;
                    case StationModuleActionResult.StationLocked:
                        _stationFeedbackLine.Append("STATION LOCKED  //  REACH THE ORBITAL STATION MILESTONE"); _stationFeedbackValue.color = _orange; break;
                    case StationModuleActionResult.PrerequisiteNotCompleted:
                        _stationFeedbackLine.Append("BUILD DENIED  //  COMPLETE THE PREREQUISITE MODULE FIRST"); _stationFeedbackValue.color = _orange; break;
                    case StationModuleActionResult.AlreadyCompleted:
                        _stationFeedbackLine.Append("MODULE IS ALREADY ONLINE"); _stationFeedbackValue.color = _cyan; break;
                    case StationModuleActionResult.ConstructionInProgress:
                        _stationFeedbackLine.Append("ONE BUILD CREW ONLY  //  WAIT FOR THE ACTIVE MODULE"); _stationFeedbackValue.color = _orange; break;
                    case StationModuleActionResult.InsufficientCash:
                        _stationFeedbackLine.Append("BUILD DENIED  //  INSUFFICIENT FUNDS"); _stationFeedbackValue.color = _orange; break;
                    case StationModuleActionResult.InsufficientScience:
                        _stationFeedbackLine.Append("BUILD DENIED  //  INSUFFICIENT RESEARCH"); _stationFeedbackValue.color = _orange; break;
                    default:
                        _stationFeedbackLine.Append("BUILD NOT STARTED  //  CHECK MODULE ELIGIBILITY"); _stationFeedbackValue.color = _orange; break;
                }
            }
            else
            {
                _stationFeedbackLine.Clear();
                switch (_lastStationCrewAction)
                {
                    case AstronautActionResult.Success:
                        _stationFeedbackLine.Append("STATION ORDER ACCEPTED  //  BERTH ASSIGNMENT AND SCIENCE BONUS UPDATED"); _stationFeedbackValue.color = _green; break;
                    case AstronautActionResult.AlreadyAssigned:
                        _stationFeedbackLine.Append("TRANSFER DENIED  //  RECALL THE OFFICER FROM THEIR GROUND POST FIRST"); _stationFeedbackValue.color = _orange; break;
                    case AstronautActionResult.StationSlotsFull:
                        _stationFeedbackLine.Append("TRANSFER DENIED  //  ALL STATION BERTHS OCCUPIED"); _stationFeedbackValue.color = _orange; break;
                    case AstronautActionResult.StationLocked:
                        _stationFeedbackLine.Append("STATION UNPRESSURISED  //  COMPLETE THE CORE MODULE FIRST"); _stationFeedbackValue.color = _orange; break;
                    case AstronautActionResult.NotRecruited:
                        _stationFeedbackLine.Append("RECRUIT THE PAYLOAD SCIENTIST BEFORE POSTING"); _stationFeedbackValue.color = _orange; break;
                    default:
                        _stationFeedbackLine.Append("STATION ORDER NOT APPLIED  //  CHECK CREW STATUS"); _stationFeedbackValue.color = _orange; break;
                }
            }
            _stationFeedbackValue.SetCharArray(_stationFeedbackLine.Raw, 0, _stationFeedbackLine.Length);
        }

        private void RefreshContracts(PipelineOrchestrator orchestrator)
        {
            if (orchestrator == null || _contractsSummaryValue == null) { return; }
            ContractBoard board = orchestrator.Contracts;
            if (board == null)
            {
                _contractsSummaryLine.Clear(); _contractsSummaryLine.Append("CONTRACT BOARD NOT CONFIGURED");
                _contractsSummaryValue.SetCharArray(_contractsSummaryLine.Raw, 0, _contractsSummaryLine.Length);
                return;
            }
            _contractsSummaryLine.Clear();
            _contractsSummaryLine.Append("OFFERS ");
            _contractsSummaryLine.AppendInt(board.ActiveCount);
            _contractsSummaryLine.Append('/');
            _contractsSummaryLine.AppendInt(board.ActiveSlots);
            _contractsSummaryLine.Append("  //  CLAIMED ");
            _contractsSummaryLine.AppendInt(board.CompletedClaimCount);
            _contractsSummaryLine.Append("  //  EXPIRED ");
            _contractsSummaryLine.AppendInt(board.ExpiredCount);
            _contractsSummaryLine.Append("  //  AD REFRESHES ");
            _contractsSummaryLine.AppendInt(board.AdRefreshCount);
            _contractsSummaryValue.SetCharArray(_contractsSummaryLine.Raw, 0, _contractsSummaryLine.Length);

            _contractsCooldownLine.Clear();
            if (board.CanRefreshWithAd) { _contractsCooldownLine.Append("FREE COOLDOWN // READY"); }
            else
            {
                _contractsCooldownLine.Append("NEXT AD REFRESH // FREE IN ");
                _contractsCooldownLine.AppendFixed(board.AdRefreshCooldownRemainingSec, 1);
                _contractsCooldownLine.Append('s');
            }
            _contractsCooldownValue.color = board.CanRefreshWithAd ? _green : _amber;
            _contractsCooldownValue.SetCharArray(_contractsCooldownLine.Raw, 0, _contractsCooldownLine.Length);
            bool pending = _saveManager != null && _saveManager.IsContractAdRequestPending;
            bool anyUnfinished = false;
            for (int i = 0; i < ContractSlotCount && i < board.Slots.Count; i++)
            { if (board.Slots[i] != null && !board.Slots[i].IsCompleted) { anyUnfinished = true; } }
            _contractsAdButton.interactable = _saveManager != null && !pending && board.CanRefreshWithAd && anyUnfinished;
            _contractsAdLabel.text = pending ? "LOADING AD..." : (!board.CanRefreshWithAd ? "COOLDOWN" : "AD REFRESH");

            for (int i = 0; i < ContractSlotCount && i < _contractOfferValues.Length; i++)
            {
                ActiveContract offer = i < board.Slots.Count ? board.Slots[i] : null;
                _contractOfferLines[i].Clear(); _contractStateLines[i].Clear(); _contractRewardLines[i].Clear();
                if (offer == null)
                {
                    _contractOfferLines[i].Append("EMPTY SLOT  //  WAITING FOR ELIGIBLE OFFER");
                    _contractStateLines[i].Append("REACH THE NEXT MILESTONE OR RANGE TO UNLOCK WORK");
                    _contractRewardLines[i].Append("REWARD  //  --");
                    _contractClaimLabels[i].text = "EMPTY";
                    _contractClaimButtons[i].interactable = false;
                    _contractStateValues[i].color = _muted;
                }
                else
                {
                    ContractConfig cfg = offer.Config;
                    _contractOfferLines[i].Append(offer.OfferIdText);
                    _contractOfferLines[i].Append("  //  ");
                    switch (cfg.Category)
                    {
                        case ContractCategory.SatelliteConstellation: _contractOfferLines[i].Append("SATELLITE CONSTELLATION"); break;
                        case ContractCategory.StationResupply: _contractOfferLines[i].Append("STATION RESUPPLY"); break;
                        case ContractCategory.SpaceTourism: _contractOfferLines[i].Append("SPACE TOURISM"); break;
                        default: _contractOfferLines[i].Append("DEEP SPACE PROBE"); break;
                    }
                    _contractOfferLines[i].Append("  //  T");
                    _contractOfferLines[i].AppendInt(cfg.RequiredRocketTier);
                    _contractStateLines[i].Append(offer.IsCompleted ? "COMPLETE // READY TO CLAIM" : "IN PROGRESS // ");
                    _contractStateLines[i].AppendInt(offer.Progress);
                    _contractStateLines[i].Append('/');
                    _contractStateLines[i].AppendInt(cfg.RequiredLaunchCount);
                    if (!offer.IsCompleted)
                    {
                        _contractStateLines[i].Append(" // T-");
                        _contractStateLines[i].AppendFixed(offer.RemainingSeconds, 1);
                        _contractStateLines[i].Append("s");
                    }
                    if (cfg.RequiredPayloadTons > 0.0)
                    {
                        _contractStateLines[i].Append(" // PAYLOAD ");
                        _contractStateLines[i].AppendFixed(cfg.RequiredPayloadTons, 0);
                        _contractStateLines[i].Append("t");
                    }
                    _contractRewardLines[i].Append("REWARD +");
                    _contractRewardLines[i].AppendCurrency(cfg.RewardFunds);
                    _contractRewardLines[i].Append("  //  +");
                    _contractRewardLines[i].AppendFixed(cfg.RewardReputation, 0);
                    _contractRewardLines[i].Append(" REP  //  +");
                    _contractRewardLines[i].AppendFixed(cfg.RewardScience, 0);
                    _contractRewardLines[i].Append(" RP");
                    _contractClaimLabels[i].text = offer.IsCompleted ? "CLAIM" : "ACTIVE";
                    _contractClaimButtons[i].interactable = offer.IsCompleted;
                    _contractStateValues[i].color = offer.IsCompleted ? _green : _cyan;
                }
                _contractOfferValues[i].SetCharArray(_contractOfferLines[i].Raw, 0, _contractOfferLines[i].Length);
                _contractStateValues[i].SetCharArray(_contractStateLines[i].Raw, 0, _contractStateLines[i].Length);
                _contractRewardValues[i].SetCharArray(_contractRewardLines[i].Raw, 0, _contractRewardLines[i].Length);
            }
            if (_contractsActionValue != null)
            {
                int grants = _saveManager != null ? _saveManager.ContractAdGrantedCount : 0;
                if (_seenContractAdGrants < 0) { _seenContractAdGrants = grants; }
                _contractsActionLine.Clear();
                if (pending) { _contractsActionLine.Append("LOADING REWARDED AD  //  PROGRESS UNCHANGED UNTIL GRANT"); _contractsActionValue.color = _amber; }
                else if (_saveManager != null && _saveManager.LastContractAdError != null)
                { _contractsActionLine.Append("AD REFRESH NOT GRANTED  //  CONTRACTS UNCHANGED"); _contractsActionValue.color = _orange; }
                else if (grants > _seenContractAdGrants)
                { _seenContractAdGrants = grants; _contractsActionLine.Append("AD REWARD GRANTED  //  UNFINISHED OFFERS ROLLED"); _contractsActionValue.color = _green; }
                else if (_hasClaimResult)
                {
                    if (_lastClaimResult == ContractClaimFailure.None)
                    { _contractsActionLine.Append("CONTRACT SETTLED  //  FUNDS + REPUTATION + SCIENCE CREDITED"); _contractsActionValue.color = _green; }
                    else
                    { _contractsActionLine.Append("CLAIM REJECTED  //  CONTRACT NOT COMPLETE OR ALREADY SETTLED"); _contractsActionValue.color = _orange; }
                }
                else { _contractsActionLine.Append("COMPLETE OFFERS TO CLAIM FUNDS, REPUTATION AND SCIENCE"); _contractsActionValue.color = _muted; }
                _contractsActionValue.SetCharArray(_contractsActionLine.Raw, 0, _contractsActionLine.Length);
            }
        }


        private void RefreshHumanRating(PipelineOrchestrator orchestrator)
        {
            if (orchestrator == null || _crewVerdictValue == null) { return; }
            RocketConfig rocket = orchestrator.ActiveRocket;
            RocketPerformanceResult performance = orchestrator.EvaluateActiveRocketPerformance();
            double threshold = orchestrator.Rules.CrewedReliabilityThreshold;
            CrewedCertificationFailure failure = orchestrator.EvaluateCrewedCertification(rocket);
            bool certified = failure == CrewedCertificationFailure.None;
            bool generationReady = rocket.SupportsCrew;
            bool reliabilityReady = performance.Reliability >= threshold;
            bool podReady = orchestrator.HasCrewPod;
            bool towerReady = orchestrator.HasEscapeTower;
            bool armed = orchestrator.CrewedModeEnabled && certified;
            int passed = (generationReady ? 1 : 0) + (reliabilityReady ? 1 : 0) + (podReady ? 1 : 0) + (towerReady ? 1 : 0);

            Color stateColor = certified ? _green : _amber;
            _crewStatusRail.color = stateColor;
            Color bandColor = stateColor; bandColor.a = 0.22f; _crewStatusBand.color = bandColor;
            _crewVerdictValue.color = stateColor;
            _crewVerdictLine.Clear();
            _crewVerdictLine.Append(certified ? "HUMAN RATING // CREW CERTIFIED" : "HUMAN RATING // NOT CERTIFIED");
            _crewVerdictValue.SetCharArray(_crewVerdictLine.Raw, 0, _crewVerdictLine.Length);

            _crewSummaryLine.Clear();
            _crewSummaryLine.AppendInt(passed);
            _crewSummaryLine.Append(" OF 4 GATES CLEAR // ");
            if (certified)
            {
                _crewSummaryLine.Append(orchestrator.CrewedModeEnabled ? "CREWED MODE ARMED" : "READY TO ARM CREWED MODE");
            }
            else
            {
                _crewSummaryLine.Append("NEXT: ");
                switch (failure)
                {
                    case CrewedCertificationFailure.UnsupportedGeneration: _crewSummaryLine.Append("SELECT A CREW-RATED GENERATION"); break;
                    case CrewedCertificationFailure.ReliabilityBelowThreshold: _crewSummaryLine.Append("IMPROVE RELIABILITY"); break;
                    case CrewedCertificationFailure.MissingCrewPod: _crewSummaryLine.Append("RESEARCH CREW POD"); break;
                    default: _crewSummaryLine.Append("RESEARCH ESCAPE TOWER"); break;
                }
            }
            _crewSummaryValue.color = certified ? _green : _muted;
            _crewSummaryValue.SetCharArray(_crewSummaryLine.Raw, 0, _crewSummaryLine.Length);

            _crewModeLine.Clear();
            _crewModeLine.Append(orchestrator.CrewedModeEnabled ? "CREWED MODE // ON" : "CREWED MODE // OFF");
            _crewModeBadge.color = orchestrator.CrewedModeEnabled ? _green : (certified ? _cyan : _amber);
            _crewModeBadge.SetCharArray(_crewModeLine.Raw, 0, _crewModeLine.Length);

            _crewGenerationLine.Clear();
            _crewGenerationLine.Append("T");
            _crewGenerationLine.AppendInt(rocket.Tier);
            _crewGenerationLine.Append(generationReady ? " // CREW-RATED" : " // UNSUPPORTED");
            _crewGateValues[0].SetCharArray(_crewGenerationLine.Raw, 0, _crewGenerationLine.Length);
            SetCrewGateState(0, generationReady);

            _crewReliabilityLine.Clear();
            _crewReliabilityCaption.Clear();
            _crewReliabilityCaption.Append("02  REL >=");
            _crewReliabilityCaption.AppendFixed(threshold * 100.0, 0);
            _crewReliabilityCaption.Append('%');
            _crewReliabilityGateCaption.SetCharArray(_crewReliabilityCaption.Raw, 0, _crewReliabilityCaption.Length);
            _crewReliabilityLine.AppendFixed(performance.Reliability * 100.0, 1);
            _crewReliabilityLine.Append(reliabilityReady ? "% // PASS" : "% // FAIL");
            _crewGateValues[1].SetCharArray(_crewReliabilityLine.Raw, 0, _crewReliabilityLine.Length);
            SetCrewGateState(1, reliabilityReady);

            _crewPodLine.Clear(); _crewPodLine.Append(podReady ? "INSTALLED // PASS" : "MISSING // FAIL");
            _crewGateValues[2].SetCharArray(_crewPodLine.Raw, 0, _crewPodLine.Length);
            SetCrewGateState(2, podReady);
            _crewTowerLine.Clear(); _crewTowerLine.Append(towerReady ? "INSTALLED // PASS" : "MISSING // FAIL");
            _crewGateValues[3].SetCharArray(_crewTowerLine.Raw, 0, _crewTowerLine.Length);
            SetCrewGateState(3, towerReady);

            CrewedProgramRules program = orchestrator.Rules.CrewedProgram;
            CrewedResearchRules research = program.Research;
            BigDouble cash = orchestrator.Economy.Cash;
            double science = orchestrator.Economy.Science;
            BigDouble podCash = research.CrewPodCashCost;
            double podScience = research.CrewPodScienceCost;
            BigDouble towerCash = research.EscapeTowerCashCost;
            double towerScience = research.EscapeTowerScienceCost;
            bool canPod = cash >= podCash && science >= podScience;
            bool canTower = cash >= towerCash && science >= towerScience;
            _crewPodButtonLine.Clear();
            if (podReady) { _crewPodButtonLine.Append("INSTALLED // FLIGHT READY"); }
            else
            {
                _crewPodButtonLine.Append("CREW POD  //  "); _crewPodButtonLine.AppendCurrency(podCash);
                _crewPodButtonLine.Append(" + "); _crewPodButtonLine.AppendFixed(podScience, podScience == Math.Floor(podScience) ? 0 : 1); _crewPodButtonLine.Append(" RP");
            }
            _researchCrewPodLabel.SetCharArray(_crewPodButtonLine.Raw, 0, _crewPodButtonLine.Length);
            StyleResearchButton(_researchCrewPodButton, _researchCrewPodLabel, podReady, canPod);
            _crewTowerButtonLine.Clear();
            if (towerReady) { _crewTowerButtonLine.Append("INSTALLED // FLIGHT READY"); }
            else
            {
                _crewTowerButtonLine.Append("ESCAPE TOWER  //  "); _crewTowerButtonLine.AppendCurrency(towerCash);
                _crewTowerButtonLine.Append(" + "); _crewTowerButtonLine.AppendFixed(towerScience, towerScience == Math.Floor(towerScience) ? 0 : 1); _crewTowerButtonLine.Append(" RP");
            }
            _researchEscapeTowerLabel.SetCharArray(_crewTowerButtonLine.Raw, 0, _crewTowerButtonLine.Length);
            StyleResearchButton(_researchEscapeTowerButton, _researchEscapeTowerLabel, towerReady, canTower);

            _crewToggleLine.Clear();
            _crewToggleLine.Append(orchestrator.CrewedModeEnabled ? "CREWED MODE // ON  //  PRESS TO DISARM" : (certified ? "CREWED MODE // OFF // ARM CREWED FLIGHTS" : "CREWED MODE // OFF // PRESS TO CERTIFY"));
            _crewedModeToggleLabel.SetCharArray(_crewToggleLine.Raw, 0, _crewToggleLine.Length);
            StyleTab(_crewedModeToggleButton, _crewedModeToggleLabel, orchestrator.CrewedModeEnabled);

            _crewFeedbackLine.Clear();
            Color feedbackColor = _amber;
            switch (_crewFeedback)
            {
                case CrewFeedback.None: _crewFeedbackLine.Append("COMPLETE ALL FOUR GATES OR PRESS CREWED MODE TO CHECK"); feedbackColor = _muted; break;
                case CrewFeedback.Enabled: _crewFeedbackLine.Append("CREWED MODE ARMED // CREWS ABOARD NEXT ASSEMBLY"); feedbackColor = _green; break;
                case CrewFeedback.Disabled: _crewFeedbackLine.Append("CREWED MODE DISARMED // AUTOMATIC CARGO REMAINS ACTIVE"); feedbackColor = _cyan; break;
                case CrewFeedback.DeniedUnsupported: _crewFeedbackLine.Append("CREWED MODE DENIED // SELECT A CREW-RATED GENERATION"); feedbackColor = _orange; break;
                case CrewFeedback.DeniedReliability: _crewFeedbackLine.Append("CREWED MODE DENIED // RELIABILITY BELOW THRESHOLD"); feedbackColor = _orange; break;
                case CrewFeedback.DeniedPod: _crewFeedbackLine.Append("CREWED MODE DENIED // CREW POD NOT INSTALLED"); feedbackColor = _orange; break;
                case CrewFeedback.DeniedTower: _crewFeedbackLine.Append("CREWED MODE DENIED // ESCAPE TOWER NOT INSTALLED"); feedbackColor = _orange; break;
                case CrewFeedback.PurchasedPod: _crewFeedbackLine.Append("CREW POD INSTALLED // CHECK THE ESCAPE TOWER GATE"); feedbackColor = _green; break;
                case CrewFeedback.PurchasedTower: _crewFeedbackLine.Append("ESCAPE TOWER INSTALLED // VERIFY ALL FOUR GATES"); feedbackColor = _green; break;
                case CrewFeedback.InsufficientCash: _crewFeedbackLine.Append("RESEARCH LOCKED // NOT ENOUGH CASH // LEDGER UNCHANGED"); feedbackColor = _orange; break;
                case CrewFeedback.InsufficientScience: _crewFeedbackLine.Append("RESEARCH LOCKED // NOT ENOUGH RP // LEDGER UNCHANGED"); feedbackColor = _orange; break;
                default: _crewFeedbackLine.Append("MODULE ALREADY INSTALLED // NO FEE CHARGED"); feedbackColor = _cyan; break;
            }
            _crewFeedbackValue.color = feedbackColor;
            _crewFeedbackValue.SetCharArray(_crewFeedbackLine.Raw, 0, _crewFeedbackLine.Length);

            _crewRecordLine.Clear();
            _crewRecordLine.Append("LAUNCHES "); _crewRecordLine.AppendInt(orchestrator.CrewedLaunches);
            _crewRecordLine.Append(" // SUCCESS "); _crewRecordLine.AppendInt(orchestrator.CrewedSuccesses);
            _crewRecordLine.Append(" // LAS "); _crewRecordLine.AppendInt(orchestrator.CrewEscapeSuccesses);
            _crewRecordLine.Append(" // CREW LOST "); _crewRecordLine.AppendInt(orchestrator.CrewedCasualties);
            _crewRecordLine.Append(" // REP "); _crewRecordLine.AppendFixed(orchestrator.CrewedReputation, 1);
            _crewRecordValue.SetCharArray(_crewRecordLine.Raw, 0, _crewRecordLine.Length);

            CrewedSuccessRewardRules rewards = program.SuccessRewards;
            EscapeSystemRules escape = program.EscapeSystem;
            double premium = armed ? orchestrator.ActiveCrewedRevenueMultiplier : 1.0;
            _crewTermsLine.Clear();
            _crewTermsLine.Append("ACTIVE PREMIUM x"); _crewTermsLine.AppendFixed(premium, 2);
            _crewTermsLine.Append(" // SUCCESS +"); _crewTermsLine.AppendFixed(rewards.Reputation, rewards.Reputation == Math.Floor(rewards.Reputation) ? 0 : 1); _crewTermsLine.Append(" REP");
            _crewTermsLine.Append(" +"); _crewTermsLine.AppendFixed(rewards.Science, rewards.Science == Math.Floor(rewards.Science) ? 0 : 1); _crewTermsLine.Append(" RP");
            _crewTermsLine.Append(" // LAS +"); _crewTermsLine.AppendFixed(escape.InsurancePayoutCoefficient * 100.0, 0); _crewTermsLine.Append("% INSURED, NEVER DEBITED");
            _crewTermsValue.SetCharArray(_crewTermsLine.Raw, 0, _crewTermsLine.Length);
        }

        private void SetCrewGateState(int index, bool ready)
        {
            Color tone = ready ? _green : _orange;
            _crewGateValues[index].color = tone;
            _crewGateRails[index].color = ready ? _green : _amber;
        }

        private void StyleResearchButton(Button button, TextMeshProUGUI label, bool owned, bool affordable)
        {
            ColorBlock colors = button.colors;
            Color normal = owned || !affordable ? _hudDisabled : _hudButton;
            colors.normalColor = normal;
            colors.highlightedColor = owned || !affordable ? normal : _cyan;
            colors.pressedColor = _orange;
            colors.selectedColor = normal;
            colors.disabledColor = _hudDisabled;
            button.colors = colors;
            button.interactable = !owned;
            label.color = owned ? _green : (affordable ? _hudText : _muted);
        }

        public bool IsCrewRadioVisible { get { return _crewRadioRemaining > 0f && _crewRadioBanner != null && _crewRadioBanner.activeSelf; } }

        /// <summary>Radio callout for a crewed vehicle that has cleared the pad with its crew aboard.</summary>
        public void AnnounceCrewedNominalLaunch(RocketInstance rocket)
        {
            if (rocket == null) { return; }
            _crewRadioLine.Clear();
            _crewRadioLine.Append("CREW DRAGON NOMINAL // "); _crewRadioLine.AppendInt(rocket.CrewCount); _crewRadioLine.Append(" ABOARD // CREW SAFE");
            PresentCrewRadio(_amber, 3.4f);
        }

        public void AnnounceCrewEscape(CrewEscapeTriggeredEventArgs e)
        {
            if (e == null) { return; }
            _crewRadioLine.Clear();
            _crewRadioLine.Append("LAS ABORT — CREW SAFE // "); _crewRadioLine.AppendInt(e.CrewSurvivors); _crewRadioLine.Append(" SURVIVORS // ZERO CASUALTIES");
            PresentCrewRadio(_green, 4.2f);
        }

        public void AnnounceCrewedMissionComplete(CrewedMissionCompletedEventArgs e)
        {
            if (e == null) { return; }
            _crewRadioLine.Clear();
            _crewRadioLine.Append("CREWED MISSION COMPLETE // +"); _crewRadioLine.AppendFixed(e.ReputationReward, e.ReputationReward == Math.Floor(e.ReputationReward) ? 0 : 1);
            _crewRadioLine.Append(" REP // +"); _crewRadioLine.AppendFixed(e.ScienceReward, e.ScienceReward == Math.Floor(e.ScienceReward) ? 0 : 1); _crewRadioLine.Append(" RP // CREW SAFE");
            PresentCrewRadio(_cyan, 3.8f);
        }

        public void AnnounceCrewSafeLanding()
        {
            _crewRadioLine.Clear();
            _crewRadioLine.Append("CREW SAFE // SOFT LANDING // ESCAPE CAPSULE RECOVERED");
            PresentCrewRadio(_green, 3.0f);
        }

        private void PresentCrewRadio(Color tone, float seconds)
        {
            if (_crewRadioBanner == null) { return; }
            _crewRadioRail.color = tone;
            _crewRadioText.color = tone;
            _crewRadioText.SetCharArray(_crewRadioLine.Raw, 0, _crewRadioLine.Length);
            _crewRadioBanner.SetActive(true);
            _crewRadioRemaining = seconds;
        }

        private void UpdateCrewRadio(float deltaTime)
        {
            if (_crewRadioRemaining <= 0f) { return; }
            _crewRadioRemaining -= deltaTime;
            if (_crewRadioRemaining > 0f) { return; }
            _crewRadioRemaining = 0f;
            if (_crewRadioBanner != null) { _crewRadioBanner.SetActive(false); }
        }

        private void ClaimOfflineDirect()
        {
            if (_saveManager != null && _saveManager.ClaimOfflineDirect())
            {
                _forceRefresh = true;
                _offlineUiCacheValid = false;
            }
        }

        private void ClaimOfflineRewarded()
        {
            if (_saveManager != null && _saveManager.RequestRewardedOffline()) { _offlineUiCacheValid = false; }
        }

        private void RefreshOfflineModal()
        {
            if (_saveManager == null)
            {
                if (_offlineModal.activeSelf) { _offlineModal.SetActive(false); }
                return;
            }
            OfflineEarningsSettlement settlement = _saveManager.LastSettlement;
            if (_saveManager.OfflineState == OfflineRewardState.Claimed && !string.IsNullOrEmpty(settlement.OfferId)
                && !string.Equals(_shownOfflineClaimId, settlement.OfferId, StringComparison.Ordinal))
            {
                _shownOfflineClaimId = settlement.OfferId;
                _offlineClaimFeedbackLine.Clear();
                _offlineClaimFeedbackLine.Append(settlement.WasRewarded ? "OFFLINE REWARD GRANTED  //  +" : "OFFLINE DIRECT CLAIM  //  +");
                _offlineClaimFeedbackLine.AppendCurrency(settlement.Cash);
                _offlineClaimFeedbackLine.Append("  //  +");
                _offlineClaimFeedbackLine.AppendFixed(settlement.Science, 2);
                _offlineClaimFeedbackLine.Append(" RP  //  +");
                _offlineClaimFeedbackLine.AppendFixed(settlement.Reputation, 2);
                _offlineClaimFeedbackLine.Append(" REP");
                _hasOfflineClaimFeedback = true;
                if (_boundOrchestrator != null)
                {
                    _telemetry.Refresh(_boundOrchestrator);
                    if (_telemetry.IsDirty) { ApplyTelemetry(_boundOrchestrator); }
                }
            }
            OfflineEarningsOffer offer = _saveManager.PendingOffer;
            bool visible = offer != null;
            if (_offlineModal.activeSelf != visible) { _offlineModal.SetActive(visible); }
            if (!visible) { _offlineUiCacheValid = false; return; }
            OfflineRewardState state = _saveManager.OfflineState;
            int revision = _saveManager.Revision;
            if (_offlineUiCacheValid && _offlineStateCache == (int)state && _offlineRevisionCache == revision
                && string.Equals(_offlineOfferIdCache, offer.OfferId, StringComparison.Ordinal)) { return; }
            _offlineUiCacheValid = true;
            _offlineStateCache = (int)state;
            _offlineRevisionCache = revision;
            _offlineOfferIdCache = offer.OfferId;
            OfflineEarningsTelemetry.WriteDuration(ref _offlineLine, offer.AccruedSeconds);
            _offlineDurationValue.SetCharArray(_offlineLine.Raw, 0, _offlineLine.Length);
            OfflineEarningsTelemetry.WriteBaseAmount(ref _offlineLine, offer.BaseCash, offer.BaseScience, offer.BaseReputation);
            _offlineBaseValue.SetCharArray(_offlineLine.Raw, 0, _offlineLine.Length);
            OfflineEarningsTelemetry.WriteRewardedAmount(ref _offlineLine, offer.RewardedMultiplier, offer.RewardedCash, offer.RewardedScience, offer.RewardedReputation);
            _offlineRewardedValue.SetCharArray(_offlineLine.Raw, 0, _offlineLine.Length);
            OfflineEarningsTelemetry.WriteDirectButton(ref _offlineLine, _saveManager.OfflineBaseIncomeShare, offer.BaseCash, offer.BaseScience, offer.BaseReputation);
            _offlineDirectLabel.SetCharArray(_offlineLine.Raw, 0, _offlineLine.Length);
            OfflineEarningsTelemetry.WriteRewardedButton(ref _offlineLine, offer.RewardedMultiplier, offer.RewardedCash, offer.RewardedScience, offer.RewardedReputation);
            _offlineRewardedLabel.SetCharArray(_offlineLine.Raw, 0, _offlineLine.Length);
            _offlineStatus.text = OfflineEarningsTelemetry.StatusLabel(state);
            _offlineStatus.color = state == OfflineRewardState.Loading ? _cyan : (state == OfflineRewardState.Declined || state == OfflineRewardState.PlatformError ? _orange : _amber);
            bool interactable = state != OfflineRewardState.Loading && !_saveManager.IsRewardedRequestPending;
            _offlineDirectButton.interactable = interactable;
            _offlineRewardedButton.interactable = interactable;
        }

        private void ShowFacilitiesPage() { SetDrawerPage(5); _forceRefresh = true; }
        private void ShowAssemblyPage() { SetDrawerPage(4); _forceRefresh = true; }
        private void ShowHumanRatingPage() { SetDrawerPage(3); _forceRefresh = true; }
        private void ShowCrewPage() { SetDrawerPage(1); _forceRefresh = true; }
        private void ShowContractsPage() { SetDrawerPage(2); _forceRefresh = true; }
        private void ShowStationPage() { SetDrawerPage(6); _forceRefresh = true; }

        private void SetDrawerPage(bool facilities)
        {
            SetDrawerPage(facilities ? 5 : 4);
        }

        private void SetDrawerPage(int page)
        {
            _drawerPage = page;
            _showingHumanRating = page == 3;
            if (_facilitiesPage != null) { _facilitiesPage.SetActive(page == 5); }
            if (_assemblyPage != null) { _assemblyPage.SetActive(page == 4); }
            if (_humanRatingPage != null) { _humanRatingPage.SetActive(page == 3); }
            if (_crewPage != null) { _crewPage.SetActive(page == 1); }
            if (_contractsPage != null) { _contractsPage.SetActive(page == 2); }
            if (_stationPage != null) { _stationPage.SetActive(page == 6); }
            if (_recoveryEnergyStrip != null) { _recoveryEnergyStrip.gameObject.SetActive(page == 5 || page == 4); }
            StyleTab(_facilitiesTabButton, _facilitiesTabLabel, page == 5);
            StyleTab(_assemblyTabButton, _assemblyTabLabel, page == 4);
            StyleTab(_humanRatingTabButton, _humanRatingTabLabel, page == 3);
            StyleTab(_crewTabButton, _crewTabLabel, page == 1);
            StyleTab(_contractsTabButton, _contractsTabLabel, page == 2);
            StyleTab(_stationTabButton, _stationTabLabel, page == 6);
        }

        private void StyleTab(Button button, TextMeshProUGUI label, bool selected)
        {
            if (button == null || label == null) { return; }
            ColorBlock colors = button.colors;
            Color normal = selected ? _amber : _hudButton;
            colors.normalColor = normal;
            colors.highlightedColor = selected ? _amber : _cyan;
            colors.pressedColor = _orange;
            colors.selectedColor = normal;
            colors.disabledColor = _hudDisabled;
            button.colors = colors;
            label.color = selected ? _dark : Color.white;
        }

        private void UpgradeVabSpeed() { UpgradeFacility(0, FacilityTrack.Speed); }
        private void UpgradeVabBenefit() { UpgradeFacility(0, FacilityTrack.Benefit); }
        private void UpgradeVabSlot() { UpgradeFacility(0, FacilityTrack.Slot); }
        private void UpgradePadSpeed() { UpgradeFacility(1, FacilityTrack.Speed); }
        private void UpgradePadBenefit() { UpgradeFacility(1, FacilityTrack.Benefit); }
        private void UpgradePadSlot() { UpgradeFacility(1, FacilityTrack.Slot); }
        private void UpgradeRecoverySpeed() { UpgradeFacility(2, FacilityTrack.Speed); }
        private void UpgradeRecoveryBenefit() { UpgradeFacility(2, FacilityTrack.Benefit); }
        private void UpgradeRecoverySlot() { UpgradeFacility(2, FacilityTrack.Slot); }

        private void UpgradeFacility(int facilityIndex, FacilityTrack track)
        {
            if (_boundOrchestrator == null) { return; }
            ProductionFacility facility = FacilityAt(_boundOrchestrator, facilityIndex);
            bool upgraded;
            switch (track)
            {
                case FacilityTrack.Speed: upgraded = facility.TryUpgradeSpeed(); break;
                case FacilityTrack.Benefit: upgraded = facility.TryUpgradeBenefit(); break;
                default: upgraded = facility.TryUpgradeNextSlot(); break;
            }
            if (upgraded) { _forceRefresh = true; }
        }

        private void SelectGeneration1() { SelectGeneration(1); }
        private void SelectGeneration2() { SelectGeneration(2); }
        private void SelectGeneration3() { SelectGeneration(3); }
        private void SelectGeneration4() { SelectGeneration(4); }

        private void SelectGeneration(int tier)
        {
            if (_boundOrchestrator != null && _boundOrchestrator.TrySelectRocket(tier)) { _forceRefresh = true; }
        }

        private void UpgradeEngine() { UpgradeRocket(RocketModuleKind.Engine); }
        private void UpgradeTank() { UpgradeRocket(RocketModuleKind.Tank); }
        private void UpgradeFairing() { UpgradeRocket(RocketModuleKind.Fairing); }
        private void UpgradeAerodynamics() { UpgradeRocket(RocketModuleKind.Aerodynamics); }
        private void UpgradeAvionics() { UpgradeRocket(RocketModuleKind.Avionics); }

        private void UpgradeRocket(RocketModuleKind kind)
        {
            if (_boundOrchestrator != null && _boundOrchestrator.TryUpgradeRocketModule(kind)) { _forceRefresh = true; }
        }

        private void ApplyTelemetry(PipelineOrchestrator orchestrator)
        {
            _telemetry.MarkApplied();
            TelemetryViewModel t = _telemetry;
            _fundsValue.SetCharArray(t.FundsCharacters, 0, t.FundsLength);
            _scienceValue.SetCharArray(t.ScienceCharacters, 0, t.ScienceLength);
            _bottleneckValue.text = t.BottleneckText;
            _bottleneckValue.color = t.Bottleneck == BottleneckState.BALANCED ? _green : (t.Bottleneck == BottleneckState.BOTTLENECK_RECOVERY ? _red : _amber);
            WriteRateLine(_vabRpmValue, ref _vabLine, t, "VAB   ", true);
            WriteRateLine(_padRpmValue, ref _padLine, t, "PAD   ", false);
            WriteRateLine(_recoveryRpmValue, ref _recoveryLine, t, "RECOVERY   ", false);
            _milestoneValue.SetCharArray(t.MilestoneProgressCharacters, 0, t.MilestoneProgressLength);
            _milestoneFill.rectTransform.anchorMax = new Vector2(t.MilestoneProgress01, 1f);
            _milestoneValue.color = t.MilestonesComplete ? _amber : _cyan;
            _milestoneFill.color = t.MilestonesComplete ? _green : _amber;
            _rocketStatsLine.Clear();
            _rocketStatsLine.Append("VEHICLE ");
            _rocketStatsLine.Append(t.RocketNameCharacters, 0, t.RocketNameLength);
            _rocketStatsLine.Append("  //  ALT ");
            _rocketStatsLine.Append(t.HeightCharacters, 0, t.HeightLength);
            _rocketStatsLine.Append("  //  REL ");
            _rocketStatsLine.Append(t.ReliabilityCharacters, 0, t.ReliabilityLength);
            _rocketStatsLine.Append("  //  FAIRING ");
            _rocketStatsLine.Append(t.FairingIncomeCharacters, 0, t.FairingIncomeLength);
            _statsValue.SetCharArray(_rocketStatsLine.Raw, 0, _rocketStatsLine.Length);
            if (orchestrator == null) { return; }
            BigDouble cash = orchestrator.Economy.Cash;
            RefreshFacilities(orchestrator, cash);
            RefreshModules(orchestrator, cash);
            RefreshGenerations(orchestrator);
            RefreshHumanRating(orchestrator);
        }

        private void RefreshFacilities(PipelineOrchestrator orchestrator, BigDouble cash)
        {
            for (int facilityIndex = 0; facilityIndex < FacilityCount; facilityIndex++)
            {
                ProductionFacility facility = FacilityAt(orchestrator, facilityIndex);
                int summaryState = facility.SpeedLevel * 100000 + facility.BenefitLevel * 1000 + facility.Slots;
                if (!_facilityCacheValid || summaryState != _facilitySummaryStateCache[facilityIndex])
                {
                    _facilitySummaryStateCache[facilityIndex] = summaryState;
                    WriteFacilitySummary(_facilitySummaries[facilityIndex], ref _facilitySummaryLine, facility);
                }
                for (int trackIndex = 0; trackIndex < TrackCount; trackIndex++)
                {
                    int index = facilityIndex * TrackCount + trackIndex;
                    FacilityTrack track = (FacilityTrack)trackIndex;
                    BigDouble cost;
                    bool maxed;
                    bool available;
                    int state;
                    if (track == FacilityTrack.Speed)
                    {
                        maxed = facility.Level >= facility.MaxLevel;
                        available = !maxed;
                        cost = facility.SpeedUpgradeCost;
                        state = maxed ? 1 : 0;
                    }
                    else if (track == FacilityTrack.Benefit)
                    {
                        maxed = facility.Level >= facility.MaxLevel;
                        available = !maxed;
                        cost = facility.BenefitUpgradeCost;
                        state = maxed ? 1 : 0;
                    }
                    else
                    {
                        SlotUpgradeConfig next = facility.NextSlotUpgrade;
                        maxed = next == null;
                        available = !maxed && facility.Level >= next.RequiredFacilityLevel;
                        cost = maxed ? BigDouble.Zero : BigDouble.FromLong(next.Cost);
                        state = maxed ? 2 : (available ? 1 : 0);
                    }
                    if (!_facilityCacheValid || state != _facilityButtonStateCache[index] || !cost.Equals(_facilityCostCache[index]))
                    {
                        _facilityButtonStateCache[index] = state;
                        _facilityCostCache[index] = cost;
                        WriteFacilityButton(_facilityButtonLabels[index], ref _facilityButtonLines[index], facility, track, cost, maxed, available);
                    }
                    _facilityButtons[index].interactable = available && cash >= cost;
                }
            }
            _facilityCacheValid = true;
        }

        private void RefreshModules(PipelineOrchestrator orchestrator, BigDouble cash)
        {
            for (int i = 0; i < RocketModuleRules.ModuleCount; i++)
            {
                RocketModuleKind kind = (RocketModuleKind)i;
                double level = orchestrator.RocketModuleLevel(kind);
                bool atMax = orchestrator.RocketModuleAtMaxLevel(kind);
                BigDouble cost = orchestrator.RocketModuleUpgradeCost(kind);
                bool levelChanged = !_moduleCacheValid || !level.Equals(_moduleLevelCache[i]);
                if (levelChanged)
                {
                    _moduleLevelCache[i] = level;
                    _moduleLine.Clear();
                    _moduleLine.Append(ModuleDisplayName(kind));
                    _moduleLine.Append("  //  ");
                    _moduleLine.Append(ModuleDescriptor(kind));
                    _moduleLine.Append("  LV ");
                    _moduleLine.AppendInt((long)level);
                    _moduleLine.Append('/');
                    _moduleLine.AppendInt((long)orchestrator.Rules.RocketModules.For(kind).MaxLevel);
                    _moduleCaptions[i].SetCharArray(_moduleLine.Raw, 0, _moduleLine.Length);
                }
                if (levelChanged || !cost.Equals(_moduleCostCache[i]))
                {
                    _moduleCostCache[i] = cost;
                    WriteModuleCost(_moduleButtonLabels[i], ref _moduleCostLines[i], cost, atMax);
                }
                _moduleButtons[i].interactable = !atMax && cash >= cost && orchestrator.IsRocketModuleUnlocked(kind);
            }
            _moduleCacheValid = true;
        }

        private void RefreshGenerations(PipelineOrchestrator orchestrator)
        {
            int unlockedMask = 0;
            for (int i = 0; i < GenerationCount; i++)
            {
                if (orchestrator.IsRocketGenerationUnlocked(i + 1)) { unlockedMask |= 1 << i; }
            }
            int selectedTier = orchestrator.ActiveRocket.Tier;
            if (_generationCacheValid && unlockedMask == _generationStateCache && selectedTier == _selectedTierCache) { return; }
            _generationStateCache = unlockedMask;
            _selectedTierCache = selectedTier;
            _generationCacheValid = true;
            for (int i = 0; i < GenerationCount; i++)
            {
                bool unlocked = (unlockedMask & (1 << i)) != 0;
                bool active = selectedTier == i + 1;
                _generationButtons[i].interactable = unlocked || active;
                StyleTab(_generationButtons[i], _generationLabels[i], active);
                if (!unlocked && !active) { _generationLabels[i].color = _muted; }
            }
        }

        private static ProductionFacility FacilityAt(PipelineOrchestrator orchestrator, int index)
        {
            switch (index)
            {
                case 0: return orchestrator.Vab;
                case 1: return orchestrator.Launch;
                default: return orchestrator.Recovery;
            }
        }

        private static string FacilityPrefix(int index)
        {
            switch (index)
            {
                case 0: return "Vab";
                case 1: return "Launch";
                default: return "Recovery";
            }
        }

        private static string FacilityInitialSummary(int index)
        {
            switch (index)
            {
                case 0: return "VAB  //  FABRICATION  //  QUALITY 1.00x  //  SLOTS 1/3  //  LV 1";
                case 1: return "LAUNCH PAD  //  PAYLOAD 1.00x  //  SLOTS 1/2  //  LV 1";
                default: return "RECOVERY  //  REUSE 30.0%  //  SLOTS 1/2  //  LV 1";
            }
        }

        private static string GenerationLabel(int tier)
        {
            switch (tier)
            {
                case 1: return "I  SOUNDER";
                case 2: return "II  FALCON";
                case 3: return "III  HEAVY";
                default: return "IV  STARSHIP";
            }
        }

        private static void WriteFacilitySummary(TextMeshProUGUI label, ref FixedTextBuffer line, ProductionFacility facility)
        {
            line.Clear();
            switch (facility.Kind)
            {
                case FacilityKind.Vab:
                    line.Append("VAB  //  FABRICATION  //  QUALITY ");
                    line.AppendFixed(facility.BenefitMultiplier, 2);
                    line.Append('x');
                    break;
                case FacilityKind.LaunchPad:
                    line.Append("LAUNCH PAD  //  PAYLOAD ");
                    line.AppendFixed(facility.BenefitMultiplier, 2);
                    line.Append('x');
                    break;
                default:
                    line.Append("RECOVERY  //  REUSE ");
                    line.AppendFixed(facility.BenefitMultiplier * 100.0, 1);
                    line.Append('%');
                    break;
            }
            line.Append("  //  SLOTS ");
            line.AppendInt(facility.Slots);
            line.Append('/');
            line.AppendInt(facility.MaxSlots);
            line.Append("  //  LV ");
            line.AppendInt(facility.Level);
            label.SetCharArray(line.Raw, 0, line.Length);
        }

        private static void WriteFacilityButton(TextMeshProUGUI label, ref FixedTextBuffer line, ProductionFacility facility, FacilityTrack track,
            BigDouble cost, bool maxed, bool available)
        {
            line.Clear();
            if (track == FacilityTrack.Speed)
            {
                line.Append("SPEED");
                if (maxed) { line.Append("  MAX"); }
                else
                {
                    line.Append(" L");
                    line.AppendInt(facility.SpeedLevel);
                    line.Append("  ");
                    line.AppendCurrency(cost);
                }
            }
            else if (track == FacilityTrack.Benefit)
            {
                line.Append("BENEFIT");
                if (maxed) { line.Append("  MAX"); }
                else
                {
                    line.Append(" L");
                    line.AppendInt(facility.BenefitLevel);
                    line.Append("  ");
                    line.AppendCurrency(cost);
                }
            }
            else
            {
                SlotUpgradeConfig next = facility.NextSlotUpgrade;
                if (maxed) { line.Append("SLOT  MAXED"); }
                else if (!available)
                {
                    line.Append("SLOT  REQ LV ");
                    line.AppendInt(next.RequiredFacilityLevel);
                }
                else
                {
                    line.Append("SLOT  ");
                    line.AppendCurrency(cost);
                }
            }
            label.SetCharArray(line.Raw, 0, line.Length);
        }

        private static void WriteRateLine(TextMeshProUGUI label, ref FixedTextBuffer line, TelemetryViewModel t, string prefix, bool vab)
        {
            line.Clear();
            line.Append(prefix);
            if (vab) { t.CopyVabRpm(ref line); }
            else if (prefix[0] == 'P') { t.CopyPadRpm(ref line); }
            else { t.CopyRecoveryRpm(ref line); }
            label.SetCharArray(line.Raw, 0, line.Length);
        }

        private static void WriteModuleCost(TextMeshProUGUI label, ref FixedTextBuffer line, BigDouble cost, bool atMax)
        {
            line.Clear();
            if (atMax) { line.Append("MAX LEVEL"); }
            else { line.Append("UPGRADE  "); line.AppendCurrency(cost); }
            label.SetCharArray(line.Raw, 0, line.Length);
        }

        private static string ModuleDisplayName(RocketModuleKind kind)
        {
            switch (kind)
            {
                case RocketModuleKind.Engine: return "ENGINE";
                case RocketModuleKind.Tank: return "TANK";
                case RocketModuleKind.Fairing: return "FAIRING";
                case RocketModuleKind.Aerodynamics: return "AERODYNAMICS";
                default: return "AVIONICS";
            }
        }

        private static string ModuleDescriptor(RocketModuleKind kind)
        {
            switch (kind)
            {
                case RocketModuleKind.Engine: return "THRUST";
                case RocketModuleKind.Tank: return "PROPELLANT";
                case RocketModuleKind.Fairing: return "PAYLOAD";
                case RocketModuleKind.Aerodynamics: return "CONTROL SURFACES";
                default: return "GUIDANCE";
            }
        }

        private static string ModuleInitialCaption(RocketModuleKind kind)
        {
            return ModuleDisplayName(kind) + "  //  " + ModuleDescriptor(kind) + "  LV 1";
        }

        private void HandleMilestoneUnlocked(object sender, MilestoneUnlockedEventArgs e)
        {
            if (e == null || e.Milestone == null || _celebrations.IsFull) { return; }
            if (_saveManager != null) { _saveManager.Vibrate(Starbase.Platform.HapticStyle.Heavy); }
            MilestoneCelebrationSlot slot = _celebrationSlots[_nextCelebrationSlot];
            _nextCelebrationSlot = (_nextCelebrationSlot + 1) % _celebrationSlots.Length;
            MilestoneCelebrationFormatter.Write(ref slot.Text, e.Milestone.DisplayName, e.ScienceReward, e.IncomeMultiplier);
            _celebrations.Enqueue(slot);
        }

        private void UpdateCelebrations(float deltaTime)
        {
            if (!_celebrationActive && !_celebrations.IsEmpty)
            {
                MilestoneCelebrationSlot next;
                if (_celebrations.TryDequeue(out next))
                {
                    _celebrationBanner.Label.SetCharArray(next.Text.Raw, 0, next.Text.Length);
                    _celebrationBanner.Root.SetActive(true);
                    _celebrationActive = true;
                    _celebrationRemaining = (float)_rules.MilestoneHud.CelebrateDurationSec;
                }
            }
            if (!_celebrationActive) { return; }
            _celebrationRemaining -= deltaTime;
            if (_celebrationRemaining <= 0f)
            {
                _celebrationBanner.Root.SetActive(false);
                _celebrationActive = false;
                _celebrationRemaining = 0f;
            }
        }

        private void UpdatePopups(float deltaTime)
        {
            for (int i = 0; i < _popups.Capacity; i++)
            {
                if (!_popups.IsInUse(i)) { continue; }
                PooledPopupView popup = _popups.GetAt(i);
                popup.Age += deltaTime;
                if (popup.Age >= popup.Duration + popup.Delay)
                {
                    _popups.Release(popup);
                    continue;
                }
                float localAge = popup.Age - popup.Delay;
                if (localAge < 0f)
                {
                    if (popup.Label.alpha != 0f) { popup.Label.alpha = 0f; }
                    continue;
                }
                if (!popup.Announced)
                {
                    popup.Label.enabled = true;
                    popup.Label.ForceMeshUpdate(true, true);
                    popup.Announced = true;
                }
                float normalized = Mathf.Clamp01(localAge / popup.Duration);
                float eased = 1f - (1f - normalized) * (1f - normalized);
                float staggerY = popup.Lane * _popupArt.laneStepY;
                float driftX = _popupArt.riseStartOffsetX * normalized;
                Vector2 position = popup.StartAnchoredPosition + new Vector2(popup.OffsetX + driftX, staggerY + popup.Rise * eased);
                // Keep reward callouts in the open sky between the command header and the deck.
                // A thick launch pipeline can fill every lane; without this ceiling the oldest callouts
                // float over the funds/science cards or the rocket silhouette.
                float uppermostTextCentre = (float)_rules.Hud.ReferenceHeight * 0.5f - 300f;
                if (position.y > uppermostTextCentre) { position.y = uppermostTextCentre; }
                popup.Rect.anchoredPosition = position;
                float fadeIn = Mathf.Max(0.0001f, _popupArt.fadeInFraction);
                float fadeOut = Mathf.Max(0.0001f, popup.FadeOutFraction);
                float alpha = normalized < fadeIn ? normalized / fadeIn
                    : normalized > 1f - fadeOut ? (1f - normalized) / fadeOut : 1f;
                popup.Label.alpha = Mathf.Clamp01(alpha);
            }
        }

        private PooledPopupView CreatePopup(TMP_FontAsset font)
        {
            GameObject root = new GameObject("YieldFloat", typeof(RectTransform));
            root.transform.SetParent(_popupLayer, false);
            RectTransform rect = root.GetComponent<RectTransform>();
            rect.anchorMin = new Vector2(0.5f, 0.5f); rect.anchorMax = new Vector2(0.5f, 0.5f); rect.pivot = new Vector2(0.5f, 0.5f);
            rect.sizeDelta = new Vector2((float)_rules.Hud.ReferenceWidth - 2f * (float)_rules.Hud.SideMargin, (float)_rules.Hud.ValueFontSize * 1.5f);
            // Payout strings are runtime-composed ASCII. Keep them on the dynamic telemetry face;
            // the baked Chinese face serves the console's authored static labels.
            TMP_FontAsset payoutFont = Resources.Load<TMP_FontAsset>("Fonts/StarbaseTelemetry");
            if (payoutFont == null) { payoutFont = font; }
            TextMeshProUGUI label = MakeText(root.transform, "Text", payoutFont, _popupArt.fontSize, _popupYield, TextAlignmentOptions.Center, "");
            label.fontStyle = FontStyles.Bold;
            label.outlineColor = _popupOutline;
            label.outlineWidth = _popupArt.outlineWidth;
            label.enableWordWrapping = false;
            Anchor(label.rectTransform, 0f, 0f, 1f, 1f, 0f, 0f, 0f, 0f);
            root.SetActive(false);
            return new PooledPopupView(root, rect, label);
        }

        private PooledPopupView CreateCelebrationBanner(TMP_FontAsset font, float top)
        {
            PresentationHudConfig h = _rules.Hud;
            PresentationMilestoneHudConfig milestone = _rules.MilestoneHud;
            Image background = MakePanel(_canvasRoot.transform, "MilestoneCelebrationBanner", _palette.HudButton);
            RectTransform rect = background.rectTransform;
            rect.anchorMin = new Vector2(0f, 1f); rect.anchorMax = new Vector2(1f, 1f); rect.pivot = new Vector2(0.5f, 1f);
            rect.anchoredPosition = new Vector2(0f, -top);
            rect.sizeDelta = new Vector2(-2f * (float)h.SideMargin, (float)milestone.BannerHeight);
            Image rail = MakePanel(background.transform, "CelebrationRail", _palette.Amber);
            Anchor(rail.rectTransform, 0f, 0f, 0f, 1f, 0f, 0f, -6f, 0f);
            TextMeshProUGUI label = MakeText(background.transform, "CelebrationText", font, (float)h.SmallFontSize + 6f, _amber,
                TextAlignmentOptions.Center, "");
            label.fontStyle = FontStyles.Bold;
            Anchor(label.rectTransform, 0f, 0f, 1f, 1f, (float)h.Padding + 8f, 0f, (float)h.Padding, 0f);
            background.gameObject.SetActive(false);
            return new PooledPopupView(background.gameObject, rect, label);
        }

        private void CreateHumanRatingPage(Transform parent, TMP_FontAsset font)
        {
            PresentationHudConfig h = _rules.Hud;
            float pad = (float)h.Padding;
            float inner = 964f;
            float small = (float)h.SmallFontSize;
            RectTransform page = CreatePage(parent, "HumanRatingPage");
            _humanRatingPage = page.gameObject;
            TextMeshProUGUI title = MakeText(page, "HumanRatingTitle", font, small - 2f, _amber, TextAlignmentOptions.Left,
                "HUMAN RATING  //  CREW SAFETY CERTIFICATION");
            title.fontStyle = FontStyles.Bold;
            AnchorAt(title.rectTransform, pad, 80f, inner, 30f);

            Image band = MakePanel(page, "CrewCertificationStatusBand", _palette.HudButtonDisabled);
            _crewStatusBand = band;
            AnchorAt(band.rectTransform, pad, 116f, inner, 96f);
            Color bandColor = band.color; bandColor.a = 0.82f; band.color = bandColor;
            Image rail = MakePanel(band.transform, "CrewCertificationRail", _palette.Amber);
            _crewStatusRail = rail;
            AnchorAt(rail.rectTransform, 0f, 0f, 6f, 96f);
            _crewVerdictValue = MakeText(band.transform, "HumanRatingVerdict", font, small + 6f, _amber, TextAlignmentOptions.Left,
                "HUMAN RATING // NOT CERTIFIED");
            _crewVerdictValue.fontStyle = FontStyles.Bold;
            AnchorAt(_crewVerdictValue.rectTransform, 18f, 8f, 650f, 44f);
            _crewSummaryValue = MakeText(band.transform, "HumanRatingSummary", font, small - 4f, _muted, TextAlignmentOptions.Left,
                "0 OF 4 GATES CLEAR // NEXT: RELIABILITY");
            AnchorAt(_crewSummaryValue.rectTransform, 18f, 54f, 650f, 32f);
            _crewModeBadge = MakeText(band.transform, "CrewedModeBadge", font, small - 4f, _amber, TextAlignmentOptions.Center,
                "CREWED MODE // OFF");
            _crewModeBadge.fontStyle = FontStyles.Bold;
            AnchorAt(_crewModeBadge.rectTransform, 672f, 20f, 276f, 52f);

            float gap = 8f;
            float cardWidth = (inner - gap * (CrewGateCount - 1)) / CrewGateCount;
            string[] names = { "CrewGateAirframe", "CrewGateReliability", "CrewGateCrewPod", "CrewGateEscapeTower" };
            string[] captions = { "01  AIRFRAME", "02  REL >=85%", "03  CREW POD", "04  ESCAPE TOWER" };
            string[] initial = { "GEN -- // WAIT", "--.-% // WAIT", "LOCKED // RESEARCH", "LOCKED // RESEARCH" };
            for (int i = 0; i < CrewGateCount; i++)
            {
                Image card = MakePanel(page, names[i], _palette.HudButtonDisabled);
                AnchorAt(card.rectTransform, pad + i * (cardWidth + gap), 222f, cardWidth, 108f);
                Color cardColor = card.color; cardColor.a = 0.56f; card.color = cardColor;
                TextMeshProUGUI caption = MakeText(card.transform, names[i] + "Caption", font, small - 6f, _muted, TextAlignmentOptions.Left, captions[i]);
                caption.fontStyle = FontStyles.Bold;
                if (i == 1) { _crewReliabilityGateCaption = caption; }
                AnchorAt(caption.rectTransform, 14f, 12f, cardWidth - 24f, 28f);
                TextMeshProUGUI value = MakeText(card.transform, names[i] + "Status", font, small - 5f, _amber, TextAlignmentOptions.Left, initial[i]);
                value.fontStyle = FontStyles.Bold;
                AnchorAt(value.rectTransform, 14f, 52f, cardWidth - 24f, 40f);
                _crewGateValues[i] = value;
                Image cardRail = MakePanel(card.transform, names[i] + "Rail", _palette.Amber);
                AnchorAt(cardRail.rectTransform, 0f, 0f, cardWidth, 5f);
                _crewGateRails[i] = cardRail;
            }

            float researchWidth = (inner - 12f) * 0.5f;
            _researchCrewPodButton = CreateActionButton(page, font, "ResearchCrewPodButton", pad, 344f, researchWidth, 78f,
                small - 2f, "RESEARCH CREW POD", out _researchCrewPodLabel);
            _researchEscapeTowerButton = CreateActionButton(page, font, "ResearchEscapeTowerButton", pad + researchWidth + 12f, 344f, researchWidth, 78f,
                small - 2f, "RESEARCH ESCAPE TOWER", out _researchEscapeTowerLabel);

            _crewFeedbackValue = MakeText(page, "CrewCertificationFeedback", font, small - 3f, _amber, TextAlignmentOptions.Center,
                "COMPLETE ALL FOUR GATES OR PRESS CREWED MODE TO CHECK");
            _crewFeedbackValue.fontStyle = FontStyles.Bold;
            AnchoredFeedback(_crewFeedbackValue, pad, 432f, inner, 32f);

            _crewedModeToggleButton = CreateActionButton(page, font, "CrewedModeToggleButton", pad, 470f, inner, 82f,
                small + 4f, "CREWED MODE // OFF", out _crewedModeToggleLabel);

            Image record = MakePanel(page, "CrewFlightRecordBand", _palette.HudButtonDisabled);
            AnchorAt(record.rectTransform, pad, 568f, inner, 128f);
            Color recordColor = record.color; recordColor.a = 0.62f; record.color = recordColor;
            TextMeshProUGUI recordTitle = MakeText(record.transform, "CrewFlightRecordTitle", font, small - 5f, _amber, TextAlignmentOptions.Left,
                "CREWED PROGRAM  //  FLIGHT RECORD  //  ZERO CASUALTIES");
            recordTitle.fontStyle = FontStyles.Bold;
            AnchorAt(recordTitle.rectTransform, 16f, 10f, inner - 32f, 28f);
            _crewRecordValue = MakeText(record.transform, "CrewFlightRecordValue", font, small - 2f, _hudText, TextAlignmentOptions.Left,
                "LAUNCHES 0 // SUCCESS 0 // LAS 0 // CREW LOST 0 // REP 0.0");
            _crewRecordValue.fontStyle = FontStyles.Bold;
            AnchorAt(_crewRecordValue.rectTransform, 16f, 42f, inner - 32f, 36f);
            _crewTermsValue = MakeText(record.transform, "CrewFlightRecordTerms", font, small - 6f, _muted, TextAlignmentOptions.Left,
                "ACTIVE CREWED PREMIUM x1.00 // SUCCESS +0 REP +0 RP // LAS INSURED, NEVER DEBITS");
            AnchorAt(_crewTermsValue.rectTransform, 16f, 82f, inner - 32f, 32f);

            _crewVerdictLine = new FixedTextBuffer(64);
            _crewSummaryLine = new FixedTextBuffer(96);
            _crewModeLine = new FixedTextBuffer(64);
            _crewGenerationLine = new FixedTextBuffer(48);
            _crewReliabilityLine = new FixedTextBuffer(48);
            _crewReliabilityCaption = new FixedTextBuffer(32);
            _crewPodLine = new FixedTextBuffer(48);
            _crewTowerLine = new FixedTextBuffer(48);
            _crewPodButtonLine = new FixedTextBuffer(96);
            _crewTowerButtonLine = new FixedTextBuffer(96);
            _crewToggleLine = new FixedTextBuffer(112);
            _crewFeedbackLine = new FixedTextBuffer(128);
            _crewRecordLine = new FixedTextBuffer(144);
            _crewTermsLine = new FixedTextBuffer(160);
        }

        private void CreateCrewRadioBanner(TMP_FontAsset font, float top)
        {
            PresentationHudConfig h = _rules.Hud;
            Image background = MakePanel(_canvasRoot.transform, "CrewRadioBanner", _palette.HudButton);
            RectTransform rect = background.rectTransform;
            rect.anchorMin = new Vector2(0f, 1f); rect.anchorMax = new Vector2(1f, 1f); rect.pivot = new Vector2(0.5f, 1f);
            rect.anchoredPosition = new Vector2(0f, -top);
            rect.sizeDelta = new Vector2(-2f * (float)h.SideMargin, 74f);
            Image rail = MakePanel(background.transform, "CrewRadioRail", _palette.Amber);
            _crewRadioRail = rail;
            Anchor(rail.rectTransform, 0f, 0f, 0f, 1f, 0f, 0f, -7f, 0f);
            _crewRadioText = MakeText(background.transform, "CrewRadioText", font, (float)h.SmallFontSize, _amber, TextAlignmentOptions.Center, "");
            _crewRadioText.fontStyle = FontStyles.Bold;
            Anchor(_crewRadioText.rectTransform, 0f, 0f, 1f, 1f, (float)h.Padding, 0f, (float)h.Padding, 0f);
            background.gameObject.SetActive(false);
            _crewRadioBanner = background.gameObject;
            _crewRadioLine = new FixedTextBuffer(180);
        }

        private static void AnchoredFeedback(TextMeshProUGUI text, float left, float top, float width, float height)
        {
            AnchorAt(text.rectTransform, left, top, width, height);
        }

        private void CreateOfflineModal(TMP_FontAsset font, out GameObject modal, out TextMeshProUGUI durationValue,
            out TextMeshProUGUI baseValue, out TextMeshProUGUI rewardedValue, out TextMeshProUGUI status,
            out Button directButton, out Button rewardedButton, out TextMeshProUGUI directLabel, out TextMeshProUGUI rewardedLabel)
        {
            PresentationHudConfig h = _rules.Hud;
            modal = new GameObject("OfflineEarningsModal", typeof(RectTransform));
            modal.transform.SetParent(_canvasRoot.transform, false);
            RectTransform modalRect = modal.GetComponent<RectTransform>();
            modalRect.anchorMin = Vector2.zero; modalRect.anchorMax = Vector2.one; modalRect.offsetMin = Vector2.zero; modalRect.offsetMax = Vector2.zero;
            Image scrim = MakePanel(modal.transform, "OfflineScrim", _palette.Background);
            RectTransform scrimRect = scrim.rectTransform;
            scrimRect.anchorMin = Vector2.zero; scrimRect.anchorMax = Vector2.one; scrimRect.offsetMin = Vector2.zero; scrimRect.offsetMax = Vector2.zero;
            Color scrimColor = scrim.color; scrimColor.a = 0.94f; scrim.color = scrimColor;
            scrim.raycastTarget = true;

            Image panel = MakePanel(modal.transform, "OfflineReportPanel", _palette.HudPanel);
            panel.raycastTarget = true;
            RectTransform panelRect = panel.rectTransform;
            panelRect.anchorMin = new Vector2(0.5f, 0.5f); panelRect.anchorMax = new Vector2(0.5f, 0.5f); panelRect.pivot = new Vector2(0.5f, 0.5f);
            panelRect.anchoredPosition = Vector2.zero; panelRect.sizeDelta = new Vector2(960f, 720f);
            Image rail = MakePanel(panel.transform, "OfflineAmberRail", _palette.Amber);
            rail.rectTransform.anchorMin = new Vector2(0f, 1f); rail.rectTransform.anchorMax = new Vector2(1f, 1f);
            rail.rectTransform.offsetMin = new Vector2(0f, -6f); rail.rectTransform.offsetMax = Vector2.zero;

            TextMeshProUGUI title = MakeText(panel.transform, "OfflineTitle", font, (float)h.SmallFontSize + 8f, _amber,
                TextAlignmentOptions.Center, "WELCOME BACK, FLIGHT DIRECTOR");
            title.fontStyle = FontStyles.Bold;
            AnchorAt(title.rectTransform, 32f, 32f, 896f, 52f);
            TextMeshProUGUI subtitle = MakeText(panel.transform, "OfflineSubtitle", font, (float)h.SmallFontSize - 3f, _muted,
                TextAlignmentOptions.Center, "AUTOMATED FACTORIES KEPT WORKING WHILE YOU WERE AWAY");
            AnchorAt(subtitle.rectTransform, 32f, 86f, 896f, 30f);

            Image durationPanel = MakePanel(panel.transform, "OfflineDurationPanel", _palette.HudButtonDisabled);
            AnchorAt(durationPanel.rectTransform, 32f, 130f, 896f, 66f);
            durationValue = MakeText(durationPanel.transform, "OfflineDurationValue", font, (float)h.SmallFontSize + 10f, _cyan,
                TextAlignmentOptions.Center, "TIME AWAY  00:00:00  //  OFFLINE PRODUCTION");
            durationValue.fontStyle = FontStyles.Bold;
            Anchor(durationValue.rectTransform, 0f, 0f, 1f, 1f, 8f, 0f, 8f, 0f);

            baseValue = MakeText(panel.transform, "OfflineBaseValue", font, (float)h.SmallFontSize + 3f, _amber,
                TextAlignmentOptions.Center, "BASE  $0.00  //  +0.00 RP  //  +0.00 REP");
            baseValue.fontStyle = FontStyles.Bold;
            AnchorAt(baseValue.rectTransform, 32f, 218f, 896f, 58f);
            rewardedValue = MakeText(panel.transform, "OfflineRewardedValue", font, (float)h.SmallFontSize + 3f, _green,
                TextAlignmentOptions.Center, "FULL x2.00  $0.00  //  +0.00 RP  //  +0.00 REP");
            rewardedValue.fontStyle = FontStyles.Bold;
            AnchorAt(rewardedValue.rectTransform, 32f, 284f, 896f, 58f);
            TextMeshProUGUI terms = MakeText(panel.transform, "OfflineTerms", font, (float)h.SmallFontSize - 5f, _muted,
                TextAlignmentOptions.Center, "DIRECT PAYS BASE NOW  //  FULL RATE REQUIRES A COMPLETED AD");
            AnchorAt(terms.rectTransform, 32f, 354f, 896f, 30f);
            status = MakeText(panel.transform, "OfflineStatus", font, (float)h.SmallFontSize + 2f, _amber,
                TextAlignmentOptions.Center, "SELECT A DELIVERY METHOD");
            status.fontStyle = FontStyles.Bold;
            AnchorAt(status.rectTransform, 32f, 408f, 896f, 42f);

            directButton = CreateActionButton(panel.transform, font, "OfflineDirectClaimButton", 32f, 480f, 896f, 76f,
                (float)h.SmallFontSize - 2f, "CLAIM DIRECT", out directLabel);
            rewardedButton = CreateActionButton(panel.transform, font, "OfflineRewardedClaimButton", 32f, 570f, 896f, 76f,
                (float)h.SmallFontSize - 2f, "WATCH AD x2", out rewardedLabel);
            TextMeshProUGUI footer = MakeText(panel.transform, "OfflineFooter", font, (float)h.SmallFontSize - 4f, _muted,
                TextAlignmentOptions.Center, "OFFLINE TIME IS CAPPED  //  EACH OFFER CAN BE CLAIMED ONLY ONCE");
            AnchorAt(footer.rectTransform, 32f, 668f, 896f, 28f);
            modal.SetActive(false);
        }

        private Image CreateFacilityBlock(Transform parent, string name, float top, float height)
        {
            Image panel = MakePanel(parent, name, _palette.HudButtonDisabled);
            RectTransform rect = panel.rectTransform;
            rect.anchorMin = new Vector2(0f, 1f); rect.anchorMax = new Vector2(1f, 1f); rect.pivot = new Vector2(0.5f, 1f);
            rect.anchoredPosition = new Vector2(0f, -top); rect.sizeDelta = new Vector2(-2f * (float)_rules.Hud.Padding, height);
            Color color = panel.color; color.a = 0.42f; panel.color = color;
            return panel;
        }

        private void CreateCrewPage(Transform parent, TMP_FontAsset font)
        {
            PresentationHudConfig h = _rules.Hud;
            float pad = (float)h.Padding;
            float small = (float)h.SmallFontSize;
            RectTransform page = CreatePage(parent, "CrewRosterPage");
            _crewPage = page.gameObject;
            TextMeshProUGUI title = MakeText(page, "CrewRosterTitle", font, small - 2f, _amber, TextAlignmentOptions.Left,
                "CREW ROSTER  //  ASTRONAUT CORPS");
            AnchorAt(title.rectTransform, pad, 82f, 964f, 30f);
            _crewRosterSummaryValue = MakeText(page, "CrewRosterSummary", font, small - 4f, _cyan, TextAlignmentOptions.Left, "ROSTER 0/4  //  ASSIGNED 0/3");
            AnchorAt(_crewRosterSummaryValue.rectTransform, pad, 116f, 964f, 28f);
            for (int i = 0; i < OfficerCount; i++)
            {
                float top = 154f + i * 86f;
                Image row = MakePanel(page, "OfficerRow" + (i + 1), _palette.HudButtonDisabled);
                Color rowColor = row.color; rowColor.a = 0.46f; row.color = rowColor;
                AnchorAt(row.rectTransform, pad, top, 964f, 78f);
                _officerPrimaryButtons[i] = CreateActionButton(row.transform, font, "OfficerAction" + (i + 1), 10f, 6f, 150f, 66f,
                    small - 6f, "RECRUIT", out _officerPrimaryLabels[i]);
                _officerAssignButtons[i] = CreateActionButton(row.transform, font, "OfficerAssign" + (i + 1), 166f, 6f, 118f, 66f,
                    small - 6f, "ASSIGN", out _officerAssignLabels[i]);
                _officerNameValues[i] = MakeText(row.transform, "OfficerName" + (i + 1), font, small - 1f, _amber, TextAlignmentOptions.Left,
                    i == 0 ? "COMMANDER" : i == 1 ? "FLIGHT SPECIALIST" : i == 2 ? "PAYLOAD SCIENTIST" : "SPACE ENGINEER");
                AnchorAt(_officerNameValues[i].rectTransform, 296f, 7f, 650f, 28f);
                _officerStatusLines[i] = new FixedTextBuffer(112);
                _officerStatusValues[i] = MakeText(row.transform, "OfficerStatus" + (i + 1), font, small - 6f, _muted, TextAlignmentOptions.Left,
                    "LOCKED  //  MS STATION");
                AnchorAt(_officerStatusValues[i].rectTransform, 296f, 39f, 650f, 28f);
            }
            _crewBonusValue = MakeText(page, "CrewPassiveSummary", font, small - 6f, _muted, TextAlignmentOptions.TopLeft, "");
            _crewBonusValue.enableWordWrapping = true;
            _crewBonusValue.overflowMode = TextOverflowModes.Truncate;
            AnchorAt(_crewBonusValue.rectTransform, pad, 506f, 964f, 108f);
            _crewActionValue = MakeText(page, "CrewActionFeedback", font, small - 3f, _green, TextAlignmentOptions.Left, "SELECT AN OFFICER ACTION");
            AnchorAt(_crewActionValue.rectTransform, pad, 622f, 964f, 34f);
        }

        private void CreateContractsPage(Transform parent, TMP_FontAsset font)
        {
            PresentationHudConfig h = _rules.Hud;
            float pad = (float)h.Padding;
            float small = (float)h.SmallFontSize;
            RectTransform page = CreatePage(parent, "ContractsBoardPage");
            _contractsPage = page.gameObject;
            TextMeshProUGUI title = MakeText(page, "ContractsTitle", font, small - 2f, _amber, TextAlignmentOptions.Left,
                "CONTRACTS  //  MISSION BOARD");
            AnchorAt(title.rectTransform, pad, 82f, 964f, 30f);
            _contractsSummaryValue = MakeText(page, "ContractsSummary", font, small - 4f, _cyan, TextAlignmentOptions.Left, "OFFERS 0/3  //  CLAIMED 0");
            AnchorAt(_contractsSummaryValue.rectTransform, pad, 116f, 964f, 28f);
            _contractsAdButton = CreateActionButton(page, font, "ContractAdRefreshButton", pad, 154f, 260f, 56f,
                small - 5f, "AD REFRESH", out _contractsAdLabel);
            _contractsCooldownValue = MakeText(page, "ContractsCooldown", font, small - 6f, _muted, TextAlignmentOptions.Left, "FREE REFRESH // READY");
            AnchorAt(_contractsCooldownValue.rectTransform, pad + 276f, 168f, 688f, 30f);
            for (int i = 0; i < ContractSlotCount; i++)
            {
                float top = 224f + i * 136f;
                Image row = MakePanel(page, "ContractSlot" + (i + 1), _palette.HudButtonDisabled);
                Color rowColor = row.color; rowColor.a = 0.46f; row.color = rowColor;
                AnchorAt(row.rectTransform, pad, top, 964f, 128f);
                _contractClaimButtons[i] = CreateActionButton(row.transform, font, "ContractClaim" + (i + 1), 10f, 30f, 158f, 68f,
                    small - 6f, "CLAIM", out _contractClaimLabels[i]);
                _contractOfferValues[i] = MakeText(row.transform, "ContractOffer" + (i + 1), font, small - 3f, _amber, TextAlignmentOptions.Left, "NO ACTIVE OFFER");
                AnchorAt(_contractOfferValues[i].rectTransform, 184f, 10f, 762f, 30f);
                _contractOfferLines[i] = new FixedTextBuffer(128);
                _contractStateLines[i] = new FixedTextBuffer(128);
                _contractStateValues[i] = MakeText(row.transform, "ContractState" + (i + 1), font, small - 6f, _muted, TextAlignmentOptions.Left, "WAITING FOR MISSION WINDOW");
                AnchorAt(_contractStateValues[i].rectTransform, 184f, 45f, 762f, 28f);
                _contractRewardLines[i] = new FixedTextBuffer(112);
                _contractRewardValues[i] = MakeText(row.transform, "ContractReward" + (i + 1), font, small - 6f, _green, TextAlignmentOptions.Left, "REWARD  //  --");
                AnchorAt(_contractRewardValues[i].rectTransform, 184f, 79f, 762f, 28f);
            }
            _contractsActionValue = MakeText(page, "ContractsActionFeedback", font, small - 3f, _green, TextAlignmentOptions.Left, "COMPLETE OFFERS TO CLAIM FUNDS, REPUTATION AND SCIENCE");
            AnchorAt(_contractsActionValue.rectTransform, pad, 648f, 964f, 34f);
        }

        private void CreateStationPage(Transform parent, TMP_FontAsset font)
        {
            PresentationHudConfig h = _rules.Hud;
            float pad = (float)h.Padding;
            float small = (float)h.SmallFontSize;
            RectTransform page = CreatePage(parent, "OrbitalStationPage");
            _stationPage = page.gameObject;
            TextMeshProUGUI title = MakeText(page, "StationTitle", font, small - 2f, _amber, TextAlignmentOptions.Left,
                "ORBITAL STATION  //  CONSTRUCTION, CREW & LIVE OUTPUT");
            AnchorAt(title.rectTransform, pad, 82f, 964f, 30f);
            _stationSummaryValue = MakeText(page, "StationOutputRates", font, small - 3f, _cyan, TextAlignmentOptions.Left,
                "SCI +0.000 RP/MIN  //  REP +0.000 REP/MIN");
            _stationSummaryValue.fontStyle = FontStyles.Bold;
            AnchorAt(_stationSummaryValue.rectTransform, pad, 116f, 964f, 30f);
            _stationCrewValue = MakeText(page, "StationCrewAndBonuses", font, small - 6f, _hudText, TextAlignmentOptions.Left,
                "STATIONED 0/0  //  SCIENTISTS 0  //  CREW SCIENCE +0.0%");
            AnchorAt(_stationCrewValue.rectTransform, pad, 150f, 964f, 28f);
            _stationCrewNoteValue = MakeText(page, "StationJobAndTotals", font, small - 7f, _muted, TextAlignmentOptions.Left,
                "JOB: PAYLOAD SCIENTIST  //  CREW SCIENCE AMPLIFIER  //  TOTAL +0 RP / +0 REP");
            AnchorAt(_stationCrewNoteValue.rectTransform, pad, 180f, 964f, 28f);
            _stationSummaryLine = new FixedTextBuffer(160);
            _stationCrewLine = new FixedTextBuffer(192);
            _stationCrewNoteLine = new FixedTextBuffer(192);
            _stationFeedbackLine = new FixedTextBuffer(192);

            for (int i = 0; i < StationModuleCount; i++)
            {
                float top = 220f + i * 82f;
                Image row = MakePanel(page, "StationModule" + (i + 1), _palette.HudButtonDisabled);
                Color rowColor = row.color; rowColor.a = 0.46f; row.color = rowColor;
                AnchorAt(row.rectTransform, pad, top, 964f, 76f);
                _stationModuleButtons[i] = CreateActionButton(row.transform, font, "StationModuleBuild" + (i + 1), 10f, 9f, 158f, 58f,
                    small - 6f, "LOCKED", out _stationModuleLabels[i]);
                _stationModuleValues[i] = MakeText(row.transform, "StationModuleState" + (i + 1), font, small - 6f, _hudText, TextAlignmentOptions.Left,
                    "MODULE  //  WAITING FOR ORBITAL MILESTONE");
                AnchorAt(_stationModuleValues[i].rectTransform, 184f, 22f, 762f, 32f);
                _stationModuleValues[i].enableAutoSizing = true;
                _stationModuleValues[i].fontSizeMin = 14f;
                _stationModuleValues[i].fontSizeMax = small - 7f;
                _stationModuleValues[i].fontSize = small - 7f;
                _stationModuleLines[i] = new FixedTextBuffer(224);
            }

            _stationPostButton = CreateActionButton(page, font, "StationPostScientistButton", pad, 556f, 260f, 54f,
                small - 6f, "NO SCIENTIST", out _stationPostLabel);
            _stationFeedbackValue = MakeText(page, "StationActionFeedback", font, small - 4f, _muted, TextAlignmentOptions.Left,
                "DELIVER HARDWARE BY ORBITAL LAUNCHES  //  BUILD MODULES  //  POST CREW FOR BONUSES");
            AnchorAt(_stationFeedbackValue.rectTransform, pad, 632f, 964f, 36f);
        }

        private Button CreateActionButton(Transform parent, TMP_FontAsset font, string name, float left, float top, float width, float height,
            float fontSize, string caption, out TextMeshProUGUI label)
        {
            Image image = MakePanel(parent, name, _palette.HudButton);
            RectTransform rect = image.rectTransform;
            AnchorAt(rect, left, top, width, height);
            // The visible label ignores raycasts; the button image itself must accept pointer hits.
            image.raycastTarget = true;
            Button button = image.gameObject.AddComponent<Button>();
            button.targetGraphic = image;
            ColorBlock colors = button.colors;
            colors.normalColor = _hudButton;
            colors.highlightedColor = _cyan;
            colors.pressedColor = _orange;
            colors.selectedColor = _cyan;
            colors.disabledColor = _hudDisabled;
            colors.colorMultiplier = 1f;
            colors.fadeDuration = 0.06f;
            button.colors = colors;
            image.color = Color.white;
            label = MakeText(image.transform, name + "Text", font, fontSize, Color.white, TextAlignmentOptions.Center, caption);
            label.fontStyle = FontStyles.Bold;
            Anchor(label.rectTransform, 0f, 0f, 1f, 1f, 4f, 0f, 4f, 0f);
            return button;
        }

        private void CreateModuleRow(Transform parent, TMP_FontAsset font, RocketModuleKind kind, string name, string caption, float top, float height,
            out Button button, out TextMeshProUGUI buttonLabel, out TextMeshProUGUI captionText)
        {
            PresentationHudConfig h = _rules.Hud;
            float pad = (float)h.Padding;
            Image row = MakePanel(parent, name, _palette.HudButtonDisabled);
            RectTransform rr = row.rectTransform;
            rr.anchorMin = new Vector2(0f, 1f); rr.anchorMax = new Vector2(1f, 1f); rr.pivot = new Vector2(0.5f, 1f);
            rr.anchoredPosition = new Vector2(0f, -top); rr.sizeDelta = new Vector2(-2f * pad, height - 6f);
            Color rowColor = row.color; rowColor.a = 0.42f; row.color = rowColor;
            captionText = MakeText(row.transform, name + "Caption", font, (float)h.SmallFontSize - 4f, _hudText, TextAlignmentOptions.Left, caption);
            // Keep the action in the always-visible left slot of the bottom drawer. The native
            // viewport can be narrower than the 1080px reference canvas in headless runs.
            Anchor(captionText.rectTransform, 0f, 0f, 1f, 1f, (float)h.ButtonWidth + pad * 1.5f, 0f, pad, 0f);
            Image buttonImage = MakePanel(row.transform, name + "Button", _palette.HudButton);
            buttonImage.raycastTarget = true;
            RectTransform br = buttonImage.rectTransform;
            br.anchorMin = new Vector2(0f, 0.5f); br.anchorMax = new Vector2(0f, 0.5f); br.pivot = new Vector2(0f, 0.5f);
            br.anchoredPosition = new Vector2(pad * 0.5f, 0f); br.sizeDelta = new Vector2((float)h.ButtonWidth, height - 12f);
            button = buttonImage.gameObject.AddComponent<Button>();
            button.targetGraphic = buttonImage;
            ColorBlock colors = button.colors;
            colors.normalColor = _hudButton;
            colors.highlightedColor = _cyan;
            colors.pressedColor = _orange;
            colors.selectedColor = _cyan;
            colors.disabledColor = _hudDisabled;
            colors.colorMultiplier = 1f;
            colors.fadeDuration = 0.06f;
            button.colors = colors;
            buttonImage.color = Color.white;
            buttonLabel = MakeText(buttonImage.transform, name + "ButtonText", font, (float)h.ButtonFontSize - 6f, Color.white, TextAlignmentOptions.Center, "UPGRADE");
            buttonLabel.fontStyle = FontStyles.Bold;
            Anchor(buttonLabel.rectTransform, 0f, 0f, 1f, 1f, 4f, 0f, 4f, 0f);
        }

        private Color ToneColor(PopupTone tone)
        {
            switch (tone)
            {
                case PopupTone.Yield: return _popupYield;
                case PopupTone.Recovered: return _popupRecovered;
                case PopupTone.Salvage: return _popupSalvage;
                case PopupTone.Alert: return _popupAlert;
                default: return _popupInformation;
            }
        }

        private const float DeckTabExtraHeight = 126f;

        private static RectTransform CreatePage(Transform parent, string name)
        {
            GameObject go = new GameObject(name, typeof(RectTransform));
            go.transform.SetParent(parent, false);
            RectTransform rect = go.GetComponent<RectTransform>();
            rect.anchorMin = Vector2.zero; rect.anchorMax = Vector2.one; rect.offsetMin = Vector2.zero;
            // Drawer pages keep their authored 790 px height and start below the two tab rows.
            rect.offsetMax = new Vector2(0f, parent != null && parent.name == "FactoryControlDeck" ? -DeckTabExtraHeight : 0f);
            return rect;
        }

        private static Image MakePanel(Transform parent, string name, string hex)
        {
            GameObject go = new GameObject(name, typeof(RectTransform));
            go.transform.SetParent(parent, false);
            Image image = go.AddComponent<Image>();
            image.color = StageMaterials.ParseColor(hex, name);
            image.raycastTarget = false;
            return image;
        }

        private static TextMeshProUGUI MakeText(Transform parent, string name, TMP_FontAsset font, float size, Color color, TextAlignmentOptions alignment, string value)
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
            text.text = value;
            return text;
        }

        private static void AnchorAt(RectTransform rect, float left, float top, float width, float height)
        {
            rect.anchorMin = new Vector2(0f, 1f); rect.anchorMax = new Vector2(0f, 1f); rect.pivot = new Vector2(0f, 1f);
            rect.anchoredPosition = new Vector2(left, -top); rect.sizeDelta = new Vector2(width, height);
        }

        private static void Anchor(RectTransform rect, float minX, float minY, float maxX, float maxY, float left, float bottom, float right, float top)
        {
            rect.anchorMin = new Vector2(minX, minY); rect.anchorMax = new Vector2(maxX, maxY);
            rect.offsetMin = new Vector2(left, bottom); rect.offsetMax = new Vector2(-right, -top);
        }
    }
}
