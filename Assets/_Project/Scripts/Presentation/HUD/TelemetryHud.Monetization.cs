using System;
using Starbase.Data.Configuration;
using Starbase.Gameplay;
using Starbase.Platform;
using Starbase.Presentation.Telemetry;
using Starbase.Simulation.Pipeline;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

namespace Starbase.Presentation.HUD
{
    /// <summary>
    /// Voluntary IAA surface: overclock status/countdown, haptics opt-out, age rating label and
    /// non-blocking fallback toast. All per-frame text is written into FixedTextBuffers.
    /// </summary>
    public sealed partial class TelemetryHud
    {
        private Button _overclockButton;
        private TextMeshProUGUI _overclockLabel;
        private TextMeshProUGUI _overclockStatusValue;
        private TextMeshProUGUI _ageRatingLabel;
        private Button _hapticsButton;
        private TextMeshProUGUI _hapticsLabel;
        private TextMeshProUGUI _toastText;
        private GameObject _toastRoot;
        private FixedTextBuffer _overclockLine;
        private FixedTextBuffer _hapticsLine;
        private FixedTextBuffer _toastLine;
        private int _shownOverclockSeconds = -1;
        private bool _shownOverclockActive;
        private bool _shownOverclockStackable;
        private int _shownToastRevision = -1;
        private float _toastRemainingSec;
        private bool _ageLabelBound;

        private const float StripHeight = 188f;
        private const float StripInset = 20f;
        private Image _monetizationStrip;

        /// <summary>Authored portrait strip directly below MilestoneProgressPanel; exposed for geometry probes.</summary>
        public GameObject MonetizationStrip { get { return _monetizationStrip != null ? _monetizationStrip.gameObject : null; } }
        public Button OverclockButton { get { return _overclockButton; } }
        public Button HapticsButton { get { return _hapticsButton; } }
        public TextMeshProUGUI AgeRatingText { get { return _ageRatingLabel; } }
        public TextMeshProUGUI OverclockStatusText { get { return _overclockStatusValue; } }
        public GameObject AdFallbackToast { get { return _toastRoot; } }
        public TextMeshProUGUI AdFallbackToastText { get { return _toastText; } }

        public Button GetDrawerTabButton(int index)
        {
            switch (index)
            {
                case 0: return _manualFlightButton;
                case 1: return _crewTabButton;
                case 2: return _contractsTabButton;
                case 3: return _humanRatingTabButton;
                case 4: return _assemblyTabButton;
                case 5: return _facilitiesTabButton;
                case 6: return _zoneToggleButton;
                case 7: return _stationTabButton;
                default: return null;
            }
        }

        public TextMeshProUGUI GetDrawerTabLabel(int index)
        {
            switch (index)
            {
                case 0: return _manualFlightLabel;
                case 1: return _crewTabLabel;
                case 2: return _contractsTabLabel;
                case 3: return _humanRatingTabLabel;
                case 4: return _assemblyTabLabel;
                case 5: return _facilitiesTabLabel;
                case 6: return _zoneToggleLabel;
                case 7: return _stationTabLabel;
                default: return null;
            }
        }

