using System;
using Starbase.Data.Configuration;
using UnityEngine;
using UnityEngine.Rendering;

namespace Starbase.Presentation.Views
{
    /// <summary>Shared authored materials for the clean-coast art direction. No per-frame copies.</summary>
    public sealed class StageMaterials
    {
        private const string CleanLitShader = "Starbase/CleanLit";
        private const string CleanGlowShader = "Starbase/CleanGlow";
        private const string AtmosphereShader = "Starbase/StageAtmosphere";

        public StageMaterials(PresentationPaletteConfig palette, PresentationAssemblerConfig assembler, PresentationFlightZoneConfig flightZone)
        {
            if (palette == null) { throw new ArgumentNullException(nameof(palette)); }
            if (assembler == null) { throw new ArgumentNullException(nameof(assembler)); }
            Background = MakeLit(palette.Background);
            Water = MakeLit(palette.Water);
            Land = MakeLit(palette.Land);
            Concrete = MakeLit(palette.Concrete);
            Hull = MakeLit(palette.Hull);
            DarkSteel = MakeLit(palette.DarkSteel);
            Orange = MakeLit(palette.Orange);
            Titanium = MakeLit(assembler.Titanium);
            Amber = MakeGlow(palette.Amber, 1f, 1f, 0f, 3100, CullMode.Off);
            Cyan = MakeGlow(palette.Cyan, 1f, 1f, 0f, 3100, CullMode.Off);
            Green = MakeGlow(palette.Green, 1f, 1f, 0f, 3100, CullMode.Off);
            Red = MakeGlow(palette.Red, 1f, 1f, 0f, 3100, CullMode.Off);
            Mist = MakeGlow(palette.Mist, 0.26f, 1f, 0f, 3150, CullMode.Off);
            FlameCore = MakeGlow(palette.FlameCore, 1f, 1f, 0f, 3120, CullMode.Off);
            FlameOuter = MakeGlow(palette.FlameOuter, 1f, 1f, 0f, 3110, CullMode.Off);
            MethaloxCore = MakeGlow(assembler.MethaloxCore, 1f, 1f, 0f, 3120, CullMode.Off);
            MethaloxOuter = MakeGlow(assembler.MethaloxOuter, 1f, 1f, 0f, 3110, CullMode.Off);
            AvionicsGlow = MakeGlow(assembler.AvionicsGlow, 1f, 1f, 0f, 3100, CullMode.Off);
            SkyPaint = MakeGlow("#FFFFFF", 1f, 1f, 1f, 1000, CullMode.Off);
            CloudPaint = MakeGlow("#FFFFFF", 1f, 1f, 1f, 3060, CullMode.Off);
            LuminousPaint = MakeGlow("#FFFFFF", 1f, 1f, 1f, 3090, CullMode.Off);
            PlumeWarm = MakeGlow("#FFFFFF", 1f, 1f, 1f, 3120, CullMode.Off);
            PlumeCool = MakeGlow("#FFFFFF", 1f, 1f, 1f, 3120, CullMode.Off);
            Atmosphere = MakeAtmosphere(flightZone ?? throw new ArgumentNullException(nameof(flightZone)));
        }

        public Material Background { get; private set; }
        public Material Water { get; private set; }
        public Material Land { get; private set; }
        public Material Concrete { get; private set; }
        public Material Hull { get; private set; }
        public Material DarkSteel { get; private set; }
        public Material Orange { get; private set; }
        public Material Amber { get; private set; }
        public Material Cyan { get; private set; }
        public Material Green { get; private set; }
        public Material Red { get; private set; }
        public Material Mist { get; private set; }
        public Material FlameCore { get; private set; }
        public Material FlameOuter { get; private set; }
        public Material MethaloxCore { get; private set; }
        public Material MethaloxOuter { get; private set; }
        public Material Titanium { get; private set; }
        public Material AvionicsGlow { get; private set; }
        public Material Atmosphere { get; private set; }
        public Material SkyPaint { get; private set; }
        public Material CloudPaint { get; private set; }
        public Material LuminousPaint { get; private set; }
        public Material PlumeWarm { get; private set; }
        public Material PlumeCool { get; private set; }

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
            Material[] materials = { Background, Water, Land, Concrete, Hull, DarkSteel, Orange, Amber, Cyan, Green, Red, Mist, FlameCore, FlameOuter, MethaloxCore, MethaloxOuter, Titanium, AvionicsGlow, Atmosphere, SkyPaint, CloudPaint, LuminousPaint, PlumeWarm, PlumeCool };
            for (int i = 0; i < materials.Length; i++) { if (materials[i] != null) { UnityEngine.Object.Destroy(materials[i]); } }
        }

