using System;
using System.Collections.Generic;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Simulation.Pipeline;

namespace Starbase.Simulation.Starport
{
    public enum StarportFacilityKind
    {
        LaunchPad = 0,
        Manufacturing = 1,
        Assembly = 2,
        Propellant = 3,
        Offshore = 4
    }

    public enum StarportFacilityState
    {
        LockedBlueprint = 0,
        BuiltActive = 1,
        Upgraded = 2
    }

    public enum FacilityUpgradeTrack
    {
        Speed = 0,
        Revenue = 1,
        Capacity = 2
    }

    public sealed class StarportFacilityChangedEventArgs : EventArgs
    {
        public StarportFacilityChangedEventArgs(StarportFacilityKind kind, StarportFacilityState state)
        {
            Kind = kind;
            State = state;
        }
        public StarportFacilityKind Kind { get; private set; }
        public StarportFacilityState State { get; private set; }
    }

    /// <summary>
    /// Pure construction ledger. The pad is the only facility present on a fresh profile;
    /// later stages are bought in order and continue to earn visual tiers through upgrades.
    /// Legacy unit-test orchestrators explicitly opt into the fully-built sandbox layout.
    /// </summary>
    public sealed class StarportDevelopment
    {
        public const int FacilityCount = 5;
        private readonly StarportRules _rules;
        private readonly EconomyState _economy;
        private readonly bool[] _built = new bool[FacilityCount];
        private readonly int[] _upgradeTiers = new int[FacilityCount];

        public StarportDevelopment(StarportRules rules, EconomyState economy, bool legacyFullyBuilt)
        {
            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
            _economy = economy ?? throw new ArgumentNullException(nameof(economy));
            IsLegacySandbox = legacyFullyBuilt;
            for (int i = 0; i < FacilityCount; i++) { _built[i] = legacyFullyBuilt || i == 0; }
        }

        public event EventHandler<StarportFacilityChangedEventArgs> OnFacilityChanged;
        public bool IsLegacySandbox { get; private set; }
        public StarportRules Rules { get { return _rules; } }
        public int HighestBuiltStage
        {
            get
            {
                int highest = 0;
                for (int i = 0; i < FacilityCount; i++) { if (_built[i] && i > highest) { highest = i; } }
                return highest;
            }
        }
        public int BuiltCount
        {
            get { int n = 0; for (int i = 0; i < FacilityCount; i++) { if (_built[i]) { n++; } } return n; }
        }
        public bool IsBuilt(StarportFacilityKind kind) { return _built[(int)kind]; }
        public int UpgradeTier(StarportFacilityKind kind) { return _upgradeTiers[(int)kind]; }

        public StarportConstructionConfig Config(StarportFacilityKind kind) { return _rules.Facilities[(int)kind]; }

        public StarportFacilityState StateOf(StarportFacilityKind kind)
        {
            int i = (int)kind;
            if (!_built[i]) { return StarportFacilityState.LockedBlueprint; }
            return _upgradeTiers[i] > 0 ? StarportFacilityState.Upgraded : StarportFacilityState.BuiltActive;
        }

        public StarportFacilityKind NextBuildable
        {
            get
            {
                for (int i = 1; i < FacilityCount; i++) { if (!_built[i]) { return (StarportFacilityKind)i; } }
                return StarportFacilityKind.Offshore;
            }
        }
        public bool AllBuilt { get { for (int i = 0; i < FacilityCount; i++) { if (!_built[i]) { return false; } } return true; } }
        public BigDouble NextCost { get { return _economy.CostCash(BigDouble.FromDouble(_rules.Facilities[(int)NextBuildable].Cost)); } }
        public bool CanAffordNext { get { return !AllBuilt && _economy.Cash >= NextCost; } }

        /// <summary>Purchases exactly the next sequential blueprint. Failed attempts never mutate the ledger.</summary>
        public bool TryBuild(StarportFacilityKind kind, out string error)
        {
            int index = (int)kind;
            if (index <= 0 || index >= FacilityCount || _built[index]) { error = "already_built"; return false; }
            StarportFacilityKind next = NextBuildable;
            if ((int)next != index) { error = "previous_stage_required"; return false; }
            StarportConstructionConfig config = _rules.Facilities[index];
            BigDouble cost = BigDouble.FromDouble(config.Cost);
            if (!_economy.TryDebit(cost)) { error = "insufficient_cash"; return false; }
            _built[index] = true;
            error = "";
            Raise(kind);
            return true;
        }

        public bool TryBuildNext(out StarportFacilityKind built, out string error)
        {
            built = NextBuildable;
            if (AllBuilt) { error = "all_built"; return false; }
            if (!TryBuild(built, out error)) { return false; }
            return true;
        }

        public double ProductionMultiplier
        {
            get
            {
                if (IsLegacySandbox) { return 1.0; }
                double value = 1.0;
                for (int i = 0; i < FacilityCount; i++) { if (_built[i]) { value *= 1.0 + _rules.Facilities[i].ProductionBonus; } }
                return value;
            }
        }
        public double SpeedMultiplier
        {
            get
            {
                if (IsLegacySandbox) { return 1.0; }
                double value = 1.0;
                for (int i = 0; i < FacilityCount; i++) { if (_built[i]) { value += _rules.Facilities[i].SpeedBonus; } }
                return value;
            }
        }
        public double LaunchSpeedMultiplier
        {
            get
            {
                if (IsLegacySandbox) { return 1.0; }
                double value = 1.0;
                for (int i = 0; i < FacilityCount; i++) { if (_built[i]) { value += _rules.Facilities[i].LaunchSpeedBonus; } }
                return value;
            }
        }
        public double RevenueMultiplier
        {
            get
            {
                if (IsLegacySandbox) { return 1.0; }
                double value = 1.0;
                for (int i = 0; i < FacilityCount; i++) { if (_built[i]) { value *= 1.0 + _rules.Facilities[i].RevenueBonus; } }
                return value;
            }
        }

