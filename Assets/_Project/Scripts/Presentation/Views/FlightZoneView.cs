using System;
using Starbase.Data.Configuration;
using Starbase.Gameplay;
using Starbase.Simulation.Pipeline;
using UnityEngine;
using UnityEngine.Rendering;

namespace Starbase.Presentation.Views
{
    /// <summary>
    /// Render-only flight coordinate space. The simulation and save ledger never live here.
    /// One material-backed quad provides the altitude sky; one socket-built rocket reuses the
    /// same assembly rig and module state as the production floor.
    /// </summary>
    public sealed class FlightZoneView : IDisposable
    {
        private readonly PresentationRules _rules;
        private readonly PresentationFlightZoneConfig _zone;
        private readonly ZoneCameraDirector _director;
        private readonly StageMaterials _materials;
        private readonly RocketAssembler _assembler;
        private readonly Camera _stageCamera;
        private readonly GameObject _root;
        private readonly GameObject _rocketRoot;
        private readonly MeshRenderer _skyRenderer;
        private readonly RocketRig _rig;
        private readonly PooledVehicleView _vehicle;
        private PipelineOrchestrator _orchestrator;
        private bool _disposed;
        private bool _thrustActive;

        public FlightZoneView(Transform parent, PresentationRules rules, StageMaterials materials,
            RocketAssembler assembler, ZoneCameraDirector director, Camera stageCamera)
        {
            if (parent == null) { throw new ArgumentNullException(nameof(parent)); }
            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
            _zone = rules.FlightZone ?? throw new ArgumentException("Presentation rules must include flightZone.", nameof(rules));
            _materials = materials ?? throw new ArgumentNullException(nameof(materials));
            _assembler = assembler ?? throw new ArgumentNullException(nameof(assembler));
            _director = director ?? throw new ArgumentNullException(nameof(director));
            _stageCamera = stageCamera ?? throw new ArgumentNullException(nameof(stageCamera));

            _root = new GameObject("FlightZoneStage");
            _root.transform.SetParent(parent, false);
            _root.transform.localPosition = new Vector3((float)_zone.Origin.X, (float)_zone.Origin.Y, (float)_zone.Origin.Z);
            _root.transform.localRotation = Quaternion.identity;
            _root.transform.localScale = Vector3.one;

            GameObject sky = GameObject.CreatePrimitive(PrimitiveType.Quad);
            sky.name = "AtmosphereBackdrop";
            Collider collider = sky.GetComponent<Collider>();
            if (collider != null) { UnityEngine.Object.Destroy(collider); }
            sky.transform.SetParent(_root.transform, false);
            sky.transform.localPosition = new Vector3(0f, 0f, (float)_zone.AtmosphereDistance);
            sky.transform.localRotation = Quaternion.identity;
            _skyRenderer = sky.GetComponent<MeshRenderer>();
            _skyRenderer.sharedMaterial = _materials.Atmosphere;
            _skyRenderer.shadowCastingMode = ShadowCastingMode.Off;
            _skyRenderer.receiveShadows = false;
            _skyRenderer.lightProbeUsage = LightProbeUsage.Off;
            _skyRenderer.reflectionProbeUsage = ReflectionProbeUsage.Off;
            _skyRenderer.motionVectorGenerationMode = MotionVectorGenerationMode.ForceNoMotion;
            _skyRenderer.allowOcclusionWhenDynamic = false;
            FitBackdropToCamera();

            _rocketRoot = new GameObject("FlightVehicleStage");
            _rocketRoot.transform.SetParent(_root.transform, false);
            _rocketRoot.transform.localPosition = Vector3.zero;
            _rig = _assembler.Build(_rocketRoot.transform);
            _vehicle = new PooledVehicleView(_rocketRoot.transform, _rig.OuterPlumeRenderer, false)
            {
                Rig = _rig,
                ThrustRenderers = _rig.ThrustRenderers,
                FlameBaseScale = _rig.Flame.transform.localScale,
                Mode = VehicleVisualMode.Ascent
            };
            _vehicle.SetThrust(false);
            _root.SetActive(false);
        }

        public bool IsVisible { get { return _root != null && _root.activeSelf; } }
        public RocketRig Rig { get { return _rig; } }
        public Vector3 RootPosition { get { return _root != null ? _root.transform.position : Vector3.zero; } }
        public Vector3 RocketLocalPosition { get { return _rocketRoot != null ? _rocketRoot.transform.localPosition : Vector3.zero; } }
        public int ActiveRendererCount { get { return CountActiveRenderers(); } }

