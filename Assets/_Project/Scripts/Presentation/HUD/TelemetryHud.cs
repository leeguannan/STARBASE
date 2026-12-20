using System;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Gameplay;
using Starbase.Presentation.Pooling;
using Starbase.Presentation.Telemetry;
using Starbase.Presentation.Views;
using Starbase.Simulation.Pipeline;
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
    public sealed class TelemetryHud
    {
        private enum FacilityTrack { Speed = 0, Benefit = 1, Slot = 2 }

        private const int FacilityCount = 3;
        private const int TrackCount = 3;
        private const int GenerationCount = 4;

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
        private bool _showingFacilities;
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

        /// <summary>Raised by the authored HUD entry; the presentation runtime owns the flight session.</summary>
        public event Action ManualFlightRequested;
        /// <summary>Raised by the energy-cell entry; the runtime opens the precision descent session.</summary>
        public event Action RecoveryRequested;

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
            bottomRect.sizeDelta = new Vector2(-2f * (float)h.SideMargin, (float)h.BottomPanelHeight);
            Image bottomRail = MakePanel(bottom.transform, "ControlRail", _palette.HudBorder);
            bottomRail.rectTransform.anchorMin = new Vector2(0f, 1f); bottomRail.rectTransform.anchorMax = new Vector2(1f, 1f);
            bottomRail.rectTransform.offsetMin = new Vector2(0f, -3f); bottomRail.rectTransform.offsetMax = Vector2.zero;

            float tabHeight = 52f;
            float tabWidth = ((float)h.ReferenceWidth - 2f * (float)h.SideMargin - 2f * pad - 30f) / 4f;
            // Manual flight leads the rail as the primary amber call to action.
            _manualFlightButton = CreateActionButton(bottom.transform, font, "ManualFlightButton", pad, 18f, tabWidth, tabHeight,
                (float)h.SmallFontSize + 1f, "MANUAL FLIGHT", out _manualFlightLabel);
            ColorBlock manualColors = _manualFlightButton.colors;
            manualColors.normalColor = _amber;
            manualColors.highlightedColor = _orange;
            manualColors.selectedColor = _amber;
            _manualFlightButton.colors = manualColors;
            _facilitiesTabButton = CreateActionButton(bottom.transform, font, "FacilitiesTabButton", pad + tabWidth + 10f, 18f, tabWidth, tabHeight,
                (float)h.SmallFontSize + 1f, "FACTORIES", out _facilitiesTabLabel);
            _zoneToggleButton = CreateActionButton(bottom.transform, font, "FlightZoneToggleButton", pad + 2f * (tabWidth + 10f), 18f, tabWidth, tabHeight,
                (float)h.SmallFontSize + 1f, "ZONE VIEW", out _zoneToggleLabel);
            _assemblyTabButton = CreateActionButton(bottom.transform, font, "AssemblyTabButton", pad + 3f * (tabWidth + 10f), 18f, tabWidth, tabHeight,
                (float)h.SmallFontSize + 1f, "ASSEMBLER", out _assemblyTabLabel);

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
            AnchorAt(recoveryStrip.rectTransform, pad, 688f, 964f, 86f);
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

            GameObject popupLayer = new GameObject("PooledYieldLayer", typeof(RectTransform));
            popupLayer.transform.SetParent(_canvasRoot.transform, false);
            _popupLayer = popupLayer.GetComponent<RectTransform>();
            _popupLayer.anchorMin = Vector2.zero; _popupLayer.anchorMax = Vector2.one; _popupLayer.offsetMin = Vector2.zero; _popupLayer.offsetMax = Vector2.zero;
            _popups = new ObjectPool<PooledPopupView>(rules.Pools.PopupCount, () => CreatePopup(font), null, PooledPopupView.Hide);
            _celebrationSlots = new MilestoneCelebrationSlot[milestone.CelebrationQueueCapacity];
            for (int i = 0; i < _celebrationSlots.Length; i++) { _celebrationSlots[i] = new MilestoneCelebrationSlot(); }
            _celebrations = new MilestoneCelebrationQueue<MilestoneCelebrationSlot>(milestone.CelebrationQueueCapacity);
            _celebrationBanner = CreateCelebrationBanner(font, milestoneTop + (float)milestone.PanelHeight + (float)milestone.PanelGap);
            CreateOfflineModal(font, out _offlineModal, out _offlineDurationValue, out _offlineBaseValue, out _offlineRewardedValue,
                out _offlineStatus, out _offlineDirectButton, out _offlineRewardedButton, out _offlineDirectLabel, out _offlineRewardedLabel);
            _vabLine = new FixedTextBuffer(48);
            _padLine = new FixedTextBuffer(48);
            _recoveryLine = new FixedTextBuffer(48);
            _facilitySummaryLine = new FixedTextBuffer(128);
            _offlineLine = new FixedTextBuffer(128);
            _zoneLine = new FixedTextBuffer(32);
            _vabLine.Append("VAB   ");
            _padLine.Append("PAD   ");
            _recoveryLine.Append("RECOVERY   ");
            SetDrawerPage(true);
        }

        public TelemetryViewModel Telemetry { get { return _telemetry; } }

        public void Bind(PipelineOrchestrator orchestrator)
        {
            _boundOrchestrator = orchestrator ?? throw new ArgumentNullException(nameof(orchestrator));
            _facilitiesTabButton.onClick.AddListener(ShowFacilitiesPage);
            _assemblyTabButton.onClick.AddListener(ShowAssemblyPage);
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
            UpdatePopups(safeDelta);
            UpdateCelebrations(safeDelta);
            RefreshOfflineModal();
            RefreshZoneControl();
            RefreshRecoveryControl(orchestrator);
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
            popup.Label.text = text;
            popup.Root.SetActive(true);
        }

        /// <summary>Presents an event payout without formatting a temporary currency string.</summary>
        public void SpawnCurrencyPopup(Vector3 worldPosition, string prefix, BigDouble amount, PopupTone tone)
        {
            PooledPopupView popup = AcquirePopup(worldPosition, tone);
            if (popup == null) { return; }
            popup.WriteCurrency(prefix, amount);
            popup.Root.SetActive(true);
        }

        public void SpawnStageCurrencyPopup(Vector3 worldPosition, string stageId, BigDouble amount)
        {
            PooledPopupView popup = AcquirePopup(worldPosition, PopupTone.Yield);
            if (popup == null) { return; }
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
            popup.Age = 0f;
            popup.Duration = (float)_rules.Timing.PopupDurationSec;
            popup.Rise = (float)_rules.Timing.PopupRise;
            popup.StartAnchoredPosition = local;
            popup.Rect.anchoredPosition = local;
            popup.Label.color = ToneColor(tone);
        }

        public void Dispose()
        {
            if (_boundOrchestrator != null)
            {
                _facilitiesTabButton.onClick.RemoveListener(ShowFacilitiesPage);
                _assemblyTabButton.onClick.RemoveListener(ShowAssemblyPage);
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
            OfflineEarningsTelemetry.WriteBaseAmount(ref _offlineLine, offer.BaseCash);
            _offlineBaseValue.SetCharArray(_offlineLine.Raw, 0, _offlineLine.Length);
            OfflineEarningsTelemetry.WriteRewardedAmount(ref _offlineLine, offer.RewardedMultiplier, offer.RewardedCash);
            _offlineRewardedValue.SetCharArray(_offlineLine.Raw, 0, _offlineLine.Length);
            OfflineEarningsTelemetry.WriteDirectButton(ref _offlineLine, _saveManager.OfflineBaseIncomeShare, offer.BaseCash);
            _offlineDirectLabel.SetCharArray(_offlineLine.Raw, 0, _offlineLine.Length);
            OfflineEarningsTelemetry.WriteRewardedButton(ref _offlineLine, offer.RewardedMultiplier, offer.RewardedCash);
            _offlineRewardedLabel.SetCharArray(_offlineLine.Raw, 0, _offlineLine.Length);
            _offlineStatus.text = OfflineEarningsTelemetry.StatusLabel(state);
            _offlineStatus.color = state == OfflineRewardState.Loading ? _cyan : (state == OfflineRewardState.Declined || state == OfflineRewardState.PlatformError ? _orange : _amber);
            bool interactable = state != OfflineRewardState.Loading && !_saveManager.IsRewardedRequestPending;
            _offlineDirectButton.interactable = interactable;
            _offlineRewardedButton.interactable = interactable;
        }

        private void ShowFacilitiesPage() { SetDrawerPage(true); _forceRefresh = true; }
        private void ShowAssemblyPage() { SetDrawerPage(false); _forceRefresh = true; }

        private void SetDrawerPage(bool facilities)
        {
            _showingFacilities = facilities;
            if (_facilitiesPage != null) { _facilitiesPage.SetActive(facilities); }
            if (_assemblyPage != null) { _assemblyPage.SetActive(!facilities); }
            StyleTab(_facilitiesTabButton, _facilitiesTabLabel, facilities);
            StyleTab(_assemblyTabButton, _assemblyTabLabel, !facilities);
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
                _moduleButtons[i].interactable = !atMax && cash >= cost;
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
                if (popup.Age >= popup.Duration)
                {
                    _popups.Release(popup);
                    continue;
                }
                float normalized = popup.Age / popup.Duration;
                float eased = 1f - (1f - normalized) * (1f - normalized);
                popup.Rect.anchoredPosition = popup.StartAnchoredPosition + new Vector2(0f, popup.Rise * eased);
            }
        }

        private PooledPopupView CreatePopup(TMP_FontAsset font)
        {
            GameObject root = new GameObject("YieldFloat", typeof(RectTransform));
            root.transform.SetParent(_popupLayer, false);
            RectTransform rect = root.GetComponent<RectTransform>();
            rect.anchorMin = new Vector2(0.5f, 0.5f); rect.anchorMax = new Vector2(0.5f, 0.5f); rect.pivot = new Vector2(0.5f, 0.5f);
            rect.sizeDelta = new Vector2((float)_rules.Hud.ReferenceWidth - 2f * (float)_rules.Hud.SideMargin, (float)_rules.Hud.ValueFontSize * 1.5f);
            TextMeshProUGUI label = MakeText(root.transform, "Text", font, (float)_rules.Hud.ValueFontSize, _amber, TextAlignmentOptions.Center, "");
            label.fontStyle = FontStyles.Bold;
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

            baseValue = MakeText(panel.transform, "OfflineBaseValue", font, (float)h.ValueFontSize - 4f, _amber,
                TextAlignmentOptions.Center, "BASE EARNINGS   $0.00");
            baseValue.fontStyle = FontStyles.Bold;
            AnchorAt(baseValue.rectTransform, 32f, 218f, 896f, 58f);
            rewardedValue = MakeText(panel.transform, "OfflineRewardedValue", font, (float)h.ValueFontSize - 4f, _green,
                TextAlignmentOptions.Center, "FULL PRODUCTION  //  x2.00   $0.00");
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
                (float)h.ButtonFontSize, "CLAIM DIRECT", out directLabel);
            rewardedButton = CreateActionButton(panel.transform, font, "OfflineRewardedClaimButton", 32f, 570f, 896f, 76f,
                (float)h.ButtonFontSize, "WATCH AD x2", out rewardedLabel);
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
            Anchor(captionText.rectTransform, 0f, 0f, 1f, 1f, pad, 0f, (float)h.ButtonWidth + pad * 2f, 0f);
            Image buttonImage = MakePanel(row.transform, name + "Button", _palette.HudButton);
            buttonImage.raycastTarget = true;
            RectTransform br = buttonImage.rectTransform;
            br.anchorMin = new Vector2(1f, 0.5f); br.anchorMax = new Vector2(1f, 0.5f); br.pivot = new Vector2(1f, 0.5f);
            br.anchoredPosition = new Vector2(-pad * 0.5f, 0f); br.sizeDelta = new Vector2((float)h.ButtonWidth, height - 12f);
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
                case PopupTone.Yield: return _amber;
                case PopupTone.Recovered: return _green;
                case PopupTone.Salvage: return _orange;
                case PopupTone.Alert: return _red;
                default: return _cyan;
            }
        }

        private static RectTransform CreatePage(Transform parent, string name)
        {
            GameObject go = new GameObject(name, typeof(RectTransform));
            go.transform.SetParent(parent, false);
            RectTransform rect = go.GetComponent<RectTransform>();
            rect.anchorMin = Vector2.zero; rect.anchorMax = Vector2.one; rect.offsetMin = Vector2.zero; rect.offsetMax = Vector2.zero;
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
