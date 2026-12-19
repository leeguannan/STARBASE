using System;
using System.Collections.Generic;
using System.Text;

namespace Starbase.Data.Configuration
{
    /// <summary>
    /// Strict RFC 8259 parser with no third-party dependencies and no file I/O.
    /// It rejects comments, trailing commas, duplicate keys and lone surrogates.
    /// </summary>
    public static class JsonParser
    {
        public const int MaxDepth = 64;

        public static JsonValue Parse(string json)
        {
            if (json == null)
            {
                throw new ArgumentNullException(nameof(json));
            }

            return new Reader(json).ParseDocument();
        }

        private sealed class Reader
        {
            private readonly string _json;
            private readonly int _length;
            private int _position;

            internal Reader(string json)
            {
                _json = json;
                _length = json.Length;
            }

            internal JsonValue ParseDocument()
            {
                SkipWhitespace();
                if (_position >= _length)
                {
                    Fail("expected a JSON value");
                }

                JsonValue value = ParseValue(0);
                SkipWhitespace();
                if (_position != _length)
                {
                    Fail("unexpected trailing content");
                }

                return value;
            }

            private JsonValue ParseValue(int depth)
            {
                if (_position >= _length)
                {
                    Fail("unexpected end of input");
                }

                char c = _json[_position];
                switch (c)
                {
                    case '{':
                        return ParseObject(depth + 1);
                    case '[':
                        return ParseArray(depth + 1);
                    case '"':
                        return new JsonValue(ParseString());
                    case 't':
                        ConsumeLiteral("true");
                        return new JsonValue(true);
                    case 'f':
                        ConsumeLiteral("false");
                        return new JsonValue(false);
                    case 'n':
                        ConsumeLiteral("null");
                        return new JsonValue();
                    default:
                        if (c == '-' || (c >= '0' && c <= '9'))
                        {
                            return new JsonValue(ParseNumber());
                        }

                        Fail("unexpected character '" + c + "'");
                        return null;
                }
            }

            private JsonValue ParseObject(int depth)
            {
                if (depth > MaxDepth)
                {
                    Fail("maximum nesting depth " + MaxDepth + " exceeded");
                }

                _position++; // {
                var result = new Dictionary<string, JsonValue>(StringComparer.Ordinal);
                SkipWhitespace();
                if (TryConsume('}'))
                {
                    return new JsonValue(result);
                }

                while (true)
                {
                    SkipWhitespace();
                    if (_position >= _length || _json[_position] != '"')
                    {
                        Fail("expected a quoted property name");
                    }

                    string key = ParseString();
                    if (result.ContainsKey(key))
                    {
                        Fail("duplicate property '" + key + "'");
                    }

                    SkipWhitespace();
                    if (!TryConsume(':'))
                    {
                        Fail("expected ':' after property name");
                    }

                    SkipWhitespace();
                    result.Add(key, ParseValue(depth));
                    SkipWhitespace();
                    if (TryConsume('}'))
                    {
                        return new JsonValue(result);
                    }

                    if (!TryConsume(','))
                    {
                        Fail("expected ',' or '}' in object");
                    }
                }
            }

            private JsonValue ParseArray(int depth)
            {
                if (depth > MaxDepth)
                {
                    Fail("maximum nesting depth " + MaxDepth + " exceeded");
                }

                _position++; // [
                var result = new List<JsonValue>();
                SkipWhitespace();
                if (TryConsume(']'))
                {
                    return new JsonValue(result);
                }

                while (true)
                {
                    SkipWhitespace();
                    result.Add(ParseValue(depth));
                    SkipWhitespace();
                    if (TryConsume(']'))
                    {
                        return new JsonValue(result);
                    }

                    if (!TryConsume(','))
                    {
                        Fail("expected ',' or ']' in array");
                    }
                }
            }

