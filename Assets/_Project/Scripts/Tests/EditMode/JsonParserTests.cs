using System;
using System.Collections.Generic;
using System.Text;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Data.Configuration;

namespace Starbase.Tests.EditMode
{
    [TestFixture]
    public sealed class JsonParserTests
    {
        private static T Throws<T>(Action code) where T : Exception
        {
            return Assert.Throws<T>((TestDelegate)(() => { code(); }));
        }

        [Test]
        public void Parse_AllJsonKindsAndEscapes_ProducesTypedDom()
        {
            const string json =
                "{\"text\":\"line\\n\\\"quoted\\\"\\\\slash/\\b\\f\\r\\t\",\"rocket\":\"\\uD83D\\uDE80\"," +
                "\"zero\":0,\"negative\":-12.5e+2,\"huge\":1e400,\"truth\":true,\"lie\":false,\"nothing\":null," +
                "\"items\":[1,\"two\",false,null,{\"nested\":3.5}]}";

            JsonValue root = JsonParser.Parse(json);

            Assert.That(root.Kind, Is.EqualTo(JsonValueKind.Object));
            Assert.That(root.Count, Is.EqualTo(9));
            Assert.That(root.GetProperty("text").GetString(), Is.EqualTo("line\n\"quoted\"\\slash/\b\f\r\t"));
            Assert.That(root.GetProperty("rocket").GetString(), Is.EqualTo("\U0001F680"));
            Assert.That(root.GetProperty("zero").GetInt32(), Is.EqualTo(0));
            Assert.That(root.GetProperty("zero").GetInt64(), Is.EqualTo(0L));
            Assert.That(root.GetProperty("negative").GetDouble(), Is.EqualTo(-1250.0));
            BigDouble negative = root.GetProperty("negative").GetBigDouble();
            Assert.That(negative.Mantissa, Is.EqualTo(-1.25).Within(1e-14));
            Assert.That(negative.Exponent, Is.EqualTo(3L));
            Throws<ConfigException>(() => root.GetProperty("negative").GetInt32());
            Assert.That(root.GetProperty("huge").GetDouble(), Is.EqualTo(double.PositiveInfinity));
            BigDouble huge = root.GetProperty("huge").GetBigDouble();
            Assert.That(huge.IsFinite, Is.True);
            Assert.That(huge.Exponent, Is.EqualTo(400L));
            Assert.That(huge.Mantissa, Is.EqualTo(1.0));
            Assert.That(root.GetProperty("truth").GetBoolean(), Is.True);
            Assert.That(root.GetProperty("lie").GetBoolean(), Is.False);
            Assert.That(root.GetProperty("nothing").Kind, Is.EqualTo(JsonValueKind.Null));

            JsonValue items = root.GetProperty("items");
            Assert.That(items.Kind, Is.EqualTo(JsonValueKind.Array));
            Assert.That(items.Count, Is.EqualTo(5));
            Assert.That(items[0].GetInt32(), Is.EqualTo(1));
            Assert.That(items[1].GetString(), Is.EqualTo("two"));
            Assert.That(items[2].GetBoolean(), Is.False);
            Assert.That(items[3].Kind, Is.EqualTo(JsonValueKind.Null));
            Assert.That(items[4].GetProperty("nested").GetDouble(), Is.EqualTo(3.5));
            Assert.That(items[4].GetProperty("nested").GetBigDouble().Format(), Is.EqualTo("$3.50"));
            Assert.That(items.GetArray().Count, Is.EqualTo(5));
            Assert.That(root.GetObject().Count, Is.EqualTo(9));
        }

