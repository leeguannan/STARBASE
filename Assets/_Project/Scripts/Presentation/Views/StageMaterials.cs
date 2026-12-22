using System;
using Starbase.Data.Configuration;
using UnityEngine;

namespace Starbase.Presentation.Views
{
    /// <summary>
    /// Shared Dark Aerospace Blueprint materials: one procedural background, one glowing-stroke material
    /// for every wireframe mesh, one radial glow material for plumes/halos/smoke, and a single unit disc.
    /// Runtime animation only touches MaterialPropertyBlocks; no per-frame material or mesh allocation.
    /// </summary>
    public sealed class StageMaterials : IDisposable
    {
        public const string LineShaderName = "Starbase/BlueprintLine";
        public const string GlowShaderName = "Starbase/BlueprintGlow";
        public const string BackgroundShaderName = "Starbase/BlueprintBg";

        private static readonly int ColorId = Shader.PropertyToID("_Color");
        private static readonly int FalloffId = Shader.PropertyToID("_Falloff");
        private static readonly int IntensityId = Shader.PropertyToID("_Intensity");
        private static readonly int OccludeId = Shader.PropertyToID("_Occlude");
        private static readonly int FlightBlendId = Shader.PropertyToID("_FlightBlend");
        private static readonly int FlightTravelId = Shader.PropertyToID("_FlightTravel");

        public StageMaterials(PresentationPaletteConfig palette, PresentationAssemblerConfig assembler, PresentationFlightZoneConfig flightZone)
        {
            if (palette == null) { throw new ArgumentNullException(nameof(palette)); }
            Art = BlueprintArtConfig.Shared;
            LineMaterial = Make(LineShaderName);
            LineMaterial.SetFloat("_CoreHalfWidth", Mathf.Clamp(Art.line.coreHalfWidth, 0.05f, 0.5f));
            LineMaterial.SetFloat("_GlowStrength", Art.line.glowStrength);
            LineMaterial.SetFloat("_Intensity", Art.line.intensity);
            GlowMaterial = Make(GlowShaderName);
            BackgroundMaterial = Make(BackgroundShaderName);
            ConfigureBackground();
            Disc = BlueprintMeshBuilder.BuildUnitDisc(40);

            Vab = Lin(Art.palette.vab);
            VabDim = Lin(Art.palette.vabDim);
            Cyan = Lin(Art.palette.factory);
            Green = Lin(Art.palette.recovered);
            Red = Lin(Art.palette.alert);
            Amber = Lin(Art.palette.vab);
            Orange = Lin(Art.palette.salvage);
            Mist = Lin(Art.palette.rocket);
            FlameCore = Lin(Art.effects.flame.hotColor);
            FlameOuter = Lin(Art.effects.flame.outerColor);
            Rocket = Lin(Art.palette.rocket);
            Recovery = Lin(Art.palette.recovery);
            Arms = Lin(Art.palette.arms);
            Fill = Lin(Art.palette.rocketFill);
            Beacon = Lin(Art.palette.beacon);
            Information = Lin(Art.palette.information);
        }

        public BlueprintArtConfig Art { get; private set; }
        public Material LineMaterial { get; private set; }
        public Material GlowMaterial { get; private set; }
        public Material BackgroundMaterial { get; private set; }
        public Mesh Disc { get; private set; }

        // Shared logical colors (linear space) for vertex streams and property blocks.
        public Color Vab { get; private set; }
        public Color VabDim { get; private set; }
        public Color Cyan { get; private set; }
        public Color Green { get; private set; }
        public Color Red { get; private set; }
        public Color Amber { get; private set; }
        public Color Orange { get; private set; }
        public Color Mist { get; private set; }
        public Color FlameCore { get; private set; }
        public Color FlameOuter { get; private set; }
        public Color Rocket { get; private set; }
        public Color Recovery { get; private set; }
        public Color Arms { get; private set; }
        public Color Fill { get; private set; }
        public Color Beacon { get; private set; }
        public Color Information { get; private set; }

        public Color Lin(string hex, float alpha = 1f)
        {
            return BlueprintMeshBuilder.Linear(BlueprintArtConfig.Srgb(hex), alpha);
        }

        public Color Dim(Color linear, float alpha)
        {
            linear.a = alpha;
            return linear;
        }

        public void SetFlightBlend(float value)
        {
            if (BackgroundMaterial != null) { BackgroundMaterial.SetFloat(FlightBlendId, Mathf.Clamp01(value)); }
        }
        public void SetFlightTravel(float travel)
        {
            if (BackgroundMaterial != null) { BackgroundMaterial.SetFloat(FlightTravelId, float.IsNaN(travel) || float.IsInfinity(travel) ? 0f : travel); }
        }