            private string ParseString()
            {
                _position++; // opening quote
                int segmentStart = _position;
                StringBuilder builder = null;
                while (_position < _length)
                {
                    char c = _json[_position++];
                    if (c == '"')
                    {
                        if (builder == null)
                        {
                            return _json.Substring(segmentStart, _position - segmentStart - 1);
                        }

                        builder.Append(_json, segmentStart, _position - segmentStart - 1);
                        return builder.ToString();
                    }

                    if (c == '\\')
                    {
                        if (builder == null)
                        {
                            builder = new StringBuilder();
                        }

                        builder.Append(_json, segmentStart, _position - segmentStart - 1);
                        if (_position >= _length)
                        {
                            Fail("unterminated escape sequence");
                        }

                        char escape = _json[_position++];
                        switch (escape)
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
                                char code = ReadHex4();
                                if (code >= '\uD800' && code <= '\uDBFF')
                                {
                                    if (_position + 1 >= _length ||
                                        _json[_position] != '\\' || _json[_position + 1] != 'u')
                                    {
                                        Fail("high surrogate must be followed by a low surrogate escape");
                                    }

                                    _position += 2;
                                    char low = ReadHex4();
                                    if (low < '\uDC00' || low > '\uDFFF')
                                    {
                                        Fail("invalid low surrogate");
                                    }

                                    builder.Append(code);
                                    builder.Append(low);
                                }
                                else if (code >= '\uDC00' && code <= '\uDFFF')
                                {
                                    Fail("unexpected low surrogate");
                                }
                                else
                                {
                                    builder.Append(code);
                                }

                                break;
                            default:
                                Fail("invalid escape sequence '\\" + escape + "'");
                                break;
                        }

                        segmentStart = _position;
                    }
                    else if (c < '\u0020')
                    {
                        Fail("unescaped control character in string");
                    }
                    // Ordinary runs are appended in batches when the next escape
                    // or the closing quote is reached.
                }

                Fail("unterminated string");
                return null;
            }

            private char ReadHex4()
            {
                if (_position + 4 > _length)
                {
                    Fail("incomplete unicode escape");
                }

                int value = 0;
                for (int i = 0; i < 4; i++)
                {
                    char c = _json[_position++];
                    int digit;
                    if (c >= '0' && c <= '9')
                    {
                        digit = c - '0';
                    }
                    else if (c >= 'a' && c <= 'f')
                    {
                        digit = c - 'a' + 10;
                    }
                    else if (c >= 'A' && c <= 'F')
                    {
                        digit = c - 'A' + 10;
                    }
                    else
                    {
                        Fail("invalid hexadecimal digit in unicode escape");
                        digit = 0;
                    }

                    value = (value << 4) | digit;
                }

                return (char)value;
            }

            private JsonNumber ParseNumber()
            {
                int start = _position;
                if (_json[_position] == '-')
                {
                    _position++;
                    if (_position >= _length)
                    {
                        Fail("expected a digit after '-'");
                    }
                }

                if (_json[_position] == '0')
                {
                    _position++;
                }
                else if (_json[_position] >= '1' && _json[_position] <= '9')
                {
                    _position++;
                    ConsumeDigits();
                }
                else
                {
                    Fail("invalid number");
                }

                if (_position < _length && _json[_position] == '.')
                {
                    _position++;
                    if (_position >= _length || !IsDigit(_json[_position]))
                    {
                        Fail("expected digits after decimal point");
                    }

                    ConsumeDigits();
                }

                if (_position < _length && (_json[_position] == 'e' || _json[_position] == 'E'))
                {
                    _position++;
                    if (_position < _length && (_json[_position] == '+' || _json[_position] == '-'))
                    {
                        _position++;
                    }

                    if (_position >= _length || !IsDigit(_json[_position]))
                    {
                        Fail("expected digits in exponent");
                    }

                    ConsumeDigits();
                }

                return new JsonNumber(_json.Substring(start, _position - start));
            }

            private void ConsumeDigits()
            {
                while (_position < _length && IsDigit(_json[_position]))
                {
                    _position++;
                }
            }

            private static bool IsDigit(char value)
            {
                return value >= '0' && value <= '9';
            }

            private void ConsumeLiteral(string literal)
            {
                if (_position + literal.Length > _length ||
                    string.CompareOrdinal(_json, _position, literal, 0, literal.Length) != 0)
                {
                    Fail("invalid literal");
                }

                _position += literal.Length;
            }

            private bool TryConsume(char expected)
            {
                if (_position < _length && _json[_position] == expected)
                {
                    _position++;
                    return true;
                }

                return false;
            }

            private void SkipWhitespace()
            {
                while (_position < _length)
                {
                    char c = _json[_position];
                    if (c == ' ' || c == '\t' || c == '\n' || c == '\r')
                    {
                        _position++;
                    }
                    else
                    {
                        return;
                    }
                }
            }

            private void Fail(string message)
            {
                throw new ConfigException("Invalid JSON at position " + _position + ": " + message + ".");
            }
        }
    }
}
