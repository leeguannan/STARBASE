using System;
using Starbase.Data.Configuration;
using Starbase.Presentation.HUD;
using Starbase.Presentation.Pooling;
using Starbase.Simulation.Pipeline;
using UnityEngine;
using UnityEngine.Rendering;

namespace Starbase.Presentation.Views
{
    /// <summary>Low-poly spaceport diorama. Geometry and materials are built once; runtime animation only moves pool members.</summary>
    public sealed class SpaceportWorldView : IDisposable
    {
        private readonly PresentationRules _rules;
        private readonly StageMaterials _materials;
        private readonly RocketAssembler _assembler;
        private readonly Transform _stageRoot;
        private readonly Camera _camera;
        private readonly ObjectPool<PooledVehicleView> _rockets;
        private readonly ObjectPool<PooledVehicleView> _boosters;
        private readonly ObjectPool<PooledEffectView> _mist;
        private readonly ObjectPool<PooledEffectView> _bursts;
        private readonly ObjectPool<PooledCrewEscapeView> _crewEscapes;
        private readonly MeshRenderer _vabProgress;
        private readonly Vector3 _vabWorld;
        private readonly Vector3 _padWorld;
        private readonly Vector3 _recoveryWorld;
        private readonly float _vabDoorLeftX;
        private readonly float _vabDoorWidth;
        private readonly MaterialPropertyBlock _mistFade = new MaterialPropertyBlock();
        private readonly CleanCoastArt _cleanArt;
        private const float RocketDioramaScale = 0.70f;
        private TelemetryHud _hud;
        private PipelineOrchestrator _orchestrator;
        private bool _lastCrewedPreview;
        private int _crewEscapeDispatches;
        private int _crewEscapeSafeLandings;

        public SpaceportWorldView(Transform parent, PresentationRules rules, StageMaterials materials)
        {
            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
            _materials = materials ?? throw new ArgumentNullException(nameof(materials));
            _assembler = new RocketAssembler(rules.Assembler, materials);
            PresentationLayoutConfig layout = rules.Layout;
            _vabWorld = WorldPoint(layout.Vab, 0f);
            _padWorld = WorldPoint(layout.Pad, 0f);
            _recoveryWorld = WorldPoint(layout.Recovery, 0f);
            _vabDoorLeftX = _vabWorld.x - 0.29f;
            _vabDoorWidth = 0.58f;

            _stageRoot = new GameObject("SpaceportStage").transform;
            _stageRoot.SetParent(parent, false);
            _camera = CreateCamera(parent, layout, rules.Palette);
            CreateLighting(parent, rules);
            _cleanArt = new CleanCoastArt(_stageRoot, rules, materials);
            GameObject progressBlock = Block(_stageRoot, "VabAssemblyProgress", PrimitiveType.Cube,
                new Vector3(_vabDoorLeftX, _vabWorld.y + 1.16f, _vabWorld.z - 0.10f),
                new Vector3(0.01f, 0.032f, 0.035f), _materials.LuminousPaint);
            MeshRenderer progressRenderer = progressBlock.GetComponent<MeshRenderer>();
            progressRenderer.sharedMaterial = _materials.Cyan;
            progressRenderer.enabled = false;
            _vabProgress = progressRenderer;
            _rockets = new ObjectPool<PooledVehicleView>(rules.Pools.RocketCount, CreateRocket, ShowVehicle, HideVehicle);
            _boosters = new ObjectPool<PooledVehicleView>(rules.Pools.BoosterCount, CreateBooster, ShowVehicle, HideVehicle);
            _mist = new ObjectPool<PooledEffectView>(rules.Pools.MistCount, CreateMist, ShowEffect, HideEffect);
            _bursts = new ObjectPool<PooledEffectView>(rules.Pools.BurstCount, CreateBurst, ShowEffect, HideEffect);
            _crewEscapes = new ObjectPool<PooledCrewEscapeView>(rules.Pools.CrewEscapeCount, CreateCrewEscape, null, HideCrewEscape);
        }

        public Camera Camera { get { return _camera; } }
        public bool IsStageVisible { get { return _stageRoot != null && _stageRoot.gameObject.activeSelf; } }
        public RocketAssembler Assembler { get { return _assembler; } }
        public CleanCoastArt CleanArt { get { return _cleanArt; } }
        public int CrewEscapeDispatches { get { return _crewEscapeDispatches; } }
        public int CrewEscapeSafeLandings { get { return _crewEscapeSafeLandings; } }
        public int ActiveCrewEscapeCount { get { return _crewEscapes != null ? _crewEscapes.ActiveCount : 0; } }

        /// <summary>Base geometry stays resident; only draw participation changes during flight.</summary>
        public void SetStageVisible(bool visible)
        {
            if (_stageRoot != null && _stageRoot.gameObject.activeSelf != visible)
            {
                _stageRoot.gameObject.SetActive(visible);
            }
        }