        /// <summary>Refreshes visual growth tiers from real upgrade levels; emits only on an actual tier change.</summary>
        public void SyncUpgradeTiers(VabFacility vab, LaunchComplex launch, RecoveryFacility recovery,
            FacilityConfig vabConfig, FacilityConfig launchConfig, FacilityConfig recoveryConfig)
        {
            int[] tiers = new int[FacilityCount];
            if (vab != null)
            {
                if (_built[(int)StarportFacilityKind.Manufacturing]) { tiers[(int)StarportFacilityKind.Manufacturing] = Math.Max(0, vab.BenefitLevel - vabConfig.InitialLevel); }
                if (_built[(int)StarportFacilityKind.Assembly]) { tiers[(int)StarportFacilityKind.Assembly] = Math.Max(0, vab.SpeedLevel - vabConfig.InitialLevel) + Math.Max(0, vab.Slots - vabConfig.InitialSlots); }
            }
            if (launch != null)
            {
                tiers[(int)StarportFacilityKind.LaunchPad] = Math.Max(0, launch.SpeedLevel - launchConfig.InitialLevel);
                if (_built[(int)StarportFacilityKind.Propellant]) { tiers[(int)StarportFacilityKind.Propellant] = Math.Max(0, launch.BenefitLevel - launchConfig.InitialLevel) + Math.Max(0, launch.Slots - launchConfig.InitialSlots); }
            }
            if (recovery != null && _built[(int)StarportFacilityKind.Offshore])
            {
                tiers[(int)StarportFacilityKind.Offshore] = Math.Max(0, recovery.SpeedLevel - recoveryConfig.InitialLevel) + Math.Max(0, recovery.BenefitLevel - recoveryConfig.InitialLevel) + Math.Max(0, recovery.Slots - recoveryConfig.InitialSlots);
            }
            for (int i = 0; i < FacilityCount; i++)
            {
                if (_upgradeTiers[i] == tiers[i]) { continue; }
                _upgradeTiers[i] = tiers[i];
                Raise((StarportFacilityKind)i);
            }
        }

        public SaveStarportData ExportState()
        {
            var data = new SaveStarportData();
            data.BuiltFacilityIds.Clear();
            data.UpgradeTiers.Clear();
            for (int i = 0; i < FacilityCount; i++)
            {
                if (!_built[i]) { continue; }
                data.BuiltFacilityIds.Add(_rules.Facilities[i].Id);
                data.UpgradeTiers.Add(_upgradeTiers[i]);
            }
            return data;
        }

        public void RestoreState(SaveStarportData data)
        {
            if (data == null || data.BuiltFacilityIds == null || data.UpgradeTiers == null
                || data.BuiltFacilityIds.Count != data.UpgradeTiers.Count)
            { throw new SaveFormatException("Saved starport construction ledger is invalid."); }
            bool[] built = new bool[FacilityCount];
            int[] tiers = new int[FacilityCount];
            for (int i = 0; i < data.BuiltFacilityIds.Count; i++)
            {
                int index = IndexOf(data.BuiltFacilityIds[i]);
                if (index < 0 || built[index] || data.UpgradeTiers[i] < 0 || data.UpgradeTiers[i] > 100000)
                { throw new SaveFormatException("Saved starport facility id or upgrade tier is invalid."); }
                built[index] = true;
                tiers[index] = data.UpgradeTiers[i];
            }
            if (!built[0]) { throw new SaveFormatException("Saved starport is missing the starter launch pad."); }
            for (int i = 1; i < FacilityCount; i++) { if (built[i] && !built[i - 1]) { throw new SaveFormatException("Saved starport construction order is invalid."); } }
            for (int i = 0; i < FacilityCount; i++) { _built[i] = built[i]; _upgradeTiers[i] = tiers[i]; }
            IsLegacySandbox = false;
        }

        public void ResetProgressive()
        {
            IsLegacySandbox = false;
            for (int i = 0; i < FacilityCount; i++) { _built[i] = i == 0; _upgradeTiers[i] = 0; }
        }

        public void RestoreLegacyBuilt()
        {
            IsLegacySandbox = false;
            for (int i = 0; i < FacilityCount; i++) { _built[i] = true; _upgradeTiers[i] = 0; }
        }

        public static bool IsKnownId(string id) { return IndexOf(id) >= 0; }

        public static string IdOf(StarportFacilityKind kind)
        {
            switch (kind)
            {
                case StarportFacilityKind.LaunchPad: return "launch_pad";
                case StarportFacilityKind.Manufacturing: return "manufacturing";
                case StarportFacilityKind.Assembly: return "assembly";
                case StarportFacilityKind.Propellant: return "propellant";
                default: return "offshore";
            }
        }

        private static int IndexOf(string id)
        {
            for (int i = 0; i < FacilityCount; i++) { if (string.Equals(IdOf((StarportFacilityKind)i), id, StringComparison.Ordinal)) { return i; } }
            return -1;
        }

        private void Raise(StarportFacilityKind kind)
        {
            EventHandler<StarportFacilityChangedEventArgs> handler = OnFacilityChanged;
            if (handler != null) { handler(this, new StarportFacilityChangedEventArgs(kind, StateOf(kind))); }
        }
    }
}
