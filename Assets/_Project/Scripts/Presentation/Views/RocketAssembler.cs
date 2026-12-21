using System;
using System.Collections.Generic;
using Starbase.Data.Configuration;
using UnityEngine;
using UnityEngine.Rendering;
using RocketSpec = Starbase.Presentation.Views.BlueprintArtConfig.RocketSpec;
using LineSpec = Starbase.Presentation.Views.BlueprintArtConfig.LineSpec;
using HaloSpec = Starbase.Presentation.Views.BlueprintArtConfig.HaloSpec;
using FlameSpec = Starbase.Presentation.Views.BlueprintArtConfig.FlameSpec;
using MistSpec = Starbase.Presentation.Views.BlueprintArtConfig.MistSpec;
using BurstSpec = Starbase.Presentation.Views.BlueprintArtConfig.BurstSpec;
using EffectsSpec = Starbase.Presentation.Views.BlueprintArtConfig.EffectsSpec;
using PaletteSpec = Starbase.Presentation.Views.BlueprintArtConfig.PaletteSpec;

namespace Starbase.Presentation.Views
{
    /// <summary>
    /// Dark aerospace blueprint assembler. Every rocket is a set of retained procedural meshes drawn
    /// with the two-band glowing line shader: opaque midnight fills occlude the grid while razor
    /// edge strokes carry generation, propulsion, recovery and crew semantics. Module upgrades
    /// rebuild geometry only when their visual signature changes; animation never allocates.
    /// </summary>
    public sealed class RocketAssembler
    {
        private const int MaxBoosterSlots = 2;
        private const int OgiveSegments = 30;
        private const float BottomTaperFraction = 0.90f;
        private const float HighlightInner = 0.52f;
        private const float HighlightOuter = 0.80f;
        private const float FinTipLiftFraction = 0.12f;
        private const float BoosterSagFraction = 0.32f;
        private const float PlumeCenterFraction = 0.42f;
        private const float PlumeAspect = 1.9f;

        private readonly PresentationAssemblerConfig _config;
        private readonly StageMaterials _materials;
        private readonly BlueprintArtConfig _art;
        private readonly RocketSpec _r;
        private readonly LineSpec _line;
        private readonly BlueprintMeshBuilder _builder = new BlueprintMeshBuilder();
        private readonly MaterialPropertyBlock _block = new MaterialPropertyBlock();
        private readonly Color _cRocket, _cFill, _cFillAlt, _cDetail, _cAccent, _cCyan, _cRecovery, _cArms;

        public RocketAssembler(PresentationAssemblerConfig config, StageMaterials materials)
        {
            _config = config ?? throw new ArgumentNullException(nameof(config));
            _materials = materials ?? throw new ArgumentNullException(nameof(materials));
            _art = materials.Art;
            _r = _art.rocket;
            _line = _art.line;
            _cRocket = BlueprintArtConfig.Srgb(_art.palette.rocket);
            _cFill = BlueprintArtConfig.Srgb(_art.palette.rocketFill);
            _cFillAlt = BlueprintArtConfig.Srgb(_art.palette.rocketFillAlt);
            _cDetail = BlueprintArtConfig.Srgb(_art.palette.rocketDetail);
            _cAccent = BlueprintArtConfig.Srgb(_art.palette.rocketAccent);
            _cCyan = BlueprintArtConfig.Srgb(_art.palette.factory);
            _cRecovery = BlueprintArtConfig.Srgb(_art.palette.recovery);
            _cArms = BlueprintArtConfig.Srgb(_art.palette.arms);
        }

        private static Color C(Color srgb, float alpha) { return BlueprintMeshBuilder.Linear(srgb, alpha); }

        public RocketRig Build(Transform root)
        {
            RocketRig rig = CreateObjects(root);
            ConfigurePlumes(rig, _r.radii[0], _r.heights[0], 0, 0f);
            rig.SetThrust(false);
            return rig;
        }

        public RocketRig BuildRecoveryBooster(Transform root)
        {
            RocketRig rig = CreateObjects(root);
            rig.IsRecoveryBooster = true;
            rig.AppearanceSignature = -1;
            rig.FairingShell.SetActive(false);
            rig.FairingBand.SetActive(false);
            rig.CrewPod.SetActive(false);
            rig.CrewPortholeRing.SetActive(false);
            rig.LaunchAbortTower.SetActive(false);
            rig.LaunchAbortTip.SetActive(false);
            BuildBoosterHull(rig);

            float R = _r.boosterRadiusWorld;
            float L = Mathf.Clamp(_r.boosterHeight * _art.effects.flame.lengthFactor, _art.effects.flame.minLength, _art.effects.flame.maxLength);
            float half = L * 0.5f;
            float innerHalf = half * _art.effects.flame.innerLengthFactor;
            float hotHalf = half * _art.effects.flame.hotLengthFactor;
            float outerRx = Mathf.Max(_r.boosterRadiusWorld * _art.effects.flame.outerHalfWidthFactor, _art.effects.flame.boosterWidth);
            float innerRx = outerRx * (_art.effects.flame.innerHalfWidthFactor / _art.effects.flame.outerHalfWidthFactor);
            float hotRx = outerRx * (_art.effects.flame.hotHalfWidthFactor / _art.effects.flame.outerHalfWidthFactor);
            float anchorY = (_r.boosterHeight + _r.bellHeight * 0.62f) * _art.effects.flame.nozzleDropFraction;
            rig.FlameBaseScale = new Vector3(outerRx, half, 1f);
            rig.InnerBaseLength = innerHalf;
            rig.HotBaseLength = hotHalf;
            rig.OuterPlumeRenderer.transform.localPosition = new Vector3(0f, anchorY - PlumeCenterFraction * L, -0.02f);
            rig.OuterPlumeRenderer.transform.localScale = rig.FlameBaseScale;
            rig.InnerPlumeRenderer.transform.localPosition = new Vector3(0f, anchorY - PlumeCenterFraction * innerHalf * 2f, -0.03f);
            rig.InnerPlumeRenderer.transform.localScale = new Vector3(innerRx, innerHalf, 1f);
            rig.HotPlumeRenderer.transform.localPosition = new Vector3(0f, anchorY - PlumeCenterFraction * hotHalf * 2f, -0.04f);
            rig.HotPlumeRenderer.transform.localScale = new Vector3(hotRx, hotHalf, 1f);
            StageMaterials.SetGlow(rig.OuterPlumeRenderer, _block, BlueprintArtConfig.Srgb(_art.effects.flame.boosterOuterColor), _art.effects.flame.boosterOuterAlpha, 1.25f, 0f, _art.effects.flame.outerFalloff);
            StageMaterials.SetGlow(rig.InnerPlumeRenderer, _block, BlueprintArtConfig.Srgb(_art.effects.flame.boosterInnerColor), _art.effects.flame.boosterInnerAlpha, 1.35f, 0f, _art.effects.flame.innerFalloff);
            StageMaterials.SetGlow(rig.HotPlumeRenderer, _block, BlueprintArtConfig.Srgb(_art.effects.flame.boosterHotColor), _art.effects.flame.hotAlpha, 1.5f, 0f, _art.effects.flame.hotFalloff);

            HaloSpec halo = _art.effects.boosterHalo;
            rig.HaloRenderer.transform.localPosition = new Vector3(0f, (_r.boosterHeight + _r.bellHeight * 0.62f) * 0.5f + halo.centerY, 0.06f);
            rig.HaloRenderer.transform.localScale = new Vector3(halo.radiusX, halo.radiusY, 1f);
            rig.ConfigureHalo(BlueprintArtConfig.Srgb(halo.color), halo.alpha, halo.pulseAmount, halo.falloff);
            rig.ConfigureMainPlumes(rig.OuterPlumeRenderer, rig.InnerPlumeRenderer, rig.HotPlumeRenderer, rig.HaloRenderer);
            rig.ConfigureBoosterPlumes(rig.BoosterOuter, rig.BoosterInner, 0);
            rig.SetThrust(false);
            return rig;
        }

