using System;
using System.Collections.Generic;
using System.Text;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

namespace Starbase.EditorTools
{
    /// <summary>
    /// Builds the deterministic ShaderVariantCollection pinned by release_policy.json and registers
    /// it as a preloaded shader asset. Variants cover every build-scene material, Resources
    /// material, and the explicit runtime-created shaders that never exist as .mat assets.
    /// </summary>
    public static class StarbaseVariantLock
    {
        private const string GraphicsSettingsPath = "ProjectSettings/GraphicsSettings.asset";

        [MenuItem("STARBASE/Release/Rebuild Locked Shader Variants")]
        public static void BuildFromMenu()
        {
            string summary = Build();
            Debug.Log(summary);
        }

        public static void BuildFromCommandLine()
        {
            int exit = 1;
            try
            {
                Debug.Log(Build());
                exit = 0;
            }
            catch (Exception error)
            {
                Debug.LogException(error);
            }
            EditorApplication.Exit(exit);
        }

        public static string Build()
        {
            ReleasePolicy policy = StarbaseReleasePolicy.Load();
            VariantLockPolicy cfg = policy.variantLock;
            ShaderVariantCollection collection = new ShaderVariantCollection();
            HashSet<string> seen = new HashSet<string>(StringComparer.Ordinal);
            List<string> locked = new List<string>();
            List<string> skipped = new List<string>();
            int missingMaterials = 0;

            for (int i = 0; i < cfg.runtimeVariants.Length; i++)
            {
                RuntimeVariantSpec spec = cfg.runtimeVariants[i];
                Shader shader = Shader.Find(spec.shader);
                if (shader == null) { throw new InvalidOperationException("Locked runtime shader is missing: " + spec.shader); }
                string[] keywords = spec.keywords ?? new string[0];
                AddVariant(collection, seen, locked, skipped, shader, keywords, "runtime", true);
            }

            if (cfg.includeSceneMaterials)
            {
                HashSet<string> scenePaths = new HashSet<string>(StringComparer.Ordinal);
                for (int i = 0; i < EditorBuildSettings.scenes.Length; i++)
                {
                    EditorBuildSettingsScene scene = EditorBuildSettings.scenes[i];
                    if (scene != null && scene.enabled && !string.IsNullOrEmpty(scene.path)) { scenePaths.Add(scene.path); }
                }
                foreach (EditorBuildSettingsScene scene in EditorSceneList())
                {
                    if (scene != null && scene.enabled && !string.IsNullOrEmpty(scene.path)) { scenePaths.Add(scene.path); }
                }
                foreach (string scenePath in scenePaths)
                {
                    foreach (string dependency in AssetDatabase.GetDependencies(scenePath, true))
                    {
                        if (!dependency.EndsWith(".mat", StringComparison.OrdinalIgnoreCase)) { continue; }
                        Material material = AssetDatabase.LoadAssetAtPath<Material>(dependency);
                        if (material == null || material.shader == null) { missingMaterials++; continue; }
                        AddVariant(collection, seen, locked, skipped, material.shader, material.shaderKeywords, "scene:" + scenePath, false);
                    }
                }
            }

            if (cfg.includeResourceMaterials)
            {
                foreach (string guid in AssetDatabase.FindAssets("t:Material", new[] { "Assets/_Project/Resources" }))
                {
                    string path = AssetDatabase.GUIDToAssetPath(guid);
                    Material material = AssetDatabase.LoadAssetAtPath<Material>(path);
                    if (material == null || material.shader == null) { missingMaterials++; continue; }
                    AddVariant(collection, seen, locked, skipped, material.shader, material.shaderKeywords, "resources:" + path, false);
                }
            }

            if (missingMaterials > 0) { throw new InvalidOperationException("Variant lock found " + missingMaterials + " material(s) without a shader."); }
            string assetPath = cfg.assetPath;
            string directory = System.IO.Path.GetDirectoryName(assetPath).Replace('\\', '/');
            if (!AssetDatabase.IsValidFolder(directory)) { AssetDatabase.CreateFolder(System.IO.Path.GetDirectoryName(directory).Replace('\\', '/'), System.IO.Path.GetFileName(directory)); }
            AssetDatabase.DeleteAsset(assetPath);
            AssetDatabase.CreateAsset(collection, assetPath);
            collection = AssetDatabase.LoadAssetAtPath<ShaderVariantCollection>(assetPath);
            if (collection == null) { throw new InvalidOperationException("Could not persist shader variant collection: " + assetPath); }
            RegisterAsPreloaded(collection);
            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();

            StringBuilder b = new StringBuilder();
            b.Append("[STARBASE-VARIANTS] LOCKED asset=").Append(assetPath).Append(" shaderCount=").Append(collection.shaderCount)
                .Append(" variantCount=").Append(collection.variantCount).Append(" missingMaterials=").Append(missingMaterials)
                .Append(" skippedUnlockable=").Append(skipped.Count);
            for (int i = 0; i < locked.Count; i++) { b.Append("\n[STARBASE-VARIANTS][ENTRY] ").Append(locked[i]); }
            for (int i = 0; i < skipped.Count; i++) { b.Append("\n[STARBASE-VARIANTS][SKIPPED] ").Append(skipped[i]); }
            return b.ToString();
        }

