using System;

namespace Starbase.Data.Configuration
{
    /// <summary>Raised when a JSON document is malformed or violates a config schema.</summary>
    public sealed class ConfigException : Exception
    {
        public ConfigException(string message)
            : base(message)
        {
        }

        public ConfigException(string message, Exception innerException)
            : base(message, innerException)
        {
        }
    }
}