        private RocketRig CreateObjects(Transform root)
        {
            RocketRig rig = new RocketRig(root);
            rig.HullRenderer = LineObject(root, rig, "HullWireframe", out GameObject hull);
            rig.Hull = hull;
            rig.FairingShellRenderer = LineObject(root, rig, "FairingShellWireframe", out GameObject shell);
            rig.FairingShell = shell;
            rig.FairingBandRenderer = LineObject(root, rig, "FairingBandWireframe", out GameObject band);
            rig.FairingBand = band;
            rig.CrewPodRenderer = LineObject(root, rig, "CrewPodWireframe", out GameObject pod);
            rig.CrewPod = pod;
            rig.PortholeRenderer = LineObject(root, rig, "CrewPortholeWireframe", out GameObject portholes);
            rig.CrewPortholeRing = portholes;
            rig.TowerRenderer = LineObject(root, rig, "LaunchAbortTowerWireframe", out GameObject tower);
            rig.LaunchAbortTower = tower;
            rig.AbortTipRenderer = LineObject(root, rig, "LaunchAbortTipWireframe", out GameObject tip);
            rig.LaunchAbortTip = tip;

            MeshRenderer outer = GlowObject(root, "PlumeOuter");
            MeshRenderer inner = GlowObject(root, "PlumeInner");
            MeshRenderer hot = GlowObject(root, "PlumeHot");
            MeshRenderer halo = GlowObject(root, "PlumeHalo");
            rig.HaloObject = halo.gameObject;
            MeshRenderer[] boosterOuter = new MeshRenderer[MaxBoosterSlots];
            MeshRenderer[] boosterInner = new MeshRenderer[MaxBoosterSlots];
            for (int i = 0; i < MaxBoosterSlots; i++)
            {
                boosterOuter[i] = GlowObject(root, "BoosterPlumeOuter" + i);
                boosterInner[i] = GlowObject(root, "BoosterPlumeInner" + i);
            }
            rig.ConfigureMainPlumes(outer, inner, hot, halo);
            rig.ConfigureBoosterPlumes(boosterOuter, boosterInner, 0);
            return rig;
        }

        private MeshRenderer LineObject(Transform parent, RocketRig rig, string name, out GameObject go)
        {
            go = new GameObject(name);
            go.transform.SetParent(parent, false);
            Mesh mesh = new Mesh { name = name };
            rig.RegisterMesh(mesh);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            MeshRenderer renderer = go.AddComponent<MeshRenderer>();
            ConfigureRenderer(renderer, _materials.LineMaterial);
            go.SetActive(false);
            return renderer;
        }

        private MeshRenderer GlowObject(Transform parent, string name)
        {
            GameObject go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = _materials.Disc;
            MeshRenderer renderer = go.AddComponent<MeshRenderer>();
            ConfigureRenderer(renderer, _materials.GlowMaterial);
            renderer.enabled = false;
            return renderer;
        }

        private static void ConfigureRenderer(MeshRenderer renderer, Material material)
        {
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            renderer.lightProbeUsage = LightProbeUsage.Off;
            renderer.reflectionProbeUsage = ReflectionProbeUsage.Off;
            renderer.motionVectorGenerationMode = MotionVectorGenerationMode.ForceNoMotion;
            renderer.allowOcclusionWhenDynamic = false;
        }

        /// <summary>Applies generation/module state; geometry rebuilds only when the visual signature changes.</summary>
        public void Apply(PooledVehicleView view, int tier, double engineLevel, double tankLevel,
            double fairingLevel, double aerodynamicsLevel, double avionicsLevel, bool crewed = false)
        {
            RocketRig rig = view.Rig;
            if (rig == null || rig.IsRecoveryBooster) { return; }
            tier = Mathf.Clamp(tier, 1, _r.heights.Length);
            int idx = tier - 1;
            int engineGrade = engineLevel >= _config.TripleEngineLevel ? 3 : engineLevel >= _config.TwinEngineLevel ? 2 : 1;
            float tankStretch = (float)Math.Min(_config.MaxTankStretch, 1.0 + _config.TankStretchPerLevel * Math.Max(0.0, tankLevel - 1.0));
            int fairingStretchLevel = Math.Max(0, (int)Math.Floor(fairingLevel - 1.0));
            float fairingStretch = (float)Math.Min(_config.MaxFairingStretch, 1.0 + _config.FairingStretchPerLevel * fairingStretchLevel);
            int bandCount = _r.fairingBandCount[idx];
            if (bandCount > 0)
            {
                if (fairingLevel < _config.CommercialFairingLevel) { bandCount = 0; }
                else if (fairingLevel >= _config.HeavyFairingLevel) { bandCount = Mathf.Max(bandCount, 3); }
            }
            bool hasGridFins = _r.gridFinSpan[idx] > 0f && (tier >= 4 || aerodynamicsLevel >= _config.GridFinsLevel);
            bool titanium = aerodynamicsLevel >= _config.TitaniumGridFinsLevel;
            int signature = tier * 7919 + engineGrade * 97 + Mathf.RoundToInt(tankStretch * 1000f) * 31 + Mathf.RoundToInt(fairingStretch * 1000f) * 17 + bandCount * 13 + (hasGridFins ? 5 : 0) + (titanium ? 3 : 0) + (crewed ? 1 : 0) + 1;
            if (rig.AppearanceSignature == signature) { return; }
            rig.AppearanceSignature = signature;

            float R = _r.radii[idx];
            float H = _r.heights[idx];
            float bodyBottom = _r.bellHeight * 0.62f;
            float tankLen = H * _r.noseStartFraction[idx] * tankStretch;
            float noseBaseY = bodyBottom + tankLen;
            float fairingLen = H * (1f - _r.noseStartFraction[idx]) * fairingStretch;
            int sideCount = _r.sideBoosters[idx];

            BuildHull(rig, idx, tier, engineGrade, R, H, bodyBottom, tankLen, noseBaseY, tankStretch, sideCount, hasGridFins, titanium);
            BuildFairing(rig, idx, R, H, noseBaseY, fairingLen, fairingStretch);
            BuildFairingBands(rig, idx, R, noseBaseY, fairingLen, bandCount, crewed);
            BuildCrewStack(rig, R, noseBaseY, crewed);

            rig.CrewPod.SetActive(crewed);
            rig.CrewPortholeRing.SetActive(crewed);
            rig.LaunchAbortTower.SetActive(crewed);
            rig.LaunchAbortTip.SetActive(crewed);
            rig.FairingShell.SetActive(!crewed);
            rig.FairingBand.SetActive(!crewed && bandCount > 0);
            rig.Hull.SetActive(true);

            ConfigurePlumes(rig, R, H, sideCount, _r.boosterOffsetX[idx]);
        }

