using System;
using Starbase.Data.Configuration;
using UnityEngine;
using UnityEngine.Rendering;

namespace Starbase.Presentation.Views
{
    /// <summary>
    /// Pooled, socket-free clean-sheet vehicle rig. Five generations share lathed propulsion
    /// meshes and a small set of baked batches; Apply only changes batch transforms and visibility.
    /// </summary>
    public sealed class RocketAssembler
    {
        private readonly PresentationAssemblerConfig _config;
        private readonly StageMaterials _materials;

        public RocketAssembler(PresentationAssemblerConfig config, StageMaterials materials)
        {
            _config = config ?? throw new ArgumentNullException(nameof(config));
            _materials = materials ?? throw new ArgumentNullException(nameof(materials));
        }

        public RocketRig Build(Transform root)
        {
            if (root == null) { throw new ArgumentNullException(nameof(root)); }
            var rig = new RocketRig(root);
            rig.Surfaces = new RocketSurface[8];
            rig.SurfaceNames = new[] { "StageHull", "StageAccent", "StageOrange", "StageSlate", "StageSteel", "StageAzure", "StageCeramic", "StageLamps" };
            Material[] keys = { _materials.Hull, _materials.Titanium, _materials.Orange, _materials.DarkSteel, _materials.Titanium, _materials.Water, _materials.Hull, _materials.AvionicsGlow };
            for (int i = 0; i < rig.Surfaces.Length; i++)
            {
                GameObject go = new GameObject(rig.SurfaceNames[i]);
                go.transform.SetParent(root, false);
                var surface = new RocketSurface { Batch = new CleanMeshBatch(false), Mesh = new Mesh { name = "Starbase." + rig.SurfaceNames[i] }, Renderer = go.AddComponent<MeshRenderer>() };
                surface.Renderer.sharedMaterial = keys[i];
                surface.Renderer.shadowCastingMode = ShadowCastingMode.Off;
                surface.Renderer.receiveShadows = false;
                surface.Renderer.lightProbeUsage = LightProbeUsage.Off;
                surface.Renderer.reflectionProbeUsage = ReflectionProbeUsage.Off;
                surface.Renderer.motionVectorGenerationMode = MotionVectorGenerationMode.ForceNoMotion;
                surface.Renderer.allowOcclusionWhenDynamic = false;
                surface.Mesh.MarkDynamic();
                go.AddComponent<MeshFilter>().sharedMesh = surface.Mesh;
                rig.Surfaces[i] = surface;
            }
            GameObject flame = new GameObject("EnginePlume");
            flame.transform.SetParent(root, false);
            rig.Flame = flame;
            rig.FlameMesh = CleanMeshes.FlameWarm;
            flame.AddComponent<MeshFilter>().sharedMesh = rig.FlameMesh;
            MeshRenderer main = flame.AddComponent<MeshRenderer>();
            main.sharedMaterial = _materials.PlumeWarm;
            main.shadowCastingMode = ShadowCastingMode.Off; main.receiveShadows = false; main.lightProbeUsage = LightProbeUsage.Off;
            main.reflectionProbeUsage = ReflectionProbeUsage.Off; main.motionVectorGenerationMode = MotionVectorGenerationMode.ForceNoMotion;
            rig.OuterPlumeRenderer = main;
            var aux = new MeshRenderer[2];
            for (int i = 0; i < 2; i++)
            {
                GameObject go = new GameObject(i == 0 ? "PortBoosterPlume" : "StarboardBoosterPlume");
                go.transform.SetParent(root, false);
                go.AddComponent<MeshFilter>().sharedMesh = rig.FlameMesh;
                MeshRenderer r = go.AddComponent<MeshRenderer>();
                r.sharedMaterial = _materials.PlumeWarm;
                r.shadowCastingMode = ShadowCastingMode.Off; r.receiveShadows = false; r.lightProbeUsage = LightProbeUsage.Off;
                r.reflectionProbeUsage = ReflectionProbeUsage.Off; r.motionVectorGenerationMode = MotionVectorGenerationMode.ForceNoMotion;
                r.enabled = false; go.SetActive(false);
                aux[i] = r;
            }
            rig.AuxiliaryPlumes = aux;
            rig.ThrustRenderers = new[] { main, aux[0], aux[1] };
            rig.Flame.transform.localScale = Vector3.one;
            rig.ResetCache();
            return rig;
        }