        public void Bind(PipelineOrchestrator orchestrator, TelemetryHud hud)
        {
            if (_orchestrator != null) { throw new InvalidOperationException("Spaceport world view is already bound."); }
            _orchestrator = orchestrator ?? throw new ArgumentNullException(nameof(orchestrator));
            _hud = hud ?? throw new ArgumentNullException(nameof(hud));
            _orchestrator.OnRocketAssembled += HandleRocketAssembled;
            _orchestrator.OnRocketLaunched += HandleRocketLaunched;
            _orchestrator.OnLaunchStageRevenue += HandleStageRevenue;
            _orchestrator.OnBoosterLandingStarted += HandleLandingStarted;
            _orchestrator.OnBoosterRecovered += HandleBoosterRecovered;
            _orchestrator.OnBoosterRecoveryOverflowed += HandleRecoveryOverflow;
            _orchestrator.OnBottleneckChanged += HandleBottleneckChanged;
            _orchestrator.OnRocketModuleUpgraded += HandleRocketModuleUpgraded;
            _orchestrator.OnActiveRocketTierChanged += HandleActiveTierChanged;
            _orchestrator.OnCrewEscapeTriggered += HandleCrewEscapeTriggered;
            _hud.Bind(orchestrator);
        }

        public void Tick(float deltaTime)
        {
            float dt = IsFinitePositive(deltaTime) ? deltaTime : 0f;
            if (_cleanArt != null) { _cleanArt.Tick(dt); }
            UpdateVabAssembly();
            RefreshCrewedPreview();
            for (int i = 0; i < _rockets.Capacity; i++)
            {
                PooledVehicleView view = _rockets.GetAt(i);
                if (!_rockets.IsInUse(i)) { continue; }
                if (view.Mode == VehicleVisualMode.VabTransfer) { UpdateVabTransfer(view, dt); }
                else if (view.Mode == VehicleVisualMode.Ascent) { UpdateAscent(view, dt); }
            }
            for (int i = 0; i < _boosters.Capacity; i++)
            {
                PooledVehicleView view = _boosters.GetAt(i);
                if (_boosters.IsInUse(i) && view.Mode == VehicleVisualMode.BoosterDescent) { UpdateDescent(view, dt); }
            }
            UpdateEffects(_mist, dt);
            UpdateEffects(_bursts, dt);
            UpdateCrewEscapes(dt);
        }

        public void Dispose()
        {
            if (_orchestrator != null)
            {
                _orchestrator.OnRocketAssembled -= HandleRocketAssembled;
                _orchestrator.OnRocketLaunched -= HandleRocketLaunched;
                _orchestrator.OnLaunchStageRevenue -= HandleStageRevenue;
                _orchestrator.OnBoosterLandingStarted -= HandleLandingStarted;
                _orchestrator.OnBoosterRecovered -= HandleBoosterRecovered;
                _orchestrator.OnBoosterRecoveryOverflowed -= HandleRecoveryOverflow;
                _orchestrator.OnBottleneckChanged -= HandleBottleneckChanged;
                _orchestrator.OnRocketModuleUpgraded -= HandleRocketModuleUpgraded;
                _orchestrator.OnActiveRocketTierChanged -= HandleActiveTierChanged;
                _orchestrator.OnCrewEscapeTriggered -= HandleCrewEscapeTriggered;
                _orchestrator = null;
            }
            for (int i = 0; i < _rockets.Capacity; i++) { PooledVehicleView v = _rockets.GetAt(i); if (v != null && v.Rig != null) { v.Rig.Dispose(); } }
            for (int i = 0; i < _boosters.Capacity; i++) { PooledVehicleView v = _boosters.GetAt(i); if (v != null && !v.IsBooster && v.Rig != null) { v.Rig.Dispose(); } }
            if (_cleanArt != null) { _cleanArt.Dispose(); }
            _hud = null;
        }

        private void HandleRocketAssembled(object sender, RocketAssembledEventArgs e)
        {
            PooledVehicleView view = _rockets.Acquire();
            if (view == null) { return; }
            view.SimulationIdentity = e.Rocket;
            view.Mode = VehicleVisualMode.VabTransfer;
            view.Age = 0f;
            view.LaunchAccepted = false;
            view.Origin = _vabWorld;
            view.Destination = _padWorld;
            view.SetThrust(false);
            view.Root.position = _vabWorld;
            ApplyRocketAppearance(view);
            if (_hud != null) { _hud.RequestRefresh(); }
        }

        private void HandleRocketModuleUpgraded(object sender, RocketModuleUpgradedEventArgs e)
        {
            for (int i = 0; i < _rockets.Capacity; i++)
            {
                if (!_rockets.IsInUse(i)) { continue; }
                PooledVehicleView view = _rockets.GetAt(i);
                ApplyRocketAppearance(view);
            }
            if (_hud != null) { _hud.RequestRefresh(); }
        }

        private void HandleActiveTierChanged(object sender, ActiveRocketTierChangedEventArgs e)
        {
            // The held vehicle previews the newly selected production generation immediately.
            // Launched instances retain their own definition and revenue snapshot in the simulation.
            for (int i = 0; i < _rockets.Capacity; i++)
            {
                if (_rockets.IsInUse(i)) { ApplyRocketAppearance(_rockets.GetAt(i)); }
            }
            if (_hud != null) { _hud.RequestRefresh(); }
        }

