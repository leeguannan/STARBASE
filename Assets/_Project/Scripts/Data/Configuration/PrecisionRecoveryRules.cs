using System;

namespace Starbase.Data.Configuration
{
    public sealed class RecoveryChargeRules
    {
        internal RecoveryChargeRules(int launchesPerCharge, int maximumCharges, int initialCharges)
        {
            LaunchesPerCharge = launchesPerCharge;
            MaximumCharges = maximumCharges;
            InitialCharges = initialCharges;
        }
        public int LaunchesPerCharge { get; private set; }
        public int MaximumCharges { get; private set; }
        public int InitialCharges { get; private set; }
    }

    public sealed class RecoveryDescentRules
    {
        internal RecoveryDescentRules(double integrationStepSec, double initialAltitudeMeters,
            double initialDownwardVelocityMps, double gravityMps2, double terminalVelocityMps,
            double burnGateAltitudeMeters, double initialLateralOffsetMeters, double initialLateralVelocityMps,
            double windAccelerationMps2, double windPeriodSec, double windSecondaryRatio,
            double windSecondaryPeriodSec, double finAuthorityMps2, double lateralDampingPerSec,
            double fuelCapacity, double fuelBurnPerSec, double thrustAccelerationMps2, double splashdownOffsetMeters)
        {
            IntegrationStepSec = integrationStepSec;
            InitialAltitudeMeters = initialAltitudeMeters;
            InitialDownwardVelocityMps = initialDownwardVelocityMps;
            GravityMps2 = gravityMps2;
            TerminalVelocityMps = terminalVelocityMps;
            BurnGateAltitudeMeters = burnGateAltitudeMeters;
            InitialLateralOffsetMeters = initialLateralOffsetMeters;
            InitialLateralVelocityMps = initialLateralVelocityMps;
            WindAccelerationMps2 = windAccelerationMps2;
            WindPeriodSec = windPeriodSec;
            WindSecondaryRatio = windSecondaryRatio;
            WindSecondaryPeriodSec = windSecondaryPeriodSec;
            FinAuthorityMps2 = finAuthorityMps2;
            LateralDampingPerSec = lateralDampingPerSec;
            FuelCapacity = fuelCapacity;
            FuelBurnPerSec = fuelBurnPerSec;
            ThrustAccelerationMps2 = thrustAccelerationMps2;
            SplashdownOffsetMeters = splashdownOffsetMeters;
        }
        public double IntegrationStepSec { get; private set; }
        public double InitialAltitudeMeters { get; private set; }
        public double InitialDownwardVelocityMps { get; private set; }
        public double GravityMps2 { get; private set; }
        public double TerminalVelocityMps { get; private set; }
        public double DragCoefficient { get { return GravityMps2 / (TerminalVelocityMps * TerminalVelocityMps); } }
        public double BurnGateAltitudeMeters { get; private set; }
        public double InitialLateralOffsetMeters { get; private set; }
        public double InitialLateralVelocityMps { get; private set; }
        public double WindAccelerationMps2 { get; private set; }
        public double WindPeriodSec { get; private set; }
        public double WindSecondaryRatio { get; private set; }
        public double WindSecondaryPeriodSec { get; private set; }
        public double FinAuthorityMps2 { get; private set; }
        public double LateralDampingPerSec { get; private set; }
        public double FuelCapacity { get; private set; }
        public double FuelBurnPerSec { get; private set; }
        public double ThrustAccelerationMps2 { get; private set; }
        public double SplashdownOffsetMeters { get; private set; }
    }

