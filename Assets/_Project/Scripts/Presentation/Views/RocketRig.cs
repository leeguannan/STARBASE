using System;
using System.Collections.Generic;
using UnityEngine;

namespace Starbase.Presentation.Views
{
    /// <summary>
    /// Blueprint vehicle rig: retained wireframe meshes for hull/fairing/crew stack, pooled radial
    /// plume layers (outer ice-blue, inner warm gold, white-hot core, strap-on booster jets) and a
    /// warm ambient halo. Animation only toggles renderers and scales existing transforms; colors
    /// and falloffs are written to a reusable MaterialPropertyBlock.
    /// </summary>
    public sealed class RocketRig : IDisposable
    {
        private readonly List<Mesh> _ownedMeshes = new List<Mesh>(12);
        private readonly List<MeshRenderer> _mainThrust = new List<MeshRenderer>(6);
        private readonly MaterialPropertyBlock _block = new MaterialPropertyBlock();
        private Color _haloColor;
        private float _haloAlpha;
        private float _haloFalloff = 1f;
        private float _haloPulse;
        private float _pulseAmount;
        private bool _thrustOn;

        public RocketRig(Transform root) { Root = root; }

        public Transform Root { get; private set; }
        public int AppearanceSignature { get; set; }
        public GameObject Hull { get; set; }
        public GameObject FairingShell { get; set; }
        public GameObject FairingBand { get; set; }
        public GameObject CrewPod { get; set; }
        public GameObject CrewPortholeRing { get; set; }
        public GameObject LaunchAbortTower { get; set; }
        public GameObject LaunchAbortTip { get; set; }
        public GameObject HaloObject { get; set; }
        public MeshRenderer HullRenderer { get; set; }
        public MeshRenderer FairingShellRenderer { get; set; }
        public MeshRenderer FairingBandRenderer { get; set; }
        public MeshRenderer CrewPodRenderer { get; set; }
        public MeshRenderer PortholeRenderer { get; set; }
        public MeshRenderer TowerRenderer { get; set; }
        public MeshRenderer AbortTipRenderer { get; set; }
        public MeshRenderer OuterPlumeRenderer { get; set; }
        public MeshRenderer InnerPlumeRenderer { get; set; }
        public MeshRenderer HotPlumeRenderer { get; set; }
        public MeshRenderer HaloRenderer { get; set; }
        public Transform Flame { get; set; }
        public Vector3 FlameBaseScale { get; set; }
        public float InnerBaseLength { get; set; }
        public float HotBaseLength { get; set; }
        public float PlumeThickness { get; set; } = 1f;
        public bool IsRecoveryBooster { get; set; }

        // Strap-on booster plumes: pre-built pooled slots, activated by ActiveBoosterPlumes.
        public MeshRenderer[] BoosterOuter { get; set; }
        public MeshRenderer[] BoosterInner { get; set; }
        public Vector3[] BoosterOuterBase { get; set; }
        public Vector3[] BoosterInnerBase { get; set; }
        public int ActiveBoosterPlumes { get; set; }
        private float _boosterWidth = 1f, _boosterOuterHalf = 1f, _boosterInnerWidth = 1f, _boosterInnerHalf = 1f;

        public MeshRenderer[] ThrustRenderers { get { return _mainThrust.ToArray(); } }

        public void RegisterMesh(Mesh mesh)
        {
            if (mesh != null && !_ownedMeshes.Contains(mesh)) { _ownedMeshes.Add(mesh); }
        }

        public void ConfigureMainPlumes(MeshRenderer outer, MeshRenderer inner, MeshRenderer hot, MeshRenderer halo)
        {
            _mainThrust.Clear();
            OuterPlumeRenderer = outer; InnerPlumeRenderer = inner; HotPlumeRenderer = hot; HaloRenderer = halo;
            if (outer != null) { _mainThrust.Add(outer); }
            if (inner != null) { _mainThrust.Add(inner); }
            if (hot != null) { _mainThrust.Add(hot); }
            if (halo != null) { _mainThrust.Add(halo); }
            if (outer != null) { Flame = outer.transform; }
            ApplyToggles();
        }

        public void ConfigureHalo(Color srgbColor, float alpha, float pulseAmount, float falloff)
        {
            _haloColor = srgbColor;
            _haloAlpha = alpha;
            _pulseAmount = pulseAmount;
            _haloFalloff = Mathf.Max(0.01f, falloff);
            _haloPulse = alpha;
            ApplyHalo();
        }

        public void ConfigureBoosterPlumes(MeshRenderer[] outer, MeshRenderer[] inner, int active)
        {
            BoosterOuter = outer; BoosterInner = inner; ActiveBoosterPlumes = active;
            BoosterOuterBase = new Vector3[outer.Length];
            BoosterInnerBase = new Vector3[inner.Length];
            for (int i = 0; i < outer.Length; i++)
            {
                if (outer[i] != null) { BoosterOuterBase[i] = outer[i].transform.localScale; }
                if (inner[i] != null) { BoosterInnerBase[i] = inner[i].transform.localScale; }
            }
            ApplyToggles();
        }

