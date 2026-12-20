using System;
using Starbase.Data.Configuration;
using Starbase.Simulation.Pipeline;

namespace Starbase.Simulation.Flight
{
    /// <summary>
    /// Deterministic, allocation-free after start, single-pointer ascent engine.
    /// The controller is transport-agnostic: HUD input calls PressPrimary,
    /// ReleasePrimary or TapPrimary and the host drives Tick(dt).
    /// </summary>
    public sealed class ManualFlightController
    {
        private const double InputEpsilon = 1e-12;
        private readonly PipelineOrchestrator _orchestrator;
        private readonly ManualFlightRules _rules;
        private ManualFlightPhase _phase = ManualFlightPhase.Idle;
        private ManualFlightSettlement _settlement;
        private bool _pointerDown;
        private bool _ignitionReleaseQueued;
        private bool _stagingTapQueued;
        private double _phaseElapsedSec;
        private double _ignitionCharge;
        private double _maxQPressure;
        private double _overheat;
        private double _outsideSec;
        private double _peakOverheat;
        private double _stagingProgress;
        private double _mIgnition;
        private double _mMaxQ;
        private double _mStaging;
        private bool _maxQEnteredGreen;
        private bool _maxQOverheated;
        private bool _maxQPressUnobserved;
        private double _maxQTapRemaining;
        private double _theoreticalMaxHeightKm;
        private double _currentAltitudeKm;

        public ManualFlightController(PipelineOrchestrator orchestrator)
        {
            _orchestrator = orchestrator ?? throw new ArgumentNullException(nameof(orchestrator));
            _rules = orchestrator.Rules.ManualFlight ?? throw new InvalidOperationException("Manual flight rules are not configured.");
        }

        public ManualFlightRules Rules { get { return _rules; } }
        public ManualFlightPhase Phase { get { return _phase; } }
        public long AttemptId { get; private set; }
        public ManualFlightSettlement Settlement { get { return _settlement; } }
        public bool IsActive
        {
            get
            {
                return _phase == ManualFlightPhase.Ignition || _phase == ManualFlightPhase.MaxQ
                    || _phase == ManualFlightPhase.HotStaging;
            }
        }
        public bool IsPointerDown { get { return _pointerDown; } }
        public double IgnitionCharge { get { return _ignitionCharge; } }
        public double MaxQPressure { get { return _maxQPressure; } }
        public double Overheat { get { return _overheat; } }
        public bool IsOverheated { get { return _maxQOverheated; } }
        public double StagingProgress { get { return _stagingProgress; } }
        public double StagingFuelRemaining { get { return 1.0 - _stagingProgress; } }
        public double PhaseElapsedSec { get { return _phaseElapsedSec; } }
        public double MIgnition { get { return _mIgnition; } }
        public double MMaxQ { get { return _mMaxQ; } }
        public double MStaging { get { return _mStaging; } }
        public double TheoreticalMaxHeightKm { get { return _theoreticalMaxHeightKm; } }
        /// <summary>Monotonic projected ascent altitude, replaced by the authoritative receipt at settlement.</summary>
        public double CurrentAltitudeKm { get { return _phase == ManualFlightPhase.Settlement && _settlement != null ? _settlement.HManualKm : _currentAltitudeKm; } }
        /// <summary>Render-only 0..1 engine demand derived from the live control surface.</summary>
        public double ThrottleVisual
        {
            get
            {
                switch (_phase)
                {
                    case ManualFlightPhase.Ignition: return _ignitionCharge;
                    case ManualFlightPhase.MaxQ: return _maxQPressure;
                    case ManualFlightPhase.HotStaging: return _stagingProgress;
                    default: return 0.0;
                }
            }
        }
        // Display and scoring share the same effective green zones. An assigned flight specialist widens them around each midpoint.
        public double IgnitionGreenMin { get { return WidenMin(_rules.Ignition.GreenMin, _rules.Ignition.GreenMax); } }
        public double IgnitionGreenMax { get { return WidenMax(_rules.Ignition.GreenMin, _rules.Ignition.GreenMax); } }
        public double MaxQGreenMin { get { return WidenMin(_rules.MaxQ.GreenMin, _rules.MaxQ.GreenMax); } }
        public double MaxQGreenMax { get { return WidenMax(_rules.MaxQ.GreenMin, _rules.MaxQ.GreenMax); } }
        public double StagingGreenMin { get { return WidenMin(_rules.Staging.GreenMin, _rules.Staging.GreenMax); } }
        public double StagingGreenMax { get { return WidenMax(_rules.Staging.GreenMin, _rules.Staging.GreenMax); } }

