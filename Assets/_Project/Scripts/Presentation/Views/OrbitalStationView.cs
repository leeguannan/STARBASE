using System;
using System.Collections.Generic;
using Starbase.Data.Configuration;
using Starbase.Gameplay;
using Starbase.Simulation.Station;
using UnityEngine;
using UnityEngine.Rendering;

namespace Starbase.Presentation.Views
{
    /// <summary>
    /// High-orbit blueprint dioxama: a deep-blue wireframe Earth, golden dashed orbit ring with a lit launch-site
    /// marker and a four-module cyan/gold station. Shown only from the flight zone once altitude crosses the
    /// configured reveal band; the base launch site never renders the station. Simulation truth is untouched.
    /// </summary>
    public sealed class OrbitalStationView : IDisposable
    {
        private const int ModuleCount = 4;
        private const int GlobeSegments = 96;
        private const int CoastSamples = 16;
        private static readonly float[][] Coastlines =
        {
            new[] { -168f,65f, -140f,70f, -95f,72f, -62f,60f, -55f,47f, -75f,35f, -81f,25f, -97f,18f, -105f,23f, -118f,32f, -125f,48f, -140f,60f, -168f,65f },
            new[] { -81f,10f, -60f,12f, -35f,-5f, -38f,-22f, -55f,-40f, -70f,-55f, -75f,-45f, -72f,-18f, -81f,-5f, -81f,10f },
            new[] { -17f,35f, 10f,37f, 32f,31f, 43f,12f, 52f,10f, 42f,-12f, 35f,-28f, 20f,-35f, 10f,-25f, 8f,4f, -8f,5f, -17f,15f, -17f,35f },
            new[] { -10f,36f, -9f,44f, -2f,50f, 8f,55f, 20f,60f, 35f,65f, 55f,68f, 40f,55f, 30f,45f, 22f,38f, 15f,40f, 8f,44f, -2f,43f, -10f,36f },
            new[] { 30f,45f, 60f,55f, 90f,65f, 140f,70f, 170f,66f, 160f,55f, 140f,45f, 125f,35f, 122f,25f, 108f,15f, 100f,8f, 95f,18f, 80f,10f, 70f,22f, 58f,25f, 45f,30f, 35f,36f, 30f,45f },
            new[] { 114f,-22f, 122f,-18f, 130f,-12f, 142f,-12f, 150f,-25f, 146f,-38f, 135f,-35f, 118f,-35f, 114f,-22f },
            new[] { -50f,60f, -25f,70f, -20f,82f, -45f,83f, -60f,78f, -55f,68f, -50f,60f },
            new[] { 130f,34f, 137f,36f, 142f,42f, 145f,44f, 141f,38f, 138f,34f, 130f,34f },
            new[] { 95f,5f, 105f,-2f, 118f,-8f, 112f,-4f, 100f,2f, 95f,5f },
            new[] { -75f,20f, -68f,19f, -66f,18f, -74f,18f, -75f,20f },
            new[] { 120f,-2f, 125f,2f, 118f,-8f, 120f,-2f },
            new[] { 110f,0f, 118f,4f, 112f,-3f, 110f,0f }
        };

        private readonly StageMaterials _materials;
        private readonly PresentationRules _rules;
        private readonly BlueprintArtConfig.OrbitSpec _art;
        private readonly ZoneCameraDirector _director;
        private readonly GameObject _root;
        private readonly Transform _earthGroup;
        private readonly Transform _stationGroup;
        private readonly MeshRenderer _earthRenderer;
        private readonly MeshRenderer _markerRenderer;
        private readonly MeshRenderer _haloRenderer;
        private readonly MeshRenderer[] _moduleRenderers = new MeshRenderer[ModuleCount];
        private readonly int[] _signature = new int[ModuleCount];
        private readonly MaterialPropertyBlock _glowBlock = new MaterialPropertyBlock();
        private readonly List<Vector2> _poly = new List<Vector2>(GlobeSegments + 2);
        private Color _haloColor;
        private float _elapsed;
        private const int OrbitalSortingOrder = -120;
        private float _reveal;
        private bool _visible;
        private bool _disposed;
        private bool _hasBuilt;
        private float _earthSpinDeg;

