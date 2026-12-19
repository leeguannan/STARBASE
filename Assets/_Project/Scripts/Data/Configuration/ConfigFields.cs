using System;
using System.Collections.Generic;

namespace Starbase.Data.Configuration
{
    /// <summary>Typed field access and path-aware diagnostics shared by all table loaders.</summary>
    internal static class ConfigFields
    {
        internal static JsonValue Object(JsonValue value, string path)
        {
            if (value == null || value.Kind != JsonValueKind.Object)
            {
                Fail(path, "must be a JSON object");
            }

            return value;
        }

        internal static IReadOnlyList<JsonValue> Array(JsonValue value, string path)
        {
            if (value == null || value.Kind != JsonValueKind.Array)
            {
                Fail(path, "must be a JSON array");
            }

            return value.GetArray();
        }

        internal static JsonValue Required(JsonValue owner, string name, string path)
        {
            Object(owner, path);
            JsonValue value;
            if (!owner.TryGetProperty(name, out value))
            {
                Fail(path + "." + name, "is required");
            }

            if (value.Kind == JsonValueKind.Null)
            {
                Fail(path + "." + name, "must not be null");
            }

            return value;
        }

        internal static JsonValue Optional(JsonValue owner, string name)
        {
            Object(owner, "object");
            JsonValue value;
            if (!owner.TryGetProperty(name, out value) || value.Kind == JsonValueKind.Null)
            {
                return null;
            }

            return value;
        }

        internal static string String(JsonValue owner, string name, string path)
        {
            JsonValue value = Required(owner, name, path);
            try
            {
                return value.GetString();
            }
            catch (ConfigException exception)
            {
                throw new ConfigException(path + "." + name + ": " + exception.Message, exception);
            }
        }

        internal static string OptionalString(JsonValue owner, string name, string path, string fallback)
        {
            JsonValue value = Optional(owner, name);
            if (value == null)
            {
                return fallback;
            }

            try
            {
                return value.GetString();
            }
            catch (ConfigException exception)
            {
                throw new ConfigException(path + "." + name + ": " + exception.Message, exception);
            }
        }

        internal static bool Bool(JsonValue owner, string name, string path)
        {
            JsonValue value = Required(owner, name, path);
            try
            {
                return value.GetBoolean();
            }
            catch (ConfigException exception)
            {
                throw new ConfigException(path + "." + name + ": " + exception.Message, exception);
            }
        }

        internal static int Int(JsonValue owner, string name, string path)
        {
            JsonValue value = Required(owner, name, path);
            try
            {
                return value.GetInt32();
            }
            catch (ConfigException exception)
            {
                throw new ConfigException(path + "." + name + ": " + exception.Message, exception);
            }
        }

        internal static long Long(JsonValue owner, string name, string path)
        {
            JsonValue value = Required(owner, name, path);
            try
            {
                return value.GetInt64();
            }
            catch (ConfigException exception)
            {
                throw new ConfigException(path + "." + name + ": " + exception.Message, exception);
            }
        }

        internal static double Double(JsonValue owner, string name, string path)
        {
            JsonValue value = Required(owner, name, path);
            try
            {
                double result = value.GetDouble();
                if (double.IsNaN(result) || double.IsInfinity(result))
                {
                    Fail(path + "." + name, "must be a finite number");
                }

                return result;
            }
            catch (ConfigException exception)
            {
                if (exception.Message.StartsWith(path + ".", StringComparison.Ordinal))
                {
                    throw;
                }

                throw new ConfigException(path + "." + name + ": " + exception.Message, exception);
            }
        }

        internal static BigDouble Big(JsonValue owner, string name, string path)
        {
            JsonValue value = Required(owner, name, path);
            try
            {
                BigDouble result = value.GetBigDouble();
                if (!result.IsFinite)
                {
                    Fail(path + "." + name, "must be a finite number");
                }

                return result;
            }
            catch (ConfigException exception)
            {
                if (exception.Message.StartsWith(path + ".", StringComparison.Ordinal))
                {
                    throw;
                }

                throw new ConfigException(path + "." + name + ": " + exception.Message, exception);
            }
        }

        internal static string NonEmpty(string value, string path)
        {
            if (string.IsNullOrWhiteSpace(value))
            {
                Fail(path, "must not be empty");
            }

            return value;
        }

        internal static double GreaterThan(double value, double lowerBound, string path)
        {
            if (!(value > lowerBound))
            {
                Fail(path, "must be greater than " + lowerBound.ToString(System.Globalization.CultureInfo.InvariantCulture));
            }

            return value;
        }

        internal static double AtLeast(double value, double lowerBound, string path)
        {
            if (!(value >= lowerBound))
            {
                Fail(path, "must be at least " + lowerBound.ToString(System.Globalization.CultureInfo.InvariantCulture));
            }

            return value;
        }

        internal static double InRange(double value, double lowerBound, double upperBound, string path)
        {
            if (!(value >= lowerBound && value <= upperBound))
            {
                Fail(path, "must be between " + lowerBound.ToString(System.Globalization.CultureInfo.InvariantCulture) +
                    " and " + upperBound.ToString(System.Globalization.CultureInfo.InvariantCulture));
            }

            return value;
        }

        internal static int AtLeast(int value, int lowerBound, string path)
        {
            if (value < lowerBound)
            {
                Fail(path, "must be at least " + lowerBound);
            }

            return value;
        }

        internal static long AtLeast(long value, long lowerBound, string path)
        {
            if (value < lowerBound)
            {
                Fail(path, "must be at least " + lowerBound);
            }

            return value;
        }

        internal static BigDouble Positive(BigDouble value, string path)
        {
            if (!value.IsFinite || !(value > BigDouble.Zero))
            {
                Fail(path, "must be a finite value greater than zero");
            }

            return value;
        }

        internal static void Fail(string path, string message)
        {
            throw new ConfigException(path + ": " + message + ".");
        }
    }
}
