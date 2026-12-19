using System;
using Starbase.Data.Configuration;
using Starbase.Presentation.HUD;
using Starbase.Presentation.Views;
using Starbase.Simulation.Pipeline;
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
        private SpaceportWorldView _world;
        private TelemetryHud _hud;
        private PipelineOrchestrator _boundOrchestrator;
        private bool _updating;
        private bool _disposed;

        public bool IsBound { get { return _boundOrchestrator != null; } }
        public TelemetryHud Hud { get { return _hud; } }
        public SpaceportWorldView World { get { return _world; } }
        public Camera StageCamera { get { return _world != null ? _world.Camera : null; } }

        /// <summary>Builds the stage, shared URP materials and HUD before gameplay becomes visible.</summary>
        public void Prepare(PresentationRules rules)
        {
            ThrowIfDisposed();
            if (_rules != null) { throw new InvalidOperationException("SpaceportRuntime is already prepared."); }
            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
            _materials = new StageMaterials(rules.Palette);
            _world = new SpaceportWorldView(transform, rules, _materials);
            TMP_FontAsset font = ResolveTelemetryFont();
            _hud = new TelemetryHud(transform, _world.Camera, rules, font);
        }

        public void Bind(PipelineOrchestrator orchestrator)
        {
            ThrowIfDisposed();
            if (orchestrator == null) { throw new ArgumentNullException(nameof(orchestrator)); }
            if (_rules == null) { throw new InvalidOperationException("Call Prepare before Bind."); }
            if (_boundOrchestrator != null)
            {
                if (ReferenceEquals(_boundOrchestrator, orchestrator)) { return; }
                throw new InvalidOperationException("SpaceportRuntime is already bound to another simulation instance.");
            }
            _world.Bind(orchestrator, _hud);
            _boundOrchestrator = orchestrator;
            _hud.RequestRefresh();
        }

        public void Tick(float deltaTime, PipelineOrchestrator orchestrator)
        {
            if (_disposed || orchestrator == null || !ReferenceEquals(orchestrator, _boundOrchestrator)) { return; }
            float dt = deltaTime > 0f && !float.IsNaN(deltaTime) && !float.IsInfinity(deltaTime) ? deltaTime : 0f;
            orchestrator.Tick(dt);
            _world.Tick(dt);
            _hud.Tick(dt, orchestrator);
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
            _boundOrchestrator = null;
            if (_hud != null) { _hud.Dispose(); _hud = null; }
            if (_world != null) { _world.Dispose(); _world = null; }
            if (_materials != null) { _materials.Dispose(); _materials = null; }
            _rules = null;
        }

        private void OnDestroy() { Dispose(); }

        private static TMP_FontAsset ResolveTelemetryFont()
        {
            TMP_FontAsset font = Resources.Load<TMP_FontAsset>("Fonts/JetBrainsMono SDF");
            if (font == null) { font = TMP_Settings.defaultFontAsset; }
            if (font == null) { throw new InvalidOperationException("TextMeshPro default font is unavailable. Install TMP Essential Resources and import the telemetry font as RGBA32 without ASTC."); }
            return font;
        }

        private void ThrowIfDisposed()
        {
            if (_disposed) { throw new ObjectDisposedException(GetType().Name); }
        }
    }
}
