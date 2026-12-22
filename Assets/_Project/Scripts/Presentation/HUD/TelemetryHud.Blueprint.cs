using System;
using System.Collections.Generic;
using Starbase.Simulation.Starport;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Presentation.Audio;
using Starbase.Presentation.Views;
using Starbase.Presentation.Telemetry;
using Starbase.Simulation.Contracts;
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Crew;
using Starbase.Simulation.Station;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

namespace Starbase.Presentation.HUD
{
    /// <summary>Chinese Blueprint console. The legacy HUD remains the simulation adapter; this partial owns every visible pixel.</summary>
    public sealed partial class TelemetryHud
    {
        private const int BpHome = 0, BpBay = 1, BpOrbit = 2, BpMission = 3, BpShop = 4;
        private static readonly Color BpInk = new Color(0.918f, 0.957f, 1f, 1f);
        private static readonly Color BpMuted = new Color(0.49f, 0.65f, 0.76f, 1f);
        private static readonly Color BpCyan = new Color(0.36f, 0.88f, 1f, 1f);
        private static readonly Color BpGold = new Color(0.91f, 0.72f, 0.294f, 1f);
        private static readonly Color BpGoldHot = new Color(1f, 0.85f, 0.50f, 1f);
        private static readonly Color BpGreen = new Color(0.45f, 0.85f, 0.545f, 1f);
        private static readonly Color BpOrange = new Color(1f, 0.72f, 0.42f, 1f);
        private static readonly Color BpRed = new Color(1f, 0.42f, 0.42f, 1f);
        private static readonly Color BpNight = new Color(0.024f, 0.047f, 0.086f, 0.975f);
        private static readonly Color BpSoft = new Color(0.055f, 0.11f, 0.18f, 0.94f);
        private static readonly Color BpEdge = new Color(0.13f, 0.29f, 0.40f, 0.92f);

        private TMP_FontAsset _bpFont;
        private StarbaseAudioEngine _audio;
        /// <summary>Connects terminal feedback to the runtime synthesizer. Keeps the HUD usable without an audio device.</summary>
        public void BindAudio(StarbaseAudioEngine audio) { _audio = audio; }
        private void BpClick() { BpClick(Starbase.Platform.HapticStyle.Light); }
        private void BpClick(Starbase.Platform.HapticStyle style)
        {
            if (_audio != null) { _audio.PlayClick(); }
            if (_saveManager != null) { _saveManager.Vibrate(style); }
        }
        private GameObject _bpCanvasRoot;
        private RectTransform _bpHeader;
        private RectTransform _bpDeck;
        private RectTransform _bpNav;
        private RectTransform[] _bpPages;
        private TextMeshProUGUI _bpFundsValue, _bpScienceValue, _bpRepValue, _bpOrbitClock;
        private TextMeshProUGUI _bpDeckTitle, _bpDeckSubtitle, _bpDeckCode;
        private TextMeshProUGUI _bpBuildEyebrow;
        private Image _bpDeckAccent;
        private readonly Button[] _bpNavButtons = new Button[5];
        private readonly Image[] _bpNavIcons = new Image[5];
        private readonly TextMeshProUGUI[] _bpNavLabels = new TextMeshProUGUI[5];
        private int _bpTab = -1;
        private int _bpHangarMode;
        private float _bpRefreshTimer;
        private bool _bpDirty;
        private bool _bpChromeRequested = true;
        private int _bpLastFundsCents, _bpLastScienceTenths, _bpLastRepTenths;
        private string _bpLastSignature = "";

        // Home / launch operations.
        private TextMeshProUGUI _bpHomeRocket, _bpHomeRocketMeta, _bpHomeHeight, _bpHomeReliability, _bpHomeIncome;
        private TextMeshProUGUI _bpHomeLaunchLabel, _bpHomeLaunchHint, _bpHomeStationState, _bpHomeRecoveryState, _bpHomeTaskState;
        private TextMeshProUGUI _bpMilestoneTitle, _bpMilestoneValue, _bpMilestonePct;
        private Image _bpMilestoneBar, _bpHomeStationIcon, _bpHomeRecoveryIcon, _bpHomeTaskIcon, _bpCtaIcon;
        private Button _bpCtaButton, _bpStationShortcut, _bpRecoveryShortcut, _bpTaskShortcut;
        private Button _bpBuildButton, _bpAssistButton, _bpQuickUpgradeButton;
        private TextMeshProUGUI _bpBuildLabel, _bpBuildStage, _bpBuildNext, _bpBuildCost, _bpBuildHint, _bpBuildPct;
        private Image _bpBuildBarFill;

        // Hangar: five launch platforms, five module rows, nine factory upgrades.
        private readonly Button[] _bpHullTabs = new Button[5];
        private readonly Image[] _bpHullTabBg = new Image[5];
        private readonly TextMeshProUGUI[] _bpHullTabLabels = new TextMeshProUGUI[5];
        private TextMeshProUGUI _bpHangarName, _bpHangarMeta, _bpHangarStats, _bpHangarSummary;
        private readonly TextMeshProUGUI[] _bpModuleNames = new TextMeshProUGUI[5];
        private readonly TextMeshProUGUI[] _bpModuleLevels = new TextMeshProUGUI[5];
        private readonly TextMeshProUGUI[] _bpModuleEffects = new TextMeshProUGUI[5];
        private readonly TextMeshProUGUI[] _bpModuleCosts = new TextMeshProUGUI[5];
        private readonly Button[] _bpModuleActionButtons = new Button[5];
        private readonly Image[] _bpModuleActionBg = new Image[5];
        private RectTransform _bpHangarRocketView, _bpHangarFactoryView;
        private Button _bpHangarModeRocket, _bpHangarModeFactory;
        private Image _bpHangarModeRocketBg, _bpHangarModeFactoryBg;
        private readonly TextMeshProUGUI[] _bpFactoryNames = new TextMeshProUGUI[3];
        private readonly TextMeshProUGUI[] _bpFactoryLevels = new TextMeshProUGUI[3];
        private readonly Button[] _bpFactoryButtons = new Button[9];
        private readonly Image[] _bpFactoryButtonBg = new Image[9];
        private readonly TextMeshProUGUI[] _bpFactoryButtonLabels = new TextMeshProUGUI[9];

        // Orbital station programme and crew roster.
        private TextMeshProUGUI _bpStationSummary, _bpStationRate, _bpStationCrew, _bpStationNote;
        private readonly TextMeshProUGUI[] _bpStationModuleNames = new TextMeshProUGUI[4];
        private readonly TextMeshProUGUI[] _bpStationModuleStates = new TextMeshProUGUI[4];
        private readonly TextMeshProUGUI[] _bpStationModuleButtons = new TextMeshProUGUI[4];
        private readonly Button[] _bpStationActionButtons = new Button[4];
        private readonly Image[] _bpStationActionBg = new Image[4];
        private readonly Image[] _bpStationStatusDots = new Image[4];
        private Button _bpStationCrewButton;
        private TextMeshProUGUI _bpStationCrewButtonLabel;

        // Mission board and crew programme.
        private int _bpMissionMode;
        private Button _bpMissionModeContracts, _bpMissionModeCrew;
        private Image _bpMissionModeContractsBg, _bpMissionModeCrewBg;
        private RectTransform _bpContractView, _bpCrewView;
        private readonly TextMeshProUGUI[] _bpContractNames = new TextMeshProUGUI[3];
        private readonly TextMeshProUGUI[] _bpContractMeta = new TextMeshProUGUI[3];
        private readonly TextMeshProUGUI[] _bpContractRewards = new TextMeshProUGUI[3];
        private readonly TextMeshProUGUI[] _bpContractButtons = new TextMeshProUGUI[3];
        private readonly Button[] _bpContractActionButtons = new Button[3];
        private readonly Image[] _bpContractActionBg = new Image[3];
        private readonly Image[] _bpContractProgress = new Image[3];
        private TextMeshProUGUI _bpContractSummary, _bpContractRefreshLabel, _bpContractEmpty;
        private Button _bpContractRefreshButton;
        private readonly TextMeshProUGUI[] _bpCrewNames = new TextMeshProUGUI[4];
        private readonly TextMeshProUGUI[] _bpCrewRoles = new TextMeshProUGUI[4];
        private readonly TextMeshProUGUI[] _bpCrewStates = new TextMeshProUGUI[4];
        private readonly TextMeshProUGUI[] _bpCrewPrimaryLabels = new TextMeshProUGUI[4];
        private readonly TextMeshProUGUI[] _bpCrewAssignLabels = new TextMeshProUGUI[4];
        private readonly Button[] _bpCrewPrimaryButtons = new Button[4];
        private readonly Button[] _bpCrewAssignButtons = new Button[4];
        private readonly Image[] _bpCrewPrimaryBg = new Image[4];
        private readonly Image[] _bpCrewAssignBg = new Image[4];
        private TextMeshProUGUI _bpCrewSummary, _bpCrewCertLabel;
        private Button _bpCrewCertButton;
        private Image _bpCrewCertBg;

        // Voluntary reward / settings.
        private TextMeshProUGUI _bpOverclockStatus, _bpHapticsLabel, _bpShopOfflineStatus, _bpShopContractStatus, _bpShopFlightStatus;
        private Button _bpShopOverclockButton, _bpShopHapticsButton;
        private TextMeshProUGUI _bpShopOverclockLabel, _bpShopHapticsButtonLabel;
        private GameObject _bpSettingsOverlay;
        private TextMeshProUGUI _bpSettingsAge, _bpSettingsHaptics;
        private Button _bpSettingsClose, _bpSettingsHapticsButton;

        private static readonly string[] BpHangarShortNames = { "探空者", "猎隼", "重型猎隼", "星港重箭", "深空方舟" };
        private static readonly string[] BpModuleNames = { "引擎", "贮箱", "整流罩", "气动舵面", "航电" };