        private static Material MakeLit(string hex)
        {
            Shader shader = Shader.Find(CleanLitShader);
            if (shader == null) { throw new InvalidOperationException("Clean-stage shader is unavailable: " + CleanLitShader); }
            Material material = new Material(shader);
            material.SetColor("_BaseColor", ParseColor(hex, "_BaseColor"));
            material.SetVector("_SunDirection", new Vector4(-0.42f, 0.72f, -0.55f, 0f));
            material.SetColor("_SunColor", new Color(1.0f, 0.96f, 0.88f, 1f));
            material.SetColor("_SkyColor", new Color(0.72f, 0.88f, 1.0f, 1f));
            material.SetColor("_GroundColor", new Color(1.0f, 0.86f, 0.72f, 1f));
            material.enableInstancing = true;
            return material;
        }

        private static Material MakeGlow(string hex, float opacity, float intensity, float vertexTint, int queue, CullMode cull)
        {
            Shader shader = Shader.Find(CleanGlowShader);
            if (shader == null) { throw new InvalidOperationException("Clean-stage glow shader is unavailable: " + CleanGlowShader); }
            Material material = new Material(shader);
            material.SetColor("_BaseColor", ParseColor(hex, "_BaseColor"));
            material.SetFloat("_Opacity", opacity);
            material.SetFloat("_Intensity", intensity);
            material.SetFloat("_VertexTint", vertexTint);
            material.renderQueue = queue;
            material.enableInstancing = true;
            return material;
        }

        private static Material MakeAtmosphere(PresentationFlightZoneConfig zone)
        {
            Shader shader = Shader.Find(AtmosphereShader);
            if (shader == null) { throw new InvalidOperationException("Flight-zone shader is unavailable: " + AtmosphereShader); }
            Material material = new Material(shader);
            material.SetFloat("_AltitudeNormalized", 0f);
            SetAtmosphereColor(material, "_SeaTop", zone.SeaTop);
            SetAtmosphereColor(material, "_SeaHorizon", zone.SeaHorizon);
            SetAtmosphereColor(material, "_StratosphereTop", zone.StratosphereTop);
            SetAtmosphereColor(material, "_StratosphereHorizon", zone.StratosphereHorizon);
            SetAtmosphereColor(material, "_NearSpaceTop", zone.NearSpaceTop);
            SetAtmosphereColor(material, "_NearSpaceHorizon", zone.NearSpaceHorizon);
            SetAtmosphereColor(material, "_DeepSpaceTop", zone.DeepSpaceTop);
            SetAtmosphereColor(material, "_DeepSpaceHorizon", zone.DeepSpaceHorizon);
            SetAtmosphereColor(material, "_LimbCore", zone.LimbCore);
            SetAtmosphereColor(material, "_LimbGlow", zone.LimbGlow);
            SetAtmosphereColor(material, "_LimbPlanet", zone.LimbPlanet);
            SetAtmosphereColor(material, "_StarColor", zone.Star);
            material.SetFloat("_StarDensity", (float)zone.StarDensity);
            material.SetFloat("_StarSeed", (float)zone.StarSeed);
            material.SetFloat("_StarSize", (float)zone.StarSize);
            material.SetFloat("_StarBrightness", (float)zone.StarBrightness);
            material.SetFloat("_StarVisibilityStart", (float)zone.StarVisibilityStart);
            material.SetFloat("_StarVisibilityFull", (float)zone.StarVisibilityFull);
            material.SetFloat("_LimbRevealStart", (float)zone.LimbRevealStart);
            material.SetFloat("_LimbRevealEnd", (float)zone.LimbRevealEnd);
            material.SetFloat("_LimbArcBase", (float)zone.LimbArcBase);
            material.SetFloat("_LimbArcBulge", (float)zone.LimbArcBulge);
            material.SetFloat("_LimbGlowWidth", (float)zone.LimbGlowWidth);
            material.SetFloat("_LimbCoreWidth", (float)zone.LimbCoreWidth);
            material.SetFloat("_LimbStrength", (float)zone.LimbStrength);
            material.SetFloat("_PlanetShade", (float)zone.PlanetShade);
            material.enableInstancing = false;
            return material;
        }

        private static void SetAtmosphereColor(Material material, string property, string hex)
        {
            material.SetColor(property, ParseColor(hex, property));
        }
    }
}
