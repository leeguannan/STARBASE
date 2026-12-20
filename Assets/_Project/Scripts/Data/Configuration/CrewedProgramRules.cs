using System;
using System.Collections.Generic;

namespace Starbase.Data.Configuration
{
    public enum CrewedModuleKind
    {
        CrewPod,
        EscapeTower
    }

    /// <summary>One-way crew-rating purchases, paid in cash and research together.</summary>
    public sealed class CrewedResearchRules
    {
        internal CrewedResearchRules(BigDouble crewPodCashCost, double crewPodScienceCost,
            BigDouble escapeTowerCashCost, double escapeTowerScienceCost)
        {
            CrewPodCashCost = crewPodCashCost;
            CrewPodScienceCost = crewPodScienceCost;
            EscapeTowerCashCost = escapeTowerCashCost;
            EscapeTowerScienceCost = escapeTowerScienceCost;
        }

        public BigDouble CrewPodCashCost { get; private set; }
        public double CrewPodScienceCost { get; private set; }
        public BigDouble EscapeTowerCashCost { get; private set; }
        public double EscapeTowerScienceCost { get; private set; }

        public BigDouble CashCost(CrewedModuleKind kind)
        {
            switch (kind)
            {
                case CrewedModuleKind.CrewPod: return CrewPodCashCost;
                case CrewedModuleKind.EscapeTower: return EscapeTowerCashCost;
                default: throw new ArgumentOutOfRangeException(nameof(kind));
            }
        }

        public double ScienceCost(CrewedModuleKind kind)
        {
            switch (kind)
            {
                case CrewedModuleKind.CrewPod: return CrewPodScienceCost;
                case CrewedModuleKind.EscapeTower: return EscapeTowerScienceCost;
                default: throw new ArgumentOutOfRangeException(nameof(kind));
            }
        }
    }

    /// <summary>Endpoint values of the linear human-rating payout curve for one rocket generation.</summary>
    public sealed class CrewedRevenueBand
    {
        internal CrewedRevenueBand(int tier, double atThresholdMultiplier, double atReliabilityCapMultiplier)
        {
            Tier = tier;
            AtThresholdMultiplier = atThresholdMultiplier;
            AtReliabilityCapMultiplier = atReliabilityCapMultiplier;
        }

        public int Tier { get; private set; }
        public double AtThresholdMultiplier { get; private set; }
        public double AtReliabilityCapMultiplier { get; private set; }
    }

    /// <summary>
    /// Human-rating revenue premium. Reliability is interpolated between the shared
    /// crew threshold and the hard performance cap; no presentation value is stored here.
    /// </summary>
    public sealed class CrewedRevenueRules
    {
        private readonly CrewedRevenueBand[] _bands;

        internal CrewedRevenueRules(double minimumMultiplier, double maximumMultiplier,
            double reliabilityThreshold, double reliabilityCap, CrewedRevenueBand[] bands)
        {
            MinimumMultiplier = minimumMultiplier;
            MaximumMultiplier = maximumMultiplier;
            ReliabilityThreshold = reliabilityThreshold;
            ReliabilityCap = reliabilityCap;
            _bands = bands;
        }

        public double MinimumMultiplier { get; private set; }
        public double MaximumMultiplier { get; private set; }
        public double ReliabilityThreshold { get; private set; }
        public double ReliabilityCap { get; private set; }
        public IReadOnlyList<CrewedRevenueBand> Bands { get { return _bands; } }

        public CrewedRevenueBand BandFor(int tier)
        {
            for (int i = 0; i < _bands.Length; i++)
            {
                if (_bands[i].Tier == tier) { return _bands[i]; }
            }
            throw new ArgumentOutOfRangeException(nameof(tier), "No crewed revenue band exists for rocket tier " + tier + ".");
        }

        public double MultiplierFor(int tier, double reliability)
        {
            if (double.IsNaN(reliability) || double.IsInfinity(reliability) || reliability < 0.0 || reliability > 1.0)
            {
                throw new ArgumentOutOfRangeException(nameof(reliability), "Reliability must be finite and within [0, 1].");
            }
            CrewedRevenueBand band = BandFor(tier);
            double span = ReliabilityCap - ReliabilityThreshold;
            double progress = span > 0.0 ? (reliability - ReliabilityThreshold) / span : 0.0;
            if (progress < 0.0) { progress = 0.0; }
            if (progress > 1.0) { progress = 1.0; }
            return band.AtThresholdMultiplier + (band.AtReliabilityCapMultiplier - band.AtThresholdMultiplier) * progress;
        }
    }

    public sealed class CrewedSuccessRewardRules
    {
        internal CrewedSuccessRewardRules(double reputation, double science)
        {
            Reputation = reputation;
            Science = science;
        }

        public double Reputation { get; private set; }
        public double Science { get; private set; }
    }

    /// <summary>Abort is always funded: safety telemetry and an insurance floor, never a debit.</summary>
    public sealed class EscapeSystemRules
    {
        internal EscapeSystemRules(double insurancePayoutCoefficient, double safetyTelemetryScience)
        {
            InsurancePayoutCoefficient = insurancePayoutCoefficient;
            SafetyTelemetryScience = safetyTelemetryScience;
        }