        private void ApplyRocketAppearance(PooledVehicleView view)
        {
            if (view == null || view.Rig == null || _orchestrator == null) { return; }
            RocketInstance rocket = view.SimulationIdentity as RocketInstance;
            bool crewed = (view.Mode == VehicleVisualMode.VabTransfer && _orchestrator.CrewedModeEnabled && _orchestrator.IsCrewedActiveRocketCertified)
                || (rocket != null && rocket.Crewed);
            _assembler.Apply(view, _orchestrator.ActiveRocket.Tier, _orchestrator.RocketModuleLevel(RocketModuleKind.Engine),
                _orchestrator.RocketModuleLevel(RocketModuleKind.Tank),
                _orchestrator.RocketModuleLevel(RocketModuleKind.Fairing),
                _orchestrator.RocketModuleLevel(RocketModuleKind.Aerodynamics),
                _orchestrator.RocketModuleLevel(RocketModuleKind.Avionics), crewed);
            view.SetThrust(view.Mode == VehicleVisualMode.Ascent);
        }

        private void RefreshCrewedPreview()
        {
            if (_orchestrator == null) { return; }
            bool crewedPreview = _orchestrator.CrewedModeEnabled && _orchestrator.IsCrewedActiveRocketCertified;
            if (crewedPreview == _lastCrewedPreview) { return; }
            _lastCrewedPreview = crewedPreview;
            // The next held rocket switches its socketed capsule/tower immediately when the mode changes.
            for (int i = 0; i < _rockets.Capacity; i++)
            {
                if (!_rockets.IsInUse(i)) { continue; }
                PooledVehicleView view = _rockets.GetAt(i);
                if (view.Mode == VehicleVisualMode.VabTransfer) { ApplyRocketAppearance(view); }
            }
        }

        private void HandleRocketLaunched(object sender, RocketLaunchedEventArgs e)
        {
            PooledVehicleView view = Find(_rockets, e.Rocket);
            if (view == null)
            {
                view = _rockets.Acquire();
                if (view == null) { return; }
                view.SimulationIdentity = e.Rocket;
                view.Mode = VehicleVisualMode.VabTransfer;
                view.Origin = _vabWorld;
                view.Destination = _padWorld;
                view.Age = (float)_rules.Timing.TransferDurationSec;
                view.Root.position = _padWorld;
            }
            view.LaunchAccepted = true;
            view.AscentStartAge = Math.Max(view.Age, (float)_rules.Timing.TransferDurationSec);
            ApplyRocketAppearance(view);
            SpawnMist(_padWorld);
            if (_hud != null) { _hud.RequestRefresh(); }
        }

        private void HandleCrewEscapeTriggered(object sender, CrewEscapeTriggeredEventArgs e)
        {
            PooledVehicleView rocketView = Find(_rockets, e.Rocket);
            Vector3 origin = _padWorld + new Vector3(0f, 1.82f, -0.04f);
            if (rocketView != null)
            {
                origin = rocketView.Root.position + new Vector3(0f, 1.82f, -0.04f);
                _rockets.Release(rocketView);
            }
            PooledCrewEscapeView escape = _crewEscapes.Acquire();
            if (escape == null)
            {
                // The radio alert is owned by SpaceportRuntime and remains readable even if all visual slots are busy.
                return;
            }
            _crewEscapeDispatches++;
            escape.Age = 0f;
            escape.Duration = Math.Max(0.8f, (float)_rules.Timing.AscentDurationSec * 0.32f);
            escape.ArcHeight = Math.Max(0.9f, (float)_rules.Layout.FlightTopY * 0.28f);
            escape.SpinDegrees = 28f;
            escape.FlameCutoff = 0.58f;
            escape.Origin = origin;
            escape.Destination = _recoveryWorld + new Vector3(0f, 0.46f, 0f);
            escape.Root.position = origin;
            escape.Root.rotation = Quaternion.identity;
            escape.Flame.enabled = true;
            escape.Root.gameObject.SetActive(true);
        }

        private void UpdateCrewEscapes(float dt)
        {
            for (int i = 0; i < _crewEscapes.Capacity; i++)
            {
                if (!_crewEscapes.IsInUse(i)) { continue; }
                PooledCrewEscapeView escape = _crewEscapes.GetAt(i);
                escape.Age += dt;
                float t = escape.Duration > 0f ? Mathf.Clamp01(escape.Age / escape.Duration) : 1f;
                if (t >= 1f)
                {
                    _crewEscapes.Release(escape);
                    _crewEscapeSafeLandings++;
                    SpawnBurst(escape.Destination + new Vector3(0f, -0.10f, 0f), _materials.Green, 1.05f);
                    if (_hud != null) { _hud.AnnounceCrewSafeLanding(); }
                    continue;
                }
                float horizontal = t * t * (3f - 2f * t);
                Vector3 position = Vector3.Lerp(escape.Origin, escape.Destination, horizontal);
                position.y = Mathf.Lerp(escape.Origin.y, escape.Destination.y, t) + 4f * escape.ArcHeight * t * (1f - t);
                escape.Root.position = position;
                escape.Root.rotation = Quaternion.Euler(0f, 0f, Mathf.Sin(t * Mathf.PI) * escape.SpinDegrees);
                bool thrust = t < escape.FlameCutoff;
                escape.Flame.enabled = thrust;
                if (thrust)
                {
                    float pulse = 0.88f + 0.14f * Mathf.Sin(escape.Age * (float)_rules.Timing.FlamePulseRadiansPerSec);
                    escape.Flame.transform.localScale = new Vector3(0.17f * pulse, 0.25f * pulse, 0.17f * pulse);
                }
            }
        }