        private void ConfigurePlumes(RocketRig rig, float R, float H, int sideCount, float boosterOffsetX)
        {
            FlameSpec flame = _art.effects.flame;
            float L = Mathf.Clamp(H * flame.lengthFactor, flame.minLength, flame.maxLength);
            float half = L * 0.5f;
            float innerHalf = half * flame.innerLengthFactor;
            float hotHalf = half * flame.hotLengthFactor;
            float outerRx = Mathf.Max(L * 0.08f, R * PlumeAspect * flame.outerHalfWidthFactor);
            float innerRx = outerRx * (flame.innerHalfWidthFactor / flame.outerHalfWidthFactor);
            float hotRx = outerRx * (flame.hotHalfWidthFactor / flame.outerHalfWidthFactor);
            float anchorY = (H + _r.bellHeight * 0.62f) * flame.nozzleDropFraction;

            rig.FlameBaseScale = new Vector3(outerRx, half, 1f);
            rig.InnerBaseLength = innerHalf;
            rig.HotBaseLength = hotHalf;
            rig.OuterPlumeRenderer.transform.localPosition = new Vector3(0f, anchorY - PlumeCenterFraction * L, -0.02f);
            rig.OuterPlumeRenderer.transform.localScale = rig.FlameBaseScale;
            rig.InnerPlumeRenderer.transform.localPosition = new Vector3(0f, anchorY - PlumeCenterFraction * innerHalf * 2f, -0.03f);
            rig.InnerPlumeRenderer.transform.localScale = new Vector3(innerRx, innerHalf, 1f);
            rig.HotPlumeRenderer.transform.localPosition = new Vector3(0f, anchorY - PlumeCenterFraction * hotHalf * 2f, -0.04f);
            rig.HotPlumeRenderer.transform.localScale = new Vector3(hotRx, hotHalf, 1f);
            StageMaterials.SetGlow(rig.OuterPlumeRenderer, _block, BlueprintArtConfig.Srgb(flame.outerColor), flame.outerAlpha, 1.15f, 0f, flame.outerFalloff);
            StageMaterials.SetGlow(rig.InnerPlumeRenderer, _block, BlueprintArtConfig.Srgb(flame.innerColor), flame.innerAlpha, 1.25f, 0f, flame.innerFalloff);
            StageMaterials.SetGlow(rig.HotPlumeRenderer, _block, BlueprintArtConfig.Srgb(flame.hotColor), flame.hotAlpha, 1.45f, 0f, flame.hotFalloff);

            HaloSpec halo = _art.effects.launchHalo;
            rig.HaloRenderer.transform.localPosition = new Vector3(0f, halo.centerY, 0.06f);
            rig.HaloRenderer.transform.localScale = new Vector3(halo.radiusX, halo.radiusY, 1f);
            rig.ConfigureHalo(BlueprintArtConfig.Srgb(halo.color), halo.alpha, halo.pulseAmount, halo.falloff);

            int active = Mathf.Clamp(sideCount, 0, MaxBoosterSlots);
            float boosterLen = Mathf.Clamp(H * flame.boosterLengthFactor, flame.minLength, flame.maxLength);
            float boosterInnerLen = boosterLen * flame.innerLengthFactor;
            for (int i = 0; i < MaxBoosterSlots; i++)
            {
                MeshRenderer bOuter = rig.BoosterOuter[i];
                MeshRenderer bInner = rig.BoosterInner[i];
                if (i < active)
                {
                    float side = i == 0 ? -1f : 1f;
                    float x = side * boosterOffsetX;
                    bOuter.transform.localPosition = new Vector3(x, anchorY - PlumeCenterFraction * boosterLen, -0.025f);
                    bOuter.transform.localScale = new Vector3(flame.boosterWidth, boosterLen * 0.5f, 1f);
                    bInner.transform.localPosition = new Vector3(x, anchorY - PlumeCenterFraction * boosterInnerLen, -0.035f);
                    bInner.transform.localScale = new Vector3(flame.boosterWidth * 0.46f, boosterInnerLen * 0.5f, 1f);
                    StageMaterials.SetGlow(bOuter, _block, BlueprintArtConfig.Srgb(flame.boosterOuterColor), flame.boosterOuterAlpha, 1.2f, 0f, flame.outerFalloff);
                    StageMaterials.SetGlow(bInner, _block, BlueprintArtConfig.Srgb(flame.boosterInnerColor), flame.boosterInnerAlpha, 1.35f, 0f, flame.innerFalloff);
                }
                else
                {
                    bOuter.transform.localPosition = new Vector3(0f, 0f, 0f);
                    bInner.transform.localPosition = new Vector3(0f, 0f, 0f);
                }
            }
            rig.ConfigureBoosterPlumes(rig.BoosterOuter, rig.BoosterInner, active);
            rig.ConfigureMainPlumes(rig.OuterPlumeRenderer, rig.InnerPlumeRenderer, rig.HotPlumeRenderer, rig.HaloRenderer);
            rig.SetActiveBoosterCount(active, flame.boosterWidth, boosterLen * 0.5f, flame.boosterWidth * 0.46f, boosterInnerLen * 0.5f);
        }

