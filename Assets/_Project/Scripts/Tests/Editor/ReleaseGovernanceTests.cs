using System;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using Starbase.EditorTools;
using TMPro;
using UnityEditor;
using UnityEditor.Rendering;
using UnityEngine;
using UnityEngine.Rendering;

namespace Starbase.Tests.Editor
{
    public sealed class ReleaseGovernanceTests
    {
        private const string UiFixture = "Assets/_Project/Art/UI/Atlases/__starbase_audit_ui_fixture.png";
        private const string SceneFixture = "Assets/_Project/Art/__starbase_audit_scene_fixture.png";
        private const string GraphicsSettingsPath = "ProjectSettings/GraphicsSettings.asset";

        [SetUp]
        public void SetUp()
        {
            StarbaseReleasePolicy.ResetCacheForTests();
            DeleteFixture(UiFixture);
            DeleteFixture(SceneFixture);
        }

        [TearDown]
        public void TearDown()
        {
            DeleteFixture(UiFixture);
            DeleteFixture(SceneFixture);
        }

        [Test]
        public void Policy_IsValid_AndPinsAllReleaseThresholds()
        {
            ReleasePolicy p = StarbaseReleasePolicy.Load();
            Assert.That(p.assetAudit.uiFormat, Is.EqualTo("ASTC_6x6"));
            Assert.That(p.assetAudit.sceneFormat, Is.EqualTo("ASTC_8x8"));
            Assert.That(p.assetAudit.maxTextureSize, Is.EqualTo(1024));
            Assert.That(p.assetAudit.requireUnreadable, Is.True);
            Assert.That(p.assetAudit.requireMipmapsDisabled, Is.True);
            Assert.That(p.assetAudit.exemptFontAssets, Does.Contain("Assets/_Project/Resources/Fonts/StarbaseTelemetry.asset"));
            Assert.That(p.releaseGate.firstPackageLimitBytes, Is.EqualTo(4194304));
            Assert.That(p.releaseGate.targetBatches, Is.EqualTo(50));
            Assert.That(p.releaseGate.redlineBatches, Is.EqualTo(60));
            Assert.That(p.shaderStripping.strippedExactKeywords, Does.Contain("FOG_LINEAR").And.Contain("FOG_EXP").And.Contain("FOG_EXP2").And.Contain("APP_1be"));
            Assert.That(p.shaderStripping.protectedShaders, Does.Contain("Starbase/StageAtmosphere").And.Contain("TextMeshPro/Mobile/Distance Field"));
        }

        [Test]
        public void ProjectAssets_PassAstcAudit_AndTmpSdfAtlasIsExemptAndUncompressed()
        {
            AssetAuditReport report = StarbaseAssetAudit.Audit();
            Assert.That(report.Passed, Is.True, StarbaseAssetAudit.FormatReport(report));
            Assert.That(report.findings, Is.Empty);
            Assert.That(report.exemptTextures, Is.GreaterThanOrEqualTo(1));
            Assert.That(report.exemptDetails, Has.Some.Contains("StarbaseTelemetry.asset#").And.Some.Contains("format="));
            Assert.That(report.compliantTextures, Is.EqualTo(report.compressibleTextures));

            TMP_FontAsset font = AssetDatabase.LoadAssetAtPath<TMP_FontAsset>("Assets/_Project/Resources/Fonts/StarbaseTelemetry.asset");
            Assert.That(font, Is.Not.Null);
            Texture2D atlas = font.atlasTexture;
            Assert.That(atlas, Is.Not.Null);
            Assert.That(atlas.format, Is.Not.EqualTo(TextureFormat.ASTC_6x6).And.Not.EqualTo(TextureFormat.ASTC_8x8));
            Assert.That(AssetImporter.GetAtPath("Assets/_Project/Resources/Fonts/StarbaseTelemetry.asset") as TextureImporter, Is.Null,
                "TMP font assets must never be routed through TextureImporter.");
        }

