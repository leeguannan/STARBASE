using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using TMPro;
using UnityEditor;
using UnityEngine;

namespace Starbase.EditorTools
{
    [Serializable]
    public sealed class AssetAuditFinding
    {
        public string assetPath;
        public string textureName;
        public string rule;
        public string actual;
        public string expected;
    }

    [Serializable]
    public sealed class AssetAuditReport
    {
        public string root;
        public string platform;
        public int scannedTextures;
        public int compressibleTextures;
        public int exemptTextures;
        public int compliantTextures;
        public int changedTextures;
        public List<string> exemptDetails = new List<string>();
        public List<string> compliantDetails = new List<string>();
        public List<AssetAuditFinding> findings = new List<AssetAuditFinding>();
        public string policySource;

        public bool Passed { get { return findings.Count == 0; } }
    }

    /// <summary>
    /// ASTC import governance for WeChat WebGL. Regular UI/atlas art is imported as ASTC 6x6,
    /// scene/background art as ASTC 8x8, with Read/Write and mipmaps disabled. TextMeshPro SDF
    /// font assets (including their embedded atlas Texture2D sub-assets) are an explicit,
    /// non-compressible exemption: touching them corrupts glyph edges on WebGL devices.
    /// </summary>
    public static class StarbaseAssetAudit
    {
        private const string AssetDatabasePrefix = "Assets/";

        [MenuItem("STARBASE/Release/Audit ASTC Textures (Apply + Verify)")]
        public static void ApplyFromMenu()
        {
            AssetAuditReport report = ApplyAndAudit();
            Debug.Log(FormatReport(report));
            if (!report.Passed) { throw new InvalidOperationException("Texture audit failed with " + report.findings.Count + " violation(s)."); }
        }

        [MenuItem("STARBASE/Release/Audit ASTC Textures (Read Only)")]
        public static void AuditFromMenu()
        {
            AssetAuditReport report = Audit();
            Debug.Log(FormatReport(report));
        }

        public static void ApplyFromCommandLine()
        {
            int exit = 1;
            try
            {
                AssetAuditReport report = ApplyAndAudit();
                Debug.Log(FormatReport(report));
                exit = report.Passed ? 0 : 1;
            }
            catch (Exception error)
            {
                Debug.LogException(error);
            }
            EditorApplication.Exit(exit);
        }

        public static AssetAuditReport ApplyAndAudit()
        {
            AssetAuditReport report = AuditAndApply(true);
            report.findings.Clear();
            report.compliantDetails.Clear();
            report.exemptDetails.Clear();
            report.compliantTextures = 0;
            report.exemptTextures = 0;
            AssetAuditReport verified = AuditAndApply(false);
            verified.changedTextures = report.changedTextures;
            return verified;
        }

        public static AssetAuditReport Audit()
        {
            return AuditAndApply(false);
        }

        private static AssetAuditReport AuditAndApply(bool apply)
        {
            ReleasePolicy policy = StarbaseReleasePolicy.Load();
            AssetAuditPolicy cfg = policy.assetAudit;
            TextureImporterFormat uiFormat;
            TextureImporterFormat sceneFormat;
            if (!Enum.TryParse(cfg.uiFormat, true, out uiFormat) || !Enum.TryParse(cfg.sceneFormat, true, out sceneFormat))
            { throw new InvalidOperationException("Release policy contains an unknown ASTC format."); }
            if (uiFormat != TextureImporterFormat.ASTC_6x6 || sceneFormat != TextureImporterFormat.ASTC_8x8)
            { throw new InvalidOperationException("Release policy must lock UI to ASTC_6x6 and scene art to ASTC_8x8."); }

            AssetAuditReport report = new AssetAuditReport
            {
                root = cfg.root,
                platform = cfg.platform,
                policySource = "Assets/_Project/Settings/release_policy.json"
            };

            SortedSet<string> candidatePaths = new SortedSet<string>(StringComparer.Ordinal);
            foreach (string guid in AssetDatabase.FindAssets("t:Texture2D", new[] { cfg.root }))
            {
                string path = AssetDatabase.GUIDToAssetPath(guid);
                if (IsUnderRoot(path, cfg.root)) { candidatePaths.Add(path); }
            }
            foreach (string path in cfg.exemptFontAssets) { candidatePaths.Add(path); }

            foreach (string path in candidatePaths)
            {
                UnityEngine.Object[] assets = AssetDatabase.LoadAllAssetsAtPath(path);
                bool sawTexture = false;
                for (int i = 0; i < assets.Length; i++)
                {
                    Texture2D texture = assets[i] as Texture2D;
                    if (texture == null) { continue; }
                    sawTexture = true;
                    Inspect(path, texture, cfg, uiFormat, sceneFormat, apply, report);
                }
                if (!sawTexture && Array.IndexOf(cfg.exemptFontAssets, path) >= 0)
                {
                    report.findings.Add(Finding(path, "<none>", "TMPExemptAssetMissingTexture", "no Texture2D sub-asset", "TMP_FontAsset with embedded atlas"));
                }
            }
            return report;
        }