        // ------------------------------------------------------------------------------------
        // Core hull
        // ------------------------------------------------------------------------------------
        private void BuildHull(RocketRig rig, int idx, int tier, int engineGrade, float R, float H, float bodyBottom,
            float tankLen, float noseBaseY, float tankStretch, int sideCount, bool hasGridFins, bool titanium)
        {
            BlueprintMeshBuilder b = _builder;
            b.Clear();
            const float zFill = 0f;
            const float zLine = -0.004f;
            const float zDetail = -0.005f;
            Color line = C(_cRocket, 1f);
            Color detail = C(_cDetail, _r.detailAlpha);
            Color alt = _cFillAlt;

            // 1. Strap-on boosters (drawn first so the core tank occludes their inner flanks).
            float boosterBell = _r.bellHeight;
            float boosterBottom = boosterBell * 0.62f;
            for (int i = 0; i < sideCount && i < MaxBoosterSlots; i++)
            {
                float side = i == 0 ? -1f : 1f;
                float cx = side * _r.boosterOffsetX[idx];
                float Rb = _r.boosterRadius[idx];
                float Hb = H * _r.boosterHeightFactor[idx];
                float taper = Rb * 0.36f;
                float bTankLen = (Hb - Rb * 0.0f) * _r.noseStartFraction[idx];
                float bNoseBase = boosterBottom + bTankLen;
                float bTop = boosterBottom + Hb;
                DrawBellCluster(b, cx, Rb, boosterBottom, _r.boosterEngines[idx], C(_cFill, 1f), C(_cRocket, 0.94f), _line.@default, zFill, zLine);

                List<Vector2> bTank = new List<Vector2>(8)
                {
                    new Vector2(cx - Rb * BottomTaperFraction, boosterBottom), new Vector2(cx - Rb, boosterBottom + taper),
                    new Vector2(cx - Rb, bNoseBase), new Vector2(cx + Rb, bNoseBase),
                    new Vector2(cx + Rb, boosterBottom + taper), new Vector2(cx + Rb * BottomTaperFraction, boosterBottom)
                };
                b.FillConvex(C(_cFill, 1f), bTank, zFill);
                b.Fill(C(_cFillAlt, 0.55f), cx - Rb * HighlightOuter, boosterBottom + bTankLen * 0.08f, cx - Rb * HighlightInner, bNoseBase, zFill + 0.0002f);
                b.Polyline(new[] { new Vector2(cx - Rb, bNoseBase), new Vector2(cx - Rb, boosterBottom + taper), new Vector2(cx - Rb * BottomTaperFraction, boosterBottom) }, false, zLine, _line.@default, C(_cRocket, 0.9f));
                b.Polyline(new[] { new Vector2(cx + Rb, bNoseBase), new Vector2(cx + Rb, boosterBottom + taper), new Vector2(cx + Rb * BottomTaperFraction, boosterBottom) }, false, zLine, _line.@default, C(_cRocket, 0.9f));
                b.Line2(cx - Rb * BottomTaperFraction, boosterBottom, cx + Rb * BottomTaperFraction, boosterBottom, zLine, _line.@default, C(_cRocket, 0.9f));

                List<Vector2> bNose = new List<Vector2>(OgiveSegments + 1);
                BuildOgiveRight(bNose, Rb, bNoseBase, bTop - bNoseBase, 1.38f, 22);
                FillOgive(b, bNose, C(_cFill, 1f), zFill);
                StrokeOgive(b, bNose, zLine, _line.@default, C(_cRocket, 0.94f));
                for (int ring = 0; ring < _r.boosterWeldRings; ring++)
                {
                    float t = _r.boosterWeldRings > 1 ? ring / (float)(_r.boosterWeldRings - 1) : 0.5f;
                    float y = boosterBottom + bTankLen * (0.14f + 0.64f * t);
                    DrawArc(b, cx, y, Rb, Rb * BoosterSagFraction, zDetail, _line.thin, C(_cDetail, _r.boosterDetailAlpha));
                }

                // Booster outer sweep fin.
                float bSpan = _r.finSpan[idx];
                if (bSpan > 0f)
                {
                    DrawSweptFin(b, side < 0f ? -1 : 1, Rb, cx, boosterBottom + _r.finRootY[idx], bSpan, _r.finHeight[idx] * _r.boosterHeightFactor[idx], _r.finTipChord[idx] * _r.boosterHeightFactor[idx], C(_cFill, 1f), C(_cRocket, 0.92f), _line.@default, zFill, zLine);
                }
            }

            // 2. Core engine bells.
            int engineCount = _r.engineCounts[idx];
            if (engineCount == 1 && engineGrade >= 2) { engineCount = 2; }
            if (engineGrade >= 3) { engineCount = Mathf.Max(engineCount, 3); }
            DrawBellCluster(b, 0f, R, bodyBottom, engineCount, C(_cFill, 1f), line, _line.@default, zFill, zLine);

            // 3. Core tank: deep midnight solid occlusion with crisp white engineering contour.
            float taperCore = Mathf.Min(tankLen * 0.06f, R * 0.7f);
            float bottomHalf = R * BottomTaperFraction;
            List<Vector2> tank = new List<Vector2>(8)
            {
                new Vector2(-bottomHalf, bodyBottom), new Vector2(-R, bodyBottom + taperCore), new Vector2(-R, noseBaseY),
                new Vector2(R, noseBaseY), new Vector2(R, bodyBottom + taperCore), new Vector2(bottomHalf, bodyBottom)
            };
            b.FillConvex(C(_cFill, 1f), tank, zFill);
            b.Fill(C(_cFillAlt, 0.62f), -R * HighlightOuter, bodyBottom + tankLen * 0.08f, -R * HighlightInner, noseBaseY - tankLen * 0.05f, zFill + 0.0002f);
            b.Polyline(new[] { new Vector2(-R, noseBaseY), new Vector2(-R, bodyBottom + taperCore), new Vector2(-bottomHalf, bodyBottom) }, false, zLine, _line.bold, line);
            b.Polyline(new[] { new Vector2(R, noseBaseY), new Vector2(R, bodyBottom + taperCore), new Vector2(bottomHalf, bodyBottom) }, false, zLine, _line.bold, line);
            b.Line2(-bottomHalf, bodyBottom, bottomHalf, bodyBottom, zLine, _line.bold, line);

            // 4. Interstage double seam.
            float yI = bodyBottom + tankLen * _r.interstageFraction[idx];
            float gapI = tankLen * 0.028f;
            float sagI = R * _r.seamSweepDeg * Mathf.Deg2Rad * 0.30f;
            b.FillConvex(C(_cFillAlt, 0.45f), new[] { new Vector2(-R * 0.975f, yI), new Vector2(-R * 0.975f, yI + gapI), new Vector2(R * 0.975f, yI + gapI), new Vector2(R * 0.975f, yI) }, zFill + 0.0004f);
            DrawArc(b, 0f, yI, R, sagI, zLine, _line.@default, line);
            DrawArc(b, 0f, yI + gapI, R, sagI, zLine, _line.thin, C(_cRocket, 0.86f));

            // 5. Skin weld rings (subtle downward-bowed panel seams).
            int welds = _r.bodyWeldRings[idx];
            for (int k = 0; k < welds; k++)
            {
                float t = welds > 1 ? k / (float)(welds - 1) : 0.5f;
                float y = bodyBottom + tankLen * (0.16f + 0.68f * t);
                DrawArc(b, 0f, y, R, sagI * 0.85f, zDetail, _line.thin, C(_cRocket, _r.weldAlpha));
            }
            DrawArc(b, 0f, bodyBottom + taperCore, R, sagI * 0.5f, zDetail, _line.hair, C(_cRocket, _r.detailAlpha));

            // 6. Raceway, service hatch and micro ticks.
            float racewayX = -R * 0.64f;
            b.Line2(racewayX, bodyBottom + tankLen * 0.10f, racewayX, noseBaseY - tankLen * 0.045f, zDetail, _line.thin, detail);
            float hatchX0 = R * 0.16f, hatchX1 = R * 0.46f;
            float hatchY0 = bodyBottom + tankLen * 0.46f, hatchY1 = hatchY0 + tankLen * 0.095f;
            b.StrokeRect(hatchX0, hatchY0, hatchX1, hatchY1, zDetail, _line.thin, detail);
            b.Line2(hatchX0 + (hatchX1 - hatchX0) * 0.22f, hatchY0 + (hatchY1 - hatchY0) * 0.5f, hatchX1 - (hatchX1 - hatchX0) * 0.22f, hatchY0 + (hatchY1 - hatchY0) * 0.5f, zDetail, _line.hair, detail);
            b.Line2(R * 0.68f, bodyBottom + tankLen * 0.14f, R * 0.68f, bodyBottom + tankLen * 0.32f, zDetail, _line.hair, C(_cDetail, _r.detailAlpha * 0.8f));

            // 7. Forward control surfaces (Starship): broad aft flaps + forward canards.
            float aftSpan = _r.aftFlapSpan[idx];
            if (aftSpan > 0f)
            {
                float aftY = bodyBottom + H * _r.aftFlapY[idx];
                float aftChord = _r.aftFlapChord[idx];
                for (int s = -1; s <= 1; s += 2)
                {
                    DrawAftFlap(b, s, R, aftY, aftChord, aftSpan, C(_cFill, 1f), C(_cRocket, 0.97f), _line.@default, zFill, zLine, zDetail);
                }
            }
            float canardSpan = _r.canardSpan[idx];
            if (canardSpan > 0f)
            {
                float cChord = _r.canardChord[idx];
                float cBase = bodyBottom + H * _r.canardY[idx];
                float fairingHalf = R * _r.fairingHalfWidthFactor[idx];
                float halfAt = noseBaseY > 0f && cBase > noseBaseY ? NoseHalfAt(cBase, noseBaseY, H * (1f - _r.noseStartFraction[idx]) * 1f, fairingHalf, _r.noseShapePower[idx]) : R;
                float attachHalf = Mathf.Min(R, halfAt) * 0.96f;
                for (int s = -1; s <= 1; s += 2)
                {
                    DrawCanard(b, s, attachHalf, cBase, cChord, canardSpan, C(_cFill, 1f), C(_cRocket, 0.96f), _line.@default, zFill, zLine);
                }
            }

            // 8. Grid fins (Falcon / Heavy; titanium tone with aerodynamics upgrades).
            if (hasGridFins)
            {
                float gSpan = _r.gridFinSpan[idx] * (titanium ? 1.32f : 1f);
                float gSize = gSpan * 1.12f;
                float gY = bodyBottom + tankLen * _r.gridFinY[idx];
                Color gColor = titanium ? C(_cArms, 0.95f) : C(_cRocket, 0.95f);
                int cells = _r.gridFinCells + (titanium ? 1 : 0);
                for (int s = -1; s <= 1; s += 2)
                {
                    DrawGridFin(b, s, R * 0.92f, 0f, gY, gSpan, gSize, cells, C(_cFill, 1f), gColor, _line.@default, _line.hair, zFill, zLine, zDetail);
                }
            }

            // 9. Landing legs on the recoverable Falcon family.
            float legSpan = _r.landingLegSpan[idx];
            if (legSpan > 0f)
            {
                float span = legSpan * (titanium ? 1.25f : 1f);
                float attachY = bodyBottom + tankLen * _r.landingLegTopFraction[idx];
                float footY = bodyBottom * 0.10f;
                for (int s = -1; s <= 1; s += 2)
                {
                    float hingeX = s * R * 0.93f;
                    float footX = s * (R + span);
                    Vector2 hinge = new Vector2(hingeX, attachY);
                    Vector2 foot = new Vector2(footX, footY);
                    b.Line(new Vector3(hinge.x, hinge.y, zDetail), new Vector3(foot.x, foot.y, zDetail), _line.@default * 1.2f, line);
                    Vector2 pistonRoot = new Vector2(hingeX, attachY - tankLen * 0.13f);
                    Vector2 pistonEnd = Vector2.Lerp(hinge, foot, 0.58f);
                    b.Line(new Vector3(pistonRoot.x, pistonRoot.y, zDetail), new Vector3(pistonEnd.x, pistonEnd.y, zDetail), _line.thin, C(_cDetail, 0.95f));
                    b.Line2(footX - R * 0.30f, footY, footX + R * 0.30f, footY, zDetail, _line.bold * 0.8f, line);
                }
            }

            b.Apply(rig.HullRenderer.GetComponent<MeshFilter>().sharedMesh);
        }

