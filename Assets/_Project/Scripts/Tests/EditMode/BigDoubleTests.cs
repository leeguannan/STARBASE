using System;
using System.Globalization;
using NUnit.Framework;
using Starbase.Data;

namespace Starbase.Tests.EditMode
{
    [TestFixture]
    public sealed class BigDoubleTests
    {
        private const double MantissaTolerance = 1e-12;

        [Test]
        public void Zero_IsCanonicalAndSafeForEveryOperator()
        {
            BigDouble zero = default(BigDouble);

            Assert.That(zero.Mantissa, Is.EqualTo(0.0));
            Assert.That(zero.Exponent, Is.EqualTo(0L));
            Assert.That(zero.IsZero, Is.True);
            Assert.That(zero.IsFinite, Is.True);
            Assert.That(zero.IsNaN, Is.False);
            Assert.That(zero.IsInfinity, Is.False);
            Assert.That(zero.Sign, Is.EqualTo(0));
            Assert.That(zero + BigDouble.Zero, Is.EqualTo(zero));
            Assert.That(zero - zero, Is.EqualTo(zero));
            Assert.That(zero * BigDouble.Zero, Is.EqualTo(zero));
            Assert.That(zero / BigDouble.FromInt(7), Is.EqualTo(zero));
            Assert.That(-zero, Is.EqualTo(zero));
            Assert.That(BigDouble.FromDouble(-0.0), Is.EqualTo(zero));
            Assert.That(zero.Format(), Is.EqualTo("$0.00"));
        }

        [Test]
        public void NonFiniteSentinels_AreCanonicalAndFormattedExplicitly()
        {
            BigDouble nan = BigDouble.FromDouble(double.NaN);
            BigDouble positive = BigDouble.FromDouble(double.PositiveInfinity);
            BigDouble negative = BigDouble.FromDouble(double.NegativeInfinity);

            Assert.That(nan.IsNaN, Is.True);
            Assert.That(nan.IsFinite, Is.False);
            Assert.That(nan.Sign, Is.EqualTo(0));
            Assert.That(nan.Format(), Is.EqualTo("NaN"));
            Assert.That(positive.IsInfinity, Is.True);
            Assert.That(positive.IsFinite, Is.False);
            Assert.That(positive.Sign, Is.EqualTo(1));
            Assert.That(positive.Format(), Is.EqualTo("Infinity"));
            Assert.That(negative.Sign, Is.EqualTo(-1));
            Assert.That(negative.Format(), Is.EqualTo("-Infinity"));
            Assert.That(-BigDouble.NaN, Is.EqualTo(BigDouble.NaN));
        }

        [TestCase(0.00123, 1.23, -3L)]
        [TestCase(9.99, 9.99, 0L)]
        [TestCase(10.0, 1.0, 1L)]
        [TestCase(100.0, 1.0, 2L)]
        [TestCase(-0.0005, -5.0, -4L)]
        [TestCase(1e308, 1.0, 308L)]
        [TestCase(1.7976931348623157e308, 1.7976931348623157, 308L)]
        public void FromDouble_NormalizesToDecimalScientificForm(double input, double expectedMantissa, long expectedExponent)
        {
            BigDouble value = BigDouble.FromDouble(input);

            AssertValue(value, expectedMantissa, expectedExponent, 1e-11);
            Assert.That(value.IsFinite, Is.True);
        }

        [Test]
        public void FromIntegralTypes_PreserveSignAndMagnitude()
        {
            AssertValue(BigDouble.FromInt(0), 0.0, 0L);
            AssertValue(BigDouble.FromInt(-42), -4.2, 1L);
            AssertValue(BigDouble.FromLong(12345L), 1.2345, 4L);
            AssertValue(BigDouble.FromLong(long.MinValue), -9.223372036854776, 18L, 1e-12);
            AssertValue(BigDouble.FromLong(long.MaxValue), 9.223372036854776, 18L, 1e-12);
        }