        private static void Inspect(string path, Texture2D texture, AssetAuditPolicy cfg, TextureImporterFormat uiFormat,
            TextureImporterFormat sceneFormat, bool apply, AssetAuditReport report)
        {
            report.scannedTextures++;
            string detail = path + "#" + texture.name;
            if (IsTmpAtlasExemption(path, texture, cfg))
            {
                report.exemptTextures++;
                report.exemptDetails.Add(detail + " format=" + texture.format + " octets=" + DescribeBytesPerPixel(texture.format));
                return;
            }

            report.compressibleTextures++;
            Type mainType = AssetDatabase.GetMainAssetTypeAtPath(path);
            TextureImporter importer = AssetImporter.GetAtPath(path) as TextureImporter;
            if (mainType != typeof(Texture2D) || importer == null)
            {
                report.findings.Add(Finding(path, texture.name, "MissingTextureImporter", "embedded or unsupported asset", "standalone Texture2D with TextureImporter"));
                return;
            }

            bool ui = IsUiAsset(path, cfg);
            TextureImporterFormat expectedFormat = ui ? uiFormat : sceneFormat;
            string category = ui ? "UI/Atlas" : "Scene/Background";
            int beforeFindings = report.findings.Count;
            TextureImporterPlatformSettings current = importer.GetPlatformTextureSettings(cfg.platform);

            if (!current.overridden) { report.findings.Add(Finding(path, texture.name, "WebGLOverrideDisabled", "overridden=false", "overridden=true")); }
            if (current.format != expectedFormat) { report.findings.Add(Finding(path, texture.name, "WrongAstcFormat", current.format.ToString(), expectedFormat.ToString() + " (" + category + ")")); }
            if (current.maxTextureSize != cfg.maxTextureSize) { report.findings.Add(Finding(path, texture.name, "WrongMaxTextureSize", current.maxTextureSize.ToString(), cfg.maxTextureSize.ToString())); }
            if (cfg.requireUnreadable && importer.isReadable) { report.findings.Add(Finding(path, texture.name, "ReadWriteEnabled", "isReadable=true", "isReadable=false")); }
            if (cfg.requireMipmapsDisabled && importer.mipmapEnabled) { report.findings.Add(Finding(path, texture.name, "MipmapsEnabled", "mipmapEnabled=true", "mipmapEnabled=false")); }

            if (report.findings.Count == beforeFindings)
            {
                report.compliantTextures++;
                report.compliantDetails.Add(detail + " category=" + category + " format=" + current.format + " max=" + current.maxTextureSize);
                return;
            }
            if (!apply) { return; }

            current.name = cfg.platform;
            current.overridden = true;
            current.format = expectedFormat;
            current.maxTextureSize = cfg.maxTextureSize;
            current.compressionQuality = cfg.compressionQuality;
            importer.SetPlatformTextureSettings(current);
            if (cfg.requireUnreadable) { importer.isReadable = false; }
            if (cfg.requireMipmapsDisabled) { importer.mipmapEnabled = false; }
            importer.crunchedCompression = false;
            importer.SaveAndReimport();
            report.changedTextures++;
        }

