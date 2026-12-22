using System;
using System.Collections.Generic;
using Starbase.Data.Configuration;
using Starbase.Presentation.HUD;
using Starbase.Presentation.Pooling;
using Starbase.Simulation.Pipeline;
using Starbase.Simulation.Starport;
using UnityEngine;
using UnityEngine.Rendering;

using VabBar = Starbase.Presentation.Views.BlueprintArtConfig.VabBar;
using VabSpec = Starbase.Presentation.Views.BlueprintArtConfig.VabSpec;
using VabGhost = Starbase.Presentation.Views.BlueprintArtConfig.VabGhost;
using Crane = Starbase.Presentation.Views.BlueprintArtConfig.Crane;
using LineSpec = Starbase.Presentation.Views.BlueprintArtConfig.LineSpec;
using ConveyorSpec = Starbase.Presentation.Views.BlueprintArtConfig.ConveyorSpec;
using FactorySpec = Starbase.Presentation.Views.BlueprintArtConfig.FactorySpec;
using PadSpec = Starbase.Presentation.Views.BlueprintArtConfig.PadSpec;
using RecoverySpec = Starbase.Presentation.Views.BlueprintArtConfig.RecoverySpec;
using SeaSpec = Starbase.Presentation.Views.BlueprintArtConfig.SeaSpec;
using EffectsSpec = Starbase.Presentation.Views.BlueprintArtConfig.EffectsSpec;
using MistSpec = Starbase.Presentation.Views.BlueprintArtConfig.MistSpec;
using BurstSpec = Starbase.Presentation.Views.BlueprintArtConfig.BurstSpec;
using HaloSpec = Starbase.Presentation.Views.BlueprintArtConfig.HaloSpec;
using FlameSpec = Starbase.Presentation.Views.BlueprintArtConfig.FlameSpec;
using LayoutSpec = Starbase.Presentation.Views.BlueprintArtConfig.LayoutSpec;
using PaletteSpec = Starbase.Presentation.Views.BlueprintArtConfig.PaletteSpec;
using PopupSpec = Starbase.Presentation.Views.BlueprintArtConfig.PopupSpec;
using RocketSpec = Starbase.Presentation.Views.BlueprintArtConfig.RocketSpec;
using OrbitSpec = Starbase.Presentation.Views.BlueprintArtConfig.OrbitSpec;
namespace Starbase.Presentation.Views
{
    /// <summary>
    /// Dark aerospace blueprint stage. Every static structure is baked once into a single CAD-style mesh;
    /// runtime animation only moves pooled vehicles, pooled soft glows, the conveyor item mesh and the capture arms.
    /// </summary>
    public sealed class SpaceportWorldView : IDisposable
    {
        private struct Beacon
        {
            public MeshRenderer Renderer;
            public Color Srgb;
            public float Phase;
            public float Alpha;
        }

        private static readonly int ColorId = Shader.PropertyToID("_Color");

        private readonly PresentationRules _rules;
        private readonly StageMaterials _materials;
        private readonly BlueprintArtConfig _art;
        private readonly RocketAssembler _assembler;
        private readonly Transform _stageRoot;
        private readonly Camera _camera;
        private readonly ObjectPool<PooledVehicleView> _rockets;
        private readonly ObjectPool<PooledVehicleView> _boosters;
        private readonly ObjectPool<PooledEffectView> _mist;
        private readonly ObjectPool<PooledEffectView> _bursts;
        private readonly ObjectPool<PooledCrewEscapeView> _crewEscapes;
        private readonly List<Mesh> _ownedMeshes = new List<Mesh>(16);
        private readonly List<Beacon> _beacons = new List<Beacon>(8);
        private readonly MeshRenderer[] _facilityActive = new MeshRenderer[StarportDevelopment.FacilityCount];
        private readonly MeshRenderer[] _facilityGhost = new MeshRenderer[StarportDevelopment.FacilityCount];
        private readonly MaterialPropertyBlock[] _facilityBlocks = new MaterialPropertyBlock[StarportDevelopment.FacilityCount];
        private readonly float[] _facilityPulse = new float[StarportDevelopment.FacilityCount];
        private readonly List<int>[] _facilityBeacons = new List<int>[StarportDevelopment.FacilityCount];
        private MeshRenderer _itemRenderer;
        private Material _ghostMaterial;
        private readonly MaterialPropertyBlock _fxBlock = new MaterialPropertyBlock();
        private readonly MaterialPropertyBlock _barBlock = new MaterialPropertyBlock();
        private readonly Vector3 _vabWorld;
        private readonly Vector3 _padWorld;
        private readonly Vector3 _recoveryWorld;
        private readonly MeshRenderer _vabBarFill;
        private readonly Transform _armLeft;
        private readonly Transform _armRight;
        private readonly Transform _seaWave;
        private readonly BlueprintMeshBuilder _itemBuilder = new BlueprintMeshBuilder();
        private readonly Mesh _itemMesh;
        private readonly Color _itemOuter;
        private readonly Color _itemCore;
        private readonly Color _itemFill;
        private readonly Color _mistSrgb;
        private readonly Color _cyanSrgb;
        private readonly Color _greenSrgb;
        private readonly Color _warmSrgb;
        private readonly Color _orangeSrgb;
        private readonly float[] _pathLengths;
        private readonly float _pathTotal;
        private readonly Vector2[] _pathPoints;
        private float _elapsed;
        private float _armAngleDeg;
        private float _lastBarProgress = -1f;
        private Color _lastBarColor;
        private TelemetryHud _hud;
        private PipelineOrchestrator _orchestrator;
        private bool _lastCrewedPreview;
        private int _crewEscapeDispatches;
        private int _crewEscapeSafeLandings;

        public SpaceportWorldView(Transform parent, PresentationRules rules, StageMaterials materials)
        {
            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
            _materials = materials ?? throw new ArgumentNullException(nameof(materials));
            _art = materials.Art;
            _assembler = new RocketAssembler(rules.Assembler, materials);
            PresentationLayoutConfig layout = rules.Layout;

            _vabWorld = new Vector3(_art.vab.ghost.centerX, _art.vab.ghost.baseY, (float)layout.Vab.Z);
            _padWorld = new Vector3(_art.pad.centerX, _art.pad.deckY, (float)layout.Pad.Z);
            _recoveryWorld = new Vector3(_art.recovery.centerX, _art.recovery.captureBaseY, (float)layout.Recovery.Z);

            _itemOuter = _materials.Lin(_art.conveyor.itemColor, 1f);
            _itemCore = _materials.Lin(_art.conveyor.itemCoreColor, 1f);
            _itemFill = _materials.Lin(_art.palette.factoryDim, 0.32f);
            _mistSrgb = BlueprintArtConfig.Srgb(_art.effects.mist.color);
            _cyanSrgb = BlueprintArtConfig.Srgb(_art.palette.information);
            _greenSrgb = BlueprintArtConfig.Srgb(_art.palette.recovered);
            _warmSrgb = BlueprintArtConfig.Srgb(_art.effects.flame.innerColor);
            _orangeSrgb = BlueprintArtConfig.Srgb(_art.effects.flame.boosterOuterColor);

            _stageRoot = new GameObject("SpaceportStage").transform;
            _stageRoot.SetParent(parent, false);
            _camera = CreateCamera(parent, layout);
            CreateBackdrop(parent);
            BuildStaticStage(out _vabBarFill, out _armLeft, out _armRight, out _seaWave);
            _armAngleDeg = _art.recovery.armOpenDeg;

            _itemMesh = new Mesh();
            _itemMesh.name = "BlueprintConveyorItems";
            _itemMesh.MarkDynamic();
            _ownedMeshes.Add(_itemMesh);
            GameObject itemGo = new GameObject("ConveyorItems");
            itemGo.transform.SetParent(_stageRoot, false);
            MeshFilter itemFilter = itemGo.AddComponent<MeshFilter>();
            itemFilter.sharedMesh = _itemMesh;
            MeshRenderer itemRenderer = itemGo.AddComponent<MeshRenderer>();
            ConfigureRenderer(itemRenderer, _materials.LineMaterial);
            _itemRenderer = itemRenderer;

            _pathPoints = new Vector2[5];
            _pathPoints[0] = new Vector2(_art.conveyor.beltX0, _art.conveyor.beltY);
            _pathPoints[1] = new Vector2(_art.conveyor.riserX, _art.conveyor.beltY);
            _pathPoints[2] = new Vector2(_art.conveyor.riserX, _art.conveyor.armY1);
            _pathPoints[3] = new Vector2(_art.conveyor.armEndX, _art.conveyor.armY1);
            _pathPoints[4] = new Vector2(_art.conveyor.armEndX, _art.conveyor.armY2);
            _pathLengths = new float[_pathPoints.Length - 1];
            float total = 0f;
            for (int i = 0; i < _pathLengths.Length; i++)
            {
                float len = Vector2.Distance(_pathPoints[i], _pathPoints[i + 1]);
                _pathLengths[i] = len;
                total += len;
            }
            _pathTotal = Mathf.Max(0.0001f, total);

            _rockets = new ObjectPool<PooledVehicleView>(rules.Pools.RocketCount, CreateRocket, ShowVehicle, HideVehicle);
            _boosters = new ObjectPool<PooledVehicleView>(rules.Pools.BoosterCount, CreateBooster, ShowVehicle, HideVehicle);
            _mist = new ObjectPool<PooledEffectView>(rules.Pools.MistCount, CreateMist, ShowEffect, HideEffect);
            _bursts = new ObjectPool<PooledEffectView>(rules.Pools.BurstCount, CreateBurst, ShowEffect, HideEffect);
            _crewEscapes = new ObjectPool<PooledCrewEscapeView>(rules.Pools.CrewEscapeCount, CreateCrewEscape, null, HideCrewEscape);
        }

        public Camera Camera { get { return _camera; } }
        public bool IsStageVisible { get { return _stageRoot != null && _stageRoot.gameObject.activeSelf; } }
        public RocketAssembler Assembler { get { return _assembler; } }
        public int CrewEscapeDispatches { get { return _crewEscapeDispatches; } }
        public int CrewEscapeSafeLandings { get { return _crewEscapeSafeLandings; } }
        public int ActiveCrewEscapeCount { get { return _crewEscapes != null ? _crewEscapes.ActiveCount : 0; } }
        public int ConveyorItemCount { get { return _art.conveyor.itemCount; } }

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
            _orchestrator.OnStarportFacilityChanged += HandleStarportFacilityChanged;
            _hud.Bind(orchestrator);
            ApplyFacilityStates(orchestrator, false);
        }