        [Test]
        public void Audit_AppliesAstc6x6ToUiAtlas_DisablesReadWriteAndMipmaps()
        {
            CreateFixture(UiFixture);
            AssetAuditReport before = StarbaseAssetAudit.Audit();
            Assert.That(before.Passed, Is.False);
            Assert.That(before.findings.Exists(f => f.assetPath == UiFixture && f.rule == "WrongAstcFormat"), Is.True);

            AssetAuditReport applied = StarbaseAssetAudit.ApplyAndAudit();
            Assert.That(applied.Passed, Is.True, StarbaseAssetAudit.FormatReport(applied));
            Assert.That(applied.changedTextures, Is.GreaterThanOrEqualTo(1));
            Assert.That(applied.exemptDetails, Has.None.Contains(UiFixture));
            AssetImporter importer = AssetImporter.GetAtPath(UiFixture);
            TextureImporter textureImporter = importer as TextureImporter;
            Assert.That(textureImporter, Is.Not.Null);
            TextureImporterPlatformSettings webgl = textureImporter.GetPlatformTextureSettings("WebGL");
            Assert.That(webgl.overridden, Is.True);
            Assert.That(webgl.format, Is.EqualTo(TextureImporterFormat.ASTC_6x6));
            Assert.That(webgl.maxTextureSize, Is.EqualTo(1024));
            Assert.That(textureImporter.isReadable, Is.False);
            Assert.That(textureImporter.mipmapEnabled, Is.False);
            Assert.That(textureImporter.crunchedCompression, Is.False);
            Assert.That(StarbaseAssetAudit.Audit().Passed, Is.True);
        }

        [Test]
        public void Guard_FlagsTamperedSceneTexture_ThenAuditRepairsToAstc8x8()
        {
            CreateFixture(SceneFixture);
            StarbaseAssetAudit.ApplyAndAudit();
            TextureImporter importer = (TextureImporter)AssetImporter.GetAtPath(SceneFixture);
            TextureImporterPlatformSettings settings = importer.GetPlatformTextureSettings("WebGL");
            Assert.That(settings.format, Is.EqualTo(TextureImporterFormat.ASTC_8x8));
            settings.format = TextureImporterFormat.ASTC_4x4;
            settings.overridden = true;
            importer.SetPlatformTextureSettings(settings);
            importer.isReadable = true;
            importer.mipmapEnabled = true;
            importer.SaveAndReimport();

            AssetAuditReport tampered = StarbaseAssetAudit.Audit();
            Assert.That(tampered.Passed, Is.False);
            List<string> rules = tampered.findings.FindAll(f => f.assetPath == SceneFixture).ConvertAll(f => f.rule);
            Assert.That(rules, Does.Contain("WrongAstcFormat").And.Contain("ReadWriteEnabled").And.Contain("MipmapsEnabled"));
            Assert.That(tampered.findings.TrueForAll(f => f.assetPath == SceneFixture), Is.True);

            AssetAuditReport repaired = StarbaseAssetAudit.ApplyAndAudit();
            Assert.That(repaired.Passed, Is.True, StarbaseAssetAudit.FormatReport(repaired));
            TextureImporter fixedImporter = (TextureImporter)AssetImporter.GetAtPath(SceneFixture);
            Assert.That(fixedImporter.GetPlatformTextureSettings("WebGL").format, Is.EqualTo(TextureImporterFormat.ASTC_8x8));
            Assert.That(fixedImporter.isReadable, Is.False);
            Assert.That(fixedImporter.mipmapEnabled, Is.False);
        }

