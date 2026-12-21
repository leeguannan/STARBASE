using System;
using UnityEngine;

namespace Starbase.Presentation.Views
{
    /// <summary>One material family of a pooled rocket. Its mesh is rebuilt only when topology changes.</summary>
    public sealed class RocketSurface
    {
        public CleanMeshBatch Batch;
        public Mesh Mesh;
        public MeshRenderer Renderer;
    }

    /// <summary>Preallocated appearance owner for one pooled vehicle.</summary>
    public sealed class RocketRig : IDisposable
    {
        public RocketRig(Transform root) { Root = root ?? throw new ArgumentNullException(nameof(root)); }
        public Transform Root { get; private set; }
        public GameObject Flame;
        public MeshRenderer OuterPlumeRenderer;
        public MeshRenderer[] ThrustRenderers;
        public MeshRenderer[] AuxiliaryPlumes;
        public Mesh FlameMesh;
        public bool CrewedActive;
        internal RocketSurface[] Surfaces;
        internal string[] SurfaceNames;

        private bool _hasState;
        private int _tier, _engine, _fairingBand;
        private bool _boosters, _fins, _titanium, _antenna, _sensor, _crewed;
        private double _tankStretch, _fairingStretch;

        public void ResetCache() { _hasState = false; }

        public bool Matches(int tier, int engine, bool boosters, double tankStretch, int fairingBand,
            double fairingStretch, bool fins, bool titanium, bool antenna, bool sensor, bool crewed = false)
        {
            return _hasState && tier == _tier && engine == _engine && boosters == _boosters &&
                tankStretch.Equals(_tankStretch) && fairingBand == _fairingBand && fairingStretch.Equals(_fairingStretch) &&
                fins == _fins && titanium == _titanium && antenna == _antenna && sensor == _sensor && crewed == _crewed;
        }

        public void Store(int tier, int engine, bool boosters, double tankStretch, int fairingBand,
            double fairingStretch, bool fins, bool titanium, bool antenna, bool sensor, bool crewed = false)
        {
            _hasState = true; _tier = tier; _engine = engine; _boosters = boosters; _tankStretch = tankStretch;
            _fairingBand = fairingBand; _fairingStretch = fairingStretch; _fins = fins; _titanium = titanium;
            _antenna = antenna; _sensor = sensor; _crewed = crewed;
        }

        public void Dispose()
        {
            if (Surfaces != null)
            {
                for (int i = 0; i < Surfaces.Length; i++)
                {
                    RocketSurface surface = Surfaces[i];
                    if (surface == null) { continue; }
                    if (surface.Renderer != null) { surface.Renderer.sharedMaterial = null; }
                    if (surface.Mesh != null) { UnityEngine.Object.Destroy(surface.Mesh); surface.Mesh = null; }
                    surface.Batch = null; surface.Renderer = null;
                }
                Surfaces = null; SurfaceNames = null;
            }
            // FlameMesh aliases a shared cached CleanMeshes plume.
            FlameMesh = null; ThrustRenderers = null; AuxiliaryPlumes = null;
        }
    }
}
