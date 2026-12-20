using System;
using Starbase.Data;

namespace Starbase.Simulation.Pipeline
{
    /// <summary>Cash, research and the permanent milestone income multiplier.</summary>
    public sealed class EconomyState
    {
        public EconomyState(BigDouble initialCash, double initialScience = 0.0, double milestoneMultiplier = 1.0)
        {
            if (!initialCash.IsFinite || initialCash.Sign < 0)
            {
                throw new ArgumentOutOfRangeException(nameof(initialCash), "Initial cash must be finite and non-negative.");
            }

            if (double.IsNaN(milestoneMultiplier) || double.IsInfinity(milestoneMultiplier) || milestoneMultiplier <= 0.0)
            {
                throw new ArgumentOutOfRangeException(nameof(milestoneMultiplier), "Multiplier must be finite and positive.");
            }

            Cash = initialCash;
            Science = ValidateNonNegativeFinite(initialScience, nameof(initialScience));
            MilestoneMultiplier = milestoneMultiplier;
        }

        public BigDouble Cash { get; private set; }
        public double Science { get; private set; }
        public double MilestoneMultiplier { get; private set; }
        /// <summary>Assigned payload scientists modify every research reward at the single ledger boundary.</summary>
        public double ScienceRewardMultiplier { get; private set; } = 1.0;

        public void Credit(BigDouble amount)
        {
            if (amount.Sign < 0 || !amount.IsFinite)
            {
                throw new ArgumentOutOfRangeException(nameof(amount), "Credited cash must be finite and non-negative.");
            }

            BigDouble next = Cash + amount;
            if (!next.IsFinite)
            {
                throw new OverflowException("Crediting this amount would make cash non-finite.");
            }

            Cash = next;
        }

        public bool TryDebit(BigDouble amount)
        {
            if (amount.Sign < 0 || !amount.IsFinite)
            {
                throw new ArgumentOutOfRangeException(nameof(amount), "Debited cash must be finite and non-negative.");
            }

            if (Cash < amount)
            {
                return false;
            }

            Cash -= amount;
            return true;
        }

        public void CreditScience(double amount)
        {
            double credited = ScienceRewardValue(amount);
            double next = Science + credited;
            if (double.IsNaN(next) || double.IsInfinity(next))
            {
                throw new OverflowException("Crediting this amount would make science non-finite.");
            }

            Science = next;
        }

        /// <summary>Credits research already valued by the orbital production formula, bypassing ground passives.</summary>
        public void CreditDirectScience(double amount)
        {
            double validated = ValidateNonNegativeFinite(amount, nameof(amount));
            double next = Science + validated;
            if (double.IsNaN(next) || double.IsInfinity(next)) { throw new OverflowException("Crediting this amount would make science non-finite."); }
            Science = next;
        }

        /// <summary>Checks that cash and direct research can both be credited without overflow, before any mutation.</summary>
        public bool CanCreditCashAndDirectScience(BigDouble cash, double directScience)
        {
            if (!cash.IsFinite || cash.Sign < 0) { return false; }
            double validated = ValidateNonNegativeFinite(directScience, nameof(directScience));
            BigDouble nextCash = Cash + cash;
            return nextCash.IsFinite && !double.IsInfinity(Science + validated) && !double.IsNaN(Science + validated);
        }

        /// <summary>Projects the net research credit after assigned scientist passives, without mutating the ledger.</summary>
        public double ScienceRewardValue(double baseAmount)
        {
            double validated = ValidateNonNegativeFinite(baseAmount, nameof(baseAmount));
            double credited = validated * ScienceRewardMultiplier;
            if (double.IsNaN(credited) || double.IsInfinity(credited)) { throw new OverflowException("Crediting this amount would make science non-finite."); }
            return credited;
        }

        /// <summary>Atomic research spend; callers check all costs before committing.</summary>
        public bool TryDebitScience(double amount)
        {
            double validated = ValidateNonNegativeFinite(amount, nameof(amount));
            if (Science < validated) { return false; }
            Science -= validated;
            return true;
        }

        internal void SetScienceRewardMultiplier(double multiplier)
        {
            if (double.IsNaN(multiplier) || double.IsInfinity(multiplier) || multiplier <= 0.0)
            { throw new ArgumentOutOfRangeException(nameof(multiplier), "Multiplier must be finite and positive."); }
            ScienceRewardMultiplier = multiplier;
        }

        internal void MultiplyMilestoneIncome(double multiplier)
        {
            if (double.IsNaN(multiplier) || double.IsInfinity(multiplier) || multiplier <= 0.0)
            {
                throw new ArgumentOutOfRangeException(nameof(multiplier), "Multiplier must be finite and positive.");
            }

            double next = MilestoneMultiplier * multiplier;
            if (double.IsNaN(next) || double.IsInfinity(next) || next <= 0.0)
            {
                throw new OverflowException("Applying this multiplier would make the milestone multiplier non-finite.");
            }

            MilestoneMultiplier = next;
        }

        internal void Restore(BigDouble cash, double science, double milestoneMultiplier)
        {
            if (!cash.IsFinite || cash.Sign < 0)
            {
                throw new ArgumentOutOfRangeException(nameof(cash), "Restored cash must be finite and non-negative.");
            }
            if (double.IsNaN(science) || double.IsInfinity(science) || science < 0.0)
            {
                throw new ArgumentOutOfRangeException(nameof(science), "Restored science must be finite and non-negative.");
            }
            if (double.IsNaN(milestoneMultiplier) || double.IsInfinity(milestoneMultiplier) || milestoneMultiplier <= 0.0)
            {
                throw new ArgumentOutOfRangeException(nameof(milestoneMultiplier), "Restored multiplier must be finite and positive.");
            }
            Cash = cash;
            Science = science;
            MilestoneMultiplier = milestoneMultiplier;
        }

        private static double ValidateNonNegativeFinite(double value, string parameterName)
        {
            if (double.IsNaN(value) || double.IsInfinity(value) || value < 0.0)
            {
                throw new ArgumentOutOfRangeException(parameterName, "Value must be finite and non-negative.");
            }

            return value;
        }
    }
}
