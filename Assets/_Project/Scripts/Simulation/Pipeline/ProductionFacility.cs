using System;
using Starbase.Data;
using Starbase.Data.Configuration;

namespace Starbase.Simulation.Pipeline
{
    /// <summary>
    /// Shared capacity, operating cost and upgrade behavior for the three
    /// facilities. Every operation is synchronous on the caller's tick thread.
    /// </summary>
    public abstract class ProductionFacility
    {
        private readonly FacilityConfig _config;
        private readonly EconomyState _economy;
        private Action _stateChanged;
        private double _baseCycleTimeSeconds;

        protected ProductionFacility(FacilityKind kind, FacilityConfig config, EconomyState economy, Action stateChanged)
        {
            if (config == null)
            {
                throw new ArgumentNullException(nameof(config));
            }

            _economy = economy ?? throw new ArgumentNullException(nameof(economy));
            if (!Matches(kind, config.FacilityType))
            {
                throw new ArgumentException("Facility config type does not match " + kind + ".", nameof(config));
            }

            Kind = kind;
            _config = config;
            _stateChanged = stateChanged;
            SpeedLevel = config.InitialLevel;
            BenefitLevel = config.InitialLevel;
            Slots = config.InitialSlots;
            _baseCycleTimeSeconds = config.Speed.BaseCycleTimeSec;
        }

        public FacilityKind Kind { get; private set; }
        public string Id { get { return _config.Id; } }
        public string DisplayName { get { return _config.Name; } }
        /// <summary>Combined facility progression level used by expansion requirements.</summary>
        public int Level
        {
            get { return SpeedLevel + BenefitLevel - _config.InitialLevel; }
        }

        /// <summary>Level of the throughput track; drives cycle time and speed cost.</summary>
        public int SpeedLevel { get; private set; }

        /// <summary>Level of the value track; drives quality, payload or reuse ratio.</summary>
        public int BenefitLevel { get; private set; }

        public int MaxLevel { get { return _config.MaxLevel; } }
        public int Slots { get; private set; }
        public int MaxSlots { get { return _config.MaxSlots; } }
        public FacilityConfig Config { get { return _config; } }
        public EconomyState Economy { get { return _economy; } }
        /// <summary>Assigned Space Engineer throughput multiplier; 1.0 with no assigned engineer.</summary>
        public double WorkforceSpeedMultiplier { get; private set; } = 1.0;
        internal void SetWorkforceSpeedMultiplier(double multiplier)
        {
            if (double.IsNaN(multiplier) || double.IsInfinity(multiplier) || multiplier < 1.0 || multiplier > 2.0)
            { throw new ArgumentOutOfRangeException(nameof(multiplier)); }
            WorkforceSpeedMultiplier = multiplier;
        }

        /// <summary>Current single-slot cycle including the configured speed curve.</summary>
        public double CycleTimeSeconds
        {
            get { return CalculateCycleTime(_baseCycleTimeSeconds, SpeedLevel); }
        }

        /// <summary>Installed-nameplate throughput in rockets per minute.</summary>
        public virtual double Rpm
        {
            get { return 60.0 * Slots / CycleTimeSeconds; }
        }

        public BigDouble SpeedUpgradeCost
        {
            get
            {
                return _economy.CostCash(UpgradeCost(
                    _config.Speed.BaseUpgradeCost,
                    _config.Speed.UpgradeCostGrowthRate,
                    SpeedLevel - 1));
            }
        }

        public BigDouble BenefitUpgradeCost
        {
            get
            {
                return _economy.CostCash(UpgradeCost(
                    _config.Benefit.BaseUpgradeCost,
                    _config.Benefit.UpgradeCostGrowthRate,
                    BenefitLevel - 1));
            }
        }

        /// <summary>Current payload, lean-quality or reuse benefit multiplier.</summary>
        public double BenefitMultiplier
        {
            get
            {
                BenefitUpgradeConfig benefit = _config.Benefit;
                double value;
                if (benefit.BenefitType == FacilityBenefitType.Additive)
                {
                    value = benefit.BaseValue + benefit.PerLevel * (BenefitLevel - 1);
                }
                else if (benefit.BenefitType == FacilityBenefitType.Multiplicative)
                {
                    value = benefit.BaseValue * Math.Pow(benefit.PerLevel, BenefitLevel - 1);
                }
                else
                {
                    throw new InvalidOperationException("Unsupported facility benefit type " + benefit.BenefitType + ".");
                }

                return benefit.Cap.HasValue ? Math.Min(benefit.Cap.Value, value) : value;
            }
        }

        public SlotUpgradeConfig NextSlotUpgrade
        {
            get
            {
                int purchased = Slots - _config.InitialSlots;
                return purchased < _config.SlotUpgrades.Count ? _config.SlotUpgrades[purchased] : null;
            }
        }

