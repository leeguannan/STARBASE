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
        public StageMaterials(PresentationPaletteConfig palette, PresentationAssemblerConfig assembler)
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
            Material[] materials = { Background, Water, Land, Concrete, Hull, DarkSteel, Orange, Amber, Cyan, Green, Red, Mist, FlameCore, FlameOuter, MethaloxCore, MethaloxOuter, Titanium, AvionicsGlow };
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
    }
}
