using System;
using System.Globalization;

namespace Starbase.Data.Configuration
{
    /// <summary>
    /// A validated JSON number token. Keeping the lexical form until a DTO asks
    /// for a CLR type prevents premature precision loss and accepts 1e308+.
    /// </summary>
    public readonly struct JsonNumber
    {
        private readonly string _raw;

        internal JsonNumber(string raw)
        {
            _raw = raw;
        }

        public string Raw
        {
            get { return _raw ?? string.Empty; }
        }

        public double ToDouble()
        {
            try
            {
                return double.Parse(Raw, NumberStyles.Float, CultureInfo.InvariantCulture);
            }
            catch (FormatException exception)
            {
                throw new ConfigException("Invalid JSON number '" + Raw + "'.", exception);
            }
            catch (OverflowException)
            {
                // Mono and .NET differ on whether an out-of-range decimal literal throws or
                // produces an infinity. Normalize both runtimes to IEEE-754 overflow semantics;
                // DTO validators reject non-finite doubles where a bounded value is required.
                return Raw.Length > 0 && Raw[0] == '-' ? double.NegativeInfinity : double.PositiveInfinity;
            }
        }

        public BigDouble ToBigDouble()
        {
            string raw = Raw;
            int cursor = 0;
            bool negative = raw.Length > 0 && raw[0] == '-';
            if (negative)
            {
                cursor++;
            }

            int exponentMarker = raw.IndexOfAny(new[] { 'e', 'E' }, cursor);
            int coefficientEnd = exponentMarker < 0 ? raw.Length : exponentMarker;
            int decimalPoint = raw.IndexOf('.', cursor);
            if (decimalPoint < 0 || decimalPoint > coefficientEnd)
            {
                decimalPoint = coefficientEnd;
            }

            int significantCount = 0;
            int firstSignificant = -1;
            int digitsSeen = 0;
            var significant = new char[18];
            for (int i = cursor; i < coefficientEnd; i++)
            {
                char c = raw[i];
                if (c == '.')
                {
                    continue;
                }

                if (firstSignificant < 0)
                {
                    if (c == '0')
                    {
                        digitsSeen++;
                        continue;
                    }

                    firstSignificant = digitsSeen;
                }

                if (significantCount < significant.Length)
                {
                    significant[significantCount++] = c;
                }

                digitsSeen++;
            }

            if (firstSignificant < 0)
            {
                return BigDouble.Zero;
            }

            long explicitExponent = 0L;
            if (exponentMarker >= 0)
            {
                string exponentText = raw.Substring(exponentMarker + 1);
                if (!long.TryParse(exponentText, NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture,
                        out explicitExponent))
                {
                    bool positiveExponent = exponentText.Length == 0 || exponentText[0] != '-';
                    if (positiveExponent)
                    {
                        return negative ? BigDouble.NegativeInfinity : BigDouble.PositiveInfinity;
                    }

                    return BigDouble.Zero;
                }
            }

            int digitsBeforePoint = decimalPoint - cursor;
            long decimalOffset = (long)digitsBeforePoint - firstSignificant - 1L;
            long decimalExponent;
            try
            {
                decimalExponent = checked(explicitExponent + decimalOffset);
            }
            catch (OverflowException)
            {
                return explicitExponent > 0L
                    ? (negative ? BigDouble.NegativeInfinity : BigDouble.PositiveInfinity)
                    : BigDouble.Zero;
            }

            string mantissaText = significantCount == 1
                ? significant[0].ToString()
                : significant[0] + "." + new string(significant, 1, significantCount - 1);
            double mantissa = double.Parse(mantissaText, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture);
            return BigDouble.Normalize(negative ? -mantissa : mantissa, decimalExponent);
        }

        public long ToInt64()
        {
            long value;
            if (!long.TryParse(Raw, NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out value))
            {
                throw new ConfigException("JSON number '" + Raw + "' must be an integer in the Int64 range.");
            }

            return value;
        }

        public int ToInt32()
        {
            int value;
            if (!int.TryParse(Raw, NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out value))
            {
                throw new ConfigException("JSON number '" + Raw + "' must be an integer in the Int32 range.");
            }

            return value;
        }

        public override string ToString()
        {
            return Raw;
        }
    }
}