        /// <summary>Actual whole-dollar charge for the next work slot, or zero when every slot is owned.</summary>
        public BigDouble NextSlotUpgradeCost
        {
            get
            {
                SlotUpgradeConfig next = NextSlotUpgrade;
                return next == null ? BigDouble.Zero : _economy.CostCash(next.Cost);
            }
        }

        public bool TryUpgradeSpeed()
        {
            if (Level >= _config.MaxLevel)
            {
                return false;
            }

            BigDouble nominalCost = UpgradeCost(_config.Speed.BaseUpgradeCost, _config.Speed.UpgradeCostGrowthRate, SpeedLevel - 1);
            if (!_economy.TryDebit(nominalCost))
            {
                return false;
            }

            SpeedLevel++;
            OnLevelChanged(Level);
            NotifyStateChanged();
            return true;
        }

        public bool TryUpgradeBenefit()
        {
            if (Level >= _config.MaxLevel)
            {
                return false;
            }

            BigDouble nominalCost = UpgradeCost(_config.Benefit.BaseUpgradeCost, _config.Benefit.UpgradeCostGrowthRate, BenefitLevel - 1);
            if (!_economy.TryDebit(nominalCost))
            {
                return false;
            }

            BenefitLevel++;
            OnLevelChanged(Level);
            NotifyStateChanged();
            return true;
        }

        public bool TryUpgradeNextSlot()
        {
            SlotUpgradeConfig next = NextSlotUpgrade;
            if (next == null || Level < next.RequiredFacilityLevel)
            {
                return false;
            }

            if (!_economy.TryDebit(next.Cost))
            {
                return false;
            }

            Slots += next.AddedSlots;
            OnSlotsChanged(Slots);
            NotifyStateChanged();
            return true;
        }

        protected virtual void OnLevelChanged(int newLevel)
        {
        }

        protected virtual void OnSlotsChanged(int newSlotCount)
        {
        }

        protected double CycleTimeAtLevel(int level)
        {
            return CalculateCycleTime(_baseCycleTimeSeconds, level);
        }

        protected void SetBaseCycleTime(double seconds)
        {
            ValidateCycleTime(seconds);
            _baseCycleTimeSeconds = seconds;
            NotifyStateChanged();
        }

        protected void InitializeBaseCycleTime(double seconds)
        {
            ValidateCycleTime(seconds);
            _baseCycleTimeSeconds = seconds;
        }

        private static void ValidateCycleTime(double seconds)
        {
            if (double.IsNaN(seconds) || double.IsInfinity(seconds) || seconds <= 0.0)
            {
                throw new ArgumentOutOfRangeException(nameof(seconds), "Cycle time must be finite and positive.");
            }
        }

        protected void NotifyStateChanged()
        {
            if (_stateChanged != null)
            {
                _stateChanged();
            }
        }

        internal void BindStateChanged(Action stateChanged)
        {
            _stateChanged = stateChanged;
        }

        internal bool CanRestore(int speedLevel, int benefitLevel, int slots)
        {
            if (speedLevel < _config.InitialLevel || benefitLevel < _config.InitialLevel) { return false; }
            int combined = speedLevel + benefitLevel - _config.InitialLevel;
            if (combined > _config.MaxLevel || slots < _config.InitialSlots || slots > _config.MaxSlots) { return false; }
            int reachableSlots = _config.InitialSlots;
            if (slots == reachableSlots) { return true; }
            for (int i = 0; i < _config.SlotUpgrades.Count; i++)
            {
                reachableSlots += _config.SlotUpgrades[i].AddedSlots;
                if (slots == reachableSlots) { return true; }
            }
            return false;
        }

        internal void Restore(int speedLevel, int benefitLevel, int slots)
        {
            if (!CanRestore(speedLevel, benefitLevel, slots))
            {
                throw new ArgumentOutOfRangeException(nameof(speedLevel), "Saved facility state is outside the configured upgrade ranges.");
            }
            SpeedLevel = speedLevel;
            BenefitLevel = benefitLevel;
            Slots = slots;
        }

        private double CalculateCycleTime(double baseSeconds, int level)
        {
            double accelerated = baseSeconds / (1.0 + _config.Speed.ReductionPerLevel * (level - 1)) / WorkforceSpeedMultiplier;
            return Math.Max(_config.Speed.MinimumCycleTimeSec, accelerated);
        }

        private static BigDouble UpgradeCost(long baseCost, double growthRate, int completedUpgrades)
        {
            return BigDouble.FromLong(baseCost) * BigDouble.Pow(growthRate, completedUpgrades);
        }

        private static bool Matches(FacilityKind kind, FacilityType type)
        {
            switch (kind)
            {
                case FacilityKind.Vab:
                    return type == FacilityType.Vab;
                case FacilityKind.LaunchPad:
                    return type == FacilityType.LaunchComplex;
                case FacilityKind.Recovery:
                    return type == FacilityType.RecoveryFacility;
                default:
                    return false;
            }
        }
    }
}
