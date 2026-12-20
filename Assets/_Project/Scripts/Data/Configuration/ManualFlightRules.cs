using System;

namespace Starbase.Data.Configuration
{
    public sealed class IgnitionRules
    {
        internal IgnitionRules(double durationSec, double chargeRatePerSec, double greenMin, double greenMax)
        {
            DurationSec = durationSec;
            ChargeRatePerSec = chargeRatePerSec;
            GreenMin = greenMin;
            GreenMax = greenMax;
        }

        public double DurationSec { get; private set; }
        public double ChargeRatePerSec { get; private set; }
        public double GreenMin { get; private set; }
        public double GreenMax { get; private set; }
    }

    public sealed class MaxQRules
    {
        internal MaxQRules(double durationSec, double initialPressure, double risePerSec, double fallPerSec,
            double greenMin, double greenMax, double overheatRatePerSec, double coolRatePerSec,
            double outsidePenaltyPerSec, double overheatPenalty, double thermalTripScore, double tapThrottleSec)
        {
            DurationSec = durationSec;
            InitialPressure = initialPressure;
            RisePerSec = risePerSec;
            FallPerSec = fallPerSec;
            GreenMin = greenMin;
            GreenMax = greenMax;
            OverheatRatePerSec = overheatRatePerSec;
            CoolRatePerSec = coolRatePerSec;
            OutsidePenaltyPerSec = outsidePenaltyPerSec;
            OverheatPenalty = overheatPenalty;
            ThermalTripScore = thermalTripScore;
            TapThrottleSec = tapThrottleSec;
        }

        public double DurationSec { get; private set; }
        public double InitialPressure { get; private set; }
        public double RisePerSec { get; private set; }
        public double FallPerSec { get; private set; }
        public double GreenMin { get; private set; }
        public double GreenMax { get; private set; }
        public double OverheatRatePerSec { get; private set; }
        public double CoolRatePerSec { get; private set; }
        public double OutsidePenaltyPerSec { get; private set; }
        public double OverheatPenalty { get; private set; }
        public double ThermalTripScore { get; private set; }
        /// <summary>Minimum throttle burst credited to a discrete tap that ends before a simulation step.</summary>
        public double TapThrottleSec { get; private set; }
    }

    public sealed class StagingRules
    {
        internal StagingRules(double burnDurationSec, double greenMin, double greenMax,
            double earlyFloorScore, double depletedScore, double earlyCurveExponent, double lateCurveExponent)
        {
            BurnDurationSec = burnDurationSec;
            GreenMin = greenMin;
            GreenMax = greenMax;
            EarlyFloorScore = earlyFloorScore;
            DepletedScore = depletedScore;
            EarlyCurveExponent = earlyCurveExponent;
            LateCurveExponent = lateCurveExponent;
        }

        public double BurnDurationSec { get; private set; }
        public double GreenMin { get; private set; }
        public double GreenMax { get; private set; }
        public double EarlyFloorScore { get; private set; }
        public double DepletedScore { get; private set; }
        public double EarlyCurveExponent { get; private set; }
        public double LateCurveExponent { get; private set; }
    }

    public sealed class ManualFlightSettlementRules
    {
        internal ManualFlightSettlementRules(double baseHeightFactor, double ignitionHeightWeight,
            double maxQHeightWeight, double stagingHeightWeight, double minimumHeightFactor,
            double maximumHeightFactor, double gradeSThreshold, double gradeAThreshold,
            double cashMultiplierMin, double cashMultiplierMax, double scienceMin, double scienceMax)
        {
            BaseHeightFactor = baseHeightFactor;
            IgnitionHeightWeight = ignitionHeightWeight;
            MaxQHeightWeight = maxQHeightWeight;
            StagingHeightWeight = stagingHeightWeight;
            MinimumHeightFactor = minimumHeightFactor;
            MaximumHeightFactor = maximumHeightFactor;
            GradeSThreshold = gradeSThreshold;
            GradeAThreshold = gradeAThreshold;
            CashMultiplierMin = cashMultiplierMin;
            CashMultiplierMax = cashMultiplierMax;
            ScienceMin = scienceMin;
            ScienceMax = scienceMax;
        }

        public double BaseHeightFactor { get; private set; }
        public double IgnitionHeightWeight { get; private set; }
        public double MaxQHeightWeight { get; private set; }
        public double StagingHeightWeight { get; private set; }
        public double MinimumHeightFactor { get; private set; }
        public double MaximumHeightFactor { get; private set; }
        public double GradeSThreshold { get; private set; }
        public double GradeAThreshold { get; private set; }
        public double CashMultiplierMin { get; private set; }
        public double CashMultiplierMax { get; private set; }
        public double ScienceMin { get; private set; }
        public double ScienceMax { get; private set; }
    }

    /// <summary>Balance and timing for the authored three-stage manual ascent.</summary>
    public sealed class ManualFlightRules
    {
        private const double BalanceTolerance = 1e-9;

