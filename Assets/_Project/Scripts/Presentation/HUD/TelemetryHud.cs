using System;
using Starbase.Data;
using Starbase.Data.Configuration;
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
    /// <summary>Runtime-built uGUI HUD. Only change-detected text and pooled payout labels are written.</summary>
    public sealed class TelemetryHud
    {
        private readonly PresentationRules _rules;
        private readonly PresentationPaletteConfig _palette;
        private readonly TelemetryViewModel _telemetry = new TelemetryViewModel();
        private readonly Camera _camera;
        private readonly GameObject _canvasRoot;
        private readonly RectTransform _popupLayer;
        private readonly ObjectPool<PooledPopupView> _popups;
        private readonly TextMeshProUGUI _fundsValue;
        private readonly TextMeshProUGUI _scienceValue;
        private readonly TextMeshProUGUI _bottleneckValue;
        private readonly TextMeshProUGUI _vabRpmValue;
        private readonly TextMeshProUGUI _padRpmValue;
        private readonly TextMeshProUGUI _recoveryRpmValue;
        private readonly Button _vabButton;
        private readonly Button _padButton;
        private readonly Button _recoveryButton;
        private readonly TextMeshProUGUI _vabButtonLabel;
        private readonly TextMeshProUGUI _padButtonLabel;
        private readonly TextMeshProUGUI _recoveryButtonLabel;
        private readonly Color _hudText;
        private readonly Color _amber;
        private readonly Color _green;
        private readonly Color _red;
        private readonly Color _cyan;
        private readonly Color _orange;
        private BigDouble _vabCostCache;
        private BigDouble _padCostCache;
        private BigDouble _recoveryCostCache;
        private bool _costCacheValid;
        private double _refreshTimer;
        private bool _forceRefresh;
        private PipelineOrchestrator _boundOrchestrator;
        private FixedTextBuffer _vabLine;
        private FixedTextBuffer _padLine;
        private FixedTextBuffer _recoveryLine;
        private FixedTextBuffer _vabCostLine;
        private FixedTextBuffer _padCostLine;
        private FixedTextBuffer _recoveryCostLine;

        public TelemetryHud(Transform parent, Camera camera, PresentationRules rules, TMP_FontAsset font)
        {
            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
            _palette = rules.Palette;
            _camera = camera ?? throw new ArgumentNullException(nameof(camera));
            if (font == null) { throw new InvalidOperationException("TMP default font is missing. Import TMP Essential Resources first."); }
            PresentationHudConfig h = rules.Hud;
            _hudText = StageMaterials.ParseColor(_palette.HudText, "hudText");
            _amber = StageMaterials.ParseColor(_palette.Amber, "amber");
            _green = StageMaterials.ParseColor(_palette.Green, "green");
            _red = StageMaterials.ParseColor(_palette.Red, "red");
            _cyan = StageMaterials.ParseColor(_palette.Cyan, "cyan");
            _orange = StageMaterials.ParseColor(_palette.Orange, "orange");

            _canvasRoot = new GameObject("TelemetryCanvas", typeof(RectTransform), typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            _canvasRoot.transform.SetParent(parent, false);
            Canvas canvas = _canvasRoot.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.pixelPerfect = false;
            CanvasScaler scaler = _canvasRoot.GetComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2((float)h.ReferenceWidth, (float)h.ReferenceHeight);
            // Expand fits the complete 1080x1920 authored composition on both portrait devices
            // and the wider Free Aspect Editor window without letting the top and bottom decks overlap.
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
            Anchor(topAccent.rectTransform, 0f, 0f, 1f, 0f, 0f, 0f, 0f, -(float)h.PanelHeight + 4f);
            // Stretch a thin rail across the top edge of the panel.
            topAccent.rectTransform.anchorMin = new Vector2(0f, 1f); topAccent.rectTransform.anchorMax = new Vector2(1f, 1f);
            topAccent.rectTransform.offsetMin = new Vector2(0f, -4f); topAccent.rectTransform.offsetMax = Vector2.zero;

            TextMeshProUGUI title = MakeText(top.transform, "Title", font, (float)h.TitleFontSize, _amber, TextAlignmentOptions.Left, "STARBASE  /  FLIGHT OPERATIONS");
            title.fontStyle = FontStyles.Bold;
            Anchor(title.rectTransform, 0f, 0.68f, 1f, 1f, pad, 0f, pad, 8f);
            TextMeshProUGUI fundsLabel = MakeText(top.transform, "FundsLabel", font, (float)h.LabelFontSize, StageMaterials.ParseColor(_palette.HudMuted, "hudMuted"), TextAlignmentOptions.Left, "FUNDS");
            Anchor(fundsLabel.rectTransform, 0f, 0.47f, 0.38f, 0.68f, pad, 0f, 4f, 4f);
            _fundsValue = MakeText(top.transform, "FundsValue", font, (float)h.ValueFontSize, _hudText, TextAlignmentOptions.Left, "$0.00");
            _fundsValue.fontStyle = FontStyles.Bold;
            Anchor(_fundsValue.rectTransform, 0f, 0.08f, 0.38f, 0.47f, pad, 0f, 4f, 0f);
            TextMeshProUGUI scienceLabel = MakeText(top.transform, "ScienceLabel", font, (float)h.LabelFontSize, StageMaterials.ParseColor(_palette.HudMuted, "hudMuted"), TextAlignmentOptions.Left, "RESEARCH");
            Anchor(scienceLabel.rectTransform, 0.38f, 0.47f, 0.64f, 0.68f, pad, 0f, 4f, 4f);
            _scienceValue = MakeText(top.transform, "ScienceValue", font, (float)h.ValueFontSize, _cyan, TextAlignmentOptions.Left, "0.0 RP");
            _scienceValue.fontStyle = FontStyles.Bold;
            Anchor(_scienceValue.rectTransform, 0.38f, 0.08f, 0.64f, 0.47f, pad, 0f, 4f, 0f);
            TextMeshProUGUI bottleneckLabel = MakeText(top.transform, "BottleneckLabel", font, (float)h.LabelFontSize, StageMaterials.ParseColor(_palette.HudMuted, "hudMuted"), TextAlignmentOptions.Left, "FLOW STATUS");
            Anchor(bottleneckLabel.rectTransform, 0.64f, 0.47f, 1f, 0.68f, pad, 0f, pad, 4f);
            _bottleneckValue = MakeText(top.transform, "BottleneckValue", font, (float)h.SmallFontSize + 4f, _green, TextAlignmentOptions.Left, "BALANCED / 1.10x");
            _bottleneckValue.fontStyle = FontStyles.Bold;
            Anchor(_bottleneckValue.rectTransform, 0.64f, 0.08f, 1f, 0.47f, pad, 0f, pad, 0f);

            // A narrow manifest ribbon keeps the three live facility rates visible above the control deck.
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

            Image bottom = MakePanel(_canvasRoot.transform, "FactoryControlDeck", _palette.HudPanel);
            RectTransform bottomRect = bottom.rectTransform;
            bottomRect.anchorMin = new Vector2(0f, 0f); bottomRect.anchorMax = new Vector2(1f, 0f); bottomRect.pivot = new Vector2(0.5f, 0f);
            bottomRect.anchoredPosition = new Vector2(0f, (float)h.BottomMargin);
            bottomRect.sizeDelta = new Vector2(-2f * (float)h.SideMargin, (float)h.BottomPanelHeight);
            Image bottomRail = MakePanel(bottom.transform, "ControlRail", _palette.HudBorder);
            bottomRail.rectTransform.anchorMin = new Vector2(0f, 1f); bottomRail.rectTransform.anchorMax = new Vector2(1f, 1f);
            bottomRail.rectTransform.offsetMin = new Vector2(0f, -3f); bottomRail.rectTransform.offsetMax = Vector2.zero;
            TextMeshProUGUI deckTitle = MakeText(bottom.transform, "DeckTitle", font, (float)h.SmallFontSize, _amber, TextAlignmentOptions.Left, "FACTORY CONTROL  //  SPEED UPGRADES");
            Anchor(deckTitle.rectTransform, 0f, 1f, 1f, 1f, pad, 0f, pad, -(float)h.Padding);
            deckTitle.rectTransform.pivot = new Vector2(0.5f, 1f);
            deckTitle.rectTransform.offsetMin = new Vector2(pad, -(float)h.Padding - (float)h.SmallFontSize * 1.4f);
            deckTitle.rectTransform.offsetMax = new Vector2(-pad, -(float)h.Padding * 0.4f);

            float rowHeight = (float)h.FactoryRowHeight;
            float rowStart = (float)h.Padding * 2f + (float)h.SmallFontSize;
            CreateFactoryRow(bottom.transform, font, "VabRow", "VAB  /  FABRICATION SPEED", rowStart, rowHeight, out _vabButton, out _vabButtonLabel);
            CreateFactoryRow(bottom.transform, font, "PadRow", "LAUNCH PAD  /  LAUNCH PREPARATION", rowStart + rowHeight, rowHeight, out _padButton, out _padButtonLabel);
            CreateFactoryRow(bottom.transform, font, "RecoveryRow", "RECOVERY  /  BOOSTER PROCESSING", rowStart + rowHeight * 2f, rowHeight, out _recoveryButton, out _recoveryButtonLabel);

            RectTransform canvasRect = _canvasRoot.GetComponent<RectTransform>();
            GameObject popupLayer = new GameObject("PooledYieldLayer", typeof(RectTransform));
            popupLayer.transform.SetParent(_canvasRoot.transform, false);
            _popupLayer = popupLayer.GetComponent<RectTransform>();
            _popupLayer.anchorMin = Vector2.zero; _popupLayer.anchorMax = Vector2.one; _popupLayer.offsetMin = Vector2.zero; _popupLayer.offsetMax = Vector2.zero;
            Color yieldColor = _amber;
            Color recoveredColor = _green;
            Color salvageColor = _orange;
            Color alertColor = _red;
            Color infoColor = _cyan;
            _popups = new ObjectPool<PooledPopupView>(
                rules.Pools.PopupCount,
                () => CreatePopup(font),
                null,
                PooledPopupView.Hide);
            _vabLine = new FixedTextBuffer(48);
            _padLine = new FixedTextBuffer(48);
            _recoveryLine = new FixedTextBuffer(48);
            _vabCostLine = new FixedTextBuffer(48);
            _padCostLine = new FixedTextBuffer(48);
            _recoveryCostLine = new FixedTextBuffer(48);
            _vabLine.Append("VAB   ");
            _padLine.Append("PAD   ");
            _recoveryLine.Append("RECOVERY   ");
        }

        public TelemetryViewModel Telemetry { get { return _telemetry; } }

        public void Bind(PipelineOrchestrator orchestrator)
        {
            _boundOrchestrator = orchestrator ?? throw new ArgumentNullException(nameof(orchestrator));
            _vabButton.onClick.AddListener(UpgradeVab);
            _padButton.onClick.AddListener(UpgradePad);
            _recoveryButton.onClick.AddListener(UpgradeRecovery);
            _forceRefresh = true;
        }

        public void RequestRefresh() { _forceRefresh = true; }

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
        }

        public void SpawnPopup(Vector3 worldPosition, string text, PopupTone tone)
        {
            if (string.IsNullOrEmpty(text)) { return; }
            PooledPopupView popup = AcquirePopup(worldPosition, tone);
            if (popup == null) { return; }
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

        private PooledPopupView AcquirePopup(Vector3 worldPosition, PopupTone tone)
        {
            PooledPopupView popup = _popups.Acquire();
            if (popup == null) { return null; }
            Vector3 screen = _camera.WorldToScreenPoint(worldPosition);
            Vector2 local;
            RectTransformUtility.ScreenPointToLocalPointInRectangle(_popupLayer, new Vector2(screen.x, screen.y), null, out local);
            popup.Age = 0f;
            popup.Duration = (float)_rules.Timing.PopupDurationSec;
            popup.Rise = (float)_rules.Timing.PopupRise;
            popup.StartAnchoredPosition = local;
            popup.Rect.anchoredPosition = local;
            popup.Label.color = ToneColor(tone);
            return popup;
        }

        public void Dispose()
        {
            if (_boundOrchestrator != null)
            {
                _vabButton.onClick.RemoveListener(UpgradeVab);
                _padButton.onClick.RemoveListener(UpgradePad);
                _recoveryButton.onClick.RemoveListener(UpgradeRecovery);
                _boundOrchestrator = null;
            }
            if (_canvasRoot != null) { UnityEngine.Object.Destroy(_canvasRoot); }
        }

        private void UpgradeVab()
        {
            if (_boundOrchestrator != null && _boundOrchestrator.Vab.TryUpgradeSpeed()) { _forceRefresh = true; }
        }
        private void UpgradePad()
        {
            if (_boundOrchestrator != null && _boundOrchestrator.Launch.TryUpgradeSpeed()) { _forceRefresh = true; }
        }
        private void UpgradeRecovery()
        {
            if (_boundOrchestrator != null && _boundOrchestrator.Recovery.TryUpgradeSpeed()) { _forceRefresh = true; }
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
            if (orchestrator == null) { return; }
            if (!_costCacheValid || !_vabCostCache.Equals(orchestrator.Vab.SpeedUpgradeCost))
            { _vabCostCache = orchestrator.Vab.SpeedUpgradeCost; WriteCost(_vabButtonLabel, ref _vabCostLine, _vabCostCache); _costCacheValid = true; }
            if (!_padCostCache.Equals(orchestrator.Launch.SpeedUpgradeCost))
            { _padCostCache = orchestrator.Launch.SpeedUpgradeCost; WriteCost(_padButtonLabel, ref _padCostLine, _padCostCache); }
            if (!_recoveryCostCache.Equals(orchestrator.Recovery.SpeedUpgradeCost))
            { _recoveryCostCache = orchestrator.Recovery.SpeedUpgradeCost; WriteCost(_recoveryButtonLabel, ref _recoveryCostLine, _recoveryCostCache); }
            BigDouble cash = orchestrator.Economy.Cash;
            _vabButton.interactable = orchestrator.Vab.SpeedLevel < orchestrator.Vab.MaxLevel && cash >= orchestrator.Vab.SpeedUpgradeCost;
            _padButton.interactable = orchestrator.Launch.SpeedLevel < orchestrator.Launch.MaxLevel && cash >= orchestrator.Launch.SpeedUpgradeCost;
            _recoveryButton.interactable = orchestrator.Recovery.SpeedLevel < orchestrator.Recovery.MaxLevel && cash >= orchestrator.Recovery.SpeedUpgradeCost;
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

        private static void WriteCost(TextMeshProUGUI label, ref FixedTextBuffer line, BigDouble cost)
        {
            line.Clear();
            line.Append("UPGRADE  ");
            line.AppendCurrency(cost);
            label.SetCharArray(line.Raw, 0, line.Length);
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
            rect.sizeDelta = new Vector2((float)_rules.Hud.ReferenceWidth * 0.5f, (float)_rules.Hud.ValueFontSize * 1.5f);
            TextMeshProUGUI label = MakeText(root.transform, "Text", font, (float)_rules.Hud.ValueFontSize, _amber, TextAlignmentOptions.Center, "");
            label.fontStyle = FontStyles.Bold;
            Anchor(label.rectTransform, 0f, 0f, 1f, 1f, 0f, 0f, 0f, 0f);
            root.SetActive(false);
            return new PooledPopupView(root, rect, label);
        }

        private void CreateFactoryRow(Transform parent, TMP_FontAsset font, string name, string caption, float top, float height, out Button button, out TextMeshProUGUI buttonLabel)
        {
            PresentationHudConfig h = _rules.Hud;
            float pad = (float)h.Padding;
            Image row = MakePanel(parent, name, _palette.HudButtonDisabled);
            RectTransform rr = row.rectTransform;
            rr.anchorMin = new Vector2(0f, 1f); rr.anchorMax = new Vector2(1f, 1f); rr.pivot = new Vector2(0.5f, 1f);
            rr.anchoredPosition = new Vector2(0f, -top); rr.sizeDelta = new Vector2(-2f * pad, height - pad * 0.3f);
            Color rowColor = row.color; rowColor.a = 0.42f; row.color = rowColor;
            TextMeshProUGUI captionText = MakeText(row.transform, name + "Caption", font, (float)h.SmallFontSize, _hudText, TextAlignmentOptions.Left, caption);
            Anchor(captionText.rectTransform, 0f, 0f, 1f, 1f, pad, 0f, (float)h.ButtonWidth + pad * 2f, 0f);
            Image buttonImage = MakePanel(row.transform, name + "Button", _palette.HudButton);
            RectTransform br = buttonImage.rectTransform;
            br.anchorMin = new Vector2(1f, 0.5f); br.anchorMax = new Vector2(1f, 0.5f); br.pivot = new Vector2(1f, 0.5f);
            br.anchoredPosition = new Vector2(-pad * 0.5f, 0f); br.sizeDelta = new Vector2((float)h.ButtonWidth, height - pad);
            button = buttonImage.gameObject.AddComponent<Button>();
            button.targetGraphic = buttonImage;
            ColorBlock colors = button.colors;
            colors.normalColor = StageMaterials.ParseColor(_palette.HudButton, "hudButton");
            colors.highlightedColor = StageMaterials.ParseColor(_palette.Cyan, "cyan");
            colors.pressedColor = StageMaterials.ParseColor(_palette.Orange, "orange");
            colors.selectedColor = colors.highlightedColor;
            colors.disabledColor = StageMaterials.ParseColor(_palette.HudButtonDisabled, "hudButtonDisabled");
            colors.colorMultiplier = 1f;
            colors.fadeDuration = 0.06f;
            button.colors = colors;
            buttonImage.color = Color.white;
            buttonLabel = MakeText(buttonImage.transform, name + "ButtonText", font, (float)h.ButtonFontSize, Color.white, TextAlignmentOptions.Center, "UPGRADE");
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

        private static void Anchor(RectTransform rect, float minX, float minY, float maxX, float maxY, float left, float bottom, float right, float top)
        {
            rect.anchorMin = new Vector2(minX, minY); rect.anchorMax = new Vector2(maxX, maxY);
            rect.offsetMin = new Vector2(left, bottom); rect.offsetMax = new Vector2(-right, -top);
        }
    }
}