        private void InitializeMonetizationUi(TMP_FontAsset font)
        {
            Transform root = _offlineModal.transform.parent;
            _overclockLine = new FixedTextBuffer(64);
            _hapticsLine = new FixedTextBuffer(48);
            _toastLine = new FixedTextBuffer(160);
            PresentationHudConfig h = _rules.Hud;
            PresentationMilestoneHudConfig milestone = _rules.MilestoneHud;
            float sideMargin = (float)h.SideMargin;
            float ribbonHeight = (float)h.PanelHeight * 0.38f;
            float ribbonBottom = (float)h.TopMargin + (float)h.PanelHeight + 10f + ribbonHeight;
            float milestoneTop = ribbonBottom + (float)milestone.PanelGap;
            float milestoneBottom = milestoneTop + (float)milestone.PanelHeight;
            float stripTop = milestoneBottom + (float)milestone.PanelGap;
            float stripWidth = (float)h.ReferenceWidth - 2f * sideMargin;
            _monetizationStrip = MakePanel(root, "MonetizationStrip", _palette.HudPanel);
            AnchorAt(_monetizationStrip.rectTransform, sideMargin, stripTop, stripWidth, StripHeight);
            Image stripRail = MakePanel(_monetizationStrip.transform, "MonetizationRail", _palette.Amber);
            AnchorAt(stripRail.rectTransform, 0f, 0f, 5f, StripHeight);

            float innerWidth = stripWidth - 2f * StripInset;
            _ageRatingLabel = MakeText(_monetizationStrip.transform, "AgeRatingLabel", font, 26f, _amber, TextAlignmentOptions.MidlineLeft, "CADPA 12+");
            AnchorAt(_ageRatingLabel.rectTransform, StripInset, 10f, innerWidth, 38f);
            _ageRatingLabel.characterSpacing = 1.5f;
            _ageRatingLabel.overflowMode = TextOverflowModes.Overflow;
            _overclockStatusValue = MakeText(_monetizationStrip.transform, "OverclockStatusValue", font, 27f, _cyan, TextAlignmentOptions.MidlineLeft, "");
            AnchorAt(_overclockStatusValue.rectTransform, StripInset, 52f, innerWidth, 40f);
            _overclockStatusValue.enableWordWrapping = false;
            _overclockStatusValue.fontStyle = FontStyles.Bold;
            _overclockStatusValue.overflowMode = TextOverflowModes.Overflow;
            float buttonTop = 100f;
            float buttonHeight = 76f;
            float hapticsWidth = 292f;
            float buttonGap = 16f;
            float overclockWidth = innerWidth - hapticsWidth - buttonGap;
            _overclockButton = CreateActionButton(_monetizationStrip.transform, font, "OverclockButton", StripInset, buttonTop, overclockWidth, buttonHeight, 26f,
                "OVERCLOCK 15M 2x · WATCH AD (OPTIONAL)", out _overclockLabel);
            _overclockButton.interactable = false;
            _hapticsButton = CreateActionButton(_monetizationStrip.transform, font, "HapticsToggleButton", StripInset + overclockWidth + buttonGap, buttonTop, hapticsWidth, buttonHeight, 24f,
                "VIBRATION: ON", out _hapticsLabel);
            _hapticsButton.interactable = false;

            GameObject toastGo = new GameObject("AdFallbackToast", typeof(RectTransform));
            toastGo.transform.SetParent(root, false);
            Image toastBack = toastGo.AddComponent<Image>();
            toastBack.color = _dark;
            toastBack.raycastTarget = false;
            float deckTop = (float)h.ReferenceHeight - (float)h.BottomMargin - ((float)h.BottomPanelHeight + DeckTabExtraHeight);
            AnchorAt(toastBack.rectTransform, 70f, deckTop - 104f, 940f, 88f);
            _toastRoot = toastBack.gameObject;
            _toastText = MakeText(toastBack.transform, "AdFallbackToastText", font, 24f, _hudText, TextAlignmentOptions.Center, "");
            _toastText.enableWordWrapping = false;
            RectTransform textRect = _toastText.rectTransform;
            textRect.anchorMin = Vector2.zero; textRect.anchorMax = Vector2.one; textRect.offsetMin = Vector2.zero; textRect.offsetMax = Vector2.zero;
            _toastRoot.SetActive(false);
        }

        private void WireMonetizationSaveManager()
        {
            _overclockButton.onClick.AddListener(HandleOverclockClicked);
            _hapticsButton.onClick.AddListener(HandleHapticsClicked);
            _overclockButton.interactable = true;
            _hapticsButton.interactable = true;
            _shownOverclockSeconds = -1;
            _shownHaptics = -1;
            _shownToastRevision = _saveManager.RewardedOutcomeRevision;
            _toastRoot.SetActive(false);
            _toastRemainingSec = 0f;
        }

        private void UnwireMonetizationSaveManager()
        {
            if (_overclockButton != null) { _overclockButton.onClick.RemoveListener(HandleOverclockClicked); }
            if (_hapticsButton != null) { _hapticsButton.onClick.RemoveListener(HandleHapticsClicked); }
            if (_overclockButton != null) { _overclockButton.interactable = false; }
            if (_hapticsButton != null) { _hapticsButton.interactable = false; }
            if (_toastRoot != null) { _toastRoot.SetActive(false); }
        }

        private void HandleOverclockClicked()
        {
            if (_saveManager == null) { return; }
            bool accepted = _saveManager.RequestOverclockReward(null);
            if (!accepted && _saveManager.RewardedOutcomeRevision == _shownToastRevision)
            {
                ShowAdToast(_saveManager.IsAnyAdInFlight ? "AD REQUEST BUSY · TRY AGAIN IN A MOMENT" : "OVERCLOCK AT 30M CAP · RESUME LATER");
            }
        }

        private void HandleHapticsClicked()
        {
            if (_saveManager == null) { return; }
            _saveManager.SetHapticsEnabled(!_saveManager.HapticsEnabled);
            _shownHaptics = -1;
        }

        private int _shownHaptics = -1;