        public OrbitalStationView(Transform parent, StageMaterials materials, PresentationRules rules, ZoneCameraDirector director)
        {
            if (parent == null) { throw new ArgumentNullException(nameof(parent)); }
            _materials = materials ?? throw new ArgumentNullException(nameof(materials));
            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
            _director = director ?? throw new ArgumentNullException(nameof(director));
            _art = BlueprintArtConfig.Shared.orbit;
            _haloColor = BlueprintArtConfig.Srgb(_art.haloColor);
            _earthSpinDeg = -_art.centerLonDeg;

            _root = new GameObject("OrbitalStationDiorama");
            _root.transform.SetParent(parent, false);
            _root.transform.localRotation = Quaternion.identity;

            _earthGroup = new GameObject("OrbitalEarthGlobe").transform;
            _earthGroup.SetParent(_root.transform, false);
            _earthGroup.localPosition = new Vector3(_art.earthX, _art.earthY, 0f);
            Mesh earthMesh = new Mesh { name = "BlueprintEarthGlobe" };
            BlueprintMeshBuilder earthBuilder = new BlueprintMeshBuilder();
            BuildEarth(earthBuilder);
            earthBuilder.Apply(earthMesh);
            _earthRenderer = CreateRenderer("EarthWireAndFill", _earthGroup, earthMesh, _materials.LineMaterial);

            GameObject halo = CreateGlowObject("EarthAtmosphereHalo", _root.transform, new Vector3(_art.earthX, _art.earthY, 0.04f));
            _haloRenderer = halo.GetComponent<MeshRenderer>();
            _haloRenderer.transform.localScale = Vector3.one * (_art.earthRadius * _art.haloScale);

            Mesh markerMesh = new Mesh { name = "BlueprintOrbitRingAndMarker" };
            BlueprintMeshBuilder markerBuilder = new BlueprintMeshBuilder();
            BuildRingAndMarker(markerBuilder);
            markerBuilder.Apply(markerMesh);
            MeshRenderer markerLine = CreateRenderer("OrbitRingLinework", _root.transform, markerMesh, _materials.LineMaterial);
            markerLine.transform.localPosition = Vector3.zero;

            GameObject markerDot = CreateGlowObject("LaunchSiteBeacon", _root.transform, Vector3.zero);
            _markerRenderer = markerDot.GetComponent<MeshRenderer>();
            GlobePoint site = ProjectGlobe(_art.markerLonDeg, _art.markerLatDeg, _earthSpinDeg);
            markerDot.transform.localPosition = new Vector3(_art.earthX + site.X * _art.earthRadius, _art.earthY + site.Y * _art.earthRadius, -0.06f);
            markerDot.transform.localScale = Vector3.one * (_art.markerDotRadius * 2.4f);

            _stationGroup = new GameObject("OrbitalStation").transform;
            _stationGroup.SetParent(_root.transform, false);
            _stationGroup.localPosition = new Vector3(_art.stationX, _art.stationY, -0.10f);
            _stationGroup.localRotation = Quaternion.Euler(0f, 0f, _art.stationRotationDeg);
            for (int i = 0; i < ModuleCount; i++)
            {
                Mesh mesh = new Mesh { name = "BlueprintStationModule" + i };
                _moduleRenderers[i] = CreateRenderer("StationModule" + i, _stationGroup, mesh, _materials.LineMaterial);
                _moduleRenderers[i].enabled = false;
            }
            _root.SetActive(false);
        }

        public int PoolCapacity { get { return ModuleCount; } }
        public int AllocatedPieceCount { get { return ModuleCount; } }
        public int ActivePieceCount
        {
            get
            {
                int count = 0;
                for (int i = 0; i < ModuleCount; i++)
                {
                    if (_moduleRenderers[i] != null && _moduleRenderers[i].enabled) { count++; }
                }
                return count;
            }
        }
        public int RebuildCount { get; private set; }
        public bool IsVisible { get { return _visible; } }
        public Vector3 RootPosition { get { return _root != null ? _root.transform.position : Vector3.zero; } }
        public Vector3 StationWorldPosition { get { return _stationGroup != null ? _stationGroup.position : Vector3.zero; } }
        public Vector3 EarthWorldPosition { get { return _earthGroup != null ? _earthGroup.position : Vector3.zero; } }

