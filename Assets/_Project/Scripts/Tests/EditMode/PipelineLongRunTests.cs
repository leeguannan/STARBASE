using System;
using System.Collections.Generic;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Simulation.Pipeline;

namespace Starbase.Tests.EditMode
{
    [TestFixture]
    public sealed class PipelineLongRunTests
    {
        [TestCase(3600.0, 0.1, 300.0)]
        [TestCase(3600.0, 1.0, 300.0)]
        [TestCase(86400.0, 1.0, 3600.0)]
        [TestCase(86400.0, 5.0, 3600.0)]
        public void IdleSimulation_GrowsCashMonotonically_WithoutNonFiniteValues(
            double durationSeconds, double deltaTime, double checkpointIntervalSeconds)
        {
            const double openingCash = 1000.0;
            var pipeline = PipelineTestBed.Create(
                BigDouble.FromDouble(openingCash),
                new AlternatingRandomSource(0.10, 0.99));
            pipeline.SelectRocket(2);
            Assert.That(pipeline.UnlockRecovery(), Is.True);
            Assert.That(pipeline.CurrentBottleneck, Is.EqualTo(BottleneckState.BALANCED));

            int assembled = 0;
            int launched = 0;
            int stages = 0;
            int landingStarts = 0;
            int recovered = 0;
            int writtenOff = 0;
            BigDouble stageIncome = BigDouble.Zero;
            BigDouble recoveryIncome = BigDouble.Zero;

            pipeline.OnRocketAssembled += (sender, args) =>
            {
                assembled++;
                AssertFinitePositive(args.Rocket.BaseLaunchValue, "assembled rocket value");
            };
            pipeline.OnRocketLaunched += (sender, args) =>
            {
                launched++;
                Assert.That(args.Rocket.SupportsRecoveryInUse, Is.True);
            };
            pipeline.OnLaunchStageRevenue += (sender, args) =>
            {
                stages++;
                AssertMoneyEvent(args.Amount, "stage revenue");
                stageIncome += args.Amount;
                Assert.That(args.StageIndex, Is.InRange(0, 4));
            };
            pipeline.OnBoosterLandingStarted += (sender, args) =>
            {
                landingStarts++;
                Assert.That(args.Booster, Is.Not.Null);
                Assert.That(double.IsFinite(args.StartedAtSec), Is.True);
            };
            pipeline.OnBoosterRecovered += (sender, args) =>
            {
                AssertMoneyEvent(args.CashReward, "recovery reward");
                Assert.That(double.IsFinite(args.ScienceReward), Is.True);
                Assert.That(args.ScienceReward, Is.GreaterThanOrEqualTo(0.0));
                recoveryIncome += args.CashReward;
                if (args.Outcome == RecoveryOutcome.Recovered)
                {
                    recovered++;
                }
                else
                {
                    Assert.That(args.Outcome, Is.EqualTo(RecoveryOutcome.RUD));
                    writtenOff++;
                }
            };

            pipeline.Tick(0.0);
            int steps = checked((int)Math.Round(durationSeconds / deltaTime));
            Assert.That(steps * deltaTime, Is.EqualTo(durationSeconds).Within(1e-6));

            BigDouble previousCash = pipeline.Economy.Cash;
            double lastCheckpointCash = openingCash;
            double nextCheckpoint = checkpointIntervalSeconds;
            int checkpoints = 0;

            for (int i = 0; i < steps; i++)
            {
                pipeline.Tick(deltaTime);
                BigDouble cash = pipeline.Economy.Cash;
                AssertHealthy(pipeline, cash);
                Assert.That(cash >= previousCash, Is.True,
                    "Cash decreased during an idle run with no upgrade purchases.");
                previousCash = cash;

                double nominalElapsed = (i + 1) * deltaTime;
                if (nominalElapsed + 1e-7 >= nextCheckpoint)
                {
                    double checkpointCash = PipelineTestBed.AssertMoney(cash);
                    Assert.That(checkpointCash, Is.GreaterThan(lastCheckpointCash),
                        "Each checkpoint must show real earned income.");
                    lastCheckpointCash = checkpointCash;
                    nextCheckpoint += checkpointIntervalSeconds;
                    checkpoints++;
                }
            }

            Assert.That(checkpoints, Is.GreaterThanOrEqualTo(12));
            Assert.That(pipeline.ElapsedSeconds, Is.EqualTo(durationSeconds).Within(durationSeconds * 1e-9));
            Assert.That(assembled, Is.GreaterThan(100));
            Assert.That(launched, Is.EqualTo(assembled));
            Assert.That(stages, Is.GreaterThan(500));
            Assert.That(landingStarts, Is.EqualTo(
                recovered + writtenOff + pipeline.Recovery.BusyBayCount + pipeline.Recovery.WaitingCount),
                "Every landing is either settled or still in flight at the final tick.");
            Assert.That(recovered, Is.GreaterThan(0));
            Assert.That(writtenOff, Is.GreaterThan(0));
            Assert.That(pipeline.Economy.Science,
                Is.EqualTo(writtenOff * pipeline.Rules.SalvageScience).Within(1e-9));

            double finalCash = PipelineTestBed.AssertMoney(pipeline.Economy.Cash);
            double expectedLedger = openingCash + stageIncome.ToDouble() + recoveryIncome.ToDouble();
            Assert.That(finalCash, Is.EqualTo(expectedLedger).Within(expectedLedger * 1e-10),
                "Cash must equal opening funds plus all emitted stage and recovery credits.");
            Assert.That(finalCash, Is.GreaterThan(lastCheckpointCash * 0.999999));
            Assert.That(finalCash, Is.LessThan(1e100), "The scenario should remain in an ordinary numeric range.");
        }

