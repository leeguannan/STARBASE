using System;
using System.Collections.Generic;
using Starbase.Data;
using Starbase.Data.Configuration;

namespace Starbase.Simulation.Pipeline
{
    /// <summary>
    /// Launch pads and in-flight payout schedules. Pad occupancy and the
    /// five-stage payout clock are decoupled so upgraded pads may turn around
    /// while a previous upper stage is still coasting to orbit insertion.
    /// </summary>
    public sealed class LaunchComplex : ProductionFacility
    {
        private const double TimingEpsilon = 1e-9;
        private readonly PipelineRules _rules;
        private readonly Queue<RocketInstance> _launchQueue;
        private readonly LaunchPad[] _pads;
        private readonly List<ActiveFlight> _flights;
        private readonly Stack<ActiveFlight> _flightPool;
        private RocketConfig _activeRocket;
        private double _clock;

        public LaunchComplex(
            FacilityConfig config,
            EconomyState economy,
            RocketTable rockets,
            PipelineRules rules,
            Action stateChanged = null)
            : base(FacilityKind.LaunchPad, config, economy, stateChanged)
        {
            if (rockets == null || rockets.Tiers == null || rockets.Tiers.Count == 0)
            {
                throw new ArgumentException("At least one rocket tier is required.", nameof(rockets));
            }

            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
            if (_rules.LaunchStages == null || _rules.LaunchStages.Count == 0)
            {
                throw new ArgumentException("Pipeline rules must define launch stages.", nameof(rules));
            }

            _activeRocket = rockets.Tiers[0];
            _launchQueue = new Queue<RocketInstance>(_rules.TransferQueueCapacity);
            _pads = new LaunchPad[MaxSlots];
            for (int i = 0; i < _pads.Length; i++)
            {
                _pads[i] = new LaunchPad();
            }

            _flights = new List<ActiveFlight>(Slots * 4);
            _flightPool = new Stack<ActiveFlight>(Slots * 4);
            InitializeBaseCycleTime(_activeRocket.DefaultLaunchTimeSec);
        }

        /// <summary>Raised once when a queued vehicle is assigned to a pad.</summary>
        public event Action<RocketInstance, int, double> OnRocketLaunched;

        /// <summary>Raised for every paid checkpoint, including the orbital insertion tail.</summary>
        public event Action<LaunchStageRevenueEventArgs> OnLaunchStageRevenue;

        /// <summary>
        /// Computes V_launch from the vehicle and the current payload / milestone
        /// multipliers. The orchestrator supplies this; the default is tier value × quality.
        /// </summary>
        public Func<RocketInstance, BigDouble> LaunchValueProvider { get; set; }

        /// <summary>Returns the current coordinated-operation multiplier, normally 1.0 or 1.1.</summary>
        public Func<double> CoordinationMultiplierProvider { get; set; }

        public RocketConfig ActiveRocket { get { return _activeRocket; } }
        public int QueueCount { get { return _launchQueue.Count; } }
        public int QueueCapacity { get { return _rules.TransferQueueCapacity; } }
        public int ActiveFlightCount { get { return _flights.Count; } }

        public int BusyPadCount
        {
            get
            {
                int count = 0;
                for (int i = 0; i < Slots; i++)
                {
                    if (_pads[i].Busy)
                    {
                        count++;
                    }
                }

                return count;
            }
        }

        public double RemainingSeconds(int padIndex)
        {
            ValidatePadIndex(padIndex);
            return padIndex < Slots ? _pads[padIndex].RemainingSec : 0.0;
        }

        public void SelectRocket(RocketConfig definition)
        {
            if (definition == null)
            {
                throw new ArgumentNullException(nameof(definition));
            }

            _activeRocket = definition;
            SetBaseCycleTime(definition.DefaultLaunchTimeSec);
        }

        public bool TryEnqueue(RocketInstance rocket)
        {
            if (rocket == null)
            {
                throw new ArgumentNullException(nameof(rocket));
            }

            if (_launchQueue.Count >= _rules.TransferQueueCapacity)
            {
                return false;
            }

            _launchQueue.Enqueue(rocket);
            return true;
        }

        /// <summary>
        /// Removes an in-flight mission before its next stage payout. The pad cooldown
        /// continues; the pooled flight record is released for reuse.
        /// </summary>
        public bool AbortFlight(RocketInstance rocket)
        {
            if (rocket == null) { throw new ArgumentNullException(nameof(rocket)); }
            for (int i = 0; i < _flights.Count; i++)
            {
                ActiveFlight flight = _flights[i];
                if (!ReferenceEquals(flight.Rocket, rocket)) { continue; }
                _flights.RemoveAt(i);
                flight.Rocket = null;
                flight.MissionValue = BigDouble.Zero;
                flight.ElapsedSec = 0.0;
                flight.NextStageIndex = 0;
                _flightPool.Push(flight);
                return true;
            }
            return false;
        }