        [Test]
        public void ShaderPolicy_StripsFogLightmapsPointSpotShadowsAndDeniedToken_ButKeepsMainLightAndDistanceField()
        {
            ShaderStrippingPolicy cfg = StarbaseReleasePolicy.Load().shaderStripping;
            string[] denied =
            {
                "FOG_LINEAR", "FOG_EXP", "FOG_EXP2", "LIGHTMAP_ON", "DIRLIGHTMAP_COMBINED", "DYNAMICLIGHTMAP_ON",
                "SHADOWS_POINT", "SHADOWS_DEPTH", "_ADDITIONAL_LIGHT_SHADOWS", "_ADDITIONAL_LIGHT_COOKIES",
                "_LIGHT_COOKIES", "APP_1be"
            };
            for (int i = 0; i < denied.Length; i++)
            {
                string reason;
                Assert.That(StarbaseShaderStripper.TryGetDeniedReason(new[] { denied[i] }, cfg, out reason), Is.True, denied[i]);
                Assert.That(reason, Is.Not.Null.And.Not.Empty);
            }
            string[] kept =
            {
                "", "_MAIN_LIGHT_SHADOWS", "_MAIN_LIGHT_SHADOWS_CASCADE", "MAIN_LIGHT_SHADOWS_SCREEN", "OUTLINE_ON",
                "UNDERLAY_ON", "DISTANCEFIELD", "BEVEL_ON", "_ALPHATEST_ON"
            };
            for (int i = 0; i < kept.Length; i++)
            {
                string reason;
                Assert.That(StarbaseShaderStripper.TryGetDeniedReason(new[] { kept[i] }, cfg, out reason), Is.False, kept[i]);
            }
            string fogReason;
            Assert.That(StarbaseShaderStripper.TryGetDeniedReason(new string[0], cfg, out fogReason), Is.False);
            Assert.That(StarbaseShaderStripper.TryGetDeniedReason(new[] { "_MAIN_LIGHT_SHADOWS", "FOG_EXP2" }, cfg, out fogReason), Is.True);
            Assert.That(fogReason, Is.EqualTo("fog"));
            Assert.That(new StarbaseShaderStripper().callbackOrder, Is.EqualTo(0));
        }

        [Test]
        public void ProtectedShaders_Resolve_AndLockedVariantCollectionIsPreloaded()
        {
            ReleasePolicy policy = StarbaseReleasePolicy.Load();
            Assert.That(policy.variantLock.runtimeVariants.Length, Is.GreaterThanOrEqualTo(5));
            for (int i = 0; i < policy.shaderStripping.protectedShaders.Length; i++)
            {
                Assert.That(Shader.Find(policy.shaderStripping.protectedShaders[i]), Is.Not.Null, policy.shaderStripping.protectedShaders[i]);
            }
            ShaderVariantCollection locked = AssetDatabase.LoadAssetAtPath<ShaderVariantCollection>(policy.variantLock.assetPath);
            Assert.That(locked, Is.Not.Null, "Run StarbaseVariantLock before editor tests.");
            Assert.That(locked.variantCount, Is.GreaterThanOrEqualTo(policy.variantLock.runtimeVariants.Length));
            Assert.That(locked.shaderCount, Is.GreaterThanOrEqualTo(policy.variantLock.runtimeVariants.Length));
            UnityEngine.Object[] settings = AssetDatabase.LoadAllAssetsAtPath(GraphicsSettingsPath);
            SerializedObject serialized = new SerializedObject(settings[0]);
            SerializedProperty list = serialized.FindProperty("m_PreloadedShaders");
            bool found = false;
            for (int i = 0; i < list.arraySize; i++)
            {
                if (list.GetArrayElementAtIndex(i).objectReferenceValue == locked) { found = true; break; }
            }
            Assert.That(found, Is.True, "Locked ShaderVariantCollection must be registered in GraphicsSettings.m_PreloadedShaders.");
        }

        private static void CreateFixture(string assetPath)
        {
            Texture2D probe = new Texture2D(8, 8, TextureFormat.RGBA32, false, false);
            Color32[] colors = new Color32[64];
            for (int i = 0; i < colors.Length; i++) { colors[i] = new Color32((byte)(i * 4), 70, 120, 255); }
            probe.SetPixels32(colors);
            probe.Apply(false, false);
            string absolute = Path.Combine(Application.dataPath, assetPath.Substring("Assets/".Length));
            Directory.CreateDirectory(Path.GetDirectoryName(absolute));
            File.WriteAllBytes(absolute, probe.EncodeToPNG());
            UnityEngine.Object.DestroyImmediate(probe);
            AssetDatabase.ImportAsset(assetPath, ImportAssetOptions.ForceSynchronousImport | ImportAssetOptions.ForceUpdate);
            Assert.That(AssetDatabase.LoadAssetAtPath<Texture2D>(assetPath), Is.Not.Null);
        }

        private static void DeleteFixture(string assetPath)
        {
            if (AssetDatabase.LoadMainAssetAtPath(assetPath) != null || File.Exists(Path.Combine(Application.dataPath, assetPath.Substring("Assets/".Length))))
            {
                AssetDatabase.DeleteAsset(assetPath);
                AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);
            }
        }
    }
}