        [Test]
        public void Parse_WhitespaceAndUnicodeEscapes_AreAccepted()
        {
            JsonValue value = JsonParser.Parse(" \r\n\t{ \"\\u661f\\u6e2f\" : [ 1 , -0 , 0.0 , 1E-3 , 2e+3 ] } \n");

            Assert.That(value.GetProperty("\u661f\u6e2f").Count, Is.EqualTo(5));
            Assert.That(value.GetProperty("\u661f\u6e2f")[1].GetInt32(), Is.EqualTo(0));
            Assert.That(value.GetProperty("\u661f\u6e2f")[3].GetDouble(), Is.EqualTo(0.001));
            Assert.That(value.GetProperty("\u661f\u6e2f")[4].GetDouble(), Is.EqualTo(2000.0));
        }

        [Test]
        public void Parse_PreservesNumberLexemeForLosslessBigDoubleConversion()
        {
            const string json = "[123.45,0.00123,-0.0005,1e309,-1e400,1e-400,1e999999999999999999999999,0.000e999999,1e-999999999999999999999999]";
            JsonValue array = JsonParser.Parse(json);

            BigDouble decimalValue = array[0].GetBigDouble();
            Assert.That(decimalValue.Mantissa, Is.EqualTo(1.2345).Within(1e-14));
            Assert.That(decimalValue.Exponent, Is.EqualTo(2L));
            BigDouble small = array[1].GetBigDouble();
            Assert.That(small.Mantissa, Is.EqualTo(1.23).Within(1e-14));
            Assert.That(small.Exponent, Is.EqualTo(-3L));
            Assert.That(array[0].GetNumber().Raw, Is.EqualTo("123.45"));

            BigDouble negativeSmall = array[2].GetBigDouble();
            Assert.That(negativeSmall.Mantissa, Is.EqualTo(-5.0).Within(1e-14));
            Assert.That(negativeSmall.Exponent, Is.EqualTo(-4L));
            Assert.That(array[3].GetBigDouble().Exponent, Is.EqualTo(309L));
            Assert.That(array[3].GetBigDouble().IsFinite, Is.True);
            BigDouble negativeHuge = array[4].GetBigDouble();
            Assert.That(negativeHuge.IsFinite, Is.True);
            Assert.That(negativeHuge.Mantissa, Is.EqualTo(-1.0));
            Assert.That(negativeHuge.Exponent, Is.EqualTo(400L));
            Assert.That(negativeHuge.Format(), Is.EqualTo("-$10.00ey"));
            BigDouble tiny = array[5].GetBigDouble();
            Assert.That(tiny.IsFinite, Is.True);
            Assert.That(tiny.Mantissa, Is.EqualTo(1.0));
            Assert.That(tiny.Exponent, Is.EqualTo(-400L));
            Assert.That(tiny.Format(), Is.EqualTo("$0.00"));
            Assert.That(array[6].GetBigDouble(), Is.EqualTo(BigDouble.PositiveInfinity));
            Assert.That(array[7].GetBigDouble(), Is.EqualTo(BigDouble.Zero));
            Assert.That(array[8].GetBigDouble(), Is.EqualTo(BigDouble.Zero));
        }

        [Test]
        public void Parse_NullInput_ThrowsArgumentNullException()
        {
            Throws<ArgumentNullException>(() => JsonParser.Parse(null));
        }