        private void HandleStageRevenue(object sender, LaunchStageRevenueEventArgs e)
        {
            PooledVehicleView view = Find(_rockets, e.Rocket);
            Vector3 position = view != null ? view.Root.position : _padWorld;
            if (_hud != null)
            {
                _hud.SpawnStageCurrencyPopup(position + new Vector3(0f, 1.2f, 0f), e.StageId, e.Amount);
                _hud.RequestRefresh();
            }
            SpawnBurst(position + new Vector3(0f, 0.55f, 0f), e.IsFinalStage ? _materials.FlameCore : _materials.Cyan, e.IsFinalStage ? 1.15f : 0.52f);
            if (e.IsFinalStage && view != null) { _rockets.Release(view); }
        }

        private void HandleLandingStarted(object sender, BoosterLandingStartedEventArgs e)
        {
            PooledVehicleView view = _boosters.Acquire();
            if (view == null) { return; }
            float top = (float)_rules.Layout.FlightTopY;
            view.SimulationIdentity = e.Booster;
            view.Mode = VehicleVisualMode.BoosterDescent;
            view.Age = 0f;
            view.Origin = new Vector3(_recoveryWorld.x + (float)_rules.Layout.FlightHorizontalDrift, top, _recoveryWorld.z);
            view.Destination = _recoveryWorld;
            view.Root.position = view.Origin;
            view.SetThrust(true);
        }

        private void HandleBoosterRecovered(object sender, BoosterRecoveredEventArgs e)
        {
            PooledVehicleView view = Find(_boosters, e.Booster);
            if (view != null)
            {
                SpawnBurst(view.Root.position + new Vector3(0f, 0.08f, 0f), e.Outcome == RecoveryOutcome.Recovered ? _materials.Mist : _materials.FlameOuter, e.Outcome == RecoveryOutcome.Recovered ? 0.95f : 1.25f);
                _boosters.Release(view);
            }
            if (_hud != null)
            {
                bool recovered = e.Outcome == RecoveryOutcome.Recovered;
                _hud.SpawnCurrencyPopup(_recoveryWorld + new Vector3(0f, 1.7f, 0f), recovered ? "+" : "RUD // +", e.CashReward, recovered ? PopupTone.Recovered : PopupTone.Salvage);
                _hud.RequestRefresh();
            }
        }

        private void HandleRecoveryOverflow(object sender, BoosterRecoveryOverflowedEventArgs e)
        {
            PooledVehicleView view = Find(_boosters, e.Booster);
            if (view != null) { _boosters.Release(view); }
            if (_hud != null)
            {
                _hud.SpawnPopup(_recoveryWorld + new Vector3(0f, 1.7f, 0f), "RECOVERY QUEUE OVERFLOW", PopupTone.Alert);
                _hud.RequestRefresh();
            }
        }

        private void HandleBottleneckChanged(object sender, BottleneckChangedEventArgs e)
        {
            if (_hud == null) { return; }
            string label = e.Current == BottleneckState.BOTTLENECK_VAB ? "VAB BOTTLENECK" : (e.Current == BottleneckState.BOTTLENECK_PAD ? "PAD BOTTLENECK" : (e.Current == BottleneckState.BOTTLENECK_RECOVERY ? "RECOVERY BOTTLENECK" : "FLOW BALANCED // 1.10x"));
            _hud.SpawnPopup(_padWorld + new Vector3(0f, 3.3f, 0f), label, e.Current == BottleneckState.BALANCED ? PopupTone.Recovered : PopupTone.Information);
            _hud.RequestRefresh();
        }

        private void UpdateVabTransfer(PooledVehicleView view, float dt)
        {
            float duration = Math.Max(0.0001f, (float)_rules.Timing.TransferDurationSec);
            view.Age += dt;
            if (view.LaunchAccepted && view.Age >= view.AscentStartAge)
            {
                view.Mode = VehicleVisualMode.Ascent;
                view.Age = 0f;
                view.LaunchAccepted = false;
                view.Root.position = _padWorld;
                view.SetThrust(true);
                return;
            }
            float t = Mathf.Clamp01(view.Age / duration);
            float eased = t * t * (3f - 2f * t);
            view.Root.position = Vector3.Lerp(view.Origin, view.Destination, eased);
        }

        private void UpdateAscent(PooledVehicleView view, float dt)
        {
            float duration = Math.Max(0.0001f, (float)_rules.Timing.AscentDurationSec);
            view.Age += dt;
            float t = Mathf.Clamp01(view.Age / duration);
            float flight = t * t;
            Vector3 top = _padWorld + new Vector3((float)_rules.Layout.FlightHorizontalDrift, (float)_rules.Layout.FlightTopY, 0f);
            view.Root.position = Vector3.Lerp(_padWorld, top, flight);
            float pulse = 0.92f + 0.11f * Mathf.Sin(view.Age * (float)_rules.Timing.FlamePulseRadiansPerSec);
            view.SetFlameThrottle(1f, pulse);
        }