        /// <summary>Raised on the key haptic beats; never raised from a background thread.</summary>
        public event Action<ManualFlightCue> OnCue;

        /// <summary>Opens a fresh attempt. A settled flight may be followed by another attempt.</summary>
        public void BeginFlight()
        {
            if (_phase != ManualFlightPhase.Idle && _phase != ManualFlightPhase.Settlement)
            {
                throw new InvalidOperationException("A manual flight attempt is already in progress.");
            }

            AttemptId = _orchestrator.BeginManualFlightAttempt();
            _settlement = null;
            _pointerDown = false;
            _ignitionReleaseQueued = false;
            _stagingTapQueued = false;
            _phaseElapsedSec = 0.0;
            _ignitionCharge = 0.0;
            _maxQPressure = 0.0;
            _overheat = 0.0;
            _outsideSec = 0.0;
            _peakOverheat = 0.0;
            _stagingProgress = 0.0;
            _mIgnition = 0.0;
            _mMaxQ = 0.0;
            _mStaging = 0.0;
            _maxQEnteredGreen = false;
            _maxQOverheated = false;
            _maxQPressUnobserved = false;
            _maxQTapRemaining = 0.0;
            _theoreticalMaxHeightKm = _orchestrator.EvaluateActiveRocketPerformance().TheoreticalMaxHeightKm;
            _currentAltitudeKm = 0.0;
            _phase = ManualFlightPhase.Ignition;
        }

        public void PressPrimary()
        {
            switch (_phase)
            {
                case ManualFlightPhase.Ignition:
                case ManualFlightPhase.MaxQ:
                    _pointerDown = true;
                    _maxQPressUnobserved = true;
                    break;
                case ManualFlightPhase.HotStaging:
                    if (!_pointerDown)
                    {
                        _pointerDown = true;
                        _stagingTapQueued = true;
                    }
                    break;
            }
        }

        public void ReleasePrimary()
        {
            if (!_pointerDown) { return; }
            _pointerDown = false;
            if (_phase == ManualFlightPhase.Ignition) { _ignitionReleaseQueued = true; }
            else if (_phase == ManualFlightPhase.MaxQ && _maxQPressUnobserved)
            {
                _maxQTapRemaining = Math.Max(_maxQTapRemaining, _rules.MaxQ.TapThrottleSec);
                _maxQPressUnobserved = false;
            }
        }

        /// <summary>Atomic click used by keyboard/automation and the staging tap.</summary>
        public void TapPrimary()
        {
            PressPrimary();
            ReleasePrimary();
        }

        public void Tick(double dt)
        {
            if (double.IsNaN(dt) || double.IsInfinity(dt) || dt < 0.0)
            {
                throw new ArgumentOutOfRangeException(nameof(dt), "Tick delta must be finite and non-negative.");
            }
            if (_phase == ManualFlightPhase.Idle || _phase == ManualFlightPhase.Settlement) { return; }

            if (_ignitionReleaseQueued)
            {
                _ignitionReleaseQueued = false;
                CompleteIgnition(ScoreIgnition(_ignitionCharge));
            }
            else if (_stagingTapQueued && _phase == ManualFlightPhase.HotStaging)
            {
                _stagingTapQueued = false;
                CompleteStaging(ScoreStaging(_stagingProgress));
                return;
            }

            double remaining = dt;
            while (remaining > InputEpsilon && IsActive)
            {
                double step = Math.Min(_rules.IntegrationStepSec, remaining);
                remaining -= step;
                switch (_phase)
                {
                    case ManualFlightPhase.Ignition:
                        StepIgnition(step);
                        break;
                    case ManualFlightPhase.MaxQ:
                        StepMaxQ(step);
                        break;
                    case ManualFlightPhase.HotStaging:
                        StepStaging(step);
                        break;
                }
            }
            if (IsActive) { UpdateProjectedAltitude(); }
        }