        /// <summary>Legacy entry point: treats a visible call as a fully revealed orbital scene.</summary>
        public void Tick(float deltaTime, OrbitalStation station, bool visible)
        {
            Tick(deltaTime, station, visible, visible ? 1f : 0f);
        }

        /// <summary>Drives reveal, slow orbital drift and module construction state. Allocation-free per frame.</summary>
        public void Tick(float deltaTime, OrbitalStation station, bool visible, float reveal)
        {
            if (_disposed) { return; }
            float clampedReveal = float.IsNaN(reveal) ? 0f : Mathf.Clamp01(reveal);
            bool show = visible && station != null && clampedReveal > 0.015f;
            if (_visible != show)
            {
                _visible = show;
                _root.SetActive(show);
            }
            if (!show) { return; }
            _elapsed += Mathf.Max(0f, deltaTime);
            float delta = Mathf.Max(0f, deltaTime);
            _reveal = Mathf.MoveTowards(_reveal, clampedReveal, delta * 1.6f);
            float eased = _reveal * _reveal * (3f - 2f * _reveal);

            ZoneCameraPose pose = _director.CurrentPose;
            _root.transform.localPosition = new Vector3((float)pose.X + _art.viewOffsetX, (float)pose.Y + _art.viewOffsetY, (float)pose.Z + _art.viewDistance);
            float scale = _art.viewScale * Mathf.Lerp(0.90f, 1f, eased);
            _root.transform.localScale = new Vector3(scale, scale, scale);

            float bob = Mathf.Sin(_elapsed * 0.46f) * 0.018f;
            _stationGroup.localPosition = new Vector3(_art.stationX + Mathf.Sin(_elapsed * 0.23f) * 0.012f, _art.stationY + bob, -0.10f);
            float sway = Mathf.Sin(_elapsed * 0.31f) * 0.9f;
            _stationGroup.localRotation = Quaternion.Euler(0f, 0f, _art.stationRotationDeg + sway);

            float pulse = 0.86f + 0.14f * Mathf.Sin(_elapsed * 1.35f);
            float haloAlpha = _art.haloAlpha * eased * (0.92f + 0.08f * Mathf.Sin(_elapsed * 0.72f));
            StageMaterials.SetGlow(_haloRenderer, _glowBlock, _haloColor, haloAlpha, 1.0f, 0f, _art.haloFalloff);
            Color markerColor = BlueprintArtConfig.Srgb(_art.markerColor);
            StageMaterials.SetGlow(_markerRenderer, _glowBlock, markerColor, eased * pulse, 1.6f, 0f, 1.5f);
            _markerRenderer.enabled = true;

            bool changed = !_hasBuilt;
            for (int i = 0; i < ModuleCount && i < station.Modules.Count; i++)
            {
                int status = (int)station.Modules[i].Status;
                if (_signature[i] != status + 1) { _signature[i] = status + 1; changed = true; }
            }
            if (changed) { Rebuild(station); }
            if (_buildingIndex >= 0)
            {
                float buildPulse = 0.92f + 0.08f * Mathf.Sin(_elapsed * 3.4f);
                Transform building = _moduleRenderers[_buildingIndex].transform;
                building.localScale = new Vector3(buildPulse, buildPulse, 1f);
                building.localRotation = Quaternion.Euler(0f, 0f, Mathf.Sin(_elapsed * 1.9f) * 1.8f);
            }
        }

        private int _buildingIndex = -1;

        private void Rebuild(OrbitalStation station)
        {
            _buildingIndex = -1;
            Color cyan = BlueprintArtConfig.Srgb(_art.stationCyan);
            Color gold = BlueprintArtConfig.Srgb(_art.stationGold);
            Color fill = BlueprintArtConfig.Srgb(_art.stationFill);
            for (int i = 0; i < ModuleCount; i++)
            {
                OrbitalStationModuleStatus status = i < station.Modules.Count ? station.Modules[i].Status : OrbitalStationModuleStatus.Locked;
                float alpha;
                switch (status)
                {
                    case OrbitalStationModuleStatus.Completed: alpha = _art.stationDockedAlpha; break;
                    case OrbitalStationModuleStatus.UnderConstruction: alpha = _art.stationBuildingAlpha; _buildingIndex = i; break;
                    case OrbitalStationModuleStatus.Available: alpha = _art.stationGhostAlpha; break;
                    default: alpha = _art.stationGhostAlpha * 0.62f; break;
                }
                BlueprintMeshBuilder builder = new BlueprintMeshBuilder();
                BuildStationModule(builder, i, cyan, gold, fill, alpha, status == OrbitalStationModuleStatus.Completed);
                builder.Apply(_moduleRenderers[i].GetComponent<MeshFilter>().sharedMesh);
                _moduleRenderers[i].enabled = true;
                if (_buildingIndex != i)
                {
                    _moduleRenderers[i].transform.localScale = Vector3.one;
                    _moduleRenderers[i].transform.localRotation = Quaternion.identity;
                }
            }
            _hasBuilt = true;
            RebuildCount++;
        }