        private void UpdateDescent(PooledVehicleView view, float dt)
        {
            float facilityCycle = _orchestrator != null ? (float)_orchestrator.Recovery.CycleTimeSeconds : (float)_rules.Timing.TransferDurationSec;
            float duration = Math.Max(0.0001f, facilityCycle);
            view.Age += dt;
            float t = Mathf.Clamp01(view.Age / duration);
            float ratio = t * t;
            Vector3 position = Vector3.Lerp(view.Origin, view.Destination, ratio);
            position.x += Mathf.Sin(view.Age * (float)_rules.Timing.DescentSwayRadiansPerSec) * (float)_rules.Timing.DescentSwayAmplitude * (1f - t);
            view.Root.position = position;
            float flame = (float)_rules.Timing.LandingFlameCutoffProgress;
            bool thrust = t < flame;
            view.SetThrust(thrust);
            if (thrust)
            {
                float pulse = 0.86f + 0.10f * Mathf.Sin(view.Age * (float)_rules.Timing.FlamePulseRadiansPerSec);
                view.SetFlameThrottle(1f, pulse);
            }
        }

        private void UpdateVabAssembly()
        {
            if (_orchestrator == null) { return; }
            VabFacility vab = _orchestrator.Vab;
            float progress = 0f;
            if (vab.BusyBayCount > 0 && vab.CycleTimeSeconds > 0.0)
            {
                for (int i = 0; i < vab.Slots; i++)
                {
                    double remaining = vab.RemainingSeconds(i);
                    if (remaining > 0.0)
                    {
                        float candidate = Mathf.Clamp01(1f - (float)(remaining / vab.CycleTimeSeconds));
                        if (candidate > progress) { progress = candidate; }
                    }
                }
            }
            _vabProgress.enabled = progress > 0.0005f;
            float width = _vabDoorWidth * progress;
            _vabProgress.transform.localScale = new Vector3(Math.Max(0.0001f, width), 0.030f, 0.035f);
            _vabProgress.transform.localPosition = new Vector3(_vabDoorLeftX + width * 0.5f, _vabWorld.y + 1.16f, _vabWorld.z - 0.10f);
        }

        private void UpdateEffects(ObjectPool<PooledEffectView> pool, float dt)
        {
            for (int i = 0; i < pool.Capacity; i++)
            {
                if (!pool.IsInUse(i)) { continue; }
                PooledEffectView fx = pool.GetAt(i);
                fx.Age += dt;
                if (fx.Age >= fx.Duration) { pool.Release(fx); continue; }
                float t = fx.Age / fx.Duration;
                float eased = 1f - (1f - t) * (1f - t);
                Vector3 position = fx.StartPosition + fx.Velocity * fx.Age;
                fx.Root.transform.position = position;
                fx.Root.transform.localScale = Vector3.Lerp(fx.StartScale, fx.EndScale, eased);
                if (ReferenceEquals(fx.Renderer.sharedMaterial, _materials.Mist))
                {
                    // Cool oxygen vapor blooms quickly, then thins out as it widens. The pooled
                    // renderer keeps its shared material; only per-puff opacity rides the property block.
                    float bloom = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01(t / 0.08f));
                    _mistFade.SetFloat("_Opacity", 0.26f * bloom * (1f - t * t));
                    fx.Renderer.SetPropertyBlock(_mistFade);
                }
            }
        }

        private void SpawnMist(Vector3 launchPosition)
        {
            int count = _mist.Capacity;
            for (int i = 0; i < count; i++)
            {
                PooledEffectView fx = _mist.Acquire();
                if (fx == null) { return; }
                float side = (i % 2 == 0) ? -1f : 1f;
                int row = i / 4;
                float lateral = 0.13f + 0.23f * row;
                fx.Age = 0f;
                fx.Duration = (float)_rules.Timing.MistDurationSec;
                fx.StartPosition = launchPosition + new Vector3(side * lateral * 0.45f, 0.04f + 0.08f * row, -0.16f);
                fx.Velocity = new Vector3(side * (0.46f + 0.14f * row), 0.25f + 0.06f * row, 0f);
                fx.StartScale = Vector3.one * 0.10f;
                fx.EndScale = new Vector3(0.72f, 0.56f, 0.34f) * (1f - 0.14f * row);
                fx.Renderer.sharedMaterial = _materials.Mist;
                fx.Root.transform.position = fx.StartPosition;
                fx.Root.transform.localScale = fx.StartScale;
            }
        }

        private void SpawnBurst(Vector3 position, Material material, float size)
        {
            PooledEffectView fx = _bursts.Acquire();
            if (fx == null) { return; }
            fx.Age = 0f;
            fx.Duration = (float)_rules.Timing.BurstDurationSec;
            fx.StartPosition = position;
            fx.Velocity = new Vector3(0f, (float)_rules.Timing.PopupRise * 0.35f, 0f);
            fx.StartScale = Vector3.one * (size * 0.22f);
            fx.EndScale = Vector3.one * size;
            fx.Renderer.sharedMaterial = material;
            fx.Root.transform.position = position;
            fx.Root.transform.localScale = fx.StartScale;
        }

