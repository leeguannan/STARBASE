using System;
using System.Collections.Generic;
using Starbase.Data;
using Starbase.Data.Configuration;

namespace Starbase.Simulation.Pipeline
{
    /// <summary>Landing pads, reuse refurbishment and the probabilistic RUD salvage branch.</summary>
    public sealed class RecoveryFacility : ProductionFacility
    {
        private const double CompletionEpsilon = 1e-9;
        private readonly PipelineRules _rules;
        private readonly Queue<RocketInstance> _waiting;
        private readonly RecoveryBay[] _bays;
        private double _clock;

        public RecoveryFacility(
            FacilityConfig config,
            EconomyState economy,
            PipelineRules rules,
            Action stateChanged = null,
            IRandomSource random = null)
            : base(FacilityKind.Recovery, config, economy, stateChanged)
        {
            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
            Random = random ?? new SystemRandomSource();
            _waiting = new Queue<RocketInstance>(_rules.TransferQueueCapacity);
            _bays = new RecoveryBay[MaxSlots];
            for (int i = 0; i < _bays.Length; i++)
            {
                _bays[i] = new RecoveryBay();
            }
        }

        /// <summary>Receives the final cash and science settlement for each booster.</summary>
        public event Action<BoosterRecoveredEventArgs> OnBoosterRecovered;

        public IRandomSource Random { get; set; }

        /// <summary>Probability in [0,1] that a booster lands intact; defaults to avionics reliability.</summary>
        public Func<RocketInstance, double> RecoverySuccessProbabilityProvider { get; set; }

        public bool IsUnlocked { get; private set; }
        public int WaitingCount { get { return _waiting.Count; } }
        public int BusyBayCount
        {
            get
            {
                int count = 0;
                for (int i = 0; i < Slots; i++)
                {
                    if (_bays[i].Busy)
                    {
                        count++;
                    }
                }

                return count;
            }
        }

        public double ReuseCashRatio { get { return BenefitMultiplier; } }

        public double RemainingSeconds(int bayIndex)
        {
            ValidateBayIndex(bayIndex);
            return bayIndex < Slots ? _bays[bayIndex].RemainingSec : 0.0;
        }

        /// <summary>Called by progression or a milestone handler; enabling is idempotent.</summary>
        public bool Unlock()
        {
            if (IsUnlocked)
            {
                return false;
            }

            IsUnlocked = true;
            NotifyStateChanged();
            return true;
        }

        /// <summary>Enqueues a landed booster for refurbishment. Gated until recovery is unlocked.</summary>
        public bool TryEnqueue(RocketInstance booster)
        {
            if (booster == null)
            {
                throw new ArgumentNullException(nameof(booster));
            }

            if (!IsUnlocked)
            {
                throw new InvalidOperationException("Recovery facility is locked.");
            }

            if (_waiting.Count + BusyBayCount >= _rules.TransferQueueCapacity)
            {
                return false;
            }

            _waiting.Enqueue(booster);
            return true;
        }

        public void Tick(double deltaTime)
        {
            if (double.IsNaN(deltaTime) || double.IsInfinity(deltaTime) || deltaTime < 0.0)
            {
                throw new ArgumentOutOfRangeException(nameof(deltaTime), "Delta time must be finite and non-negative.");
            }

            double tickStart = _clock;
            for (int i = 0; i < Slots; i++)
            {
                RecoveryBay bay = _bays[i];
                if (!bay.Busy)
                {
                    if (!IsUnlocked || _waiting.Count == 0)
                    {
                        continue;
                    }

                    RocketInstance next = _waiting.Dequeue();
                    bay.Busy = true;
                    bay.Booster = next;
                    bay.RemainingSec = CycleTimeAtLevel(SpeedLevel);
                    double configured = RecoverySuccessProbabilityProvider != null
                        ? RecoverySuccessProbabilityProvider(next)
                        : DefaultSuccessProbability(next);
                    if (double.IsNaN(configured) || double.IsInfinity(configured) || configured < 0.0 || configured > 1.0)
                    {
                        throw new InvalidOperationException("Recovery success probability must be within [0,1].");
                    }

                    bay.SuccessProbability = configured;
                    bay.ReuseRatio = BenefitMultiplier;
                }

                if (deltaTime == 0.0)
                {
                    continue;
                }

                double previousRemaining = bay.RemainingSec;
                double nextRemaining = previousRemaining - deltaTime;
                if (nextRemaining <= CompletionEpsilon)
                {
                    double completedAt = tickStart + Math.Max(0.0, previousRemaining);
                    RocketInstance booster = bay.Booster;
                    double successProbability = bay.SuccessProbability;
                    double reuseRatio = bay.ReuseRatio;
                    bay.Busy = false;
                    bay.Booster = null;
                    bay.RemainingSec = 0.0;
                    Settle(booster, successProbability, reuseRatio, completedAt);
                }
                else
                {
                    bay.RemainingSec = nextRemaining;
                }
            }

            _clock += deltaTime;
        }

        private void Settle(RocketInstance booster, double successProbability, double reuseRatio, double completedAt)
        {
            IRandomSource random = Random;
            if (random == null)
            {
                throw new InvalidOperationException("A random source is required to settle a recovery.");
            }

            double roll = random.NextUnit();
            if (double.IsNaN(roll) || double.IsInfinity(roll) || roll < 0.0 || roll >= 1.0)
            {
                throw new InvalidOperationException("Random source must return a value in [0,1).");
            }

            RecoveryOutcome outcome;
            BigDouble reward;
            double science;
            if (roll < successProbability)
            {
                outcome = RecoveryOutcome.Recovered;
                // The roll already selects this branch with probability P_success.
                // Paying V_launch * R_reuse here makes the expected recovery
                // payout V_launch * R_reuse * P_success without a second discount.
                reward = booster.BaseLaunchValue * reuseRatio;
                science = 0.0;
            }
            else
            {
                outcome = RecoveryOutcome.RUD;
                reward = booster.BaseLaunchValue * _rules.SalvageValueShare;
                science = _rules.SalvageScience;
            }

            BigDouble creditedReward = Economy.IncomeCash(reward);
            Economy.CreditAlreadyAdjusted(creditedReward);
            double creditedScience = Economy.ScienceRewardValue(science);
            Economy.CreditAlreadyAdjustedScience(creditedScience);
            Action<BoosterRecoveredEventArgs> handler = OnBoosterRecovered;
            if (handler != null)
            {
                handler(new BoosterRecoveredEventArgs(booster, outcome, creditedReward, creditedScience, completedAt));
            }
        }

        private double DefaultSuccessProbability(RocketInstance rocket)
        {
            return Math.Min(
                _rules.ReliabilityCap,
                rocket.Definition.BaseReliability
                    + _rules.AvionicsReliabilityPerLevel * _rules.InitialAvionicsLevel
                    + _rules.AerodynamicsReliabilityPerLevel * _rules.InitialAerodynamicsLevel
                    + _rules.PadSafetyReliabilityPerLevel * _rules.InitialPadSafetyLevel);
        }

        private void ValidateBayIndex(int bayIndex)
        {
            if (bayIndex < 0 || bayIndex >= MaxSlots)
            {
                throw new ArgumentOutOfRangeException(nameof(bayIndex));
            }
        }

        private sealed class RecoveryBay
        {
            public bool Busy;
            public RocketInstance Booster;
            public double RemainingSec;
            public double SuccessProbability;
            public double ReuseRatio;
        }
    }
}