        private void BuildEarth(BlueprintMeshBuilder b)
        {
            float r = _art.earthRadius;
            Color body = BlueprintArtConfig.Lin(_art.bodyColor, 1f);
            Color lit = BlueprintArtConfig.Lin(_art.bodyLitColor, 1f);
            AddDisc(b, 0f, 0f, r, GlobeSegments, 0f, body);
            AddDisc(b, _art.bodyLitOffsetX, _art.bodyLitOffsetY, r * _art.bodyLitScale, GlobeSegments, -0.01f, lit);

            Color grid = BlueprintArtConfig.Lin(_art.gridColor, _art.gridAlpha);
            Color coast = BlueprintArtConfig.Lin(_art.coastColor, _art.coastAlpha);
            Color coastGlow = BlueprintArtConfig.Lin(_art.coastColor, _art.coastGlowAlpha);
            float lonStep = Mathf.Max(5f, _art.lonStepDeg);
            float latStep = Mathf.Max(5f, _art.latStepDeg);

            for (float lon = -180f; lon < 180f; lon += lonStep)
            {
                bool hasPrev = false;
                bool prevFront = false;
                Vector2 prev = Vector2.zero;
                for (float lat = -84f; lat <= 84f; lat += 6f)
                {
                    GlobePoint local = ProjectGlobe(lon, lat, _earthSpinDeg);
                    bool front = local.Depth > 0f;
                    Vector2 cur = new Vector2(local.X * r, local.Y * r);
                    if (hasPrev && front && prevFront) { b.Line2(prev.x, prev.y, cur.x, cur.y, 0f, _art.gridWidth, grid); }
                    prev = cur; prevFront = front; hasPrev = true;
                }
            }
            for (float lat = -75f; lat <= 75f; lat += latStep)
            {
                bool hasPrev = false;
                bool prevFront = false;
                Vector2 prev = Vector2.zero;
                for (float lon = -180f; lon <= 180f; lon += 5f)
                {
                    GlobePoint local = ProjectGlobe(lon, lat, _earthSpinDeg);
                    bool front = local.Depth > 0f;
                    Vector2 cur = new Vector2(local.X * r, local.Y * r);
                    if (hasPrev && front && prevFront) { b.Line2(prev.x, prev.y, cur.x, cur.y, 0f, _art.gridWidth * 0.9f, grid); }
                    prev = cur; prevFront = front; hasPrev = true;
                }
            }

            for (int c = 0; c < Coastlines.Length; c++)
            {
                float[] pts = Coastlines[c];
                int count = pts.Length / 2;
                for (int i = 0; i < count - 1; i++)
                {
                    float lonA = pts[i * 2];
                    float latA = pts[i * 2 + 1];
                    float lonB = pts[(i + 1) * 2];
                    float latB = pts[(i + 1) * 2 + 1];
                    Vector2 last = Vector2.zero;
                    bool lastFront = false;
                    for (int s = 0; s <= CoastSamples; s++)
                    {
                        float t = s / (float)CoastSamples;
                        GlobePoint local = ProjectGlobe(Mathf.Lerp(lonA, lonB, t), Mathf.Lerp(latA, latB, t), _earthSpinDeg);
                        bool front = local.Depth > 0.015f;
                        Vector2 p = new Vector2(local.X * r, local.Y * r);
                        if (s > 0 && front && lastFront)
                        {
                            b.Line2(last.x, last.y, p.x, p.y, 0f, _art.coastWidth * 3.4f, coastGlow);
                            b.Line2(last.x, last.y, p.x, p.y, 0f, _art.coastWidth, coast);
                        }
                        last = p; lastFront = front;
                    }
                }
            }
        }