        private void ConfigureBackground()
        {
            BlueprintArtConfig.BackgroundSpec b = Art.background;
            BackgroundMaterial.SetColor("_TopColor", Lin(b.topColor));
            BackgroundMaterial.SetColor("_BottomColor", Lin(b.bottomColor));
            BackgroundMaterial.SetColor("_FlightTopColor", Lin(b.flightTopColor));
            BackgroundMaterial.SetColor("_FlightBottomColor", Lin(b.flightBottomColor));
            BackgroundMaterial.SetColor("_GridMinorColor", Lin(b.gridMinorColor));
            BackgroundMaterial.SetColor("_GridMajorColor", Lin(b.gridMajorColor));
            BackgroundMaterial.SetFloat("_GridStep", b.gridStep);
            BackgroundMaterial.SetFloat("_GridMinorEvery", b.gridMinorEvery);
            BackgroundMaterial.SetFloat("_GridMajorEvery", b.gridMajorEvery);
            BackgroundMaterial.SetFloat("_GridMinorAlpha", b.gridMinorAlpha);
            BackgroundMaterial.SetFloat("_GridMajorAlpha", b.gridMajorAlpha);
            BackgroundMaterial.SetFloat("_GridFlightAlpha", b.gridFlightAlpha);
            BackgroundMaterial.SetFloat("_WorldSpan", b.worldSpan);
            BackgroundMaterial.SetColor("_MoonColor", Lin(b.moonColor));
            BackgroundMaterial.SetVector("_MoonCenter", new Vector4(b.moonCenterX, b.moonCenterY, 0f, 0f));
            BackgroundMaterial.SetVector("_MoonCut", new Vector4(b.moonRadius, b.moonCutOffsetX, b.moonCutOffsetY, 0f));
            BackgroundMaterial.SetFloat("_MoonAlpha", b.moonAlpha);
            BackgroundMaterial.SetFloat("_MoonHaloAlpha", b.moonHaloAlpha);
            BackgroundMaterial.SetFloat("_MoonHaloScale", b.moonHaloScale);
            BackgroundMaterial.SetColor("_StarColor", Lin(b.starColor));
            BackgroundMaterial.SetFloat("_StarDensity", b.starDensity);
            BackgroundMaterial.SetFloat("_StarThreshold", b.starThreshold);
            BackgroundMaterial.SetFloat("_StarSize", b.starSize);
            BackgroundMaterial.SetFloat("_StarAlpha", b.starAlpha);
            BackgroundMaterial.SetFloat("_StarFlightAlpha", b.starFlightAlpha);
            BackgroundMaterial.SetColor("_ArcColor", Lin(b.arcColor));
            BackgroundMaterial.SetVector("_ArcCenter", new Vector4(b.arcCenterX, b.arcCenterY, 0f, 0f));
            BackgroundMaterial.SetVector("_ArcRadius", new Vector4(b.arcRadiusX, b.arcRadiusY, 0f, 0f));
            BackgroundMaterial.SetFloat("_ArcRotation", b.arcRotationDeg);
            BackgroundMaterial.SetFloat("_ArcAlpha", b.arcAlpha);
            BackgroundMaterial.SetFloat("_ArcDashCount", b.arcDashCount);
            BackgroundMaterial.SetFloat(FlightBlendId, 0f);
        }

        /// <summary>Applies radial-glow parameters without allocating a material instance.</summary>
        public static void SetGlow(MeshRenderer renderer, MaterialPropertyBlock block, Color srgbColor, float alpha, float intensity, float occlusion, float falloff)
        {
            if (renderer == null) { return; }
            if (block == null) { block = new MaterialPropertyBlock(); }
            Color linear = srgbColor.linear;
            linear.a = alpha;
            renderer.GetPropertyBlock(block);
            block.SetColor(ColorId, linear);
            block.SetFloat(FalloffId, Mathf.Max(0.01f, falloff));
            block.SetFloat(IntensityId, intensity);
            block.SetFloat(OccludeId, occlusion);
            renderer.SetPropertyBlock(block);
        }

        public static Color ParseColor(string hex, string field)
        {
            Color color;
            if (string.IsNullOrEmpty(hex) || !ColorUtility.TryParseHtmlString(hex, out color))
            {
                throw new ArgumentException("Invalid palette color for " + field + ": " + hex, nameof(hex));
            }
            return color;
        }

        public void Dispose()
        {
            Destroy(LineMaterial); Destroy(GlowMaterial); Destroy(BackgroundMaterial); Destroy(Disc);
            LineMaterial = null; GlowMaterial = null; BackgroundMaterial = null; Disc = null;
        }

        private static void Destroy(UnityEngine.Object value)
        {
            if (value != null) { UnityEngine.Object.Destroy(value); }
        }

        private static Material Make(string shaderName)
        {
            Shader shader = Shader.Find(shaderName);
            if (shader == null)
            {
                throw new InvalidOperationException("Blueprint shader is unavailable: " + shaderName + ". Import the three Starbase/Blueprint* shaders before entering Play Mode.");
            }
            Material material = new Material(shader);
            material.name = shaderName;
            material.hideFlags = HideFlags.None;
            return material;
        }
    }
}