        public void Tick(float deltaTime)
        {
            float dt = IsFinitePositive(deltaTime) ? deltaTime : 0f;
            _elapsed += dt;
            UpdateVabAssembly();
            RefreshCrewedPreview();
            for (int i = 0; i < _rockets.Capacity; i++)
            {
                PooledVehicleView view = _rockets.GetAt(i);
                if (!_rockets.IsInUse(i)) { continue; }
                if (view.Mode == VehicleVisualMode.VabTransfer) { UpdateVabTransfer(view, dt); }
                else if (view.Mode == VehicleVisualMode.Ascent) { UpdateAscent(view, dt); }
            }
            bool descending = false;
            float descentT = 0f;
            for (int i = 0; i < _boosters.Capacity; i++)
            {
                PooledVehicleView view = _boosters.GetAt(i);
                if (_boosters.IsInUse(i) && view.Mode == VehicleVisualMode.BoosterDescent)
                {
                    float t = UpdateDescent(view, dt);
                    if (!descending || t > descentT) { descentT = t; }
                    descending = true;
                }
            }
            bool offshoreBuilt = _orchestrator != null && _orchestrator.Starport.IsBuilt(StarportFacilityKind.Offshore);
            if (offshoreBuilt) { UpdateArms(dt, descending, descentT); }
            if (IsStageVisible)
            {
                if (_orchestrator != null && _orchestrator.Starport.IsBuilt(StarportFacilityKind.Assembly)) { UpdateConveyor(); }
                UpdateBeacons();
                UpdateFacilityFeedback(dt);
            }
            UpdateEffects(_mist, dt, true);
            UpdateEffects(_bursts, dt, false);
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
                _orchestrator.OnStarportFacilityChanged -= HandleStarportFacilityChanged;
                _orchestrator = null;
            }
            _hud = null;
            for (int i = 0; i < _ownedMeshes.Count; i++)
            {
                if (_ownedMeshes[i] != null) { UnityEngine.Object.Destroy(_ownedMeshes[i]); }
            }
            _ownedMeshes.Clear();
            if (_ghostMaterial != null) { UnityEngine.Object.Destroy(_ghostMaterial); _ghostMaterial = null; }
        }

        // ------------------------------------------------------------------ event handlers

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
            view.Root.rotation = Quaternion.identity;
            ApplyRocketAppearance(view);
            if (_hud != null) { _hud.RequestRefresh(); }
        }

        private void HandleRocketModuleUpgraded(object sender, RocketModuleUpgradedEventArgs e)
        {
            for (int i = 0; i < _rockets.Capacity; i++)
            {
                if (!_rockets.IsInUse(i)) { continue; }
                ApplyRocketAppearance(_rockets.GetAt(i));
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

        private float RocketTopOffset()
        {
            if (_orchestrator == null) { return _art.rocket.heights[0] + _art.rocket.crewHeightExtra; }
            int tier = Mathf.Clamp(_orchestrator.ActiveRocket.Tier, 1, _art.rocket.heights.Length);
            return _art.rocket.heights[tier - 1] + _art.rocket.crewHeightExtra;
        }

        private void HandleCrewEscapeTriggered(object sender, CrewEscapeTriggeredEventArgs e)
        {
            PooledVehicleView rocketView = Find(_rockets, e.Rocket);
            float crewY = Mathf.Min(_art.rocket.heights[_art.rocket.heights.Length - 1] + _art.rocket.crewHeightExtra, RocketTopOffset()) + _art.rocket.crewTowerHeight;
            Vector3 origin = _padWorld + new Vector3(0f, crewY, -0.04f);
            if (rocketView != null)
            {
                origin = rocketView.Root.position + new Vector3(0f, crewY, -0.04f);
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
            escape.Destination = _recoveryWorld + new Vector3(0f, _art.recovery.boosterPopupY - _art.recovery.captureBaseY, 0f);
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
                    SpawnBurst(escape.Destination + new Vector3(0f, -0.10f, 0f), _greenSrgb, 0.22f);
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
                    escape.Flame.transform.localScale = new Vector3(0.11f * pulse, 0.21f * pulse, 1f);
                    StageMaterials.SetGlow(escape.Flame, _fxBlock, _orangeSrgb, 0.85f, 1.25f, 0f, 1.4f);
                }
            }
        }

        private void HandleStageRevenue(object sender, LaunchStageRevenueEventArgs e)
        {
            PooledVehicleView view = Find(_rockets, e.Rocket);
            Vector3 position = view != null ? view.Root.position : _padWorld;
            float top = Mathf.Max(_art.rocket.heights[0], RocketTopOffset());
            if (_hud != null)
            {
                _hud.SpawnStageCurrencyPopup(position + new Vector3(0f, top + 0.02f, 0f), e.StageId, e.Amount);
                _hud.RequestRefresh();
            }
            SpawnBurst(position + new Vector3(0f, _art.effects.launchHalo.centerY + 0.2f, 0f), e.IsFinalStage ? _warmSrgb : _cyanSrgb, e.IsFinalStage ? 0.30f : 0.11f);
            if (e.IsFinalStage && view != null) { _rockets.Release(view); }
        }

        private void HandleLandingStarted(object sender, BoosterLandingStartedEventArgs e)
        {
            PooledVehicleView view = _boosters.Acquire();
            if (view == null) { return; }
            view.SimulationIdentity = e.Booster;
            view.Mode = VehicleVisualMode.BoosterDescent;
            view.Age = 0f;
            view.Origin = _recoveryWorld + new Vector3(_art.recovery.descentStartOffsetX, _art.recovery.descentEntryY, 0f);
            view.Destination = _recoveryWorld;
            view.Root.position = view.Origin;
            view.Root.rotation = Quaternion.identity;
            view.SetThrust(true);
            if (view.Rig != null) { view.Rig.Pulse(0f, 0f); }
        }

        private void HandleBoosterRecovered(object sender, BoosterRecoveredEventArgs e)
        {
            PooledVehicleView view = Find(_boosters, e.Booster);
            if (view != null)
            {
                bool recovered = e.Outcome == RecoveryOutcome.Recovered;
                SpawnBurst(view.Root.position + new Vector3(0f, 0.08f, 0f), recovered ? _mistSrgb : _orangeSrgb, recovered ? 0.24f : 0.30f);
                _boosters.Release(view);
            }
            if (_hud != null)
            {
                bool recovered = e.Outcome == RecoveryOutcome.Recovered;
                _hud.SpawnCurrencyPopup(_recoveryWorld + new Vector3(0f, _art.recovery.boosterPopupY, 0f), recovered ? "+" : "RUD // +", e.CashReward, recovered ? PopupTone.Recovered : PopupTone.Salvage);
                _hud.RequestRefresh();
            }
        }

        private void HandleRecoveryOverflow(object sender, BoosterRecoveryOverflowedEventArgs e)
        {
            PooledVehicleView view = Find(_boosters, e.Booster);
            if (view != null) { _boosters.Release(view); }
            if (_hud != null)
            {
                _hud.SpawnPopup(_recoveryWorld + new Vector3(0f, _art.recovery.boosterPopupY, 0f), "RECOVERY QUEUE OVERFLOW", PopupTone.Alert);
                _hud.RequestRefresh();
            }
        }

        private void HandleBottleneckChanged(object sender, BottleneckChangedEventArgs e)
        {
            if (_hud == null) { return; }
            string label = e.Current == BottleneckState.BOTTLENECK_VAB ? "VAB BOTTLENECK" : (e.Current == BottleneckState.BOTTLENECK_PAD ? "PAD BOTTLENECK" : (e.Current == BottleneckState.BOTTLENECK_RECOVERY ? "RECOVERY BOTTLENECK" : "FLOW BALANCED // 1.10x"));
            _hud.SpawnPopup(_padWorld + new Vector3(0f, _art.layout.dividerTop - _art.pad.deckY + 0.12f, 0f), label, e.Current == BottleneckState.BALANCED ? PopupTone.Recovered : PopupTone.Information);
            _hud.RequestRefresh();
        }

        // ------------------------------------------------------------------ per-frame motion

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
                if (view.Rig != null) { view.Rig.Pulse(0f, 0f); }
                return;
            }
            float t = Mathf.Clamp01(view.Age / duration);
            float eased = t * t * (3f - 2f * t);
            Vector3 position = Vector3.Lerp(view.Origin, view.Destination, eased);
            position.y += Mathf.Sin(t * Mathf.PI) * _art.rocket.boosterRadiusWorld * 0.4f;
            view.Root.position = position;
        }

        private void UpdateAscent(PooledVehicleView view, float dt)
        {
            float duration = Math.Max(0.0001f, (float)_rules.Timing.AscentDurationSec);
            view.Age += dt;
            float t = Mathf.Clamp01(view.Age / duration);
            float flight = t * t;
            Vector3 top = _padWorld + new Vector3(0f, (float)_rules.Layout.FlightTopY, 0f);
            Vector3 position = Vector3.Lerp(_padWorld, top, flight);
            view.Root.position = position;
            if (view.Rig != null)
            {
                float rise = Mathf.Clamp01((position.y - _padWorld.y) / Mathf.Max(0.01f, _art.effects.launchHalo.riseFadeDistance));
                view.Rig.Pulse(view.Age * (float)_rules.Timing.FlamePulseRadiansPerSec, rise);
            }
        }

        private float UpdateDescent(PooledVehicleView view, float dt)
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
            if (thrust && view.Rig != null)
            {
                view.Rig.Pulse(view.Age * (float)_rules.Timing.FlamePulseRadiansPerSec, Mathf.Clamp01(t * 0.6f));
            }
            return t;
        }

        private void UpdateArms(float dt, bool descending, float descentT)
        {
            RecoverySpec r = _art.recovery;
            float target = r.armOpenDeg;
            if (descending && r.armCloseEnd > r.armCloseStart)
            {
                float u = Mathf.Clamp01((descentT - r.armCloseStart) / (r.armCloseEnd - r.armCloseStart));
                u = u * u * (3f - 2f * u);
                target = Mathf.Lerp(r.armOpenDeg, r.armCloseDeg, u);
            }
            _armAngleDeg = Mathf.Lerp(_armAngleDeg, target, 1f - Mathf.Exp(-Mathf.Max(0.01f, r.armResponseSpeed) * dt));
            float rad = _armAngleDeg * Mathf.Deg2Rad;
            if (_armLeft != null) { _armLeft.localRotation = Quaternion.Euler(0f, 0f, rad); }
            if (_armRight != null) { _armRight.localRotation = Quaternion.Euler(0f, 0f, -rad); }
        }

        private void UpdateConveyor()
        {
            ConveyorSpec c = _art.conveyor;
            _itemBuilder.Clear();
            float hs = c.itemSize * 0.5f;
            float hc = c.itemCoreSize * 0.5f;
            int count = Mathf.Max(1, c.itemCount);
            float itemZ = -0.10f;
            for (int i = 0; i < count; i++)
            {
                float phase = Mathf.Repeat(c.itemPhase + i / (float)count, 1f);
                float distance = Mathf.Repeat(phase + _elapsed * c.itemSpeed / _pathTotal, 1f) * _pathTotal;
                Vector2 pos = _pathPoints[_pathPoints.Length - 1];
                float acc = 0f;
                for (int s = 0; s < _pathLengths.Length; s++)
                {
                    float len = _pathLengths[s];
                    if (distance <= acc + len || s == _pathLengths.Length - 1)
                    {
                        float local = len > 0.00001f ? Mathf.Clamp01((distance - acc) / len) : 0f;
                        pos = Vector2.Lerp(_pathPoints[s], _pathPoints[s + 1], local);
                        break;
                    }
                    acc += len;
                }
                float edge = Mathf.Clamp01(Mathf.Min(distance / 0.07f, (_pathTotal - distance) / 0.07f));
                float size = 0.45f + 0.55f * edge;
                float h = hs * size;
                float h2 = hc * size;
                float px = pos.x;
                float py = pos.y + Mathf.Sin(_elapsed * 5f + i * 1.3f) * c.itemSize * 0.12f;
                _itemBuilder.Fill(_itemFill, px - h, py - h, px + h, py + h, itemZ + 0.002f);
                _itemBuilder.StrokeRect(px - h, py - h, px + h, py + h, itemZ, _art.line.thin, _itemOuter);
                _itemBuilder.Fill(_itemCore, px - h2, py - h2, px + h2, py + h2, itemZ - 0.001f);
            }
            _itemBuilder.Apply(_itemMesh);
        }

        private void UpdateBeacons()
        {
            for (int i = 0; i < _beacons.Count; i++)
            {
                Beacon b = _beacons[i];
                if (b.Renderer == null) { continue; }
                float alpha = b.Alpha * (0.55f + 0.35f * Mathf.Sin(_elapsed * 2.4f + b.Phase));
                StageMaterials.SetGlow(b.Renderer, _fxBlock, b.Srgb, alpha, 1.8f, 0f, 1.8f);
            }
            if (_seaWave != null)
            {
                _seaWave.localPosition = new Vector3(Mathf.Sin(_elapsed * 0.55f) * 0.028f, Mathf.Sin(_elapsed * 0.8f) * 0.004f, 0f);
            }
        }

        private void UpdateVabAssembly()
        {
            if (_orchestrator == null || _vabBarFill == null) { return; }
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
            bool active = progress > 0.0005f;
            if (_vabBarFill.enabled != active) { _vabBarFill.enabled = active; }
            if (!active) { return; }
            VabBar bar = _art.vab.bar;
            float innerW = bar.x1 - bar.x0 - 2f * bar.padding;
            float innerH = bar.y1 - bar.y0 - 2f * bar.padding;
            _vabBarFill.transform.localPosition = new Vector3(bar.x0 + bar.padding, bar.y0 + bar.padding, -0.02f);
            _vabBarFill.transform.localScale = new Vector3(Mathf.Max(0.0001f, innerW * progress), innerH, 1f);
            string hex = progress < 0.34f ? bar.low : (progress < 0.67f ? bar.mid : bar.high);
            Color linear = BlueprintArtConfig.Srgb(hex).linear;
            linear.a = 1f;
            if (Mathf.Abs(progress - _lastBarProgress) > 0.001f || linear != _lastBarColor)
            {
                _lastBarProgress = progress;
                _lastBarColor = linear;
                _vabBarFill.GetPropertyBlock(_barBlock);
                _barBlock.SetColor(ColorId, linear);
                _vabBarFill.SetPropertyBlock(_barBlock);
            }
        }

        private void UpdateEffects(ObjectPool<PooledEffectView> pool, float dt, bool mist)
        {
            for (int i = 0; i < pool.Capacity; i++)
            {
                if (!pool.IsInUse(i)) { continue; }
                PooledEffectView fx = pool.GetAt(i);
                fx.Age += dt;
                if (fx.Age >= fx.Duration) { pool.Release(fx); continue; }
                float t = fx.Age / fx.Duration;
                if (mist)
                {
                    float eased = 1f - (1f - t) * (1f - t) * (1f - t);
                    Vector3 position = fx.StartPosition + fx.Velocity * fx.Age;
                    float swirl = fx.SwirlPhase + fx.Age * fx.SpinDegreesPerSec * Mathf.Deg2Rad;
                    position.x += Mathf.Sin(swirl) * fx.SwirlRadius * t;
                    position.y += Mathf.Cos(swirl) * fx.SwirlRadius * 0.45f * t;
                    fx.Root.transform.position = position;
                    fx.Root.transform.localScale = Vector3.LerpUnclamped(fx.StartScale, fx.EndScale, eased);
                    fx.Root.transform.localRotation = Quaternion.Euler(0f, 0f, fx.Seed * 360f + fx.SpinDegreesPerSec * fx.Age);
                    float fadeIn = fx.FadeInFraction > 0.0001f ? Mathf.SmoothStep(0f, 1f, Mathf.Clamp01(t / fx.FadeInFraction)) : 1f;
                    float fadeOut = fx.FadeOutStart < 0.999f ? 1f - Mathf.SmoothStep(0f, 1f, Mathf.Clamp01((t - fx.FadeOutStart) / (1f - fx.FadeOutStart))) : 1f;
                    StageMaterials.SetGlow(fx.Renderer, _fxBlock, _mistSrgb, fx.AlphaScale * fadeIn * fadeOut, fx.GlowIntensity, 0f, fx.GlowFalloff);
                }
                else
                {
                    float eased = 1f - (1f - t) * (1f - t);
                    Vector3 position = fx.StartPosition + fx.Velocity * fx.Age;
                    fx.Root.transform.position = position;
                    fx.Root.transform.localScale = Vector3.LerpUnclamped(fx.StartScale, fx.EndScale, eased);
                    fx.Root.transform.localRotation = Quaternion.Euler(0f, 0f, fx.Seed * 360f + fx.SpinDegreesPerSec * fx.Age);
                    float alpha = fx.AlphaScale * (1f - t) * (1f - t);
                    StageMaterials.SetGlow(fx.Renderer, _fxBlock, fx.Tint, alpha, fx.GlowIntensity, 0f, fx.GlowFalloff);
                }
            }
        }

        private static float Hash(int n)
        {
            float v = Mathf.Sin(n * 12.9898f + 4.1414f) * 43758.5453f;
            return v - Mathf.Floor(v);
        }

        private void SpawnMist(Vector3 launchPosition)
        {
            MistSpec m = _art.effects.mist;
            int clouds = Mathf.Max(1, m.count);
            int puffs = Mathf.Max(1, m.puffsPerCloud);
            int index = 0;
            for (int c = 0; c < clouds; c++)
            {
                float side = (c % 2 == 0) ? -1f : 1f;
                int row = c / 2;
                float lateral = m.lateralBase + m.lateralStep * row;
                for (int p = 0; p < puffs; p++)
                {
                    PooledEffectView fx = _mist.Acquire();
                    if (fx == null) { return; }
                    index++;
                    float r0 = Hash(index * 7 + 1);
                    float r1 = Hash(index * 7 + 2);
                    float r2 = Hash(index * 7 + 3);
                    float r3 = Hash(index * 7 + 4);
                    float r4 = Hash(index * 7 + 5);
                    fx.Kind = 0;
                    fx.Seed = r0;
                    fx.Age = 0f;
                    fx.Duration = m.durationSec * (0.86f + 0.26f * r1);
                    fx.StartPosition = launchPosition + new Vector3(
                        side * lateral * m.startOffsetXFactor + (r2 - 0.5f) * m.puffSpread * m.startScale * 1.6f,
                        m.startOffsetYBase + m.startOffsetYStep * row + (r3 - 0.5f) * m.puffSpread * 0.22f,
                        m.startOffsetZ + p * 0.0015f);
                    fx.Velocity = new Vector3(
                        side * (m.velocityXBase + m.velocityXStep * row) * (0.82f + 0.36f * r4),
                        (m.velocityYBase + m.velocityYStep * row) * (0.78f + 0.44f * r0),
                        0f);
                    float jitter = m.puffScaleJitter;
                    float rowShrink = 1f - m.endRowShrink * row;
                    fx.StartScale = Vector3.one * m.startScale * (0.82f + 0.36f * r1);
                    fx.EndScale = new Vector3(
                        m.endScaleX * (1f + jitter * (r2 - 0.5f) * 2f) * rowShrink,
                        m.endScaleY * (1f + jitter * (r3 - 0.5f) * 2f) * rowShrink,
                        1f);
                    fx.AlphaScale = m.alpha * (0.78f + 0.34f * r4);
                    fx.FadeInFraction = m.fadeInFraction;
                    fx.FadeOutStart = m.fadeOutStart;
                    fx.SpinDegreesPerSec = (r0 - 0.5f) * 2f * m.swirlDegPerSec;
                    fx.SwirlRadius = m.puffSpread * m.endScaleX * 0.16f * (0.5f + r2);
                    fx.SwirlPhase = r3 * Mathf.PI * 2f;
                    fx.GlowFalloff = 1.35f;
                    fx.GlowIntensity = 1.05f;
                    fx.Root.transform.position = fx.StartPosition;
                    fx.Root.transform.localScale = fx.StartScale;
                    fx.Root.transform.localRotation = Quaternion.identity;
                }
            }
        }

        private void SpawnBurst(Vector3 position, Color srgb, float radius)
        {
            PooledEffectView fx = _bursts.Acquire();
            if (fx == null) { return; }
            BurstSpec burst = _art.effects.burst;
            fx.Kind = 1;
            fx.Seed = Hash((int)((position.x + 4f) * 97f + (position.y + 2f) * 53f + _elapsed * 13f));
            fx.Tint = srgb;
            fx.Age = 0f;
            fx.Duration = burst.durationSec;
            fx.StartPosition = position;
            fx.Velocity = new Vector3(0f, radius * burst.riseFactor * 2f, 0f);
            fx.StartScale = Vector3.one * (radius * burst.sizeScale * burst.startScaleFactor);
            fx.EndScale = Vector3.one * (radius * burst.sizeScale);
            fx.AlphaScale = 0.9f;
            fx.SpinDegreesPerSec = burst.spinDegPerSec;
            fx.GlowFalloff = 1.8f;
            fx.GlowIntensity = 1.3f;
            fx.Root.transform.position = position;
            fx.Root.transform.localScale = fx.StartScale;
            fx.Root.transform.localRotation = Quaternion.identity;
        }

        // ------------------------------------------------------------------ construction

        private Camera CreateCamera(Transform parent, PresentationLayoutConfig layout)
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
            camera.backgroundColor = StageMaterials.ParseColor(_art.background.bottomColor, "background");
            camera.allowHDR = false;
            camera.allowMSAA = false;
            camera.useOcclusionCulling = false;
            camera.depth = -1f;
            return camera;
        }

        private void CreateBackdrop(Transform parent)
        {
            GameObject quad = new GameObject("BlueprintDeepSpaceBackdrop");
            quad.transform.SetParent(parent, false);
            float size = _camera.orthographicSize;
            float aspect = Mathf.Max(_camera.aspect, 0.1f);
            // The shader composes its grid, moon, stars and arc in viewport UV space.
            // Fit the sheet to the orthographic viewport so the full composition is visible.
            quad.transform.position = new Vector3(_camera.transform.position.x, _camera.transform.position.y, 3f);
            quad.transform.localScale = new Vector3(size * 2f * aspect * 1.004f, size * 2f * 1.004f, 1f);
            MeshFilter filter = quad.AddComponent<MeshFilter>();
            Mesh quadMesh = new Mesh(); quadMesh.name = "BlueprintBackdropQuad";
            quadMesh.vertices = new[] { new Vector3(-0.5f, -0.5f, 0f), new Vector3(0.5f, -0.5f, 0f), new Vector3(0.5f, 0.5f, 0f), new Vector3(-0.5f, 0.5f, 0f) };
            quadMesh.uv = new[] { new Vector2(0f, 0f), new Vector2(1f, 0f), new Vector2(1f, 1f), new Vector2(0f, 1f) };
            quadMesh.triangles = new[] { 0, 2, 1, 0, 3, 2 };
            quadMesh.RecalculateBounds(); filter.sharedMesh = quadMesh; _ownedMeshes.Add(quadMesh);
            MeshRenderer renderer = quad.AddComponent<MeshRenderer>();
            ConfigureRenderer(renderer, _materials.BackgroundMaterial);
        }

        private MeshRenderer CreateMeshObject(Transform parent, string name, BlueprintMeshBuilder builder, Material material)
        {
            GameObject go = new GameObject(name);
            go.transform.SetParent(parent, false);
            MeshFilter filter = go.AddComponent<MeshFilter>();
            Mesh mesh = new Mesh();
            mesh.name = name;
            builder.Apply(mesh);
            filter.sharedMesh = mesh;
            _ownedMeshes.Add(mesh);
            MeshRenderer renderer = go.AddComponent<MeshRenderer>();
            ConfigureRenderer(renderer, material);
            return renderer;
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

        private void AddBeacon(Vector3 position, float radius, string hex, float phase, float alpha)
        {
            GameObject go = new GameObject("Beacon");
            go.transform.SetParent(_stageRoot, false);
            go.transform.localPosition = position;
            go.transform.localScale = new Vector3(radius * 2f, radius * 2f, 1f);
            MeshFilter filter = go.AddComponent<MeshFilter>();
            filter.sharedMesh = _materials.Disc;
            MeshRenderer renderer = go.AddComponent<MeshRenderer>();
            ConfigureRenderer(renderer, _materials.GlowMaterial);
            _beacons.Add(new Beacon { Renderer = renderer, Srgb = BlueprintArtConfig.Srgb(hex), Phase = phase, Alpha = alpha });
        }

        private void BuildStaticStage(out MeshRenderer barFill, out Transform armLeft, out Transform armRight, out Transform seaWave)
        {
            for (int i = 0; i < StarportDevelopment.FacilityCount; i++) { _facilityBlocks[i] = new MaterialPropertyBlock(); _facilityBeacons[i] = new List<int>(); }
            _ghostMaterial = new Material(_materials.LineMaterial);
            _ghostMaterial.SetColor("_Color", new Color(0.56f, 0.72f, 0.92f, 0.36f));
            _ghostMaterial.SetFloat("_GlowStrength", 0.16f);
            _ghostMaterial.SetFloat("_Intensity", 0.8f);

            // Stage 0: only the starter deck and its service mast are lit from the first frame.
            BlueprintMeshBuilder starter = new BlueprintMeshBuilder();
            PadSpec p = _art.pad;
            Color deckFill = _materials.Lin(_art.palette.rocketFill, 0.95f);
            float sl = p.centerX - p.deckHalfWidth, sr = p.centerX + p.deckHalfWidth;
            float sfl = p.centerX - p.deckFootHalfWidth, sfr = p.centerX + p.deckFootHalfWidth;
            float sdb = p.deckY - p.deckThickness;
            starter.Fill(deckFill, sfl, p.baseY, sfr, sdb, 0.04f);
            starter.FillConvex(deckFill, new List<Vector2>(4) { new Vector2(sfl, sdb), new Vector2(sfr, sdb), new Vector2(sr, p.deckY), new Vector2(sl, p.deckY) }, 0.04f);
            starter.Line2(sl, p.deckY, sr, p.deckY, 0f, _art.line.bold, _materials.Lin(_art.palette.padLine, 0.95f));
            starter.Line2(p.mastX, p.mastBaseY, p.mastX, p.mastTopY, 0f, _art.line.thin, _materials.Lin(_art.palette.alert, 0.9f));
            _facilityActive[(int)StarportFacilityKind.LaunchPad] = CreateMeshObject(_stageRoot, "Facility_LaunchPad_Active", starter, _materials.LineMaterial);

            // Stage 1: core manufacturing centre (saw-tooth hall and chimney).
            BlueprintMeshBuilder factory = new BlueprintMeshBuilder();
            BuildConveyor(factory, true, false);
            _facilityActive[(int)StarportFacilityKind.Manufacturing] = CreateMeshObject(_stageRoot, "Facility_Manufacturing_Active", factory, _materials.LineMaterial);

            // Stage 2: VAB tower and the automatic roller/riser conveyor.
            BlueprintMeshBuilder assembly = new BlueprintMeshBuilder();
            BuildVab(assembly);
            BuildConveyor(assembly, false, true);
            _facilityActive[(int)StarportFacilityKind.Assembly] = CreateMeshObject(_stageRoot, "Facility_Assembly_Active", assembly, _materials.LineMaterial);

            // Stage 3: cargo/tower and umbilical fill tower.
            BlueprintMeshBuilder fuelling = new BlueprintMeshBuilder();
            BuildPad(fuelling);
            _facilityActive[(int)StarportFacilityKind.Propellant] = CreateMeshObject(_stageRoot, "Facility_Propellant_Active", fuelling, _materials.LineMaterial);

            // Stage 4: offshore truss, capture arms and recovery vessel.
            BlueprintMeshBuilder offshore = new BlueprintMeshBuilder();
            BuildRecovery(offshore);
            _facilityActive[(int)StarportFacilityKind.Offshore] = CreateMeshObject(_stageRoot, "Facility_Offshore_Active", offshore, _materials.LineMaterial);

            BlueprintMeshBuilder env = new BlueprintMeshBuilder();
            BuildSeaAndGround(env);
            CreateMeshObject(_stageRoot, "BlueprintStageEnvironment", env, _materials.LineMaterial);

            for (int i = 0; i < StarportDevelopment.FacilityCount; i++)
            {
                BlueprintMeshBuilder ghost = new BlueprintMeshBuilder();
                BuildFacilityGhost(ghost, (StarportFacilityKind)i);
                _facilityGhost[i] = CreateMeshObject(_stageRoot, "Facility_" + ((StarportFacilityKind)i) + "_Blueprint", ghost, _ghostMaterial);
            }

            BlueprintMeshBuilder unit = new BlueprintMeshBuilder();
            unit.Fill(new Color(1f, 1f, 1f, 1f), 0f, 0f, 1f, 1f, 0f);
            barFill = CreateMeshObject(_stageRoot, "VabStatusBarFill", unit, _materials.LineMaterial);
            barFill.enabled = false;

            BlueprintMeshBuilder armBuilder = new BlueprintMeshBuilder();
            BuildArm(armBuilder);
            Mesh armMesh = new Mesh();
            armMesh.name = "BlueprintCaptureArm";
            armBuilder.Apply(armMesh);
            _ownedMeshes.Add(armMesh);
            RecoverySpec r = _art.recovery;
            armLeft = CreateArmObject("CaptureArmPort", armMesh, r.centerX - r.towerHalfWidth, r.armY, 1f);
            armRight = CreateArmObject("CaptureArmStarboard", armMesh, r.centerX + r.towerHalfWidth, r.armY, -1f);

            BlueprintMeshBuilder seaBuilder = new BlueprintMeshBuilder();
            BuildSeaWaves(seaBuilder);
            seaWave = CreateMeshObject(_stageRoot, "RecoverySeaWaves", seaBuilder, _materials.LineMaterial).transform;

            AddBeacon(new Vector3(_art.vab.roofBeaconX, _art.vab.roofBeaconY, -0.08f), 0.022f, _art.palette.beacon, 0.4f, 0.95f);
            _facilityBeacons[(int)StarportFacilityKind.Manufacturing].Add(_beacons.Count - 1);
            AddBeacon(new Vector3(_art.pad.mastX, _art.pad.mastTopY + _art.pad.mastBeaconRadius, -0.08f), _art.pad.mastBeaconRadius, _art.palette.alert, 1.7f, 0.95f);
            _facilityBeacons[(int)StarportFacilityKind.LaunchPad].Add(_beacons.Count - 1);
            AddBeacon(new Vector3(_art.recovery.centerX, _art.recovery.mastTopY + 0.035f, -0.08f), _art.recovery.platformBeaconRadius, _art.palette.beacon, 2.6f, 0.95f);
            _facilityBeacons[(int)StarportFacilityKind.Offshore].Add(_beacons.Count - 1);
            for (int i = 0; i < _art.recovery.platformBeaconXs.Length; i++)
            {
                AddBeacon(new Vector3(_art.recovery.platformBeaconXs[i], _art.recovery.platformTopY + 0.045f, -0.08f), _art.recovery.platformBeaconRadius, _art.palette.recovered, 3.1f + i * 1.4f, 0.9f);
                _facilityBeacons[(int)StarportFacilityKind.Offshore].Add(_beacons.Count - 1);
            }
            ApplyFacilityStates(null, false);
        }

        private void BuildFacilityGhost(BlueprintMeshBuilder b, StarportFacilityKind kind)
        {
            Color ink = new Color(0.42f, 0.66f, 0.92f, 0.62f);
            float width = _art.line.thin * 1.15f;
            float x0, x1, y0, y1;
            if (kind == StarportFacilityKind.LaunchPad) { x0 = _art.pad.centerX - _art.pad.deckHalfWidth; x1 = _art.pad.centerX + _art.pad.deckHalfWidth; y0 = _art.pad.baseY; y1 = _art.pad.deckY; }
            else if (kind == StarportFacilityKind.Manufacturing) { FactorySpec f = _art.conveyor.factory; x0 = f.x0; x1 = f.x1; y0 = f.baseY; y1 = Mathf.Max(f.chimneyTopY, f.toothPeakY); }
            else if (kind == StarportFacilityKind.Assembly) { x0 = _art.vab.x0; x1 = Mathf.Max(_art.vab.x1, _art.conveyor.armEndX); y0 = _art.vab.baseY; y1 = Mathf.Max(_art.vab.topY, _art.conveyor.armY1); }
            else if (kind == StarportFacilityKind.Propellant) { x0 = _art.pad.centerX - _art.pad.deckFootHalfWidth; x1 = _art.pad.mastX + _art.pad.mastHalfWidth * 2f; y0 = _art.pad.baseY; y1 = _art.pad.mastTopY + _art.pad.mastBeaconRadius * 2f; }
            else { RecoverySpec r = _art.recovery; x0 = r.centerX - Mathf.Max(r.platformHalfWidth, r.platformFootHalfWidth); x1 = r.centerX + Mathf.Max(r.platformHalfWidth, r.platformFootHalfWidth); y0 = Mathf.Min(r.platformFootY, r.platformBottomY); y1 = r.mastTopY; }
            const float dash = 0.085f, gap = 0.06f;
            for (float x = x0; x < x1; x += dash + gap)
            {
                float xe = Mathf.Min(x + dash, x1);
                b.Line2(x, y0, xe, y0, -0.015f, width, ink);
                b.Line2(x, y1, xe, y1, -0.015f, width, ink);
            }
            for (float y = y0; y < y1; y += dash + gap)
            {
                float ye = Mathf.Min(y + dash, y1);
                b.Line2(x0, y, x0, ye, -0.015f, width, ink);
                b.Line2(x1, y, x1, ye, -0.015f, width, ink);
            }
            // Cross-braces make the unfinished footprint read as a construction plan, not a dim active building.
            float cx = (x0 + x1) * 0.5f, cy = (y0 + y1) * 0.5f;
            b.Line2(cx - 0.08f, cy, cx + 0.08f, cy, -0.015f, width, ink);
            b.Line2(cx, cy - 0.08f, cx, cy + 0.08f, -0.015f, width, ink);
        }

        private void HandleStarportFacilityChanged(object sender, StarportFacilityChangedEventArgs e)
        {
            int index = (int)e.Kind;
            if (index >= 0 && index < _facilityPulse.Length) { _facilityPulse[index] = 1f; }
            ApplyFacilityStates(_orchestrator, false);
        }

        private void ApplyFacilityStates(PipelineOrchestrator orchestrator, bool quiet)
        {
            for (int i = 0; i < StarportDevelopment.FacilityCount; i++)
            {
                StarportFacilityKind kind = (StarportFacilityKind)i;
                StarportFacilityState state = orchestrator != null ? orchestrator.Starport.StateOf(kind) : (i == 0 ? StarportFacilityState.BuiltActive : StarportFacilityState.LockedBlueprint);
                bool built = state != StarportFacilityState.LockedBlueprint;
                if (_facilityActive[i] != null) { _facilityActive[i].enabled = built; }
                if (_facilityGhost[i] != null) { _facilityGhost[i].enabled = !built; }
                if (_facilityBeacons[i] != null)
                {
                    for (int n = 0; n < _facilityBeacons[i].Count; n++) { Beacon beacon = _beacons[_facilityBeacons[i][n]]; if (beacon.Renderer != null) { beacon.Renderer.enabled = built; } }
                }
                ApplyFacilityTint(i, orchestrator != null ? orchestrator.Starport.UpgradeTier(kind) : 0);
            }
            bool offshore = orchestrator == null ? false : orchestrator.Starport.IsBuilt(StarportFacilityKind.Offshore);
            if (_armLeft != null) { _armLeft.gameObject.SetActive(offshore); }
            if (_armRight != null) { _armRight.gameObject.SetActive(offshore); }
            if (_seaWave != null) { _seaWave.gameObject.SetActive(offshore); }
            if (_itemRenderer != null) { _itemRenderer.enabled = orchestrator != null && orchestrator.Starport.IsBuilt(StarportFacilityKind.Assembly); }
            if (_vabBarFill != null) { _vabBarFill.enabled = orchestrator != null && orchestrator.Starport.IsBuilt(StarportFacilityKind.Assembly); }
        }

        private void ApplyFacilityTint(int index, int upgradeTier)
        {
            MeshRenderer renderer = _facilityActive[index];
            if (renderer == null) { return; }
            float pulse = _facilityPulse[index];
            float boost = 1f + Mathf.Max(0, upgradeTier) * 0.075f + pulse * 0.8f;
            Color tint = new Color(boost, boost * (0.98f + Mathf.Min(0.08f, upgradeTier * 0.02f)), boost * (0.92f + pulse * 0.12f), 1f);
            _facilityBlocks[index].SetColor(ColorId, tint);
            renderer.SetPropertyBlock(_facilityBlocks[index]);
        }

        private void UpdateFacilityFeedback(float dt)
        {
            bool dirty = false;
            for (int i = 0; i < _facilityPulse.Length; i++)
            {
                if (_facilityPulse[i] <= 0f) { continue; }
                _facilityPulse[i] = Mathf.Max(0f, _facilityPulse[i] - dt * 1.9f);
                StarportFacilityKind kind = (StarportFacilityKind)i;
                int tier = _orchestrator != null ? _orchestrator.Starport.UpgradeTier(kind) : 0;
                ApplyFacilityTint(i, tier);
                dirty = true;
            }
            if (dirty) { }
        }

        private Transform CreateArmObject(string name, Mesh mesh, float x, float y, float scaleX)
        {
            GameObject go = new GameObject(name);
            go.transform.SetParent(_stageRoot, false);
            go.transform.localPosition = new Vector3(x, y, _padWorld.z - 0.06f);
            go.transform.localScale = new Vector3(scaleX, 1f, 1f);
            MeshFilter filter = go.AddComponent<MeshFilter>();
            filter.sharedMesh = mesh;
            MeshRenderer renderer = go.AddComponent<MeshRenderer>();
            ConfigureRenderer(renderer, _materials.LineMaterial);
            return go.transform;
        }

        // ------------------------------------------------------------------ VAB (amber gold)

        private void BuildVab(BlueprintMeshBuilder b)
        {
            PaletteSpec pal = _art.palette;
            LineSpec L = _art.line;
            VabSpec v = _art.vab;
            const float fz = 0.04f;
            const float z = 0f;
            Color vab = _materials.Vab;
            Color vabDim = _materials.VabDim;
            Color fill = _materials.Lin(pal.rocketFill, 0.95f);

            List<Vector2> body = new List<Vector2>(6)
            {
                new Vector2(v.x0, v.baseY), new Vector2(v.x1, v.baseY),
                new Vector2(v.x1, v.topY - v.crownChamfer), new Vector2(v.x1 - v.crownChamfer, v.topY),
                new Vector2(v.x0 + v.crownChamfer, v.topY), new Vector2(v.x0, v.topY - v.crownChamfer)
            };
            b.FillConvex(fill, body, fz);

            // Dormant rocket silhouette being assembled inside the bay.
            VabGhost g = v.ghost;
            float gh = g.topY - g.baseY;
            float noseY = g.baseY + gh * g.noseStartFraction;
            int noseSteps = 10;
            List<Vector2> ghost = new List<Vector2>(24);
            ghost.Add(new Vector2(g.centerX - g.radius, g.baseY));
            ghost.Add(new Vector2(g.centerX + g.radius, g.baseY));
            for (int i = 0; i <= noseSteps; i++)
            {
                float u = i / (float)noseSteps;
                float y = Mathf.Lerp(noseY, g.topY, u);
                float hw = g.radius * Mathf.Pow(Mathf.Max(0f, 1f - u * u), 0.62f);
                ghost.Add(new Vector2(g.centerX + hw, y));
            }
            for (int i = noseSteps - 1; i >= 0; i--)
            {
                float u = i / (float)noseSteps;
                float y = Mathf.Lerp(noseY, g.topY, u);
                float hw = g.radius * Mathf.Pow(Mathf.Max(0f, 1f - u * u), 0.62f);
                ghost.Add(new Vector2(g.centerX - hw, y));
            }
            b.FillConvex(_materials.Lin(g.fill, 0.92f), ghost, fz);
            Color ghostLine = _materials.Lin(g.line, g.lineAlpha);
            b.Polyline(ghost, true, z, L.thin, ghostLine);
            Color ghostDetail = _materials.Lin(g.line, g.detailAlpha);
            b.Line2(g.centerX, g.baseY, g.centerX, noseY, z, L.hair, ghostDetail);
            b.Line2(g.centerX - g.radius, noseY, g.centerX + g.radius, noseY, z, L.thin, ghostLine);
            float[] rings = { 0.24f, 0.46f, 0.64f };
            for (int i = 0; i < rings.Length; i++)
            {
                float y = Mathf.Lerp(g.baseY, noseY, rings[i]);
                b.Line2(g.centerX - g.radius, y, g.centerX + g.radius, y, z, L.hair, ghostDetail);
            }

            // Outer shell and interior scaffold.
            b.Polyline(body, true, z, L.bold, vab);
            float ix0 = v.x0 + v.inset, ix1 = v.x1 - v.inset;
            float iy0 = v.baseY + v.inset, iy1 = v.topY - v.inset;
            b.StrokeRect(ix0, iy0, ix1, iy1, z, L.thin, _materials.Lin(pal.vab, 0.55f));
            int floors = Mathf.Max(1, v.floors);
            for (int i = 1; i < floors; i++)
            {
                float y = Mathf.Lerp(iy0, iy1, i / (float)floors);
                b.Line2(ix0, y, ix1, y, z, L.thin, _materials.Lin(pal.vab, v.floorLineAlpha));
            }
            for (int i = 0; i < floors; i++)
            {
                float y0 = Mathf.Lerp(iy0, iy1, i / (float)floors);
                float y1 = Mathf.Lerp(iy0, iy1, (i + 1) / (float)floors);
                Color brace = _materials.Lin(pal.vab, v.braceFillAlpha * 0.34f);
                if (i % 2 == 0) { b.Line2(ix0, y0, ix1, y1, z, L.hair, brace); b.Line2(ix1, y0, ix0, y1, z, L.hair, _materials.Lin(pal.vab, v.braceFillAlpha * 0.18f)); }
                else { b.Line2(ix1, y0, ix0, y1, z, L.hair, brace); b.Line2(ix0, y0, ix1, y1, z, L.hair, _materials.Lin(pal.vab, v.braceFillAlpha * 0.18f)); }
            }
            int columns = Mathf.Max(1, v.columns);
            for (int i = 1; i < columns; i++)
            {
                float x = Mathf.Lerp(ix0, ix1, i / (float)columns);
                b.Line2(x, iy0, x, iy1, z, L.thin, _materials.Lin(pal.vab, v.floorLineAlpha * 0.78f));
            }
            for (int i = 0; i <= floors; i++)
            {
                float y = Mathf.Lerp(iy0, iy1, i / (float)floors);
                b.Line2(v.x0, y, v.x0 + v.hatchInset, y, z, L.hair, vabDim);
            }
            // Roof mast.
            b.Line2(v.x0 + v.hatchInset, v.topY, v.x0 + v.hatchInset, v.topY + 0.11f, z, L.thin, vab);
            b.Line2(v.x0 + v.hatchInset - 0.03f, v.topY + 0.085f, v.x0 + v.hatchInset + 0.03f, v.topY + 0.085f, z, L.hair, vab);

            // Tower crane.
            Crane c = v.crane;
            float mh = c.mastHalfWidth;
            float mastBase = v.baseY;
            Color craneDim = _materials.Lin(pal.vab, 0.72f);
            b.Line2(c.mastX - mh, mastBase, c.mastX - mh, c.mastTopY, z, L.thin, vab);
            b.Line2(c.mastX + mh, mastBase, c.mastX + mh, c.mastTopY, z, L.thin, vab);
            int rungs = Mathf.Max(2, Mathf.RoundToInt((c.mastTopY - mastBase) / 0.145f));
            for (int i = 0; i <= rungs; i++)
            {
                float y = Mathf.Lerp(mastBase, c.mastTopY, i / (float)rungs);
                b.Line2(c.mastX - mh, y, c.mastX + mh, y, z, L.hair, craneDim);
                if (i < rungs)
                {
                    float y2 = Mathf.Lerp(mastBase, c.mastTopY, (i + 1) / (float)rungs);
                    b.Line2(i % 2 == 0 ? c.mastX - mh : c.mastX + mh, y, i % 2 == 0 ? c.mastX + mh : c.mastX - mh, y2, z, L.hair, craneDim);
                }
            }
            float jy = c.jibY, jd = c.jibDepth;
            b.Line2(c.jibRootX, jy, c.jibTipX, jy, z, L.@default, vab);
            b.Line2(c.jibRootX, jy - jd, c.jibTipX, jy - jd, z, L.thin, _materials.Lin(pal.vab, 0.82f));
            b.Line2(c.jibTipX, jy, c.jibTipX, jy - jd, z, L.thin, vab);
            b.Line2(c.jibRootX, jy, c.jibRootX, jy - jd, z, L.thin, vab);
            int jibNodes = Mathf.Max(2, Mathf.RoundToInt(Mathf.Abs(c.jibTipX - c.jibRootX) / 0.105f));
            for (int i = 0; i < jibNodes; i++)
            {
                float xa = Mathf.Lerp(c.jibRootX, c.jibTipX, i / (float)jibNodes);
                float xb = Mathf.Lerp(c.jibRootX, c.jibTipX, (i + 1) / (float)jibNodes);
                if (i % 2 == 0) { b.Line2(xa, jy, xb, jy - jd, z, L.hair, craneDim); }
                else { b.Line2(xa, jy - jd, xb, jy, z, L.hair, craneDim); }
            }
            b.Fill(_materials.Lin(pal.rocketFill, 0.94f), c.jibRootX, jy - jd, c.jibRootX + 0.085f, jy + 0.012f, fz);
            b.StrokeRect(c.jibRootX, jy - jd, c.jibRootX + 0.085f, jy + 0.012f, z, L.thin, vab);
            float cabX = c.mastX + mh;
            b.Fill(_materials.Lin(pal.rocketFill, 0.94f), cabX, jy - jd, cabX + c.cabWidth, jy - jd + c.cabHeight, fz);
            b.StrokeRect(cabX, jy - jd, cabX + c.cabWidth, jy - jd + c.cabHeight, z, L.thin, vab);
            b.Line2(cabX + c.cabWidth * 0.2f, jy - jd + c.cabHeight * 0.52f, cabX + c.cabWidth * 0.8f, jy - jd + c.cabHeight * 0.52f, z, L.hair, _materials.Cyan);
            float trolleyHalf = 0.028f;
            b.Fill(_materials.Lin(pal.rocketFill, 0.94f), c.trolleyX - trolleyHalf, jy - jd - 0.026f, c.trolleyX + trolleyHalf, jy - jd + 0.006f, fz);
            b.StrokeRect(c.trolleyX - trolleyHalf, jy - jd - 0.026f, c.trolleyX + trolleyHalf, jy - jd + 0.006f, z, L.hair, vab);
            b.Line2(c.trolleyX, jy - jd - 0.026f, c.trolleyX, c.hookBottomY + 0.014f, z, c.cableWidth, _materials.Lin(pal.vab, 0.9f));
            b.Circle(c.trolleyX, c.hookBottomY, 0.016f, 12, z, L.thin, vab);
            b.Line2(c.trolleyX - 0.014f, c.hookBottomY + 0.004f, c.trolleyX + 0.014f, c.hookBottomY + 0.004f, z, L.hair, vabDim);

            // Compact status bar above the crown.
            VabBar bar = v.bar;
            b.Fill(_materials.Lin(bar.background, 0.97f), bar.x0, bar.y0, bar.x1, bar.y1, fz);
            b.StrokeRect(bar.x0, bar.y0, bar.x1, bar.y1, z, L.thin, _materials.Lin(bar.outline, bar.outlineAlpha));
            int ticks = Mathf.Max(1, bar.ticks);
            for (int i = 1; i < ticks; i++)
            {
                float x = Mathf.Lerp(bar.x0 + bar.padding, bar.x1 - bar.padding, i / (float)ticks);
                b.Line2(x, bar.y0 + bar.padding, x, bar.y0 + bar.padding + (bar.y1 - bar.y0 - 2f * bar.padding) * 0.34f, z, L.hair, _materials.Lin(bar.outline, 0.38f));
            }
        }

        // ------------------------------------------------------------------ factory, conveyor, umbilical tower (ice cyan)

        private void BuildConveyor(BlueprintMeshBuilder b, bool includeFactory = true, bool includeConveyor = true)
        {
            PaletteSpec pal = _art.palette;
            LineSpec L = _art.line;
            ConveyorSpec c = _art.conveyor;
            FactorySpec f = c.factory;
            const float fz = 0.04f;
            const float z = 0f;
            Color cyan = _materials.Cyan;
            Color fill = _materials.Lin(f.fill, 0.94f);

            if (includeFactory)
            {
            // Saw-tooth factory.
            b.Fill(fill, f.x0, f.baseY, f.x1, f.wallY, fz);
            float tw = (f.x1 - f.x0) / Mathf.Max(1, f.toothCount);
            for (int i = 0; i < f.toothCount; i++)
            {
                float xa = f.x0 + i * tw;
                b.FillConvex(fill, new List<Vector2>(3) { new Vector2(xa, f.wallY), new Vector2(xa + tw, f.wallY), new Vector2(xa + tw, f.toothPeakY) }, fz);
            }
            b.StrokeRect(f.x0, f.baseY, f.x1, f.wallY, z, L.thin, _materials.Lin(pal.factory, 0.9f));
            List<Vector2> roof = new List<Vector2>(f.toothCount * 2 + 1) { new Vector2(f.x0, f.wallY) };
            for (int i = 0; i < f.toothCount; i++)
            {
                float xa = f.x0 + i * tw;
                roof.Add(new Vector2(xa + tw, f.toothPeakY));
                roof.Add(new Vector2(xa + tw, f.wallY));
            }
            b.Polyline(roof, false, z, L.thin, cyan);
            b.Fill(fill, f.chimneyX - f.chimneyHalfWidth, f.wallY, f.chimneyX + f.chimneyHalfWidth, f.chimneyTopY, fz);
            b.StrokeRect(f.chimneyX - f.chimneyHalfWidth, f.wallY, f.chimneyX + f.chimneyHalfWidth, f.chimneyTopY, z, L.thin, cyan);
            b.Line2(f.chimneyX - f.chimneyHalfWidth - 0.012f, f.chimneyTopY, f.chimneyX + f.chimneyHalfWidth + 0.012f, f.chimneyTopY, z, L.thin, cyan);
            int cols = Mathf.Max(1, f.windowCols), rows = Mathf.Max(1, f.windowRows);
            float marginX = (f.x1 - f.x0) * 0.11f;
            float wy0 = f.baseY + (f.wallY - f.baseY) * 0.5f - f.windowH * 0.5f;
            for (int r = 0; r < rows; r++)
            {
                for (int i = 0; i < cols; i++)
                {
                    float cx = cols > 1 ? Mathf.Lerp(f.x0 + marginX, f.x1 - marginX, i / (float)(cols - 1)) : (f.x0 + f.x1) * 0.5f;
                    float y = wy0 + r * (f.windowH + 0.03f);
                    b.Fill(_materials.Lin(pal.factory, 0.2f), cx - f.windowW * 0.5f, y, cx + f.windowW * 0.5f, y + f.windowH, fz);
                    b.StrokeRect(cx - f.windowW * 0.5f, y, cx + f.windowW * 0.5f, y + f.windowH, z, L.hair, _materials.Lin(pal.factory, 0.92f));
                }
            }

            }
            if (!includeConveyor) { return; }

            // Roller belt.
            float bh = c.beltHalfHeight;
            b.Fill(_materials.Lin(f.fill, 0.86f), c.beltX0, c.beltY - bh, c.beltX1, c.beltY + bh, fz);
            Color rail = _materials.Lin(c.color, 0.95f);
            b.Line2(c.beltX0, c.beltY + bh, c.beltX1, c.beltY + bh, z, c.railWidth, rail);
            b.Line2(c.beltX0, c.beltY - bh, c.beltX1, c.beltY - bh, z, c.railWidth, rail);
            int rollers = Mathf.Max(1, Mathf.RoundToInt(Mathf.Abs(c.beltX1 - c.beltX0) / Mathf.Max(0.001f, c.rollerSpacing)));
            for (int i = 0; i <= rollers; i++)
            {
                float x = Mathf.Lerp(c.beltX0, c.beltX1, i / (float)rollers);
                b.Circle(x, c.beltY, c.rollerRadius, 16, z, L.thin, _materials.Lin(c.color, 0.82f));
                b.Circle(x, c.beltY, c.rollerHubRadius, 10, z, L.thin, _materials.Lin(c.color, 0.95f));
                for (int s = 0; s < 4; s++)
                {
                    float a = Mathf.PI * s / 4f + i * 0.3f;
                    float dx = Mathf.Cos(a) * c.rollerRadius * 0.82f, dy = Mathf.Sin(a) * c.rollerRadius * 0.82f;
                    b.Line2(x - dx, c.beltY - dy, x + dx, c.beltY + dy, z, L.hair, _materials.Lin(c.color, c.rollerSpokeAlpha * 0.7f));
                }
            }
            float[] postX = { c.beltX0 + 0.05f, (c.beltX0 + c.beltX1) * 0.5f, c.beltX1 - 0.04f };
            for (int i = 0; i < postX.Length; i++)
            {
                b.Line2(postX[i], f.baseY, postX[i], c.beltY - bh, z, c.postWidth, _materials.Lin(pal.factoryDim, 0.95f));
                b.Line2(postX[i] - 0.03f, f.baseY, postX[i] + 0.03f, f.baseY, z, L.thin, _materials.Lin(pal.factoryDim, 0.95f));
            }

            // Tapered lattice riser (umbilical feed tower).
            float rx = c.riserX, rh = c.riserHalfWidth, rf = c.riserFootHalfWidth, rb = f.baseY, rt = c.riserTopY;
            b.FillConvex(_materials.Lin(pal.rocketFill, 0.93f), new List<Vector2>(4)
            {
                new Vector2(rx - rf, rb), new Vector2(rx + rf, rb), new Vector2(rx + rh, rt), new Vector2(rx - rh, rt)
            }, fz);
            b.Line2(rx - rf, rb, rx - rh, rt, z, L.@default, cyan);
            b.Line2(rx + rf, rb, rx + rh, rt, z, L.@default, cyan);
            int rungCount = Mathf.Max(1, c.riserRungs);
            for (int i = 0; i <= rungCount; i++)
            {
                float t = i / (float)rungCount;
                float y = Mathf.Lerp(rb, rt, t);
                float hw = Mathf.Lerp(rf, rh, t);
                b.Line2(rx - hw, y, rx + hw, y, z, L.thin, _materials.Lin(c.color, 0.82f));
                if (i < rungCount)
                {
                    float t2 = (i + 1) / (float)rungCount;
                    float y2 = Mathf.Lerp(rb, rt, t2);
                    float hw2 = Mathf.Lerp(rf, rh, t2);
                    b.Line2(rx - hw, y, rx + hw2, y2, z, L.hair, _materials.Lin(c.color, 0.5f));
                    b.Line2(rx + hw, y, rx - hw2, y2, z, L.hair, _materials.Lin(c.color, 0.5f));
                }
            }
            b.Line2(rx, rt, rx, rt + 0.07f, z, L.thin, cyan);
            b.Circle(rx, rt + 0.075f, 0.011f, 10, z, L.thin, _materials.Lin(c.color, 0.9f));

            // Two umbilical arms reaching toward the vehicle.
            float[] armYs = { c.armY1, c.armY2 };
            for (int a = 0; a < armYs.Length; a++)
            {
                float ay = armYs[a];
                float depth = 0.012f;
                float xa = rx + rh * 0.9f, xb = c.armEndX;
                b.Line2(xa, ay + depth, xb, ay + depth, z, L.thin, _materials.Lin(c.color, 0.95f));
                b.Line2(xa, ay - depth, xb, ay - depth, z, L.thin, _materials.Lin(c.color, 0.8f));
                int nodes = 6;
                for (int i = 0; i < nodes; i++)
                {
                    float x0 = Mathf.Lerp(xa, xb, i / (float)nodes), x1 = Mathf.Lerp(xa, xb, (i + 1) / (float)nodes);
                    if (i % 2 == 0) { b.Line2(x0, ay - depth, x1, ay + depth, z, L.hair, _materials.Lin(c.color, 0.65f)); }
                    else { b.Line2(x0, ay + depth, x1, ay - depth, z, L.hair, _materials.Lin(c.color, 0.65f)); }
                }
                b.Fill(_materials.Lin(pal.rocketFill, 0.95f), xb - 0.014f, ay - 0.026f, xb + 0.014f, ay + 0.026f, fz);
                b.StrokeRect(xb - 0.014f, ay - 0.026f, xb + 0.014f, ay + 0.026f, z, L.thin, cyan);
                b.Line2(xb + 0.014f, ay, xb + 0.026f, ay, z, L.thin, _materials.Lin(c.color, 0.95f));
            }
        }

        // ------------------------------------------------------------------ launch pad and mast (steel blue / white)

        private void BuildPad(BlueprintMeshBuilder b)
        {
            PaletteSpec pal = _art.palette;
            LineSpec L = _art.line;
            PadSpec p = _art.pad;
            const float fz = 0.04f;
            const float z = 0f;
            Color padLine = _materials.Lin(pal.padLine, 0.95f);
            Color padDim = _materials.Lin(pal.padDim, 0.95f);
            Color fill = _materials.Lin(pal.rocketFill, 0.95f);

            float xl = p.centerX - p.deckHalfWidth, xr = p.centerX + p.deckHalfWidth;
            float fl = p.centerX - p.deckFootHalfWidth, fr = p.centerX + p.deckFootHalfWidth;
            float db = p.deckY - p.deckThickness;
            b.FillConvex(fill, new List<Vector2>(4) { new Vector2(fl, db), new Vector2(fr, db), new Vector2(xr, p.deckY), new Vector2(xl, p.deckY) }, fz);
            b.Fill(fill, fl, p.baseY, fr, db, fz);
            b.Line2(fl, p.baseY, fl, db, z, L.thin, padDim);
            b.Line2(fr, p.baseY, fr, db, z, L.thin, padDim);
            b.Line2(fl, db, fr, db, z, L.thin, padDim);
            b.Line2(fl, db, xl, p.deckY, z, L.@default, padLine);
            b.Line2(fr, db, xr, p.deckY, z, L.@default, padLine);
            b.Line2(xl, p.deckY, xr, p.deckY, z, L.bold, padLine);
            b.Line2(fl, p.baseY, fr, p.baseY, z, L.thin, padDim);

            // Flame trench.
            float tx0 = p.centerX - p.trenchHalfWidth, tx1 = p.centerX + p.trenchHalfWidth;
            b.Fill(_materials.Lin(pal.rocketFill, 0.96f), tx0, p.deckY - p.trenchDepth, tx1, p.deckY, fz);
            b.StrokeRect(tx0, p.deckY - p.trenchDepth, tx1, p.deckY, z, L.thin, padDim);
            b.Line2(tx0, p.deckY, tx1, p.deckY - p.trenchDepth, z, L.hair, _materials.Lin(pal.padDim, 0.75f));
            b.Line2(tx1, p.deckY, tx0, p.deckY - p.trenchDepth, z, L.hair, _materials.Lin(pal.padDim, 0.75f));
            b.Line2(p.centerX, p.deckY - 0.004f, p.centerX, p.deckY - p.trenchDepth, z, L.hair, _materials.Lin(pal.padDim, 0.8f));

            // Hold-down clamps.
            for (int side = -1; side <= 1; side += 2)
            {
                float cx = p.centerX + side * p.clampOffsetX;
                float half = p.clampWidth * 0.5f;
                b.Fill(fill, cx - half, p.deckY, cx + half, p.deckY + p.clampHeight, fz);
                b.StrokeRect(cx - half, p.deckY, cx + half, p.deckY + p.clampHeight, z, L.thin, padLine);
                b.Line2(cx + side * half, p.deckY + p.clampHeight, cx + side * (half + 0.018f), p.deckY + p.clampHeight + 0.022f, z, L.thin, _materials.Lin(pal.information, 0.8f));
            }

            // Deck chevrons.
            int chevrons = Mathf.Max(1, p.chevronCount);
            float span = (xr - xl) - 0.16f;
            float cy = p.deckY - 0.024f;
            for (int i = 0; i < chevrons; i++)
            {
                float cx = Mathf.Lerp(xl + 0.08f, xl + 0.08f + span, chevrons > 1 ? i / (float)(chevrons - 1) : 0.5f);
                float w = 0.022f, h = 0.014f;
                b.Line2(cx - w, cy + h, cx, cy - h, z, L.hair, _materials.Lin(pal.padLine, 0.55f));
                b.Line2(cx + w, cy + h, cx, cy - h, z, L.hair, _materials.Lin(pal.padLine, 0.55f));
            }

            // Lightning mast lattice.
            float mx = p.mastX, mh = p.mastHalfWidth, mb = p.mastBaseY, mt = p.mastTopY;
            b.Fill(fill, mx - mh, mb, mx + mh, mt, fz);
            b.Line2(mx - mh, mb, mx - mh, mt, z, L.@default, padLine);
            b.Line2(mx + mh, mb, mx + mh, mt, z, L.@default, padLine);
            int arms = Mathf.Max(1, p.mastCrossArms);
            for (int i = 0; i <= arms; i++)
            {
                float y = Mathf.Lerp(mb, mt, i / (float)arms);
                b.Line2(mx - mh, y, mx + mh, y, z, L.thin, _materials.Lin(pal.padLine, 0.8f));
                if (i < arms)
                {
                    float y2 = Mathf.Lerp(mb, mt, (i + 1) / (float)arms);
                    b.Line2(mx - mh, y, mx + mh, y2, z, L.hair, _materials.Lin(pal.padDim, 0.9f));
                    b.Line2(mx + mh, y, mx - mh, y2, z, L.hair, _materials.Lin(pal.padDim, 0.9f));
                }
            }
            b.Line2(mx, mt, mx, mt + p.mastBeaconRadius * 1.4f, z, L.thin, padLine);
            b.Line2(mx - mh * 1.8f, mt, mx + mh * 1.8f, mt, z, L.thin, padLine);
        }

        // ------------------------------------------------------------------ offshore recovery tower (electric violet + green arms)

        private void BuildRecovery(BlueprintMeshBuilder b)
        {
            PaletteSpec pal = _art.palette;
            LineSpec L = _art.line;
            RecoverySpec r = _art.recovery;
            const float fz = 0.04f;
            const float z = 0f;
            Color violet = _materials.Recovery;
            Color violetDim = _materials.Lin(pal.recoveryDim, 0.95f);
            Color fill = _materials.Lin(pal.recoveryFill, 0.95f);
            float cx = r.centerX;

            // Platform deck and stilts.
            float pl = cx - r.platformHalfWidth, pr = cx + r.platformHalfWidth;
            float fl = cx - r.platformFootHalfWidth, fr = cx + r.platformFootHalfWidth;
            b.FillConvex(fill, new List<Vector2>(4) { new Vector2(fl, r.platformBottomY), new Vector2(fr, r.platformBottomY), new Vector2(pr, r.platformTopY), new Vector2(pl, r.platformTopY) }, fz);
            b.Polyline(new List<Vector2>(4) { new Vector2(fl, r.platformBottomY), new Vector2(pr, r.platformTopY), new Vector2(pl, r.platformTopY), new Vector2(fr, r.platformBottomY) }, false, z, L.thin, violet);
            b.Line2(pl, r.platformTopY, pr, r.platformTopY, z, L.bold, violet);
            b.Line2(fl, r.platformBottomY, fr, r.platformBottomY, z, L.thin, violetDim);
            b.Line2(pl, r.platformTopY, fl, r.platformBottomY, z, L.thin, violet);
            b.Line2(pr, r.platformTopY, fr, r.platformBottomY, z, L.thin, violet);
            for (int i = 0; i < r.stiltXs.Length; i++)
            {
                float sx = r.stiltXs[i];
                b.Fill(fill, sx - r.stiltHalfWidth, r.platformFootY, sx + r.stiltHalfWidth, r.platformBottomY, fz);
                b.StrokeRect(sx - r.stiltHalfWidth, r.platformFootY, sx + r.stiltHalfWidth, r.platformBottomY, z, L.thin, _materials.Lin(pal.recovery, 0.82f));
                b.Line2(sx - r.stiltHalfWidth * 2.2f, r.platformFootY, sx + r.stiltHalfWidth * 2.2f, r.platformFootY, z, L.thin, violet);
            }
            b.Line2(r.stiltXs[0], r.stiltCrossY, r.stiltXs[r.stiltXs.Length - 1], r.stiltCrossY, z, L.thin, violetDim);
            for (int i = 0; i < r.stiltXs.Length - 1; i++)
            {
                float xa = r.stiltXs[i], xb = r.stiltXs[i + 1];
                if (i == 1) { continue; }
                b.Line2(xa, r.platformBottomY, xb, r.platformFootY, z, L.hair, _materials.Lin(pal.recoveryDim, 0.9f));
                b.Line2(xb, r.platformBottomY, xa, r.platformFootY, z, L.hair, _materials.Lin(pal.recoveryDim, 0.9f));
            }

            // X-braced truss tower.
            float tl = cx - r.towerHalfWidth, tr = cx + r.towerHalfWidth;
            float tb = r.towerBaseY, tt = r.towerTopY;
            b.Fill(fill, tl, tb, tr, tt, fz);
            b.Line2(tl, tb, tl, tt, z, L.bold, violet);
            b.Line2(tr, tb, tr, tt, z, L.bold, violet);
            int bays = Mathf.Max(1, r.bays);
            for (int i = 0; i <= bays; i++)
            {
                float y = Mathf.Lerp(tb, tt, i / (float)bays);
                b.Line2(tl, y, tr, y, z, L.thin, _materials.Lin(pal.recovery, r.levelAlpha));
                if (i < bays)
                {
                    float y2 = Mathf.Lerp(tb, tt, (i + 1) / (float)bays);
                    b.Line2(tl, y, tr, y2, z, L.thin, _materials.Lin(pal.recovery, r.braceAlpha));
                    b.Line2(tr, y, tl, y2, z, L.thin, _materials.Lin(pal.recovery, r.braceAlpha));
                }
            }
            b.Line2(tl - 0.035f, tt, tr + 0.035f, tt, z, L.@default, violet);
            // Top mast and slewing boom.
            float mm = r.mastHalfWidth;
            b.Fill(fill, cx - mm, tt, cx + mm, r.mastTopY, fz);
            b.StrokeRect(cx - mm, tt, cx + mm, r.mastTopY, z, L.thin, violet);
            b.Line2(cx - mm, tt + (r.mastTopY - tt) * 0.5f, cx + mm, tt + (r.mastTopY - tt) * 0.5f, z, L.hair, violetDim);
            b.Line2(cx - mm, tt, cx + mm, tt + (r.mastTopY - tt) * 0.5f, z, L.hair, violetDim);
            b.Line2(cx + mm, tt, cx - mm, tt + (r.mastTopY - tt) * 0.5f, z, L.hair, violetDim);
            float bx0 = r.boomTipX, bx1 = cx + r.towerHalfWidth + 0.06f;
            float by = r.boomY, bd = r.boomDepth;
            b.Line2(bx0, by, bx1, by, z, L.@default, violet);
            b.Line2(bx0, by - bd, bx1, by - bd, z, L.thin, _materials.Lin(pal.recovery, 0.85f));
            b.Line2(bx0, by, bx0, by - bd, z, L.thin, violet);
            int boomNodes = Mathf.Max(2, Mathf.RoundToInt(Mathf.Abs(bx1 - bx0) / 0.105f));
            for (int i = 0; i < boomNodes; i++)
            {
                float xa = Mathf.Lerp(bx0, bx1, i / (float)boomNodes), xb = Mathf.Lerp(bx0, bx1, (i + 1) / (float)boomNodes);
                if (i % 2 == 0) { b.Line2(xa, by - bd, xb, by, z, L.hair, _materials.Lin(pal.recovery, 0.78f)); }
                else { b.Line2(xa, by, xb, by - bd, z, L.hair, _materials.Lin(pal.recovery, 0.78f)); }
            }
            float tx = r.boomTrolleyX;
            b.Fill(fill, tx - 0.032f, by - bd - 0.028f, tx + 0.032f, by - bd + 0.006f, fz);
            b.StrokeRect(tx - 0.032f, by - bd - 0.028f, tx + 0.032f, by - bd + 0.006f, z, L.thin, violet);
            b.Line2(tx, by - bd - 0.028f, tx, r.boomCableBottomY, z, L.thin, _materials.Lin(pal.recovery, 0.8f));
            b.Circle(tx, r.boomCableBottomY - 0.012f, 0.016f, 12, z, L.thin, violet);
            // Capture guide rails (fixed brackets behind the moving arms).
            for (int side = -1; side <= 1; side += 2)
            {
                float rx = cx + side * (r.armGapHalf + 0.006f);
                b.Line2(rx, r.armY - 0.10f, rx, r.armY + 0.10f, z, L.hair, _materials.Lin(pal.arms, 0.5f));
                b.Line2(rx, r.armY + 0.10f, rx - side * 0.03f, r.armY + 0.10f, z, L.hair, _materials.Lin(pal.arms, 0.6f));
                b.Line2(rx, r.armY - 0.10f, rx - side * 0.03f, r.armY - 0.10f, z, L.hair, _materials.Lin(pal.arms, 0.6f));
            }
            // Landing deck markings.
            b.Circle(cx, r.platformTopY + 0.024f, 0.10f, 28, z, L.thin, _materials.Lin(pal.arms, 0.55f));
            b.Line2(cx - 0.055f, r.platformTopY + 0.024f, cx + 0.055f, r.platformTopY + 0.024f, z, L.thin, _materials.Lin(pal.arms, 0.6f));
            b.Line2(cx, r.platformTopY + 0.024f - 0.04f, cx, r.platformTopY + 0.024f + 0.04f, z, L.thin, _materials.Lin(pal.arms, 0.6f));
        }

        private void BuildArm(BlueprintMeshBuilder b)
        {
            RecoverySpec r = _art.recovery;
            LineSpec L = _art.line;
            Color green = _materials.Lin(_art.palette.arms, 1f);
            Color greenDim = _materials.Lin(_art.palette.armsDim, 0.95f);
            float len = r.towerHalfWidth - r.armGapHalf;
            float padLen = Mathf.Min(r.armTipPadLength, len * 0.6f);
            float beamLen = len - padLen;
            float rootH = r.armRootHalfHeight;
            float padH = r.armTipPadHeight * 0.5f;
            const float fz = 0.04f;
            const float z = 0f;
            List<Vector2> outline = new List<Vector2>(6)
            {
                new Vector2(0f, -rootH), new Vector2(beamLen, -padH), new Vector2(len, -padH),
                new Vector2(len, padH), new Vector2(beamLen, padH), new Vector2(0f, rootH)
            };
            b.FillConvex(_materials.Lin(_art.palette.recoveryFill, 0.97f), outline, fz);
            b.Polyline(outline, true, z, L.@default, green);
            b.Circle(0f, 0f, rootH * 1.15f, 16, z, L.thin, green);
            b.Circle(0f, 0f, rootH * 0.36f, 10, z, L.thin, greenDim);
            int nodes = Mathf.Max(2, r.armTrussNodes);
            for (int i = 0; i < nodes; i++)
            {
                float xa = beamLen * i / (float)nodes, xb = beamLen * (i + 1) / (float)nodes;
                float ta = i / (float)nodes, tb = (i + 1) / (float)nodes;
                float topA = Mathf.Lerp(rootH, padH, ta), botA = Mathf.Lerp(-rootH, -padH, ta);
                float topB = Mathf.Lerp(rootH, padH, tb), botB = Mathf.Lerp(-rootH, -padH, tb);
                if (i % 2 == 0) { b.Line2(xa, botA, xb, topB, z, L.hair, _materials.Lin(_art.palette.arms, 0.72f)); }
                else { b.Line2(xa, topA, xb, botB, z, L.hair, _materials.Lin(_art.palette.arms, 0.72f)); }
                b.Line2(xb, botB, xb, topB, z, L.hair, _materials.Lin(_art.palette.arms, 0.45f));
            }
            b.StrokeRect(beamLen, -padH, len, padH, z, L.@default, green);
            for (int i = 1; i <= 3; i++)
            {
                float y = Mathf.Lerp(-padH, padH, i / 4f);
                b.Line2(beamLen + 0.004f, y, len - 0.004f, y, z, L.hair, greenDim);
            }
            b.Line2(len, -padH * 1.25f, len, padH * 1.25f, z, L.thin, green);
        }

        // ------------------------------------------------------------------ sea, ground, divider

        private void BuildSeaAndGround(BlueprintMeshBuilder b)
        {
            PaletteSpec pal = _art.palette;
            LineSpec L = _art.line;
            LayoutSpec layout = _art.layout;
            const float z = 0f;
            float gy = layout.groundY;
            float dx = layout.dividerX;

            float halfW = (float)_rules.Layout.Camera.OrthographicSize * 9f / 16f;
            float leftEdge = (float)_rules.Layout.Camera.X - halfW;
            float start = leftEdge + layout.leftGroundInset;
            float end = dx - layout.leftGroundEndInset;
            b.Line2(leftEdge, gy, dx, gy, z, L.thin, _materials.Lin(pal.divider, 0.95f));
            b.Line2(start, gy - 0.013f, end, gy - 0.013f, z, L.hair, _materials.Lin(pal.padDim, 0.42f));
            int count = Mathf.Max(2, layout.groundHatchCount);
            for (int i = 0; i < count; i++)
            {
                float x = Mathf.Lerp(start, end, i / (float)(count - 1));
                b.Line2(x, gy, x + layout.groundHatchHeight * 0.62f, gy - layout.groundHatchHeight, z, L.hair, _materials.Lin(pal.padDim, 0.72f));
            }
            // Dashed vertical divider between pad and offshore recovery zones.
            b.DashedLine(new Vector3(dx, gy, z), new Vector3(dx, layout.dividerTop, z), layout.dividerDash, layout.dividerGap, L.thin, _materials.Lin(pal.divider, 0.95f));
            b.Line2(dx - 0.035f, layout.dividerTop, dx + 0.035f, layout.dividerTop, z, L.thin, _materials.Lin(pal.divider, 0.95f));
            b.Line2(dx - 0.02f, gy + 0.012f, dx + 0.02f, gy + 0.012f, z, L.hair, _materials.Lin(pal.divider, 0.8f));
        }

        private void BuildSeaWaves(BlueprintMeshBuilder b)
        {
            SeaSpec s = _art.sea;
            int waves = s.baselines.Length;
            int samples = Mathf.Max(2, s.samplesPerWave);
            float z = 0f;
            for (int w = 0; w < waves; w++)
            {
                float baseY = s.baselines[w];
                float amp = s.amplitudes[w];
                float phase = s.phases[w];
                float alpha = s.alphas[w];
                List<Vector2> pts = new List<Vector2>(samples + 1);
                for (int i = 0; i <= samples; i++)
                {
                    float x = Mathf.Lerp(s.x0, s.x1, i / (float)samples);
                    float y = baseY + amp * Mathf.Sin((x - s.x0) * 2f * Mathf.PI / s.wavelength + phase);
                    pts.Add(new Vector2(x, y));
                }
                Color c = Color.Lerp(_materials.Lin(_art.palette.sea, alpha), _materials.Lin(_art.palette.seaBright, alpha), w / (float)Mathf.Max(1, waves - 1));
                b.Polyline(pts, false, z, s.width, c);
            }
        }

        // ------------------------------------------------------------------ pooled factories

        private PooledVehicleView CreateRocket()
        {
            GameObject root = new GameObject("PooledRocket");
            root.transform.SetParent(_stageRoot, false);
            RocketRig rig = _assembler.Build(root.transform);
            PooledVehicleView view = new PooledVehicleView(root.transform, rig.OuterPlumeRenderer, false);
            view.Rig = rig;
            view.ThrustRenderers = rig.ThrustRenderers;
            view.FlameBaseScale = rig.Flame.transform.localScale;
            return view;
        }

        private PooledVehicleView CreateBooster()
        {
            GameObject root = new GameObject("PooledBooster");
            root.transform.SetParent(_stageRoot, false);
            RocketRig rig = _assembler.BuildRecoveryBooster(root.transform);
            PooledVehicleView view = new PooledVehicleView(root.transform, rig.OuterPlumeRenderer, true);
            view.Rig = rig;
            view.ThrustRenderers = rig.ThrustRenderers;
            view.FlameBaseScale = rig.Flame.transform.localScale;
            return view;
        }

        private PooledEffectView CreateMist()
        {
            return CreateEffect("MistPuff");
        }

        private PooledEffectView CreateBurst()
        {
            return CreateEffect("StageBurst");
        }

        private PooledEffectView CreateEffect(string name)
        {
            GameObject root = new GameObject(name);
            root.transform.SetParent(_stageRoot, false);
            MeshFilter filter = root.AddComponent<MeshFilter>();
            filter.sharedMesh = _materials.Disc;
            MeshRenderer renderer = root.AddComponent<MeshRenderer>();
            ConfigureRenderer(renderer, _materials.GlowMaterial);
            root.transform.localScale = Vector3.one * 0.08f;
            return new PooledEffectView(root, renderer);
        }

        private PooledCrewEscapeView CreateCrewEscape()
        {
            GameObject root = new GameObject("PooledCrewEscapeCapsule");
            root.transform.SetParent(_stageRoot, false);
            BlueprintMeshBuilder b = new BlueprintMeshBuilder();
            const float z = 0f;
            LineSpec L = _art.line;
            float halfW = 0.074f;
            float topCenter = 0.092f, bottomCenter = -0.012f;
            List<Vector2> capsule = new List<Vector2>(30);
            int arc = 12;
            for (int i = 0; i <= arc; i++)
            {
                float a = Mathf.PI * i / arc;
                capsule.Add(new Vector2(Mathf.Cos(a) * halfW, topCenter + Mathf.Sin(a) * halfW));
            }
            for (int i = 0; i <= arc; i++)
            {
                float a = Mathf.PI + Mathf.PI * i / arc;
                capsule.Add(new Vector2(Mathf.Cos(a) * halfW, bottomCenter + Mathf.Sin(a) * halfW));
            }
            b.FillConvex(_materials.Lin(_art.palette.rocketFill, 0.95f), capsule, 0.02f);
            b.Polyline(capsule, true, z, L.@default, _materials.Rocket);
            b.Circle(0f, 0.052f, 0.03f, 16, z, L.thin, _materials.Cyan);
            b.Circle(0f, 0.052f, 0.016f, 12, z, L.hair, _materials.Lin(_art.palette.rocketDetail, 0.85f));
            b.Line2(-halfW * 0.82f, 0.004f, halfW * 0.82f, 0.004f, z, L.hair, _materials.Lin(_art.palette.rocketDetail, 0.85f));
            b.Line2(-halfW * 0.5f, -0.058f, halfW * 0.5f, -0.058f, z, L.hair, _materials.Lin(_art.palette.rocketDetail, 0.7f));
            Color orange = _materials.Lin(_art.palette.beacon, 0.95f);
            b.Line2(-0.022f, topCenter + halfW, -0.012f, topCenter + halfW + 0.07f, z, L.thin, orange);
            b.Line2(0.022f, topCenter + halfW, 0.012f, topCenter + halfW + 0.07f, z, L.thin, orange);
            b.Line2(-0.012f, topCenter + halfW + 0.07f, 0.012f, topCenter + halfW + 0.07f, z, L.thin, orange);
            CreateMeshObject(root.transform, "EscapeCapsuleWire", b, _materials.LineMaterial);

            GameObject flame = new GameObject("EscapeMotorGlow");
            flame.transform.SetParent(root.transform, false);
            flame.transform.localPosition = new Vector3(0f, -0.19f, -0.02f);
            flame.transform.localScale = new Vector3(0.11f, 0.21f, 1f);
            MeshFilter flameFilter = flame.AddComponent<MeshFilter>();
            flameFilter.sharedMesh = _materials.Disc;
            MeshRenderer flameRenderer = flame.AddComponent<MeshRenderer>();
            ConfigureRenderer(flameRenderer, _materials.GlowMaterial);
            flameRenderer.enabled = false;
            return new PooledCrewEscapeView(root.transform, flameRenderer);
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

        private static bool IsFinitePositive(float value)
        {
            return value > 0f && !float.IsNaN(value) && !float.IsInfinity(value);
        }
    }
}
