using System;
using System.Collections.Generic;
using Starbase.Data.Configuration;
using UnityEngine;

namespace Starbase.Presentation.Views
{
    /// <summary>
    /// Art-directed coastal spaceport: pearl hangar, golden-hour sea and autonomous recovery barge.
    /// It is a single construction-time batched diorama; clouds are its only moving geometry.
    /// </summary>
    public sealed class CleanCoastArt : IDisposable
    {
        private readonly GameObject _root;
        private readonly GameObject _cloudRoot;
        private readonly List<Mesh> _meshes = new List<Mesh>();
        private readonly List<Renderer> _renderers = new List<Renderer>();
        private readonly float _vabFloor;
        private float _elapsed;

        public CleanCoastArt(Transform parent, PresentationRules rules, StageMaterials materials)
        {
            if (parent == null) { throw new ArgumentNullException(nameof(parent)); }
            if (rules == null) { throw new ArgumentNullException(nameof(rules)); }
            if (materials == null) { throw new ArgumentNullException(nameof(materials)); }
            _root = new GameObject("CleanCoastDiorama");
            _root.transform.SetParent(parent, false);
            _root.transform.localPosition = Vector3.zero; _root.transform.localRotation = Quaternion.identity; _root.transform.localScale = Vector3.one;
            _cloudRoot = new GameObject("TradeWindClouds");
            _cloudRoot.transform.SetParent(_root.transform, false);
            Vector3 vab = World(rules.Layout.Vab);
            Vector3 pad = World(rules.Layout.Pad);
            Vector3 recovery = World(rules.Layout.Recovery);
            _vabFloor = (float)vab.y + 0.07f;
            BuildSky(materials);
            BuildClouds(materials);
            BuildCoast(materials, vab, pad, recovery);
            BuildHangar(materials, vab);
            BuildLaunchSite(materials, pad);
            BuildDroneShip(materials, recovery);
            CommitArtBatches(materials);
        }

        public GameObject Root { get { return _root; } }
        public int RendererCount { get { return _renderers.Count; } }
        public int PaintedTriangleCount { get; private set; }
        public Vector3 CloudOffset { get { return _cloudRoot.transform.localPosition; } }

        public void Tick(float deltaTime)
        {
            if (_root == null || deltaTime <= 0f) { return; }
            _elapsed += Mathf.Min(deltaTime, 0.1f);
            // Two incommensurate, very slow waves keep the sky alive without distracting from telemetry.
            float x = 0.15f * Mathf.Sin(_elapsed * 0.19f) + 0.035f * Mathf.Sin(_elapsed * 0.41f + 1.3f);
            float y = 0.026f * Mathf.Sin(_elapsed * 0.27f + 0.6f);
            _cloudRoot.transform.localPosition = new Vector3(x, y, 0f);
        }

        public void Dispose()
        {
            if (_root != null) { UnityEngine.Object.Destroy(_root); }
            for (int i = 0; i < _meshes.Count; i++) { if (_meshes[i] != null) { UnityEngine.Object.Destroy(_meshes[i]); } }
            _meshes.Clear(); _renderers.Clear();
        }

        private static Vector3 World(PresentationPointConfig p) { return new Vector3((float)p.X, (float)p.Y, (float)p.Z); }

        private static Color Ink(string hex, float alpha)
        {
            Color c = StageMaterials.ParseColor(hex, "clean-coast paint").linear;
            c.a = alpha;
            return c;
        }

        private void BuildSky(StageMaterials materials)
        {
            var sky = new CleanMeshBatch(true);
            // Deep sea blue climbs into a pale aerated shelf, then breaks into warm horizon light.
            Color[] colors =
            {
                Ink("#0B6098", 1f), Ink("#1287C3", 1f), Ink("#1B9CD4", 1f), Ink("#3AB9E6", 1f), Ink("#79D2F1", 1f),
                Ink("#C8ECFA", 1f), Ink("#FFF1D5", 1f), Ink("#E2F4FF", 1f), Ink("#A8DEFF", 1f), Ink("#63C4F8", 1f), Ink("#3FA9F5", 1f), Ink("#258FDC", 1f)
            };
            float[] rows = { -2.4f, -0.8f, 0.02f, 0.19f, 0.37f, 0.48f, 0.555f, 0.675f, 1.02f, 1.55f, 2.35f, 9f };
            for (int i = 0; i < rows.Length - 1; i++) { sky.GradientRect(-7f, 7f, rows[i], rows[i + 1], 4.4f, colors[i], colors[i + 1]); }
            Commit(sky, "PaintedSky", materials.SkyPaint);
        }

