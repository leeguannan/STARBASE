using System.Collections.Generic;

namespace UnityEngine
{
    /// <summary>Base type for assets returned by the YooAsset contract double.</summary>
    public class Object
    {
    }

    /// <summary>Minimal Editor API surface used by the platform contract harness.</summary>
    public static class PlayerPrefs
    {
        private static readonly Dictionary<string, string> Values =
            new Dictionary<string, string>();

        public static void SetString(string key, string value)
        {
            Values[key] = value;
        }

        public static string GetString(string key, string defaultValue)
        {
            return Values.TryGetValue(key, out string value) ? value : defaultValue;
        }

        public static string GetString(string key)
        {
            return GetString(key, "");
        }

        public static void DeleteAll()
        {
            Values.Clear();
        }
    }

    /// <summary>Captures diagnostics instead of requiring a Unity player or logger.</summary>
    public static class Debug
    {
        public static readonly List<string> Lines = new List<string>();

        public static void Clear()
        {
            Lines.Clear();
        }

        public static void Log(object message)
        {
            Lines.Add(string.Concat("LOG ", message));
        }

        public static void LogWarning(object message)
        {
            Lines.Add(string.Concat("WARNING ", message));
        }

        public static void LogError(object message)
        {
            Lines.Add(string.Concat("ERROR ", message));
        }
    }
}