        [Test]
        public void ImplicitConversionAndToDouble_RoundTripRepresentableValues()
        {
            double[] samples = { 0.0, 1.0, -1.0, 0.125, -12345.75, 1e100, 1e-100, 1e308 };
            for (int i = 0; i < samples.Length; i++)
            {
                double expected = samples[i];
                BigDouble converted = expected;
                double actual = converted.ToDouble();
                Assert.That(actual, Is.EqualTo(expected).Within(Math.Abs(expected) * 1e-14 + 1e-300),
                    "Round trip failed for " + expected.ToString("R", CultureInfo.InvariantCulture));
            }
        }

        [Test]
        public void Addition_CombinesSameScaleAndCrossMagnitudeOperands()
        {
            AssertValue(BigDouble.FromDouble(1.25e3) + BigDouble.FromDouble(2.5e3), 3.75, 3L);
            AssertValue(BigDouble.FromDouble(1.23e10) + BigDouble.FromDouble(4.56e9), 1.686, 10L);
            AssertValue(BigDouble.FromDouble(-1.5) + BigDouble.FromDouble(-2.25), -3.75, 0L);
            Assert.That(BigDouble.FromDouble(1.5) + BigDouble.Zero, Is.EqualTo(BigDouble.FromDouble(1.5)));
            Assert.That(BigDouble.Zero + BigDouble.FromDouble(-7.25), Is.EqualTo(BigDouble.FromDouble(-7.25)));
        }

        [Test]
        public void Addition_HandlesOneE308AndBeyondWithoutDoubleOverflow()
        {
            BigDouble huge = BigDouble.FromDouble(1e308);
            BigDouble doubled = huge + huge;

            AssertValue(doubled, 2.0, 308L, 1e-11);
            Assert.That(doubled.IsFinite, Is.True);
            Assert.That((doubled + BigDouble.One).Exponent, Is.EqualTo(308L));
            AssertValue(doubled + BigDouble.One, 2.0, 308L, 1e-11);
            Assert.That(doubled.ToDouble(), Is.EqualTo(double.PositiveInfinity));
        }

        [Test]
        public void Subtraction_HandlesSignsAndCancellation()
        {
            AssertValue(BigDouble.FromDouble(1250.0) - BigDouble.FromDouble(250.0), 1.0, 3L);
            AssertValue(BigDouble.FromDouble(100.5) - BigDouble.FromDouble(0.5), 1.0, 2L);
            Assert.That(BigDouble.FromDouble(5.0) - BigDouble.FromDouble(5.0), Is.EqualTo(BigDouble.Zero));
            AssertValue(BigDouble.FromDouble(-2.0) - BigDouble.FromDouble(3.0), -5.0, 0L);
            AssertValue(BigDouble.FromDouble(-2.0) - BigDouble.FromDouble(-3.0), 1.0, 0L);
        }

        [Test]
        public void Multiplication_HandlesNormalizationAndSignedZeros()
        {
            AssertValue(BigDouble.FromDouble(1250.0) * BigDouble.FromDouble(2500.0), 3.125, 6L);
            AssertValue(BigDouble.FromDouble(-2.0) * BigDouble.FromDouble(3.0), -6.0, 0L);
            AssertValue(BigDouble.FromDouble(-2.0) * BigDouble.FromDouble(-3.0), 6.0, 0L);
            Assert.That(BigDouble.FromDouble(0.0) * BigDouble.FromDouble(-999.0), Is.EqualTo(BigDouble.Zero));
            Assert.That(BigDouble.FromDouble(0.0) * BigDouble.FromDouble(-0.0), Is.EqualTo(BigDouble.Zero));
        }

        [Test]
        public void Multiplication_ExtendsBeyondDoubleRangeAndBackWithDivision()
        {
            BigDouble huge = BigDouble.FromDouble(1e308);
            BigDouble squared = huge * huge;

            AssertValue(squared, 1.0, 616L, 1e-10);
            Assert.That(squared.IsFinite, Is.True);
            Assert.That(squared.ToDouble(), Is.EqualTo(double.PositiveInfinity));
            AssertValue(squared / huge, 1.0, 308L, 1e-10);
            Assert.That((-huge * huge).Sign, Is.EqualTo(-1));
        }

