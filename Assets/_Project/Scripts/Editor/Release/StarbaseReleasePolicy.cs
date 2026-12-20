using System;
using System.IO;
using UnityEngine;

namespace Starbase.EditorTools
{
    /// <summary>
    /// Editor-only source of release tuning. Every numeric threshold and keyword list used by the
    /// asset audit, shader stripper, variant lock and soak probe is read from one JSON document.
    /// </summary>
    [Serializable]
    public sealed class ReleasePolicy
    {
        public AssetAuditPolicy assetAudit;
        public ShaderStrippingPolicy shaderStripping;
        public VariantLockPolicy variantLock;
        public ReleaseGatePolicy releaseGate;
    }

    [Serializable]
    public sealed class AssetAuditPolicy
    {
        public string root;
        public string platform;
        public string uiFormat;
        public string sceneFormat;
        public int maxTextureSize;
        public int compressionQuality;
        public bool requireUnreadable;
        public bool requireMipmapsDisabled;
        public string[] uiPathTokens;
        public string[] uiNameTokens;
        public string[] exemptFontAssets;
        public string[] exemptDirectoryTokens;
    }

    [Serializable]
    public sealed class ShaderStrippingPolicy
    {
        public bool enabled;
        public string logPrefix;
        public string[] protectedShaders;
        public string[] strippedExactKeywords;
        public string[] strippedKeywordPrefixes;
        public string[] keptMainLightKeywordTokens;
        public string[] keptTextKeywordTokens;
    }

    [Serializable]
    public sealed class RuntimeVariantSpec
    {
        public string shader;
        public string[] keywords;
    }

    [Serializable]
    public sealed class VariantLockPolicy
    {
        public string assetPath;
        public bool includeSceneMaterials;
        public bool includeResourceMaterials;
        public RuntimeVariantSpec[] runtimeVariants;
    }

    [Serializable]
    public sealed class ReleaseGatePolicy
    {
        public int firstPackageLimitBytes;
        public long heapTargetBytes;
        public int targetBatches;
        public int redlineBatches;
        public int soakMinimumFrames;
        public int soakMinimumSeconds;
        // Discard startup JIT/cache/Editor allocations before testing for a sustained leak trend.
        public int soakWarmupSeconds;
        public long soakMaxHeapSlopeBytesPerSecond;
    }

    public static class StarbaseReleasePolicy
    {
        private const string RelativePath = "_Project/Settings/release_policy.json";
        private static ReleasePolicy _cached;

        public static string AbsolutePath
        {
            get { return Path.GetFullPath(Path.Combine(Application.dataPath, RelativePath)); }
        }

        public static ReleasePolicy Load()
        {
            if (_cached != null) { return _cached; }
            string path = AbsolutePath;
            if (!File.Exists(path)) { throw new InvalidOperationException("Release policy is missing: " + path); }
            ReleasePolicy policy = JsonUtility.FromJson<ReleasePolicy>(File.ReadAllText(path));
            Validate(policy);
            _cached = policy;
            return policy;
        }

        public static void ResetCacheForTests() { _cached = null; }

        private static void Validate(ReleasePolicy p)
        {
            if (p == null || p.assetAudit == null || p.shaderStripping == null || p.variantLock == null || p.releaseGate == null)
            { throw new InvalidOperationException("Release policy is incomplete."); }
            AssetAuditPolicy a = p.assetAudit;
            if (string.IsNullOrEmpty(a.root) || string.IsNullOrEmpty(a.platform) || string.IsNullOrEmpty(a.uiFormat) ||
                string.IsNullOrEmpty(a.sceneFormat) || a.maxTextureSize <= 0 || a.compressionQuality < 0 || a.compressionQuality > 100 ||
                a.uiPathTokens == null || a.uiNameTokens == null || a.exemptFontAssets == null || a.exemptDirectoryTokens == null)
            { throw new InvalidOperationException("Release policy assetAudit section is invalid."); }
            ShaderStrippingPolicy s = p.shaderStripping;
            if (string.IsNullOrEmpty(s.logPrefix) || s.protectedShaders == null || s.protectedShaders.Length == 0 ||
                s.strippedExactKeywords == null || s.strippedExactKeywords.Length == 0 || s.strippedKeywordPrefixes == null ||
                s.keptMainLightKeywordTokens == null || s.keptTextKeywordTokens == null)
            { throw new InvalidOperationException("Release policy shaderStripping section is invalid."); }
            VariantLockPolicy v = p.variantLock;
            if (string.IsNullOrEmpty(v.assetPath) || v.runtimeVariants == null || v.runtimeVariants.Length == 0)
            { throw new InvalidOperationException("Release policy variantLock section is invalid."); }
            ReleaseGatePolicy g = p.releaseGate;
            if (g.firstPackageLimitBytes <= 0 || g.heapTargetBytes <= 0 || g.targetBatches <= 0 || g.redlineBatches <= g.targetBatches ||
                g.soakMinimumFrames <= 0 || g.soakMinimumSeconds <= 0 || g.soakWarmupSeconds < 0 || g.soakWarmupSeconds >= g.soakMinimumSeconds || g.soakMaxHeapSlopeBytesPerSecond < 0)
            { throw new InvalidOperationException("Release policy releaseGate section is invalid."); }
        }
    }
}
