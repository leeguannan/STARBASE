using System;
using Starbase.Data.Configuration;

namespace Starbase.Gameplay
{
    public enum StageZone
    {
        Base = 0,
        Flight = 1
    }

    /// <summary>Absolute orthographic camera pose in world units and degrees.</summary>
    public readonly struct ZoneCameraPose
    {
        public ZoneCameraPose(double x, double y, double z, double tiltDeg, double orthographicSize)
        {
            X = x; Y = y; Z = z; TiltDeg = tiltDeg; OrthographicSize = orthographicSize;
        }
        public double X { get; }
        public double Y { get; }
        public double Z { get; }
        public double TiltDeg { get; }
        public double OrthographicSize { get; }
    }

    /// <summary>
    /// Engine-free flight-zone coordinator. It owns the reversible camera transition, input debounce,
    /// altitude normalization and deterministic micro-shake. Simulation and presentation both tick
    /// independently of the selected zone.
    /// </summary>
    public sealed class ZoneCameraDirector
    {
        private const double FullTurn = Math.PI * 2.0;
        private readonly PresentationRules _rules;
        private readonly PresentationFlightZoneConfig _config;
        private StageZone _target = StageZone.Base;
        private double _rawTransition;
        private double _altitudeKm;
        private double _normalizedAltitude;
        private double _smoothedAltitude;
        private double _commandCooldown;
        private double _elapsedSec;

        public ZoneCameraDirector(PresentationRules rules)
        {
            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
            _config = rules.FlightZone ?? throw new ArgumentException("Presentation rules must include flightZone.", nameof(rules));
        }

        public StageZone TargetZone { get { return _target; } }
        public StageZone OtherZone { get { return _target == StageZone.Flight ? StageZone.Base : StageZone.Flight; } }
        public double TransitionProgress { get { return _rawTransition; } }
        public double EasedProgress { get { return Smooth(_rawTransition); } }
        public bool IsTransitioning { get { return _rawTransition > 0.0 && _rawTransition < 1.0; } }
        public bool IsAtBase { get { return _target == StageZone.Base && _rawTransition == 0.0; } }
        public bool IsAtFlight { get { return _target == StageZone.Flight && _rawTransition == 1.0; } }
        public bool IsFlightBackdropVisible { get { return _target == StageZone.Flight || _rawTransition > _config.BaseRevealProgress; } }
        public bool IsBaseStageVisible { get { return _target == StageZone.Base && _rawTransition <= _config.BaseRevealProgress; } }
        public double CommandCooldownSec { get { return _commandCooldown; } }
        public double ElapsedSec { get { return _elapsedSec; } }
        public double AltitudeKm { get { return _altitudeKm; } }
        public double AltitudeNormalized { get { return _normalizedAltitude; } }
        public double SmoothedAltitudeNormalized { get { return _smoothedAltitude; } }
        public double VehicleOffsetY { get { return _smoothedAltitude * _config.AltitudeFollowTravel; } }
        public double MaxAltitudeKm { get { return _config.AltitudeStopsKm[_config.AltitudeStopsKm.Length - 1]; } }

        /// <summary>Accepts intentional zone changes, rejecting bounces inside the debounce window.</summary>
        public bool RequestZone(StageZone zone)
        {
            if (zone != StageZone.Base && zone != StageZone.Flight) { throw new ArgumentOutOfRangeException(nameof(zone)); }
            if (zone == _target || _commandCooldown > 0.0) { return false; }
            _target = zone;
            _commandCooldown = _config.CommandDebounceSec;
            return true;
        }

        public bool Toggle() { return RequestZone(OtherZone); }

        /// <summary>
        /// Future flight controllers publish measured altitude here. Invalid samples are rejected;
        /// the visual domain clamps to the configured ceiling without changing simulation state.
        /// </summary>
        public bool SetAltitudeKm(double altitudeKm)
        {
            if (double.IsNaN(altitudeKm) || double.IsInfinity(altitudeKm)) { throw new ArgumentOutOfRangeException(nameof(altitudeKm), "Altitude must be finite."); }
            double clamped = altitudeKm <= 0.0 ? 0.0 : (altitudeKm >= MaxAltitudeKm ? MaxAltitudeKm : altitudeKm);
            if (clamped == _altitudeKm) { return false; }
            _altitudeKm = clamped;
            _normalizedAltitude = NormalizeAltitude(clamped, _config.AltitudeStopsKm);
            return true;
        }

