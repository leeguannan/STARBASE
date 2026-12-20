using System;
using Starbase.Data;

namespace Starbase.Presentation.Telemetry
{
    /// <summary>
    /// Caller-owned character storage for the presentation hot path. Capacity is allocated
    /// once with the view; numeric projection writes digits directly and never creates a
    /// temporary string or StringBuilder.
    /// </summary>
    public struct FixedTextBuffer
    {
        private readonly char[] _characters;
        private int _length;

        public FixedTextBuffer(int capacity)
        {
            if (capacity <= 0) { throw new ArgumentOutOfRangeException(nameof(capacity)); }
            _characters = new char[capacity];
            _length = 0;
        }

        public char[] Raw { get { return _characters; } }
        public int Length { get { return _length; } }
        public int Capacity { get { return _characters == null ? 0 : _characters.Length; } }

        public void Clear() { _length = 0; }

        public void Append(char value)
        {
            if (_length >= _characters.Length) { throw new InvalidOperationException("Fixed text capacity exceeded."); }
            _characters[_length++] = value;
        }

        public void Append(string value)
        {
            if (value == null) { return; }
            for (int i = 0; i < value.Length; i++) { Append(value[i]); }
        }

        public void Append(char[] source, int start, int count)
        {
            if (source == null) { throw new ArgumentNullException(nameof(source)); }
            if (start < 0 || count < 0 || start + count > source.Length) { throw new ArgumentOutOfRangeException(nameof(count)); }
            if (_length + count > _characters.Length) { throw new InvalidOperationException("Fixed text capacity exceeded."); }
            Array.Copy(source, start, _characters, _length, count);
            _length += count;
        }

        public void AppendInt(long value)
        {
            if (value == long.MinValue) { Append("-9223372036854775808"); return; }
            if (value < 0) { Append('-'); value = -value; }
            AppendUnsigned((ulong)value);
        }

        public void AppendUnsigned(ulong value)
        {
            if (value == 0UL) { Append('0'); return; }
            int first = _length;
            while (value > 0UL)
            {
                Append((char)('0' + (int)(value % 10UL)));
                value /= 10UL;
            }
            int last = _length - 1;
            while (first < last)
            {
                char swap = _characters[first];
                _characters[first++] = _characters[last];
                _characters[last--] = swap;
            }
        }

        /// <summary>Formats fixed precision with invariant digits and round-to-even for live rates.</summary>
        public void AppendFixed(double value, int decimals)
        {
            if (double.IsNaN(value)) { Append("NaN"); return; }
            if (double.IsInfinity(value)) { Append(value < 0 ? "-Infinity" : "Infinity"); return; }
            // Telemetry normalizes IEEE negative zero on both Mono and CoreCLR.
            if (value < 0.0) { Append('-'); value = -value; }
            if (decimals < 0 || decimals > 3) { throw new ArgumentOutOfRangeException(nameof(decimals), "Telemetry supports zero to three decimal places."); }
            double scale = decimals == 0 ? 1.0 : decimals == 1 ? 10.0 : decimals == 2 ? 100.0 : 1000.0;
            // Rates and research retain the double.ToString("F1"/"F2") rounding policy.
            double rounded = Math.Round(value, decimals, MidpointRounding.ToEven) * scale;
            // Telemetry rates and research values are far below this bound. Keep a
            // deterministic fallback for adversarial configuration values.
            if (rounded >= 18446744073709551616.0)
            {
                string fallback = value.ToString(decimals == 0 ? "F0" : decimals == 1 ? "F1" : decimals == 2 ? "F2" : "F3", System.Globalization.CultureInfo.InvariantCulture);
                Append(fallback);
                return;
            }
            ulong units = (ulong)rounded;
            ulong divisor = decimals == 0 ? 1UL : decimals == 1 ? 10UL : decimals == 2 ? 100UL : 1000UL;
            AppendUnsigned(units / divisor);
            if (decimals > 0)
            {
                Append('.');
                ulong fraction = units % divisor;
                ulong leading = divisor / 10UL;
                while (leading > 1UL && fraction < leading) { Append('0'); leading /= 10UL; }
                AppendUnsigned(fraction);
            }
        }

        public void AppendCurrency(BigDouble value)
        {
            if (value.IsNaN) { Append("NaN"); return; }
            if (value.IsInfinity) { Append(value.Sign < 0 ? "-Infinity" : "Infinity"); return; }
            if (value.IsZero) { Append("$0.00"); return; }

            bool negative = value.Sign < 0;
            double magnitude = Math.Abs(value.Mantissa);
            long group = 0L;
            if (value.Exponent >= 0L)
            {
                group = value.Exponent / 3L;
                int remainder = (int)(value.Exponent - group * 3L);
                magnitude *= remainder == 0 ? 1.0 : (remainder == 1 ? 10.0 : 100.0);
            }
            else
            {
                magnitude *= Math.Pow(10.0, value.Exponent);
            }

            double rounded = Math.Round(magnitude, 2, MidpointRounding.AwayFromZero);
            if (rounded >= 1000.0) { rounded /= 1000.0; group++; }
            if (rounded == 0.0) { Append("$0.00"); return; }
            if (negative) { Append('-'); }
            Append('$');
            if (group <= 680L)
            {
                AppendCurrencyUnits((ulong)Math.Round(rounded * 100.0, 0, MidpointRounding.AwayFromZero));
                AppendSuffix((int)group);
            }
            else
            {
                double mantissa = Math.Abs(value.Mantissa);
                ulong cents = (ulong)Math.Round(mantissa * 100.0, 0, MidpointRounding.AwayFromZero);
                AppendCurrencyUnits(cents);
                Append('e');
                AppendInt(value.Exponent);
            }
        }

        private void AppendCurrencyUnits(ulong cents)
        {
            AppendUnsigned(cents / 100UL);
            Append('.');
            ulong fraction = cents % 100UL;
            if (fraction < 10UL) { Append('0'); }
            AppendUnsigned(fraction);
        }

        private void AppendSuffix(int group)
        {
            if (group <= 0) { return; }
            if (group == 1) { Append('K'); return; }
            if (group == 2) { Append('M'); return; }
            if (group == 3) { Append('B'); return; }
            if (group == 4) { Append('T'); return; }
            int offset = group - 5;
            Append((char)('a' + offset / 26));
            Append((char)('a' + offset % 26));
        }

        /// <summary>Debug/tests only. Production TMP writes use Raw and Length directly.</summary>
        public override string ToString()
        {
            return _characters == null ? "" : new string(_characters, 0, _length);
        }
    }
}