        [Test]
        public void Division_NormalizesAndPreservesSigns()
        {
            AssertValue(BigDouble.FromInt(10) / BigDouble.FromInt(4), 2.5, 0L);
            AssertValue(BigDouble.One / BigDouble.FromInt(8), 1.25, -1L);
            AssertValue(BigDouble.FromDouble(-10.0) / BigDouble.FromInt(2), -5.0, 0L);
            AssertValue(BigDouble.FromDouble(10.0) / BigDouble.FromInt(-2), -5.0, 0L);
            AssertValue(BigDouble.FromDouble(-10.0) / BigDouble.FromInt(-2), 5.0, 0L);
            Assert.That(BigDouble.Zero / BigDouble.FromDouble(-3.0), Is.EqualTo(BigDouble.Zero));
        }

        [Test]
        public void DivisionByZero_ReturnsInfinitiesAndNaNInsteadOfThrowing()
        {
            Assert.That(BigDouble.One / BigDouble.Zero, Is.EqualTo(BigDouble.PositiveInfinity));
            Assert.That(BigDouble.FromInt(-1) / BigDouble.Zero, Is.EqualTo(BigDouble.NegativeInfinity));
            Assert.That(BigDouble.Zero / BigDouble.Zero, Is.EqualTo(BigDouble.NaN));
            Assert.That(BigDouble.PositiveInfinity / BigDouble.Zero, Is.EqualTo(BigDouble.PositiveInfinity));
            Assert.That(BigDouble.NegativeInfinity / BigDouble.Zero, Is.EqualTo(BigDouble.NegativeInfinity));
        }

        [Test]
        public void InfinityArithmetic_ProducesFiniteExtensionOrInvalidSentinel()
        {
            BigDouble positive = BigDouble.PositiveInfinity;
            BigDouble negative = BigDouble.NegativeInfinity;

            Assert.That(positive + BigDouble.One, Is.EqualTo(positive));
            Assert.That(negative + BigDouble.One, Is.EqualTo(negative));
            Assert.That(positive + positive, Is.EqualTo(positive));
            Assert.That((positive + negative).IsNaN, Is.True);
            Assert.That((positive - positive).IsNaN, Is.True);
            Assert.That(positive * BigDouble.FromInt(-2), Is.EqualTo(negative));
            Assert.That(positive * BigDouble.Zero, Is.EqualTo(BigDouble.NaN));
            Assert.That(positive / BigDouble.FromInt(-2), Is.EqualTo(negative));
            Assert.That(positive / negative, Is.EqualTo(BigDouble.NaN));
            Assert.That(BigDouble.One / positive, Is.EqualTo(BigDouble.Zero));
            Assert.That(BigDouble.Zero / positive, Is.EqualTo(BigDouble.Zero));
        }

        [Test]
        public void Pow_IntegerExponentUsesExactRepeatedSquaringPath()
        {
            AssertValue(BigDouble.FromInt(2).Pow(10.0), 1.024, 3L);
            AssertValue(BigDouble.FromInt(5).Pow(3.0), 1.25, 2L);
            AssertValue(BigDouble.FromInt(-2).Pow(3.0), -8.0, 0L);
            AssertValue(BigDouble.FromInt(-2).Pow(2.0), 4.0, 0L);
            AssertValue(BigDouble.FromInt(-2).Pow(-3.0), -1.25, -1L);
            AssertValue(BigDouble.FromInt(2).Pow(-3.0), 1.25, -1L);
            Assert.That(BigDouble.FromInt(12345).Pow(0.0), Is.EqualTo(BigDouble.One));
            Assert.That(BigDouble.FromInt(12345).Pow(1.0), Is.EqualTo(BigDouble.FromInt(12345)));
        }