        /// <summary>Applies generation, upgrade thresholds and crew rating to existing batches only.</summary>
        public void Apply(PooledVehicleView view, int tier, double engineLevel, double tankLevel, double fairingLevel,
            double aerodynamicsLevel, double avionicsLevel, bool crewed = false)
        {
            RocketRig rig = view.Rig;
            if (rig == null || rig.Surfaces == null) { return; }
            tier = Math.Max(1, Math.Min(5, tier));
            int engine = engineLevel >= _config.TripleEngineLevel ? 3 : engineLevel >= _config.TwinEngineLevel ? 2 : 1;
            bool boosters = tier == 3 || (tier == 2 && engineLevel >= _config.SideBoostersLevel);
            double tankStretch = Math.Min(_config.MaxTankStretch, 1.0 + _config.TankStretchPerLevel * Math.Max(0.0, tankLevel - 1.0));
            int fairingBand = fairingLevel >= _config.HeavyFairingLevel ? 2 : fairingLevel >= _config.CommercialFairingLevel ? 1 : 0;
            bool fins = tier >= 4 || aerodynamicsLevel >= _config.GridFinsLevel;
            bool titaniumFins = aerodynamicsLevel >= _config.TitaniumGridFinsLevel;
            bool antenna = avionicsLevel >= _config.AntennaLevel;
            bool sensor = avionicsLevel >= _config.SensorRingLevel;
            int fairingStretchLevel = Math.Max(0, (int)Math.Floor(fairingLevel - 1.0));
            double fairingStretch = Math.Min(_config.MaxFairingStretch, 1.0 + _config.FairingStretchPerLevel * fairingStretchLevel);
            if (rig.Matches(tier, engine, boosters, tankStretch, fairingBand, fairingStretch, fins, titaniumFins, antenna, sensor, crewed)) { return; }
            rig.Store(tier, engine, boosters, tankStretch, fairingBand, fairingStretch, fins, titaniumFins, antenna, sensor, crewed);
            rig.CrewedActive = crewed;

            float width = (float)_config.HullWidthForTier(tier);
            float height = (float)_config.HullHeightForTier(tier);
            float diameter = width / 0.38f;
            float radius = width * 0.5f;
            float bottom = 0.305f;
            float tankHalf = 0.60f * (float)tankStretch * height;
            float tankCenter = bottom + tankHalf;
            float top = bottom + tankHalf * 2f;
            Material hullMaterial = tier == 1 ? _materials.Orange : tier == 2 || tier == 3 ? _materials.Hull : tier == 4 ? _materials.Titanium : _materials.Water;

            for (int i = 0; i < rig.Surfaces.Length; i++) { rig.Surfaces[i].Batch.Clear(); }
            // Slots: 0 white hull/pearl, 1 titanium/machined steel, 2 coral, 3 deep slate, 4 steel alias, 5 azure, 6 ceramic, 7 luminous ports.
            CleanMeshBatch pearl = rig.Surfaces[0].Batch;
            CleanMeshBatch steel = rig.Surfaces[1].Batch;
            CleanMeshBatch orange = rig.Surfaces[2].Batch;
            CleanMeshBatch slate = rig.Surfaces[3].Batch;
            CleanMeshBatch azure = rig.Surfaces[5].Batch;
            CleanMeshBatch ceramic = rig.Surfaces[6].Batch;
            CleanMeshBatch lamps = rig.Surfaces[7].Batch;
            CleanMeshBatch hull = tier == 1 ? orange : tier == 2 || tier == 3 ? pearl : tier == 4 ? steel : azure;
            rig.Surfaces[0].Renderer.sharedMaterial = _materials.Hull;
            rig.Surfaces[1].Renderer.sharedMaterial = _materials.Titanium;
            rig.Surfaces[2].Renderer.sharedMaterial = _materials.Orange;
            rig.Surfaces[3].Renderer.sharedMaterial = _materials.DarkSteel;
            rig.Surfaces[5].Renderer.sharedMaterial = _materials.Water;
            rig.Surfaces[6].Renderer.sharedMaterial = _materials.Hull;
            rig.Surfaces[7].Renderer.sharedMaterial = _materials.AvionicsGlow;
            // The titanium batch is intentionally bound to steel only when that surface is used;
            // each surface has one material, so no vertex colour can leak between tiers.
            rig.Surfaces[4].Renderer.sharedMaterial = _materials.Titanium;

            // Main propellant tank: lathed hemisphere shoulders, satin metal, a readable waist and crown.
            hull.Append(CleanMeshes.Tank, new Vector3(0f, tankCenter, 0f), new Vector3(width, tankHalf, width));
            slate.Cylinder(new Vector3(0f, bottom + 0.012f, 0f), radius * 0.865f, 0.054f);
            steel.Cylinder(new Vector3(0f, bottom + 0.056f, 0f), radius * 0.91f, 0.018f);
            float lowerBand = tankCenter - tankHalf * 0.49f;
            float upperBand = tankCenter + tankHalf * 0.57f;
            if (tier == 1)
            {
                pearl.Cylinder(new Vector3(0f, upperBand, 0f), radius * 1.012f, 0.036f);
                slate.Cylinder(new Vector3(0f, lowerBand, 0f), radius * 1.008f, 0.016f);
                pearl.Cylinder(new Vector3(0f, lowerBand - 0.060f, 0f), radius * 1.006f, 0.010f);
            }
            else if (tier == 2)
            {
                orange.Cylinder(new Vector3(0f, upperBand, 0f), radius * 1.012f, 0.029f);
                slate.Cylinder(new Vector3(0f, lowerBand, 0f), radius * 1.008f, 0.014f);
                azure.Cylinder(new Vector3(0f, lowerBand - 0.080f, 0f), radius * 1.006f, 0.018f);
            }
            else if (tier == 3)
            {
                orange.Cylinder(new Vector3(0f, upperBand, 0f), radius * 1.012f, 0.034f);
                slate.Cylinder(new Vector3(0f, lowerBand, 0f), radius * 1.008f, 0.022f);
                steel.Cylinder(new Vector3(0f, lowerBand - 0.085f, 0f), radius * 1.006f, 0.018f);
            }
            else if (tier == 4)
            {
                orange.Cylinder(new Vector3(0f, upperBand, 0f), radius * 1.011f, 0.031f);
                slate.Cylinder(new Vector3(0f, lowerBand, 0f), radius * 1.008f, 0.023f);
                azure.Cylinder(new Vector3(0f, lowerBand - 0.078f, 0f), radius * 1.006f, 0.012f);
            }
            else
            {
                pearl.Cylinder(new Vector3(0f, upperBand, 0f), radius * 1.012f, 0.036f);
                orange.Cylinder(new Vector3(0f, lowerBand, 0f), radius * 1.009f, 0.023f);
                pearl.Cylinder(new Vector3(0f, lowerBand - 0.082f, 0f), radius * 1.006f, 0.014f);
            }
            // A slim external raceway gives the large smooth cylinder a readable scale cue.
            slate.Cylinder(new Vector3(radius * 0.935f, tankCenter - tankHalf * 0.035f, -radius * 0.42f), 0.013f * diameter, tankHalf * 0.45f);
            steel.Cylinder(new Vector3(radius * 0.935f, tankCenter + tankHalf * 0.38f, -radius * 0.42f), 0.018f * diameter, 0.022f);

            // Engine bells: single, twin or triple, all sharing the same closed lathed profile.
            float bellSize = 0.25f * diameter;
            float bellHalf = 0.094f * Mathf.Sqrt(diameter);
            float bellTop = bottom - 0.001f;
            float bellCenter = bellTop - bellHalf;
            float lowestBell = bellTop - bellHalf * 2f;
            if (engine == 1)
            {
                slate.Append(CleanMeshes.Bell, new Vector3(0f, bellCenter, 0f), new Vector3(bellSize, bellHalf, bellSize));
                steel.Cylinder(new Vector3(0f, bellTop - 0.012f, 0f), bellSize * 0.255f, 0.024f);
            }
            else if (engine == 2)
            {
                for (int i = -1; i <= 1; i += 2)
                {
                    float x = i * radius * 0.49f;
                    slate.Append(CleanMeshes.Bell, new Vector3(x, bellCenter + 0.014f, 0f), new Vector3(bellSize * 0.69f, bellHalf * 0.94f, bellSize * 0.69f));
                    steel.Cylinder(new Vector3(x, bellTop - 0.008f, 0f), bellSize * 0.185f, 0.024f);
                }
                lowestBell = bellTop - bellHalf * 1.88f + 0.014f;
            }
            else
            {
                for (int i = -1; i <= 1; i++)
                {
                    float x = i * radius * 0.68f;
                    float s = i == 0 ? 0.635f : 0.565f;
                    float yOff = i == 0 ? 0.016f : 0.028f;
                    slate.Append(CleanMeshes.Bell, new Vector3(x, bellCenter + yOff, 0f), new Vector3(bellSize * s, bellHalf * s / 0.635f * 0.63f, bellSize * s));
                    steel.Cylinder(new Vector3(x, bellTop - 0.006f + yOff, 0f), bellSize * s * 0.255f, 0.024f);
                }
                lowestBell = bellTop - bellHalf * 1.88f * 0.63f + 0.028f;
            }
            // Engine plumbing visible between bells; deliberately restrained, mostly slate.
            steel.Cylinder(new Vector3(0f, bottom - 0.017f, -radius * 0.54f), 0.012f * diameter, 0.036f);

            // Strap-on boosters: pearl tanks, coral ogives, machined bands and independent nozzles.
            float podCenter = radius + 0.075f * diameter;
            float podRadius = 0.104f * diameter;
            float podHalf = tankHalf * 0.72f;
            float podBottom = bottom + 0.075f;
            float podCenterY = podBottom + podHalf;
            float podTop = podBottom + podHalf * 2f;
            float podBellHalf = 0.072f * Mathf.Sqrt(diameter);
            float podBellTop = podBottom + 0.006f;
            if (boosters)
            {
                for (int i = -1; i <= 1; i += 2)
                {
                    float x = i * podCenter;
                    pearl.Append(CleanMeshes.Tank, new Vector3(x, podCenterY, 0f), new Vector3(podRadius * 2f, podHalf, podRadius * 2f));
                    orange.Append(CleanMeshes.Ogive, new Vector3(x, podTop + podRadius * 1.08f, 0f), new Vector3(podRadius * 2f * 0.97f, podRadius * 1.62f, podRadius * 2f * 0.97f));
                    slate.Cylinder(new Vector3(x, podTop - 0.006f, 0f), podRadius * 1.022f, 0.020f);
                    orange.Cylinder(new Vector3(x, podBottom + podHalf * 0.38f, 0f), podRadius * 1.018f, 0.026f);
                    steel.Cylinder(new Vector3(x, podBottom + 0.025f, 0f), podRadius * 0.88f, 0.032f);
                    slate.Append(CleanMeshes.Bell, new Vector3(x, podBellTop - podBellHalf, 0f), new Vector3(podRadius * 1.34f, podBellHalf, podRadius * 1.34f));
                }
            }

            // Fairing and crew-rated upper assemblies share the same tank crown but never overlap visually.
            float fairingHalf = 0.218f * diameter * (fairingBand == 2 ? 1.24f : fairingBand == 1 ? 1.09f : 0.96f) * (float)fairingStretch;
            float fairingWidth = width * (fairingBand == 2 ? 1.18f : fairingBand == 1 ? 1.085f : 0.985f);
            if (!crewed)
            {
                float fairingCenter = top + fairingHalf - 0.047f;
                pearl.Append(CleanMeshes.Ogive, new Vector3(0f, fairingCenter, 0f), new Vector3(fairingWidth, fairingHalf, fairingWidth));
                slate.Cylinder(new Vector3(0f, top + 0.012f, 0f), fairingWidth * 0.505f, 0.029f);
                orange.Cylinder(new Vector3(0f, top + 0.062f, 0f), fairingWidth * 0.506f, 0.024f);
                if (fairingBand >= 1)
                {
                    steel.Cylinder(new Vector3(0f, top + fairingHalf * 0.83f, 0f), fairingWidth * 0.39f, 0.012f);
                }
                if (fairingBand >= 2)
                {
                    orange.Cylinder(new Vector3(0f, top + fairingHalf * 1.16f, 0f), fairingWidth * 0.312f, 0.015f);
                }
                // A small serial mark painted on the fairing flank; geometric, no runtime text allocation.
                orange.RoundedRect(new Vector3(-fairingWidth * 0.224f, top + fairingHalf * 0.46f, -fairingWidth * 0.456f), 0.045f * diameter, 0.018f * diameter, 0.05f, 0.007f * diameter);
                steel.RoundedRect(new Vector3(-fairingWidth * 0.224f, top + fairingHalf * 0.46f - 0.041f * diameter, -fairingWidth * 0.449f), 0.075f * diameter, 0.010f * diameter, 0.05f, 0.004f * diameter);
            }
            else
            {
                float podR = 0.173f * diameter * Mathf.Lerp(1f, (float)fairingStretch, 0.55f);
                float capsuleCenter = top + podR * 1.035f;
                float capsuleY = podR * 1.115f;
                slate.Cylinder(new Vector3(0f, top + 0.022f, 0f), radius * 1.015f, 0.037f);
                steel.Ellipsoid(new Vector3(0f, capsuleCenter, 0f), new Vector3(podR, capsuleY, podR));
                // Satin titanium capsule has a crisp coral waist ring and a cyan-lit porthole facing camera.
                orange.Cylinder(new Vector3(0f, capsuleCenter - podR * 0.22f, 0f), podR * 1.008f, 0.022f * diameter);
                lamps.SoftDisc(new Vector2(0f, capsuleCenter + podR * 0.075f), new Vector2(podR * 0.268f, podR * 0.268f), -podR * 1.016f, Color.white, Color.white);
                // Narrow enamel glint just below the window keeps the port from reading as a flat dot.
                pearl.RoundedRect(new Vector3(0f, capsuleCenter - podR * 0.195f, -podR * 0.994f), podR * 0.66f, 0.024f * diameter, 0.035f, 0.011f * diameter);
                float towerBase = capsuleCenter + capsuleY - 0.010f;
                float towerHalf = 0.128f * diameter;
                float towerCenter = towerBase + towerHalf - 0.028f;
                orange.Cylinder(new Vector3(0f, towerCenter, 0f), 0.023f * diameter, towerHalf);
                slate.Cylinder(new Vector3(0f, towerCenter - towerHalf * 0.40f, 0f), 0.028f * diameter, 0.014f * diameter);
                orange.Cylinder(new Vector3(0f, towerCenter + towerHalf * 0.24f, 0f), 0.026f * diameter, 0.012f * diameter);
                orange.Ellipsoid(new Vector3(0f, towerBase + towerHalf * 2f - 0.022f, 0f), new Vector3(0.034f * diameter, 0.043f * diameter, 0.034f * diameter));
            }

            // Grid fins: open frame + fine ribs, folded close to the shoulders instead of heavy blocks.
            if (fins)
            {
                CleanMeshBatch finBatch = titaniumFins && tier < 4 ? steel : slate;
                float finY = top - 0.148f * diameter;
                float finWidth = 0.248f * diameter;
                float finHeight = 0.088f * diameter;
                float bar = 0.025f * diameter;
                float zFin = -radius * 0.58f;
                for (int i = -1; i <= 1; i += 2)
                {
                    float x = i * (radius + finWidth * 0.405f);
                    // top and bottom rails, outer rim, two slender cross members
                    finBatch.RoundedRect(new Vector3(x, finY + (finHeight - bar) * 0.5f, zFin), finWidth, bar, 0.13f * diameter, bar * 0.37f);
                    finBatch.RoundedRect(new Vector3(x, finY - (finHeight - bar) * 0.5f, zFin), finWidth, bar, 0.13f * diameter, bar * 0.37f);
                    finBatch.RoundedRect(new Vector3(x + i * (finWidth - bar) * 0.5f, finY, zFin), bar, finHeight, 0.13f * diameter, bar * 0.37f);
                    finBatch.RoundedRect(new Vector3(x - i * (finWidth - bar) * 0.17f, finY, zFin), bar * 0.67f, finHeight - bar, 0.13f * diameter, bar * 0.29f);
                    finBatch.RoundedRect(new Vector3(x, finY + 0.006f * diameter, zFin - 0.003f), finWidth - bar, bar * 0.63f, 0.13f * diameter, bar * 0.27f);
                    steel.RoundedRect(new Vector3(i * radius * 0.997f, finY, -radius * 0.46f), 0.046f * diameter, finHeight * 0.92f, 0.12f * diameter, 0.015f * diameter);
                }
            }
            if (antenna && !sensor)
            {
                steel.RoundedRect(new Vector3(radius * 0.62f, top + 0.040f * diameter, -radius * 0.45f), 0.026f * diameter, 0.165f * diameter, 0.055f, 0.011f * diameter);
                orange.RoundedRect(new Vector3(radius * 0.62f, top + 0.128f * diameter, -radius * 0.47f), 0.039f * diameter, 0.038f * diameter, 0.045f, 0.015f * diameter);
            }
            if (sensor)
            {
                steel.Cylinder(new Vector3(0f, top + 0.075f, 0f), radius * 1.013f, 0.028f);
                slate.Cylinder(new Vector3(0f, top + 0.042f, 0f), radius * 1.007f, 0.012f);
                orange.RoundedRect(new Vector3(radius * 0.54f, top + 0.076f, -radius * 0.855f), 0.055f * diameter, 0.022f * diameter, 0.035f, 0.009f * diameter);
            }

            // Commit eight small batches once per appearance change, never per frame.
            for (int i = 0; i < rig.Surfaces.Length; i++)
            {
                RocketSurface surface = rig.Surfaces[i];
                surface.Batch.Upload(surface.Mesh);
                surface.Renderer.enabled = surface.Batch.TriangleCount > 0;
            }

            // Main plume and optional booster plumes share a mesh and material; only transforms change.
            bool methalox = tier >= _config.MethaloxStartTier;
            Material plumeMaterial = methalox ? _materials.PlumeCool : _materials.PlumeWarm;
            rig.OuterPlumeRenderer.sharedMaterial = plumeMaterial;
            float flameWidth = (engine == 3 ? 0.50f : engine == 2 ? 0.47f : 0.385f) * diameter;
            float flameHalf = 0.44f * diameter * (tier == 1 ? 0.86f : tier >= 4 ? 1.06f : 1f);
            float flameTop = lowestBell - 0.004f;
            rig.Flame.transform.localPosition = new Vector3(0f, flameTop - flameHalf, 0f);
            rig.Flame.transform.localScale = new Vector3(flameWidth, flameHalf, flameWidth);
            rig.FlameMesh = methalox ? CleanMeshes.FlameCool : CleanMeshes.FlameWarm;
            rig.Flame.GetComponent<MeshFilter>().sharedMesh = rig.FlameMesh;
            view.FlameBaseScale = rig.Flame.transform.localScale;
            view.FlameBasePositionY = rig.Flame.transform.localPosition.y;
            for (int i = 0; i < rig.AuxiliaryPlumes.Length; i++)
            {
                MeshRenderer aux = rig.AuxiliaryPlumes[i];
                aux.sharedMaterial = plumeMaterial;
                aux.GetComponent<MeshFilter>().sharedMesh = rig.FlameMesh;
                float side = i == 0 ? -1f : 1f;
                float auxWidth = podRadius * 2f * 0.92f;
                float auxHalf = 0.255f * diameter;
                aux.transform.localPosition = new Vector3(side * podCenter, podBellTop - podBellHalf * 2f - 0.002f - auxHalf, 0f);
                aux.transform.localScale = new Vector3(auxWidth, auxHalf, auxWidth);
                aux.gameObject.SetActive(boosters);
                if (!boosters) { aux.enabled = false; }
            }
        }
    }
}