        private void Cloud(CleanMeshBatch sky, float x, float y, float width, float height, float density)
        {
            float h = height;
            // Wide soft foundation, then warm-white cumulus lobes piled toward the sunlit crown.
            // The cloud bank sits just behind the diorama's skyline (z .70..62), not in the distant
            // sky plane: the tilted orthographic camera then lets the silhouette clear the top HUD.
            Color white = Ink("#FFFFFF", 0.99f * density);
            Color whiteEdge = Ink("#FFFFFF", 0f);
            Color cool = Ink("#CDE7FF", 0.88f * density);
            sky.SoftDisc(new Vector2(x - width * 0.22f, y - h * 0.12f), new Vector2(width * 0.47f, h * 0.43f), 0.700f, cool, whiteEdge);
            sky.SoftDisc(new Vector2(x + width * 0.16f, y - h * 0.10f), new Vector2(width * 0.50f, h * 0.42f), 0.690f, cool, whiteEdge);
            sky.SoftDisc(new Vector2(x - width * 0.27f, y + h * 0.04f), new Vector2(width * 0.25f, h * 0.38f), 0.682f, white, whiteEdge);
            sky.SoftDisc(new Vector2(x - width * 0.04f, y + h * 0.19f), new Vector2(width * 0.29f, h * 0.54f), 0.674f, white, whiteEdge);
            sky.SoftDisc(new Vector2(x + width * 0.23f, y + h * 0.09f), new Vector2(width * 0.25f, h * 0.43f), 0.664f, white, whiteEdge);
            sky.SoftDisc(new Vector2(x + width * 0.38f, y - h * 0.05f), new Vector2(width * 0.15f, h * 0.27f), 0.654f, white, whiteEdge);
            sky.SoftDisc(new Vector2(x + width * 0.02f, y + h * 0.29f), new Vector2(width * 0.17f, h * 0.30f), 0.645f, Ink("#FFFDF4", 0.96f * density), whiteEdge);
        }

        private void BuildClouds(StageMaterials materials)
        {
            var clouds = new CleanMeshBatch(true);
            Cloud(clouds, -2.97f, 1.29f, 1.04f, 0.35f, 0.94f);
            Cloud(clouds, 2.74f, 1.29f, 1.12f, 0.35f, 0.96f);
            Cloud(clouds, -0.46f, 1.34f, 0.82f, 0.285f, 0.90f);
            Cloud(clouds, 1.50f, 1.37f, 0.96f, 0.31f, 0.93f);
            Commit(clouds, "WindPaintedClouds", materials.CloudPaint, _cloudRoot.transform);
        }

