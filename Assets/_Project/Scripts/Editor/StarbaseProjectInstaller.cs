using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using Starbase.Presentation;
using Starbase.Presentation.Runtime;
using Starbase.Presentation.Views;
using TMPro;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using UnityEngine.SceneManagement;

namespace Starbase.EditorTools
{
    /// <summary>One deterministic setup entry point for a fresh checkout of the real Tuanjie project.</summary>
    public static class StarbaseProjectInstaller
    {
        private const string Root = "Assets/_Project";
        private const string Settings = Root + "/Settings";
        private const string Scenes = Root + "/Scenes";
        private const string Bootstrap = Scenes + "/00_Bootstrap.unity";
        private const string SpaceportMain = Scenes + "/01_SpaceportMain.unity";
        private const string PipelineAssetPath = Settings + "/STARBASE_URP.asset";
        private const string RendererAssetPath = Settings + "/STARBASE_URP_Renderer.asset";

        [MenuItem("STARBASE/Install Project and Generate Scenes")]
        public static void Install()
        {
            Directory.CreateDirectory(Settings);
            Directory.CreateDirectory(Scenes);
            AssetDatabase.Refresh();
            EnsureTelemetryFont();
            ConfigurePlayer();
            ConfigureQuality();
            ConfigureUrp();
            TextAsset[] docs = LoadDocuments();
            GenerateScene(Bootstrap, docs);
            GenerateScene(SpaceportMain, docs);
            EditorBuildSettings.scenes = new[]
            {
                new EditorBuildSettingsScene(Bootstrap, true),
                new EditorBuildSettingsScene(SpaceportMain, true)
            };
            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();
            Debug.Log("[STARBASE] Install complete: URP " + PipelineAssetPath + ", two scenes, WebGL2-only, M250 heap, compression Disabled.");
            if (Application.isBatchMode) { EditorApplication.Exit(0); }
        }

        private static void EnsureTelemetryFont()
        {
            const string fontPath = Root + "/Resources/Fonts/LiberationSans.ttf";
            const string assetPath = Root + "/Resources/Fonts/StarbaseTelemetry.asset";
            Font source = AssetDatabase.LoadAssetAtPath<Font>(fontPath);
            if (source == null) { throw new InvalidOperationException("Missing bundled font " + fontPath); }
            if (AssetDatabase.LoadAssetAtPath<TMP_FontAsset>(assetPath) != null) { return; }
            TMP_FontAsset font = TMP_FontAsset.CreateFontAsset(source, 90, 9,
                UnityEngine.TextCore.LowLevel.GlyphRenderMode.SDFAA, 1024, 1024, AtlasPopulationMode.Dynamic, false);
            if (font == null) { throw new InvalidOperationException("Could not create telemetry font asset."); }
            font.name = "StarbaseTelemetry";
            AssetDatabase.CreateAsset(font, assetPath);
            font.atlasTexture.name = "StarbaseTelemetryAtlas";
            font.material.name = "StarbaseTelemetryMaterial";
            if (!AssetDatabase.IsSubAsset(font.atlasTexture)) { AssetDatabase.AddObjectToAsset(font.atlasTexture, font); }
            if (!AssetDatabase.IsSubAsset(font.material)) { AssetDatabase.AddObjectToAsset(font.material, font); }
            EditorUtility.SetDirty(font);
            AssetDatabase.SaveAssets();
            Debug.Log("[STARBASE] Generated 1024x1024 dynamic SDF font asset " + assetPath + " from bundled LiberationSans.ttf.");
        }