        public void Bind(PipelineOrchestrator orchestrator)
        {
            if (_disposed) { throw new ObjectDisposedException(nameof(FlightZoneView)); }
            if (_orchestrator != null) { throw new InvalidOperationException("Flight zone view is already bound."); }
            _orchestrator = orchestrator ?? throw new ArgumentNullException(nameof(orchestrator));
            _orchestrator.OnRocketModuleUpgraded += HandleRocketChanged;
            _orchestrator.OnActiveRocketTierChanged += HandleRocketChanged;
            ApplyAppearance();
        }

        public void Tick(double deltaTime, PipelineOrchestrator orchestrator)
        {
            if (_disposed) { return; }
            bool show = _director.IsFlightBackdropVisible;
            if (_root.activeSelf != show) { _root.SetActive(show); }
            if (!show) { return; }
            if (!ReferenceEquals(_orchestrator, orchestrator)) { return; }

            double eased = _director.EasedProgress;
            float backdropAltitude = Mathf.Lerp(0f, 1f, (float)_director.SmoothedAltitudeNormalized);
            // The rig and sky share this authored material; no MaterialPropertyBlock,
            // texture generation or per-frame material allocation is needed.
            _materials.Atmosphere.SetFloat("_AltitudeNormalized", backdropAltitude);
            FitBackdropToCamera();

            bool thrust = eased > 0.0 && _director.TargetZone == StageZone.Flight;
            if (thrust != _thrustActive)
            {
                _thrustActive = thrust;
                _vehicle.SetThrust(thrust);
            }
            float lift = (float)_director.VehicleOffsetY;
            // The column is authored around its engine seat; raise it so the hull sits in the
            // centre of the flight camera while the fixed sky produces a controlled parallax.
            _rocketRoot.transform.localPosition = new Vector3(0f, lift - 0.92f, 0f);
            _rocketRoot.transform.localRotation = Quaternion.identity;
            if (_thrustActive)
            {
                float phase = (float)(_director.ElapsedSec * _zone.ThrustPulseHz);
                float pulse = 1f + ((float)_zone.ThrustPulseAmplitude) * Mathf.Sin(phase * Mathf.PI * 2f);
                Vector3 baseline = _vehicle.FlameBaseScale;
                _rig.Flame.transform.localScale = new Vector3(baseline.x * (1f + (pulse - 1f) * 0.35f), baseline.y * pulse, baseline.z);
            }
        }

        public void Dispose()
        {
            if (_disposed) { return; }
            _disposed = true;
            if (_orchestrator != null)
            {
                _orchestrator.OnRocketModuleUpgraded -= HandleRocketChanged;
                _orchestrator.OnActiveRocketTierChanged -= HandleRocketChanged;
                _orchestrator = null;
            }
            if (_root != null) { UnityEngine.Object.Destroy(_root); }
        }

        private void HandleRocketChanged(object sender, RocketModuleUpgradedEventArgs e) { ApplyAppearancePreservingThrust(); }
        private void HandleRocketChanged(object sender, ActiveRocketTierChangedEventArgs e) { ApplyAppearancePreservingThrust(); }

        private void ApplyAppearancePreservingThrust()
        {
            ApplyAppearance();
            _vehicle.SetThrust(_thrustActive);
        }

        private void ApplyAppearance()
        {
            if (_orchestrator == null) { return; }
            _assembler.Apply(_vehicle, _orchestrator.ActiveRocket.Tier,
                _orchestrator.RocketModuleLevel(RocketModuleKind.Engine),
                _orchestrator.RocketModuleLevel(RocketModuleKind.Tank),
                _orchestrator.RocketModuleLevel(RocketModuleKind.Fairing),
                _orchestrator.RocketModuleLevel(RocketModuleKind.Aerodynamics),
                _orchestrator.RocketModuleLevel(RocketModuleKind.Avionics));
        }

        private void FitBackdropToCamera()
        {
            PresentationCameraConfig camera = _rules.Layout.Camera;
            float height = (float)(camera.OrthographicSize * 2.0 * _zone.AtmosphereMargin);
            float aspect = 9f / 16f;
            if (_stageCamera.aspect > 0.01f) { aspect = _stageCamera.aspect; }
            _skyRenderer.transform.localScale = new Vector3(height * aspect, height, 1f);
        }

        private int CountActiveRenderers()
        {
            if (_root == null || !_root.activeInHierarchy) { return 0; }
            MeshRenderer[] renderers = _root.GetComponentsInChildren<MeshRenderer>(false);
            int count = 0;
            for (int i = 0; i < renderers.Length; i++) { if (renderers[i].enabled) { count++; } }
            return count;
        }
    }
}
