using System;
using System.Collections.Generic;
using Starbase.Data;

namespace Starbase.Simulation.Recovery
{
    public enum RecoveryPhase { Idle, Reentry, RetroBurn, Touchdown }
    public enum RecoveryGrade { S, A, Rud }
    public enum RecoveryFailureReason { None, Overspeed, Splashdown }
    public enum RecoveryCue { ReentryStarted, BurnGateReached, FuelEmpty, GradeS, GradeA, Rud }

    /// <summary>Immutable settlement receipt returned for both first commit and idempotent replay.</summary>
    public sealed class RecoverySettlement
    {
        internal RecoverySettlement(long attemptId, double lateralOffsetMeters, double touchdownSpeedMps,
            RecoveryGrade grade, RecoveryFailureReason failureReason, BigDouble baseRecoveryValue,
            int comboCount, double comboBonusMultiplier, double cashMultiplier, BigDouble cashReward, double scienceReward, double toleranceScale)
        {
            AttemptId = attemptId;
            LateralOffsetMeters = lateralOffsetMeters;
            TouchdownSpeedMps = touchdownSpeedMps;
            Grade = grade;
            FailureReason = failureReason;
            BaseRecoveryValue = baseRecoveryValue;
            ComboCount = comboCount;
            ComboBonusMultiplier = comboBonusMultiplier;
            CashMultiplier = cashMultiplier;
            CashReward = cashReward;
            ScienceReward = scienceReward;
            ToleranceScale = toleranceScale;
        }
        public long AttemptId { get; private set; }
        public double LateralOffsetMeters { get; private set; }
        public double TouchdownSpeedMps { get; private set; }
        public RecoveryGrade Grade { get; private set; }
        public RecoveryFailureReason FailureReason { get; private set; }
        public BigDouble BaseRecoveryValue { get; private set; }
        public int ComboCount { get; private set; }
        public double ComboBonusMultiplier { get; private set; }
        public double CashMultiplier { get; private set; }
        public BigDouble CashReward { get; private set; }
        public double ScienceReward { get; private set; }
        public double ToleranceScale { get; private set; }
        public bool IsRud { get { return Grade == RecoveryGrade.Rud; } }
        public bool IsCatch { get { return Grade == RecoveryGrade.S; } }
    }
}
