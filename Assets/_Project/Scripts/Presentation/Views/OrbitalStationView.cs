using System;
using Starbase.Data.Configuration;
using Starbase.Simulation.Station;
using UnityEngine;
using UnityEngine.Rendering;

namespace Starbase.Presentation.Views
{
    /// <summary>Pooled render-only orbital diorama. Construction truth and rewards stay in the simulation.</summary>
    public sealed class OrbitalStationView : IDisposable
    {
        private const int PiecesPerModule = 3;
        private const int Capacity = 12;
        private sealed class Piece
        {
            public GameObject Root;
            public Transform Transform;
            public MeshRenderer Renderer;
            public Vector3 BaseScale;
        }

        private readonly StageMaterials _materials;
        private readonly GameObject _root;
        private readonly Pooling.ObjectPool<Piece> _pool;
        private readonly Piece[] _assigned = new Piece[Capacity];
        private readonly int[] _signature = new int[4];
        private readonly Vector3[] _origins =
        {
            new Vector3(0f, -0.12f, 0f), new Vector3(-0.62f, 0.38f, -0.04f),
            new Vector3(0.72f, 0.24f, -0.06f), new Vector3(0f, -0.86f, -0.02f)
        };
        private readonly Vector3[] _completedPositions =
        {
            new Vector3(0f, 0f, 0f), new Vector3(0f, 0f, 0f), new Vector3(0f, 0f, 0f),
            new Vector3(-0.46f, 0.10f, -0.02f), new Vector3(0.46f, 0.10f, -0.02f), new Vector3(0f, 0f, 0f),
            new Vector3(0f, 0f, 0f), new Vector3(0f, 0.36f, -0.02f), new Vector3(0f, 0.04f, -0.30f),
            new Vector3(-0.25f, 0.02f, 0f), new Vector3(0.25f, 0.02f, 0f), new Vector3(0f, 0.22f, 0f)
        };
        private readonly Vector3[] _completedScales =
        {
            new Vector3(0.82f, 0.40f, 0.82f), new Vector3(0.88f, 0.09f, 0.88f), new Vector3(0.46f, 0.28f, 0.46f),
            new Vector3(0.62f, 0.06f, 0.34f), new Vector3(0.62f, 0.06f, 0.34f), new Vector3(0.26f, 0.20f, 0.30f),
            new Vector3(0.62f, 0.38f, 0.62f), new Vector3(0.54f, 0.43f, 0.54f), new Vector3(0.25f, 0.10f, 0.08f),
            new Vector3(0.48f, 0.28f, 0.48f), new Vector3(0.20f, 0.28f, 0.30f), new Vector3(0.20f, 0.20f, 0.20f)
        };
        private int _activeCount;
        private int _buildingStart = -1;
        private int _buildingPieces;
        private float _elapsed;
        private bool _visible;
        private bool _disposed;
        private bool _hasBuilt;

        public OrbitalStationView(Transform parent, StageMaterials materials)
        {
            if (parent == null) { throw new ArgumentNullException(nameof(parent)); }
            _materials = materials ?? throw new ArgumentNullException(nameof(materials));
            _root = new GameObject("OrbitalStationDiorama");
            _root.transform.SetParent(parent, false);
            // Orbital hardware belongs to the flight stage: it is parented under FlightZoneStage
            // and can never leak into the clean coastal base skyline.
            _root.transform.localPosition = new Vector3(1.18f, 1.72f, -0.34f);
            _root.transform.localScale = new Vector3(0.72f, 0.72f, 0.72f);
            _root.transform.localRotation = Quaternion.identity;
            _pool = new Pooling.ObjectPool<Piece>(Capacity, CreatePiece, null, piece => { piece.Root.SetActive(false); });
            _root.SetActive(false);
        }

        public int PoolCapacity { get { return _pool.Capacity; } }
        public int AllocatedPieceCount { get { return _pool.Capacity; } }
        public int ActivePieceCount { get { return _pool.ActiveCount; } }
        public int RebuildCount { get; private set; }
        public bool IsVisible { get { return _visible; } }
        public Vector3 RootPosition { get { return _root != null ? _root.transform.position : Vector3.zero; } }

