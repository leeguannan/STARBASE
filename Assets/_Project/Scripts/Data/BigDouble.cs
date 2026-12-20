using System;
using System.Globalization;
using System.Text;

namespace Starbase.Data
{
    /// <summary>
    /// Immutable base-10 scientific number: sign * Mantissa * 10^Exponent.
    /// Non-zero finite values keep 1 &lt;= |Mantissa| &lt; 10. Zero is canonical
    /// (0, 0); IEEE-style NaN and infinities are explicit sentinels so a bad
    /// economic calculation can never masquerade as a finite balance.
    /// </summary>
    public readonly struct BigDouble : IEquatable<BigDouble>, IComparable<BigDouble>, IComparable
    {
        private const double LongUpperExclusive = 9223372036854775808.0; // 2^63 as a double
        private const int MaxSuffixGroup = 680; // K/M/B/T then aa..zz
        private static readonly string[] Suffixes = BuildSuffixes();

        private readonly double _mantissa;
        private readonly long _exponent;

        private BigDouble(double mantissa, long exponent)
        {
            _mantissa = mantissa;
            _exponent = exponent;
        }

        public double Mantissa
        {
            get { return _mantissa; }
        }

        public long Exponent
        {
            get { return _exponent; }
        }

        public static BigDouble Zero
        {
            get { return default(BigDouble); }
        }

        public static BigDouble One
        {
            get { return new BigDouble(1.0, 0); }
        }

        public static BigDouble NaN
        {
            get { return new BigDouble(double.NaN, 0); }
        }

        public static BigDouble PositiveInfinity
        {
            get { return new BigDouble(double.PositiveInfinity, 0); }
        }

        public static BigDouble NegativeInfinity
        {
            get { return new BigDouble(double.NegativeInfinity, 0); }
        }

        public bool IsZero
        {
            get { return _mantissa == 0.0; }
        }

        public bool IsNaN
        {
            get { return double.IsNaN(_mantissa); }
        }

        public bool IsInfinity
        {
            get { return double.IsInfinity(_mantissa); }
        }

        public bool IsFinite
        {
            get { return !double.IsNaN(_mantissa) && !double.IsInfinity(_mantissa); }
        }

        /// <summary>Returns -1, 0 or 1; NaN has no sign and returns 0.</summary>
        public int Sign
        {
            get
            {
                if (IsNaN || _mantissa == 0.0)
                {
                    return 0;
                }

                return _mantissa < 0.0 ? -1 : 1;
            }
        }

        public static BigDouble FromDouble(double value)
        {
            return Normalize(value, 0);
        }

        public static BigDouble FromLong(long value)
        {
            return Normalize(value, 0);
        }

        /// <summary>Rebuilds a normalized value from persisted decimal components without double rounding.</summary>
        public static BigDouble FromComponents(double mantissa, long exponent)
        {
            if (double.IsNaN(mantissa) || double.IsInfinity(mantissa))
            {
                throw new ArgumentOutOfRangeException(nameof(mantissa), "Mantissa must be finite.");
            }
            return Normalize(mantissa, exponent);
        }

        public static BigDouble FromInt(int value)
        {
            return Normalize(value, 0);
        }

        public static BigDouble Abs(BigDouble value)
        {
            if (value.IsNaN)
            {
                return NaN;
            }

            if (value._mantissa < 0.0)
            {
                return new BigDouble(-value._mantissa, value._exponent);
            }

            return value;
        }

        public double ToDouble()
        {
            if (!IsFinite)
            {
                return _mantissa;
            }

            if (IsZero)
            {
                return 0.0;
            }

            if (_exponent > 308L)
            {
                return _mantissa < 0.0 ? double.NegativeInfinity : double.PositiveInfinity;
            }

            if (_exponent < -324L)
            {
                return 0.0;
            }

            return _mantissa * Math.Pow(10.0, _exponent);
        }

        public static implicit operator BigDouble(double value)
        {
            return FromDouble(value);
        }

        public static explicit operator double(BigDouble value)
        {
            return value.ToDouble();
        }

        public static BigDouble operator +(BigDouble left, BigDouble right)
        {
            if (left.IsNaN || right.IsNaN)
            {
                return NaN;
            }

            if (left.IsInfinity || right.IsInfinity)
            {
                if (left.IsInfinity && right.IsInfinity && left._mantissa != right._mantissa)
                {
                    return NaN;
                }

                return left.IsInfinity ? left : right;
            }

            if (left.IsZero)
            {
                return right;
            }

            if (right.IsZero)
            {
                return left;
            }

            BigDouble high;
            BigDouble low;
            if (left._exponent > right._exponent ||
                (left._exponent == right._exponent && Math.Abs(left._mantissa) >= Math.Abs(right._mantissa)))
            {
                high = left;
                low = right;
            }
            else
            {
                high = right;
                low = left;
            }

            long delta;
            try
            {
                delta = checked(high._exponent - low._exponent);
            }
            catch (OverflowException)
            {
                return high;
            }

            if (delta > 308L)
            {
                return high;
            }

            if (delta > 0L)
            {
                double alignedLow = low._mantissa * Math.Pow(10.0, -delta);
                double combined = high._mantissa + alignedLow;
                if (combined == 0.0)
                {
                    return Zero;
                }

                return Normalize(combined, high._exponent);
            }

            double sum = high._mantissa + low._mantissa;
            if (sum == 0.0)
            {
                return Zero;
            }

            return Normalize(sum, high._exponent);
        }

        public static BigDouble operator -(BigDouble value)
        {
            if (value.IsNaN || value.IsZero)
            {
                return value;
            }

            return new BigDouble(-value._mantissa, value._exponent);
        }

        public static BigDouble operator -(BigDouble left, BigDouble right)
        {
            return left + -right;
        }

        public static BigDouble operator *(BigDouble left, BigDouble right)
        {
            if (left.IsNaN || right.IsNaN)
            {
                return NaN;
            }

            if (left.IsInfinity || right.IsInfinity)
            {
                if (left.IsZero || right.IsZero)
                {
                    return NaN;
                }

                bool negative = left.Sign != right.Sign;
                return negative ? NegativeInfinity : PositiveInfinity;
            }

            if (left.IsZero || right.IsZero)
            {
                return Zero;
            }

            double product = left._mantissa * right._mantissa;
            long exponent;
            try
            {
                exponent = checked(left._exponent + right._exponent);
            }
            catch (OverflowException)
            {
                return product < 0.0 ? NegativeInfinity : PositiveInfinity;
            }

            return Normalize(product, exponent);
        }

        public static BigDouble operator /(BigDouble left, BigDouble right)
        {
            if (left.IsNaN || right.IsNaN)
            {
                return NaN;
            }

            if (right.IsZero)
            {
                if (left.IsZero)
                {
                    return NaN;
                }

                return left.Sign < 0 ? NegativeInfinity : PositiveInfinity;
            }

            if (left.IsInfinity)
            {
                if (right.IsInfinity)
                {
                    return NaN;
                }

                return left.Sign != right.Sign ? NegativeInfinity : PositiveInfinity;
            }

            if (right.IsInfinity || left.IsZero)
            {
                return Zero;
            }

            double quotient = left._mantissa / right._mantissa;
            long exponent;
            try
            {
                exponent = checked(left._exponent - right._exponent);
            }
            catch (OverflowException)
            {
                bool overflows = left._exponent >= 0L && right._exponent <= 0L;
                if (quotient < 0.0)
                {
                    return overflows ? NegativeInfinity : Zero;
                }

                return overflows ? PositiveInfinity : Zero;
            }

            BigDouble result = Normalize(quotient, exponent);
            if (result.IsInfinity)
            {
                return quotient < 0.0 ? NegativeInfinity : PositiveInfinity;
            }

            return result;
        }

        public BigDouble Pow(double exponent)
        {
            return Pow(this, exponent);
        }

        public static BigDouble Pow(BigDouble value, double exponent)
        {
            if (exponent == 0.0)
            {
                return One;
            }

            if (value.IsNaN || double.IsNaN(exponent))
            {
                return NaN;
            }

            if (value.IsZero)
            {
                return exponent > 0.0 ? Zero : PositiveInfinity;
            }

            if (double.IsInfinity(exponent))
            {
                BigDouble magnitude = Abs(value);
                int comparison = magnitude.CompareTo(One);
                if (comparison == 0)
                {
                    return One;
                }

                if (comparison > 0)
                {
                    return exponent > 0.0 ? PositiveInfinity : Zero;
                }

                return exponent > 0.0 ? Zero : PositiveInfinity;
            }

            if (value.IsInfinity)
            {
                bool negativeInfinity = value.Sign < 0 && IsOddInteger(exponent);
                if (exponent > 0.0)
                {
                    return negativeInfinity ? NegativeInfinity : PositiveInfinity;
                }

                return Zero;
            }

            bool negativeBase = value._mantissa < 0.0;
            bool integerExponent = exponent == Math.Truncate(exponent);
            if (negativeBase && !integerExponent)
            {
                return NaN;
            }

            if (integerExponent && exponent >= -LongUpperExclusive && exponent < LongUpperExclusive)
            {
                return PowInteger(value, (long)exponent);
            }

            double absoluteMantissa = Math.Abs(value._mantissa);
            if (absoluteMantissa == 1.0)
            {
                return negativeBase && IsOddInteger(exponent) ? -One : One;
            }

            double log10 = Math.Log10(absoluteMantissa) + (double)value._exponent;
            double resultExponent = exponent * log10;
            bool negativeResult = negativeBase && IsOddInteger(exponent);

            if (double.IsNaN(resultExponent))
            {
                return NaN;
            }

            if (resultExponent >= (double)long.MaxValue)
            {
                return negativeResult ? NegativeInfinity : PositiveInfinity;
            }

            if (resultExponent <= (double)long.MinValue)
            {
                return Zero;
            }

            long decimalExponent = (long)Math.Floor(resultExponent);
            double fraction = resultExponent - (double)decimalExponent;
            double resultMantissa = Math.Pow(10.0, fraction);
            if (negativeResult)
            {
                resultMantissa = -resultMantissa;
            }

            return Normalize(resultMantissa, decimalExponent);
        }

        private static BigDouble PowInteger(BigDouble value, long exponent)
        {
            if (exponent == 0L)
            {
                return One;
            }

            bool reciprocal = exponent < 0L;
            ulong power = reciprocal
                ? unchecked((ulong)(-(exponent + 1L)) + 1UL)
                : (ulong)exponent;

            BigDouble result = One;
            BigDouble factor = value;
            while (power > 0UL)
            {
                if ((power & 1UL) != 0UL)
                {
                    result *= factor;
                }

                power >>= 1;
                if (power > 0UL)
                {
                    factor *= factor;
                }
            }

            return reciprocal ? One / result : result;
        }

        private static bool IsOddInteger(double value)
        {
            if (value != Math.Truncate(value) || double.IsInfinity(value))
            {
                return false;
            }

            const double ExactIntegerLimit = 9007199254740992.0; // 2^53
            if (value >= ExactIntegerLimit || value <= -ExactIntegerLimit)
            {
                return false; // Every representable integer in this range is even.
            }

            return ((long)value & 1L) != 0L;
        }

        public static bool operator ==(BigDouble left, BigDouble right)
        {
            return left.Equals(right);
        }

        public static bool operator !=(BigDouble left, BigDouble right)
        {
            return !left.Equals(right);
        }

        public static bool operator <(BigDouble left, BigDouble right)
        {
            return left.CompareTo(right) < 0;
        }

        public static bool operator >(BigDouble left, BigDouble right)
        {
            return left.CompareTo(right) > 0;
        }

        public static bool operator <=(BigDouble left, BigDouble right)
        {
            return left.CompareTo(right) <= 0;
        }

        public static bool operator >=(BigDouble left, BigDouble right)
        {
            return left.CompareTo(right) >= 0;
        }

        public bool Equals(BigDouble other)
        {
            if (IsNaN)
            {
                return other.IsNaN;
            }

            if (other.IsNaN)
            {
                return false;
            }

            return _mantissa.Equals(other._mantissa) && _exponent == other._exponent;
        }

        public override bool Equals(object obj)
        {
            return obj is BigDouble && Equals((BigDouble)obj);
        }

        public override int GetHashCode()
        {
            unchecked
            {
                int hash = DoubleHash(_mantissa);
                return (hash * 397) ^ _exponent.GetHashCode();
            }
        }

        private static int DoubleHash(double value)
        {
            // Preserve the canonical NaN hash while keeping this usable on netstandard2.1.
            if (double.IsNaN(value))
            {
                return 0x7FF80000;
            }

            return value.GetHashCode();
        }

        public int CompareTo(BigDouble other)
        {
            if (IsNaN)
            {
                return other.IsNaN ? 0 : -1;
            }

            if (other.IsNaN)
            {
                return 1;
            }

            int leftSign = Sign;
            int rightSign = other.Sign;
            if (leftSign != rightSign)
            {
                return leftSign < rightSign ? -1 : 1;
            }

            if (leftSign == 0)
            {
                return 0;
            }

            int magnitudeComparison = CompareMagnitude(this, other);
            return leftSign > 0 ? magnitudeComparison : -magnitudeComparison;
        }

        private static int CompareMagnitude(BigDouble left, BigDouble right)
        {
            bool leftInfinite = left.IsInfinity;
            bool rightInfinite = right.IsInfinity;
            if (leftInfinite || rightInfinite)
            {
                if (leftInfinite && rightInfinite)
                {
                    return 0;
                }

                return leftInfinite ? 1 : -1;
            }

            if (left._exponent != right._exponent)
            {
                return left._exponent < right._exponent ? -1 : 1;
            }

            double leftMagnitude = Math.Abs(left._mantissa);
            double rightMagnitude = Math.Abs(right._mantissa);
            if (leftMagnitude < rightMagnitude)
            {
                return -1;
            }

            return leftMagnitude > rightMagnitude ? 1 : 0;
        }

        int IComparable.CompareTo(object obj)
        {
            if (obj == null)
            {
                return 1;
            }

            if (!(obj is BigDouble))
            {
                throw new ArgumentException("Object must be a BigDouble.", nameof(obj));
            }

            return CompareTo((BigDouble)obj);
        }

        /// <summary>
        /// Formats currency with two decimals and engineering suffixes:
        /// $1.25K, $4.80M, $3.40T, $1.50aa, continuing through zz.
        /// </summary>
        public string Format()
        {
            if (IsNaN)
            {
                return "NaN";
            }

            if (IsInfinity)
            {
                return _mantissa < 0.0 ? "-Infinity" : "Infinity";
            }

            if (IsZero)
            {
                return "$0.00";
            }

            bool negative = _mantissa < 0.0;
            double magnitude = Math.Abs(_mantissa);
            long group = 0L;
            if (_exponent >= 0L)
            {
                group = _exponent / 3L;
                int remainder = (int)(_exponent - group * 3L);
                magnitude *= PowerOfTen(remainder);
            }
            else if (_exponent < 0L)
            {
                magnitude *= Math.Pow(10.0, _exponent);
            }

            double rounded = Math.Round(magnitude, 2, MidpointRounding.AwayFromZero);
            if (rounded >= 1000.0)
            {
                rounded /= 1000.0;
                group++;
            }

            if (rounded == 0.0)
            {
                return "$0.00";
            }

            var builder = new StringBuilder(24);
            if (negative)
            {
                builder.Append('-');
            }

            builder.Append('$');

            if (group <= MaxSuffixGroup)
            {
                builder.Append(rounded.ToString("F2", CultureInfo.InvariantCulture));
                builder.Append(Suffixes[(int)group]);
            }
            else
            {
                builder.Append(Math.Abs(_mantissa).ToString("F2", CultureInfo.InvariantCulture));
                builder.Append('e');
                builder.Append(_exponent.ToString(CultureInfo.InvariantCulture));
            }

            return builder.ToString();
        }

        public override string ToString()
        {
            return Format();
        }

        private static double PowerOfTen(int exponent)
        {
            switch (exponent)
            {
                case 0:
                    return 1.0;
                case 1:
                    return 10.0;
                case 2:
                    return 100.0;
                default:
                    return Math.Pow(10.0, exponent);
            }
        }

        private static string[] BuildSuffixes()
        {
            var suffixes = new string[MaxSuffixGroup + 1];
            suffixes[0] = string.Empty;
            suffixes[1] = "K";
            suffixes[2] = "M";
            suffixes[3] = "B";
            suffixes[4] = "T";
            for (int group = 5; group <= MaxSuffixGroup; group++)
            {
                int offset = group - 5;
                suffixes[group] = new string(new[]
                {
                    (char)('a' + offset / 26),
                    (char)('a' + offset % 26)
                });
            }

            return suffixes;
        }

        // Shared with JsonNumber so decimal tokens can enter the BigDouble range
        // without first passing through System.Double.
        internal static BigDouble Normalize(double mantissa, long exponent)
        {
            if (double.IsNaN(mantissa))
            {
                return NaN;
            }

            if (double.IsInfinity(mantissa))
            {
                return mantissa < 0.0 ? NegativeInfinity : PositiveInfinity;
            }

            if (mantissa == 0.0)
            {
                return Zero;
            }

            bool negative = mantissa < 0.0;
            double magnitude = Math.Abs(mantissa);
            while (magnitude >= 10.0)
            {
                magnitude /= 10.0;
                if (exponent == long.MaxValue)
                {
                    return negative ? NegativeInfinity : PositiveInfinity;
                }

                exponent++;
            }

            while (magnitude < 1.0)
            {
                magnitude *= 10.0;
                if (exponent == long.MinValue)
                {
                    return Zero;
                }

                exponent--;
            }

            if (magnitude >= 10.0)
            {
                // Guard the last-increment rounding edge (9.999999999999999 -> 10).
                magnitude /= 10.0;
                if (exponent == long.MaxValue)
                {
                    return negative ? NegativeInfinity : PositiveInfinity;
                }

                exponent++;
            }

            return new BigDouble(negative ? -magnitude : magnitude, exponent);
        }
    }
}