        private void BuildRingAndMarker(BlueprintMeshBuilder b)
        {
            Color gold = BlueprintArtConfig.Lin(_art.orbitRingColor, _art.orbitRingAlpha);
            float rx = _art.orbitRingX;
            float ry = _art.orbitRingY;
            float rot = _art.orbitRotationDeg * Mathf.Deg2Rad;
            float cr = Mathf.Cos(rot);
            float sr = Mathf.Sin(rot);
            float mean = Mathf.Max(0.05f, (rx + ry) * 0.5f);
            float dashAngle = _art.orbitDash / mean;
            float period = dashAngle + _art.orbitGap / mean;
            if (period <= 0.0001f) { period = 0.2f; }
            float twoPi = Mathf.PI * 2f;
            for (float t0 = 0f; t0 < twoPi; t0 += period)
            {
                float t1 = Mathf.Min(t0 + dashAngle, twoPi);
                int steps = Mathf.Max(2, Mathf.CeilToInt((t1 - t0) * mean / 0.035f));
                float px = 0f, py = 0f;
                for (int i = 0; i <= steps; i++)
                {
                    float a = Mathf.Lerp(t0, t1, i / (float)steps);
                    float ex = rx * Mathf.Cos(a);
                    float ey = ry * Mathf.Sin(a);
                    float x = _art.earthX + ex * cr - ey * sr;
                    float y = _art.earthY + ex * sr + ey * cr;
                    if (i > 0) { b.Line2(px, py, x, y, 0.02f, _art.orbitRingWidth, gold); }
                    px = x; py = y;
                }
            }

            GlobePoint site = ProjectGlobe(_art.markerLonDeg, _art.markerLatDeg, _earthSpinDeg);
            float mx = _art.earthX + site.X * _art.earthRadius;
            float my = _art.earthY + site.Y * _art.earthRadius;
            Color ringCyan = BlueprintArtConfig.Lin(_art.markerRingColor, 0.95f);
            Color ringGold = BlueprintArtConfig.Lin(_art.markerColor, 0.95f);
            b.Circle(mx, my, _art.markerRingRadius, 28, -0.05f, _art.rimWidth * 0.42f, ringCyan, true);
            b.Circle(mx, my, _art.markerSecondRadius, 36, -0.05f, _art.rimWidth * 0.36f, ringCyan, true);
            float tick = _art.markerTickLength;
            b.Line2(mx - tick, my, mx - _art.markerRingRadius - 0.02f, my, -0.05f, _art.rimWidth * 0.42f, ringGold);
            b.Line2(mx + _art.markerRingRadius + 0.02f, my, mx + tick, my, -0.05f, _art.rimWidth * 0.42f, ringGold);
            b.Line2(mx, my + _art.markerRingRadius + 0.02f, mx, my + tick, -0.05f, _art.rimWidth * 0.42f, ringGold);
            b.Line2(mx, my - tick, mx, my - _art.markerRingRadius - 0.02f, -0.05f, _art.rimWidth * 0.42f, ringGold);
            // Small orbital transfer arc from the marker up to the ring for a technical HUD read.
            Color arc = BlueprintArtConfig.Lin(_art.markerColor, _art.markerLabelAlpha * 0.55f);
            float ax = mx, ay = my + tick;
            for (int i = 1; i <= 10; i++)
            {
                float t = i / 10f;
                float nx = Mathf.Lerp(mx, _art.orbitRingX * 0.42f + _art.earthX, t) + Mathf.Sin(t * Mathf.PI) * 0.10f;
                float ny = Mathf.Lerp(my + tick, _art.earthY + _art.orbitRingY * 0.55f, t);
                if (i % 2 == 0) { b.Line2(ax, ay, nx, ny, 0.02f, _art.rimWidth * 0.32f, arc); }
                ax = nx; ay = ny;
            }
        }

        private struct GlobePoint
        {
            public float X;
            public float Y;
            public float Depth;
        }