        private void DrawBellCluster(BlueprintMeshBuilder b, float centerX, float baseR, float bodyBottom, int count, Color fill, Color line, float width, float zFill, float zLine)
        {
            count = Mathf.Max(1, count);
            float pitch = count > 1 ? (baseR * 2f * _r.bellSpacingFactor) / count : 0f;
            float exitW = count > 1 ? Mathf.Min(_r.bellExitHalfWidth, pitch * 0.47f) : _r.bellExitHalfWidth;
            float throatW = count > 1 ? Mathf.Min(_r.bellTopHalfWidth, exitW * 0.62f) : Mathf.Min(_r.bellTopHalfWidth, exitW * 0.72f);
            float lipH = _r.bellHeight * 0.10f;
            float midY = bodyBottom * 0.52f;
            for (int k = 0; k < count; k++)
            {
                float cx = centerX + (k - (count - 1) * 0.5f) * pitch;
                List<Vector2> bell = new List<Vector2>(8)
                {
                    new Vector2(cx - exitW, 0f), new Vector2(cx - exitW, lipH), new Vector2(cx - throatW, bodyBottom),
                    new Vector2(cx + throatW, bodyBottom), new Vector2(cx + exitW, lipH), new Vector2(cx + exitW, 0f)
                };
                b.FillConvex(fill, bell, zFill);
                Vector2[] left = { new Vector2(cx - exitW, lipH), new Vector2(cx - exitW * 0.88f, lipH + (bodyBottom - lipH) * 0.24f), new Vector2(cx - throatW * 1.10f, midY), new Vector2(cx - throatW, bodyBottom) };
                Vector2[] right = { new Vector2(cx + exitW, lipH), new Vector2(cx + exitW * 0.88f, lipH + (bodyBottom - lipH) * 0.24f), new Vector2(cx + throatW * 1.10f, midY), new Vector2(cx + throatW, bodyBottom) };
                b.Polyline(left, false, zLine, width, line);
                b.Polyline(right, false, zLine, width, line);
                b.Line2(cx - exitW, lipH, cx + exitW, lipH, zLine, width, line);
                b.Line2(cx - exitW, 0f, cx - exitW, lipH, zLine, width, line);
                b.Line2(cx + exitW, 0f, cx + exitW, lipH, zLine, width, line);
            }
        }

