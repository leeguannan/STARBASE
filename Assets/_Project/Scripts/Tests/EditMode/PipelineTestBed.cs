using System;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Simulation.Pipeline;

namespace Starbase.Tests.EditMode
{
    /// <summary>Shared real-config fixtures and deterministic clocks for pipeline tests.</summary>
    internal static class PipelineTestBed
    {
        private static readonly Lazy<string> Directory = new Lazy<string>(FindConfigDirectory);
        private static readonly Lazy<RocketTable> RocketData = new Lazy<RocketTable>(
            () => ConfigLoader.LoadRockets(Read("rockets.json")));
        private static readonly Lazy<FacilityTable> FacilityData = new Lazy<FacilityTable>(
            () => ConfigLoader.LoadFacilities(Read("facilities.json")));
        private static readonly Lazy<MilestoneTable> MilestoneData = new Lazy<MilestoneTable>(
            () => ConfigLoader.LoadMilestones(Read("milestones.json")));
        private static readonly Lazy<PipelineRules> RuleData = new Lazy<PipelineRules>(
            () => ConfigLoader.LoadPipelineRules(Read("pipeline.json")));
        private static readonly Lazy<PresentationRules> PresentationData = new Lazy<PresentationRules>(
            () => ConfigLoader.LoadPresentationRules(Read("presentation.json")));
        private static readonly Lazy<AstronautTable> AstronautData = new Lazy<AstronautTable>(
            () => ConfigLoader.LoadAstronauts(Read("astronauts.json")));
        private static readonly Lazy<ContractTable> ContractData = new Lazy<ContractTable>(
            () => ConfigLoader.LoadContracts(Read("contracts.json")));

        public static RocketTable Rockets { get { return RocketData.Value; } }
        public static FacilityTable Facilities { get { return FacilityData.Value; } }
        public static MilestoneTable Milestones { get { return MilestoneData.Value; } }
        public static PipelineRules Rules { get { return RuleData.Value; } }
        public static PresentationRules Presentation { get { return PresentationData.Value; } }
        public static AstronautTable Astronauts { get { return AstronautData.Value; } }
        public static ContractTable Contracts { get { return ContractData.Value; } }

        public static PipelineOrchestrator CreateWithWorkforce(
            BigDouble? initialCash = null,
            BigDouble? initialScience = null,
            IRandomSource random = null,
            bool includeMilestones = true,
            bool legacyStarport = true,
            bool testingEconomy = false)
        {
            var economy = new EconomyState(initialCash ?? BigDouble.FromLong(1000), initialScience.HasValue ? initialScience.Value.ToDouble() : 0.0);
            return new PipelineOrchestrator(
                Rockets, Facilities, Rules, includeMilestones ? Milestones : null, economy, random, null,
                Astronauts, Contracts, legacyStarport, testingEconomy ? Rules.TestingEconomy : TestingEconomyConfig.Disabled);
        }

        public static PipelineOrchestrator Create(
            BigDouble? initialCash = null,
            IRandomSource random = null,
            bool includeMilestones = true,
            EconomyState economy = null,
            bool legacyStarport = true,
            bool testingEconomy = false)
        {
            return new PipelineOrchestrator(
                Rockets,
                Facilities,
                Rules,
                includeMilestones ? Milestones : null,
                economy,
                random,
                initialCash ?? BigDouble.FromLong(1000),
                legacyStarport: legacyStarport,
                testingEconomy: testingEconomy ? Rules.TestingEconomy : TestingEconomyConfig.Disabled);
        }

        public static void Advance(PipelineOrchestrator pipeline, double seconds, double deltaTime)
        {
            if (seconds < 0.0 || deltaTime <= 0.0)
            {
                throw new ArgumentOutOfRangeException(nameof(seconds));
            }

            int fullSteps = (int)Math.Floor(seconds / deltaTime + 1e-9);
            for (int i = 0; i < fullSteps; i++)
            {
                pipeline.Tick(deltaTime);
            }

            double remainder = seconds - fullSteps * deltaTime;
            if (remainder > 1e-12)
            {
                pipeline.Tick(remainder);
            }
        }

        public static double Finite(BigDouble value)
        {
            Assert.That(value.IsFinite, Is.True, "BigDouble must be finite.");
            double result = value.ToDouble();
            Assert.That(double.IsFinite(result), Is.True, "BigDouble conversion must be finite.");
            return result;
        }

        public static double AssertMoney(BigDouble value)
        {
            Assert.That(value.IsFinite, Is.True, "Money must be finite.");
            Assert.That(value.Sign, Is.GreaterThanOrEqualTo(0), "Money must not be negative.");
            double result = value.ToDouble();
            Assert.That(result, Is.GreaterThanOrEqualTo(0.0));
            return result;
        }

        private static string FindConfigDirectory()
        {
            var directory = new DirectoryInfo(TestContext.CurrentContext.TestDirectory);
            while (directory != null)
            {
                string candidate = Path.Combine(directory.FullName, "Assets", "_Project", "Configs");
                if (File.Exists(Path.Combine(candidate, "pipeline.json")))
                {
                    return candidate;
                }

                directory = directory.Parent;
            }

            throw new DirectoryNotFoundException("Assets/_Project/Configs was not found above the test directory.");
        }

        private static string Read(string fileName)
        {
            return File.ReadAllText(Path.Combine(Directory.Value, fileName));
        }
    }

    internal sealed class FixedRandomSource : IRandomSource
    {
        private readonly double _value;

        public FixedRandomSource(double value)
        {
            _value = value;
        }

        public double NextUnit()
        {
            return _value;
        }
    }

    internal sealed class AlternatingRandomSource : IRandomSource
    {
        private readonly double[] _values;
        private int _index;

        public AlternatingRandomSource(params double[] values)
        {
            if (values == null || values.Length == 0)
            {
                throw new ArgumentException("At least one value is required.", nameof(values));
            }

            _values = values;
        }

        public double NextUnit()
        {
            double value = _values[_index];
            _index = (_index + 1) % _values.Length;
            return value;
        }
    }
}