        private void CreateLighting(Transform parent, PresentationRules rules)
        {
            GameObject go = new GameObject("KeyLight", typeof(Light));
            go.transform.SetParent(parent, false);
            go.transform.rotation = Quaternion.Euler((float)rules.DirectionalLightEulerX, (float)rules.DirectionalLightEulerY, 0f);
            Light light = go.GetComponent<Light>();
            light.type = LightType.Directional;
            light.color = Color.white;
            light.intensity = (float)rules.DirectionalLightIntensity;
            light.shadows = LightShadows.None;
            light.renderMode = LightRenderMode.ForceVertex;
        }

        private Camera CreateCamera(Transform parent, PresentationLayoutConfig layout, PresentationPaletteConfig palette)
        {
            GameObject go = new GameObject("Main Camera", typeof(Camera), typeof(AudioListener));
            go.tag = "MainCamera";
            go.transform.SetParent(parent, false);
            go.transform.position = new Vector3((float)layout.Camera.X, (float)layout.Camera.Y, (float)layout.Camera.Z);
            go.transform.rotation = Quaternion.Euler((float)layout.Camera.TiltDeg, 0f, 0f);
            Camera camera = go.GetComponent<Camera>();
            camera.orthographic = true;
            camera.orthographicSize = (float)layout.Camera.OrthographicSize;
            camera.nearClipPlane = 0.1f;
            camera.farClipPlane = 80f;
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = StageMaterials.ParseColor(palette.Background, "background");
            camera.allowHDR = false;
            camera.allowMSAA = false;
            camera.useOcclusionCulling = false;
            camera.depth = -1f;
            return camera;
        }

        private void BuildStaticStage(PresentationLayoutConfig layout, out MeshRenderer progress)
        {
            Transform root = _stageRoot;
            float groundY = (float)layout.Pad.Y;
            float seaTop = groundY - 0.67f;

            Block(root, "HarborWater", PrimitiveType.Cube, new Vector3(0f, seaTop - 2.4f, 2.0f), new Vector3(9f, 4.8f, 0.6f), _materials.Water);
            Block(root, "ServiceQuay", PrimitiveType.Cube, new Vector3(-1.2f, seaTop - 1.92f, 1.78f), new Vector3(5.2f, 3.84f, 0.72f), _materials.Land);
            Block(root, "CoastalBulkhead", PrimitiveType.Cube, new Vector3(1.38f, seaTop - 1.64f, 1.38f), new Vector3(0.12f, 3.4f, 0.25f), _materials.DarkSteel);

            Vector3 vab = _vabWorld;
            Block(root, "VabPlinth", PrimitiveType.Cube, new Vector3(vab.x - 0.30f, groundY - 0.07f, vab.z + 1.45f), new Vector3(2.55f, 0.44f, 0.72f), _materials.Concrete);
            Block(root, "VabHull", PrimitiveType.Cube, new Vector3(vab.x - 0.35f, vab.y + 1.40f, vab.z + 1.13f), new Vector3(1.92f, 2.80f, 0.82f), _materials.DarkSteel);
            Block(root, "VabBayDoor", PrimitiveType.Cube, new Vector3(vab.x + 0.05f, vab.y + 1.04f, vab.z + 0.69f), new Vector3(0.62f, 1.82f, 0.08f), _materials.Background).GetComponent<MeshRenderer>().sharedMaterial = _materials.Hull;
            Block(root, "VabRoofBeam", PrimitiveType.Cube, new Vector3(vab.x - 0.35f, vab.y + 2.86f, vab.z + 1.03f), new Vector3(2.12f, 0.16f, 0.34f), _materials.Orange);
            Block(root, "VabServiceRib", PrimitiveType.Cube, new Vector3(vab.x - 1.21f, vab.y + 1.52f, vab.z + 0.70f), new Vector3(0.09f, 2.24f, 0.11f), _materials.Concrete);
            GameObject progressBlock = Block(root, "VabAssemblyProgress", PrimitiveType.Cube, new Vector3(_vabDoorLeftX, vab.y + 2.52f, vab.z + 0.04f), new Vector3(0.01f, 0.10f, 0.05f), _materials.Cyan);
            progress = progressBlock.GetComponent<MeshRenderer>();
            progress.enabled = false;

            Vector3 pad = _padWorld;
            Block(root, "LaunchApron", PrimitiveType.Cube, new Vector3(pad.x, groundY - 0.19f, pad.z + 1.48f), new Vector3(2.34f, 0.36f, 0.62f), _materials.Concrete);
            Block(root, "PadMount", PrimitiveType.Cube, new Vector3(pad.x, pad.y + 0.04f, pad.z + 0.32f), new Vector3(0.72f, 0.18f, 0.5f), _materials.DarkSteel);
            Block(root, "PropellantTank", PrimitiveType.Cylinder, new Vector3(pad.x - 0.62f, pad.y + 0.28f, pad.z + 0.64f), new Vector3(0.28f, 0.48f, 0.28f), _materials.Orange).transform.rotation = Quaternion.Euler(0f, 0f, 90f);
            Block(root, "GantryMast", PrimitiveType.Cube, new Vector3(pad.x + 0.76f, pad.y + 1.75f, pad.z + 0.34f), new Vector3(0.16f, 3.80f, 0.22f), _materials.DarkSteel);
            Block(root, "GantryUpperArm", PrimitiveType.Cube, new Vector3(pad.x + 0.38f, pad.y + 2.58f, pad.z + 0.18f), new Vector3(0.90f, 0.11f, 0.20f), _materials.Orange);
            Block(root, "GantryLowerArm", PrimitiveType.Cube, new Vector3(pad.x + 0.40f, pad.y + 1.42f, pad.z + 0.18f), new Vector3(0.84f, 0.09f, 0.18f), _materials.Orange);
            Block(root, "GantryBeacon", PrimitiveType.Sphere, new Vector3(pad.x + 0.76f, pad.y + 3.70f, pad.z + 0.30f), new Vector3(0.20f, 0.20f, 0.20f), _materials.Cyan);
            Block(root, "CryogenicFeedLine", PrimitiveType.Cube, new Vector3(pad.x - 0.33f, pad.y + 0.17f, pad.z + 0.32f), new Vector3(0.64f, 0.07f, 0.14f), _materials.Cyan).GetComponent<MeshRenderer>().sharedMaterial = _materials.Orange;

            Vector3 recovery = _recoveryWorld;
            Block(root, "RecoveryBargeHull", PrimitiveType.Cube, new Vector3(recovery.x, recovery.y - 0.29f, recovery.z + 1.0f), new Vector3(1.70f, 0.22f, 1.0f), _materials.DarkSteel);
            Block(root, "RecoveryDeck", PrimitiveType.Cube, new Vector3(recovery.x, recovery.y - 0.075f, recovery.z + 1.0f), new Vector3(1.46f, 0.18f, 0.92f), _materials.Concrete);
            Block(root, "RecoveryLandingMark", PrimitiveType.Cube, new Vector3(recovery.x, recovery.y + 0.025f, recovery.z + 0.98f), new Vector3(0.40f, 0.028f, 0.40f), _materials.Green);
            Block(root, "PortBeacon", PrimitiveType.Cube, new Vector3(recovery.x - 0.68f, recovery.y + 0.19f, recovery.z + 0.72f), new Vector3(0.12f, 0.28f, 0.12f), _materials.Amber);
            Block(root, "StarboardBeacon", PrimitiveType.Cube, new Vector3(recovery.x + 0.68f, recovery.y + 0.19f, recovery.z + 0.72f), new Vector3(0.12f, 0.28f, 0.12f), _materials.Amber);
        }