        internal ManualFlightRules(double integrationStepSec, IgnitionRules ignition, MaxQRules maxQ,
            StagingRules staging, ManualFlightSettlementRules settlement)
        {
            IntegrationStepSec = integrationStepSec;
            Ignition = ignition;
            MaxQ = maxQ;
            Staging = staging;
            Settlement = settlement;
        }

        public double IntegrationStepSec { get; private set; }
        public IgnitionRules Ignition { get; private set; }
        public MaxQRules MaxQ { get; private set; }
        public StagingRules Staging { get; private set; }
        public ManualFlightSettlementRules Settlement { get; private set; }

        internal static ManualFlightRules FromJson(JsonValue owner)
        {
            const string Root = "pipeline.json.manualFlight";
            double step = ConfigFields.InRange(
                ConfigFields.Double(owner, "integrationStepSec", Root), 0.000001, 0.1,
                Root + ".integrationStepSec");

            JsonValue ignition = ConfigFields.Object(ConfigFields.Required(owner, "ignition", Root), Root + ".ignition");
            const string Ign = Root + ".ignition";
            double ignitionDuration = ConfigFields.GreaterThan(
                ConfigFields.Double(ignition, "durationSec", Ign), 0.0, Ign + ".durationSec");
            double chargeRate = ConfigFields.GreaterThan(
                ConfigFields.Double(ignition, "chargeRatePerSec", Ign), 0.0, Ign + ".chargeRatePerSec");
            double ignitionMin = ConfigFields.InRange(
                ConfigFields.Double(ignition, "greenMin", Ign), BalanceTolerance, 1.0, Ign + ".greenMin");
            double ignitionMax = ConfigFields.InRange(
                ConfigFields.Double(ignition, "greenMax", Ign), BalanceTolerance, 1.0, Ign + ".greenMax");
            if (ignitionMin >= ignitionMax) { ConfigFields.Fail(Ign + ".greenMin", "must be below greenMax"); }
            var ignitionRules = new IgnitionRules(ignitionDuration, chargeRate, ignitionMin, ignitionMax);

            JsonValue maxQ = ConfigFields.Object(ConfigFields.Required(owner, "maxQ", Root), Root + ".maxQ");
            const string Q = Root + ".maxQ";
            double maxQDuration = ConfigFields.GreaterThan(
                ConfigFields.Double(maxQ, "durationSec", Q), 0.0, Q + ".durationSec");
            double initialPressure = ConfigFields.InRange(
                ConfigFields.Double(maxQ, "initialPressure", Q), 0.0, 1.0, Q + ".initialPressure");
            double rise = ConfigFields.GreaterThan(
                ConfigFields.Double(maxQ, "risePerSec", Q), 0.0, Q + ".risePerSec");
            double fall = ConfigFields.GreaterThan(
                ConfigFields.Double(maxQ, "fallPerSec", Q), 0.0, Q + ".fallPerSec");
            double maxQMin = ConfigFields.InRange(
                ConfigFields.Double(maxQ, "greenMin", Q), BalanceTolerance, 1.0, Q + ".greenMin");
            double maxQMax = ConfigFields.InRange(
                ConfigFields.Double(maxQ, "greenMax", Q), BalanceTolerance, 1.0, Q + ".greenMax");
            if (maxQMin >= maxQMax) { ConfigFields.Fail(Q + ".greenMin", "must be below greenMax"); }
            if (initialPressure > maxQMin) { ConfigFields.Fail(Q + ".initialPressure", "must not exceed greenMin"); }
            double overheatRate = ConfigFields.GreaterThan(
                ConfigFields.Double(maxQ, "overheatRatePerSec", Q), 0.0, Q + ".overheatRatePerSec");
            double coolRate = ConfigFields.GreaterThan(
                ConfigFields.Double(maxQ, "coolRatePerSec", Q), 0.0, Q + ".coolRatePerSec");
            double outsidePenalty = ConfigFields.AtLeast(
                ConfigFields.Double(maxQ, "outsidePenaltyPerSec", Q), 0.0, Q + ".outsidePenaltyPerSec");
            double overheatPenalty = ConfigFields.AtLeast(
                ConfigFields.Double(maxQ, "overheatPenalty", Q), 0.0, Q + ".overheatPenalty");
            double thermalScore = ConfigFields.InRange(
                ConfigFields.Double(maxQ, "thermalTripScore", Q), 0.0, 1.0, Q + ".thermalTripScore");
            double tapThrottle = ConfigFields.GreaterThan(
                ConfigFields.Double(maxQ, "tapThrottleSec", Q), 0.0, Q + ".tapThrottleSec");
            var maxQRules = new MaxQRules(maxQDuration, initialPressure, rise, fall, maxQMin, maxQMax,
                overheatRate, coolRate, outsidePenalty, overheatPenalty, thermalScore, tapThrottle);

            JsonValue staging = ConfigFields.Object(ConfigFields.Required(owner, "staging", Root), Root + ".staging");
            const string Stg = Root + ".staging";
            double burnDuration = ConfigFields.GreaterThan(
                ConfigFields.Double(staging, "burnDurationSec", Stg), 0.0, Stg + ".burnDurationSec");
            double stagingMin = ConfigFields.InRange(
                ConfigFields.Double(staging, "greenMin", Stg), BalanceTolerance, 1.0, Stg + ".greenMin");
            double stagingMax = ConfigFields.InRange(
                ConfigFields.Double(staging, "greenMax", Stg), BalanceTolerance, 1.0, Stg + ".greenMax");
            if (stagingMin >= stagingMax) { ConfigFields.Fail(Stg + ".greenMin", "must be below greenMax"); }
            if (stagingMax >= 1.0) { ConfigFields.Fail(Stg + ".greenMax", "must leave a late window before fuel depletion"); }
            double earlyFloor = ConfigFields.InRange(
                ConfigFields.Double(staging, "earlyFloorScore", Stg), 0.0, 1.0, Stg + ".earlyFloorScore");
            double depleted = ConfigFields.InRange(
                ConfigFields.Double(staging, "depletedScore", Stg), 0.0, 1.0, Stg + ".depletedScore");
            double earlyExp = ConfigFields.GreaterThan(
                ConfigFields.Double(staging, "earlyCurveExponent", Stg), 0.0, Stg + ".earlyCurveExponent");
            double lateExp = ConfigFields.GreaterThan(
                ConfigFields.Double(staging, "lateCurveExponent", Stg), 0.0, Stg + ".lateCurveExponent");
            var stagingRules = new StagingRules(burnDuration, stagingMin, stagingMax, earlyFloor, depleted, earlyExp, lateExp);

            JsonValue settle = ConfigFields.Object(ConfigFields.Required(owner, "settlement", Root), Root + ".settlement");
            const string Set = Root + ".settlement";
            double baseFactor = ConfigFields.InRange(
                ConfigFields.Double(settle, "baseHeightFactor", Set), 0.0, 1.0, Set + ".baseHeightFactor");
            double ignitionWeight = ConfigFields.AtLeast(
                ConfigFields.Double(settle, "ignitionHeightWeight", Set), 0.0, Set + ".ignitionHeightWeight");
            double maxQWeight = ConfigFields.AtLeast(
                ConfigFields.Double(settle, "maxQHeightWeight", Set), 0.0, Set + ".maxQHeightWeight");
            double stagingWeight = ConfigFields.AtLeast(
                ConfigFields.Double(settle, "stagingHeightWeight", Set), 0.0, Set + ".stagingHeightWeight");
            double minimumFactor = ConfigFields.InRange(
                ConfigFields.Double(settle, "minimumHeightFactor", Set), 0.0, 1.0, Set + ".minimumHeightFactor");
            double maximumFactor = ConfigFields.GreaterThan(
                ConfigFields.Double(settle, "maximumHeightFactor", Set), 0.0, Set + ".maximumHeightFactor");
            if (Math.Abs(minimumFactor - baseFactor) > BalanceTolerance)
            {
                ConfigFields.Fail(Set + ".minimumHeightFactor", "must equal baseHeightFactor");
            }
            double perfect = baseFactor + ignitionWeight + maxQWeight + stagingWeight;
            if (Math.Abs(perfect - maximumFactor) > BalanceTolerance)
            {
                ConfigFields.Fail(Set + ".maximumHeightFactor", "must equal baseHeightFactor plus the three score weights");
            }
            double gradeS = ConfigFields.InRange(
                ConfigFields.Double(settle, "gradeSThreshold", Set), minimumFactor, maximumFactor, Set + ".gradeSThreshold");
            double gradeA = ConfigFields.InRange(
                ConfigFields.Double(settle, "gradeAThreshold", Set), minimumFactor, gradeS, Set + ".gradeAThreshold");
            double cashMin = ConfigFields.GreaterThan(
                ConfigFields.Double(settle, "cashMultiplierMin", Set), 0.0, Set + ".cashMultiplierMin");
            double cashMax = ConfigFields.AtLeast(
                ConfigFields.Double(settle, "cashMultiplierMax", Set), cashMin, Set + ".cashMultiplierMax");
            double scienceMin = ConfigFields.AtLeast(
                ConfigFields.Double(settle, "scienceMin", Set), 0.0, Set + ".scienceMin");
            double scienceMax = ConfigFields.AtLeast(
                ConfigFields.Double(settle, "scienceMax", Set), scienceMin, Set + ".scienceMax");
            var settlementRules = new ManualFlightSettlementRules(baseFactor, ignitionWeight, maxQWeight,
                stagingWeight, minimumFactor, maximumFactor, gradeS, gradeA, cashMin, cashMax, scienceMin, scienceMax);
            return new ManualFlightRules(step, ignitionRules, maxQRules, stagingRules, settlementRules);
        }
    }
}
