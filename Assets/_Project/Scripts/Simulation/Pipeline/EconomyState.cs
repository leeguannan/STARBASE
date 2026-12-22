using System;
using Starbase.Data;
using Starbase.Data.Configuration;

namespace Starbase.Simulation.Pipeline
{
    /// <summary>Cash, research and the permanent milestone income multiplier.</summary>
    public sealed class EconomyState
    {
        public EconomyState(BigDouble initialCash, double initialScience = 0.0, double milestoneMultiplier = 1.0,
            TestingEconomyConfig testingEconomy = null)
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
            ConfigureTestingEconomy(testingEconomy ?? TestingEconomyConfig.Disabled);
        }

        public BigDouble Cash { get; private set; }
        public double Science { get; private set; }
        public double MilestoneMultiplier { get; private set; }
        /// <summary>Assigned payload scientists modify every research reward at the single ledger boundary.</summary>
        public double ScienceRewardMultiplier { get; private set; } = 1.0;
        public TestingEconomyConfig TestingEconomy { get; private set; } = TestingEconomyConfig.Disabled;

        internal void ConfigureTestingEconomy(TestingEconomyConfig config)
        {
            TestingEconomy = config ?? throw new ArgumentNullException(nameof(config));
        }

        /// <summary>Value of nominal income after the discovery modifier, before it reaches the ledger.</summary>
        public BigDouble IncomeCash(BigDouble nominalAmount)
        {
            ValidateCash(nominalAmount, nameof(nominalAmount));
            BigDouble actual = nominalAmount * TestingEconomy.IncomeMultiplier;
            if (!actual.IsFinite) { throw new OverflowException("Income valuation became non-finite."); }
            return actual;
        }

        /// <summary>Value of a nominal scalar reward after the discovery income modifier.</summary>
        public double IncomeValue(double nominalAmount)
        {
            double validated = ValidateNonNegativeFinite(nominalAmount, nameof(nominalAmount));
            double actual = validated * TestingEconomy.IncomeMultiplier;
            if (double.IsNaN(actual) || double.IsInfinity(actual))
            { throw new OverflowException("Income valuation became non-finite."); }
            return actual;
        }

        /// <summary>Whole-dollar charge after the cost modifier; positive nominal charges floor at the configured minimum.</summary>
        public BigDouble CostCash(BigDouble nominalAmount)
        {
            ValidateCash(nominalAmount, nameof(nominalAmount));
            if (!TestingEconomy.Enabled) { return nominalAmount; }
            if (nominalAmount.IsZero) { return BigDouble.Zero; }
            BigDouble actual = nominalAmount * TestingEconomy.CostMultiplier;
            if (!actual.IsFinite) { throw new OverflowException("Cost valuation became non-finite."); }
            if (actual.Exponent <= 15 && actual.Exponent >= 0) { actual = BigDouble.FromDouble(Math.Floor(actual.ToDouble())); }
            BigDouble minimum = BigDouble.FromLong(TestingEconomy.MinimumCashCharge);
            return actual < minimum ? minimum : actual;
        }

        /// <summary>Scalar form used by research costs and UI projections.</summary>
        public double CostValue(double nominalAmount)
        {
            BigDouble cost = CostCash(BigDouble.FromDouble(ValidateNonNegativeFinite(nominalAmount, nameof(nominalAmount))));
            double actual = cost.ToDouble();
            if (double.IsNaN(actual) || double.IsInfinity(actual))
            { throw new OverflowException("Cost valuation became non-finite."); }
            return actual;
        }

        public bool CanAffordCash(BigDouble listedCost)
        {
            return Cash >= CostCash(listedCost);
        }

        public bool CanAffordScience(double listedCost)
        {
            return Science >= CostValue(listedCost);
        }

        public void Credit(BigDouble amount)
        {
            CreditAlreadyAdjusted(IncomeCash(amount));
        }

        /// <summary>Posts a value already valued at the ledger boundary, such as a difference between two quoted payouts.</summary>
        internal void CreditAlreadyAdjusted(BigDouble actualAmount)
        {
            ValidateCash(actualAmount, nameof(actualAmount));
            BigDouble next = Cash + actualAmount;
            if (!next.IsFinite)
            {
                throw new OverflowException("Crediting this amount would make cash non-finite.");
            }

            Cash = next;
        }

        public bool TryDebit(BigDouble amount)
        {
            BigDouble actual = CostCash(amount);
            if (Cash < actual)
            {
                return false;
            }

            Cash -= actual;
            return true;
        }

        public void CreditScience(double amount)
        {
            double credited = ScienceRewardValue(amount);
            CreditAlreadyAdjustedScience(credited);
        }

        internal void CreditAlreadyAdjustedScience(double actualAmount)
        {
            double credited = ValidateNonNegativeFinite(actualAmount, nameof(actualAmount));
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
            CreditAlreadyAdjustedScience(IncomeValue(validated));
        }

        /// <summary>Checks that cash and direct research can both be credited without overflow, before any mutation.</summary>
        public bool CanCreditCashAndDirectScience(BigDouble cash, double directScience)
        {
            if (!cash.IsFinite || cash.Sign < 0) { return false; }
            double validated = ValidateNonNegativeFinite(directScience, nameof(directScience));
            BigDouble actualCash;
            double actualScience;
            try
            {
                actualCash = IncomeCash(cash);
                actualScience = IncomeValue(validated);
            }
            catch (OverflowException) { return false; }
            BigDouble nextCash = Cash + actualCash;
            return nextCash.IsFinite && !double.IsInfinity(Science + actualScience) && !double.IsNaN(Science + actualScience);
        }

        /// <summary>Projects the net research credit after assigned scientist passives, without mutating the ledger.</summary>
        public double ScienceRewardValue(double baseAmount)
        {
            double validated = ValidateNonNegativeFinite(baseAmount, nameof(baseAmount));
            double passive = validated * ScienceRewardMultiplier;
            if (double.IsNaN(passive) || double.IsInfinity(passive)) { throw new OverflowException("Crediting this amount would make science non-finite."); }
            double credited = IncomeValue(passive);
            if (double.IsNaN(credited) || double.IsInfinity(credited)) { throw new OverflowException("Crediting this amount would make science non-finite."); }
            return credited;
        }

        /// <summary>Atomic research spend; callers check all costs before committing.</summary>
        public bool TryDebitScience(double amount)
        {
            double actual = CostValue(amount);
            if (Science < actual) { return false; }
            Science -= actual;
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

        private static void ValidateCash(BigDouble amount, string parameterName)
        {
            if (amount.Sign < 0 || !amount.IsFinite)
            {
                throw new ArgumentOutOfRangeException(parameterName, "Cash must be finite and non-negative.");
            }
        }
    }
}