        private static IEnumerable<EditorBuildSettingsScene> EditorSceneList()
        {
            // EditorBuildSettings.scenes is the single authoritative list; this iterator keeps the
            // material dependency scan independent from the call site.
            EditorBuildSettingsScene[] scenes = EditorBuildSettings.scenes;
            for (int i = 0; i < scenes.Length; i++) { yield return scenes[i]; }
        }

        private static void AddVariant(ShaderVariantCollection collection, HashSet<string> seen, List<string> locked, List<string> skipped,
            Shader shader, string[] keywords, string source, bool required)
        {
            string[] clean = keywords ?? new string[0];
            string key = shader.name + "|" + string.Join("|", clean);
            if (!seen.Add(key)) { return; }
            PassType passType;
            if (!TryResolvePassType(shader, clean, out passType))
            {
                if (required) { throw new InvalidOperationException("No lockable pass type for required runtime shader " + shader.name + " keywords=" + string.Join("|", clean)); }
                skipped.Add(key + " source=" + source + " reason=no-lockable-pass-type");
                return;
            }
            collection.Add(new ShaderVariantCollection.ShaderVariant(shader, passType, clean));
            locked.Add(key + " pass=" + passType + " source=" + source);
        }

        private static bool TryResolvePassType(Shader shader, string[] keywords, out PassType resolved)
        {
            resolved = PassType.Normal;
            Array values = Enum.GetValues(typeof(PassType));
            for (int i = 0; i < values.Length; i++)
            {
                PassType candidate = (PassType)values.GetValue(i);
                try
                {
                    ShaderVariantCollection.ShaderVariant probe = new ShaderVariantCollection.ShaderVariant(shader, candidate, keywords);
                    if (probe.shader == shader) { resolved = candidate; return true; }
                }
                catch (ArgumentException)
                {
                    // This shader has no compiled pass for the candidate; try the next pass type.
                }
            }
            return false;
        }

        private static void RegisterAsPreloaded(ShaderVariantCollection collection)
        {
            UnityEngine.Object[] settings = AssetDatabase.LoadAllAssetsAtPath(GraphicsSettingsPath);
            if (settings == null || settings.Length == 0) { throw new InvalidOperationException("GraphicsSettings.asset is not loadable."); }
            SerializedObject serialized = new SerializedObject(settings[0]);
            SerializedProperty list = serialized.FindProperty("m_PreloadedShaders");
            if (list == null || !list.isArray) { throw new InvalidOperationException("GraphicsSettings.m_PreloadedShaders is missing."); }
            bool present = false;
            for (int i = 0; i < list.arraySize; i++)
            {
                if (list.GetArrayElementAtIndex(i).objectReferenceValue == collection) { present = true; break; }
            }
            if (!present)
            {
                list.InsertArrayElementAtIndex(list.arraySize);
                list.GetArrayElementAtIndex(list.arraySize - 1).objectReferenceValue = collection;
                serialized.ApplyModifiedPropertiesWithoutUndo();
            }
        }
    }
}