    public sealed class RecoveryGradingRules
    {
        internal RecoveryGradingRules(double sOffset, double sSpeed, double aOffset, double aSpeed,
            double avionicsBaseTolerance, double avionicsPerLevelBonus, double maximumAvionicsTolerance)
        {
            BaseGradeSMaxOffsetMeters = sOffset;
            BaseGradeSMaxSpeedMps = sSpeed;
            BaseGradeAMaxOffsetMeters = aOffset;
            BaseGradeAMaxSpeedMps = aSpeed;
            AvionicsBaseTolerance = avionicsBaseTolerance;
            AvionicsPerLevelBonus = avionicsPerLevelBonus;
            MaximumAvionicsTolerance = maximumAvionicsTolerance;
        }
        public double BaseGradeSMaxOffsetMeters { get; private set; }
        public double BaseGradeSMaxSpeedMps { get; private set; }
        public double BaseGradeAMaxOffsetMeters { get; private set; }
        public double BaseGradeAMaxSpeedMps { get; private set; }
        public double AvionicsBaseTolerance { get; private set; }
        public double AvionicsPerLevelBonus { get; private set; }
        public double MaximumAvionicsTolerance { get; private set; }
        /// <summary>Higher avionics widens both the S and A acceptance windows without changing their order.</summary>
        public double ToleranceForAvionics(double avionicsLevel)
        {
            double level = avionicsLevel > 0.0 ? avionicsLevel : 0.0;
            return Math.Min(MaximumAvionicsTolerance, AvionicsBaseTolerance + AvionicsPerLevelBonus * level);
        }
        public double GradeSMaxOffsetMetersFor(double avionicsLevel) { return BaseGradeSMaxOffsetMeters * ToleranceForAvionics(avionicsLevel); }
        public double GradeSMaxSpeedMpsFor(double avionicsLevel) { return BaseGradeSMaxSpeedMps * ToleranceForAvionics(avionicsLevel); }
        public double GradeAMaxOffsetMetersFor(double avionicsLevel) { return BaseGradeAMaxOffsetMeters * ToleranceForAvionics(avionicsLevel); }
        public double GradeAMaxSpeedMpsFor(double avionicsLevel) { return BaseGradeAMaxSpeedMps * ToleranceForAvionics(avionicsLevel); }
    }

    public sealed class RecoveryRewardRules
    {
        internal RecoveryRewardRules(double sCash, double aCash, double rudCash, double sScience,
            double aScience, double rudScience, double comboStepBonus, double maximumComboBonus)
        {
            GradeSCashMultiplier = sCash;
            GradeACashMultiplier = aCash;
            RudCashMultiplier = rudCash;
            GradeSScience = sScience;
            GradeAScience = aScience;
            RudScience = rudScience;
            ComboStepBonus = comboStepBonus;
            MaximumComboBonus = maximumComboBonus;
        }
        public double GradeSCashMultiplier { get; private set; }
        public double GradeACashMultiplier { get; private set; }
        public double RudCashMultiplier { get; private set; }
        public double GradeSScience { get; private set; }
        public double GradeAScience { get; private set; }
        public double RudScience { get; private set; }
        public double ComboStepBonus { get; private set; }
        public double MaximumComboBonus { get; private set; }
    }

    /// <summary>Externalized precision-recovery tuning. Simulation applies these values without Unity dependencies.</summary>
    public sealed class PrecisionRecoveryRules
    {
        internal PrecisionRecoveryRules(RecoveryChargeRules charge, RecoveryDescentRules descent,
            RecoveryGradingRules grading, RecoveryRewardRules rewards)
        {
            Charge = charge;
            Descent = descent;
            Grading = grading;
            Rewards = rewards;
        }
        public RecoveryChargeRules Charge { get; private set; }
        public RecoveryDescentRules Descent { get; private set; }
        public RecoveryGradingRules Grading { get; private set; }
        public RecoveryRewardRules Rewards { get; private set; }