        public void Tick(double deltaTime)
        {
            if (double.IsNaN(deltaTime) || double.IsInfinity(deltaTime) || deltaTime <= 0.0) { return; }
            _elapsedSec += deltaTime;
            _commandCooldown = Math.Max(0.0, _commandCooldown - deltaTime);
            double goal = _target == StageZone.Flight ? 1.0 : 0.0;
            double distance = deltaTime / _config.TransitionDurationSec;
            if (_rawTransition < goal) { _rawTransition = Math.Min(goal, _rawTransition + distance); }
            else if (_rawTransition > goal) { _rawTransition = Math.Max(goal, _rawTransition - distance); }
            double response = 1.0 - Math.Exp(-deltaTime / _config.AltitudeFollowResponseSec);
            _smoothedAltitude += (_normalizedAltitude - _smoothedAltitude) * response;
            if (Math.Abs(_normalizedAltitude - _smoothedAltitude) < 1e-12) { _smoothedAltitude = _normalizedAltitude; }
        }

        public ZoneCameraPose CurrentPose
        {
            get
            {
                PresentationCameraConfig b = _rules.Layout.Camera;
                double eased = EasedProgress;
                double shakeX = 0.0;
                double shakeY = 0.0;
                if (eased > 0.0 && _config.ShakeAmplitude > 0.0)
                {
                    double phase = FullTurn * _elapsedSec;
                    double primary = phase * _config.ShakeFrequencyPrimaryHz;
                    double secondary = phase * _config.ShakeFrequencySecondaryHz + 0.9;
                    double envelope = eased * (0.72 + 0.5 * _smoothedAltitude);
                    shakeX = _config.ShakeAmplitude * envelope * Math.Sin(primary);
                    shakeY = _config.ShakeAmplitude * envelope * (0.72 * Math.Sin(secondary) + _config.ShakeSecondaryRatio * Math.Sin(primary * 0.61 + 0.4));
                }
                double follow = VehicleOffsetY;
                double fx = _config.Origin.X + _config.Camera.X + shakeX;
                double fy = _config.Origin.Y + _config.Camera.Y + follow + shakeY;
                double fz = _config.Origin.Z + _config.Camera.Z;
                return new ZoneCameraPose(
                    b.X + (fx - b.X) * eased,
                    b.Y + (fy - b.Y) * eased,
                    b.Z + (fz - b.Z) * eased,
                    b.TiltDeg + (_config.Camera.TiltDeg - b.TiltDeg) * eased,
                    b.OrthographicSize + (_config.Camera.OrthographicSize - b.OrthographicSize) * eased);
            }
        }

        /// <summary>Piecewise altitude anchors map evenly onto the shader's 0..1 gradient.</summary>
        public static double NormalizeAltitude(double altitudeKm, double[] stopsKm)
        {
            if (stopsKm == null) { throw new ArgumentNullException(nameof(stopsKm)); }
            if (stopsKm.Length < 2) { throw new ArgumentException("At least two altitude anchors are required.", nameof(stopsKm)); }
            if (double.IsNaN(altitudeKm) || double.IsInfinity(altitudeKm)) { throw new ArgumentOutOfRangeException(nameof(altitudeKm)); }
            for (int i = 0; i < stopsKm.Length; i++)
            {
                if (double.IsNaN(stopsKm[i]) || double.IsInfinity(stopsKm[i]) || stopsKm[i] < 0.0)
                {
                    throw new ArgumentException("Altitude anchors must be finite and non-negative.", nameof(stopsKm));
                }
                if (i > 0 && stopsKm[i] <= stopsKm[i - 1])
                {
                    throw new ArgumentException("Altitude anchors must increase strictly.", nameof(stopsKm));
                }
            }
            double max = stopsKm[stopsKm.Length - 1];
            double km = altitudeKm <= 0.0 ? 0.0 : (altitudeKm >= max ? max : altitudeKm);
            for (int i = 0; i < stopsKm.Length - 1; i++)
            {
                double lower = stopsKm[i];
                double upper = stopsKm[i + 1];
                if (km <= upper)
                {
                    double fraction = (km - lower) / (upper - lower);
                    return (i + fraction) / (stopsKm.Length - 1);
                }
            }
            return 1.0;
        }

        private static double Smooth(double value)
        {
            if (value <= 0.0) { return 0.0; }
            if (value >= 1.0) { return 1.0; }
            return value * value * (3.0 - 2.0 * value);
        }
    }
}
