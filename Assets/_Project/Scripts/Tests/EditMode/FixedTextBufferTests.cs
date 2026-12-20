using System;
using System.Globalization;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Presentation.Telemetry;

namespace Starbase.Tests.EditMode
{
    [TestFixture]
    public sealed class FixedTextBufferTests
    {
        [Test]
        public void AppendCurrency_PreservesLegacyFormattingAcrossEngineeringSuffixes()
        {
            var values = new[]
            {
                BigDouble.Zero,
                BigDouble.FromDouble(0.004),
                BigDouble.FromDouble(0.005),
                BigDouble.FromDouble(12.34),
                BigDouble.FromDouble(999.994),
                BigDouble.FromDouble(999.999),
                BigDouble.FromDouble(1000.0),
                BigDouble.FromDouble(4800000.0),
                BigDouble.FromDouble(-1500.0),
                BigDouble.PositiveInfinity,
                BigDouble.NegativeInfinity,
                BigDouble.NaN
            };
            foreach (BigDouble value in values)
            {
                var buffer = new FixedTextBuffer(48);
                buffer.AppendCurrency(value);
                Assert.That(buffer.ToString(), Is.EqualTo(value.Format()), "value=" + value);
            }
        }

        [Test]
        public void AppendCurrency_HandlesSuffixRangeAndOverflowFallback()
        {
            BigDouble value = BigDouble.FromDouble(1.5);
            for (int group = 0; group < 230; group++)
            {
                var buffer = new FixedTextBuffer(48);
                buffer.AppendCurrency(value);
                Assert.That(buffer.ToString(), Is.EqualTo(value.Format()), "group=" + group);
                value *= BigDouble.FromDouble(1000.0);
            }
            BigDouble enormous = BigDouble.FromDouble(1.5) * BigDouble.Pow(BigDouble.FromDouble(1000.0), 300.0);
            var fallback = new FixedTextBuffer(96);
            fallback.AppendCurrency(enormous);
            Assert.That(fallback.ToString(), Is.EqualTo(enormous.Format()));
        }

        [Test]
        public void AppendFixed_MatchesInvariantTelemetryPrecision()
        {
            double[] values = { 0.0, 0.04, 0.051, 1.234, 12.346, 999.994, -0.126, 123456.789, double.PositiveInfinity, double.NegativeInfinity, double.NaN };
            foreach (double value in values)
            {
                var two = new FixedTextBuffer(32);
                two.AppendFixed(value, 2);
                Assert.That(two.ToString(), Is.EqualTo(value.ToString("F2", CultureInfo.InvariantCulture)), "F2 " + value);
                var one = new FixedTextBuffer(32);
                one.AppendFixed(value, 1);
                Assert.That(one.ToString(), Is.EqualTo(value.ToString("F1", CultureInfo.InvariantCulture)), "F1 " + value);
                var three = new FixedTextBuffer(32);
                three.AppendFixed(value, 3);
                Assert.That(three.ToString(), Is.EqualTo(value.ToString("F3", CultureInfo.InvariantCulture)), "F3 " + value);
            }
            var zero = new FixedTextBuffer(16);
            zero.AppendFixed(-0.0, 2);
            Assert.That(zero.ToString(), Is.EqualTo("0.00"));
            zero.Clear();
            zero.AppendFixed(0.025, 3);
            Assert.That(zero.ToString(), Is.EqualTo("0.025"));
        }

        [Test]
        public void Buffer_ReusesStorageAndGuardsBounds()
        {
            var buffer = new FixedTextBuffer(24);
            char[] storage = buffer.Raw;
            buffer.AppendCurrency(BigDouble.FromDouble(1250000.0));
            Assert.That(buffer.ToString(), Is.EqualTo("$1.25M"));
            buffer.Clear();
            buffer.Append("+");
            buffer.AppendCurrency(BigDouble.FromDouble(3000.0));
            Assert.That(buffer.Length, Is.EqualTo(7));
            Assert.That(buffer.ToString(), Is.EqualTo("+$3.00K"));
            Assert.That(buffer.Raw, Is.SameAs(storage));

            buffer.Clear();
            buffer.AppendInt(long.MinValue);
            Assert.That(buffer.ToString(), Is.EqualTo("-9223372036854775808"));
            buffer.Clear();
            buffer.AppendInt(long.MaxValue);
            Assert.That(buffer.ToString(), Is.EqualTo("9223372036854775807"));

            Assert.Throws<InvalidOperationException>((TestDelegate)(() => { var tiny = new FixedTextBuffer(2); tiny.Append("abc"); }));
            Assert.Throws<ArgumentOutOfRangeException>((TestDelegate)(() => { new FixedTextBuffer(0); }));
        }
    }
}