        private void ShowAdToast(string message)
        {
            if (_toastRoot == null || string.IsNullOrEmpty(message)) { return; }
            _toastLine.Clear();
            _toastLine.Append(message);
            _toastText.SetCharArray(_toastLine.Raw, 0, _toastLine.Length);
            _toastRoot.SetActive(true);
            _toastRemainingSec = 3.2f;
        }

        private void RefreshMonetizationUi(float deltaTime, PipelineOrchestrator orchestrator)
        {
            if (_toastRoot != null && _toastRoot.activeSelf)
            {
                _toastRemainingSec -= deltaTime;
                if (_toastRemainingSec <= 0f) { _toastRoot.SetActive(false); }
            }
            if (orchestrator == null) { return; }
            if (!_ageLabelBound)
            {
                _ageLabelBound = true;
                _ageRatingLabel.text = orchestrator.Rules.Monetization.AgeRatingLabel;
            }
            double remaining = orchestrator.OverclockRemainingSec;
            bool active = orchestrator.IsOverclockActive;
            bool stackable = _saveManager != null && _saveManager.CanStackOverclock;
            int seconds = active ? (int)Math.Ceiling(remaining) : 0;
            if (seconds != _shownOverclockSeconds || active != _shownOverclockActive || stackable != _shownOverclockStackable || _shownOverclockSeconds < 0)
            {
                _shownOverclockSeconds = seconds;
                _shownOverclockActive = active;
                _shownOverclockStackable = stackable;
                _overclockLine.Clear();
                if (active)
                {
                    int minutes = seconds / 60;
                    int secs = seconds % 60;
                    _overclockLine.Append("OVERCLOCK x2  ");
                    _overclockLine.AppendInt(minutes);
                    _overclockLine.Append(':');
                    if (secs < 10) { _overclockLine.Append('0'); }
                    _overclockLine.AppendInt(secs);
                    if (stackable) { _overclockLine.Append("  ·  STACK +15M"); }
                }
                else
                {
                    _overclockLine.Append("OVERCLOCK READY  ");
                    _overclockLine.AppendInt((long)(orchestrator.Rules.Monetization.Overclock.DurationSec / 60.0));
                    _overclockLine.Append(":00  ·  VAB / PAD / RECOVERY x2");
                }
                _overclockStatusValue.SetCharArray(_overclockLine.Raw, 0, _overclockLine.Length);
            }
            if (_saveManager == null) { return; }
            int hapticState = _saveManager.HapticsEnabled ? 1 : 0;
            if (hapticState != _shownHaptics || _shownHaptics < 0)
            {
                _shownHaptics = hapticState;
                _hapticsLine.Clear();
                _hapticsLine.Append(hapticState == 1 ? "VIBRATION: ON" : "VIBRATION: OFF");
                _hapticsLabel.SetCharArray(_hapticsLine.Raw, 0, _hapticsLine.Length);
            }
            _overclockButton.interactable = !_saveManager.IsAnyAdInFlight && stackable;
            int revision = _saveManager.RewardedOutcomeRevision;
            if (revision != _shownToastRevision)
            {
                _shownToastRevision = revision;
                RewardedAdResult outcome = _saveManager.LastRewardedOutcome;
                if (outcome != RewardedAdResult.Completed)
                {
                    ShowAdToast(FallbackMessage(_saveManager.LastRewardedPlacement, outcome));
                }
            }
        }

        private static string FallbackMessage(string placement, RewardedAdResult outcome)
        {
            bool cancelled = outcome == RewardedAdResult.Cancelled;
            if (placement == RewardPlacements.OfflineEarningsX2)
            {
                return cancelled ? "OFFLINE 2x SKIPPED · BASE REWARD KEPT" : "REWARD VIDEO UNAVAILABLE · CLAIM BASE REWARD";
            }
            if (placement == RewardPlacements.FacilityOverclock15m)
            {
                return cancelled ? "OVERCLOCK CANCELLED · NO EFFECT · PLAY ON" : "OVERCLOCK VIDEO UNAVAILABLE · FACTORIES NORMAL";
            }
            if (placement == RewardPlacements.ContractRefresh)
            {
                return cancelled ? "CONTRACT REFRESH SKIPPED · OFFERS KEPT" : "REFRESH VIDEO UNAVAILABLE · CURRENT CONTRACTS KEPT";
            }
            if (placement == RewardPlacements.FlightRewardX2)
            {
                return cancelled ? "FLIGHT 2x SKIPPED · BASE PAYOUT BANKED" : "FLIGHT 2x VIDEO UNAVAILABLE · BASE PAYOUT BANKED";
            }
            return outcome == RewardedAdResult.Busy ? "AD REQUEST BUSY · TRY AGAIN IN A MOMENT" : "REWARD VIDEO UNAVAILABLE · NOTHING LOST";
        }
    }
}