        [Test]
        public void Pow_FractionalExponentAndUnitBasesRespectRealDomain()
        {
            AssertValue(BigDouble.FromInt(4).Pow(0.5), 2.0, 0L, 1e-11);
            AssertValue(BigDouble.FromInt(2).Pow(0.5), 1.4142135623730951, 0L, 1e-12);
            AssertValue(BigDouble.FromInt(9).Pow(1.5), 2.7, 1L, 1e-11);
            Assert.That(BigDouble.FromInt(-2).Pow(0.5).IsNaN, Is.True);
            Assert.That(BigDouble.One.Pow(12345.0), Is.EqualTo(BigDouble.One));
            Assert.That(BigDouble.FromInt(-1).Pow(3.0), Is.EqualTo(-BigDouble.One));
            Assert.That(BigDouble.FromInt(-1).Pow(2.0), Is.EqualTo(BigDouble.One));
        }

        [Test]
        public void Pow_HandlesZeroOneNaNInfinityAndOverflow()
        {
            Assert.That(BigDouble.Zero.Pow(0.0), Is.EqualTo(BigDouble.One));
            Assert.That(BigDouble.Zero.Pow(3.0), Is.EqualTo(BigDouble.Zero));
            Assert.That(BigDouble.Zero.Pow(-1.0), Is.EqualTo(BigDouble.PositiveInfinity));
            Assert.That(BigDouble.NaN.Pow(0.0), Is.EqualTo(BigDouble.One));
            Assert.That(BigDouble.FromInt(2).Pow(double.NaN), Is.EqualTo(BigDouble.NaN));
            Assert.That(BigDouble.FromInt(2).Pow(double.PositiveInfinity), Is.EqualTo(BigDouble.PositiveInfinity));
            Assert.That(BigDouble.FromInt(2).Pow(double.NegativeInfinity), Is.EqualTo(BigDouble.Zero));
            Assert.That(BigDouble.FromDouble(0.5).Pow(double.PositiveInfinity), Is.EqualTo(BigDouble.Zero));
            Assert.That(BigDouble.FromDouble(0.5).Pow(double.NegativeInfinity), Is.EqualTo(BigDouble.PositiveInfinity));
            Assert.That(BigDouble.FromInt(2).Pow(1e20), Is.EqualTo(BigDouble.PositiveInfinity));
            Assert.That(BigDouble.FromDouble(0.5).Pow(1e20), Is.EqualTo(BigDouble.Zero));
            Assert.That(BigDouble.FromDouble(1e308).Pow(9e18), Is.EqualTo(BigDouble.PositiveInfinity));
        }

        [Test]
        public void Pow_SupportsLargeDecimalExponentsBeyondDoubleThroughToDoubleSaturation()
        {
            BigDouble googolSquared = BigDouble.FromInt(10).Pow(400.0);
            AssertValue(googolSquared, 1.0, 400L);
            Assert.That(googolSquared.IsFinite, Is.True);
            Assert.That(googolSquared.ToDouble(), Is.EqualTo(double.PositiveInfinity));
            BigDouble reciprocal = BigDouble.One / googolSquared;
            AssertValue(reciprocal, 1.0, -400L);
            Assert.That(reciprocal.IsFinite, Is.True);
            Assert.That(reciprocal.ToDouble(), Is.EqualTo(0.0));
        }

        [Test]
        public void Comparisons_OrderNegativeZeroAndPositiveMagnitudes()
        {
            BigDouble negativeThousand = BigDouble.FromDouble(-1000.0);
            BigDouble negativeTwoHundred = BigDouble.FromDouble(-200.0);
            BigDouble positiveTenBillion = BigDouble.FromDouble(1e10);
            BigDouble positiveNineNineNine = BigDouble.FromDouble(9.99e9);

            Assert.That(negativeThousand < negativeTwoHundred, Is.True);
            Assert.That(negativeThousand <= negativeTwoHundred, Is.True);
            Assert.That(negativeTwoHundred > negativeThousand, Is.True);
            Assert.That(BigDouble.Zero > negativeThousand, Is.True);
            Assert.That(positiveTenBillion > positiveNineNineNine, Is.True);
            Assert.That(positiveNineNineNine < positiveTenBillion, Is.True);
            Assert.That(positiveNineNineNine <= BigDouble.FromDouble(9.99e9), Is.True);
            Assert.That(positiveTenBillion >= BigDouble.FromDouble(1e10), Is.True);
        }

