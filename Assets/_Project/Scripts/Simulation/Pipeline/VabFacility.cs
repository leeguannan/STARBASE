using System;
using Starbase.Data;
using Starbase.Data.Configuration;

namespace Starbase.Simulation.Pipeline
{
    /// <summary>Vertical assembly building with parallel bays and lean-quality output.</summary>
    public sealed class VabFacility : ProductionFacility
    {
        private const double CompletionEpsilon = 1e-9;
        private readonly AssemblyBay[] _bays;
        private readonly PipelineRules _rules;
        private RocketConfig _activeRocket;
        private int _nextSerialNumber;
        private double _clock;

        public VabFacility(
            FacilityConfig config,
            EconomyState economy,
            RocketTable rockets,
            PipelineRules rules,
            Action stateChanged = null)
            : base(FacilityKind.Vab, config, economy, stateChanged)
        {
            if (rockets == null || rockets.Tiers == null || rockets.Tiers.Count == 0)
            {
                throw new ArgumentException("At least one rocket tier is required.", nameof(rockets));
            }

            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
            _activeRocket = rockets.Tiers[0];
            _nextSerialNumber = 1;
            _bays = new AssemblyBay[MaxSlots];
            for (int i = 0; i < _bays.Length; i++)
            {
                _bays[i] = new AssemblyBay();
            }

            InitializeBaseCycleTime(_activeRocket.DefaultBuildTimeSec);
        }

        /// <summary>Receives each vehicle at the exact completion instant.</summary>
        public event Action<RocketInstance, BigDouble, double> OnRocketAssembled;

        /// <summary>Optional backpressure gate consulted before a free bay starts new work.</summary>
        public Func<bool> CanStartAssembly { get; set; }

        public RocketConfig ActiveRocket { get { return _activeRocket; } }
        public double QualityMultiplier { get { return BenefitMultiplier; } }

        public int BusyBayCount
        {
            get
            {
                int count = 0;
                for (int i = 0; i < _bays.Length; i++)
                {
                    if (i < Slots && _bays[i].Busy)
                    {
                        count++;
                    }
                }

                return count;
            }
        }

        public int IdleBayCount { get { return Slots - BusyBayCount; } }

        /// <summary>Selects the configuration used by assemblies started after this call.</summary>
        public void SelectRocket(RocketConfig definition)
        {
            if (definition == null)
            {
                throw new ArgumentNullException(nameof(definition));
            }

            _activeRocket = definition;
            SetBaseCycleTime(definition.DefaultBuildTimeSec);
        }

        public double RemainingSeconds(int bayIndex)
        {
            ValidateBayIndex(bayIndex);
            return bayIndex < Slots ? _bays[bayIndex].RemainingSec : 0.0;
        }

        public void Tick(double deltaTime)
        {
            ValidateDeltaTime(deltaTime);
            for (int i = 0; i < Slots; i++)
            {
                AssemblyBay bay = _bays[i];
                if (!bay.Busy)
                {
                    if (CanStartAssembly != null && !CanStartAssembly())
                    {
                        continue;
                    }

                    bay.Busy = true;
                    bay.Definition = _activeRocket;
                    bay.QualityMultiplier = QualityMultiplier;
                    bay.RemainingSec = Math.Max(Config.Speed.MinimumCycleTimeSec,
                        bay.Definition.DefaultBuildTimeSec / (1.0 + Config.Speed.ReductionPerLevel * (SpeedLevel - 1)) / WorkforceSpeedMultiplier);
                }

                if (deltaTime == 0.0)
                {
                    continue;
                }

                double previousRemaining = bay.RemainingSec;
                double nextRemaining = previousRemaining - deltaTime;
                if (nextRemaining <= CompletionEpsilon)
                {
                    RocketInstance rocket = new RocketInstance(
                        bay.Definition,
                        _nextSerialNumber++,
                        bay.QualityMultiplier);
                    double completedAt = _clock + Math.Max(0.0, previousRemaining);
                    BigDouble assemblyCost = BigDouble.FromLong(bay.Definition.BaseValue)
                        * bay.QualityMultiplier
                        * _rules.DefaultRocketBuildMultiplier;
                    bay.Busy = false;
                    bay.RemainingSec = 0.0;
                    bay.Definition = null;
                    Action<RocketInstance, BigDouble, double> handler = OnRocketAssembled;
                    if (handler != null)
                    {
                        handler(rocket, assemblyCost, completedAt);
                    }
                }
                else
                {
                    bay.RemainingSec = nextRemaining;
                }
            }

            _clock += deltaTime;
        }

        private void ValidateBayIndex(int bayIndex)
        {
            if (bayIndex < 0 || bayIndex >= MaxSlots)
            {
                throw new ArgumentOutOfRangeException(nameof(bayIndex));
            }
        }

        private static void ValidateDeltaTime(double deltaTime)
        {
            if (double.IsNaN(deltaTime) || double.IsInfinity(deltaTime) || deltaTime < 0.0)
            {
                throw new ArgumentOutOfRangeException(nameof(deltaTime), "Delta time must be finite and non-negative.");
            }
        }

        private sealed class AssemblyBay
        {
            public bool Busy;
            public double RemainingSec;
            public RocketConfig Definition;
            public double QualityMultiplier;
        }
    }
}