        private void BuildCoast(StageMaterials materials, Vector3 vab, Vector3 pad, Vector3 recovery)
        {
            var soft = Batch(materials, materials.LuminousPaint);
            // Shallow turquoise fringe around the sandbar; only the rim survives depth against the shore.
            soft.SoftDisc(new Vector2(-3.37f, -0.07f), new Vector2(1.05f, 0.37f), 2.10f, Ink("#BDF4FF", 0.48f), Ink("#A0EEFF", 0f));
            soft.SoftDisc(new Vector2(-3.37f, -0.08f), new Vector2(0.90f, 0.30f), 2.04f, Ink("#FFFFFF", 0.60f), Ink("#FFFFFF", 0f));

            // Sea glints: broad soft golden reflections then tiny high-key ripples.
            soft.SoftDisc(new Vector2(2.86f, 0.37f), new Vector2(0.82f, 0.032f), 2.32f, Ink("#FFF2CC", 0.48f), Ink("#FFE4A8", 0f));
            soft.SoftDisc(new Vector2(3.15f, 0.29f), new Vector2(0.63f, 0.025f), 2.28f, Ink("#FFF7DE", 0.45f), Ink("#FFF7DE", 0f));
            soft.SoftDisc(new Vector2(1.38f, 0.43f), new Vector2(0.44f, 0.026f), 2.20f, Ink("#D5F3FF", 0.40f), Ink("#D5F3FF", 0f));
            soft.SoftDisc(new Vector2(3.49f, 0.495f), new Vector2(0.43f, 0.021f), 2.16f, Ink("#FFFFFF", 0.48f), Ink("#FFFFFF", 0f));
            soft.SoftDisc(new Vector2(1.52f, 0.105f), new Vector2(0.38f, 0.025f), 2.10f, Ink("#B2ECFA", 0.45f), Ink("#B2ECFA", 0f));
            soft.SoftDisc(new Vector2(3.66f, 0.14f), new Vector2(0.31f, 0.022f), 2.08f, Ink("#D8F6FF", 0.42f), Ink("#D8F6FF", 0f));
            soft.SoftDisc(new Vector2(1.25f, 0.30f), new Vector2(0.15f, 0.014f), 2.02f, Ink("#FFFFFF", 0.55f), Ink("#FFFFFF", 0f));
            soft.SoftDisc(new Vector2(3.82f, 0.37f), new Vector2(0.22f, 0.014f), 2.00f, Ink("#FFFFFF", 0.55f), Ink("#FFFFFF", 0f));
            soft.SoftDisc(new Vector2(2.07f, 0.50f), new Vector2(0.28f, 0.013f), 1.99f, Ink("#F1FBFF", 0.60f), Ink("#F1FBFF", 0f));
            soft.SoftDisc(new Vector2(3.42f, 0.065f), new Vector2(0.26f, 0.017f), 1.98f, Ink("#B9F2FF", 0.5f), Ink("#B9F2FF", 0f));
            soft.SoftDisc(new Vector2(1.18f, 0.22f), new Vector2(0.18f, 0.011f), 1.96f, Ink("#FFFFFF", 0.52f), Ink("#FFFFFF", 0f));
            soft.SoftDisc(new Vector2(2.63f, 0.048f), new Vector2(0.38f, 0.014f), 1.94f, Ink("#D8F8FF", 0.42f), Ink("#D8F8FF", 0f));
            // Painted sun: a pale-gold disc and two feathered warm halos tucked into the upper-right sky.
            soft.SoftDisc(new Vector2(3.02f, 1.31f), new Vector2(0.42f, 0.42f), 3.12f, Ink("#FFF3B8", 0.36f), Ink("#FFF3B8", 0f));
            soft.SoftDisc(new Vector2(3.02f, 1.31f), new Vector2(0.235f, 0.235f), 3.10f, Ink("#FFF7C8", 0.82f), Ink("#FFEFB0", 0.20f));
            soft.SoftDisc(new Vector2(3.02f, 1.31f), new Vector2(0.145f, 0.145f), 3.08f, Ink("#FFFDEB", 1f), Ink("#FFF4C8", 0.95f));

            // Sandbar, shaded first with a broad warm mantle.
            var land = Batch(materials, materials.Land);
            land.RoundedRect(new Vector3(-3.39f, -0.075f, 0.23f), 1.42f, 0.53f, 0.62f, 0.245f);
            var landLight = Batch(materials, materials.Hull);
            landLight.RoundedRect(new Vector3(-3.48f, -0.012f, 0.15f), 1.10f, 0.34f, 0.16f, 0.16f);
            // Two small coastal pools and their bright lip catch the sunset.
            var aqua = Batch(materials, materials.Water);
            aqua.RoundedRect(new Vector3(-3.72f, -0.07f, 0.02f), 0.27f, 0.095f, 0.05f, 0.045f);
            soft.SoftDisc(new Vector2(-3.72f, -0.066f), new Vector2(0.105f, 0.026f), -0.025f, Ink("#E8FBFF", 0.68f), Ink("#E8FBFF", 0f));

            // Main coastal apron: a thick pearl-blue slab with an inlaid lip and deep slate undercut.
            var slate = Batch(materials, materials.DarkSteel);
            slate.RoundedRect(new Vector3(-0.79f, -0.188f, 0.17f), 4.10f, 0.165f, 0.74f, 0.07f);
            var stone = Batch(materials, materials.Concrete);
            stone.RoundedRect(new Vector3(-0.79f, -0.055f, 0.18f), 4.24f, 0.39f, 0.74f, 0.155f);
            var pearl = Batch(materials, materials.Hull);
            pearl.RoundedRect(new Vector3(-0.79f, 0.077f, 0.14f), 4.035f, 0.125f, 0.64f, 0.060f);
            var metal = Batch(materials, materials.Titanium);
            metal.RoundedRect(new Vector3(-0.79f, -0.115f, 0.03f), 4.02f, 0.034f, 0.20f, 0.017f);
            // Apron expansion joints in cool grey; they also give the large surface a human scale.
            for (int i = 0; i < 8; i++)
            {
                float x = -2.68f + i * 0.49f;
                metal.RoundedRect(new Vector3(x, 0.012f, -0.07f), 0.022f, 0.178f, 0.035f, 0.010f);
            }
            // Warm safety-striped approach towards the pad.
            var orange = Batch(materials, materials.Orange);
            orange.RoundedRect(new Vector3(-0.37f, 0.099f, -0.05f), 0.26f, 0.027f, 0.035f, 0.012f);
            orange.RoundedRect(new Vector3(-0.57f, 0.099f, -0.05f), 0.07f, 0.027f, 0.035f, 0.012f);
            orange.RoundedRect(new Vector3(-0.76f, 0.099f, -0.05f), 0.07f, 0.027f, 0.035f, 0.012f);
            // A slate navigation line connects hangar to launch mount.
            slate.RoundedRect(new Vector3(-0.28f, 0.086f, -0.04f), 0.27f, 0.014f, 0.03f, 0.006f);
        }

