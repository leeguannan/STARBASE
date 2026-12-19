using System;
using System.IO;
using NUnit.Framework;
using Starbase.Data.Configuration;

namespace Starbase.Tests.EditMode
{
    [TestFixture]
    public sealed class PipelineRulesConfigTests
    {
        [Test]
        public void ExternalPipelineConfig_LoadsEveryEconomyCoefficient()
        {
            PipelineRules rules = PipelineTestBed.Rules;

            Assert.That(rules.SchemaVersion, Is.EqualTo(1));
            Assert.That(rules.BottleneckThresholdRatio, Is.EqualTo(0.85).Within(1e-12));
            Assert.That(rules.BalancedBonusMultiplier, Is.EqualTo(1.10).Within(1e-12));
            Assert.That(rules.TransferQueueCapacity, Is.EqualTo(128));
            Assert.That(rules.LaunchStages, Has.Count.EqualTo(5));
            double[] offsets = { 2.0, 4.0, 6.0, 8.0, 10.0 };
            double[] shares = { 0.10, 0.15, 0.20, 0.25, 0.30 };
            double total = 0.0;
            for (int i = 0; i < rules.LaunchStages.Count; i++)
            {
                Assert.That(rules.LaunchStages[i].Id, Is.Not.Null.And.Not.Empty);
                Assert.That(rules.LaunchStages[i].OffsetSec, Is.EqualTo(offsets[i]).Within(1e-12));
                Assert.That(rules.LaunchStages[i].RevenueShare, Is.EqualTo(shares[i]).Within(1e-12));
                total += rules.LaunchStages[i].RevenueShare;
            }

            Assert.That(total, Is.EqualTo(1.0).Within(1e-12));
            Assert.That(rules.EngineHeightPerLevel, Is.EqualTo(0.25).Within(1e-12));
            Assert.That(rules.TankHeightPerLevel, Is.EqualTo(0.20).Within(1e-12));
            Assert.That(rules.AerodynamicsHeightPerLevel, Is.EqualTo(0.10).Within(1e-12));
            Assert.That(rules.AutomaticHeightFactor, Is.EqualTo(0.80).Within(1e-12));
            Assert.That(rules.ReliabilityCap, Is.EqualTo(0.995).Within(1e-12));
            Assert.That(rules.AvionicsReliabilityPerLevel, Is.EqualTo(0.015).Within(1e-12));
            Assert.That(rules.AerodynamicsReliabilityPerLevel, Is.EqualTo(0.01).Within(1e-12));
            Assert.That(rules.PadSafetyReliabilityPerLevel, Is.EqualTo(0.01).Within(1e-12));
            Assert.That(rules.CrewedReliabilityThreshold, Is.EqualTo(0.85).Within(1e-12));
            Assert.That(rules.InitialEngineLevel, Is.EqualTo(1.0));
            Assert.That(rules.InitialTankLevel, Is.EqualTo(1.0));
            Assert.That(rules.InitialAerodynamicsLevel, Is.EqualTo(1.0));
            Assert.That(rules.InitialAvionicsLevel, Is.EqualTo(1.0));
            Assert.That(rules.InitialPadSafetyLevel, Is.EqualTo(1.0));
            Assert.That(rules.DefaultRocketBuildMultiplier, Is.EqualTo(1.0));
            Assert.That(rules.DefaultCrewMultiplier, Is.EqualTo(1.0));
            Assert.That(rules.DefaultExternalBoostMultiplier, Is.EqualTo(1.0));
            Assert.That(rules.SalvageValueShare, Is.EqualTo(0.25).Within(1e-12));
            Assert.That(rules.SalvageScience, Is.EqualTo(5.0).Within(1e-12));
        }

        [Test]
        public void InvalidRevenueShares_AreRejectedAtLoadTime()
        {
            string json = File.ReadAllText(Path.Combine(FindConfigDirectory(), "pipeline.json"));
            const string original = "\"revenueShare\": 0.30";
            Assert.That(json, Does.Contain(original));
            string malformed = json.Replace(original, "\"revenueShare\": 0.31");
            Throws<ConfigException>(() => ConfigLoader.LoadPipelineRules(malformed));
        }

        [Test]
        public void UnknownOrMissingConfiguration_IsDiagnostic()
        {
            Throws<ArgumentNullException>(() => ConfigLoader.LoadPipelineRules(null));
            Throws<ConfigException>(() => ConfigLoader.LoadPipelineRules("{}"));
            Throws<ConfigException>(() => ConfigLoader.LoadPipelineRules("[]"));
        }

        private static T Throws<T>(Action action) where T : Exception
        {
            return Assert.Throws<T>((TestDelegate)(() => { action(); }));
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
    }
}
