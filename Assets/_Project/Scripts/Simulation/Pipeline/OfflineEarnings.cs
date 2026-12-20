using System;
using Starbase.Data;

namespace Starbase.Simulation.Pipeline
{
    public readonly struct OfflineEarningsQuote
    {
        internal OfflineEarningsQuote(double accruedSeconds, BigDouble baseCash)
        {
            AccruedSeconds = accruedSeconds;
            BaseCash = baseCash;
        }
        public double AccruedSeconds { get; }
        public BigDouble BaseCash { get; }
        public bool IsEligible { get { return AccruedSeconds > 0.0 && BaseCash.Sign > 0 && BaseCash.IsFinite; } }
    }

    /// <summary>An unpaid, persisted offer. Ad completion alone never credits cash.</summary>
    public sealed class OfflineEarningsOffer
    {
        internal OfflineEarningsOffer(string offerId, double accruedSeconds, BigDouble baseCash, double rewardedMultiplier)
        {
            OfferId = offerId;
            AccruedSeconds = accruedSeconds;
            BaseCash = baseCash;
            RewardedMultiplier = rewardedMultiplier;
        }
        public string OfferId { get; }
        public double AccruedSeconds { get; }
        public BigDouble BaseCash { get; }
        public double RewardedMultiplier { get; }
        public BigDouble RewardedCash
        {
            get { return BaseCash * BigDouble.FromDouble(RewardedMultiplier); }
        }
    }

    public readonly struct OfflineEarningsSettlement
    {
        internal OfflineEarningsSettlement(string offerId, BigDouble cash, bool rewarded)
        {
            OfferId = offerId; Cash = cash; WasRewarded = rewarded;
        }
        public string OfferId { get; }
        public BigDouble Cash { get; }
        public bool WasRewarded { get; }
    }

    public sealed class OfflineEarningsClaimedEventArgs : EventArgs
    {
        internal OfflineEarningsClaimedEventArgs(OfflineEarningsSettlement settlement)
        {
            Settlement = settlement;
        }
        public OfflineEarningsSettlement Settlement { get; }
    }

    /// <summary>
    /// Steady-state expected payout for away time: completed rockets per effective
    /// cycle, launch proceeds, then expected recovery return for the current rocket,
    /// reliability and reuse benefit. No random draws, wall clock or I/O are used.
    /// </summary>
    public static class OfflineEarningsCalculator
    {
        public static OfflineEarningsQuote Calculate(PipelineOrchestrator orchestrator, double elapsedSeconds)
        {
            if (orchestrator == null) { throw new ArgumentNullException(nameof(orchestrator)); }
            if (double.IsNaN(elapsedSeconds) || double.IsInfinity(elapsedSeconds) || elapsedSeconds <= 0.0)
            {
                return new OfflineEarningsQuote(0.0, BigDouble.Zero);
            }
            var rules = orchestrator.Rules.OfflineEarnings;
            double effectiveSeconds = Math.Min(elapsedSeconds, rules.MaximumOfflineSec);
            if (effectiveSeconds < rules.MinimumOfflineSec)
            {
                return new OfflineEarningsQuote(0.0, BigDouble.Zero);
            }

            double effectiveRpm = Math.Min(orchestrator.Vab.Rpm, orchestrator.Launch.Rpm);
            if (double.IsNaN(effectiveRpm) || double.IsInfinity(effectiveRpm) || effectiveRpm <= 0.0)
            {
                return new OfflineEarningsQuote(0.0, BigDouble.Zero);
            }

            double expectedCycles = effectiveRpm * effectiveSeconds / 60.0;
            BigDouble launchValue = orchestrator.EstimateOfflineLaunchValue();
            double expectedRecoveryFactor = 1.0;
            if (orchestrator.Recovery.IsUnlocked && orchestrator.ActiveRocket.SupportsRecovery)
            {
                double probability = Math.Max(0.0, Math.Min(1.0, orchestrator.EstimateOfflineRecoveryProbability()));
                double reuse = orchestrator.Recovery.BenefitMultiplier;
                double salvage = orchestrator.Rules.SalvageValueShare;
                expectedRecoveryFactor += probability * reuse + (1.0 - probability) * salvage;
            }
            BigDouble expectedPerRocket = launchValue * BigDouble.FromDouble(expectedRecoveryFactor);
            BigDouble baseCash = expectedPerRocket * BigDouble.FromDouble(expectedCycles)
                * BigDouble.FromDouble(rules.BaseIncomeShare);
            if (!baseCash.IsFinite || baseCash.Sign < 0)
            {
                throw new OverflowException("Offline valuation produced a non-finite amount.");
            }
            return new OfflineEarningsQuote(effectiveSeconds, baseCash);
        }
    }
}