        private void BuildHangar(StageMaterials materials, Vector3 vab)
        {
            float x = vab.x - 0.055f;
            var slate = Batch(materials, materials.DarkSteel);
            var pearl = Batch(materials, materials.Hull);
            var steel = Batch(materials, materials.Titanium);
            var blue = Batch(materials, materials.Water);
            var orange = Batch(materials, materials.Orange);
            var soft = Batch(materials, materials.LuminousPaint);

            // Deep-blue outer shadow gives the white assembly building a rounded, cast form.
            slate.RoundedRect(new Vector3(x + 0.035f, 0.845f, 0.145f), 1.86f, 1.255f, 0.50f, 0.185f);
            // Annex: a smaller steel service wing peeks out on the coast side.
            steel.RoundedRect(new Vector3(x - 0.815f, 0.684f, 0.125f), 0.43f, 0.87f, 0.44f, 0.12f);
            pearl.RoundedRect(new Vector3(x - 0.83f, 0.81f, 0.085f), 0.265f, 0.38f, 0.10f, 0.075f);
            // Main clean-room hall.
            pearl.RoundedRect(new Vector3(x, 0.872f, 0.065f), 1.76f, 1.205f, 0.60f, 0.17f);
            // Soft-cool lower cladding and roof cap.
            steel.RoundedRect(new Vector3(x, 0.385f, 0.02f), 1.72f, 0.225f, 0.22f, 0.08f);
            slate.RoundedRect(new Vector3(x + 0.005f, 1.477f, 0.045f), 1.86f, 0.112f, 0.48f, 0.050f);
            blue.RoundedRect(new Vector3(x + 0.495f, 1.542f, 0.08f), 0.50f, 0.040f, 0.28f, 0.018f);
            // A sculpted roof-top chiller stays low under the telemetry band.
            steel.RoundedRect(new Vector3(x - 0.465f, 1.585f, 0.12f), 0.36f, 0.15f, 0.32f, 0.062f);
            slate.RoundedRect(new Vector3(x - 0.465f, 1.65f, 0.105f), 0.25f, 0.034f, 0.21f, 0.015f);

            // High-bay portal: navy frame, luminous azure glass, restrained reflections.
            slate.RoundedRect(new Vector3(x - 0.02f, 0.803f, -0.255f), 0.79f, 0.91f, 0.09f, 0.09f);
            blue.RoundedRect(new Vector3(x - 0.02f, 0.803f, -0.300f), 0.69f, 0.815f, 0.06f, 0.075f);
            // Bay depth: a darker sill, vertical work-light glints and diagonal reflections.
            slate.RoundedRect(new Vector3(x - 0.02f, 0.433f, -0.328f), 0.60f, 0.035f, 0.018f, 0.014f);
            soft.Cube(new Vector3(x - 0.225f, 0.845f, -0.338f), new Vector3(0.020f, 0.515f, 0.008f), Ink("#BDEBFF", 0.42f), -13f);
            soft.Cube(new Vector3(x - 0.172f, 0.86f, -0.339f), new Vector3(0.010f, 0.39f, 0.008f), Ink("#E7F8FF", 0.33f), -13f);
            soft.Cube(new Vector3(x + 0.195f, 0.92f, -0.340f), new Vector3(0.014f, 0.47f, 0.008f), Ink("#D7F4FF", 0.27f), -13f);
            // Warm coral canopy over the bay is the primary architectural accent.
            orange.RoundedRect(new Vector3(x - 0.02f, 1.287f, -0.31f), 0.94f, 0.086f, 0.105f, 0.040f);
            // Pearl fascia stripes frame the portal without noise.
            steel.RoundedRect(new Vector3(x - 0.52f, 0.69f, -0.247f), 0.074f, 0.56f, 0.045f, 0.032f);
            steel.RoundedRect(new Vector3(x + 0.48f, 0.69f, -0.247f), 0.074f, 0.56f, 0.045f, 0.032f);
            // Small orange wayfinding slash and blue panel on the right annex.
            orange.RoundedRect(new Vector3(x + 0.47f, 1.17f, -0.255f), 0.15f, 0.044f, 0.04f, 0.018f);
            blue.RoundedRect(new Vector3(x + 0.47f, 1.095f, -0.25f), 0.24f, 0.074f, 0.04f, 0.025f);

            // Amber work lights on both sides of bay plus soft bloom on the facade.
            float lx = x - 0.475f; float rx = x + 0.445f;
            soft.SoftDisc(new Vector2(lx, 0.95f), new Vector2(0.083f, 0.083f), -0.34f, Ink("#FFE2A0", 0.72f), Ink("#FFE2A0", 0f));
            soft.SoftDisc(new Vector2(rx, 0.95f), new Vector2(0.083f, 0.083f), -0.34f, Ink("#FFE2A0", 0.72f), Ink("#FFE2A0", 0f));
            var warm = Batch(materials, materials.LuminousPaint);
            warm.RoundedRect(new Vector3(lx, 0.95f, -0.343f), 0.030f, 0.134f, 0.012f, 0.014f, Ink("#FFE6A8", 1f));
            warm.RoundedRect(new Vector3(rx, 0.95f, -0.343f), 0.030f, 0.134f, 0.012f, 0.014f, Ink("#FFE6A8", 1f));
            // Glassy blue highlights on the projecting roof edge.
            soft.RoundedRect(new Vector3(x + 0.50f, 1.541f, 0.018f), 0.385f, 0.017f, 0.05f, 0.008f, Ink("#AEE7FF", 0.80f));
        }