        [TestCase("")]
        [TestCase("   ")]
        [TestCase("{")]
        [TestCase("}")]
        [TestCase("[1,2")]
        [TestCase("[]]")]
        [TestCase("[1,]")]
        [TestCase("{\"a\":1,}")]
        [TestCase("{\"a\":1,\"a\":2}")]
        [TestCase("{\"a\":01}")]
        [TestCase("{\"a\":.5}")]
        [TestCase("[+1]")]
        [TestCase("[1.]")]
        [TestCase("[1e]")]
        [TestCase("[1e+]")]
        [TestCase("[--1]")]
        [TestCase("[true false]")]
        [TestCase("[tru]")]
        [TestCase("[NaN]")]
        [TestCase("[Infinity]")]
        [TestCase("{\"a\" 1}")]
        [TestCase("{\"a\":}")]
        [TestCase("{\"a\":1} trailing")]
        [TestCase("// comment\n{}")]
        [TestCase("/* comment */{}")]
        [TestCase("[\"unterminated]")]
        [TestCase("[\"line\nbreak\"]")]
        [TestCase("[\"bad \\x escape\"]")]
        [TestCase("[\"\\u12G4\"]")]
        [TestCase("[\"\\u123\"]")]
        [TestCase("[\"\\uD800\"]")]
        [TestCase("[\"\\uDC00\"]")]
        [TestCase("[\"\\uD800\\u0041\"]")]
        public void Parse_MalformedDocument_ThrowsPathAwareConfigException(string malformed)
        {
            ConfigException exception = Throws<ConfigException>(() => { JsonParser.Parse(malformed); });

            Assert.That(exception.Message, Does.StartWith("Invalid JSON at position "));
            Assert.That(exception.Message, Does.Not.Contain("Invalid JSON at position -"));
        }

        [Test]
        public void Parse_NestingAtDepthLimit_SucceedsAndDeeperInputFails()
        {
            const int limit = JsonParser.MaxDepth;
            string atLimit = new string('[', limit) + "0" + new string(']', limit);
            string tooDeep = new string('[', limit + 1) + "0" + new string(']', limit + 1);

            JsonValue value = JsonParser.Parse(atLimit);
            for (int i = 0; i < limit; i++)
            {
                Assert.That(value.Kind, Is.EqualTo(JsonValueKind.Array));
                value = value[0];
            }

            Assert.That(value.GetInt32(), Is.EqualTo(0));
            ConfigException exception = Throws<ConfigException>(() => { JsonParser.Parse(tooDeep); });
            Assert.That(exception.Message, Does.Contain("maximum nesting depth 64 exceeded"));
        }

        [Test]
        public void JsonValue_WrongKindMissingPropertyAndOutOfRangeAccess_AreDiagnostic()
        {
            JsonValue value = JsonParser.Parse("{\"name\":\"Starbase\",\"number\":42,\"flag\":true,\"list\":[1]}");
            JsonValue ignored;

            Assert.That(value.TryGetProperty("name", out ignored), Is.True);
            Assert.That(value.TryGetProperty("Name", out ignored), Is.False);
            Assert.That(ignored, Is.Null);

            ConfigException missing = Throws<ConfigException>(() => { value.GetProperty("missing"); });
            Assert.That(missing.Message, Is.EqualTo("Missing required JSON property 'missing'."));
            ConfigException wrongString = Throws<ConfigException>(() => value.GetProperty("number").GetString());
            Assert.That(wrongString.Message, Is.EqualTo("Expected a JSON string but found Number."));
            ConfigException wrongObject = Throws<ConfigException>(() => { value.GetProperty("list").GetProperty("anything"); });
            Assert.That(wrongObject.Message, Does.Contain("Expected a JSON object"));
            ConfigException wrongArray = Throws<ConfigException>(() => { value.GetProperty("name")[0].GetInt32(); });
            Assert.That(wrongArray.Message, Does.Contain("Expected a JSON array"));
            ConfigException wrongIndex = Throws<ConfigException>(() => { value.GetProperty("list")[5].GetInt32(); });
            Assert.That(wrongIndex.Message, Does.Contain("out of range"));
            ConfigException wrongNumber = Throws<ConfigException>(() =>
            {
                BigDouble ignoredNumber = value.GetProperty("flag").GetBigDouble();
                Assert.That(ignoredNumber.IsFinite, Is.False);
            });
            Assert.That(wrongNumber.Message, Does.Contain("Expected a JSON number"));
            Assert.That(value.GetProperty("number").GetInt32(), Is.EqualTo(42));
            Assert.That(value.GetProperty("number").TryGetProperty("number", out ignored), Is.False);
            Assert.That(ignored, Is.Null);
        }
    }
}
