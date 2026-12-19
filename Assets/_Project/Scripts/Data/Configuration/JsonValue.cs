using System;
using System.Collections.Generic;

namespace Starbase.Data.Configuration
{
    public enum JsonValueKind
    {
        Null,
        Boolean,
        Number,
        String,
        Array,
        Object
    }

    /// <summary>Small immutable-by-interface JSON DOM used by the typed config DTOs.</summary>
    public sealed class JsonValue
    {
        private readonly JsonValueKind _kind;
        private readonly bool _boolean;
        private readonly JsonNumber _number;
        private readonly string _string;
        private readonly List<JsonValue> _array;
        private readonly Dictionary<string, JsonValue> _object;

        internal JsonValue()
        {
            _kind = JsonValueKind.Null;
        }

        internal JsonValue(bool value)
        {
            _kind = JsonValueKind.Boolean;
            _boolean = value;
        }

        internal JsonValue(JsonNumber value)
        {
            _kind = JsonValueKind.Number;
            _number = value;
        }

        internal JsonValue(string value)
        {
            _kind = JsonValueKind.String;
            _string = value;
        }

        internal JsonValue(List<JsonValue> value)
        {
            _kind = JsonValueKind.Array;
            _array = value;
        }

        internal JsonValue(Dictionary<string, JsonValue> value)
        {
            _kind = JsonValueKind.Object;
            _object = value;
        }

        public JsonValueKind Kind
        {
            get { return _kind; }
        }

        public int Count
        {
            get
            {
                if (_kind == JsonValueKind.Array)
                {
                    return _array.Count;
                }

                if (_kind == JsonValueKind.Object)
                {
                    return _object.Count;
                }

                return 0;
            }
        }

        public JsonValue this[int index]
        {
            get
            {
                if (_kind != JsonValueKind.Array)
                {
                    throw new ConfigException("Expected a JSON array but found " + _kind + ".");
                }

                if (index < 0 || index >= _array.Count)
                {
                    throw new ConfigException("JSON array index " + index + " is out of range.");
                }

                return _array[index];
            }
        }

        public bool TryGetProperty(string name, out JsonValue value)
        {
            if (name == null)
            {
                throw new ArgumentNullException(nameof(name));
            }

            if (_kind == JsonValueKind.Object)
            {
                return _object.TryGetValue(name, out value);
            }

            value = null;
            return false;
        }

        public JsonValue GetProperty(string name)
        {
            if (name == null)
            {
                throw new ArgumentNullException(nameof(name));
            }

            if (_kind != JsonValueKind.Object)
            {
                throw new ConfigException("Expected a JSON object while reading property '" + name + "' but found " + _kind + ".");
            }

            JsonValue value;
            if (!_object.TryGetValue(name, out value))
            {
                throw new ConfigException("Missing required JSON property '" + name + "'.");
            }

            return value;
        }

        public string GetString()
        {
            if (_kind != JsonValueKind.String)
            {
                throw new ConfigException("Expected a JSON string but found " + _kind + ".");
            }

            return _string;
        }

        public bool GetBoolean()
        {
            if (_kind != JsonValueKind.Boolean)
            {
                throw new ConfigException("Expected a JSON boolean but found " + _kind + ".");
            }

            return _boolean;
        }

        public JsonNumber GetNumber()
        {
            if (_kind != JsonValueKind.Number)
            {
                throw new ConfigException("Expected a JSON number but found " + _kind + ".");
            }

            return _number;
        }

        public long GetInt64()
        {
            return GetNumber().ToInt64();
        }

        public int GetInt32()
        {
            return GetNumber().ToInt32();
        }

        public double GetDouble()
        {
            return GetNumber().ToDouble();
        }

        public BigDouble GetBigDouble()
        {
            return GetNumber().ToBigDouble();
        }

        public IReadOnlyList<JsonValue> GetArray()
        {
            if (_kind != JsonValueKind.Array)
            {
                throw new ConfigException("Expected a JSON array but found " + _kind + ".");
            }

            return _array;
        }

        public IReadOnlyDictionary<string, JsonValue> GetObject()
        {
            if (_kind != JsonValueKind.Object)
            {
                throw new ConfigException("Expected a JSON object but found " + _kind + ".");
            }

            return _object;
        }
    }
}