        public void Tick(float deltaTime, OrbitalStation station, bool visible)
        {
            if (_disposed) { return; }
            bool show = visible && station != null;
            if (_visible != show) { _visible = show; _root.SetActive(show); }
            if (!show) { return; }
            _elapsed += Mathf.Max(0f, deltaTime);
            bool changed = !_hasBuilt;
            for (int i = 0; i < _signature.Length && i < station.Modules.Count; i++)
            {
                int status = (int)station.Modules[i].Status;
                if (_signature[i] != status) { _signature[i] = status; changed = true; }
            }
            if (changed) { Rebuild(station); }
            if (_buildingPieces > 0)
            {
                float pulse = 1f + 0.13f * Mathf.Sin(_elapsed * 4.2f);
                for (int i = _buildingStart; i < _buildingStart + _buildingPieces && i < _activeCount; i++)
                {
                    Piece piece = _assigned[i];
                    piece.Transform.localScale = piece.BaseScale * pulse;
                    piece.Transform.localRotation = Quaternion.Euler(0f, 0f, Mathf.Sin(_elapsed * 2.4f) * 5f);
                }
            }
            _root.transform.localRotation = Quaternion.Euler(Mathf.Sin(_elapsed * 0.32f) * 1.4f, Mathf.Sin(_elapsed * 0.24f) * 2.2f, 0f);
        }

        private void Rebuild(OrbitalStation station)
        {
            for (int i = 0; i < _activeCount; i++) { _pool.Release(_assigned[i]); _assigned[i] = null; }
            _activeCount = 0;
            _buildingStart = -1;
            _buildingPieces = 0;
            for (int module = 0; module < station.Modules.Count && module < 4; module++)
            {
                OrbitalStationModuleStatus status = station.Modules[module].Status;
                int pieces = status == OrbitalStationModuleStatus.Completed ? PiecesPerModule
                    : status == OrbitalStationModuleStatus.UnderConstruction ? 1 : 0;
                if (status == OrbitalStationModuleStatus.UnderConstruction) { _buildingStart = _activeCount; _buildingPieces = pieces; }
                for (int local = 0; local < pieces; local++)
                {
                    Piece piece = _pool.Acquire();
                    if (piece == null) { break; }
                    int slot = module * PiecesPerModule + local;
                    Vector3 position = _origins[module] + (pieces == 1 ? new Vector3(0f, 0.08f, 0f) : _completedPositions[slot]);
                    piece.Transform.localPosition = position;
                    piece.Transform.localRotation = Quaternion.identity;
                    piece.BaseScale = pieces == 1 ? new Vector3(0.48f, 0.48f, 0.48f) : _completedScales[slot];
                    piece.Transform.localScale = piece.BaseScale;
                    piece.Renderer.sharedMaterial = pieces == 1 ? _materials.Amber : MaterialFor(module, local);
                    piece.Root.SetActive(true);
                    _assigned[_activeCount++] = piece;
                }
            }
            _hasBuilt = true;
            RebuildCount++;
        }

        private Material MaterialFor(int module, int local)
        {
            if (module == 0) { return local == 0 ? _materials.Hull : local == 1 ? _materials.DarkSteel : _materials.Cyan; }
            if (module == 1) { return local == 2 ? _materials.Amber : _materials.AvionicsGlow; }
            if (module == 2) { return local == 1 ? _materials.Hull : local == 2 ? _materials.Cyan : _materials.Titanium; }
            return local == 0 ? _materials.DarkSteel : local == 1 ? _materials.Orange : _materials.Green;
        }

        private Piece CreatePiece()
        {
            PrimitiveType shape = PrimitiveType.Cube;
            int index = _pool == null ? 0 : _pool.Capacity;
            GameObject go = GameObject.CreatePrimitive(shape);
            go.name = "PooledStationPiece";
            Collider collider = go.GetComponent<Collider>();
            if (collider != null) { UnityEngine.Object.Destroy(collider); }
            go.transform.SetParent(_root.transform, false);
            MeshRenderer renderer = go.GetComponent<MeshRenderer>();
            renderer.shadowCastingMode = ShadowCastingMode.On;
            renderer.receiveShadows = false;
            renderer.lightProbeUsage = LightProbeUsage.Off;
            renderer.reflectionProbeUsage = ReflectionProbeUsage.Off;
            renderer.motionVectorGenerationMode = MotionVectorGenerationMode.ForceNoMotion;
            return new Piece { Root = go, Transform = go.transform, Renderer = renderer };
        }

        public void Dispose()
        {
            if (_disposed) { return; }
            _disposed = true;
            if (_root != null) { UnityEngine.Object.Destroy(_root); }
        }
    }
}
