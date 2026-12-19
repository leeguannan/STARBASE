using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using NUnit.Framework;

namespace Starbase.Tests.EditMode
{
    /// <summary>
    /// EditMode gate for APFS case-insensitivity: config asset references and
    /// on-disk entry names must agree by ordinal comparison, and every project
    /// path must be plain ASCII without whitespace.
    /// </summary>
    [TestFixture]
    public sealed class AssetCaseSensitivityTests
    {
        private static readonly Regex JsonStringPattern =
            new Regex("\"((?:\\\\.|[^\"\\\\])*)\"", RegexOptions.Compiled | RegexOptions.CultureInvariant);

        private static readonly string[] GeneratedDirectoryNames =
        {
            ".git",
            ".vs",
            "node_modules",
            "Library",
            "Temp",
            "Logs",
            "obj",
            "bin",
            "dist",
            "TestResults",
            "coverage",
            ".tmp"
        };

        private string _projectRoot;
        private string _configDirectory;

        [OneTimeSetUp]
        public void OneTimeSetUp()
        {
            _projectRoot = ResolveProjectRoot();
            _configDirectory = Path.Combine(Path.Combine(Path.Combine(_projectRoot, "Assets"), "_Project"), "Configs");
            Assert.That(Directory.Exists(_configDirectory), Is.True,
                "Missing config directory: " + _configDirectory);
        }

        [Test]
        public void ConfigAssetReferences_MatchDiskPathsWithExactCasing()
        {
            List<string> configFiles = FindConfigJsonFiles(_configDirectory);
            Assert.That(configFiles.Count, Is.GreaterThan(0),
                "Expected at least one JSON config under Assets/_Project/Configs.");

            var failures = new List<string>();
            var checkedReferences = 0;

            foreach (string configFile in configFiles)
            {
                string json = File.ReadAllText(configFile, Encoding.UTF8);
                string configName = ToProjectRelative(configFile);

                foreach (Match match in JsonStringPattern.Matches(json))
                {
                    if (IsJsonPropertyName(json, match.Index + match.Length))
                    {
                        continue;
                    }

                    string value = DecodeJsonString(match.Groups[1].Value);
                    if (!value.StartsWith("Assets/", StringComparison.OrdinalIgnoreCase))
                    {
                        continue;
                    }

                    checkedReferences++;
                    string problem = FindPathProblem(value);
                    if (problem != null)
                    {
                        int line = 1;
                        for (int i = 0; i < match.Index; i++)
                        {
                            if (json[i] == '\n')
                            {
                                line++;
                            }
                        }

                        failures.Add(configName + ":" + line + " -> '" + value + "': " + problem);
                    }
                }
            }

            Assert.That(checkedReferences, Is.GreaterThan(0),
                "Configs must contain at least one project-relative Assets/... reference.");
            Assert.That(failures, Is.Empty,
                "Asset references must match on-disk paths with exact casing:\n" + string.Join("\n", failures.ToArray()));
        }

        [Test]
        public void ProjectEntryNames_UseAsciiWithoutWhitespace()
        {
            var violations = new List<string>();

            foreach (string entry in EnumerateProjectEntries())
            {
                string relative = ToProjectRelative(entry);
                for (int i = 0; i < relative.Length; i++)
                {
                    char c = relative[i];
                    if (c > 0x7f || char.IsWhiteSpace(c))
                    {
                        violations.Add(relative + " (U+" + ((int)c).ToString("X4", CultureInfo.InvariantCulture) + ")");
                        break;
                    }
                }
            }

            Assert.That(violations, Is.Empty,
                "Project paths must use ASCII English characters only and no whitespace:\n" +
                string.Join("\n", violations.ToArray()));
        }

        [Test]
        public void ProjectEntryNames_HaveNoCaseInsensitiveCollisions()
        {
            var collisions = new List<string>();

            foreach (string entry in EnumerateProjectEntries())
            {
                if (!Directory.Exists(entry))
                {
                    continue;
                }

                string[] children = Directory.GetFileSystemEntries(entry);
                var names = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                foreach (string child in children)
                {
                    string name = Path.GetFileName(child);
                    string existing;
                    if (names.TryGetValue(name, out existing))
                    {
                        if (!string.Equals(existing, name, StringComparison.Ordinal))
                        {
                            collisions.Add(ToProjectRelative(entry) + ": '" + existing + "' vs '" + name + "'");
                        }
                    }
                    else
                    {
                        names.Add(name, name);
                    }
                }
            }

            Assert.That(collisions, Is.Empty,
                "Paths differing only by letter case break on case-insensitive macOS volumes:\n" +
                string.Join("\n", collisions.ToArray()));
        }

        private string FindPathProblem(string projectRelativePath)
        {
            if (projectRelativePath.IndexOf('\\') >= 0)
            {
                return "backslash separators are not accepted; use forward slashes";
            }

            string[] segments = projectRelativePath.Split('/');
            string current = _projectRoot;

            for (int i = 0; i < segments.Length; i++)
            {
                string segment = segments[i];
                if (segment.Length == 0 || segment == "." || segment == "..")
                {
                    return "empty, '.' or '..' path segments are not accepted";
                }

                string exact = null;
                string caseInsensitiveMatch = null;
                foreach (string entry in Directory.GetFileSystemEntries(current))
                {
                    string name = Path.GetFileName(entry);
                    if (string.Equals(name, segment, StringComparison.Ordinal))
                    {
                        exact = entry;
                        break;
                    }

                    if (caseInsensitiveMatch == null &&
                        string.Equals(name, segment, StringComparison.OrdinalIgnoreCase))
                    {
                        caseInsensitiveMatch = entry;
                    }
                }

                if (exact == null)
                {
                    if (caseInsensitiveMatch != null)
                    {
                        return "case mismatch at segment '" + segment + "' (disk name is '" +
                               Path.GetFileName(caseInsensitiveMatch) + "')";
                    }

                    return "missing on-disk segment '" + segment + "'";
                }

                bool isLast = i == segments.Length - 1;
                if (!isLast && !Directory.Exists(exact))
                {
                    return "segment '" + segment + "' is not a directory";
                }

                if (isLast && !File.Exists(exact))
                {
                    return "final segment '" + segment + "' is not a file";
                }

                current = exact;
            }

            return null;
        }

