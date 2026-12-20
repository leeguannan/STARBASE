using System;
using Starbase.Data;

namespace Starbase.Simulation.Pipeline
{
    public readonly struct OfflineEarningsQuote
    {
        internal OfflineEarningsQuote(double accruedSeconds, BigDouble baseCash)
            : this(accruedSeconds, baseCash, 0.0, 0.0) { }
        internal OfflineEarningsQuote(double accruedSeconds, BigDouble baseCash, double baseScience, double baseReputation)
        {
            AccruedSeconds = accruedSeconds;
            BaseCash = baseCash;
            BaseScience = baseScience;
            BaseReputation = baseReputation;
        }
        public double AccruedSeconds { get; }
        public BigDouble BaseCash { get; }
        public double BaseScience { get; }
        public double BaseReputation { get; }
        public bool IsEligible
        {
            get
            {
                return AccruedSeconds > 0.0 && BaseCash.Sign >= 0 && BaseCash.IsFinite
                    && (BaseCash.Sign > 0 || BaseScience > 0.0 || BaseReputation > 0.0);
            }
        }
    }

    /// <summary>An unpaid, persisted offer. Ad completion alone never credits any resource.</summary>
    public sealed class OfflineEarningsOffer
    {
        internal OfflineEarningsOffer(string offerId, double accruedSeconds, BigDouble baseCash, double rewardedMultiplier)
            : this(offerId, accruedSeconds, baseCash, rewardedMultiplier, 0.0, 0.0) { }
        internal OfflineEarningsOffer(string offerId, double accruedSeconds, BigDouble baseCash, double rewardedMultiplier,
            double baseScience, double baseReputation)
        {
            OfferId = offerId;
            AccruedSeconds = accruedSeconds;
            BaseCash = baseCash;
            RewardedMultiplier = rewardedMultiplier;
            BaseScience = baseScience;
            BaseReputation = baseReputation;
        }
        public string OfferId { get; }
        public double AccruedSeconds { get; }
        public BigDouble BaseCash { get; }
        public double RewardedMultiplier { get; }
        public double BaseScience { get; }
        public double BaseReputation { get; }
        public BigDouble RewardedCash
        {
            get { return BaseCash * BigDouble.FromDouble(RewardedMultiplier); }
        }
        public double RewardedScience { get { return BaseScience * RewardedMultiplier; } }
        public double RewardedReputation { get { return BaseReputation * RewardedMultiplier; } }
    }

    public readonly struct OfflineEarningsSettlement
    {
        internal OfflineEarningsSettlement(string offerId, BigDouble cash, bool rewarded)
            : this(offerId, cash, rewarded, 0.0, 0.0) { }
        internal OfflineEarningsSettlement(string offerId, BigDouble cash, bool rewarded, double science, double reputation)
        {
            OfferId = offerId; Cash = cash; WasRewarded = rewarded; Science = science; Reputation = reputation;
        }
        public string OfferId { get; }
        public BigDouble Cash { get; }
        public bool WasRewarded { get; }
        public double Science { get; }
        public double Reputation { get; }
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
    /// cycle, launch proceeds and expected recovery return, plus orbital station
    /// research and reputation. The same O(1) closed form applies the configured
    /// away cap, base share and ad multiplier to every resource.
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

            double stationScience = 0.0;
            double stationReputation = 0.0;
            if (orchestrator.Station != null)
            {
                double sciencePerMinute = orchestrator.Station.SciencePerMinute;
                double reputationPerMinute = orchestrator.Station.ReputationPerMinute;
                if (double.IsNaN(sciencePerMinute) || double.IsInfinity(sciencePerMinute) || sciencePerMinute < 0.0
                    || double.IsNaN(reputationPerMinute) || double.IsInfinity(reputationPerMinute) || reputationPerMinute < 0.0)
                { throw new InvalidOperationException("Orbital station production rate is invalid."); }
                double awayMinutes = effectiveSeconds / 60.0;
                stationScience = sciencePerMinute * awayMinutes * rules.BaseIncomeShare;
                stationReputation = reputationPerMinute * awayMinutes * rules.BaseIncomeShare;
                if (double.IsNaN(stationScience) || double.IsInfinity(stationScience) || double.IsNaN(stationReputation) || double.IsInfinity(stationReputation))
                { throw new OverflowException("Offline station valuation produced a non-finite amount."); }
            }

            BigDouble baseCash = BigDouble.Zero;
            double effectiveRpm = Math.Min(orchestrator.Vab.Rpm, orchestrator.Launch.Rpm);
            if (!double.IsNaN(effectiveRpm) && !double.IsInfinity(effectiveRpm) && effectiveRpm > 0.0)
            {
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
                baseCash = expectedPerRocket * BigDouble.FromDouble(expectedCycles)
                    * BigDouble.FromDouble(rules.BaseIncomeShare);
                if (!baseCash.IsFinite || baseCash.Sign < 0)
                {
                    throw new OverflowException("Offline valuation produced a non-finite amount.");
                }
            }
            return new OfflineEarningsQuote(effectiveSeconds, baseCash, stationScience, stationReputation);
        }
    }
}