        private static GlobePoint ProjectGlobe(float lonDeg, float latDeg, float spinDeg)
        {
            float lon = (lonDeg + spinDeg) * Mathf.Deg2Rad;
            float lat = latDeg * Mathf.Deg2Rad;
            float cosLat = Mathf.Cos(lat);
            float x = cosLat * Mathf.Sin(lon);
            float y = Mathf.Sin(lat);
            float z = cosLat * Mathf.Cos(lon);
            float tilt = -14f * Mathf.Deg2Rad;
            float ct = Mathf.Cos(tilt);
            float st = Mathf.Sin(tilt);
            return new GlobePoint { X = x * ct - y * st, Y = x * st + y * ct, Depth = z };
        }

        private void AddDisc(BlueprintMeshBuilder b, float cx, float cy, float radius, int segments, float z, Color color)
        {
            _poly.Clear();
            for (int i = 0; i < segments; i++)
            {
                float a = Mathf.PI * 2f * i / segments;
                _poly.Add(new Vector2(cx + Mathf.Cos(a) * radius, cy + Mathf.Sin(a) * radius));
            }
            b.FillConvex(color, _poly, z);
        }

        private static void BuildStationModule(BlueprintMeshBuilder b, int index, Color cyan, Color gold, Color fill, float alpha, bool completed)
        {
            Color c = BlueprintMeshBuilder.Linear(cyan, alpha);
            Color g = BlueprintMeshBuilder.Linear(gold, alpha);
            Color cd = BlueprintMeshBuilder.Linear(cyan, alpha * 0.55f);
            Color f = BlueprintMeshBuilder.Linear(fill, Mathf.Lerp(0.72f, 0.96f, alpha));
            float thin = 0.011f;
            float bold = 0.019f;
            float hair = 0.0065f;
            if (index == 0)
            {
                // Core docking hub: chamfered octagonal pressure module with a gold service ring.
                b.FillConvex(f, Octagon(0f, 0f, 0.30f, 0.115f, 0.052f), 0f);
                b.Polyline(Octagon(0f, 0f, 0.30f, 0.115f, 0.052f), true, 0f, bold, c);
                b.StrokeRect(-0.15f, -0.045f, 0.15f, 0.045f, 0f, thin, g);
                b.Line2(-0.30f, 0f, -0.24f, 0f, 0f, hair, cd);
                b.Line2(0.24f, 0f, 0.30f, 0f, 0f, hair, cd);
                b.Line2(-0.06f, -0.115f, -0.06f, 0.115f, 0f, hair, cd);
                b.Line2(0.06f, -0.115f, 0.06f, 0.115f, 0f, hair, cd);
                b.Circle(0f, 0f, 0.024f, 16, 0f, hair, g, true);
            }
            else if (index == 1)
            {
                // Solar arrays: twin gold-framed photovoltaic wings with cyan cell divisions.
                float[] ys = { 0.15f, -0.53f };
                for (int w = 0; w < 2; w++)
                {
                    float y0 = ys[w];
                    float y1 = y0 + 0.38f;
                    b.Fill(f, -0.25f, y0, 0.25f, y1, 0f);
                    b.StrokeRect(-0.25f, y0, 0.25f, y1, 0f, bold, g);
                    b.Line2(0f, y0, 0f, y1, 0f, hair, cd);
                    b.Line2(-0.25f, (y0 + y1) * 0.5f, 0.25f, (y0 + y1) * 0.5f, 0f, hair, cd);
                    for (int i = 1; i < 4; i++)
                    {
                        float x = -0.25f + i * 0.125f;
                        b.Line2(x, y0 + 0.025f, x, y1 - 0.025f, 0f, hair, BlueprintMeshBuilder.Linear(cyan, alpha * 0.62f));
                    }
                    b.Line2(-0.05f, w == 0 ? y0 : y1, -0.05f, w == 0 ? 0.115f : -0.115f, 0f, thin, c);
                    b.Line2(0.05f, w == 0 ? y0 : y1, 0.05f, w == 0 ? 0.115f : -0.115f, 0f, thin, c);
                }
            }
            else if (index == 2)
            {
                // Forward laboratory: long pressurised cylinder with gold rib frames and end cap ports.
                b.Fill(f, 0.36f, -0.10f, 0.92f, 0.10f, 0f);
                b.StrokeRect(0.36f, -0.10f, 0.92f, 0.10f, 0f, bold, c);
                for (int i = 0; i < 4; i++)
                {
                    float x = 0.48f + i * 0.11f;
                    b.Line2(x, -0.10f, x, 0.10f, 0f, thin, g);
                }
                b.Line2(0.36f, 0f, 0.44f, 0f, 0f, hair, cd);
                b.Circle(0.895f, 0f, 0.032f, 18, 0f, thin, g, true);
                b.StrokeRect(0.66f, 0.022f, 0.80f, 0.058f, 0f, hair, cd);
            }
            else
            {
                // Aft habitat and docking collar: vertically offset capsule with cyan hull and gold hatch.
                b.Fill(f, -0.88f, -0.105f, -0.34f, 0.105f, 0f);
                b.StrokeRect(-0.88f, -0.105f, -0.34f, 0.105f, 0f, bold, c);
                b.Line2(-0.88f, 0.105f, -0.93f, 0.065f, 0f, thin, c);
                b.Line2(-0.88f, -0.105f, -0.93f, -0.065f, 0f, thin, c);
                b.Line2(-0.93f, 0.065f, -0.93f, -0.065f, 0f, BoldOrThin(completed), g);
                b.DashedLine(new Vector3(-0.80f, 0.035f, 0f), new Vector3(-0.42f, 0.035f, 0f), 0.045f, 0.028f, thin, g);
                b.Circle(-0.52f, -0.035f, 0.026f, 16, 0f, hair, g, true);
                b.Circle(-0.70f, -0.035f, 0.026f, 16, 0f, hair, g, true);
                b.Line2(-0.34f, 0.06f, -0.30f, 0.06f, 0f, thin, c);
                b.Line2(-0.34f, -0.06f, -0.30f, -0.06f, 0f, thin, c);
            }
        }