        private void UpdateProjectedAltitude()
        {
            ManualFlightSettlementRules settlement = _rules.Settlement;
            double factor = settlement.BaseHeightFactor + settlement.IgnitionHeightWeight * _mIgnition
                + settlement.MaxQHeightWeight * _mMaxQ + settlement.StagingHeightWeight * _mStaging;
            if (_phase == ManualFlightPhase.Ignition)
            {
                double progress = _rules.Ignition.DurationSec > 0.0 ? Math.Min(1.0, _phaseElapsedSec / _rules.Ignition.DurationSec) : 1.0;
                factor = (settlement.BaseHeightFactor + settlement.IgnitionHeightWeight * ScoreIgnition(_ignitionCharge)) * progress;
            }
            else if (_phase == ManualFlightPhase.MaxQ)
            {
                double progress = _rules.MaxQ.DurationSec > 0.0 ? Math.Min(1.0, _phaseElapsedSec / _rules.MaxQ.DurationSec) : 1.0;
                double projected = 0.0;
                if (_maxQEnteredGreen)
                {
                    projected = Clamp01(1.0 - _outsideSec * _rules.MaxQ.OutsidePenaltyPerSec - _peakOverheat * _rules.MaxQ.OverheatPenalty);
                    if (_maxQOverheated) { projected = Math.Min(projected, _rules.MaxQ.ThermalTripScore); }
                }
                factor = settlement.BaseHeightFactor + settlement.IgnitionHeightWeight * _mIgnition
                    + settlement.MaxQHeightWeight * projected * progress;
            }
            else if (_phase == ManualFlightPhase.HotStaging)
            {
                factor = settlement.BaseHeightFactor + settlement.IgnitionHeightWeight * _mIgnition
                    + settlement.MaxQHeightWeight * _mMaxQ + settlement.StagingHeightWeight * ScoreStaging(_stagingProgress);
            }
            factor = Math.Max(0.0, Math.Min(settlement.MaximumHeightFactor, factor));
            _currentAltitudeKm = Math.Max(_currentAltitudeKm, _theoreticalMaxHeightKm * factor);
        }

        private void StepIgnition(double dt)
        {
            IgnitionRules rules = _rules.Ignition;
            _phaseElapsedSec += dt;
            if (_pointerDown)
            {
                _ignitionCharge = Math.Min(1.0, _ignitionCharge + rules.ChargeRatePerSec * dt);
            }
            if (_phaseElapsedSec >= rules.DurationSec)
            {
                CompleteIgnition(ScoreIgnition(_ignitionCharge));
            }
        }

        private void CompleteIgnition(double coefficient)
        {
            _mIgnition = Clamp01(coefficient);
            _pointerDown = false;
            _ignitionReleaseQueued = false;
            if (_mIgnition >= 1.0) { RaiseCue(ManualFlightCue.IgnitionSuccess); }
            _phase = ManualFlightPhase.MaxQ;
            _phaseElapsedSec = 0.0;
            _maxQPressure = _rules.MaxQ.InitialPressure;
            _overheat = 0.0;
            _outsideSec = 0.0;
            _peakOverheat = 0.0;
            _maxQEnteredGreen = false;
            _maxQOverheated = false;
            _maxQPressUnobserved = false;
            _maxQTapRemaining = 0.0;
        }

        private void StepMaxQ(double dt)
        {
            MaxQRules rules = _rules.MaxQ;
            _phaseElapsedSec += dt;
            if (_pointerDown) { _maxQPressUnobserved = false; }
            bool tap = _maxQTapRemaining > InputEpsilon;
            if (tap)
            {
                _maxQTapRemaining = Math.Max(0.0, _maxQTapRemaining - dt);
                if (_maxQTapRemaining <= InputEpsilon) { _maxQTapRemaining = 0.0; }
            }
            bool throttle = (_pointerDown || tap) && !_maxQOverheated;
            _maxQPressure += (throttle ? rules.RisePerSec : -rules.FallPerSec) * dt;
            _maxQPressure = Clamp01(_maxQPressure);

            bool aboveBand = _maxQPressure > MaxQGreenMax;
            bool belowBand = _maxQPressure < MaxQGreenMin;
            if (!aboveBand && !belowBand && !_maxQEnteredGreen)
            {
                _maxQEnteredGreen = true;
                RaiseCue(ManualFlightCue.MaxQGreen);
            }
            if (_maxQEnteredGreen)
            {
                if (aboveBand || belowBand) { _outsideSec += dt; }
                if (aboveBand && !_maxQOverheated)
                {
                    _overheat = Math.Min(1.0, _overheat + rules.OverheatRatePerSec * dt);
                    if (_overheat > _peakOverheat) { _peakOverheat = _overheat; }
                    if (_overheat >= 1.0) { _maxQOverheated = true; }
                }
                else if (!aboveBand && _overheat > 0.0)
                {
                    _overheat = Math.Max(0.0, _overheat - rules.CoolRatePerSec * dt);
                }
            }
            if (_phaseElapsedSec >= rules.DurationSec)
            {
                CompleteMaxQ();
            }
        }

