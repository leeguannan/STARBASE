using System;
using Starbase.Data.Configuration;
using Starbase.Simulation.Pipeline;

namespace Starbase.Simulation.Recovery
{
    /// <summary>
    /// Deterministic single-finger re-entry simulation. Steering moves the grid fins;
    /// holding the primary control burns the landing engine after the burn gate.
    /// All state transitions and the single ledger commit happen inside Tick.
    /// </summary>
    public sealed class PrecisionRecoveryController
    {
        private const double InputEpsilon = 1e-12;
        private readonly PipelineOrchestrator _orchestrator;
        private readonly PrecisionRecoveryRules _rules;
        private RecoveryPhase _phase;
        private long _attemptId;
        private double _elapsedSec;
        private double _altitudeMeters;
        private double _downwardVelocityMps;
        private double _lateralOffsetMeters;
        private double _lateralVelocityMps;
        private double _fuel;
        private double _gimbal;
        private bool _pointerDown;
        private bool _fuelEmptyCueRaised;
        private double _windAccelerationMps2;
        private double _touchdownSpeedMps;
        private RecoverySettlement _settlement;

        public PrecisionRecoveryController(PipelineOrchestrator orchestrator)
        {
            _orchestrator = orchestrator ?? throw new ArgumentNullException(nameof(orchestrator));
            _rules = orchestrator.Rules.PrecisionRecovery ?? throw new InvalidOperationException("Precision recovery rules are missing.");
            _phase = RecoveryPhase.Idle;
        }

        public PrecisionRecoveryRules Rules { get { return _rules; } }
        public RecoveryPhase Phase { get { return _phase; } }
        public long AttemptId { get { return _attemptId; } }
        public RecoverySettlement Settlement { get { return _settlement; } }
        public bool IsActive { get { return _phase == RecoveryPhase.Reentry || _phase == RecoveryPhase.RetroBurn; } }
        public bool IsPointerDown { get { return _pointerDown; } }
        public bool IsBurning { get { return _phase == RecoveryPhase.RetroBurn && _pointerDown && _fuel > InputEpsilon; } }
        public double ElapsedSec { get { return _elapsedSec; } }
        public double AltitudeMeters { get { return _altitudeMeters; } }
        public double AltitudeNormalized { get { return Clamp01(_altitudeMeters / _rules.Descent.InitialAltitudeMeters); } }
        public double DownwardVelocityMps { get { return _downwardVelocityMps; } }
        public double TouchdownSpeedMps { get { return _touchdownSpeedMps; } }
        public double LateralOffsetMeters { get { return _lateralOffsetMeters; } }
        public double LateralVelocityMps { get { return _lateralVelocityMps; } }
        public double Fuel { get { return _fuel; } }
        public double FuelNormalized { get { return Clamp01(_fuel / _rules.Descent.FuelCapacity); } }
        public double Gimbal { get { return _gimbal; } }
        public double WindAccelerationMps2 { get { return _windAccelerationMps2; } }
        public double BurnGateAltitudeMeters { get { return _rules.Descent.BurnGateAltitudeMeters; } }
        public double SplashdownLimitMeters { get { return _rules.Descent.SplashdownOffsetMeters; } }
        public double ThrustVisual { get { return IsBurning ? 1.0 : 0.0; } }
        public double ShakeVisual { get { return IsBurning ? Clamp01(_downwardVelocityMps / _rules.Descent.InitialDownwardVelocityMps) : 0.0; } }

        public event Action<RecoveryCue> OnCue;

        /// <summary>Reserves one energy cell and starts a fresh descent.</summary>
        public void BeginRecovery()
        {
            if (_phase != RecoveryPhase.Idle && _phase != RecoveryPhase.Touchdown)
            {
                throw new InvalidOperationException("A recovery attempt is already active.");
            }
            _attemptId = _orchestrator.BeginRecoveryAttempt();
            RecoveryDescentRules d = _rules.Descent;
            _phase = RecoveryPhase.Reentry;
            _elapsedSec = 0.0;
            _altitudeMeters = d.InitialAltitudeMeters;
            _downwardVelocityMps = d.InitialDownwardVelocityMps;
            _lateralOffsetMeters = d.InitialLateralOffsetMeters;
            _lateralVelocityMps = d.InitialLateralVelocityMps;
            _fuel = d.FuelCapacity;
            _gimbal = 0.0;
            _pointerDown = false;
            _fuelEmptyCueRaised = false;
            _touchdownSpeedMps = 0.0;
            _settlement = null;
            _windAccelerationMps2 = ComputeWindAcceleration(0.0);
            RaiseCue(RecoveryCue.ReentryStarted);
        }

        /// <summary>Sets normalized grid-fin deflection in [-1, 1]. Out-of-range finite input is clamped.</summary>
        public void SetGimbal(double normalizedGimbal)
        {
            if (double.IsNaN(normalizedGimbal) || double.IsInfinity(normalizedGimbal))
            {
                throw new ArgumentOutOfRangeException(nameof(normalizedGimbal), "Gimbal input must be finite.");
            }
            _gimbal = Math.Max(-1.0, Math.Min(1.0, normalizedGimbal));
        }