        private void BuildLaunchSite(StageMaterials materials, Vector3 pad)
        {
            float px = pad.x;
            var slate = Batch(materials, materials.DarkSteel);
            var steel = Batch(materials, materials.Titanium);
            var pearl = Batch(materials, materials.Hull);
            var orange = Batch(materials, materials.Orange);
            var blue = Batch(materials, materials.Water);
            var soft = Batch(materials, materials.LuminousPaint);

            // Raised launch table with layered navy skirt, bright machine collar and warm flame slot.
            slate.RoundedRect(new Vector3(px, 0.219f, -0.07f), 0.89f, 0.145f, 0.36f, 0.062f);
            steel.RoundedRect(new Vector3(px, 0.248f, -0.10f), 0.72f, 0.070f, 0.28f, 0.032f);
            slate.RoundedRect(new Vector3(px, 0.298f, -0.115f), 0.51f, 0.092f, 0.245f, 0.040f);
            orange.RoundedRect(new Vector3(px, 0.270f, -0.165f), 0.33f, 0.021f, 0.035f, 0.010f);
            // Hold-down shoes read as deliberate mechanical chevrons flanking the engine seat.
            orange.RoundedRect(new Vector3(px - 0.225f, 0.252f, -0.155f), 0.095f, 0.040f, 0.075f, 0.018f);
            orange.RoundedRect(new Vector3(px + 0.225f, 0.252f, -0.155f), 0.095f, 0.040f, 0.075f, 0.018f);
            soft.RoundedRect(new Vector3(px, 0.297f, -0.149f), 0.20f, 0.016f, 0.02f, 0.007f, Ink("#FFE0A1", 0.78f));

            // A slender service gantry in deep harbor blue, with pale cross-members and coral couplers.
            float mx = px + 0.575f;
            slate.RoundedRect(new Vector3(mx + 0.045f, 1.04f, 0.075f), 0.072f, 1.70f, 0.235f, 0.034f);
            slate.RoundedRect(new Vector3(mx - 0.038f, 1.04f, 0.08f), 0.050f, 1.63f, 0.215f, 0.024f);
            steel.RoundedRect(new Vector3(mx + 0.004f, 0.315f, 0.06f), 0.185f, 0.16f, 0.26f, 0.060f);
            // Lattice cross-bracing: the contrast is bright but never busier than the airframe.
            float[] braceY = { 0.47f, 0.67f, 0.87f, 1.07f, 1.27f, 1.47f, 1.67f, 1.83f };
            for (int i = 0; i < braceY.Length; i++)
            {
                float dir = (i & 1) == 0 ? 1f : -1f;
                float span = i == braceY.Length - 1 ? 0.095f : 0.145f;
                steel.Cube(new Vector3(mx + 0.004f, braceY[i], 0.004f), new Vector3(span, 0.022f, 0.082f), null, dir * (i == braceY.Length - 1 ? 0f : 27f));
            }
            // Gantry lamps are small luminous insets, not neon outlines.
            for (int i = 0; i < 4; i++)
            {
                float y = 0.55f + i * 0.37f;
                soft.RoundedRect(new Vector3(mx + 0.045f, y, -0.048f), 0.024f, 0.060f, 0.02f, 0.011f, Ink("#FFE4A6", 0.94f));
            }
            // Upper and mid service arms reach toward the vehicle.
            steel.RoundedRect(new Vector3(px + 0.305f, 1.327f, -0.015f), 0.43f, 0.060f, 0.18f, 0.028f);
            orange.RoundedRect(new Vector3(px + 0.112f, 1.327f, -0.04f), 0.112f, 0.064f, 0.12f, 0.026f);
            steel.RoundedRect(new Vector3(px + 0.33f, 0.916f, -0.02f), 0.36f, 0.049f, 0.16f, 0.022f);
            orange.RoundedRect(new Vector3(px + 0.166f, 0.916f, -0.041f), 0.092f, 0.054f, 0.115f, 0.024f);
            blue.RoundedRect(new Vector3(px + 0.50f, 1.105f, -0.042f), 0.14f, 0.060f, 0.10f, 0.026f);
            // Gantry crown: slate cap, coral collar, amber beacon with a soft star.
            slate.RoundedRect(new Vector3(mx + 0.004f, 1.886f, 0.055f), 0.16f, 0.072f, 0.21f, 0.034f);
            orange.RoundedRect(new Vector3(mx + 0.004f, 1.76f, 0.015f), 0.126f, 0.064f, 0.16f, 0.027f);
            steel.RoundedRect(new Vector3(mx - 0.015f, 1.943f, 0.055f), 0.035f, 0.082f, 0.065f, 0.016f);
            soft.SoftDisc(new Vector2(mx - 0.015f, 1.981f), new Vector2(0.085f, 0.085f), -0.015f, Ink("#FFE2A0", 0.62f), Ink("#FFE2A0", 0f));
            soft.RoundedRect(new Vector3(mx - 0.015f, 1.981f, -0.04f), 0.044f, 0.042f, 0.024f, 0.019f, Ink("#FFD278", 1f));

            // Two pressure-fed cryogenic dewars. Pearl shells, machined collars, coral band on the large tank.
            TankDewar(materials, new Vector3(px - 0.465f, 0.465f, -0.005f), 0.098f, 0.255f, true);
            TankDewar(materials, new Vector3(px + 0.955f, 0.475f, 0.045f), 0.084f, 0.270f, false);
            // A clean insulated feed line hugs the deck and rises inside the tower footprint.
            steel.RoundedRect(new Vector3(px - 0.135f, 0.225f, -0.005f), 0.205f, 0.033f, 0.16f, 0.015f);
            blue.RoundedRect(new Vector3(px - 0.30f, 0.203f, 0.03f), 0.035f, 0.06f, 0.16f, 0.016f);
        }