        private void DrawSweptFin(BlueprintMeshBuilder b, int side, float bodyHalf, float centerX, float baseY, float span, float rootHeight, float tipChord, Color fill, Color line, float width, float zFill, float zLine)
        {
            float ax = centerX + side * bodyHalf * 0.94f;
            float tipX = centerX + side * (bodyHalf + span);
            float tipTop = baseY + rootHeight * FinTipLiftFraction;
            float tipBottom = tipTop - tipChord;
            Vector2 rootLow = new Vector2(ax, baseY);
            Vector2 rootHigh = new Vector2(ax, baseY + rootHeight);
            Vector2 tipHighP = new Vector2(tipX, tipTop);
            Vector2 tipLowP = new Vector2(tipX, tipBottom);
            b.FillConvex(fill, new[] { rootLow, rootHigh, tipHighP, tipLowP }, zFill);
            b.Polyline(new[] { rootLow, rootHigh, tipHighP, tipLowP }, true, zLine, width, line);
            Vector2 ribA = new Vector2(ax, baseY + rootHeight * 0.42f);
            Vector2 ribB = new Vector2(tipX, tipTop - tipChord * 0.30f);
            b.Line(new Vector3(ribA.x, ribA.y, zLine), new Vector3(ribB.x, ribB.y, zLine), _line.hair, C(_cDetail, 0.65f));
        }

        private void DrawGridFin(BlueprintMeshBuilder b, int side, float attachOffset, float centerX, float centerY, float span, float size, int cells, Color fill, Color line, float frameWidth, float hairWidth, float zFill, float zLine, float zDetail)
        {
            float x0 = centerX + side * attachOffset;
            float x1 = centerX + side * (attachOffset + span);
            float left = Mathf.Min(x0, x1);
            float right = Mathf.Max(x0, x1);
            float y0 = centerY - size * 0.5f;
            float y1 = centerY + size * 0.5f;
            float pad = size * 0.08f;
            b.Fill(fill, left, y0, right, y1, zFill);
            b.StrokeRect(left, y0, right, y1, zDetail, frameWidth, line);
            for (int k = 1; k < cells; k++)
            {
                float t = k / (float)cells;
                float x = Mathf.Lerp(x0, x1, t);
                b.Line2(x, y0 + pad, x, y1 - pad, zDetail, hairWidth, line);
            }
            for (int k = 1; k < cells; k++)
            {
                float t = k / (float)cells;
                float y = Mathf.Lerp(y0, y1, t);
                b.Line2(left + pad, y, right - pad, y, zDetail, hairWidth, line);
            }
            b.Line2(centerX + side * attachOffset * 0.55f, centerY, x0, centerY, zDetail, frameWidth, line);
        }

        private void DrawAftFlap(BlueprintMeshBuilder b, int side, float R, float baseY, float chord, float span, Color fill, Color line, float width, float zFill, float zLine, float zDetail)
        {
            float rootX = side * R * 0.94f;
            Vector2 rootLow = new Vector2(rootX, baseY);
            Vector2 rootHigh = new Vector2(rootX, baseY + chord);
            Vector2 tipHigh = new Vector2(side * (R + span), baseY + chord * 0.80f);
            Vector2 tipLow = new Vector2(side * (R + span), baseY + chord * 0.08f);
            b.FillConvex(fill, new[] { rootLow, rootHigh, tipHigh, tipLow }, zFill);
            b.Polyline(new[] { rootLow, rootHigh, tipHigh, tipLow }, true, zLine, width, line);
            b.Line2(rootX, baseY + chord * 0.42f, tipHigh.x - side * span * 0.15f, baseY + chord * 0.44f, zDetail, _line.hair, C(_cDetail, 0.55f));
        }

        private void DrawCanard(BlueprintMeshBuilder b, int side, float attachHalf, float baseY, float chord, float span, Color fill, Color line, float width, float zFill, float zLine)
        {
            float rootX = side * attachHalf;
            Vector2 rootLow = new Vector2(rootX, baseY);
            Vector2 rootHigh = new Vector2(rootX, baseY + chord);
            Vector2 tipHigh = new Vector2(side * (attachHalf + span), baseY + chord * 1.05f);
            Vector2 tipLow = new Vector2(side * (attachHalf + span), baseY + chord * 0.58f);
            b.FillConvex(fill, new[] { rootLow, rootHigh, tipHigh, tipLow }, zFill);
            b.Polyline(new[] { rootLow, rootHigh, tipHigh, tipLow }, true, zLine, width, line);
        }

        // ------------------------------------------------------------------------------------
        // Payload fairing, bands, crew stack
        // ------------------------------------------------------------------------------------
        private void BuildFairing(RocketRig rig, int idx, float R, float H, float noseBaseY, float fairingLen, float fairingStretch)
        {
            BlueprintMeshBuilder b = _builder;
            b.Clear();
            float baseHalf = R * _r.fairingHalfWidthFactor[idx];
            float power = _r.noseShapePower[idx];
            List<Vector2> right = new List<Vector2>(OgiveSegments + 1);
            BuildOgiveRight(right, baseHalf, noseBaseY, fairingLen, power, OgiveSegments);
            FillOgive(b, right, C(_cFill, 1f), 0f);
            // left-side subtle highlight strip following the fairing flank
            float shoulderY = noseBaseY + Mathf.Min(fairingLen * 0.10f, R * 0.22f);
            float hlX0 = -baseHalf * 0.78f;
            float hlX1 = -baseHalf * 0.52f;
            b.Fill(C(_cFillAlt, 0.55f), hlX0, shoulderY + fairingLen * 0.06f, hlX1, shoulderY + fairingLen * 0.42f, 0.0002f);
            StrokeOgive(b, right, -0.004f, _line.bold, C(_cRocket, 1f));
            b.Line2(-baseHalf, noseBaseY, -R * 0.98f, noseBaseY, -0.004f, _line.@default, C(_cRocket, 0.92f));
            b.Line2(baseHalf, noseBaseY, R * 0.98f, noseBaseY, -0.004f, _line.@default, C(_cRocket, 0.92f));
            DrawArc(b, 0f, shoulderY, NoseHalfAt(shoulderY, noseBaseY, fairingLen, baseHalf, power), baseHalf * 0.10f, -0.005f, _line.thin, C(_cRocket, 0.45f));
            // Centre split seam along the forward ogive.
            float seamHalf = Mathf.Lerp(baseHalf * 0.55f, 0f, 0.0f);
            b.Line2(0f, shoulderY + fairingLen * 0.05f, 0f, noseBaseY + fairingLen * 0.78f, -0.005f, _line.hair, C(_cDetail, _r.detailAlpha * 0.85f));
            b.Apply(rig.FairingShellRenderer.GetComponent<MeshFilter>().sharedMesh);
        }

        private void BuildFairingBands(RocketRig rig, int idx, float R, float noseBaseY, float fairingLen, int bandCount, bool crewed)
        {
            BlueprintMeshBuilder b = _builder;
            b.Clear();
            float baseHalf = R * _r.fairingHalfWidthFactor[idx];
            float power = _r.noseShapePower[idx];
            for (int k = 0; k < bandCount && k < 3; k++)
            {
                float t = Mathf.Clamp(0.22f + 0.21f * k, 0.05f, 0.82f);
                float y = noseBaseY + fairingLen * t;
                float half = NoseHalfAt(y, noseBaseY, fairingLen, baseHalf, power);
                DrawArc(b, 0f, y, half, baseHalf * 0.12f, -0.006f, _line.@default * 0.9f, C(_cRocket, 0.9f));
            }
            b.Apply(rig.FairingBandRenderer.GetComponent<MeshFilter>().sharedMesh);
        }

