using System;
using Starbase.Data.Configuration;
using Starbase.Gameplay;
using Starbase.Simulation.Pipeline;
using UnityEngine;
using UnityEngine.Rendering;

namespace Starbase.Presentation.Views
{
    /// <summary>
    /// Render-only flight coordinate space. The shared screen-space blueprint background switches to its
    /// deep-space flight palette; one socket-built rocket reuses the same assembly rig as the production floor.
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
        private readonly Transform _backdrop;
        private Mesh _backdropMesh;
        private readonly RocketRig _rig;
        private readonly PooledVehicleView _vehicle;
        private MeshRenderer[] _renderers;
        private PipelineOrchestrator _orchestrator;
        private bool _disposed;
        private bool _thrustActive;
        private bool _engineLit;
        private bool _manualEffectsActive;
        private double _manualPower = 1.0;
        private double _manualShake;
        private bool _shown;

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

            GameObject sky = new GameObject("DeepSpaceFlightBackdrop");
            Mesh skyMesh = new Mesh(); skyMesh.name = "FlightBackdropUnitQuad";
            skyMesh.vertices = new[] { new Vector3(-0.5f, -0.5f, 0f), new Vector3(0.5f, -0.5f, 0f), new Vector3(0.5f, 0.5f, 0f), new Vector3(-0.5f, 0.5f, 0f) };
            skyMesh.uv = new[] { new Vector2(0f, 0f), new Vector2(1f, 0f), new Vector2(1f, 1f), new Vector2(0f, 1f) };
            skyMesh.triangles = new[] { 0, 2, 1, 0, 3, 2 }; skyMesh.RecalculateBounds();
            _backdropMesh = skyMesh; sky.AddComponent<MeshFilter>().sharedMesh = skyMesh;
            _backdrop = sky.transform;
            _backdrop.SetParent(_root.transform, false);
            _backdrop.localRotation = Quaternion.identity;
            MeshRenderer skyRenderer = sky.AddComponent<MeshRenderer>();
            skyRenderer.sharedMaterial = _materials.BackgroundMaterial;
            skyRenderer.shadowCastingMode = ShadowCastingMode.Off;
            skyRenderer.receiveShadows = false;
            skyRenderer.lightProbeUsage = LightProbeUsage.Off;
            skyRenderer.reflectionProbeUsage = ReflectionProbeUsage.Off;
            skyRenderer.motionVectorGenerationMode = MotionVectorGenerationMode.ForceNoMotion;
            skyRenderer.allowOcclusionWhenDynamic = false;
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
            _renderers = _root.GetComponentsInChildren<MeshRenderer>(true);
            _root.SetActive(false);
        }

        public bool IsVisible { get { return _root != null && _root.activeSelf; } }
        public RocketRig Rig { get { return _rig; } }
        public Vector3 RootPosition { get { return _root != null ? _root.transform.position : Vector3.zero; } }
        public Vector3 RocketLocalPosition { get { return _rocketRoot != null ? _rocketRoot.transform.localPosition : Vector3.zero; } }
        public int ActiveRendererCount { get { return CountActiveRenderers(); } }

        /// <summary>Links engine plume and airframe rumble to the live manual-flight control surface.</summary>
        public void SetManualFlightEffects(bool active, double power, double shake)
        {
            _manualEffectsActive = active;
            if (!active)
            {
                _manualPower = 1.0;
                _manualShake = 0.0;
                return;
            }
            _manualPower = double.IsNaN(power) || double.IsInfinity(power) ? 0.0 : Math.Max(0.0, Math.Min(1.0, power));
            _manualShake = double.IsNaN(shake) || double.IsInfinity(shake) ? 0.0 : Math.Max(0.0, Math.Min(1.0, shake));
        }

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
            if (show != _shown)
            {
                _shown = show;
                _root.SetActive(show);
                _materials.SetFlightBlend(show ? 1f : 0f);
            }
            if (!show) { return; }
            if (!ReferenceEquals(_orchestrator, orchestrator)) { return; }

            double eased = _director.EasedProgress;
            FitBackdropToCamera();

            bool thrust = eased > 0.0 && _director.TargetZone == StageZone.Flight;
            if (thrust != _thrustActive)
            {
                _thrustActive = thrust;
                if (!thrust)
                {
                    _engineLit = false;
                    _vehicle.SetThrust(false);
                }
            }
            bool lit = _thrustActive && (!_manualEffectsActive || _manualPower > 0.0);
            if (lit != _engineLit)
            {
                _engineLit = lit;
                _vehicle.SetThrust(lit);
            }
            float lift = (float)_director.VehicleOffsetY;
            // Thrust vibration is expressed only along the longitudinal axis. The airframe never sways
            // sideways or rolls: its X coordinate stays at the pad centre throughout ascent.
            float vibrationY = 0f;
            if (_manualEffectsActive && _manualShake > 0.0)
            {
                double elapsed = _director.ElapsedSec;
                float primary = (float)(elapsed * _zone.ShakeFrequencyPrimaryHz);
                float amplitude = (float)_zone.ShakeAmplitude * (float)_manualShake;
                vibrationY = amplitude * Mathf.Sin(primary * Mathf.PI * 2f);
            }
            _rocketRoot.transform.localPosition = new Vector3(0f, lift - 0.92f + vibrationY, 0f);
            _rocketRoot.transform.localRotation = Quaternion.identity;
            if (_engineLit)
            {
                _rig.PlumeThickness = _manualEffectsActive ? Mathf.Max(0.06f, (float)_manualPower) : 1f;
                float phase = (float)(_director.ElapsedSec * _zone.ThrustPulseHz * Mathf.PI * 2f);
                _rig.Pulse(phase, 0f);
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
            if (_shown) { _materials.SetFlightBlend(0f); _shown = false; }
            if (_root != null) { UnityEngine.Object.Destroy(_root); }
            if (_backdropMesh != null) { UnityEngine.Object.Destroy(_backdropMesh); _backdropMesh = null; }
        }

        private void HandleRocketChanged(object sender, RocketModuleUpgradedEventArgs e) { ApplyAppearancePreservingThrust(); }
        private void HandleRocketChanged(object sender, ActiveRocketTierChangedEventArgs e) { ApplyAppearancePreservingThrust(); }

        private void ApplyAppearancePreservingThrust()
        {
            ApplyAppearance();
            _vehicle.SetThrust(_engineLit);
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
            PresentationCameraConfig camera = _zone.Camera;
            float ortho = (float)camera.OrthographicSize;
            float aspect = 9f / 16f;
            if (_stageCamera != null && _stageCamera.aspect > 0.01f) { aspect = _stageCamera.aspect; }
            float margin = (float)_zone.AtmosphereMargin;
            _backdrop.localPosition = new Vector3((float)camera.X, (float)camera.Y + (float)_director.VehicleOffsetY, (float)_zone.AtmosphereDistance);
            _backdrop.localScale = new Vector3(ortho * 2f * aspect * margin, ortho * 2f * margin, 1f);
            float altitude = (float)_director.SmoothedAltitudeNormalized;
            float speed = _manualEffectsActive ? (float)_manualPower : 1f;
            _materials.SetFlightTravel((float)_director.ElapsedSec * (0.12f + altitude * 0.42f) * (0.6f + 0.4f * speed));
        }

        private int CountActiveRenderers()
        {
            if (_root == null || !_root.activeInHierarchy || _renderers == null) { return 0; }
            int count = 0;
            for (int i = 0; i < _renderers.Length; i++)
            {
                if (_renderers[i] != null && _renderers[i].enabled) { count++; }
            }
            return count;
        }
    }
}