        private void InitializeBlueprintUi(TMP_FontAsset font)
        {
            _bpFont = font;
            // Keep the authored legacy hierarchy alive for save/monetization wiring, but stop drawing its English chrome.
            _canvas.sortingOrder = 51;
            for (int i = 0; i < _canvasRoot.transform.childCount; i++)
            {
                Transform child = _canvasRoot.transform.GetChild(i);
                if (child == _popupLayer.transform) { continue; }
                CanvasGroup group = child.GetComponent<CanvasGroup>();
                if (group == null) { group = child.gameObject.AddComponent<CanvasGroup>(); }
                group.alpha = 0f; group.interactable = false; group.blocksRaycasts = false;
            }
            _bpCanvasRoot = new GameObject("BlueprintChineseCanvas", typeof(RectTransform), typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            _bpCanvasRoot.transform.SetParent(_canvasRoot.transform.parent, false);
            Canvas canvas = _bpCanvasRoot.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay; canvas.overrideSorting = true; canvas.sortingOrder = 20;
            CanvasScaler scaler = _bpCanvasRoot.GetComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2((float)_rules.Hud.ReferenceWidth, (float)_rules.Hud.ReferenceHeight);
            scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.Expand; scaler.matchWidthOrHeight = 0.5f;
            BpBuildHeader();
            _bpDeck = BpBottomRect(_bpCanvasRoot.transform, "TelemetryConsoleDeck", 36f, 150f, 1008f, 640f);
            Image deckBg = BpImage(_bpDeck, "DeckSurface", "ui_card_plain", Color.white, true);
            deckBg.color = new Color(0.90f, 0.96f, 1f, 0.985f);
            _bpDeckAccent = BpImageTop(_bpDeck, "DeckAccent", 32f, 0f, 944f, 3f, null, BpCyan);
            _bpDeckTitle = BpTextTop(_bpDeck, "DeckTitle", 32f, 21f, 560f, 54f, 38f, BpInk, FontStyles.Bold, TextAlignmentOptions.Left, "星港指挥中心");
            _bpDeckSubtitle = BpTextTop(_bpDeck, "DeckSubtitle", 34f, 70f, 620f, 30f, 20f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, "星港运营总览  ·  实时遥测");
            _bpDeckCode = BpTextTop(_bpDeck, "DeckCode", 702f, 50f, 278f, 30f, 19f, BpGold, FontStyles.Normal, TextAlignmentOptions.Right, "星港终端  ·  在线");
            _bpPages = new RectTransform[5];
            _bpPages[BpHome] = BpPage("HomePage");
            _bpPages[BpBay] = BpPage("HangarPage");
            _bpPages[BpOrbit] = BpPage("OrbitPage");
            _bpPages[BpMission] = BpPage("MissionPage");
            _bpPages[BpShop] = BpPage("SupplyPage");
            BpBuildHome(_bpPages[BpHome]);
            BpBuildHangar(_bpPages[BpBay]);
            BpBuildOrbit(_bpPages[BpOrbit]);
            BpBuildMission(_bpPages[BpMission]);
            BpBuildSupply(_bpPages[BpShop]);
            BpBuildNavigation();
            BpBuildSettingsOverlay();
            BpSelectTab(BpHome, true);
            BpSetChromeVisible(true);
            TextMeshProUGUI[] initialLabels = _bpCanvasRoot.GetComponentsInChildren<TextMeshProUGUI>(true);
            for (int i = 0; i < initialLabels.Length; i++) { initialLabels[i].ForceMeshUpdate(true, true); }
            // Payout callouts are owned by the legacy pool but must draw above the new console. Reparenting
            // into this canvas keeps the existing canvas-space conversion and gives deterministic sibling order.
            if (_popupLayer != null)
            {
                _popupLayer.SetParent(_bpCanvasRoot.transform, false);
                _popupLayer.anchorMin = Vector2.zero; _popupLayer.anchorMax = Vector2.one;
                _popupLayer.offsetMin = Vector2.zero; _popupLayer.offsetMax = Vector2.zero;
                _popupLayer.SetAsLastSibling();
            }
        }


        private bool BpChromeWanted()
        {
            return _bpChromeRequested && (_zoneDirector == null || _zoneDirector.IsBaseStageVisible);
        }

        private RectTransform BpPage(string name)
        {
            RectTransform rt = BpStretchRect(_bpDeck, name, 0f, 0f, 0f, 0f);
            rt.gameObject.SetActive(false);
            return rt;
        }

        private void BpBuildHeader()
        {
            _bpHeader = BpTopRect(_bpCanvasRoot.transform, "CommandHeader", 0f, 0f, 1080f, 234f);
            Image fill = BpImage(_bpHeader, "HeaderFill", null, BpNight, true);
            fill.color = new Color(0.024f, 0.05f, 0.09f, 0.965f);
            // Faint blueprint drafting bands behind the identity block.
            BpImageTop(_bpHeader, "DraftLineA", 0f, 0f, 1080f, 2f, null, new Color(0.25f, 0.68f, 0.9f, 0.55f));
            BpImageTop(_bpHeader, "DraftLineB", 0f, 232f, 1080f, 2f, null, new Color(0.36f, 0.88f, 1f, 0.38f));
            Image rail = BpImageTop(_bpHeader, "IdentityRail", 36f, 25f, 4f, 56f, null, BpGold);
            rail.color = BpGold;
            TextMeshProUGUI overline = BpTextTop(_bpHeader, "Overline", 54f, 20f, 580f, 28f, 20f, BpGold, FontStyles.Normal, TextAlignmentOptions.Left, "航天发射  ·  轨道建造  ·  深空探索");
            overline.characterSpacing = 3f;
            TextMeshProUGUI wordmark = BpTextTop(_bpHeader, "Wordmark", 52f, 46f, 276f, 56f, 46f, BpGoldHot, FontStyles.Bold, TextAlignmentOptions.Left, "STARBASE");
            wordmark.characterSpacing = 5f; wordmark.enableVertexGradient = true;
            wordmark.colorGradient = new VertexGradient(new Color(1f, 0.91f, 0.66f), new Color(1f, 0.91f, 0.66f), new Color(0.76f, 0.53f, 0.20f), new Color(0.76f, 0.53f, 0.20f));
            BpImageTop(_bpHeader, "TitleDivider", 320f, 54f, 2f, 36f, null, new Color(0.45f, 0.61f, 0.75f, 0.65f));
            BpTextTop(_bpHeader, "ChineseTitle", 338f, 48f, 430f, 52f, 38f, BpInk, FontStyles.Bold, TextAlignmentOptions.Left, "星港轨道计划");
            // Advisory age pill, top right, with the settings entry beside it.
            Image agePill = BpImageTop(_bpHeader, "AgePill", 794f, 25f, 180f, 42f, "ui_pill", Color.white);
            BpText(agePill.transform, "AgeText", "适龄提示 12+", 20f, BpGoldHot, FontStyles.Bold, TextAlignmentOptions.Center);
            Button gear = BpIconButton(_bpHeader, "SettingsGear", "icon_settings", 976f, 18f, 66f, 66f, BpGoldHot, "ui_circle", new Color(0.08f, 0.14f, 0.22f, 1f));
            gear.onClick.AddListener(BpOpenSettings);
            _bpFundsValue = BpMetricCard(_bpHeader, 36f, 124f, 315f, 92f, "icon_cash", BpGold, "资金", out _bpFundsValue);
            _bpScienceValue = BpMetricCard(_bpHeader, 363f, 124f, 315f, 92f, "icon_science", BpCyan, "科研", out _bpScienceValue);
            _bpRepValue = BpMetricCard(_bpHeader, 690f, 124f, 354f, 92f, "icon_orbit", BpGoldHot, "声誉", out _bpRepValue);
        }

        /// <summary>Creates a translucent instrument card: icon wafer, small caption and a large tabular value.</summary>
        private TextMeshProUGUI BpMetricCard(Transform parent, float left, float top, float width, float height, string icon, Color accent, string caption, out TextMeshProUGUI value)
        {
            RectTransform card = BpTopRect(parent, caption + "Card", left, top, width, height);
            Image bg = BpImage(card, "Surface", "ui_card_plain", Color.white, true);
            bg.color = new Color(0.86f, 0.94f, 1f, 1f);
            Image wafer = BpImageTop(card, "IconWafer", 14f, 17f, 58f, 58f, "ui_circle", new Color(accent.r * 0.19f, accent.g * 0.24f, accent.b * 0.28f, 0.98f));
            Image glyph = BpImageTop(wafer.transform, "Glyph", 11f, 11f, 36f, 36f, icon, accent);
            BpTextTop(card, "Caption", 86f, 12f, 180f, 28f, 21f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, caption);
            value = BpTextTop(card, "Value", 86f, 34f, width - 98f, 48f, 39f, BpInk, FontStyles.Bold, TextAlignmentOptions.Left, "—");
            value.enableAutoSizing = true; value.fontSizeMin = 26f; value.fontSizeMax = 39f;
            return value;
        }

        private void BpBuildNavigation()
        {
            _bpNav = BpBottomRect(_bpCanvasRoot.transform, "BottomNavigation", 36f, 24f, 1008f, 112f);
            Image fill = BpImage(_bpNav, "NavSurface", "ui_card_plain", new Color(0.87f, 0.94f, 1f, 1f), true);
            fill.color = new Color(0.82f, 0.9f, 1f, 1f);
            BpImageTop(_bpNav, "NavHairline", 34f, 0f, 940f, 2f, null, new Color(0.28f, 0.65f, 0.86f, 0.55f));
            string[] labels = { "星港首页", "机库", "任务", "轨道站", "补给" };
            string[] icons = { "icon_terminal", "icon_wrench", "icon_flask", "icon_orbit", "icon_gift" };
            float navW = 190f, gap = 8f;
            int[] navTargets = { BpHome, BpBay, BpMission, BpOrbit, BpShop };
            for (int i = 0; i < 5; i++)
            {
                int index = navTargets[i];
                RectTransform item = BpTopRect(_bpNav, "Nav" + labels[i], 26f + i * (navW + gap), 10f, navW, 92f);
                Image bg = BpImage(item, "Background", null, new Color(0f, 0f, 0f, 0f), true);
                _bpNavButtons[i] = bg.gameObject.AddComponent<Button>(); _bpNavButtons[i].targetGraphic = bg; bg.raycastTarget = true;
                _bpNavButtons[i].onClick.AddListener(delegate { BpSelectTab(index, false); });
                ColorBlock cb = _bpNavButtons[i].colors; cb.normalColor = Color.white; cb.highlightedColor = new Color(0.8f, 0.92f, 1f, 0.22f); cb.pressedColor = new Color(0.5f, 0.8f, 1f, 0.3f); cb.selectedColor = Color.white; cb.fadeDuration = 0.06f; cb.colorMultiplier = 1f; _bpNavButtons[i].colors = cb;
                _bpNavIcons[i] = BpImageTop(item, "Icon", 74f, 9f, 42f, 42f, icons[i], BpMuted);
                _bpNavLabels[i] = BpTextTop(item, "Label", 0f, 57f, navW, 32f, 23f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Center, labels[i]);
            }
        }

        private void BpSelectTab(int tab, bool force)
        {
            if (tab < 0 || tab >= _bpPages.Length) { return; }
            if (!force && _bpTab == tab) { return; }
            if (!force) { BpClick(); }
            _bpTab = tab; _bpDirty = true; _bpRefreshTimer = 99f;
            for (int i = 0; i < _bpPages.Length; i++) { _bpPages[i].gameObject.SetActive(i == tab); }
            string[] titles = { "星港指挥中心", "机库工坊", "轨道站工程", "任务与乘员中心", "星港补给站" };
            string[] subs = { "运营总览  ·  实时遥测", "装备整备  ·  平台与模块", "深空探索  ·  在轨基础设施", "乘员调度  ·  商业合同", "自愿激励  ·  星港补给" };
            string[] codes = { "一号席位  ·  实时遥测", "二号机库  ·  装备整备", "轨道资产  ·  在轨管理", "任务调度  ·  乘员在岗", "补给中心  ·  自愿选择" };
            _bpDeckTitle.text = titles[tab]; _bpDeckSubtitle.text = subs[tab]; _bpDeckCode.text = codes[tab];
            // Hangar and mission sub-tabs occupy the upper-right corner; keep that strip free of duplicate chrome.
            _bpDeckCode.enabled = tab == BpHome || tab == BpOrbit || tab == BpShop;
            _bpDeckTitle.ForceMeshUpdate(true, true); _bpDeckSubtitle.ForceMeshUpdate(true, true); _bpDeckCode.ForceMeshUpdate(true, true);
            Color accent = tab == BpHome ? BpCyan : tab == BpBay ? BpGold : tab == BpOrbit ? BpCyan : tab == BpMission ? BpGreen : BpOrange;
            _bpDeckAccent.color = accent; _bpDeckCode.color = accent;
            int[] navTargets = { BpHome, BpBay, BpMission, BpOrbit, BpShop };
            for (int i = 0; i < _bpNavButtons.Length; i++)
            {
                bool on = navTargets[i] == tab; int index = navTargets[i];
                _bpNavIcons[i].color = on ? (index == BpBay ? BpGoldHot : index == BpShop ? BpOrange : BpGreen) : BpMuted;
                _bpNavLabels[i].color = on ? BpInk : BpMuted;
                _bpNavLabels[i].fontStyle = on ? FontStyles.Bold : FontStyles.Normal;
                Image bg = _bpNavButtons[i].targetGraphic as Image;
                if (bg != null) { bg.color = on ? new Color(0.12f, 0.29f, 0.38f, 0.95f) : new Color(0f, 0f, 0f, 0f); }
            }
            if (tab == BpBay) { BpSetHangarMode(_bpHangarMode); }
            if (tab == BpMission) { BpSetMissionMode(_bpMissionMode); }
            BpRefreshBlueprint();
        }

        // ---------------- Geometry / skin factories ----------------
        private RectTransform BpTopRect(Transform parent, string name, float left, float top, float width, float height)
        {
            GameObject go = new GameObject(name, typeof(RectTransform)); RectTransform rt = (RectTransform)go.transform;
            rt.SetParent(parent, false); rt.anchorMin = new Vector2(0f, 1f); rt.anchorMax = new Vector2(0f, 1f); rt.pivot = new Vector2(0f, 1f);
            rt.anchoredPosition = new Vector2(left, -top); rt.sizeDelta = new Vector2(width, height); return rt;
        }
        private RectTransform BpBottomRect(Transform parent, string name, float left, float bottom, float width, float height)
        {
            GameObject go = new GameObject(name, typeof(RectTransform)); RectTransform rt = (RectTransform)go.transform;
            rt.SetParent(parent, false); rt.anchorMin = new Vector2(0f, 0f); rt.anchorMax = new Vector2(0f, 0f); rt.pivot = new Vector2(0f, 0f);
            rt.anchoredPosition = new Vector2(left, bottom); rt.sizeDelta = new Vector2(width, height); return rt;
        }
        private RectTransform BpStretchRect(Transform parent, string name, float left, float bottom, float right, float top)
        {
            GameObject go = new GameObject(name, typeof(RectTransform)); RectTransform rt = (RectTransform)go.transform;
            rt.SetParent(parent, false); rt.anchorMin = Vector2.zero; rt.anchorMax = Vector2.one; rt.offsetMin = new Vector2(left, bottom); rt.offsetMax = new Vector2(-right, -top); return rt;
        }
        private Sprite BpSprite(string name)
        {
            if (string.IsNullOrEmpty(name)) { return null; }
            Sprite[] all = Resources.LoadAll<Sprite>("UI/StarbaseUiAtlas");
            for (int i = 0; i < all.Length; i++) { if (all[i].name == name) { return all[i]; } }
            return null;
        }
        private Image BpImage(Transform parent, string name, string sprite, Color tint, bool stretch)
        {
            RectTransform rt = stretch ? BpStretchRect(parent, name, 0f, 0f, 0f, 0f) : BpTopRect(parent, name, 0f, 0f, 10f, 10f);
            Image image = rt.gameObject.AddComponent<Image>(); image.sprite = BpSprite(sprite); image.color = tint; image.raycastTarget = false;
            if (image.sprite != null && image.sprite.border.sqrMagnitude > 0.1f) { image.type = Image.Type.Sliced; image.pixelsPerUnitMultiplier = 1.12f; }
            return image;
        }
        private Image BpImageTop(Transform parent, string name, float left, float top, float width, float height, string sprite, Color tint)
        {
            RectTransform rt = BpTopRect(parent, name, left, top, width, height);
            Image image = rt.gameObject.AddComponent<Image>(); image.sprite = BpSprite(sprite); image.color = tint; image.raycastTarget = false;
            if (image.sprite != null && image.sprite.border.sqrMagnitude > 0.1f) { image.type = Image.Type.Sliced; image.pixelsPerUnitMultiplier = 1.12f; }
            return image;
        }
        private TextMeshProUGUI BpText(Transform parent, string name, string value, float size, Color color, FontStyles style, TextAlignmentOptions alignment)
        {
            RectTransform rt = BpStretchRect(parent, name, 0f, 0f, 0f, 0f);
            return BpApplyText(rt, value, size, color, style, alignment);
        }
        private TextMeshProUGUI BpTextTop(Transform parent, string name, float left, float top, float width, float height, float size, Color color, FontStyles style, TextAlignmentOptions alignment, string value)
        {
            RectTransform rt = BpTopRect(parent, name, left, top, width, height);
            return BpApplyText(rt, value, size, color, style, alignment);
        }
        private TextMeshProUGUI BpApplyText(RectTransform rt, string value, float size, Color color, FontStyles style, TextAlignmentOptions alignment)
        {
            TextMeshProUGUI text = rt.gameObject.AddComponent<TextMeshProUGUI>();
            text.font = _bpFont; text.text = value; text.fontSize = size; text.color = color; text.fontStyle = style;
            text.enableAutoSizing = true; text.fontSizeMin = Mathf.Max(7f, size * 0.55f); text.fontSizeMax = size;
            text.alignment = alignment; text.enableWordWrapping = false; text.overflowMode = TextOverflowModes.Ellipsis;
            text.raycastTarget = false; text.richText = true; text.margin = Vector4.zero;
            return text;
        }
        private Button BpButton(Transform parent, string name, string label, string sprite, float left, float top, float width, float height, float fontSize, Color textColor, UnityEngine.Events.UnityAction action, out TextMeshProUGUI caption)
        {
            RectTransform rt = BpTopRect(parent, name, left, top, width, height);
            Image bg = rt.gameObject.AddComponent<Image>(); bg.sprite = BpSprite(sprite); bg.type = bg.sprite != null && bg.sprite.border.sqrMagnitude > 0.1f ? Image.Type.Sliced : Image.Type.Simple; bg.pixelsPerUnitMultiplier = 1.12f; bg.raycastTarget = true;
            bg.color = Color.white;
            Button button = rt.gameObject.AddComponent<Button>(); button.targetGraphic = bg; button.transition = Selectable.Transition.ColorTint;
            ColorBlock cb = button.colors; cb.normalColor = Color.white; cb.highlightedColor = new Color(0.85f, 0.94f, 1f, 1f); cb.pressedColor = new Color(0.62f, 0.72f, 0.82f, 1f); cb.selectedColor = Color.white; cb.disabledColor = new Color(0.38f, 0.44f, 0.5f, 0.78f); cb.fadeDuration = 0.06f; cb.colorMultiplier = 1f; button.colors = cb;
            if (action != null) { button.onClick.AddListener(action); }
            rt.gameObject.AddComponent<BlueprintPressFeedback>();
            caption = BpText(rt, "Caption", label, fontSize, textColor, FontStyles.Bold, TextAlignmentOptions.Center);
            return button;
        }
        private Button BpIconButton(Transform parent, string name, string icon, float left, float top, float size, float iconSize, Color iconColor, string backing, Color backingTint)
        {
            RectTransform rt = BpTopRect(parent, name, left, top, size, size);
            Image bg = rt.gameObject.AddComponent<Image>(); bg.sprite = BpSprite(backing); bg.type = bg.sprite != null && bg.sprite.border.sqrMagnitude > 0.1f ? Image.Type.Sliced : Image.Type.Simple; bg.color = backingTint; bg.raycastTarget = true;
            Button button = rt.gameObject.AddComponent<Button>(); button.targetGraphic = bg;
            ColorBlock cb = button.colors; cb.normalColor = Color.white; cb.highlightedColor = new Color(0.82f, 0.93f, 1f, 1f); cb.pressedColor = new Color(0.62f, 0.72f, 0.82f, 1f); cb.selectedColor = Color.white; cb.disabledColor = new Color(0.45f, 0.5f, 0.55f, 0.8f); cb.fadeDuration = 0.06f; cb.colorMultiplier = 1f; button.colors = cb;
            float inset = (size - iconSize) * 0.5f;
            BpImageTop(rt, "Glyph", inset, inset, iconSize, iconSize, icon, iconColor);
            return button;
        }
        private static void BpSetButton(Button button, Image bg, string label, TextMeshProUGUI caption, string spriteName, Color spriteColor, bool interactable)
        {
            if (button != null) { button.interactable = interactable; }
            if (bg != null) { bg.sprite = button != null && button.gameObject != null ? null : bg.sprite; }
        }
        private void BpSkin(Button button, Image bg, string spriteName, bool interactable, Color? tint = null)
        {
            if (button != null) { button.interactable = interactable; }
            if (bg != null)
            {
                Sprite next = BpSprite(spriteName);
                if (next != null) { bg.sprite = next; bg.type = next.border.sqrMagnitude > 0.1f ? Image.Type.Sliced : Image.Type.Simple; }
                bg.color = tint ?? Color.white;
            }
        }
        private static string BpCompact(double value)
        {
            double a = Math.Abs(value);
            if (double.IsNaN(value) || double.IsInfinity(value)) { return "—"; }
            if (a >= 1e12) { return (value / 1e12).ToString("0.##") + "T"; }
            if (a >= 1e9) { return (value / 1e9).ToString("0.##") + "B"; }
            if (a >= 1e6) { return (value / 1e6).ToString("0.##") + "M"; }
            if (a >= 1e3) { return (value / 1e3).ToString("0.##") + "K"; }
            return value.ToString(a >= 100 ? "0" : "0.#");
        }
        private static string BpMoney(BigDouble amount)
        {
            FixedTextBuffer buffer = new FixedTextBuffer(40); buffer.AppendCurrency(amount); return buffer.ToString();
        }
        private static string BpClock(double seconds)
        {
            int total = Math.Max(0, (int)Math.Floor(seconds + 0.0001));
            if (seconds >= 359940.0) { return "59:59+"; }
            return (total / 60).ToString("00") + ":" + (total % 60).ToString("00");
        }

        // ---------------- Home : launch operations at a glance ----------------
        private void BpBuildHome(RectTransform page)
        {
            // The main line is the starport itself: build, fund and operate the base before flying challenges.
            RectTransform hero = BpTopRect(page, "StarportConstructionConsole", 32f, 104f, 944f, 224f);
            BpImage(hero, "Panel", "ui_card_plain", new Color(0.88f, 0.95f, 1f, 1f), true);
            BpImageTop(hero, "BlueprintHalo", 620f, -66f, 310f, 310f, "ui_circle_dashed", new Color(0.36f, 0.88f, 1f, 0.10f));
            BpImageTop(hero, "TopRail", 22f, 0f, 168f, 3f, null, BpCyan);
            BpImageTop(hero, "CornerTick", 0f, 18f, 3f, 42f, null, new Color(0.36f, 0.88f, 1f, 0.55f));
            _bpBuildEyebrow = BpTextTop(hero, "Eyebrow", 24f, 16f, 580f, 28f, 20f, BpCyan, FontStyles.Normal, TextAlignmentOptions.Left, "星港建设主线  ·  从一座发射台开始");
            _bpBuildEyebrow.characterSpacing = 1.2f;
            _bpBuildStage = BpTextTop(hero, "StageTitle", 24f, 43f, 600f, 48f, 38f, BpInk, FontStyles.Bold, TextAlignmentOptions.Left, "阶段 0 / 4  ·  基础 1 号发射台");
            _bpBuildNext = BpTextTop(hero, "NextFacility", 24f, 91f, 600f, 32f, 23f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, "下一设施：核心制造中心");
            Image track = BpImageTop(hero, "FundingTrack", 24f, 136f, 578f, 10f, "ui_bar_track", Color.white);
            _bpBuildBarFill = BpImageTop(track.transform, "FundingFill", 1f, 1f, 0f, 8f, "ui_bar_cyan", Color.white);
            _bpBuildCost = BpTextTop(hero, "FundingCost", 24f, 155f, 390f, 34f, 23f, BpGoldHot, FontStyles.Bold, TextAlignmentOptions.Left, "建造资金  $260 / $260");
            _bpBuildPct = BpTextTop(hero, "FundingPct", 420f, 155f, 182f, 34f, 23f, BpCyan, FontStyles.Bold, TextAlignmentOptions.Right, "0%");
            _bpBuildHint = BpTextTop(hero, "BuildHint", 24f, 189f, 578f, 28f, 19f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, "探空火箭自动循环发射，为你积累第一笔建设资金");
            _bpBuildButton = BpButton(hero, "BuildNextFacility", "一键建造", "ui_button_gold", 640f, 54f, 276f, 86f, 29f, new Color(0.11f, 0.075f, 0.02f, 1f), BpInvokeBuild, out _bpBuildLabel);
            _bpBuildLabel.enableAutoSizing = true; _bpBuildLabel.fontSizeMin = 21f; _bpBuildLabel.fontSizeMax = 29f;

            // Secondary entries: challenge flight is clearly labelled, while base interactions stay closest to the player's thumb.
            _bpStationShortcut = BpShortcutCard(page, "ChallengeFlightShortcut", 32f, 340f, 306f, "icon_rocket", BpGreen, "点火试飞", "挑战模式 · 冲击高度里程碑", BpInvokeManual, out _bpHomeStationState, out _bpHomeStationIcon);
            _bpRecoveryShortcut = BpShortcutCard(page, "AssistPadShortcut", 352f, 340f, 306f, "icon_settings", BpGoldHot, "加速整备", "点按发射台 · 缩短装填", BpInvokeAssist, out _bpHomeRecoveryState, out _bpHomeRecoveryIcon);
            _bpTaskShortcut = BpShortcutCard(page, "FacilityUpgradeShortcut", 672f, 340f, 304f, "icon_factory", BpCyan, "设施升级", "速度 / 收益 / 工位扩容", BpInvokeQuickUpgrade, out _bpHomeTaskState, out _bpHomeTaskIcon);
            _bpAssistButton = _bpRecoveryShortcut; _bpQuickUpgradeButton = _bpTaskShortcut;
            RectTransform progress = BpTopRect(page, "MilestoneStrip", 32f, 492f, 944f, 116f);
            BpImage(progress, "Panel", "ui_card_plain", new Color(0.88f, 0.95f, 1f, 1f), true);
            BpTextTop(progress, "TrackingCaption", 24f, 14f, 560f, 28f, 20f, BpGold, FontStyles.Normal, TextAlignmentOptions.Left, "挑战模式  ·  下一高度里程碑");
            _bpMilestoneTitle = BpTextTop(progress, "MilestoneName", 24f, 42f, 380f, 40f, 31f, BpInk, FontStyles.Bold, TextAlignmentOptions.Left, "—");
            _bpMilestoneValue = BpTextTop(progress, "MilestoneTarget", 390f, 46f, 280f, 34f, 26f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, "—");
            _bpMilestonePct = BpTextTop(progress, "MilestonePercent", 740f, 44f, 180f, 38f, 31f, BpCyan, FontStyles.Bold, TextAlignmentOptions.Right, "0%");
            Image track2 = BpImageTop(progress, "BarTrack", 24f, 86f, 896f, 10f, "ui_bar_track", Color.white);
            Image mask = BpImageTop(track2.transform, "BarMask", 0f, 0f, 896f, 10f, "ui_bar_track", new Color(1f, 1f, 1f, 0f));
            _bpMilestoneBar = BpImageTop(track2.transform, "BarFill", 1f, 1f, 0f, 8f, "ui_bar_cyan", Color.white);
        }

        private Button BpShortcutCard(Transform parent, string name, float left, float top, float width, string icon, Color accent, string title, string caption, UnityEngine.Events.UnityAction action, out TextMeshProUGUI state, out Image iconImage)
        {
            RectTransform card = BpTopRect(parent, name, left, top, width, 140f);
            Image bg = BpImage(card, "Panel", "ui_card_plain", new Color(0.88f, 0.95f, 1f, 1f), true);
            Button hit = bg.gameObject.AddComponent<Button>(); hit.targetGraphic = bg; bg.raycastTarget = true; hit.transition = Selectable.Transition.None; hit.onClick.AddListener(action);
            Image wafer = BpImageTop(card, "IconWafer", 18f, 16f, 58f, 58f, "ui_circle", new Color(accent.r * 0.18f, accent.g * 0.24f, accent.b * 0.28f, 0.98f));
            iconImage = BpImageTop(wafer.transform, "Icon", 11f, 11f, 36f, 36f, icon, accent);
            BpTextTop(card, "Title", 88f, 17f, width - 100f, 38f, 30f, BpInk, FontStyles.Bold, TextAlignmentOptions.Left, title);
            BpTextTop(card, "Caption", 88f, 52f, width - 100f, 26f, 19f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, caption);
            state = BpTextTop(card, "State", 20f, 89f, width - 40f, 34f, 24f, accent, FontStyles.Normal, TextAlignmentOptions.Left, "—");
            return hit;
        }

        private void BpQuietClick() { if (_audio != null) { _audio.PlayClick(); } }
        private void BpRequestRefresh() { _bpDirty = true; _bpRefreshTimer = 99f; }
        private void BpInvokeBuild()
        {
            PipelineOrchestrator o = _boundOrchestrator; if (o == null) { return; }
            StarportFacilityKind kind; string error;
            if (o.TryBuildNextFacility(out kind, out error)) { BpClick(Starbase.Platform.HapticStyle.Medium); }
            else { BpQuietClick(); }
            BpRequestRefresh();
        }
        private void BpInvokeAssist()
        {
            PipelineOrchestrator o = _boundOrchestrator; if (o == null) { return; }
            BpClick(Starbase.Platform.HapticStyle.Light);
            o.TryAssistLaunchPad();
            BpRequestRefresh();
        }
        private void BpInvokeQuickUpgrade()
        {
            PipelineOrchestrator o = _boundOrchestrator; if (o == null) { return; }
            StarportFacilityKind kind; FacilityUpgradeTrack track;
            if (o.Starport.IsBuilt(StarportFacilityKind.Assembly)) { kind = StarportFacilityKind.Assembly; track = FacilityUpgradeTrack.Speed; }
            else if (o.Starport.IsBuilt(StarportFacilityKind.Manufacturing)) { kind = StarportFacilityKind.Manufacturing; track = FacilityUpgradeTrack.Revenue; }
            else { kind = StarportFacilityKind.LaunchPad; track = FacilityUpgradeTrack.Speed; }
            bool ok = o.TryUpgradeStarport(kind, track);
            if (ok) { BpClick(Starbase.Platform.HapticStyle.Medium); } else { BpQuietClick(); }
            BpRequestRefresh();
        }
        private void BpInvokeManual() { BpClick(Starbase.Platform.HapticStyle.Heavy); if (_manualFlightButton != null && _manualFlightButton.interactable) { _manualFlightButton.onClick.Invoke(); } }
        private void BpInvokeRecovery() { BpClick(Starbase.Platform.HapticStyle.Heavy); if (_recoveryButton != null && _recoveryButton.interactable) { _recoveryButton.onClick.Invoke(); } }
        private void BpOpenOrbitFromHome() { BpSelectTab(BpOrbit, false); }
        private void BpOpenMissionsFromHome() { BpSelectTab(BpMission, false); }

        // ---------------- Hangar : platforms, modules and factories ----------------
        private void BpBuildHangar(RectTransform page)
        {
            _bpHangarModeRocket = BpBuildSegment(page, "RocketMode", 660f, 26f, 156f, "火箭平台", delegate { BpSetHangarMode(0); }, out _bpHangarModeRocketBg);
            _bpHangarModeFactory = BpBuildSegment(page, "FactoryMode", 824f, 26f, 162f, "工厂设施", delegate { BpSetHangarMode(1); }, out _bpHangarModeFactoryBg);
            _bpHangarRocketView = BpStretchRect(page, "RocketView", 0f, 0f, 0f, 0f); _bpHangarFactoryView = BpStretchRect(page, "FactoryView", 0f, 0f, 0f, 0f);
            float tabW = 180f, tabGap = 11f;
            for (int i = 0; i < 5; i++)
            {
                int idx = i;
                _bpHullTabs[i] = BpButton(_bpHangarRocketView, "PlatformT" + (i + 1), "T" + (i + 1) + "\n" + BpHangarShortNames[i], "ui_tab_idle", 32f + i * (tabW + tabGap), 106f, tabW, 88f, 24f, BpMuted, delegate { BpHangarSelect(idx); }, out _bpHullTabLabels[i]);
                _bpHullTabLabels[i].enableWordWrapping = true; _bpHullTabLabels[i].lineSpacing = -12f;
                _bpHullTabBg[i] = _bpHullTabs[i].targetGraphic as Image;
            }
            RectTransform detail = BpTopRect(_bpHangarRocketView, "PlatformDetail", 32f, 204f, 944f, 88f);
            BpImage(detail, "Panel", "ui_card_plain", new Color(0.88f, 0.95f, 1f, 1f), true);
            BpImageTop(detail, "RocketGlyph", 20f, 15f, 58f, 58f, "icon_rocket", BpCyan);
            _bpHangarName = BpTextTop(detail, "Name", 94f, 10f, 300f, 38f, 31f, BpInk, FontStyles.Bold, TextAlignmentOptions.Left, "—");
            _bpHangarMeta = BpTextTop(detail, "Meta", 94f, 48f, 390f, 28f, 21f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, "—");
            _bpHangarStats = BpTextTop(detail, "Stats", 468f, 14f, 452f, 30f, 23f, BpGoldHot, FontStyles.Normal, TextAlignmentOptions.Right, "—");
            _bpHangarSummary = BpTextTop(detail, "Summary", 468f, 46f, 452f, 30f, 21f, BpCyan, FontStyles.Normal, TextAlignmentOptions.Right, "—");
            for (int i = 0; i < 5; i++)
            {
                int kind = i;
                RectTransform row = BpTopRect(_bpHangarRocketView, "ModuleRow" + i, 32f, 302f + i * 61f, 944f, 55f);
                BpImage(row, "Panel", "ui_card_plain", new Color(0.84f, 0.92f, 1f, 1f), true);
                BpImageTop(row, "Wafer", 14f, 10f, 35f, 35f, "ui_circle", new Color(0.12f, 0.26f, 0.36f, 1f));
                BpTextTop(row, "Index", 14f, 15f, 35f, 26f, 18f, BpCyan, FontStyles.Bold, TextAlignmentOptions.Center, "0" + (i + 1));
                _bpModuleNames[i] = BpTextTop(row, "Name", 62f, 8f, 150f, 38f, 28f, BpInk, FontStyles.Bold, TextAlignmentOptions.Left, BpModuleNames[i]);
                _bpModuleLevels[i] = BpTextTop(row, "Level", 199f, 11f, 134f, 34f, 23f, BpGoldHot, FontStyles.Normal, TextAlignmentOptions.Left, "Lv.1");
                _bpModuleEffects[i] = BpTextTop(row, "Effect", 334f, 12f, 290f, 32f, 21f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, "—");
                _bpModuleActionButtons[i] = BpButton(row, "Upgrade", "升级", "ui_button_gold", 704f, 4f, 224f, 47f, 23f, new Color(0.11f, 0.075f, 0.02f, 1f), delegate { BpInvokeModule(kind); }, out _bpModuleCosts[i]);
                _bpModuleActionBg[i] = _bpModuleActionButtons[i].targetGraphic as Image;
                _bpModuleCosts[i].enableAutoSizing = true; _bpModuleCosts[i].fontSizeMin = 17f; _bpModuleCosts[i].fontSizeMax = 23f;
            }
            // Factory upgrade view: three bays, each with speed / yield / capacity tracks.
            for (int f = 0; f < 3; f++)
            {
                RectTransform card = BpTopRect(_bpHangarFactoryView, "FactoryBay" + f, 32f, 106f + f * 170f, 944f, 160f);
                BpImage(card, "Panel", "ui_card_plain", new Color(0.88f, 0.95f, 1f, 1f), true);
                Color fc = f == 0 ? BpGoldHot : f == 1 ? BpCyan : new Color(0.65f, 0.62f, 1f, 1f);
                BpImageTop(card, "Accent", 0f, 18f, 3f, 38f, null, fc);
                BpImageTop(card, "Glyph", 20f, 16f, 38f, 38f, f == 0 ? "icon_wrench" : f == 1 ? "icon_rocket" : "icon_recovery", fc);
                _bpFactoryNames[f] = BpTextTop(card, "Name", 68f, 13f, 380f, 38f, 30f, BpInk, FontStyles.Bold, TextAlignmentOptions.Left, "—");
                _bpFactoryLevels[f] = BpTextTop(card, "Level", 540f, 18f, 380f, 30f, 22f, fc, FontStyles.Normal, TextAlignmentOptions.Right, "—");
                for (int t = 0; t < 3; t++)
                {
                    int slot = f * 3 + t;
                    _bpFactoryButtons[slot] = BpButton(card, "FactoryAction" + slot, "—", "ui_button_dark", 18f + t * 309f, 72f, 294f, 72f, 22f, BpInk, delegate { BpInvokeFacility(slot); }, out _bpFactoryButtonLabels[slot]);
                    _bpFactoryButtonLabels[slot].enableWordWrapping = true; _bpFactoryButtonLabels[slot].lineSpacing = -8f; _bpFactoryButtonLabels[slot].alignment = TextAlignmentOptions.Center;
                    _bpFactoryButtonBg[slot] = _bpFactoryButtons[slot].targetGraphic as Image;
                }
            }
            _bpHangarFactoryView.gameObject.SetActive(false);
        }

        private Button BpBuildSegment(Transform parent, string name, float left, float top, float width, string label, UnityEngine.Events.UnityAction action, out Image bg)
        {
            Button button = BpButton(parent, name, label, "ui_tab_idle", left, top, width, 48f, 23f, BpMuted, action, out TextMeshProUGUI caption);
            bg = button.targetGraphic as Image; caption.name = "Caption";
            return button;
        }
        private void BpSetHangarMode(int mode)
        {
            _bpHangarMode = mode == 1 ? 1 : 0;
            if (_bpHangarRocketView == null) { return; }
            _bpHangarRocketView.gameObject.SetActive(_bpHangarMode == 0); _bpHangarFactoryView.gameObject.SetActive(_bpHangarMode == 1);
            Image a = _bpHangarModeRocketBg, b = _bpHangarModeFactoryBg;
            if (a != null) { a.sprite = BpSprite(_bpHangarMode == 0 ? "ui_tab_active" : "ui_tab_idle"); a.color = Color.white; }
            if (b != null) { b.sprite = BpSprite(_bpHangarMode == 1 ? "ui_tab_active" : "ui_tab_idle"); b.color = Color.white; }
            if (_bpHangarModeRocket != null && _bpHangarModeRocket.GetComponentInChildren<TextMeshProUGUI>() != null) { _bpHangarModeRocket.GetComponentInChildren<TextMeshProUGUI>().color = _bpHangarMode == 0 ? new Color(0.03f, 0.08f, 0.12f, 1f) : BpMuted; }
            if (_bpHangarModeFactory != null && _bpHangarModeFactory.GetComponentInChildren<TextMeshProUGUI>() != null) { _bpHangarModeFactory.GetComponentInChildren<TextMeshProUGUI>().color = _bpHangarMode == 1 ? new Color(0.03f, 0.08f, 0.12f, 1f) : BpMuted; }
            _bpDirty = true; _bpRefreshTimer = 99f;
        }
        private void BpHangarSelect(int index)
        {
            if (_boundOrchestrator == null || !_boundOrchestrator.IsRocketGenerationUnlocked(index + 1) || index + 1 == _boundOrchestrator.ActiveRocket.Tier) { return; }
            BpClick();
            if (_generationButtons[index] != null && _generationButtons[index].interactable) { _generationButtons[index].onClick.Invoke(); }
        }
        private void BpInvokeModule(int kind)
        {
            if (_boundOrchestrator == null || !_boundOrchestrator.IsRocketModuleUnlocked((RocketModuleKind)kind)
                || _moduleButtons[kind] == null || !_moduleButtons[kind].interactable) { return; }
            BpClick(Starbase.Platform.HapticStyle.Medium);
            _moduleButtons[kind].onClick.Invoke();
        }
        private void BpInvokeFacility(int slot)
        {
            PipelineOrchestrator o = _boundOrchestrator; if (o == null || slot < 0 || slot >= 9) { return; }
            int family = slot / 3; int trackIndex = slot % 3;
            StarportFacilityKind kind = family == 0 ? (trackIndex == 1 ? StarportFacilityKind.Manufacturing : StarportFacilityKind.Assembly)
                : family == 1 ? (trackIndex == 0 ? StarportFacilityKind.LaunchPad : StarportFacilityKind.Propellant) : StarportFacilityKind.Offshore;
            FacilityUpgradeTrack track = trackIndex == 0 ? FacilityUpgradeTrack.Speed : trackIndex == 1 ? FacilityUpgradeTrack.Revenue : FacilityUpgradeTrack.Capacity;
            bool ok = o.TryUpgradeStarport(kind, track);
            if (ok) { BpClick(Starbase.Platform.HapticStyle.Medium); } else { BpQuietClick(); }
            BpRequestRefresh();
        }

        // ---------------- Orbital station programme ----------------
        private void BpBuildOrbit(RectTransform page)
        {
            RectTransform art = BpTopRect(page, "OrbitHeroPanel", 32f, 104f, 440f, 258f);
            BpImage(art, "Panel", "ui_card_plain", new Color(0.88f, 0.95f, 1f, 1f), true);
            RectTransform artInset = BpTopRect(art, "ArtInset", 4f, 4f, 432f, 250f);
            Image picture = BpImage(artInset, "OrbitalBlueprint", null, Color.white, true);
            picture.sprite = Resources.Load<Sprite>("UI/OrbitHero"); picture.preserveAspect = false; picture.color = Color.white;
            if (picture.sprite == null) { BpTextTop(art, "MissingArt", 20f, 100f, 400f, 40f, 24f, BpCyan, FontStyles.Bold, TextAlignmentOptions.Center, "在轨蓝图  ·  地球 / 空间站"); }
            BpImageTop(art, "LiveTagBacking", 14f, 14f, 108f, 32f, "ui_pill", new Color(0.04f, 0.11f, 0.17f, 0.88f));
            BpTextTop(art, "LiveTag", 14f, 18f, 108f, 26f, 17f, BpGreen, FontStyles.Bold, TextAlignmentOptions.Center, "● 在轨视图");
            RectTransform overview = BpTopRect(page, "StationOverview", 484f, 104f, 492f, 258f);
            BpImage(overview, "Panel", "ui_card_plain", new Color(0.88f, 0.95f, 1f, 1f), true);
            BpTextTop(overview, "Eyebrow", 24f, 16f, 380f, 28f, 20f, BpGold, FontStyles.Normal, TextAlignmentOptions.Left, "在轨基础设施  ·  资产总览");
            _bpStationSummary = BpTextTop(overview, "Summary", 24f, 46f, 444f, 48f, 36f, BpInk, FontStyles.Bold, TextAlignmentOptions.Left, "已建成 0 / 4 模块");
            _bpStationRate = BpTextTop(overview, "Rate", 24f, 99f, 444f, 34f, 25f, BpCyan, FontStyles.Normal, TextAlignmentOptions.Left, "科研 +0.0 /分   ·   声誉 +0.0 /分");
            _bpStationCrew = BpTextTop(overview, "Crew", 24f, 136f, 444f, 32f, 23f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, "驻站乘员 0 人  ·  载荷科学家 0 人");
            _bpStationNote = BpTextTop(overview, "Note", 24f, 176f, 444f, 30f, 21f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, "深空科研与声誉的长期来源");
            _bpStationCrewButton = BpButton(overview, "StationScientist", "派驻载荷科学家", "ui_button_blue", 256f, 205f, 214f, 43f, 21f, new Color(0.025f, 0.08f, 0.12f, 1f), BpInvokeStationScientist, out _bpStationCrewButtonLabel);
            for (int i = 0; i < 4; i++)
            {
                int idx = i;
                RectTransform row = BpTopRect(page, "OrbitModule" + i, 32f, 376f + i * 61f, 944f, 55f);
                BpImage(row, "Panel", "ui_card_plain", new Color(0.86f, 0.93f, 1f, 1f), true);
                _bpStationStatusDots[i] = BpImageTop(row, "StatusDot", 20f, 19f, 16f, 16f, "ui_circle", BpCyan);
                _bpStationModuleNames[i] = BpTextTop(row, "Name", 52f, 8f, 280f, 38f, 27f, BpInk, FontStyles.Bold, TextAlignmentOptions.Left, "—");
                _bpStationModuleStates[i] = BpTextTop(row, "State", 330f, 12f, 372f, 32f, 21f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, "—");
                _bpStationActionButtons[i] = BpButton(row, "ModuleAction" + i, "开始建造", "ui_button_blue", 704f, 4f, 224f, 47f, 22f, new Color(0.025f, 0.08f, 0.12f, 1f), delegate { BpInvokeStationModule(idx); }, out _bpStationModuleButtons[i]);
                _bpStationModuleButtons[i].enableAutoSizing = true; _bpStationModuleButtons[i].fontSizeMin = 17f; _bpStationModuleButtons[i].fontSizeMax = 22f;
                _bpStationActionBg[i] = _bpStationActionButtons[i].targetGraphic as Image;
            }
        }
        private void BpInvokeStationModule(int index) { BpClick(Starbase.Platform.HapticStyle.Medium); if (_stationModuleButtons[index] != null && _stationModuleButtons[index].interactable) { _stationModuleButtons[index].onClick.Invoke(); } }
        private void BpInvokeStationScientist() { BpClick(Starbase.Platform.HapticStyle.Medium); if (_stationPostButton != null && _stationPostButton.interactable) { _stationPostButton.onClick.Invoke(); } }

        // ---------------- Missions and astronauts ----------------
        private void BpBuildMission(RectTransform page)
        {
            _bpMissionModeContracts = BpBuildSegment(page, "ContractsMode", 660f, 26f, 156f, "任务合同", delegate { BpSetMissionMode(0); }, out _bpMissionModeContractsBg);
            _bpMissionModeCrew = BpBuildSegment(page, "CrewMode", 824f, 26f, 162f, "乘员中心", delegate { BpSetMissionMode(1); }, out _bpMissionModeCrewBg);
            _bpContractView = BpStretchRect(page, "ContractsView", 0f, 0f, 0f, 0f); _bpCrewView = BpStretchRect(page, "CrewView", 0f, 0f, 0f, 0f);
            _bpContractSummary = BpTextTop(_bpContractView, "ContractSummary", 34f, 106f, 600f, 34f, 24f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, "任务栏  ·  0 / 3 进行中");
            _bpContractRefreshButton = BpButton(_bpContractView, "RefreshOffers", "观看广告刷新", "ui_button_dark", 774f, 104f, 202f, 45f, 21f, BpGoldHot, BpInvokeContractRefresh, out _bpContractRefreshLabel);
            _bpContractEmpty = BpTextTop(_bpContractView, "EmptyNote", 34f, 160f, 920f, 40f, 26f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, "");
            for (int i = 0; i < 3; i++)
            {
                int idx = i;
                RectTransform card = BpTopRect(_bpContractView, "ContractCard" + i, 32f, 158f + i * 151f, 944f, 143f);
                BpImage(card, "Panel", "ui_card_plain", new Color(0.88f, 0.95f, 1f, 1f), true);
                BpImageTop(card, "SignalRail", 0f, 17f, 3f, 42f, null, BpGold);
                _bpContractNames[i] = BpTextTop(card, "Name", 26f, 12f, 600f, 39f, 29f, BpInk, FontStyles.Bold, TextAlignmentOptions.Left, "等待新合同");
                _bpContractMeta[i] = BpTextTop(card, "Meta", 26f, 52f, 650f, 31f, 22f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, "—");
                _bpContractRewards[i] = BpTextTop(card, "Rewards", 26f, 86f, 650f, 34f, 24f, BpGoldHot, FontStyles.Bold, TextAlignmentOptions.Left, "—");
                Image track = BpImageTop(card, "ProgressTrack", 26f, 127f, 656f, 7f, "ui_bar_track", Color.white);
                _bpContractProgress[i] = BpImageTop(track.transform, "ProgressFill", 1f, 1f, 0f, 5f, "ui_bar_green", Color.white);
                _bpContractActionButtons[i] = BpButton(card, "ClaimAction", "领取奖励", "ui_button_green", 718f, 43f, 204f, 58f, 25f, new Color(0.025f, 0.10f, 0.075f, 1f), delegate { BpInvokeContractClaim(idx); }, out _bpContractButtons[i]);
                _bpContractActionBg[i] = _bpContractActionButtons[i].targetGraphic as Image;
            }
            // Crew roster.
            _bpCrewSummary = BpTextTop(_bpCrewView, "CrewSummary", 34f, 106f, 600f, 34f, 24f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, "乘员名册  ·  已招募 0 / 4");
            RectTransform cert = BpTopRect(_bpCrewView, "FlightCertification", 32f, 145f, 944f, 64f);
            BpImage(cert, "Panel", "ui_card_plain", new Color(0.88f, 0.95f, 1f, 1f), true);
            BpImageTop(cert, "CertGlyph", 16f, 14f, 36f, 36f, "icon_avatar", BpGreen);
            _bpCrewCertLabel = BpTextTop(cert, "CertLabel", 64f, 15f, 640f, 36f, 24f, BpGreen, FontStyles.Normal, TextAlignmentOptions.Left, "载人飞行认证：待升级乘员舱与逃逸塔");
            _bpCrewCertButton = BpButton(cert, "CertMode", "切换载人模式", "ui_button_dark", 724f, 8f, 204f, 48f, 22f, BpInk, BpInvokeCrewedMode, out _bpCrewCertLabelDummy);
            _bpCrewCertBg = _bpCrewCertButton.targetGraphic as Image;
            for (int i = 0; i < 4; i++)
            {
                int idx = i;
                RectTransform row = BpTopRect(_bpCrewView, "AstronautRow" + i, 32f, 218f + i * 93f, 944f, 85f);
                BpImage(row, "Panel", "ui_card_plain", new Color(0.86f, 0.93f, 1f, 1f), true);
                Image wafer = BpImageTop(row, "Avatar", 16f, 14f, 58f, 58f, "ui_circle", new Color(0.10f, 0.22f, 0.32f, 1f));
                BpImageTop(wafer.transform, "Glyph", 13f, 13f, 32f, 32f, "icon_avatar", BpCyan);
                _bpCrewNames[i] = BpTextTop(row, "Name", 92f, 9f, 260f, 38f, 28f, BpInk, FontStyles.Bold, TextAlignmentOptions.Left, "—");
                _bpCrewRoles[i] = BpTextTop(row, "Role", 92f, 46f, 270f, 28f, 20f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, "—");
                _bpCrewStates[i] = BpTextTop(row, "State", 352f, 27f, 216f, 32f, 23f, BpCyan, FontStyles.Normal, TextAlignmentOptions.Center, "—");
                _bpCrewPrimaryButtons[i] = BpButton(row, "Primary", "招募", "ui_button_green", 590f, 17f, 170f, 51f, 22f, new Color(0.025f, 0.10f, 0.075f, 1f), delegate { BpInvokeOfficerPrimary(idx); }, out _bpCrewPrimaryLabels[i]);
                _bpCrewAssignButtons[i] = BpButton(row, "Assign", "分配", "ui_button_dark", 770f, 17f, 158f, 51f, 22f, BpInk, delegate { BpInvokeOfficerAssign(idx); }, out _bpCrewAssignLabels[i]);
                _bpCrewPrimaryBg[i] = _bpCrewPrimaryButtons[i].targetGraphic as Image; _bpCrewAssignBg[i] = _bpCrewAssignButtons[i].targetGraphic as Image;
            }
            _bpCrewView.gameObject.SetActive(false);
        }
        private TextMeshProUGUI _bpCrewCertLabelDummy;
        private void BpSetMissionMode(int mode)
        {
            _bpMissionMode = mode == 1 ? 1 : 0;
            if (_bpContractView == null) { return; }
            _bpContractView.gameObject.SetActive(_bpMissionMode == 0); _bpCrewView.gameObject.SetActive(_bpMissionMode == 1);
            if (_bpMissionModeContractsBg != null) { _bpMissionModeContractsBg.sprite = BpSprite(_bpMissionMode == 0 ? "ui_tab_active" : "ui_tab_idle"); _bpMissionModeContractsBg.color = Color.white; }
            if (_bpMissionModeCrewBg != null) { _bpMissionModeCrewBg.sprite = BpSprite(_bpMissionMode == 1 ? "ui_tab_active" : "ui_tab_idle"); _bpMissionModeCrewBg.color = Color.white; }
            TextMeshProUGUI a = _bpMissionModeContracts != null ? _bpMissionModeContracts.GetComponentInChildren<TextMeshProUGUI>() : null;
            TextMeshProUGUI b = _bpMissionModeCrew != null ? _bpMissionModeCrew.GetComponentInChildren<TextMeshProUGUI>() : null;
            if (a != null) { a.color = _bpMissionMode == 0 ? new Color(0.03f, 0.08f, 0.12f, 1f) : BpMuted; }
            if (b != null) { b.color = _bpMissionMode == 1 ? new Color(0.03f, 0.08f, 0.12f, 1f) : BpMuted; }
            _bpDirty = true; _bpRefreshTimer = 99f;
        }
        private void BpInvokeContractClaim(int index)
        {
            PipelineOrchestrator o = _boundOrchestrator;
            ActiveContract c = o != null && o.Contracts != null && index >= 0 && index < o.Contracts.Slots.Count ? o.Contracts.Slots[index] : null;
            if (c == null || !c.IsCompleted)
            {
                BpQuietClick();
                return;
            }
            ContractClaimReceipt receipt;
            if (o.TryClaimContract(c.OfferId, out receipt) == ContractClaimFailure.None)
            {
                BpClick(Starbase.Platform.HapticStyle.Medium);
            }
            else
            {
                BpQuietClick();
            }
            BpRequestRefresh();
        }
        private void BpInvokeContractRefresh() { if (_contractsAdButton != null && _contractsAdButton.interactable) { BpClick(); _contractsAdButton.onClick.Invoke(); } else { BpQuietClick(); } }
        private void BpInvokeOfficerPrimary(int index) { BpClick(Starbase.Platform.HapticStyle.Medium); if (_officerPrimaryButtons[index] != null && _officerPrimaryButtons[index].interactable) { _officerPrimaryButtons[index].onClick.Invoke(); } }
        private void BpInvokeOfficerAssign(int index) { BpClick(); if (_officerAssignButtons[index] != null && _officerAssignButtons[index].interactable) { _officerAssignButtons[index].onClick.Invoke(); } }
        private void BpInvokeCrewedMode() { BpClick(); if (_crewedModeToggleButton != null && _crewedModeToggleButton.interactable) { _crewedModeToggleButton.onClick.Invoke(); } }

        // ---------------- Supply : voluntary rewarded interactions ----------------
        private Button _bpShopOfflineButton, _bpShopContractButton, _bpShopFlightButton;
        private TextMeshProUGUI _bpShopOverclockSub, _bpHapticsValue;
        private void BpBuildSupply(RectTransform page)
        {
            _bpShopOverclockButton = BpSupplyRow(page, 0, "icon_speed", BpOrange, "超频生产  ·  全厂 2×", "激励广告可选 · 资源产出提速", "ui_button_gold", "启动超频", BpInvokeOverclock, out _bpOverclockStatus, out _bpShopOverclockLabel);
            _bpShopOfflineButton = BpSupplyRow(page, 1, "icon_timer", BpCyan, "离线收益  ·  双倍领取", "离线期间工厂仍持续运转", "ui_button_blue", "领取双倍", BpInvokeOfflineReward, out _bpShopOfflineStatus, out _bpShopOfflineButtonLabel);
            _bpShopContractButton = BpSupplyRow(page, 2, "icon_terminal", BpGoldHot, "合同刷新  ·  立即更换订单", "激励广告可选 · 刷新当前任务栏", "ui_button_dark", "刷新合同", BpInvokeContractRefresh, out _bpShopContractStatus, out _bpShopRefreshButtonLabel);
            Button haptics = BpSupplyRow(page, 3, "icon_settings", BpGreen, "触觉反馈  ·  设备震动", "任务提示与关键操作反馈", "ui_button_dark", "切换", BpInvokeHaptics, out _bpHapticsValue, out _bpShopHapticsButtonLabel);
            _bpShopHapticsButton = haptics; _bpHapticsLabel = _bpHapticsValue;
            _bpShopFlightButton = BpSupplyRow(page, 4, "icon_reward", BpGoldHot, "试飞 / 回收结算  ·  奖励翻倍", "结算时自愿选择观看激励广告", "ui_button_dark", "结算时可选", null, out _bpShopFlightStatus, out _bpShopFlightButtonLabel);
        }
        private TextMeshProUGUI _bpShopOfflineButtonLabel, _bpShopRefreshButtonLabel, _bpShopFlightButtonLabel;
        private Button BpSupplyRow(Transform page, int row, string icon, Color accent, string title, string subtitle, string sprite, string buttonLabel, UnityEngine.Events.UnityAction action, out TextMeshProUGUI status, out TextMeshProUGUI caption)
        {
            RectTransform card = BpTopRect(page, "SupplyOffer" + row, 32f, 106f + row * 100f, 944f, 90f);
            BpImage(card, "Panel", "ui_card_plain", new Color(0.88f, 0.95f, 1f, 1f), true);
            Image wafer = BpImageTop(card, "IconWafer", 18f, 16f, 58f, 58f, "ui_circle", new Color(accent.r * 0.17f, accent.g * 0.20f, accent.b * 0.24f, 1f));
            BpImageTop(wafer.transform, "Glyph", 12f, 12f, 34f, 34f, icon, accent);
            BpTextTop(card, "Title", 94f, 12f, 600f, 39f, 29f, BpInk, FontStyles.Bold, TextAlignmentOptions.Left, title);
            status = BpTextTop(card, "Status", 94f, 50f, 620f, 29f, 21f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, subtitle);
            Button button = BpButton(card, "Action", buttonLabel, sprite, 722f, 19f, 202f, 52f, 23f, sprite == "ui_button_gold" ? new Color(0.11f, 0.075f, 0.02f, 1f) : sprite == "ui_button_blue" ? new Color(0.025f, 0.08f, 0.12f, 1f) : sprite == "ui_button_green" ? new Color(0.025f, 0.10f, 0.075f, 1f) : BpInk, action, out caption);
            caption.enableAutoSizing = true; caption.fontSizeMin = 18f; caption.fontSizeMax = 23f;
            return button;
        }
        private void BpInvokeOverclock() { BpClick(); if (_overclockButton != null && _overclockButton.interactable) { _overclockButton.onClick.Invoke(); } }
        private void BpInvokeOfflineReward() { BpClick(); if (_offlineRewardedButton != null && _offlineRewardedButton.interactable) { _offlineRewardedButton.onClick.Invoke(); } }
        private void BpInvokeHaptics()
        {
            bool turningOff = _saveManager != null && _saveManager.HapticsEnabled;
            if (turningOff) { if (_audio != null) { _audio.PlayClick(); } } else { BpClick(); }
            if (_hapticsButton != null && _hapticsButton.interactable) { _hapticsButton.onClick.Invoke(); }
        }

        // ---------------- Settings and age advisory ----------------
        private TextMeshProUGUI _bpSettingsAudioLabel, _bpSettingsHapticsLabel, _bpSettingsBgmLabel;
        private Button _bpSettingsAudioButton, _bpSettingsBgmButton;
        private void BpBuildSettingsOverlay()
        {
            RectTransform overlay = BpStretchRect(_bpCanvasRoot.transform, "SettingsOverlay", 0f, 0f, 0f, 0f);
            _bpSettingsOverlay = overlay.gameObject;
            Image scrim = overlay.gameObject.AddComponent<Image>(); scrim.color = new Color(0.01f, 0.025f, 0.05f, 0.84f); scrim.raycastTarget = true;
            RectTransform panel = BpTopRect(overlay, "SettingsPanel", 150f, 620f, 780f, 650f);
            BpImage(panel, "Panel", "ui_card_plain", new Color(0.88f, 0.95f, 1f, 1f), true);
            BpImageTop(panel, "TopRail", 36f, 0f, 180f, 4f, null, BpGold);
            BpTextTop(panel, "Overline", 38f, 28f, 650f, 28f, 20f, BpGold, FontStyles.Normal, TextAlignmentOptions.Left, "终端配置  ·  适龄提示");
            BpTextTop(panel, "Title", 38f, 60f, 680f, 56f, 40f, BpInk, FontStyles.Bold, TextAlignmentOptions.Left, "终端设置");
            Button close = BpIconButton(panel, "Close", "icon_settings", 688f, 34f, 56f, 30f, BpMuted, "ui_circle", new Color(0.1f, 0.18f, 0.27f, 1f)); close.onClick.AddListener(BpCloseSettings);
            BpImageTop(panel, "Divider", 38f, 126f, 704f, 1f, null, BpEdge);
            BpTextTop(panel, "BgmLabel", 40f, 150f, 300f, 40f, 29f, BpInk, FontStyles.Normal, TextAlignmentOptions.Left, "背景音乐");
            _bpSettingsBgmButton = BpButton(panel, "BgmToggle", "已开启", "ui_button_dark", 470f, 140f, 260f, 58f, 25f, BpCyan, BpToggleBgm, out _bpSettingsBgmLabel);
            BpTextTop(panel, "BgmHint", 40f, 194f, 650f, 28f, 20f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, "深空氛围和弦循环  ·  与提示音独立控制");
            BpTextTop(panel, "AudioLabel", 40f, 238f, 300f, 40f, 29f, BpInk, FontStyles.Normal, TextAlignmentOptions.Left, "游戏音效");
            _bpSettingsAudioButton = BpButton(panel, "AudioToggle", "已开启", "ui_button_dark", 470f, 228f, 260f, 58f, 25f, BpCyan, BpToggleAudio, out _bpSettingsAudioLabel);
            BpTextTop(panel, "AudioHint", 40f, 282f, 650f, 28f, 20f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, "点火、回收与终端提示音");
            BpTextTop(panel, "HapticsLabel", 40f, 326f, 300f, 40f, 29f, BpInk, FontStyles.Normal, TextAlignmentOptions.Left, "触觉反馈");
            _bpSettingsHapticsButton = BpButton(panel, "HapticsToggle", "已开启", "ui_button_dark", 470f, 316f, 260f, 58f, 25f, BpGreen, BpInvokeHaptics, out _bpSettingsHapticsLabel);
            BpTextTop(panel, "HapticsHint", 40f, 370f, 650f, 28f, 20f, BpMuted, FontStyles.Normal, TextAlignmentOptions.Left, "轻触、操作确认与关键节点分级反馈");
            BpImageTop(panel, "Divider2", 38f, 410f, 704f, 1f, null, BpEdge);
            Image age = BpImageTop(panel, "AgeBadge", 40f, 430f, 232f, 48f, "ui_pill_gold", Color.white);
            BpTextTop(age.transform, "AgeValue", 0f, 8f, 232f, 32f, 24f, BpGoldHot, FontStyles.Bold, TextAlignmentOptions.Center, "适龄提示  12+");
            _bpSettingsAge = BpTextTop(panel, "AgeNote", 40f, 490f, 704f, 58f, 23f, BpMuted, FontStyles.Normal, TextAlignmentOptions.TopLeft, "本作含航天发射、工业经营与科幻模拟内容，适合 12 周岁及以上用户。内购与激励广告均为自愿选择。");
            _bpSettingsAge.enableWordWrapping = true; _bpSettingsAge.lineSpacing = 6f; _bpSettingsAge.overflowMode = TextOverflowModes.Overflow;
            Button done = BpButton(panel, "Done", "完成", "ui_button_blue", 470f, 552f, 260f, 64f, 27f, new Color(0.025f, 0.08f, 0.12f, 1f), BpCloseSettings, out _);
            overlay.gameObject.SetActive(false);
        }
        private void BpOpenSettings() { if (_bpSettingsOverlay == null) { return; } BpClick(); _bpSettingsOverlay.SetActive(true); _bpDirty = true; _bpRefreshTimer = 99f; }
        private void BpCloseSettings() { BpClick(); if (_bpSettingsOverlay != null) { _bpSettingsOverlay.SetActive(false); } }
        private void BpToggleBgm()
        {
            bool enabled = _saveManager != null ? !_saveManager.BgmEnabled : (_audio == null || _audio.IsBgmMuted);
            if (_saveManager != null) { _saveManager.SetBgmEnabled(enabled); }
            if (_audio != null) { _audio.SetBgmMuted(!enabled); if (enabled) { _audio.NotifyUserGesture(); } }
            _bpDirty = true; _bpRefreshTimer = 99f; BpClick();
        }
        private void BpToggleAudio()
        {
            bool enabled = _saveManager != null ? !_saveManager.SfxEnabled : (_audio == null || !_audio.IsMuted);
            if (_saveManager != null) { _saveManager.SetSfxEnabled(enabled); }
            if (_audio != null) { _audio.SetSfxMuted(!enabled); }
            _bpDirty = true; _bpRefreshTimer = 99f; BpClick();
        }

        // ---------------- Runtime projection : pure reads, skin swaps only on throttle ----------------
        /// <summary>True only while the operator is actually viewing the orbital-station tab.</summary>
        public bool IsOrbitShowcaseActive { get { return _bpCanvasRoot != null && _bpCanvasRoot.activeSelf && _bpTab == BpOrbit && _bpChromeRequested; } }

        public void SetBlueprintChromeVisible(bool visible) { BpSetChromeVisible(visible); }
        private void BpSetChromeVisible(bool visible)
        {
            _bpChromeRequested = visible;
            if (_bpCanvasRoot != null && _bpCanvasRoot.activeSelf != visible)
            {
                _bpCanvasRoot.SetActive(visible);
                if (visible) { _bpDirty = true; _bpRefreshTimer = 99f; }
            }
        }
        private void BpTickBlueprint(float deltaTime, PipelineOrchestrator orchestrator)
        {
            if (_bpCanvasRoot == null || !_bpChromeRequested) { return; }
            if (_bpHeader != null) { TopSafeAreaLayout.PlaceHeader(_bpHeader, (float)_rules.Hud.ReferenceWidth, (float)_rules.Hud.ReferenceHeight); }
            _bpRefreshTimer += deltaTime;
            if (orchestrator == null || (!_bpDirty && _bpRefreshTimer < 0.14f)) { return; }
            _bpRefreshTimer = 0f; _bpDirty = false;
            BpRefreshBlueprint();
        }
        private static void BpSetLabel(TextMeshProUGUI label, string value)
        {
            if (label != null && !ReferenceEquals(label.text, value) && label.text != value) { label.text = value; label.ForceMeshUpdate(true, false); }
        }
        private void BpRefreshBlueprint()
        {
            PipelineOrchestrator o = _boundOrchestrator;
            if (o == null || _bpFundsValue == null) { return; }
            BpRefreshHeader(o);
            switch (_bpTab)
            {
                case BpHome: BpRefreshHome(o); break;
                case BpBay: if (_bpHangarMode == 0) { BpRefreshHangar(o); } else { BpRefreshFactories(o); } break;
                case BpOrbit: BpRefreshOrbit(o); break;
                case BpMission: if (_bpMissionMode == 0) { BpRefreshContracts(o); } else { BpRefreshCrew(o); } break;
                case BpShop: BpRefreshSupply(o); break;
            }
            BpRefreshSettings(o);
        }
        private void BpRefreshHeader(PipelineOrchestrator o)
        {
            BpSetLabel(_bpFundsValue, BpMoney(o.Economy.Cash));
            BpSetLabel(_bpScienceValue, o.Economy.Science.ToString("0.0"));
            BpSetLabel(_bpRepValue, o.Reputation.ToString("0.0"));
            int tier = Math.Max(1, Math.Min(5, o.ActiveRocket.Tier));
            if (_bpOrbitClock != null) { BpSetLabel(_bpOrbitClock, "T" + tier + "  ·  轨道在线"); }
        }
        private static readonly string[] BpPlatformNotes = { "亚轨道探空平台", "可回收入轨平台", "重型三级运载平台", "完全可复用重型平台", "深空载人探索平台" };

        private void BpRefreshHome(PipelineOrchestrator o)
        {
            StarportDevelopment starport = o.Starport;
            int stage = starport.HighestBuiltStage;
            BpSetLabel(_bpBuildEyebrow, o.Rules.TestingEconomy.Enabled
                ? "测试经济：收入×10 · 成本÷10"
                : "星港建设主线  ·  从一座发射台开始");
            // Headline-sized stage names leave breathing room beside the primary build button;
            // the full facility names remain available in the blueprint detail and next-facility line.
            string[] stageNames = { "基础 1 号发射台", "核心制造中心", "总装中心与输送带", "装货脐带加注塔", "海上回收塔与船坞" };
            BpSetLabel(_bpBuildStage, "阶段 " + stage + " / 4  ·  " + stageNames[Math.Max(0, Math.Min(4, stage))]);
            bool all = starport.AllBuilt;
            if (all)
            {
                BpSetLabel(_bpBuildNext, "星港已全面建成  ·  探空火箭与全设施协同运转");
                BpSetLabel(_bpBuildCost, "建设完成  ·  产值 ×" + starport.ProductionMultiplier.ToString("0.00") + "  收益 ×" + starport.RevenueMultiplier.ToString("0.00"));
                BpSetLabel(_bpBuildPct, "100%"); _bpBuildBarFill.rectTransform.sizeDelta = new Vector2(576f, 8f);
                BpSetLabel(_bpBuildLabel, "星港已满配"); BpSetLabel(_bpBuildHint, "继续升级设施，或进入挑战模式冲击更高里程碑");
                BpSkin(_bpBuildButton, _bpBuildButton != null ? _bpBuildButton.targetGraphic as Image : null, "ui_button_dark", false);
            }
            else
            {
                StarportFacilityKind next = starport.NextBuildable;
                StarportConstructionConfig cfg = starport.Config(next);
                BigDouble cost = starport.NextCost; BigDouble cash = o.Economy.Cash;
                double ratio = cost > BigDouble.Zero ? Math.Max(0.0, Math.Min(1.0, (cash / cost).ToDouble())) : 1.0;
                bool can = starport.CanAffordNext;
                BpSetLabel(_bpBuildNext, "下一设施：" + cfg.DisplayName + "  ·  阶段 " + cfg.Stage);
                BpSetLabel(_bpBuildCost, (can ? "可立即建造  " : "建造资金  ") + BpCompact(cash.ToDouble()) + " / " + BpCompact(cost.ToDouble()));
                BpSetLabel(_bpBuildPct, (ratio * 100.0).ToString("0") + "%"); _bpBuildBarFill.rectTransform.sizeDelta = new Vector2(Math.Max(0f, 576f * (float)ratio), 8f);
                BpSetLabel(_bpBuildLabel, can ? "一键建造" : "积累资金中");
                BpSetLabel(_bpBuildHint, "自动产值 ×" + starport.ProductionMultiplier.ToString("0.00") + "  ·  整备速度 ×" + starport.SpeedMultiplier.ToString("0.00") + (can ? "  ·  资金充足，点亮下一设施" : "  ·  探空火箭正在自动赚取资金"));
                BpSkin(_bpBuildButton, _bpBuildButton != null ? _bpBuildButton.targetGraphic as Image : null, can ? "ui_button_gold" : "ui_button_dark", can);
            }
            bool canLaunch = _manualFlightButton != null && _manualFlightButton.interactable;
            _bpHomeStationState.text = canLaunch ? "挑战模式 · 点击出击" : "整备中 · 稍候可挑战";
            _bpHomeRecoveryState.text = "点按加速整备  ·  轻触反馈";
            bool hasBuilt = starport.BuiltCount > 1;
            _bpHomeTaskState.text = hasBuilt ? "已建设施 " + starport.BuiltCount + " / 5  ·  点击升级" : "建成制造中心后开启升级";
            MilestoneConfig nextMilestone = o.NextMilestone;
            if (nextMilestone == null)
            {
                BpSetLabel(_bpMilestoneTitle, "深空航线已全部点亮"); BpSetLabel(_bpMilestoneValue, "全部里程碑完成"); BpSetLabel(_bpMilestonePct, "100%");
                _bpMilestoneBar.rectTransform.sizeDelta = new Vector2(896f, 8f);
            }
            else
            {
                double target = nextMilestone.TargetAltitudeKm ?? 0.0; double reached = Math.Max(0.0, o.MaxAltitudeReachedKm);
                double ratio = target > 0.0 ? Math.Max(0.0, Math.Min(1.0, reached / target)) : 0.0;
                string milestoneName = nextMilestone.DisplayName; string[] namesEn = { "STRATOSPHERE", "KARMAN LINE", "LOW EARTH ORBIT", "ORBITAL STATION", "GEOSTATIONARY", "LUNAR TRANSFER", "MARS TRANSFER" }; string[] namesZh = { "平流层巡航", "卡门线", "近地轨道", "轨道空间站", "地球同步轨道", "地月转移", "火星转移" }; for (int n = 0; n < namesEn.Length; n++) { if (milestoneName == namesEn[n]) { milestoneName = namesZh[n]; break; } }
                BpSetLabel(_bpMilestoneTitle, milestoneName);
                BpSetLabel(_bpMilestoneValue, BpCompact(reached) + " / " + BpCompact(target) + " km");
                BpSetLabel(_bpMilestonePct, (ratio * 100.0).ToString("0") + "%");
                _bpMilestoneBar.rectTransform.sizeDelta = new Vector2(Math.Max(0f, 896f * (float)ratio), 8f);
            }
        }

        private void BpRefreshHangar(PipelineOrchestrator o)
        {
            int active = Math.Max(1, Math.Min(5, o.ActiveRocket.Tier));
            for (int i = 0; i < 5; i++)
            {
                bool on = i + 1 == active; Image bg = _bpHullTabBg[i];
                if (bg != null) { bg.sprite = BpSprite(on ? "ui_tab_active" : "ui_tab_idle"); bg.color = Color.white; }
                _bpHullTabLabels[i].color = on ? new Color(0.03f, 0.08f, 0.12f, 1f) : BpMuted;
            }
            int idx = active - 1; RocketPerformanceResult perf = o.EvaluateActiveRocketPerformance();
            BpSetLabel(_bpHangarName, BpHangarShortNames[idx] + "  /  T" + active);
            BpSetLabel(_bpHangarMeta, BpPlatformNotes[idx]);
            BpSetLabel(_bpHangarStats, "理论升限 " + BpCompact(perf.TheoreticalMaxHeightKm) + " km   ·   可靠度 " + (Math.Max(0.0, Math.Min(1.0, perf.Reliability)) * 100.0).ToString("0.0") + "%");
            BpSetLabel(_bpHangarSummary, "收益倍率 ×" + perf.FairingIncomeMultiplier.ToString("0.00") + "   ·   已解锁平台 T1–T" + active);
            string[] effects = { "推力与比冲", "推进剂容量", "货运收益与容积", "回收控制裕度", "可靠度与载人认证" };
            for (int i = 0; i < 5; i++)
            {
                RocketModuleKind kind = (RocketModuleKind)i; double level = o.RocketModuleLevel(kind); bool maxed = o.RocketModuleAtMaxLevel(kind);
                bool unlocked = o.IsRocketModuleUnlocked(kind);
                BigDouble cost = o.RocketModuleUpgradeCost(kind); bool can = unlocked && !maxed && o.Economy.Cash >= cost;
                BpSetLabel(_bpModuleLevels[i], "Lv." + level.ToString("0.#"));
                BpSetLabel(_bpModuleEffects[i], effects[i]);
                BpSetLabel(_bpModuleCosts[i], maxed ? "已满级" : !unlocked ? "加注塔解锁" : can ? "升级  " + BpMoney(cost) : "资源不足  ·  " + BpMoney(cost));
                BpSkin(_bpModuleActionButtons[i], _bpModuleActionBg[i], maxed ? "ui_button_dark" : can ? "ui_button_gold" : "ui_button_dark", can && !maxed);
                _bpModuleCosts[i].color = maxed ? BpMuted : can ? new Color(0.11f, 0.075f, 0.02f, 1f) : BpGoldHot;
            }
        }

        private void BpRefreshFactories(PipelineOrchestrator o)
        {
            ProductionFacility[] facilities = { o.Vab, o.Launch, o.Recovery };
            string[] names = { "VAB 总装厂", "发射工位", "回收船坞" };
            string[] tracks = { "速度升级", "收益升级", "工位扩容" };
            string[] owners = { "总装中心", "制造中心", "总装中心", "发射台", "加注塔", "加注塔", "回收塔", "回收塔", "回收塔" };
            StarportFacilityKind[] ownerKinds = { StarportFacilityKind.Assembly, StarportFacilityKind.Manufacturing, StarportFacilityKind.Assembly,
                StarportFacilityKind.LaunchPad, StarportFacilityKind.Propellant, StarportFacilityKind.Propellant,
                StarportFacilityKind.Offshore, StarportFacilityKind.Offshore, StarportFacilityKind.Offshore };
            for (int f = 0; f < 3; f++)
            {
                ProductionFacility facility = facilities[f];
                BpSetLabel(_bpFactoryNames[f], names[f]);
                BpSetLabel(_bpFactoryLevels[f], "速度 Lv." + facility.SpeedLevel + "   ·   收益 Lv." + facility.BenefitLevel + "   ·   工位 " + facility.Slots + "/" + facility.MaxSlots);
                for (int t = 0; t < 3; t++)
                {
                    int slot = f * 3 + t; Button b = _bpFactoryButtons[slot];
                    bool owned = o.Starport.IsBuilt(ownerKinds[slot]);
                    bool can = owned && b != null && b.interactable;
                    BigDouble cost = t == 0 ? facility.SpeedUpgradeCost : t == 1 ? facility.BenefitUpgradeCost : facility.NextSlotUpgradeCost;
                    bool soldOut = t == 2 && facility.NextSlotUpgrade == null;
                    BpSetLabel(_bpFactoryButtonLabels[slot], !owned ? tracks[t] + "\n" + owners[slot] + "未建"
                        : soldOut ? tracks[t] + "\n已满级" : tracks[t] + "\n" + (can ? BpMoney(cost) : BpMoney(cost) + " · 暂不可用"));
                    BpSkin(b, _bpFactoryButtonBg[slot], can ? "ui_button_blue" : "ui_button_dark", can);
                    _bpFactoryButtonLabels[slot].color = can ? BpInk : BpMuted;
                }
            }
        }

        private static readonly string[] BpOrbitModuleNames = { "核心对接舱", "太阳能阵列", "加压实验舱", "后勤居住舱" };
        private void BpRefreshOrbit(PipelineOrchestrator o)
        {
            OrbitalStation station = o.Station;
            BpSetLabel(_bpStationSummary, "已建成 " + station.CompletedModuleCount + " / 4 模块");
            BpSetLabel(_bpStationRate, "科研 +" + station.SciencePerMinute.ToString("0.0") + " /分   ·   声誉 +" + station.ReputationPerMinute.ToString("0.0") + " /分");
            BpSetLabel(_bpStationCrew, "驻站乘员 " + station.StationedCount + " 人  ·  载荷科学家 " + station.StationedScientistCount + " 人");
            BpSetLabel(_bpStationNote, !station.IsUnlocked ? "达到入轨里程碑后开放空间站建设" : station.UnderConstructionCount > 0 ? "模块正在轨道船坞中组装，建成后自动投产" : "深空科研与声誉的长期来源");
            bool canPost = _stationPostButton != null && _stationPostButton.interactable;
            BpSkin(_bpStationCrewButton, _bpStationCrewButton != null ? _bpStationCrewButton.targetGraphic as Image : null, canPost ? "ui_button_blue" : "ui_button_dark", canPost);
            BpSetLabel(_bpStationCrewButtonLabel, station.StationedScientistCount > 0 ? "撤回载荷科学家" : "派驻载荷科学家");
            _bpStationCrewButtonLabel.color = canPost ? new Color(0.025f, 0.08f, 0.12f, 1f) : BpMuted;
            IReadOnlyList<StationModuleState> modules = station.Modules;
            for (int i = 0; i < 4; i++)
            {
                StationModuleState m = i < modules.Count ? modules[i] : null;
                BpSetLabel(_bpStationModuleNames[i], BpOrbitModuleNames[i]);
                bool can = _stationModuleButtons[i] != null && _stationModuleButtons[i].interactable;
                OrbitalStationModuleStatus status = m != null ? m.Status : OrbitalStationModuleStatus.Locked;
                if (status == OrbitalStationModuleStatus.Completed)
                {
                    _bpStationStatusDots[i].color = BpGreen; _bpStationModuleStates[i].color = BpGreen;
                    BpSetLabel(_bpStationModuleStates[i], "已运营  ·  科研 +" + m.Config.SciencePerMinute.ToString("0.0") + "/分  ·  声誉 +" + m.Config.ReputationPerMinute.ToString("0.0") + "/分");
                    BpSetLabel(_bpStationModuleButtons[i], "已建成"); BpSkin(_bpStationActionButtons[i], _bpStationActionBg[i], "ui_button_dark", false); _bpStationModuleButtons[i].color = BpGreen;
                }
                else if (status == OrbitalStationModuleStatus.UnderConstruction)
                {
                    _bpStationStatusDots[i].color = BpGoldHot; _bpStationModuleStates[i].color = BpGoldHot;
                    BpSetLabel(_bpStationModuleStates[i], "轨道组装中  ·  剩余 " + BpClock(m != null ? m.RemainingBuildSeconds : 0.0));
                    BpSetLabel(_bpStationModuleButtons[i], "建造中  " + BpClock(m != null ? m.RemainingBuildSeconds : 0.0)); BpSkin(_bpStationActionButtons[i], _bpStationActionBg[i], "ui_button_dark", false); _bpStationModuleButtons[i].color = BpGoldHot;
                }
                else if (status == OrbitalStationModuleStatus.Available)
                {
                    _bpStationStatusDots[i].color = BpCyan; _bpStationModuleStates[i].color = BpCyan;
                    BpSetLabel(_bpStationModuleStates[i], "可建造  ·  需完成 " + (m != null ? m.RequiredLaunches : 0) + " 次入轨交付");
                    BpSetLabel(_bpStationModuleButtons[i], can ? "开始建造" : "条件未满足"); BpSkin(_bpStationActionButtons[i], _bpStationActionBg[i], can ? "ui_button_blue" : "ui_button_dark", can); _bpStationModuleButtons[i].color = can ? new Color(0.025f, 0.08f, 0.12f, 1f) : BpMuted;
                }
                else
                {
                    _bpStationStatusDots[i].color = BpMuted; _bpStationModuleStates[i].color = BpMuted;
                    BpSetLabel(_bpStationModuleStates[i], "未解锁  ·  先完成前置模块并达到交付要求");
                    BpSetLabel(_bpStationModuleButtons[i], "未解锁"); BpSkin(_bpStationActionButtons[i], _bpStationActionBg[i], "ui_button_dark", false); _bpStationModuleButtons[i].color = BpMuted;
                }
            }
        }

        private void BpRefreshContracts(PipelineOrchestrator o)
        {
            ContractBoard board = o.Contracts; int active = 0, ready = 0;
            for (int i = 0; i < 3; i++)
            {
                ActiveContract c = i < board.Slots.Count ? board.Slots[i] : null; Button b = _bpContractActionButtons[i]; bool can = c != null && c.IsCompleted;
                if (c == null)
                {
                    BpSetLabel(_bpContractNames[i], "等待新任务"); _bpContractNames[i].color = BpMuted;
                    BpSetLabel(_bpContractMeta[i], "任务栏正在匹配新的商业订单"); BpSetLabel(_bpContractRewards[i], "—"); _bpContractRewards[i].color = BpMuted;
                    _bpContractProgress[i].rectTransform.sizeDelta = new Vector2(0f, 5f);
                    BpSetLabel(_bpContractButtons[i], "暂无任务"); BpSkin(b, _bpContractActionBg[i], "ui_button_dark", false); _bpContractButtons[i].color = BpMuted; continue;
                }
                active++; if (c.IsCompleted) { ready++; }
                ContractConfig cfg = c.Config;
                BpSetLabel(_bpContractNames[i], cfg.Name); _bpContractNames[i].color = BpInk;
                BpSetLabel(_bpContractMeta[i], c.IsCompleted ? "任务目标已达成  ·  请返回星港领取报酬" : "任务进度 " + c.Progress + " / " + cfg.RequiredLaunchCount + "   ·   剩余 " + BpClock(c.RemainingSeconds));
                _bpContractMeta[i].color = c.IsCompleted ? BpGreen : BpMuted;
                BpSetLabel(_bpContractRewards[i], "报酬 " + BpMoney(o.Economy.IncomeCash(cfg.RewardFunds)) + "   ·   声誉 +" + o.Economy.IncomeValue(cfg.RewardReputation).ToString("0.#") + "   ·   科研 +" + o.Economy.ScienceRewardValue(cfg.RewardScience).ToString("0.#"));
                _bpContractRewards[i].color = c.IsCompleted ? BpGoldHot : BpGold;
                double p = Math.Max(0.0, Math.Min(1.0, c.ProgressFraction)); _bpContractProgress[i].rectTransform.sizeDelta = new Vector2(654f * (float)p, 5f);
                if (c.IsCompleted)
                {
                    BpSetLabel(_bpContractButtons[i], "领取奖励"); BpSkin(b, _bpContractActionBg[i], "ui_button_green", can); _bpContractButtons[i].color = can ? new Color(0.025f, 0.10f, 0.075f, 1f) : BpMuted;
                }
                else
                {
                    BpSetLabel(_bpContractButtons[i], "进行中  " + c.Progress + "/" + cfg.RequiredLaunchCount); BpSkin(b, _bpContractActionBg[i], "ui_button_dark", false); _bpContractButtons[i].color = BpGoldHot;
                }
            }
            BpSetLabel(_bpContractSummary, "任务栏  ·  " + active + " 项进行中" + (ready > 0 ? "  ·  " + ready + " 项待领取" : ""));
            bool hasUnfinished = false;
            for (int i = 0; i < board.Slots.Count; i++) { ActiveContract c = board.Slots[i]; if (c != null && !c.IsCompleted) { hasUnfinished = true; break; } }
            bool refresh = hasUnfinished && board.CanRefreshWithAd && (_contractsAdButton == null || _contractsAdButton.interactable);
            BpSkin(_bpContractRefreshButton, _bpContractRefreshButton != null ? _bpContractRefreshButton.targetGraphic as Image : null, refresh ? "ui_button_dark" : "ui_button_dark", refresh);
            BpSetLabel(_bpContractRefreshLabel, refresh ? "观看广告刷新" : board.AdRefreshCooldownRemainingSec > 0.0 ? "冷却中 " + BpClock(board.AdRefreshCooldownRemainingSec) : "暂不可刷新");
            _bpContractRefreshLabel.color = refresh ? BpGoldHot : BpMuted;
            BpSetLabel(_bpContractEmpty, active == 0 ? "暂无进行中的订单，可等待自动刷新或自愿观看广告刷新任务栏。" : "");
        }

        private void BpRefreshCrew(PipelineOrchestrator o)
        {
            AstronautRoster roster = o.Roster; bool certified = o.IsCrewedActiveRocketCertified; bool crewed = o.CrewedModeEnabled;
            BpSetLabel(_bpCrewSummary, "乘员名册  ·  已招募 " + roster.RecruitedCount + " / " + roster.Records.Count + "   ·   已分配 " + roster.AssignedCount + " / " + roster.MaxAssignedSlots + "   ·   驻站 " + roster.StationedCount);
            BpSetLabel(_bpCrewCertLabel, certified ? (crewed ? "载人认证已通过  ·  当前为载人飞行模式" : "载人认证已通过  ·  当前为无人货运模式") : "载人认证未通过  ·  需完成乘员舱与逃逸塔升级");
            _bpCrewCertLabel.color = certified ? (crewed ? BpGoldHot : BpGreen) : BpMuted;
            bool canToggle = _crewedModeToggleButton != null && _crewedModeToggleButton.interactable;
            BpSkin(_bpCrewCertButton, _bpCrewCertBg, certified && crewed ? "ui_button_gold" : "ui_button_dark", canToggle && certified);
            BpSetLabel(_bpCrewCertLabelDummy, certified ? (crewed ? "切换无人模式" : "切换载人模式") : "尚未认证");
            _bpCrewCertLabelDummy.color = certified && crewed ? new Color(0.11f, 0.075f, 0.02f, 1f) : certified ? BpInk : BpMuted;
            string[] roles = { "指令长", "飞行专家", "载荷科学家", "空间工程师" };
            IReadOnlyList<AstronautRecord> records = roster.Records;
            for (int i = 0; i < 4; i++)
            {
                AstronautRecord r = i < records.Count ? records[i] : null;
                if (r == null) { BpSetLabel(_bpCrewNames[i], "—"); BpSetLabel(_bpCrewRoles[i], "—"); BpSetLabel(_bpCrewStates[i], "暂无数据"); BpSkin(_bpCrewPrimaryButtons[i], _bpCrewPrimaryBg[i], "ui_button_dark", false); BpSkin(_bpCrewAssignButtons[i], _bpCrewAssignBg[i], "ui_button_dark", false); continue; }
                int roleIndex = (int)r.Role; string role = roleIndex >= 0 && roleIndex < roles.Length ? roles[roleIndex] : r.Role.ToString();
                BpSetLabel(_bpCrewNames[i], r.Config.Name); BpSetLabel(_bpCrewRoles[i], role + "  ·  Lv." + r.Level + " / " + r.MaxLevel);
                string state = !r.IsRecruited ? "待招募" : r.IsStationed ? "驻站中" : r.IsAssigned ? "已分配" : "待命";
                BpSetLabel(_bpCrewStates[i], state); _bpCrewStates[i].color = !r.IsRecruited ? BpMuted : r.IsStationed ? BpGoldHot : r.IsAssigned ? BpGreen : BpCyan;
                bool canPrimary = _officerPrimaryButtons[i] != null && _officerPrimaryButtons[i].interactable;
                bool maxed = r.Level >= r.MaxLevel;
                if (!r.IsRecruited)
                {
                    BpSetLabel(_bpCrewPrimaryLabels[i], "招募  " + BpMoney(r.TrainingFundsCost)); BpSkin(_bpCrewPrimaryButtons[i], _bpCrewPrimaryBg[i], canPrimary ? "ui_button_green" : "ui_button_dark", canPrimary); _bpCrewPrimaryLabels[i].color = canPrimary ? new Color(0.025f, 0.10f, 0.075f, 1f) : BpMuted;
                }
                else if (maxed)
                {
                    BpSetLabel(_bpCrewPrimaryLabels[i], "已满级"); BpSkin(_bpCrewPrimaryButtons[i], _bpCrewPrimaryBg[i], "ui_button_dark", false); _bpCrewPrimaryLabels[i].color = BpGoldHot;
                }
                else
                {
                    BpSetLabel(_bpCrewPrimaryLabels[i], "训练  " + BpMoney(r.TrainingFundsCost)); BpSkin(_bpCrewPrimaryButtons[i], _bpCrewPrimaryBg[i], canPrimary ? "ui_button_gold" : "ui_button_dark", canPrimary); _bpCrewPrimaryLabels[i].color = canPrimary ? new Color(0.11f, 0.075f, 0.02f, 1f) : BpGoldHot;
                }
                _bpCrewPrimaryLabels[i].enableAutoSizing = true; _bpCrewPrimaryLabels[i].fontSizeMin = 16f; _bpCrewPrimaryLabels[i].fontSizeMax = 22f;
                bool canAssign = r.IsRecruited && !r.IsStationed && _officerAssignButtons[i] != null && _officerAssignButtons[i].interactable;
                BpSetLabel(_bpCrewAssignLabels[i], !r.IsRecruited ? "未入职" : r.IsStationed ? "驻站中" : r.IsAssigned ? "撤回" : "分配");
                BpSkin(_bpCrewAssignButtons[i], _bpCrewAssignBg[i], canAssign ? "ui_button_blue" : "ui_button_dark", canAssign);
                _bpCrewAssignLabels[i].color = canAssign ? new Color(0.025f, 0.08f, 0.12f, 1f) : BpMuted;
            }
        }

        private void BpRefreshSupply(PipelineOrchestrator o)
        {
            bool overclock = o.IsOverclockActive; double remaining = o.OverclockRemainingSec; bool canOver = _overclockButton != null && _overclockButton.interactable;
            BpSetLabel(_bpOverclockStatus, overclock ? "全厂 2× 生效中  ·  剩余 " + BpClock(remaining) : "激励广告可选  ·  资源产出提速");
            _bpOverclockStatus.color = overclock ? BpGoldHot : BpMuted;
            BpSetLabel(_bpShopOverclockLabel, overclock ? "延长超频" : "启动超频"); BpSkin(_bpShopOverclockButton, _bpShopOverclockButton != null ? _bpShopOverclockButton.targetGraphic as Image : null, canOver ? "ui_button_gold" : "ui_button_dark", canOver); _bpShopOverclockLabel.color = canOver ? new Color(0.11f, 0.075f, 0.02f, 1f) : BpGoldHot;
            bool canOffline = _offlineRewardedButton != null && _offlineRewardedButton.interactable;
            BpSetLabel(_bpShopOfflineStatus, canOffline ? "有待领取的离线收益  ·  可自愿选择双倍" : "当前没有可领取的离线收益"); _bpShopOfflineStatus.color = canOffline ? BpCyan : BpMuted;
            BpSetLabel(_bpShopOfflineButtonLabel, "领取双倍"); BpSkin(_bpShopOfflineButton, _bpShopOfflineButton != null ? _bpShopOfflineButton.targetGraphic as Image : null, canOffline ? "ui_button_blue" : "ui_button_dark", canOffline); _bpShopOfflineButtonLabel.color = canOffline ? new Color(0.025f, 0.08f, 0.12f, 1f) : BpMuted;
            bool canRefresh = _contractsAdButton != null && _contractsAdButton.interactable; double cooldown = o.Contracts.AdRefreshCooldownRemainingSec;
            BpSetLabel(_bpShopContractStatus, cooldown > 0.0 ? "冷却中  ·  剩余 " + BpClock(cooldown) : "激励广告可选  ·  刷新当前任务栏"); _bpShopContractStatus.color = cooldown > 0.0 ? BpMuted : BpGoldHot;
            BpSetLabel(_bpShopRefreshButtonLabel, canRefresh ? "刷新合同" : cooldown > 0.0 ? "冷却中" : "暂不可用"); BpSkin(_bpShopContractButton, _bpShopContractButton != null ? _bpShopContractButton.targetGraphic as Image : null, "ui_button_dark", canRefresh); _bpShopRefreshButtonLabel.color = canRefresh ? BpGoldHot : BpMuted;
            bool haptics = _saveManager != null && _saveManager.HapticsEnabled; bool canHaptics = _hapticsButton != null && _hapticsButton.interactable;
            BpSetLabel(_bpHapticsLabel, haptics ? "当前：已开启  ·  关键操作有轻触反馈" : "当前：已关闭  ·  不发送设备震动"); _bpHapticsLabel.color = haptics ? BpGreen : BpMuted;
            BpSetLabel(_bpShopHapticsButtonLabel, haptics ? "关闭震动" : "开启震动"); BpSkin(_bpShopHapticsButton, _bpShopHapticsButton != null ? _bpShopHapticsButton.targetGraphic as Image : null, "ui_button_dark", canHaptics); _bpShopHapticsButtonLabel.color = BpInk;
            bool pending = o.HasPendingFlightBonusOffer;
            BpSetLabel(_bpShopFlightStatus, pending ? "结算奖励翻倍已就绪  ·  请在结算界面确认" : "试飞或精准回收完成后  ·  可在结算时自愿选择"); _bpShopFlightStatus.color = pending ? BpGoldHot : BpMuted;
            BpSetLabel(_bpShopFlightButtonLabel, pending ? "待确认" : "结算时可选"); _bpShopFlightButton.interactable = false; _bpShopFlightButtonLabel.color = BpMuted;
        }
        private void BpRefreshSettings(PipelineOrchestrator o)
        {
            if (_bpSettingsOverlay == null || !_bpSettingsOverlay.activeSelf) { return; }
            bool bgm = _saveManager == null || _saveManager.BgmEnabled;
            bool sfx = _saveManager == null || _saveManager.SfxEnabled;
            BpSetLabel(_bpSettingsBgmLabel, bgm ? "已开启" : "已关闭"); _bpSettingsBgmLabel.color = bgm ? BpCyan : BpMuted;
            BpSetLabel(_bpSettingsAudioLabel, sfx ? "已开启" : "已关闭"); _bpSettingsAudioLabel.color = sfx ? BpCyan : BpMuted;
            bool haptics = _saveManager == null || _saveManager.HapticsEnabled; bool can = _hapticsButton == null || _hapticsButton.interactable;
            BpSetLabel(_bpSettingsHapticsLabel, haptics ? "已开启" : "已关闭"); _bpSettingsHapticsLabel.color = haptics ? BpGreen : BpMuted;
            if (_bpSettingsHapticsButton != null) { _bpSettingsHapticsButton.interactable = can; }
        }
    }
}