        private void CompleteMaxQ()
        {
            double coefficient;
            if (!_maxQEnteredGreen)
            {
                coefficient = 0.0;
            }
            else
            {
                MaxQRules rules = _rules.MaxQ;
                coefficient = Clamp01(1.0 - _outsideSec * rules.OutsidePenaltyPerSec - _peakOverheat * rules.OverheatPenalty);
                if (_maxQOverheated) { coefficient = Math.Min(coefficient, rules.ThermalTripScore); }
            }
            _mMaxQ = coefficient;
            _pointerDown = false;
            _phase = ManualFlightPhase.HotStaging;
            _phaseElapsedSec = 0.0;
            _stagingProgress = 0.0;
            _stagingTapQueued = false;
        }

        private void StepStaging(double dt)
        {
            StagingRules rules = _rules.Staging;
            _phaseElapsedSec += dt;
            _stagingProgress = Math.Min(1.0, _phaseElapsedSec / rules.BurnDurationSec);
            if (_stagingProgress >= 1.0)
            {
                CompleteStaging(rules.DepletedScore);
            }
        }

        private void CompleteStaging(double coefficient)
        {
            _mStaging = Clamp01(coefficient);
            _pointerDown = false;
            _stagingTapQueued = false;
            if (_mStaging >= 1.0) { RaiseCue(ManualFlightCue.StagingPerfect); }
            CompleteSettlement();
        }

        private void CompleteSettlement()
        {
            ManualFlightSettlementRules rules = _rules.Settlement;
            double factor = rules.BaseHeightFactor + rules.IgnitionHeightWeight * _mIgnition
                + rules.MaxQHeightWeight * _mMaxQ + rules.StagingHeightWeight * _mStaging;
            factor = Math.Max(rules.MinimumHeightFactor, Math.Min(rules.MaximumHeightFactor, factor));
            double hMaxKm = _orchestrator.EvaluateActiveRocketPerformance().TheoreticalMaxHeightKm;
            double hManualKm = hMaxKm * factor;
            ManualFlightSettlement result = _orchestrator.CommitManualFlight(
                AttemptId, _mIgnition, _mMaxQ, _mStaging, hManualKm, _maxQOverheated);
            _settlement = result;
            _phase = ManualFlightPhase.Settlement;
            _phaseElapsedSec = 0.0;
            RaiseCue(ManualFlightCue.Settled);
        }

        private double ScoreIgnition(double charge)
        {
            IgnitionRules rules = _rules.Ignition;
            double min = IgnitionGreenMin;
            double max = IgnitionGreenMax;
            if (charge < min) { return Clamp01(charge / min); }
            if (charge <= max) { return 1.0; }
            return Clamp01((1.0 - charge) / (1.0 - max));
        }

        private double ScoreStaging(double progress)
        {
            StagingRules rules = _rules.Staging;
            double min = StagingGreenMin;
            double max = StagingGreenMax;
            if (progress < min)
            {
                double early = min > 0.0 ? Clamp01(progress / min) : 1.0;
                return rules.EarlyFloorScore + (1.0 - rules.EarlyFloorScore) * Math.Pow(early, rules.EarlyCurveExponent);
            }
            if (progress <= max) { return 1.0; }
            double late = Clamp01((1.0 - progress) / (1.0 - max));
            return rules.DepletedScore + (1.0 - rules.DepletedScore) * Math.Pow(late, rules.LateCurveExponent);
        }

        private double WidenMin(double min, double max)
        {
            double tolerance = _orchestrator.FlightToleranceMultiplier;
            double mid = (min + max) * 0.5;
            return Math.Max(0.0, mid - (mid - min) * tolerance);
        }

        private double WidenMax(double min, double max)
        {
            double tolerance = _orchestrator.FlightToleranceMultiplier;
            double mid = (min + max) * 0.5;
            return Math.Min(1.0, mid + (max - mid) * tolerance);
        }

        private void RaiseCue(ManualFlightCue cue)
        {
            Action<ManualFlightCue> handler = OnCue;
            if (handler != null) { handler(cue); }
        }

        private static double Clamp01(double value)
        {
            return value < 0.0 ? 0.0 : (value > 1.0 ? 1.0 : value);
        }
    }
}
