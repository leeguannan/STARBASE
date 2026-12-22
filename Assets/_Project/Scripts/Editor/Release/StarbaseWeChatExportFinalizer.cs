using System;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace Starbase.EditorTools
{
    /// <summary>
    /// Finalizes the official converter output. The WeChat DevTools project type is
    /// independent of the WXGameKit runtime: the converter copies a template which
    /// already declares a game, but keeping this invariant here protects incremental
    /// exports and templates modified by a local tool installation.
    /// </summary>
    public static class StarbaseWeChatExportFinalizer
    {
        public const string RequiredCompileType = "game";
        public const string ProjectConfigRelativePath = "minigame/project.config.json";
        public const string RequiredAppId = "wxd0a7f1598f38eeaf";

        private static readonly Regex CompileType = new Regex(
            "(?<prefix>\"compileType\"\\s*:\\s*)\"[^\"]*\"",
            RegexOptions.CultureInvariant);
        private static readonly Regex AppId = new Regex(
            "(?<prefix>\"appid\"\\s*:\\s*)\"[^\"]*\"",
            RegexOptions.CultureInvariant);

        /// <summary>Ensures the exported project is a MiniGame, not a MiniProgram. Returns true when rewritten.</summary>
        public static bool FinalizeExport(string exportRoot)
        {
            if (string.IsNullOrWhiteSpace(exportRoot))
            {
                throw new ArgumentException("The WeChat export directory is required.", nameof(exportRoot));
            }

            string path = Path.Combine(exportRoot, "minigame", "project.config.json");
            if (!File.Exists(path))
            {
                throw new FileNotFoundException("The official WeChat export has no project.config.json.", path);
            }

            string original = File.ReadAllText(path, Encoding.UTF8);
            string updated = WithRequiredIdentity(original);
            if (string.Equals(original, updated, StringComparison.Ordinal))
            {
                return false;
            }

            string temporary = path + ".starbase.tmp";
            try
            {
                File.WriteAllText(temporary, updated, new UTF8Encoding(false));
                try
                {
                    File.Replace(temporary, path, null);
                }
                catch (PlatformNotSupportedException)
                {
                    File.Delete(path);
                    File.Move(temporary, path);
                }
            }
            finally
            {
                if (File.Exists(temporary)) { File.Delete(temporary); }
            }

            string verified = File.ReadAllText(path, Encoding.UTF8);
            if (!string.Equals(WithRequiredIdentity(verified), verified, StringComparison.Ordinal))
            {
                throw new InvalidDataException("Failed to finalize project.config.json with compileType=game and the official AppID.");
            }

            return true;
        }

        /// <summary>Rewrites the DevTools project type and official MiniGame AppID together.</summary>
        public static string WithRequiredIdentity(string json)
        {
            return WithAppId(WithGameCompileType(json), RequiredAppId);
        }

        /// <summary>Rewrites only the top-level appid string, retaining all unrelated fields and formatting.</summary>
        public static string WithAppId(string json, string appId)
        {
            if (string.IsNullOrWhiteSpace(json))
            {
                throw new InvalidDataException("project.config.json is empty.");
            }
            if (string.IsNullOrWhiteSpace(appId))
            {
                throw new ArgumentException("The official WeChat MiniGame AppID is required.", nameof(appId));
            }

            Match match = AppId.Match(json);
            if (match.Success)
            {
                string prefix = match.Groups["prefix"].Value;
                return json.Substring(0, match.Index) + prefix + "\"" + appId + "\"" + json.Substring(match.Index + match.Length);
            }

            int close = json.LastIndexOf('}');
            if (close < 0)
            {
                throw new InvalidDataException("project.config.json has no object terminator.");
            }
            int previous = close - 1;
            while (previous >= 0 && char.IsWhiteSpace(json[previous])) { previous--; }
            if (previous < 0 || json[previous] == ',')
            {
                throw new InvalidDataException("project.config.json has an invalid object prefix.");
            }
            string separator = json[previous] == '{' ? string.Empty : ",";
            string property = separator + "\n  \"appid\": \"" + appId + "\"\n";
            return json.Substring(0, close) + property + json.Substring(close);
        }

        /// <summary>Rewrites only the top-level project type; all unrelated formatting and fields are retained.</summary>
        public static string WithGameCompileType(string json)
        {
            if (string.IsNullOrWhiteSpace(json))
            {
                throw new InvalidDataException("project.config.json is empty.");
            }

            Match match = CompileType.Match(json);
            if (match.Success)
            {
                string prefix = match.Groups["prefix"].Value;
                return json.Substring(0, match.Index) + prefix + "\"" + RequiredCompileType + "\"" + json.Substring(match.Index + match.Length);
            }

            int close = json.LastIndexOf('}');
            if (close < 0)
            {
                throw new InvalidDataException("project.config.json has no object terminator.");
            }

            int previous = close - 1;
            while (previous >= 0 && char.IsWhiteSpace(json[previous])) { previous--; }
            if (previous < 0 || json[previous] == ',')
            {
                throw new InvalidDataException("project.config.json has an invalid object prefix.");
            }

            string separator = json[previous] == '{' ? string.Empty : ",";
            string property = separator + "\n  \"compileType\": \"" + RequiredCompileType + "\"\n";
            return json.Substring(0, close) + property + json.Substring(close);
        }
    }
}