        private static void ConfigurePlayer()
        {
            PlayerSettings.companyName = "leeguannan";
            PlayerSettings.productName = "STARBASE";
            PlayerSettings.bundleVersion = "0.1.0";
            PlayerSettings.colorSpace = ColorSpace.Linear;
            PlayerSettings.stripEngineCode = true;
            PlayerSettings.SetApplicationIdentifier(BuildTargetGroup.Standalone, "com.leeguannan.starbase");
            PlayerSettings.SetApplicationIdentifier(BuildTargetGroup.WebGL, "com.leeguannan.starbase");
            PlayerSettings.SetManagedStrippingLevel(BuildTargetGroup.Standalone, ManagedStrippingLevel.High);
            PlayerSettings.SetManagedStrippingLevel(BuildTargetGroup.WebGL, ManagedStrippingLevel.High);
            PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.StandaloneOSX, false);
            PlayerSettings.SetGraphicsAPIs(BuildTarget.StandaloneOSX, new[] { GraphicsDeviceType.Metal });
            PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.WebGL, false);
            PlayerSettings.SetGraphicsAPIs(BuildTarget.WebGL, new[] { GraphicsDeviceType.OpenGLES3 });
            PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Disabled;
            PlayerSettings.WebGL.memorySize = 250;
            PlayerSettings.WebGL.memoryGrowthMode = WebGLMemoryGrowthMode.None;
            PlayerSettings.WebGL.dataCaching = false;
            PlayerSettings.WebGL.exceptionSupport = WebGLExceptionSupport.None;
            PlayerSettings.runInBackground = true;
            UnityEngine.Object[] settingsAssets = AssetDatabase.LoadAllAssetsAtPath("ProjectSettings/ProjectSettings.asset");
            if (settingsAssets.Length > 0)
            {
                var memory = new SerializedObject(settingsAssets[0]);
                memory.FindProperty("webGLInitialMemorySize").intValue = 250;
                memory.FindProperty("webGLMaximumMemorySize").intValue = 250;
                memory.FindProperty("webGLMemoryGrowthMode").intValue = 0;
                memory.FindProperty("webGLCompressionFormat").intValue = (int)WebGLCompressionFormat.Disabled;
                memory.ApplyModifiedPropertiesWithoutUndo();
                EditorUtility.SetDirty(settingsAssets[0]);
            }
            IncludeShader("Universal Render Pipeline/Simple Lit");
            IncludeShader("Universal Render Pipeline/Unlit");
            AssetDatabase.SaveAssets();
        }

        private static void IncludeShader(string name)
        {
            Shader shader = Shader.Find(name);
            if (shader == null) { throw new InvalidOperationException("Required shader is not loaded: " + name); }
            UnityEngine.Object[] assets = AssetDatabase.LoadAllAssetsAtPath("ProjectSettings/GraphicsSettings.asset");
            if (assets.Length == 0) { throw new InvalidOperationException("GraphicsSettings asset is unavailable."); }
            var graphics = new SerializedObject(assets[0]);
            SerializedProperty list = graphics.FindProperty("m_AlwaysIncludedShaders");
            for (int i = 0; i < list.arraySize; i++)
            {
                if (ReferenceEquals(list.GetArrayElementAtIndex(i).objectReferenceValue, shader)) { return; }
            }
            list.InsertArrayElementAtIndex(list.arraySize);
            list.GetArrayElementAtIndex(list.arraySize - 1).objectReferenceValue = shader;
            graphics.ApplyModifiedPropertiesWithoutUndo();
            EditorUtility.SetDirty(assets[0]);
        }

        private static void ConfigureQuality()
        {
            QualitySettings.vSyncCount = 1;
            QualitySettings.antiAliasing = 0;
            QualitySettings.shadows = UnityEngine.ShadowQuality.Disable;
            QualitySettings.shadowDistance = 0f;
            QualitySettings.anisotropicFiltering = AnisotropicFiltering.Disable;
            QualitySettings.softParticles = false;
            QualitySettings.realtimeReflectionProbes = false;
            QualitySettings.pixelLightCount = 1;
        }

        private static void ConfigureUrp()
        {
            Directory.CreateDirectory(Settings);
            UniversalRenderPipelineAsset asset = AssetDatabase.LoadAssetAtPath<UniversalRenderPipelineAsset>(PipelineAssetPath);
            if (asset == null)
            {
                MethodInfo createRenderer = typeof(UniversalRenderPipelineAsset).GetMethod(
                    "CreateRendererAsset", BindingFlags.Static | BindingFlags.NonPublic);
                if (createRenderer == null) { throw new MissingMethodException("UniversalRenderPipelineAsset.CreateRendererAsset"); }
                ScriptableRendererData data = (ScriptableRendererData)createRenderer.Invoke(
                    null, new object[] { RendererAssetPath, RendererType.UniversalRenderer, false, "Renderer" });
                asset = UniversalRenderPipelineAsset.Create(data);
                AssetDatabase.CreateAsset(asset, PipelineAssetPath);
            }
            asset.supportsHDR = false;
            asset.msaaSampleCount = 1;
            asset.renderScale = 1f;
            asset.supportsCameraDepthTexture = false;
            asset.supportsCameraOpaqueTexture = false;
            asset.shadowDistance = 0f;
            asset.colorGradingMode = ColorGradingMode.LowDynamicRange;
            asset.useSRPBatcher = true;
            var pipelineSettings = new SerializedObject(asset);
            pipelineSettings.FindProperty("m_MainLightShadowsSupported").boolValue = false;
            pipelineSettings.FindProperty("m_AdditionalLightShadowsSupported").boolValue = false;
            pipelineSettings.FindProperty("m_AdditionalLightsRenderingMode").intValue = (int)LightRenderingMode.Disabled;
            pipelineSettings.FindProperty("m_SupportsTerrainHoles").boolValue = false;
            pipelineSettings.FindProperty("m_ReflectionProbeBlending").boolValue = false;
            pipelineSettings.FindProperty("m_ReflectionProbeBoxProjection").boolValue = false;
            pipelineSettings.ApplyModifiedPropertiesWithoutUndo();
            EditorUtility.SetDirty(asset);
            GraphicsSettings.defaultRenderPipeline = asset;
            QualitySettings.renderPipeline = asset;
            AssetDatabase.SaveAssets();
        }

        private static TextAsset[] LoadDocuments()
        {
            string[] names = { "rockets.json", "facilities.json", "milestones.json", "pipeline.json", "presentation.json" };
            var assets = new List<TextAsset>(names.Length);
            foreach (string name in names)
            {
                TextAsset asset = AssetDatabase.LoadAssetAtPath<TextAsset>(Root + "/Configs/" + name);
                if (asset == null) { throw new InvalidOperationException("Missing config TextAsset: " + name); }
                assets.Add(asset);
            }
            return assets.ToArray();
        }

        private static void GenerateScene(string path, TextAsset[] docs)
        {
            Scene scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            var host = new GameObject("STARBASE_Spaceport");
            var runtime = host.AddComponent<SpaceportRuntime>();
            var entry = host.AddComponent<SpaceportSceneEntry>();
            var serialized = new SerializedObject(entry);
            serialized.FindProperty("_runtime").objectReferenceValue = runtime;
            serialized.FindProperty("_rockets").objectReferenceValue = docs[0];
            serialized.FindProperty("_facilities").objectReferenceValue = docs[1];
            serialized.FindProperty("_milestones").objectReferenceValue = docs[2];
            serialized.FindProperty("_pipeline").objectReferenceValue = docs[3];
            serialized.FindProperty("_presentation").objectReferenceValue = docs[4];
            serialized.ApplyModifiedPropertiesWithoutUndo();
            EditorSceneManager.MarkSceneDirty(scene);
            if (!EditorSceneManager.SaveScene(scene, path)) { throw new IOException("Could not save scene " + path); }
            Debug.Log("[STARBASE] Generated scene " + path + " with material library " + typeof(StageMaterials).FullName);
        }
    }
}