        /// <summary>Records the authored plume dimensions so flicker only scales those slots.</summary>
        public void SetActiveBoosterCount(int active, float width, float halfHeight, float innerWidth, float innerHalfHeight)
        {
            ActiveBoosterPlumes = active;
            _boosterWidth = width; _boosterOuterHalf = halfHeight; _boosterInnerWidth = innerWidth; _boosterInnerHalf = innerHalfHeight;
            ApplyToggles();
        }

        public void SetThrust(bool on)
        {
            _thrustOn = on;
            ApplyToggles();
            if (on && HaloRenderer != null) { _haloPulse = _haloAlpha; ApplyHalo(); }
        }

        private void ApplyToggles()
        {
            for (int i = 0; i < _mainThrust.Count; i++)
            {
                if (_mainThrust[i] != null) { _mainThrust[i].enabled = _thrustOn; }
            }
            if (BoosterOuter != null)
            {
                for (int i = 0; i < BoosterOuter.Length; i++)
                {
                    if (BoosterOuter[i] != null) { BoosterOuter[i].enabled = _thrustOn && i < ActiveBoosterPlumes; }
                }
            }
            if (BoosterInner != null)
            {
                for (int i = 0; i < BoosterInner.Length; i++)
                {
                    if (BoosterInner[i] != null) { BoosterInner[i].enabled = _thrustOn && i < ActiveBoosterPlumes; }
                }
            }
        }

        /// <summary>Call each frame while thrusting. radians drives plume flicker; rise01 fades the pad halo.</summary>
        public void Pulse(float radians, float rise01)
        {
            if (!_thrustOn) { return; }
            float wave = Mathf.Sin(radians);
            if (OuterPlumeRenderer != null)
            {
                OuterPlumeRenderer.transform.localScale = new Vector3(FlameBaseScale.x * PlumeThickness, FlameBaseScale.y * (1f + _pulseAmount * 0.8f * wave), 1f);
            }
            if (InnerPlumeRenderer != null)
            {
                InnerPlumeRenderer.transform.localScale = new Vector3(InnerPlumeRenderer.transform.localScale.x, InnerBaseLength * (1f + _pulseAmount * 1.05f * Mathf.Sin(radians + 0.7f)), 1f);
            }
            if (HotPlumeRenderer != null)
            {
                HotPlumeRenderer.transform.localScale = new Vector3(HotPlumeRenderer.transform.localScale.x, HotBaseLength * (1f + _pulseAmount * 1.25f * Mathf.Sin(radians * 1.7f + 0.3f)), 1f);
            }
            if (BoosterOuter != null && BoosterOuterBase != null)
            {
                for (int i = 0; i < BoosterOuter.Length && i < ActiveBoosterPlumes && i < BoosterOuterBase.Length; i++)
                {
                    MeshRenderer r = BoosterOuter[i];
                    if (r == null) { continue; }
                    Vector3 b = BoosterOuterBase[i];
                    r.transform.localScale = new Vector3(_boosterWidth, _boosterOuterHalf * (1f + _pulseAmount * 0.9f * Mathf.Sin(radians + 0.9f + i * 1.7f)), 1f);
                }
            }
            if (BoosterInner != null && BoosterInnerBase != null)
            {
                for (int i = 0; i < BoosterInner.Length && i < ActiveBoosterPlumes && i < BoosterInnerBase.Length; i++)
                {
                    MeshRenderer r = BoosterInner[i];
                    if (r == null) { continue; }
                    Vector3 b = BoosterInnerBase[i];
                    r.transform.localScale = new Vector3(_boosterInnerWidth, _boosterInnerHalf * (1f + _pulseAmount * 0.7f * Mathf.Sin(radians + 0.6f + i * 1.3f)), 1f);
                }
            }
            _haloPulse = _haloAlpha * (1f + _pulseAmount * wave) * Mathf.Clamp01(1f - rise01);
            ApplyHalo();
        }

        public void SetHalo(float alpha)
        {
            _haloPulse = Mathf.Clamp01(alpha);
            ApplyHalo();
        }

        private void ApplyHalo()
        {
            if (HaloRenderer == null) { return; }
            StageMaterials.SetGlow(HaloRenderer, _block, _haloColor, _haloPulse, 1f, 0f, _haloFalloff);
        }

        public void Dispose()
        {
            for (int i = 0; i < _ownedMeshes.Count; i++)
            {
                if (_ownedMeshes[i] != null) { UnityEngine.Object.Destroy(_ownedMeshes[i]); }
            }
            _ownedMeshes.Clear();
            _mainThrust.Clear();
        }
    }
}