        [Test]
        public void Comparisons_OrderInfinitiesAndKeepNaNDeterministic()
        {
            BigDouble maximum = BigDouble.FromDouble(double.MaxValue);
            BigDouble nan = BigDouble.NaN;

            Assert.That(BigDouble.PositiveInfinity > maximum, Is.True);
            Assert.That(BigDouble.NegativeInfinity < -maximum, Is.True);
            Assert.That(BigDouble.NegativeInfinity < BigDouble.PositiveInfinity, Is.True);
            Assert.That(nan.CompareTo(nan), Is.EqualTo(0));
            Assert.That(nan.CompareTo(BigDouble.Zero), Is.EqualTo(-1));
            Assert.That(maximum.CompareTo(nan), Is.EqualTo(1));
            Assert.That(nan < BigDouble.Zero, Is.True);
            Assert.That(nan > BigDouble.Zero, Is.False);
            Assert.That(nan == BigDouble.NaN, Is.True);
            Assert.That(nan != BigDouble.Zero, Is.True);
        }

        [Test]
        public void EqualityAndHashing_AgreeWithCanonicalRepresentation()
        {
            BigDouble hundred = BigDouble.FromInt(100);
            BigDouble scaled = BigDouble.FromDouble(1.0).Pow(2.0) * BigDouble.FromInt(100);
            BigDouble large = BigDouble.FromDouble(1e308);

            Assert.That(hundred.Equals(scaled), Is.True);
            Assert.That(hundred.GetHashCode(), Is.EqualTo(scaled.GetHashCode()));
            Assert.That(hundred.Equals((object)scaled), Is.True);
            Assert.That(hundred.Equals(BigDouble.FromInt(101)), Is.False);
            Assert.That(hundred.Equals("100"), Is.False);
            Assert.That(BigDouble.NaN.Equals(BigDouble.NaN), Is.True);
            Assert.That(BigDouble.NaN.GetHashCode(), Is.EqualTo(BigDouble.FromDouble(double.NaN).GetHashCode()));
            Assert.That(large.GetHashCode(), Is.EqualTo(BigDouble.FromDouble(1e308).GetHashCode()));
            Assert.That(BigDouble.Zero == BigDouble.FromDouble(-0.0), Is.True);
        }

        [Test]
        public void Abs_HandlesFiniteSignedAndSpecialValues()
        {
            AssertValue(BigDouble.Abs(BigDouble.FromDouble(-1250.0)), 1.25, 3L);
            Assert.That(BigDouble.Abs(BigDouble.FromDouble(12.5)), Is.EqualTo(BigDouble.FromDouble(12.5)));
            Assert.That(BigDouble.Abs(BigDouble.NegativeInfinity), Is.EqualTo(BigDouble.PositiveInfinity));
            Assert.That(BigDouble.Abs(BigDouble.Zero), Is.EqualTo(BigDouble.Zero));
            Assert.That(BigDouble.Abs(BigDouble.NaN).IsNaN, Is.True);
        }

        [Test]
        public void Format_ProducesRequiredEngineeringCurrencyExamples()
        {
            Assert.That(BigDouble.FromDouble(1250.0).Format(), Is.EqualTo("$1.25K"));
            Assert.That(BigDouble.FromDouble(4800000.0).Format(), Is.EqualTo("$4.80M"));
            Assert.That(BigDouble.FromDouble(3400000000000.0).Format(), Is.EqualTo("$3.40T"));
            Assert.That(BigDouble.FromDouble(1500000000000000.0).Format(), Is.EqualTo("$1.50aa"));
            Assert.That(BigDouble.FromDouble(2500000000.0).Format(), Is.EqualTo("$2.50B"));
            Assert.That(BigDouble.FromDouble(1250.0).ToString(), Is.EqualTo("$1.25K"));
        }