        private void BuildCrewStack(RocketRig rig, float R, float noseBaseY, bool crewed)
        {
            BlueprintMeshBuilder b = _builder;
            float zFill = 0f, zLine = -0.004f, zDetail = -0.005f;
            Color line = C(_cRocket, 1f);
            Color bright = C(_cRocket, 0.95f);

            // --- Capsule / crew cabin ---
            b.Clear();
            float capH = _r.crewCapsuleHeight;
            float capW = R * _r.crewCapsuleHalfWidthFactor;
            float capBase = noseBaseY;
            float shoulder = capH * 0.18f;
            List<Vector2> right = new List<Vector2>(OgiveSegments + 2);
            right.Add(new Vector2(capW * 0.90f, capBase));
            right.Add(new Vector2(capW, capBase + shoulder));
            int seg = OgiveSegments;
            for (int k = 1; k <= seg; k++)
            {
                float t = k / (float)seg;
                float half = capW * Mathf.Pow(Mathf.Max(0f, 1f - t * t), 0.42f);
                right.Add(new Vector2(half, capBase + shoulder + (capH - shoulder) * t));
            }
            FillOgive(b, right, C(_cFill, 1f), zFill);
            b.Fill(C(_cFillAlt, 0.6f), -capW * 0.78f, capBase + shoulder + capH * 0.08f, -capW * 0.52f, capBase + capH * 0.62f, zFill + 0.0002f);
            StrokeOgive(b, right, zLine, _line.bold, line);
            b.Line2(-capW * 0.90f, capBase, capW * 0.90f, capBase, zLine, _line.bold, line);
            DrawArc(b, 0f, capBase + shoulder, capW, capW * 0.14f, zLine, _line.thin, C(_cRocket, 0.8f));
            // Heat-shield chevrons near the capsule base.
            for (int k = -1; k <= 1; k++)
            {
                float cx = k * capW * 0.42f;
                b.Polyline(new[] { new Vector2(cx - capW * 0.14f, capBase + capH * 0.08f), new Vector2(cx, capBase + capH * 0.15f), new Vector2(cx + capW * 0.14f, capBase + capH * 0.08f) }, false, zDetail, _line.thin, C(_cDetail, 0.85f));
            }
            b.Apply(rig.CrewPodRenderer.GetComponent<MeshFilter>().sharedMesh);

            // --- Portholes ---
            b.Clear();
            int windows = Mathf.Max(1, _r.windowCount);
            float spacing = capW * 0.56f;
            float windowY = capBase + capH * Mathf.Clamp(_r.windowOffsetY > 0f ? _r.windowOffsetY : 0.6f, 0.35f, 0.8f);
            for (int k = 0; k < windows; k++)
            {
                float cx = (k - (windows - 1) * 0.5f) * spacing;
                b.Circle(cx, windowY, _r.windowRadius, 14, zDetail, _line.thin * 1.1f, bright);
                b.Circle(cx, windowY, _r.windowRadius * 0.38f, 10, zDetail, _line.hair, C(_cCyan, 0.65f));
            }
            b.Apply(rig.PortholeRenderer.GetComponent<MeshFilter>().sharedMesh);

            // --- Launch escape tower ---
            b.Clear();
            float capTop = capBase + capH;
            float baseHalf = _r.crewTowerBaseWidth * 0.5f;
            float topHalf = _r.crewTowerHalfWidth * 0.5f;
            float towerTop = capTop + _r.crewTowerHeight;
            b.FillConvex(C(_cFill, 0.96f), new[] { new Vector2(-baseHalf, capTop), new Vector2(baseHalf, capTop), new Vector2(topHalf, towerTop), new Vector2(-topHalf, towerTop) }, zFill);
            b.Polyline(new[] { new Vector2(-baseHalf, capTop), new Vector2(-topHalf, towerTop) }, false, zLine, _line.thin * 1.15f, bright);
            b.Polyline(new[] { new Vector2(baseHalf, capTop), new Vector2(topHalf, towerTop) }, false, zLine, _line.thin * 1.15f, bright);
            b.Line2(-baseHalf * 1.45f, capTop, baseHalf * 1.45f, capTop, zLine, _line.@default, C(_cRocket, 0.9f));
            int rungs = Mathf.Max(2, _r.crewTowerRungs);
            for (int j = 0; j <= rungs; j++)
            {
                float t = j / (float)rungs;
                float y = Mathf.Lerp(capTop, towerTop, t);
                float half = Mathf.Lerp(baseHalf, topHalf, t);
                b.Line2(-half, y, half, y, zDetail, _line.hair, C(_cRocket, 0.7f));
                if (j < rungs)
                {
                    float t1 = (j + 1) / (float)rungs;
                    float y1 = Mathf.Lerp(capTop, towerTop, t1);
                    float half1 = Mathf.Lerp(baseHalf, topHalf, t1);
                    b.Line2(-half, y, half1, y1, zDetail, _line.hair, C(_cDetail, 0.75f));
                    b.Line2(half, y, -half1, y1, zDetail, _line.hair, C(_cDetail, 0.75f));
                }
            }
            b.Apply(rig.TowerRenderer.GetComponent<MeshFilter>().sharedMesh);

            // --- Escape tip / beacon ---
            b.Clear();
            float tipBase = towerTop;
            float tipTop = towerTop + _r.crewTowerHeight * 0.46f;
            b.Line2(-topHalf * 0.48f, tipBase, 0f, tipTop, zDetail, _line.thin * 1.1f, bright);
            b.Line2(topHalf * 0.48f, tipBase, 0f, tipTop, zDetail, _line.thin * 1.1f, bright);
            b.Line2(0f, tipBase, 0f, tipTop, zDetail, _line.hair, C(_cRocket, 0.8f));
            b.Circle(0f, tipBase + (tipTop - tipBase) * 0.36f, topHalf * 0.62f, 8, zDetail, _line.hair, C(_cCyan, 0.9f));
            b.Apply(rig.AbortTipRenderer.GetComponent<MeshFilter>().sharedMesh);
        }

