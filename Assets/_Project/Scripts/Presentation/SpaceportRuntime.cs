using System;
using System.Reflection;
using Starbase.Data.Configuration;
using Starbase.Gameplay;
using Starbase.Platform;
using Starbase.Presentation.Audio;
using Starbase.Presentation.HUD;
using Starbase.Presentation.Views;
using Starbase.Simulation.Flight;
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Recovery;
using TMPro;
using UnityEngine;

namespace Starbase.Presentation
{
    /// <summary>
    /// Owns the presentation composition. The pure simulation is always ticked first; all visual work is
    /// event driven and uses prebuilt pools. No asset or gameplay authority lives in this component.
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class SpaceportRuntime : MonoBehaviour, IDisposable
    {
        private PresentationRules _rules;
        private StageMaterials _materials;
        private StarbaseAudioEngine _audio;
        private SpaceportWorldView _world;
        private ZoneCameraDirector _zoneDirector;
        private FlightZoneView _flightZone;
        private OrbitalStationView _orbitalStationView;
        private TelemetryHud _hud;
        private ManualFlightOverlay _manualFlightOverlay;
        private PrecisionRecoveryOverlay _recoveryOverlay;
        private IPlatformService _platform;
        private PipelineOrchestrator _boundOrchestrator;
        private SaveManager _saveManager;
        private bool _updating;
        private bool _disposed;

        public bool IsBound { get { return _boundOrchestrator != null; } }
        public PresentationRules Rules { get { return _rules; } }
        public TelemetryHud Hud { get { return _hud; } }
        public StarbaseAudioEngine Audio { get { return _audio; } }
        public ManualFlightOverlay ManualFlightOverlay { get { return _manualFlightOverlay; } }
        public ManualFlightController ManualFlight { get { return _manualFlightOverlay != null ? _manualFlightOverlay.Controller : null; } }
        public bool IsManualFlightFocused { get { return _manualFlightOverlay != null && _manualFlightOverlay.IsFocused; } }
        public PrecisionRecoveryOverlay RecoveryOverlay { get { return _recoveryOverlay; } }
        public PrecisionRecoveryController Recovery { get { return _recoveryOverlay != null ? _recoveryOverlay.Controller : null; } }
        public bool IsRecoveryFocused { get { return _recoveryOverlay != null && _recoveryOverlay.IsFocused; } }
        public SpaceportWorldView World { get { return _world; } }
        public ZoneCameraDirector ZoneDirector { get { return _zoneDirector; } }
        public FlightZoneView FlightZone { get { return _flightZone; } }
        public OrbitalStationView OrbitalStationView { get { return _orbitalStationView; } }
        public SaveManager SaveManager { get { return _saveManager; } }
        public Camera StageCamera { get { return _world != null ? _world.Camera : null; } }

        /// <summary>Builds the stage, shared URP materials and HUD before gameplay becomes visible.</summary>
        public void Prepare(PresentationRules rules)
        {
            ThrowIfDisposed();
            if (_rules != null) { throw new InvalidOperationException("SpaceportRuntime is already prepared."); }
            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
            _materials = new StageMaterials(rules.Palette, rules.Assembler, rules.FlightZone);
            _audio = new StarbaseAudioEngine(transform);
            _world = new SpaceportWorldView(transform, rules, _materials);
            _zoneDirector = new ZoneCameraDirector(rules);
            _flightZone = new FlightZoneView(transform, rules, _materials, _world.Assembler, _zoneDirector, _world.Camera);
            _orbitalStationView = new OrbitalStationView(transform, _materials, rules, _zoneDirector);
            TMP_FontAsset font = ResolveTelemetryFont();
            _hud = new TelemetryHud(transform, _world.Camera, rules, font);
            _hud.BindAudio(_audio);
            _manualFlightOverlay = new ManualFlightOverlay(transform, _zoneDirector, rules, font);
            _recoveryOverlay = new PrecisionRecoveryOverlay(transform, _zoneDirector, rules, font);
        }

        public void Bind(PipelineOrchestrator orchestrator, SaveManager saveManager = null, IPlatformService platform = null)
        {
            ThrowIfDisposed();
            if (orchestrator == null) { throw new ArgumentNullException(nameof(orchestrator)); }
            if (_rules == null) { throw new InvalidOperationException("Call Prepare before Bind."); }
            if (_boundOrchestrator != null)
            {
                if (ReferenceEquals(_boundOrchestrator, orchestrator)) { return; }
                throw new InvalidOperationException("SpaceportRuntime is already bound to another simulation instance.");
            }
            if (_saveManager != null) { throw new InvalidOperationException("SpaceportRuntime already owns a SaveManager."); }
            _saveManager = saveManager;
            _platform = platform;
            _flightZone.Bind(orchestrator);
            _world.Bind(orchestrator, _hud);
            _hud.BindZoneDirector(_zoneDirector);
            if (_saveManager != null) { _hud.BindSaveManager(_saveManager); }
            if (_audio != null && _saveManager != null)
            {
                _audio.SetBgmMuted(!_saveManager.BgmEnabled);
                _audio.SetSfxMuted(!_saveManager.SfxEnabled);
            }
            if (_platform != null)
            {
                _platform.OnAppHide += HandlePlatformHide;
                _platform.OnAppShow += HandlePlatformShow;
            }
            _manualFlightOverlay.Bind(orchestrator, _hud);
            _manualFlightOverlay.Controller.OnCue += HandleManualFlightCue;
            _recoveryOverlay.Bind(orchestrator, _hud);
            if (_saveManager != null)
            {
                _manualFlightOverlay.BindSaveManager(_saveManager);
                _recoveryOverlay.BindSaveManager(_saveManager);
            }
            _recoveryOverlay.Controller.OnCue += HandleRecoveryCue;
            _hud.ManualFlightRequested += HandleHudManualFlightRequested;
            _hud.RecoveryRequested += HandleHudRecoveryRequested;
            _hud.ContractAdRefreshRequested += HandleHudContractAdRefreshRequested;
            orchestrator.OnRocketLaunched += HandleCrewedNominalLaunch;
            orchestrator.OnCrewEscapeTriggered += HandleCrewEscapeTriggered;
            orchestrator.OnCrewedMissionCompleted += HandleCrewedMissionCompleted;
            orchestrator.OnRocketLaunched += HandleAudioLaunch;
            orchestrator.OnRocketModuleUpgraded += HandleAudioUpgrade;
            orchestrator.OnActiveRocketTierChanged += HandleAudioUpgrade;
            orchestrator.OnCrewedModulePurchased += HandleAudioCrewedUpgrade;
            orchestrator.OnLaunchStageRevenue += HandleAudioStageRevenue;
            orchestrator.OnMilestoneUnlocked += HandleAudioMilestone;
            _boundOrchestrator = orchestrator;
            _hud.RequestRefresh();
        }

        /// <summary>Opens a single manual ascent and folds the factory HUD into the thumb control bar.</summary>
        public bool StartManualFlight()
        {
            ThrowIfDisposed();
            if (_boundOrchestrator == null || _manualFlightOverlay == null) { return false; }
            if (IsRecoveryFocused) { return false; }
            bool started = _manualFlightOverlay.StartFlight();
            if (started && _audio != null) { _audio.PlayIgnition(); }
            return started;
        }

        /// <summary>Leaves a settled ascent and restores the factory HUD when the camera reaches base.</summary>
        public void ReturnFromManualFlight()
        {
            if (_manualFlightOverlay != null) { _manualFlightOverlay.RequestReturn(); }
        }

        /// <summary>Spends one recovery charge, opens a guided descent and folds the factory HUD away.</summary>
        public bool StartPrecisionRecovery()
        {
            ThrowIfDisposed();
            if (_boundOrchestrator == null || _recoveryOverlay == null || IsManualFlightFocused) { return false; }
            return _recoveryOverlay.StartRecovery();
        }

        public void ReturnFromPrecisionRecovery()
        {
            if (_recoveryOverlay != null) { _recoveryOverlay.RequestReturn(); }
        }

        public void Tick(float deltaTime, PipelineOrchestrator orchestrator)
        {
            if (_disposed || orchestrator == null || !ReferenceEquals(orchestrator, _boundOrchestrator)) { return; }
            float dt = deltaTime > 0f && !float.IsNaN(deltaTime) && !float.IsInfinity(deltaTime) ? deltaTime : 0f;
            orchestrator.Tick(dt);
            _manualFlightOverlay.Tick(dt, orchestrator);
            _recoveryOverlay.Tick(dt, orchestrator);
            if (dt > 0f) { _zoneDirector.Tick(dt); }
            UpdateZonePresentation(dt, orchestrator);
            _world.Tick(dt);
            _hud.Tick(dt, orchestrator);
            if (_saveManager != null) { _saveManager.Tick(dt); }
        }

        private void OnApplicationPause(bool paused)
        {
            if (_audio != null) { _audio.SetAppPaused(paused); }
            if (_disposed || _saveManager == null) { return; }
            if (paused) { _saveManager.OnApplicationHidden(); }
            else { _saveManager.OnApplicationShown(); }
        }

        private void Update()
        {
            if (_disposed || _boundOrchestrator == null || _updating) { return; }
            _updating = true;
            try { Tick(Time.deltaTime, _boundOrchestrator); }
            finally { _updating = false; }
        }

        public void Dispose()
        {
            if (_disposed) { return; }
            _disposed = true;
            if (_saveManager != null)
            {
                if (_platform != null) { _platform.OnAppHide -= HandlePlatformHide; _platform.OnAppShow -= HandlePlatformShow; }
                _saveManager.OnApplicationHidden();
                _saveManager.Dispose();
                _saveManager = null;
            }
            if (_boundOrchestrator != null)
            {
                _boundOrchestrator.OnRocketLaunched -= HandleCrewedNominalLaunch;
                _boundOrchestrator.OnCrewEscapeTriggered -= HandleCrewEscapeTriggered;
                _boundOrchestrator.OnCrewedMissionCompleted -= HandleCrewedMissionCompleted;
                _boundOrchestrator.OnRocketLaunched -= HandleAudioLaunch;
                _boundOrchestrator.OnRocketModuleUpgraded -= HandleAudioUpgrade;
                _boundOrchestrator.OnActiveRocketTierChanged -= HandleAudioUpgrade;
                _boundOrchestrator.OnCrewedModulePurchased -= HandleAudioCrewedUpgrade;
                _boundOrchestrator.OnLaunchStageRevenue -= HandleAudioStageRevenue;
                _boundOrchestrator.OnMilestoneUnlocked -= HandleAudioMilestone;
            }
            _boundOrchestrator = null;
            if (_hud != null)
            {
                _hud.ManualFlightRequested -= HandleHudManualFlightRequested;
                _hud.RecoveryRequested -= HandleHudRecoveryRequested;
                _hud.ContractAdRefreshRequested -= HandleHudContractAdRefreshRequested;
            }
            if (_manualFlightOverlay != null)
            {
                if (_manualFlightOverlay.Controller != null) { _manualFlightOverlay.Controller.OnCue -= HandleManualFlightCue; }
                _manualFlightOverlay.Dispose();
                _manualFlightOverlay = null;
            }
            if (_recoveryOverlay != null)
            {
                if (_recoveryOverlay.Controller != null) { _recoveryOverlay.Controller.OnCue -= HandleRecoveryCue; }
                _recoveryOverlay.Dispose();
                _recoveryOverlay = null;
            }
            if (_flightZone != null) { _flightZone.Dispose(); _flightZone = null; }
            if (_orbitalStationView != null) { _orbitalStationView.Dispose(); _orbitalStationView = null; }
            if (_hud != null) { _hud.Dispose(); _hud = null; }
            if (_world != null) { _world.Dispose(); _world = null; }
            if (_audio != null) { _audio.Dispose(); _audio = null; }
            if (_materials != null) { _materials.Dispose(); _materials = null; }
            _rules = null;
            _platform = null;
        }

        private void HandleManualFlightCue(ManualFlightCue cue)
        {
            if (_manualFlightOverlay != null) { _manualFlightOverlay.HandleCue(cue); }
            if (_platform == null) { return; }
            switch (cue)
            {
                case ManualFlightCue.IgnitionSuccess: Haptic(HapticStyle.Light); break;
                case ManualFlightCue.MaxQGreen: Haptic(HapticStyle.Medium); break;
                case ManualFlightCue.StagingPerfect: Haptic(HapticStyle.Heavy); break;
                case ManualFlightCue.Settled: Haptic(HapticStyle.Medium); break;
            }
        }

        private void HandlePlatformHide() { if (_audio != null) { _audio.SetAppPaused(true); } }
        private void HandlePlatformShow() { if (_audio != null) { _audio.SetAppPaused(false); } }

        /// <summary>Every gameplay pulse passes the persisted haptic preference exactly once.</summary>
        private void Haptic(HapticStyle style)
        {
            if (_saveManager != null) { _saveManager.Vibrate(style); }
            else if (_platform != null) { _platform.VibrateShort(style); }
        }

        private void HandleHudManualFlightRequested()
        {
            StartManualFlight();
        }

        private void HandleHudRecoveryRequested()
        {
            StartPrecisionRecovery();
        }

        private void HandleHudContractAdRefreshRequested()
        {
            if (_disposed || _saveManager == null) { return; }
            _saveManager.RequestContractAdRefresh();
        }

        private void HandleAudioLaunch(object sender, RocketLaunchedEventArgs e)
        {
            if (_audio != null) { _audio.PlayIgnition(); }
        }

        private void HandleAudioUpgrade(object sender, EventArgs e)
        {
            if (_audio != null) { _audio.PlayUpgrade(); }
        }

        private void HandleAudioCrewedUpgrade(CrewedModuleKind kind)
        {
            if (_audio != null) { _audio.PlayUpgrade(); }
        }

        private void HandleAudioStageRevenue(object sender, LaunchStageRevenueEventArgs e)
        {
            if (_audio != null && e != null) { _audio.PlayPayout(e.StageIndex); }
        }

        private void HandleAudioMilestone(object sender, MilestoneUnlockedEventArgs e)
        {
            if (_audio != null) { _audio.PlayMilestone(); }
        }

        private void HandleCrewedNominalLaunch(object sender, RocketLaunchedEventArgs e)
        {
            if (e == null || e.Rocket == null || !e.Rocket.Crewed || e.Rocket.CrewedEscapeAborted) { return; }
            if (_hud != null) { _hud.AnnounceCrewedNominalLaunch(e.Rocket); }
            Haptic(HapticStyle.Medium);
        }

        private void HandleCrewEscapeTriggered(object sender, CrewEscapeTriggeredEventArgs e)
        {
            if (e == null) { return; }
            if (_hud != null) { _hud.AnnounceCrewEscape(e); }
            if (_platform != null || _saveManager != null)
            {
                Haptic(HapticStyle.Heavy);
                Haptic(HapticStyle.Heavy);
            }
        }

        private void HandleCrewedMissionCompleted(object sender, CrewedMissionCompletedEventArgs e)
        {
            if (e == null) { return; }
            if (_hud != null) { _hud.AnnounceCrewedMissionComplete(e); }
            Haptic(HapticStyle.Medium);
        }

        private void HandleRecoveryCue(RecoveryCue cue)
        {
            if (_recoveryOverlay != null) { _recoveryOverlay.HandleCue(cue); }
            if (_platform == null && _saveManager == null) { return; }
            switch (cue)
            {
                case RecoveryCue.ReentryStarted: Haptic(HapticStyle.Light); break;
                case RecoveryCue.BurnGateReached: Haptic(HapticStyle.Medium); break;
                case RecoveryCue.FuelEmpty: Haptic(HapticStyle.Heavy); break;
                case RecoveryCue.GradeS: Haptic(HapticStyle.Heavy); break;
                case RecoveryCue.GradeA: Haptic(HapticStyle.Medium); break;
                case RecoveryCue.Rud: Haptic(HapticStyle.Heavy); break;
            }
        }

        private void UpdateZonePresentation(float deltaTime, PipelineOrchestrator orchestrator)
        {
            _world.SetStageVisible(_zoneDirector.IsBaseStageVisible);
            bool manual = _manualFlightOverlay != null && _manualFlightOverlay.IsFocused;
            bool recovery = _recoveryOverlay != null && _recoveryOverlay.IsFocused;
            bool guided = manual || recovery;
            _flightZone.SetManualFlightEffects(guided,
                manual ? _manualFlightOverlay.ThrottleVisual : (recovery ? _recoveryOverlay.ThrottleVisual : 1.0),
                manual ? _manualFlightOverlay.ShakeVisual : (recovery ? _recoveryOverlay.ShakeVisual : 0.0));
            _flightZone.Tick(deltaTime, orchestrator);
            if (_hud != null) { _hud.SetBlueprintChromeVisible(!guided); }
            if (_orbitalStationView != null)
            {
                // Earth and station belong exclusively to the orbital-station showcase, never to manual ascent.
                bool orbitalVisible = _zoneDirector.IsFlightBackdropVisible && !guided && _hud != null && _hud.IsOrbitShowcaseActive;
                float orbitalReveal = 0f;
                if (orbitalVisible)
                {
                    BlueprintArtConfig.OrbitSpec orbitArt = BlueprintArtConfig.Shared.orbit;
                    double span = Math.Max(0.0001, orbitArt.revealEnd - orbitArt.revealStart);
                    orbitalReveal = Mathf.Clamp01((float)((_zoneDirector.SmoothedAltitudeNormalized - orbitArt.revealStart) / span));
                }
                _orbitalStationView.Tick(deltaTime, orchestrator.Station, orbitalVisible, orbitalReveal);
            }
            ZoneCameraPose pose = _zoneDirector.CurrentPose;
            Transform view = _world.Camera.transform;
            view.position = new Vector3((float)pose.X, (float)pose.Y, (float)pose.Z);
            view.rotation = Quaternion.Euler((float)pose.TiltDeg, 0f, 0f);
            _world.Camera.orthographicSize = (float)pose.OrthographicSize;
        }

        private void OnDestroy() { Dispose(); }

        private static TMP_FontAsset ResolveTelemetryFont()
        {
            TMP_FontAsset font = Resources.Load<TMP_FontAsset>("Fonts/StarbaseChinese");
            if (font == null) { font = Resources.Load<TMP_FontAsset>("Fonts/StarbaseTelemetry"); }
            if (font == null)
            {
                Font source = Resources.Load<Font>("Fonts/LiberationSans");
                if (source == null) { throw new InvalidOperationException("The bundled LiberationSans font is missing under Resources/Fonts."); }
                font = TMP_FontAsset.CreateFontAsset(source, 90, 9, UnityEngine.TextCore.LowLevel.GlyphRenderMode.SDFAA,
                    1024, 1024, AtlasPopulationMode.Dynamic, false);
                if (font == null) { throw new InvalidOperationException("TextMeshPro could not create the telemetry font atlas."); }
                font.name = "StarbaseTelemetryRuntime";
            }
            InstallRuntimeSettings(font);
            return font;
        }

        // No space-containing TMP Essential Resources folder is needed. Keep the tiny runtime settings
        // object alive through the private singleton field that TMP_Settings itself owns.
        private static void InstallRuntimeSettings(TMP_FontAsset font)
        {
            Type settingsType = typeof(TMP_Settings);
            const BindingFlags PrivateStatic = BindingFlags.Static | BindingFlags.NonPublic;
            FieldInfo singleton = settingsType.GetField("s_Instance", PrivateStatic);
            if (singleton == null) { throw new MissingFieldException(settingsType.FullName, "s_Instance"); }
            TMP_Settings settings = ScriptableObject.CreateInstance<TMP_Settings>();
            settings.hideFlags = HideFlags.HideAndDontSave;
            const BindingFlags PrivateInstance = BindingFlags.Instance | BindingFlags.NonPublic;
            SetField(settingsType, settings, "m_defaultFontAsset", font, PrivateInstance);
            SetField(settingsType, settings, "m_defaultFontAssetPath", "Fonts/", PrivateInstance);
            SetField(settingsType, settings, "m_defaultFontSize", 32f, PrivateInstance);
            SetField(settingsType, settings, "m_enableWordWrapping", false, PrivateInstance);
            SetField(settingsType, settings, "m_leadingCharacters", new TextAsset("，。、；：？！）》】」』…"), PrivateInstance);
            SetField(settingsType, settings, "m_followingCharacters", new TextAsset("（《【「『"), PrivateInstance);
            SetField(settingsType, settings, "m_enableKerning", true, PrivateInstance);
            SetField(settingsType, settings, "m_EnableRaycastTarget", false, PrivateInstance);
            singleton.SetValue(null, settings);
        }

        private static void SetField(Type owner, object target, string name, object value, BindingFlags flags)
        {
            FieldInfo field = owner.GetField(name, flags);
            if (field == null) { throw new MissingFieldException(owner.FullName, name); }
            field.SetValue(target, value);
        }

        private void ThrowIfDisposed()
        {
            if (_disposed) { throw new ObjectDisposedException(GetType().Name); }
        }
    }
}