        internal static PrecisionRecoveryRules FromJson(JsonValue root)
        {
            const string Path = "pipeline.json.precisionRecovery";
            JsonValue charge = ConfigFields.Object(ConfigFields.Required(root, "charge", Path), Path + ".charge");
            string cp = Path + ".charge";
            int launches = ConfigFields.AtLeast(ConfigFields.Int(charge, "launchesPerCharge", cp), 1, cp + ".launchesPerCharge");
            int max = ConfigFields.AtLeast(ConfigFields.Int(charge, "maximumCharges", cp), 1, cp + ".maximumCharges");
            int initial = ConfigFields.Int(charge, "initialCharges", cp);
            if (initial < 0 || initial > max) { ConfigFields.Fail(cp + ".initialCharges", "must be within [0, maximumCharges]"); }
            JsonValue descent = ConfigFields.Object(ConfigFields.Required(root, "descent", Path), Path + ".descent");
            string dp = Path + ".descent";
            double step = ConfigFields.GreaterThan(ConfigFields.Double(descent, "integrationStepSec", dp), 0.0, dp + ".integrationStepSec");
            if (step > 0.05) { ConfigFields.Fail(dp + ".integrationStepSec", "must not exceed 0.05"); }
            double initialAltitude = ConfigFields.GreaterThan(ConfigFields.Double(descent, "initialAltitudeMeters", dp), 0.0, dp + ".initialAltitudeMeters");
            double initialVelocity = ConfigFields.GreaterThan(ConfigFields.Double(descent, "initialDownwardVelocityMps", dp), 0.0, dp + ".initialDownwardVelocityMps");
            double gravity = ConfigFields.GreaterThan(ConfigFields.Double(descent, "gravityMps2", dp), 0.0, dp + ".gravityMps2");
            double terminal = ConfigFields.GreaterThan(ConfigFields.Double(descent, "terminalVelocityMps", dp), 0.0, dp + ".terminalVelocityMps");
            double gate = ConfigFields.GreaterThan(ConfigFields.Double(descent, "burnGateAltitudeMeters", dp), 0.0, dp + ".burnGateAltitudeMeters");
            if (gate > initialAltitude) { ConfigFields.Fail(dp + ".burnGateAltitudeMeters", "must not exceed initialAltitudeMeters"); }
            double initialOffset = ConfigFields.AtLeast(ConfigFields.Double(descent, "initialLateralOffsetMeters", dp), 0.0, dp + ".initialLateralOffsetMeters");
            double initialLateralVelocity = ConfigFields.Double(descent, "initialLateralVelocityMps", dp);
            double wind = ConfigFields.AtLeast(ConfigFields.Double(descent, "windAccelerationMps2", dp), 0.0, dp + ".windAccelerationMps2");
            double windPeriod = ConfigFields.GreaterThan(ConfigFields.Double(descent, "windPeriodSec", dp), 0.0, dp + ".windPeriodSec");
            double windSecondaryRatio = ConfigFields.InRange(ConfigFields.Double(descent, "windSecondaryRatio", dp), 0.0, 1.0, dp + ".windSecondaryRatio");
            double windSecondaryPeriod = ConfigFields.GreaterThan(ConfigFields.Double(descent, "windSecondaryPeriodSec", dp), 0.0, dp + ".windSecondaryPeriodSec");
            double authority = ConfigFields.GreaterThan(ConfigFields.Double(descent, "finAuthorityMps2", dp), 0.0, dp + ".finAuthorityMps2");
            if (authority <= wind * (1.0 + windSecondaryRatio)) { ConfigFields.Fail(dp + ".finAuthorityMps2", "must exceed the maximum wind acceleration"); }
            double damping = ConfigFields.InRange(ConfigFields.Double(descent, "lateralDampingPerSec", dp), 0.0, 10.0, dp + ".lateralDampingPerSec");
            double fuel = ConfigFields.GreaterThan(ConfigFields.Double(descent, "fuelCapacity", dp), 0.0, dp + ".fuelCapacity");
            double burn = ConfigFields.GreaterThan(ConfigFields.Double(descent, "fuelBurnPerSec", dp), 0.0, dp + ".fuelBurnPerSec");
            double thrust = ConfigFields.GreaterThan(ConfigFields.Double(descent, "thrustAccelerationMps2", dp), gravity, dp + ".thrustAccelerationMps2");
            double splash = ConfigFields.GreaterThan(ConfigFields.Double(descent, "splashdownOffsetMeters", dp), initialOffset, dp + ".splashdownOffsetMeters");
            JsonValue grading = ConfigFields.Object(ConfigFields.Required(root, "grading", Path), Path + ".grading");
            string gp = Path + ".grading";
            double sOffset = ConfigFields.GreaterThan(ConfigFields.Double(grading, "gradeSMaxOffsetMeters", gp), 0.0, gp + ".gradeSMaxOffsetMeters");
            double sSpeed = ConfigFields.GreaterThan(ConfigFields.Double(grading, "gradeSMaxSpeedMps", gp), 0.0, gp + ".gradeSMaxSpeedMps");
            double aOffset = ConfigFields.GreaterThan(ConfigFields.Double(grading, "gradeAMaxOffsetMeters", gp), sOffset, gp + ".gradeAMaxOffsetMeters");
            double aSpeed = ConfigFields.GreaterThan(ConfigFields.Double(grading, "gradeAMaxSpeedMps", gp), sSpeed, gp + ".gradeAMaxSpeedMps");
            if (aOffset >= splash) { ConfigFields.Fail(gp + ".gradeAMaxOffsetMeters", "must be less than splashdownOffsetMeters"); }
            double avionicsBase = ConfigFields.GreaterThan(ConfigFields.Double(grading, "avionicsBaseTolerance", gp), 0.0, gp + ".avionicsBaseTolerance");
            double avionicsStep = ConfigFields.AtLeast(ConfigFields.Double(grading, "avionicsPerLevelBonus", gp), 0.0, gp + ".avionicsPerLevelBonus");
            double avionicsCap = ConfigFields.GreaterThan(ConfigFields.Double(grading, "maximumAvionicsTolerance", gp), 0.0, gp + ".maximumAvionicsTolerance");
            if (avionicsCap < avionicsBase) { ConfigFields.Fail(gp + ".maximumAvionicsTolerance", "must not be less than avionicsBaseTolerance"); }
            if (aOffset * avionicsCap >= splash || aSpeed * avionicsCap >= initialVelocity) { ConfigFields.Fail(gp + ".maximumAvionicsTolerance", "widened landing windows must stay inside the splash and impact limits"); }
            JsonValue rewards = ConfigFields.Object(ConfigFields.Required(root, "rewards", Path), Path + ".rewards");
            string rp = Path + ".rewards";
            double sCash = ConfigFields.GreaterThan(ConfigFields.Double(rewards, "gradeSCashMultiplier", rp), 0.0, rp + ".gradeSCashMultiplier");
            double aCash = ConfigFields.GreaterThan(ConfigFields.Double(rewards, "gradeACashMultiplier", rp), 0.0, rp + ".gradeACashMultiplier");
            double rudCash = ConfigFields.GreaterThan(ConfigFields.Double(rewards, "rudCashMultiplier", rp), 0.0, rp + ".rudCashMultiplier");
            if (sCash <= aCash || aCash <= rudCash) { ConfigFields.Fail(rp + ".gradeSCashMultiplier", "S, A and RUD cash multipliers must be strictly descending"); }
            double sScience = ConfigFields.AtLeast(ConfigFields.Double(rewards, "gradeSScience", rp), 0.0, rp + ".gradeSScience");
            double aScience = ConfigFields.AtLeast(ConfigFields.Double(rewards, "gradeAScience", rp), 0.0, rp + ".gradeAScience");
            double rudScience = ConfigFields.AtLeast(ConfigFields.Double(rewards, "rudScience", rp), 0.0, rp + ".rudScience");
            double comboStep = ConfigFields.AtLeast(ConfigFields.Double(rewards, "comboStepBonus", rp), 0.0, rp + ".comboStepBonus");
            double comboCap = ConfigFields.AtLeast(ConfigFields.Double(rewards, "maximumComboBonus", rp), 0.0, rp + ".maximumComboBonus");
            return new PrecisionRecoveryRules(new RecoveryChargeRules(launches, max, initial),
                new RecoveryDescentRules(step, initialAltitude, initialVelocity, gravity, terminal, gate,
                    initialOffset, initialLateralVelocity, wind, windPeriod, windSecondaryRatio, windSecondaryPeriod,
                    authority, damping, fuel, burn, thrust, splash),
                new RecoveryGradingRules(sOffset, sSpeed, aOffset, aSpeed, avionicsBase, avionicsStep, avionicsCap),
                new RecoveryRewardRules(sCash, aCash, rudCash, sScience, aScience, rudScience, comboStep, comboCap));
        }
    }
}