        private void TankDewar(StageMaterials materials, Vector3 at, float radius, float halfHeight, bool warmBand)
        {
            var pearl = Batch(materials, materials.Hull);
            var steel = Batch(materials, materials.Titanium);
            var slate = Batch(materials, materials.DarkSteel);
            var orange = Batch(materials, materials.Orange);
            slate.Ellipsoid(new Vector3(at.x + 0.018f, at.y - halfHeight + 0.045f, at.z + 0.085f), new Vector3(radius * 1.08f, 0.060f, radius * 1.02f), null, 0f);
            pearl.Append(CleanMeshes.Tank, at, new Vector3(radius * 2f, halfHeight, radius * 2f));
            steel.RoundedRect(new Vector3(at.x, at.y - halfHeight * 0.32f, at.z - radius * 0.83f), radius * 1.68f, 0.030f, 0.068f, 0.014f);
            if (warmBand)
            {
                orange.RoundedRect(new Vector3(at.x, at.y + halfHeight * 0.20f, at.z - radius * 0.86f), radius * 1.67f, 0.037f, 0.058f, 0.013f);
            }
            steel.RoundedRect(new Vector3(at.x, at.y + halfHeight * 0.61f, at.z - radius * 0.71f), radius * 0.73f, 0.025f, 0.07f, 0.012f);
            slate.RoundedRect(new Vector3(at.x, at.y + halfHeight * 0.90f, at.z + 0.07f), radius * 0.62f, 0.066f, 0.15f, 0.025f);
        }

