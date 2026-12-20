using System;
using Starbase.Data.Configuration;
using UnityEngine;

namespace Starbase.Presentation.Views
{
    /// <summary>Shared opaque URP materials; no Standard shader or per-frame material copies.</summary>
    public sealed class StageMaterials
    {
        private const string SimpleLitShader = "Universal Render Pipeline/Simple Lit";
        private const string UnlitShader = "Universal Render Pipeline/Unlit";
        private const string AtmosphereShader = "Starbase/StageAtmosphere";
        public StageMaterials(PresentationPaletteConfig palette, PresentationAssemblerConfig assembler, PresentationFlightZoneConfig flightZone)
        {
            Background = Make(SimpleLitShader, palette.Background, "_BaseColor", false);
            Water = Make(SimpleLitShader, palette.Water, "_BaseColor", false);
            Land = Make(SimpleLitShader, palette.Land, "_BaseColor", false);
            Concrete = Make(SimpleLitShader, palette.Concrete, "_BaseColor", false);
            Hull = Make(SimpleLitShader, palette.Hull, "_BaseColor", false);
            DarkSteel = Make(SimpleLitShader, palette.DarkSteel, "_BaseColor", false);
            Orange = Make(SimpleLitShader, palette.Orange, "_BaseColor", false);
            Amber = Make(UnlitShader, palette.Amber, "_BaseColor", true);
            Cyan = Make(UnlitShader, palette.Cyan, "_BaseColor", true);
            Green = Make(UnlitShader, palette.Green, "_BaseColor", true);
            Red = Make(UnlitShader, palette.Red, "_BaseColor", true);
            Mist = Make(UnlitShader, palette.Mist, "_BaseColor", true);
            FlameCore = Make(UnlitShader, palette.FlameCore, "_BaseColor", true);
            FlameOuter = Make(UnlitShader, palette.FlameOuter, "_BaseColor", true);
            MethaloxCore = Make(UnlitShader, assembler.MethaloxCore, "_BaseColor", true);
            MethaloxOuter = Make(UnlitShader, assembler.MethaloxOuter, "_BaseColor", true);
            Titanium = Make(SimpleLitShader, assembler.Titanium, "_BaseColor", false);
            AvionicsGlow = Make(UnlitShader, assembler.AvionicsGlow, "_BaseColor", true);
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
            Material[] materials = { Background, Water, Land, Concrete, Hull, DarkSteel, Orange, Amber, Cyan, Green, Red, Mist, FlameCore, FlameOuter, MethaloxCore, MethaloxOuter, Titanium, AvionicsGlow, Atmosphere };
            for (int i = 0; i < materials.Length; i++) { if (materials[i] != null) { UnityEngine.Object.Destroy(materials[i]); } }
        }

        private static Material Make(string shaderName, string hex, string property, bool unlit)
        {
            Shader shader = Shader.Find(shaderName);
            if (shader == null) { throw new InvalidOperationException("URP shader is unavailable: " + shaderName + ". Install URP before entering Play Mode."); }
            Material material = new Material(shader);
            material.SetColor(property, ParseColor(hex, property));
            if (!unlit)
            {
                material.SetFloat("_Smoothness", 0.18f);
                material.SetFloat("_Metallic", 0.08f);
            }
            // Every renderer shares these authored materials and the built-in primitive
            // meshes; enabling instancing keeps repeated stage, plume and hull draws batched.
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