        private static float BoldOrThin(bool bold) { return bold ? 0.015f : 0.0105f; }

        private static List<Vector2> Octagon(float cx, float cy, float halfW, float halfH, float chamfer)
        {
            return new List<Vector2>(8)
            {
                new Vector2(cx - halfW + chamfer, cy - halfH), new Vector2(cx + halfW - chamfer, cy - halfH),
                new Vector2(cx + halfW, cy - halfH + chamfer), new Vector2(cx + halfW, cy + halfH - chamfer),
                new Vector2(cx + halfW - chamfer, cy + halfH), new Vector2(cx - halfW + chamfer, cy + halfH),
                new Vector2(cx - halfW, cy + halfH - chamfer), new Vector2(cx - halfW, cy - halfH + chamfer)
            };
        }

        private GameObject CreateGlowObject(string name, Transform parent, Vector3 localPosition)
        {
            GameObject go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.transform.localPosition = localPosition;
            go.transform.localRotation = Quaternion.identity;
            MeshFilter filter = go.AddComponent<MeshFilter>();
            filter.sharedMesh = _materials.Disc;
            MeshRenderer renderer = go.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = _materials.GlowMaterial;
            // The orbital backdrop is painted before every flight foreground, regardless of transient sort distance.
            renderer.sortingOrder = OrbitalSortingOrder;
            renderer.shadowCastingMode = ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            renderer.lightProbeUsage = LightProbeUsage.Off;
            renderer.reflectionProbeUsage = ReflectionProbeUsage.Off;
            renderer.motionVectorGenerationMode = MotionVectorGenerationMode.ForceNoMotion;
            renderer.allowOcclusionWhenDynamic = false;
            return go;
        }

        private static MeshRenderer CreateRenderer(string name, Transform parent, Mesh mesh, Material material)
        {
            GameObject go = new GameObject(name);
            go.transform.SetParent(parent, false);
            MeshFilter filter = go.AddComponent<MeshFilter>();
            filter.sharedMesh = mesh;
            MeshRenderer renderer = go.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.sortingOrder = OrbitalSortingOrder;
            renderer.shadowCastingMode = ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            renderer.lightProbeUsage = LightProbeUsage.Off;
            renderer.reflectionProbeUsage = ReflectionProbeUsage.Off;
            renderer.motionVectorGenerationMode = MotionVectorGenerationMode.ForceNoMotion;
            renderer.allowOcclusionWhenDynamic = false;
            return renderer;
        }

        public void Dispose()
        {
            if (_disposed) { return; }
            _disposed = true;
            if (_root != null) { UnityEngine.Object.Destroy(_root); }
        }
    }
}