        public void Tick(double deltaTime)
        {
            ValidateDeltaTime(deltaTime);
            double tickStart = _clock;

            // Pads occupied before this tick advance first; only pads idle at the
            // beginning of the tick may dispatch a new vehicle.
            for (int i = 0; i < Slots; i++)
            {
                LaunchPad pad = _pads[i];
                if (pad.Busy)
                {
                    pad.RemainingSec -= deltaTime;
                    if (pad.RemainingSec <= TimingEpsilon)
                    {
                        pad.RemainingSec = 0.0;
                        pad.Busy = false;
                    }

                    continue;
                }

                if (_launchQueue.Count > 0)
                {
                    Dispatch(i, _launchQueue.Dequeue(), tickStart, deltaTime);
                }
            }

            AdvanceFlights(deltaTime, tickStart);
            _clock += deltaTime;
        }

        private void Dispatch(int padIndex, RocketInstance rocket, double tickStart, double deltaTime)
        {
            double cycle = CycleTimeForRocket(rocket.Definition);
            BigDouble baseValue = LaunchValueProvider != null
                ? LaunchValueProvider(rocket)
                : BigDouble.FromLong(rocket.Definition.BaseValue) * rocket.QualityMultiplier;
            double coordination = CoordinationMultiplierProvider != null ? CoordinationMultiplierProvider() : 1.0;
            if (!IsFinitePositive(baseValue) || double.IsNaN(coordination) || double.IsInfinity(coordination) || coordination <= 0.0)
            {
                throw new InvalidOperationException("Launch valuation must be finite and positive.");
            }

            BigDouble missionValue = baseValue * coordination;
            rocket.BaseLaunchValue = missionValue;
            ActiveFlight flight = _flightPool.Count > 0 ? _flightPool.Pop() : new ActiveFlight();
            flight.Rocket = rocket;
            flight.PadIndex = padIndex;
            flight.MissionValue = missionValue;
            flight.ElapsedSec = 0.0;
            flight.NextStageIndex = 0;
            _flights.Add(flight);

            LaunchPad pad = _pads[padIndex];
            double remaining = cycle - deltaTime;
            pad.RemainingSec = remaining > TimingEpsilon ? remaining : 0.0;
            pad.Busy = remaining > TimingEpsilon;

            Action<RocketInstance, int, double> handler = OnRocketLaunched;
            if (handler != null)
            {
                handler(rocket, padIndex, tickStart);
            }
        }

        private void AdvanceFlights(double deltaTime, double tickStart)
        {
            IReadOnlyList<LaunchStageConfig> stages = _rules.LaunchStages;
            for (int flightIndex = _flights.Count - 1; flightIndex >= 0; flightIndex--)
            {
                ActiveFlight flight = _flights[flightIndex];
                double previousElapsed = flight.ElapsedSec;
                double elapsed = previousElapsed + deltaTime;
                flight.ElapsedSec = elapsed;

                while (flight.NextStageIndex < stages.Count)
                {
                    LaunchStageConfig stage = stages[flight.NextStageIndex];
                    if (stage.OffsetSec > elapsed + TimingEpsilon)
                    {
                        break;
                    }

                    bool final = flight.NextStageIndex == stages.Count - 1;
                    BigDouble amount = flight.MissionValue * stage.RevenueShare;
                    double eventTime = tickStart + Math.Max(0.0, stage.OffsetSec - previousElapsed);
                    LaunchStageRevenueEventArgs args = new LaunchStageRevenueEventArgs(
                        flight.Rocket,
                        flight.PadIndex,
                        flight.NextStageIndex,
                        stage.Id,
                        amount,
                        eventTime,
                        final);
                    flight.NextStageIndex++;
                    Action<LaunchStageRevenueEventArgs> handler = OnLaunchStageRevenue;
                    if (handler != null)
                    {
                        handler(args);
                    }
                }

                if (flight.NextStageIndex >= stages.Count)
                {
                    _flights.RemoveAt(flightIndex);
                    flight.Rocket = null;
                    flight.MissionValue = BigDouble.Zero;
                    _flightPool.Push(flight);
                }
            }
        }

        private double CycleTimeForRocket(RocketConfig rocket)
        {
            double accelerated = rocket.DefaultLaunchTimeSec
                / (1.0 + Config.Speed.ReductionPerLevel * (SpeedLevel - 1));
            return Math.Max(Config.Speed.MinimumCycleTimeSec, accelerated / WorkforceSpeedMultiplier);
        }

        private void ValidatePadIndex(int padIndex)
        {
            if (padIndex < 0 || padIndex >= MaxSlots)
            {
                throw new ArgumentOutOfRangeException(nameof(padIndex));
            }
        }

        private static bool IsFinitePositive(BigDouble value)
        {
            return value.IsFinite && value.Sign > 0;
        }

        private static void ValidateDeltaTime(double deltaTime)
        {
            if (double.IsNaN(deltaTime) || double.IsInfinity(deltaTime) || deltaTime < 0.0)
            {
                throw new ArgumentOutOfRangeException(nameof(deltaTime), "Delta time must be finite and non-negative.");
            }
        }

        private sealed class LaunchPad
        {
            public bool Busy;
            public double RemainingSec;
        }

        private sealed class ActiveFlight
        {
            public RocketInstance Rocket;
            public int PadIndex;
            public BigDouble MissionValue;
            public double ElapsedSec;
            public int NextStageIndex;
        }
    }
}