        private static void AssertHealthy(PipelineOrchestrator pipeline, BigDouble cash)
        {
            Assert.That(cash.IsFinite, Is.True);
            Assert.That(cash.Sign, Is.GreaterThanOrEqualTo(0));
            Assert.That(double.IsFinite(pipeline.Economy.Science), Is.True);
            Assert.That(pipeline.Economy.Science, Is.GreaterThanOrEqualTo(0.0));
            AssertForecastFinite(pipeline.Economy.MilestoneMultiplier);
            AssertFinitePositive(BigDouble.FromDouble(pipeline.VabRpm), "VAB RPM");
            AssertFinitePositive(BigDouble.FromDouble(pipeline.PadRpm), "pad RPM");
            AssertFinitePositive(BigDouble.FromDouble(pipeline.RecoveryRpm), "recovery RPM");
            AssertFinitePositive(BigDouble.FromDouble(pipeline.CurrentCoordinationMultiplier), "coordination");
        }

        private static void AssertMoneyEvent(BigDouble value, string label)
        {
            Assert.That(value.IsFinite, Is.True, label + " must be finite.");
            Assert.That(value.Sign, Is.GreaterThanOrEqualTo(0), label + " must not be negative.");
            Assert.That(double.IsFinite(value.ToDouble()), Is.True, label + " must convert to a finite double.");
        }

        private static void AssertForecastFinite(double value)
        {
            Assert.That(double.IsFinite(value), Is.True, "Forecast value must be finite.");
            Assert.That(value, Is.GreaterThanOrEqualTo(0.0));
        }

        private static void AssertFinitePositive(BigDouble value, string label)
        {
            Assert.That(value.IsFinite, Is.True, label + " must be finite.");
            Assert.That(value.Sign, Is.GreaterThan(0), label + " must be positive.");
            Assert.That(double.IsFinite(value.ToDouble()), Is.True, label + " must convert to a finite double.");
            Assert.That(value.ToDouble(), Is.GreaterThan(0.0));
        }
    }
}