        private void BuildDroneShip(StageMaterials materials, Vector3 recovery)
        {
            float rx = recovery.x;
            var slate = Batch(materials, materials.DarkSteel);
            var steel = Batch(materials, materials.Titanium);
            var pearl = Batch(materials, materials.Hull);
            var orange = Batch(materials, materials.Orange);
            var blue = Batch(materials, materials.Water);
            var soft = Batch(materials, materials.LuminousPaint);

            // Deep-slate autonomous barge: generous white bumper rim around a recessed landing deck.
            // Every top layer sits nearer the camera than the one below it, so its silhouette stays legible.
            slate.RoundedRect(new Vector3(rx, 0.006f, 0.33f), 1.82f, 0.205f, 0.48f, 0.096f);
            blue.RoundedRect(new Vector3(rx, 0.069f, 0.305f), 1.78f, 0.050f, 0.50f, 0.024f);
            pearl.RoundedRect(new Vector3(rx, 0.140f, 0.22f), 1.78f, 0.143f, 0.42f, 0.0715f);
            slate.RoundedRect(new Vector3(rx, 0.140f, -0.021f), 1.703f, 0.101f, 0.050f, 0.048f);
            // Four warm bevel lamps and two slim blue alignment bars on the white rim.
            orange.RoundedRect(new Vector3(rx - 0.792f, 0.140f, -0.014f), 0.024f, 0.034f, 0.020f, 0.011f);
            orange.RoundedRect(new Vector3(rx + 0.792f, 0.140f, -0.014f), 0.024f, 0.034f, 0.020f, 0.011f);
            blue.RoundedRect(new Vector3(rx - 0.705f, 0.188f, -0.014f), 0.110f, 0.012f, 0.020f, 0.006f);
            blue.RoundedRect(new Vector3(rx + 0.705f, 0.188f, -0.014f), 0.110f, 0.012f, 0.020f, 0.006f);
            blue.RoundedRect(new Vector3(rx - 0.705f, 0.093f, -0.014f), 0.110f, 0.012f, 0.020f, 0.006f);
            blue.RoundedRect(new Vector3(rx + 0.705f, 0.093f, -0.014f), 0.110f, 0.012f, 0.020f, 0.006f);
            // Recessed side vents on the dark hull, read as machinery not ornament.
            for (int i = 0; i < 5; i++)
            {
                steel.RoundedRect(new Vector3(rx - 0.54f + i * 0.27f, 0.027f, 0.079f), 0.108f, 0.019f, 0.04f, 0.008f);
            }
            // Painted ASDS target, well in front of the slate deck: ivory outer disc, sun-yellow ring,
            // navy bullseye and a crisp pale X. Layers are unlit so the heraldry never picks up shading.
            float cx = rx; float cy = 0.140f; float mz = -0.060f;
            PaintDisc(soft, cx, cy, 0.108f, mz, "#FFFFFF", 36);
            PaintDisc(soft, cx, cy, 0.088f, mz - 0.003f, "#FFD05A", 36);
            PaintDisc(soft, cx, cy, 0.066f, mz - 0.006f, "#173D5B", 36);
            PaintDisc(soft, cx, cy, 0.058f, mz - 0.009f, "#FFF8E6", 36);
            PaintDisc(soft, cx, cy, 0.050f, mz - 0.011f, "#FFD05A", 36);
            Color xInk = Ink("#173D5B", 1f);
            soft.Cube(new Vector3(cx, cy, mz - 0.017f), new Vector3(0.017f, 0.128f, 0.012f), xInk, 45f);
            soft.Cube(new Vector3(cx, cy, mz - 0.020f), new Vector3(0.017f, 0.128f, 0.012f), xInk, -45f);
            PaintDisc(soft, cx, cy, 0.014f, mz - 0.024f, "#FFFFFF", 24);
            // Warm deck-edge lights cast a tiny atmospheric bloom. No hard neon strokes.
            soft.SoftDisc(new Vector2(rx - 0.792f, 0.140f), new Vector2(0.044f, 0.044f), -0.044f, Ink("#FFE1A0", 0.52f), Ink("#FFE1A0", 0f));
            soft.SoftDisc(new Vector2(rx + 0.792f, 0.140f), new Vector2(0.044f, 0.044f), -0.044f, Ink("#FFE1A0", 0.52f), Ink("#FFE1A0", 0f));
            // Waterline wake fragments: feathered ribbons hugging the hull.
            soft.SoftDisc(new Vector2(rx - 0.72f, 0.043f), new Vector2(0.34f, 0.022f), 2.02f, Ink("#D7F6FF", 0.65f), Ink("#D7F6FF", 0f));
            soft.SoftDisc(new Vector2(rx + 0.70f, 0.040f), new Vector2(0.39f, 0.024f), 2.03f, Ink("#D7F6FF", 0.62f), Ink("#D7F6FF", 0f));
            soft.SoftDisc(new Vector2(rx - 0.32f, 0.022f), new Vector2(0.54f, 0.018f), 2.00f, Ink("#F0FCFF", 0.46f), Ink("#F0FCFF", 0f));
            soft.SoftDisc(new Vector2(rx + 0.36f, 0.016f), new Vector2(0.48f, 0.019f), 1.98f, Ink("#F0FCFF", 0.40f), Ink("#F0FCFF", 0f));
        }