        private IEnumerable<string> EnumerateProjectEntries()
        {
            var pending = new Stack<string>();
            pending.Push(_projectRoot);

            while (pending.Count > 0)
            {
                string directory = pending.Pop();
                string[] entries;
                try
                {
                    entries = Directory.GetFileSystemEntries(directory);
                }
                catch (UnauthorizedAccessException)
                {
                    continue;
                }

                foreach (string entry in entries)
                {
                    string relative = ToProjectRelative(entry);
                    if (IsExcluded(relative))
                    {
                        continue;
                    }

                    yield return entry;
                    if (Directory.Exists(entry) && !IsReparsePoint(entry))
                    {
                        pending.Push(entry);
                    }
                }
            }
        }

        private static bool IsExcluded(string projectRelativePath)
        {
            // docs/ holds the architect's Chinese-language specs; it is the only
            // intentional non-English path and is not part of the game package.
            if (projectRelativePath == "docs" || projectRelativePath.StartsWith("docs/", StringComparison.Ordinal))
            {
                return true;
            }

            string[] segments = projectRelativePath.Split('/');
            foreach (string segment in segments)
            {
                for (int i = 0; i < GeneratedDirectoryNames.Length; i++)
                {
                    if (string.Equals(segment, GeneratedDirectoryNames[i], StringComparison.Ordinal))
                    {
                        return true;
                    }
                }
            }

            return false;
        }

        private static bool IsReparsePoint(string path)
        {
            try
            {
                FileAttributes attributes = File.GetAttributes(path);
                return (attributes & FileAttributes.ReparsePoint) != 0;
            }
            catch (IOException)
            {
                return true;
            }
        }

        private static List<string> FindConfigJsonFiles(string directory)
        {
            var files = new List<string>();
            foreach (string path in Directory.GetFiles(directory, "*", SearchOption.AllDirectories))
            {
                if (string.Equals(Path.GetExtension(path), ".json", StringComparison.OrdinalIgnoreCase))
                {
                    files.Add(path);
                }
            }

            files.Sort(StringComparer.Ordinal);
            return files;
        }

        private static bool IsJsonPropertyName(string json, int indexAfterLiteral)
        {
            int i = indexAfterLiteral;
            while (i < json.Length && char.IsWhiteSpace(json[i]))
            {
                i++;
            }

            return i < json.Length && json[i] == ':';
        }

        private static string DecodeJsonString(string raw)
        {
            if (raw.IndexOf('\\') < 0)
            {
                return raw;
            }

            var builder = new StringBuilder(raw.Length);
            for (int i = 0; i < raw.Length; i++)
            {
                char c = raw[i];
                if (c != '\\')
                {
                    builder.Append(c);
                    continue;
                }

                i++;
                if (i >= raw.Length)
                {
                    break;
                }

                switch (raw[i])
                {
                    case '"':
                        builder.Append('"');
                        break;
                    case '\\':
                        builder.Append('\\');
                        break;
                    case '/':
                        builder.Append('/');
                        break;
                    case 'b':
                        builder.Append('\b');
                        break;
                    case 'f':
                        builder.Append('\f');
                        break;
                    case 'n':
                        builder.Append('\n');
                        break;
                    case 'r':
                        builder.Append('\r');
                        break;
                    case 't':
                        builder.Append('\t');
                        break;
                    case 'u':
                        if (i + 4 < raw.Length)
                        {
                            int code;
                            if (int.TryParse(raw.Substring(i + 1, 4), NumberStyles.HexNumber,
                                    CultureInfo.InvariantCulture, out code))
                            {
                                builder.Append((char)code);
                                i += 4;
                            }
                        }

                        break;
                    default:
                        builder.Append(raw[i]);
                        break;
                }
            }

            return builder.ToString();
        }

        private static string ResolveProjectRoot()
        {
#if UNITY_EDITOR
            return Path.GetFullPath(Path.Combine(UnityEngine.Application.dataPath, ".."));
#else
            var starts = new[]
            {
                AppDomain.CurrentDomain.BaseDirectory,
                Directory.GetCurrentDirectory()
            };

            foreach (string start in starts)
            {
                if (string.IsNullOrEmpty(start))
                {
                    continue;
                }

                DirectoryInfo directory = new DirectoryInfo(start);
                while (directory != null)
                {
                    string configs = Path.Combine(Path.Combine(Path.Combine(directory.FullName, "Assets"),
                        "_Project"), "Configs");
                    if (Directory.Exists(configs))
                    {
                        return directory.FullName;
                    }

                    directory = directory.Parent;
                }
            }

            throw new InvalidOperationException(
                "Unable to locate the STARBASE project root (expected Assets/_Project/Configs).");
#endif
        }

        private string ToProjectRelative(string absolutePath)
        {
            string root = _projectRoot;
            if (root == null)
            {
                return absolutePath.Replace('\\', '/');
            }

            string prefix = root.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) +
                            Path.DirectorySeparatorChar;
            if (absolutePath.StartsWith(prefix, StringComparison.Ordinal))
            {
                return absolutePath.Substring(prefix.Length).Replace('\\', '/');
            }

            return absolutePath.Replace('\\', '/');
        }
    }
}