        private GameObject Block(Transform parent, string name, PrimitiveType type, Vector3 position, Vector3 scale, Material material)
        {
            GameObject go = GameObject.CreatePrimitive(type);
            go.name = name;
            go.transform.SetParent(parent, false);
            go.transform.localPosition = position;
            go.transform.localScale = scale;
            Collider collider = go.GetComponent<Collider>();
            if (collider != null) { UnityEngine.Object.Destroy(collider); }
            ConfigureRenderer(go.GetComponent<MeshRenderer>(), material);
            return go;
        }

        private void ConfigureRenderer(MeshRenderer renderer, Material material)
        {
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            renderer.lightProbeUsage = LightProbeUsage.Off;
            renderer.reflectionProbeUsage = ReflectionProbeUsage.Off;
            renderer.motionVectorGenerationMode = MotionVectorGenerationMode.ForceNoMotion;
            renderer.allowOcclusionWhenDynamic = false;
        }

        private PooledVehicleView CreateRocket()
        {
            GameObject root = new GameObject("PooledRocket");
            root.transform.SetParent(_stageRoot, false);
            root.transform.localScale = Vector3.one * RocketDioramaScale;
            RocketRig rig = _assembler.Build(root.transform);
            PooledVehicleView view = new PooledVehicleView(root.transform, rig.OuterPlumeRenderer, false);
            view.Rig = rig;
            view.ThrustRenderers = rig.ThrustRenderers;
            view.FlameBaseScale = rig.Flame.transform.localScale;
            view.FlameBasePositionY = rig.Flame.transform.localPosition.y;
            return view;
        }

        private PooledVehicleView CreateBooster()
        {
            return CreateVehicle("PooledBooster", true);
        }