        private static void PaintDisc(CleanMeshBatch batch, float x, float y, float radius, float z, string hex, int segments)
        {
            Color ink = Ink(hex, 1f);
            batch.SoftDisc(new Vector2(x, y), new Vector2(radius, radius), z, ink, ink, 0f, segments);
        }

        private CleanMeshBatch Batch(StageMaterials materials, Material key)
        {
            CleanMeshBatch batch;
            if (_batches.TryGetValue(key, out batch)) { return batch; }
            bool paint = ReferenceEquals(key, materials.LuminousPaint) || ReferenceEquals(key, materials.CloudPaint) || ReferenceEquals(key, materials.SkyPaint);
            batch = new CleanMeshBatch(paint);
            _batches.Add(key, batch);
            return batch;
        }

        private readonly Dictionary<Material, CleanMeshBatch> _batches = new Dictionary<Material, CleanMeshBatch>();

        private void Commit(CleanMeshBatch batch, string name, Material material, Transform parent = null)
        {
            MeshRenderer renderer = batch.Commit(parent ?? _root.transform, name, material);
            _meshes.Add(renderer.GetComponent<MeshFilter>().sharedMesh);
            _renderers.Add(renderer);
            if (batch != null && material != null && material.shader != null && material.shader.name == "Starbase/CleanGlow") { PaintedTriangleCount += batch.TriangleCount; }
        }

        public void CommitArtBatches(StageMaterials materials)
        {
            List<KeyValuePair<Material, CleanMeshBatch>> pending = new List<KeyValuePair<Material, CleanMeshBatch>>(_batches);
            for (int i = 0; i < pending.Count; i++)
            {
                if (pending[i].Key == materials.SkyPaint || pending[i].Key == materials.CloudPaint) { continue; }
                string name = "Batched_" + pending[i].Key.name;
                Commit(pending[i].Value, name, pending[i].Key);
            }
            _batches.Clear();
        }
    }
}