        [Test]
        public void Format_RoundsCurrencyAndCarriesIntoNextSuffix()
        {
            Assert.That(BigDouble.FromDouble(123.456).Format(), Is.EqualTo("$123.46"));
            Assert.That(BigDouble.FromDouble(100.0).Format(), Is.EqualTo("$100.00"));
            Assert.That(BigDouble.FromDouble(0.1).Format(), Is.EqualTo("$0.10"));
            Assert.That(BigDouble.FromDouble(0.999).Format(), Is.EqualTo("$1.00"));
            Assert.That(BigDouble.FromDouble(999.999).Format(), Is.EqualTo("$1.00K"));
            Assert.That(BigDouble.FromDouble(999999.0).Format(), Is.EqualTo("$1.00M"));
            Assert.That(BigDouble.FromDouble(1999000000000.0).Format(), Is.EqualTo("$2.00T"));
            Assert.That(BigDouble.FromDouble(-123.456).Format(), Is.EqualTo("-$123.46"));
            Assert.That(BigDouble.FromDouble(-1250.0).Format(), Is.EqualTo("-$1.25K"));
        }

        [Test]
        public void Format_TinyValuesRoundToZeroWithoutNegativeZero()
        {
            Assert.That(BigDouble.FromDouble(0.001).Format(), Is.EqualTo("$0.00"));
            Assert.That(BigDouble.FromDouble(-0.001).Format(), Is.EqualTo("$0.00"));
            Assert.That(BigDouble.FromDouble(0.005).Format(), Is.EqualTo("$0.01"));
        }

        [Test]
        public void Format_ContinuesAlphabeticSuffixesThroughZZAndFallsBackToScientific()
        {
            BigDouble ten = BigDouble.FromInt(10);
            Assert.That(BigDouble.FromDouble(1e18).Format(), Is.EqualTo("$1.00ab"));
            Assert.That(BigDouble.FromDouble(2.5e18).Format(), Is.EqualTo("$2.50ab"));
            Assert.That(ten.Pow(33.0).Format(), Is.EqualTo("$1.00ag"));
            Assert.That((BigDouble.FromDouble(1e308) * ten.Pow(1732.0)).Format(), Is.EqualTo("$1.00zz"));
            Assert.That((BigDouble.FromDouble(1.23e308) * ten.Pow(1735.0)).Format(), Is.EqualTo("$1.23e2043"));
        }

        [Test]
        public void Format_IsIndependentOfCurrentCulture()
        {
            CultureInfo previous = CultureInfo.CurrentCulture;
            CultureInfo previousUi = CultureInfo.CurrentUICulture;
            try
            {
                CultureInfo.CurrentCulture = new CultureInfo("fr-FR");
                CultureInfo.CurrentUICulture = new CultureInfo("fr-FR");

                Assert.That(BigDouble.FromDouble(1250.5).Format(), Is.EqualTo("$1.25K"));
                Assert.That(BigDouble.FromDouble(123.456).Format(), Is.EqualTo("$123.46"));
                BigDouble huge = BigDouble.FromDouble(1.23e308) * BigDouble.FromInt(10).Pow(1735.0);
                Assert.That(huge.Format(), Is.EqualTo("$1.23e2043"));
            }
            finally
            {
                CultureInfo.CurrentCulture = previous;
                CultureInfo.CurrentUICulture = previousUi;
            }
        }

        private static void AssertValue(BigDouble actual, double expectedMantissa, long expectedExponent,
            double tolerance = MantissaTolerance)
        {
            Assert.That(actual.IsFinite, Is.True, "Expected a finite BigDouble.");
            Assert.That(actual.Exponent, Is.EqualTo(expectedExponent));
            Assert.That(actual.Mantissa, Is.EqualTo(expectedMantissa).Within(tolerance));
        }
    }
}