        // ------------------------------------------------------------------------------------
        // Recovery booster (first stage)
        // ------------------------------------------------------------------------------------
        private void BuildBoosterHull(RocketRig rig)
        {
            BlueprintMeshBuilder b = _builder;
            b.Clear();
            const float zFill = 0f, zLine = -0.004f, zDetail = -0.005f;
            Color line = C(_cRocket, 1f);
            Color detail = C(_cDetail, _r.boosterDetailAlpha);
            float R = _r.boosterRadiusWorld;
            float H = _r.boosterHeight;
            float bell = _r.bellHeight;
            float bodyBottom = bell * 0.62f;
            float top = bodyBottom + H;
            float chamfer = R * 0.26f;
            float taper = R * 0.36f;

            DrawBellCluster(b, 0f, R, bodyBottom, 3, C(_cFill, 1f), C(_cRocket, 0.96f), _line.@default, zFill, zLine);

            List<Vector2> body = new List<Vector2>(12)
            {
                new Vector2(-R * BottomTaperFraction, bodyBottom), new Vector2(-R, bodyBottom + taper), new Vector2(-R, top - chamfer),
                new Vector2(-R * 0.86f, top), new Vector2(R * 0.86f, top), new Vector2(R, top - chamfer),
                new Vector2(R, bodyBottom + taper), new Vector2(R * BottomTaperFraction, bodyBottom)
            };
            b.FillConvex(C(_cFill, 1f), body, zFill);
            b.Fill(C(_cFillAlt, 0.62f), -R * HighlightOuter, bodyBottom + H * 0.06f, -R * HighlightInner, top - chamfer, zFill + 0.0002f);
            b.Polyline(new[] { new Vector2(-R, top - chamfer), new Vector2(-R, bodyBottom + taper), new Vector2(-R * BottomTaperFraction, bodyBottom) }, false, zLine, _line.bold, line);
            b.Polyline(new[] { new Vector2(R, top - chamfer), new Vector2(R, bodyBottom + taper), new Vector2(R * BottomTaperFraction, bodyBottom) }, false, zLine, _line.bold, line);
            b.Polyline(new[] { new Vector2(-R, top - chamfer), new Vector2(-R * 0.86f, top), new Vector2(R * 0.86f, top), new Vector2(R, top - chamfer) }, false, zLine, _line.bold, line);

            // Interstage separation bands and access hatch.
            DrawArc(b, 0f, top - chamfer - R * 0.30f, R, R * 0.16f, zLine, _line.@default, C(_cRocket, 0.86f));
            b.Fill(C(_cFillAlt, 0.5f), -R * 0.97f, top - chamfer - R * 0.30f, R * 0.97f, top - chamfer - R * 0.10f, zFill + 0.0004f);
            DrawArc(b, 0f, top - chamfer - R * 0.10f, R, R * 0.16f, zLine, _line.thin, C(_cRocket, 0.8f));
            b.StrokeRect(R * 0.14f, bodyBottom + H * 0.44f, R * 0.44f, bodyBottom + H * 0.44f + R * 0.50f, zDetail, _line.thin, detail);
            b.Line2(-R * 0.62f, bodyBottom + H * 0.08f, -R * 0.62f, top - chamfer - R * 0.38f, zDetail, _line.thin, detail);

            int rings = _r.boosterWeldRings;
            for (int k = 0; k < rings; k++)
            {
                float t = rings > 1 ? k / (float)(rings - 1) : 0.5f;
                float y = bodyBottom + H * (0.10f + 0.70f * t);
                DrawArc(b, 0f, y, R, R * BoosterSagFraction, zDetail, _line.thin, C(_cRocket, 0.5f));
            }

            // Four-leg landing kit (two visible struts per flank).
            float legRatio = R / _r.radii[1];
            float legSpan = _r.landingLegSpan[1] * legRatio;
            float attachY = bodyBottom + H * _r.landingLegTopFraction[1];
            float footY = bodyBottom * 0.10f;
            for (int s = -1; s <= 1; s += 2)
            {
                float hingeX = s * R * 0.93f;
                float footX = s * (R + legSpan);
                Vector2 hinge = new Vector2(hingeX, attachY);
                Vector2 foot = new Vector2(footX, footY);
                b.Line(new Vector3(hinge.x, hinge.y, zDetail), new Vector3(foot.x, foot.y, zDetail), _line.@default * 1.15f, line);
                Vector2 pistonRoot = new Vector2(hingeX, attachY - H * 0.14f);
                Vector2 pistonEnd = Vector2.Lerp(hinge, foot, 0.56f);
                b.Line(new Vector3(pistonRoot.x, pistonRoot.y, zDetail), new Vector3(pistonEnd.x, pistonEnd.y, zDetail), _line.thin, C(_cDetail, 0.95f));
                float foot2X = s * (R + legSpan * 0.42f);
                b.Line2(hingeX, attachY - H * 0.03f, foot2X, footY, zDetail, _line.thin, C(_cRocket, 0.6f));
                b.Line2(footX - R * 0.34f, footY, footX + R * 0.34f, footY, zDetail, _line.bold * 0.78f, line);
            }

            // Grid fins folded against the interstage.
            float gSpan = _r.boosterGridFinSpan;
            float gSize = _r.boosterGridFinSize;
            float gY = top - chamfer - gSize * 0.5f - R * 0.18f;
            for (int s = -1; s <= 1; s += 2)
            {
                DrawGridFin(b, s, R * 0.90f, 0f, gY, gSpan, gSize, 3, C(_cFill, 1f), C(_cRocket, 0.96f), _line.@default, _line.hair, zFill, zLine, zDetail);
            }

            b.Apply(rig.HullRenderer.GetComponent<MeshFilter>().sharedMesh);
        }

        // ------------------------------------------------------------------------------------
        // 2D CAD helpers
        // ------------------------------------------------------------------------------------
        private static void BuildOgiveRight(List<Vector2> pts, float halfWidth, float yBase, float length, float power, int segments)
        {
            pts.Clear();
            for (int k = 0; k <= segments; k++)
            {
                float t = k / (float)segments;
                float half = halfWidth * Mathf.Pow(Mathf.Max(0f, 1f - t * t), 0.5f * power);
                pts.Add(new Vector2(half, yBase + length * t));
            }
            pts[pts.Count - 1] = new Vector2(0f, yBase + length);
        }

        private static float NoseHalfAt(float y, float yBase, float length, float baseHalf, float power)
        {
            if (length <= 0f) { return baseHalf; }
            float t = Mathf.Clamp01((y - yBase) / length);
            return baseHalf * Mathf.Pow(Mathf.Max(0f, 1f - t * t), 0.5f * power);
        }

        private void FillOgive(BlueprintMeshBuilder b, List<Vector2> right, Color fill, float z)
        {
            List<Vector2> poly = new List<Vector2>(right.Count * 2);
            for (int k = 0; k < right.Count; k++) { poly.Add(right[k]); }
            for (int k = right.Count - 2; k >= 0; k--) { poly.Add(new Vector2(-right[k].x, right[k].y)); }
            b.FillConvex(fill, poly, z);
        }

        private void StrokeOgive(BlueprintMeshBuilder b, List<Vector2> right, float z, float width, Color line)
        {
            b.Polyline(right, false, z, width, line);
            List<Vector2> left = new List<Vector2>(right.Count);
            for (int k = 0; k < right.Count; k++) { left.Add(new Vector2(-right[k].x, right[k].y)); }
            b.Polyline(left, false, z, width, line);
        }

        private static void DrawArc(BlueprintMeshBuilder b, float cx, float y, float halfWidth, float sag, float z, float width, Color color)
        {
            if (halfWidth <= 0.0001f) { return; }
            const int samples = 16;
            List<Vector2> pts = new List<Vector2>(samples + 1);
            for (int k = 0; k <= samples; k++)
            {
                float u = (k / (float)samples) * 2f - 1f;
                float x = cx + u * halfWidth;
                float yy = y - sag * (1f - u * u);
                pts.Add(new Vector2(x, yy));
            }
            b.Polyline(pts, false, z, width, color);
        }
    }
}