        private PooledVehicleView CreateVehicle(string name, bool booster)
        {
            GameObject root = new GameObject(name);
            root.transform.SetParent(_stageRoot, false);
            float bodyHeight = booster ? 0.72f : 1.08f;
            float bodyCenter = booster ? 0.70f : 1.05f;
            float bodyDiameter = booster ? 0.32f : 0.36f;
            Block(root.transform, "Fuselage", PrimitiveType.Cylinder, new Vector3(0f, bodyCenter, 0f), new Vector3(bodyDiameter, bodyHeight, bodyDiameter), _materials.Hull).GetComponent<MeshRenderer>().sharedMaterial = _materials.Hull;
            if (!booster)
            {
                Block(root.transform, "PayloadFairing", PrimitiveType.Sphere, new Vector3(0f, 2.16f, 0f), new Vector3(bodyDiameter, 0.58f, bodyDiameter), _materials.Hull);
                Block(root.transform, "AmberTelemetryBand", PrimitiveType.Cube, new Vector3(0f, 1.58f, 0f), new Vector3(bodyDiameter + 0.025f, 0.15f, bodyDiameter + 0.025f), _materials.Orange);
                Block(root.transform, "Interstage", PrimitiveType.Cylinder, new Vector3(0f, 2.04f, 0f), new Vector3(bodyDiameter + 0.015f, 0.05f, bodyDiameter + 0.015f), _materials.DarkSteel);
            }
            else
            {
                Block(root.transform, "RecoveryCollar", PrimitiveType.Cube, new Vector3(0f, 1.25f, 0f), new Vector3(bodyDiameter + 0.03f, 0.12f, bodyDiameter + 0.03f), _materials.DarkSteel);
            }
            GameObject flame = Block(root.transform, "EnginePlume", PrimitiveType.Cylinder, new Vector3(0f, booster ? -0.55f : -0.63f, 0f), booster ? new Vector3(0.23f, 0.62f, 0.23f) : new Vector3(0.25f, 0.72f, 0.25f), _materials.FlameOuter);
            MeshRenderer flameRenderer = flame.GetComponent<MeshRenderer>();
            flameRenderer.enabled = false;
            PooledVehicleView view = new PooledVehicleView(root.transform, flameRenderer, booster);
            view.FlameBaseScale = flame.transform.localScale;
            return view;
        }

        private PooledEffectView CreateMist()
        {
            return CreateEffect("OxygenVentPuff", _materials.Mist);
        }

        private PooledEffectView CreateBurst()
        {
            return CreateEffect("StageBurst", _materials.FlameCore);
        }

        private PooledCrewEscapeView CreateCrewEscape()
        {
            GameObject root = new GameObject("PooledCrewEscapeCapsule");
            root.transform.SetParent(_stageRoot, false);
            Block(root.transform, "EscapeCapsuleBody", PrimitiveType.Sphere, Vector3.zero, new Vector3(0.32f, 0.38f, 0.32f), _materials.Titanium);
            Block(root.transform, "EscapeCapsuleWindowRing", PrimitiveType.Cylinder, new Vector3(0f, 0.015f, 0f), new Vector3(0.335f, 0.042f, 0.335f), _materials.Cyan);
            Block(root.transform, "EscapeCapsuleHeatShield", PrimitiveType.Cylinder, new Vector3(0f, -0.155f, 0f), new Vector3(0.30f, 0.035f, 0.30f), _materials.DarkSteel);
            Block(root.transform, "EscapeCapsuleAbortMotor", PrimitiveType.Cylinder, new Vector3(0f, 0.20f, 0f), new Vector3(0.105f, 0.085f, 0.105f), _materials.Orange);
            GameObject flame = Block(root.transform, "EscapeMotorPlume", PrimitiveType.Cylinder, new Vector3(0f, -0.38f, 0f), new Vector3(0.17f, 0.25f, 0.17f), _materials.FlameOuter);
            MeshRenderer flameRenderer = flame.GetComponent<MeshRenderer>();
            flameRenderer.enabled = false;
            return new PooledCrewEscapeView(root.transform, flameRenderer);
        }

        private PooledEffectView CreateEffect(string name, Material material)
        {
            GameObject root = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            root.name = name;
            root.transform.SetParent(_stageRoot, false);
            Collider collider = root.GetComponent<Collider>();
            if (collider != null) { UnityEngine.Object.Destroy(collider); }
            MeshRenderer renderer = root.GetComponent<MeshRenderer>();
            ConfigureRenderer(renderer, material);
            root.transform.localScale = Vector3.one * 0.08f;
            return new PooledEffectView(root, renderer);
        }

        private static void ShowVehicle(PooledVehicleView view)
        {
            view.Age = 0f;
            if (!view.Root.gameObject.activeSelf) { view.Root.gameObject.SetActive(true); }
        }

        private static void HideVehicle(PooledVehicleView view) { view.Hide(); }
        private static void HideCrewEscape(PooledCrewEscapeView view) { view.Hide(); }
        private static void ShowEffect(PooledEffectView view)
        {
            if (!view.Root.activeSelf) { view.Root.SetActive(true); }
        }
        private static void HideEffect(PooledEffectView view) { view.Hide(); }

        private static PooledVehicleView Find(ObjectPool<PooledVehicleView> pool, RocketInstance identity)
        {
            for (int i = 0; i < pool.Capacity; i++)
            {
                if (!pool.IsInUse(i)) { continue; }
                PooledVehicleView view = pool.GetAt(i);
                if (ReferenceEquals(view.SimulationIdentity, identity)) { return view; }
            }
            return null;
        }

        private static Vector3 WorldPoint(PresentationPointConfig point, float zOffset)
        {
            return new Vector3((float)point.X, (float)point.Y, (float)point.Z + zOffset);
        }

        private static bool IsFinitePositive(float value)
        {
            return value > 0f && !float.IsNaN(value) && !float.IsInfinity(value);
        }
    }
}