        /// <summary>Adds a horizontal drag delta to the current fin deflection.</summary>
        public void DragHorizontal(double normalizedDelta)
        {
            if (double.IsNaN(normalizedDelta) || double.IsInfinity(normalizedDelta))
            {
                throw new ArgumentOutOfRangeException(nameof(normalizedDelta), "Drag input must be finite.");
            }
            SetGimbal(_gimbal + normalizedDelta);
        }

        public void PressPrimary()
        {
            if (!IsActive) { return; }
            _pointerDown = true;
        }

        public void ReleasePrimary()
        {
            _pointerDown = false;
        }

        public void Tick(double deltaTime)
        {
            if (double.IsNaN(deltaTime) || double.IsInfinity(deltaTime) || deltaTime < 0.0)
            {
                throw new ArgumentOutOfRangeException(nameof(deltaTime), "Delta time must be finite and non-negative.");
            }
            if (!IsActive) { return; }
            RecoveryDescentRules d = _rules.Descent;
            double remaining = deltaTime;
            while (remaining > 0.0 && IsActive)
            {
                double dt = Math.Min(d.IntegrationStepSec, remaining);
                remaining -= dt;
                if (remaining < InputEpsilon) { remaining = 0.0; }
                Step(dt, d);
            }
        }

        private void Step(double dt, RecoveryDescentRules d)
        {
            _windAccelerationMps2 = ComputeWindAcceleration(_elapsedSec);
            double lateralAcceleration = _gimbal * d.FinAuthorityMps2 - _windAccelerationMps2 - d.LateralDampingPerSec * _lateralVelocityMps;
            _lateralVelocityMps += lateralAcceleration * dt;
            _lateralOffsetMeters += _lateralVelocityMps * dt;

            bool burning = _phase == RecoveryPhase.RetroBurn && _pointerDown && _fuel > InputEpsilon;
            if (burning)
            {
                _fuel -= d.FuelBurnPerSec * dt;
                if (_fuel <= InputEpsilon)
                {
                    _fuel = 0.0;
                    burning = false;
                    if (!_fuelEmptyCueRaised)
                    {
                        _fuelEmptyCueRaised = true;
                        RaiseCue(RecoveryCue.FuelEmpty);
                    }
                }
            }
            double drag = d.DragCoefficient * _downwardVelocityMps * Math.Abs(_downwardVelocityMps);
            double acceleration = d.GravityMps2 - (burning ? d.ThrustAccelerationMps2 : 0.0) - drag;
            _downwardVelocityMps += acceleration * dt;
            _altitudeMeters -= _downwardVelocityMps * dt;
            _elapsedSec += dt;

            if (_phase == RecoveryPhase.Reentry && _altitudeMeters <= d.BurnGateAltitudeMeters)
            {
                _phase = RecoveryPhase.RetroBurn;
                RaiseCue(RecoveryCue.BurnGateReached);
            }
            if (Math.Abs(_lateralOffsetMeters) > d.SplashdownOffsetMeters * _orchestrator.FlightRecoveryToleranceMultiplier)
            {
                Settle(Math.Abs(_lateralOffsetMeters), Math.Abs(_downwardVelocityMps), RecoveryFailureReason.Splashdown);
                return;
            }
            if (_altitudeMeters <= 0.0)
            {
                _altitudeMeters = 0.0;
                _touchdownSpeedMps = Math.Abs(_downwardVelocityMps);
                RecoveryFailureReason reason = _touchdownSpeedMps > _rules.Grading.GradeAMaxSpeedMpsFor(_orchestrator.AvionicsLevel) * _orchestrator.FlightRecoveryToleranceMultiplier
                    ? RecoveryFailureReason.Overspeed : RecoveryFailureReason.None;
                Settle(Math.Abs(_lateralOffsetMeters), _touchdownSpeedMps, reason);
            }
        }

        private void Settle(double offsetMeters, double speedMps, RecoveryFailureReason reason)
        {
            _touchdownSpeedMps = speedMps;
            _settlement = _orchestrator.CommitRecovery(_attemptId, offsetMeters, speedMps, reason);
            _phase = RecoveryPhase.Touchdown;
            _pointerDown = false;
            RaiseCue(_settlement.Grade == RecoveryGrade.S ? RecoveryCue.GradeS
                : (_settlement.Grade == RecoveryGrade.A ? RecoveryCue.GradeA : RecoveryCue.Rud));
        }

        private double ComputeWindAcceleration(double time)
        {
            RecoveryDescentRules d = _rules.Descent;
            return d.WindAccelerationMps2 * (Math.Sin(2.0 * Math.PI * time / d.WindPeriodSec)
                + d.WindSecondaryRatio * Math.Sin(2.0 * Math.PI * time / d.WindSecondaryPeriodSec));
        }

        private void RaiseCue(RecoveryCue cue)
        {
            Action<RecoveryCue> handler = OnCue;
            if (handler != null) { handler(cue); }
        }

        private static double Clamp01(double value)
        {
            return value <= 0.0 ? 0.0 : (value >= 1.0 ? 1.0 : value);
        }
    }
}