        public double InsurancePayoutCoefficient { get; private set; }
        public double SafetyTelemetryScience { get; private set; }
    }

    public sealed class CrewedProgramRules
    {
        private CrewedProgramRules(CrewedResearchRules research, CrewedRevenueRules revenue,
            CrewedSuccessRewardRules successRewards, EscapeSystemRules escapeSystem)
        {
            Research = research;
            Revenue = revenue;
            SuccessRewards = successRewards;
            EscapeSystem = escapeSystem;
        }

        public CrewedResearchRules Research { get; private set; }
        public CrewedRevenueRules Revenue { get; private set; }
        public CrewedSuccessRewardRules SuccessRewards { get; private set; }
        public EscapeSystemRules EscapeSystem { get; private set; }

        internal static CrewedProgramRules FromJson(JsonValue node, double reliabilityThreshold, double reliabilityCap)
        {
            const string Path = "pipeline.json.crewedProgram";
            JsonValue research = ConfigFields.Object(ConfigFields.Required(node, "research", Path), Path + ".research");
            string researchPath = Path + ".research";
            var researchRules = new CrewedResearchRules(
                ConfigFields.Positive(ConfigFields.Big(research, "crewPodCashCost", researchPath), researchPath + ".crewPodCashCost"),
                ConfigFields.AtLeast(ConfigFields.Double(research, "crewPodScienceCost", researchPath), 0.0, researchPath + ".crewPodScienceCost"),
                ConfigFields.Positive(ConfigFields.Big(research, "escapeTowerCashCost", researchPath), researchPath + ".escapeTowerCashCost"),
                ConfigFields.AtLeast(ConfigFields.Double(research, "escapeTowerScienceCost", researchPath), 0.0, researchPath + ".escapeTowerScienceCost"));

            JsonValue revenue = ConfigFields.Object(ConfigFields.Required(node, "revenue", Path), Path + ".revenue");
            string revenuePath = Path + ".revenue";
            double minimum = ConfigFields.GreaterThan(ConfigFields.Double(revenue, "minimumMultiplier", revenuePath), 1.0, revenuePath + ".minimumMultiplier");
            double maximum = ConfigFields.GreaterThan(ConfigFields.Double(revenue, "maximumMultiplier", revenuePath), minimum, revenuePath + ".maximumMultiplier");
            IReadOnlyList<JsonValue> tiers = ConfigFields.Array(ConfigFields.Required(revenue, "tiers", revenuePath), revenuePath + ".tiers");
            if (tiers.Count == 0) { ConfigFields.Fail(revenuePath + ".tiers", "must contain at least one crew-rated generation"); }
            var bands = new CrewedRevenueBand[tiers.Count];
            double previousCap = 0.0;
            for (int i = 0; i < tiers.Count; i++)
            {
                string tierPath = revenuePath + ".tiers[" + i.ToString(System.Globalization.CultureInfo.InvariantCulture) + "]";
                JsonValue entry = ConfigFields.Object(tiers[i], tierPath);
                int tier = ConfigFields.AtLeast(ConfigFields.Int(entry, "tier", tierPath), 2, tierPath + ".tier");
                if (i > 0 && tier <= bands[i - 1].Tier) { ConfigFields.Fail(tierPath + ".tier", "tiers must be unique and strictly ascending"); }
                double floor = ConfigFields.InRange(ConfigFields.Double(entry, "atThresholdMultiplier", tierPath), minimum, maximum, tierPath + ".atThresholdMultiplier");
                double ceiling = ConfigFields.InRange(ConfigFields.Double(entry, "atReliabilityCapMultiplier", tierPath), floor, maximum, tierPath + ".atReliabilityCapMultiplier");
                if (ceiling < previousCap) { ConfigFields.Fail(tierPath + ".atReliabilityCapMultiplier", "higher generations cannot pay less at the reliability cap"); }
                previousCap = ceiling;
                bands[i] = new CrewedRevenueBand(tier, floor, ceiling);
            }
            var revenueRules = new CrewedRevenueRules(minimum, maximum, reliabilityThreshold, reliabilityCap, bands);

            JsonValue success = ConfigFields.Object(ConfigFields.Required(node, "successRewards", Path), Path + ".successRewards");
            string successPath = Path + ".successRewards";
            var successRules = new CrewedSuccessRewardRules(
                ConfigFields.AtLeast(ConfigFields.Double(success, "reputation", successPath), 0.0, successPath + ".reputation"),
                ConfigFields.AtLeast(ConfigFields.Double(success, "science", successPath), 0.0, successPath + ".science"));

            JsonValue escape = ConfigFields.Object(ConfigFields.Required(node, "escapeSystem", Path), Path + ".escapeSystem");
            string escapePath = Path + ".escapeSystem";
            var escapeRules = new EscapeSystemRules(
                ConfigFields.GreaterThan(ConfigFields.Double(escape, "insurancePayoutCoefficient", escapePath), 0.0, escapePath + ".insurancePayoutCoefficient"),
                ConfigFields.AtLeast(ConfigFields.Double(escape, "safetyTelemetryScience", escapePath), 0.0, escapePath + ".safetyTelemetryScience"));
            return new CrewedProgramRules(researchRules, revenueRules, successRules, escapeRules);
        }
    }
}
