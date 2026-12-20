using System;
using System.Collections.Generic;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Rendering;
using UnityEngine;
using UnityEngine.Rendering;

namespace Starbase.EditorTools
{
    /// <summary>
    /// Compile-time shader variant filter. Rules come from release_policy.json. A variant is
    /// removed only when one of its own enabled keywords is denied by policy, so untextured /
    /// keyword-less base variants for the atmosphere, URP main-light and TMP distance-field
    /// shaders always survive.
    /// </summary>
    public sealed class StarbaseShaderStripper : IPreprocessShaders
    {
        private const string ReasonFog = "fog";
        private const string ReasonLightmap = "baked-lightmap";
        private const string ReasonShadow = "point-spot-shadow-or-extra-light";
        private const string ReasonOther = "denied-keyword";

        public int callbackOrder { get { return 0; } }

        public void OnProcessShader(Shader shader, ShaderSnippetData snippetData, IList<ShaderCompilerData> data)
        {
            if (shader == null || data == null || data.Count == 0) { return; }
            ReleasePolicy policy;
            try { policy = StarbaseReleasePolicy.Load(); }
            catch (Exception error)
            {
                Debug.LogError("[STARBASE-SHADER-STRIP] policy load failed: " + error.Message);
                return;
            }
            ShaderStrippingPolicy cfg = policy.shaderStripping;
            if (!cfg.enabled) { return; }

            int before = data.Count;
            int removed = 0;
            bool protectedShader = Array.IndexOf(cfg.protectedShaders, shader.name) >= 0;
            // Iterate backwards so removing a denied entry never shifts an unchecked one.
            for (int i = data.Count - 1; i >= 0; i--)
            {
                ShaderKeyword[] enabledKeywords = data[i].shaderKeywordSet.GetShaderKeywords();
                string[] keywords = new string[enabledKeywords.Length];
                for (int k = 0; k < enabledKeywords.Length; k++) { keywords[k] = enabledKeywords[k].name; }
                string reason;
                if (TryGetDeniedReason(keywords, cfg, out reason))
                {
                    data.RemoveAt(i);
                    removed++;
                }
            }
            int after = data.Count;
            Debug.Log(cfg.logPrefix + " shader=\"" + shader.name + "\" pass=" + snippetData.passType +
                " protected=" + (protectedShader ? "true" : "false") + " before=" + before + " after=" + after +
                " stripped=" + removed + " kept=" + after);
        }

        public static bool TryGetDeniedReason(string[] keywords, ShaderStrippingPolicy cfg, out string reason)
        {
            reason = null;
            if (keywords == null) { return false; }
            for (int k = 0; k < keywords.Length; k++)
            {
                string keyword = keywords[k];
                if (string.IsNullOrEmpty(keyword)) { continue; }
                if (IsKeptProtectedKeyword(keyword, cfg)) { continue; }
                if (Array.IndexOf(cfg.strippedExactKeywords, keyword) >= 0)
                {
                    reason = Classify(keyword);
                    return true;
                }
                for (int p = 0; p < cfg.strippedKeywordPrefixes.Length; p++)
                {
                    if (keyword.StartsWith(cfg.strippedKeywordPrefixes[p], StringComparison.OrdinalIgnoreCase))
                    {
                        reason = Classify(keyword);
                        return true;
                    }
                }
            }
            return false;
        }

        private static bool IsKeptProtectedKeyword(string keyword, ShaderStrippingPolicy cfg)
        {
            for (int i = 0; i < cfg.keptMainLightKeywordTokens.Length; i++)
            {
                if (keyword.IndexOf(cfg.keptMainLightKeywordTokens[i], StringComparison.OrdinalIgnoreCase) >= 0) { return true; }
            }
            for (int i = 0; i < cfg.keptTextKeywordTokens.Length; i++)
            {
                if (keyword.IndexOf(cfg.keptTextKeywordTokens[i], StringComparison.OrdinalIgnoreCase) >= 0) { return true; }
            }
            return false;
        }

        private static string Classify(string keyword)
        {
            if (keyword.StartsWith("FOG_", StringComparison.OrdinalIgnoreCase)) { return ReasonFog; }
            if (keyword.IndexOf("LIGHTMAP", StringComparison.OrdinalIgnoreCase) >= 0 ||
                keyword.IndexOf("LIGHTPROBE", StringComparison.OrdinalIgnoreCase) >= 0) { return ReasonLightmap; }
            if (keyword.IndexOf("SHADOW", StringComparison.OrdinalIgnoreCase) >= 0 ||
                keyword.IndexOf("_ADDITIONAL_LIGHT", StringComparison.OrdinalIgnoreCase) >= 0 ||
                keyword.IndexOf("_LIGHT_COOKIES", StringComparison.OrdinalIgnoreCase) >= 0) { return ReasonShadow; }
            return ReasonOther;
        }
    }
}