        private static bool IsTmpAtlasExemption(string path, Texture2D texture, AssetAuditPolicy cfg)
        {
            if (Array.IndexOf(cfg.exemptFontAssets, path) >= 0) { return true; }
            Type mainType = AssetDatabase.GetMainAssetTypeAtPath(path);
            if (mainType != null && typeof(TMP_FontAsset).IsAssignableFrom(mainType)) { return true; }
            string normalized = "/" + path.Replace('\\', '/');
            for (int i = 0; i < cfg.exemptDirectoryTokens.Length; i++)
            {
                if (normalized.IndexOf(cfg.exemptDirectoryTokens[i], StringComparison.OrdinalIgnoreCase) >= 0) { return true; }
            }
            return false;
        }

        private static bool IsUiAsset(string path, AssetAuditPolicy cfg)
        {
            string normalized = "/" + path.Replace('\\', '/');
            for (int i = 0; i < cfg.uiPathTokens.Length; i++)
            {
                if (normalized.IndexOf(cfg.uiPathTokens[i], StringComparison.OrdinalIgnoreCase) >= 0) { return true; }
            }
            string name = Path.GetFileNameWithoutExtension(path).ToLowerInvariant();
            for (int i = 0; i < cfg.uiNameTokens.Length; i++)
            {
                if (name.IndexOf(cfg.uiNameTokens[i], StringComparison.Ordinal) >= 0) { return true; }
            }
            return false;
        }

        private static bool IsUnderRoot(string path, string root)
        {
            if (string.IsNullOrEmpty(path) || !path.StartsWith(AssetDatabasePrefix, StringComparison.Ordinal)) { return false; }
            return path == root || path.StartsWith(root.TrimEnd('/') + "/", StringComparison.Ordinal);
        }

        private static AssetAuditFinding Finding(string path, string texture, string rule, string actual, string expected)
        {
            return new AssetAuditFinding { assetPath = path, textureName = texture, rule = rule, actual = actual, expected = expected };
        }

        private static string DescribeBytesPerPixel(TextureFormat format)
        {
            switch (format)
            {
                case TextureFormat.Alpha8: return "1-byte-per-pixel";
                case TextureFormat.RGBA32: return "4-bytes-per-pixel";
                case TextureFormat.R8: return "1-byte-per-pixel";
                default: return format.ToString();
            }
        }

        public static string FormatReport(AssetAuditReport r)
        {
            StringBuilder b = new StringBuilder();
            b.Append("[STARBASE-ASTC] ").Append(r.Passed ? "PASS" : "FAIL")
                .Append(" root=").Append(r.root)
                .Append(" platform=").Append(r.platform)
                .Append(" scanned=").Append(r.scannedTextures)
                .Append(" compressible=").Append(r.compressibleTextures)
                .Append(" compliant=").Append(r.compliantTextures)
                .Append(" exempt=").Append(r.exemptTextures)
                .Append(" changed=").Append(r.changedTextures)
                .Append(" violations=").Append(r.findings.Count);
            for (int i = 0; i < r.exemptDetails.Count; i++) { b.Append("\n[STARBASE-ASTC][EXEMPT-TMP] ").Append(r.exemptDetails[i]); }
            for (int i = 0; i < r.compliantDetails.Count; i++) { b.Append("\n[STARBASE-ASTC][COMPLIANT] ").Append(r.compliantDetails[i]); }
            for (int i = 0; i < r.findings.Count; i++)
            {
                AssetAuditFinding f = r.findings[i];
                b.Append("\n[STARBASE-ASTC][VIOLATION] ").Append(f.rule).Append(" ").Append(f.assetPath).Append("#").Append(f.textureName)
                    .Append(" actual=").Append(f.actual).Append(" expected=").Append(f.expected);
            }
            return b.ToString();
        }
    }
}
