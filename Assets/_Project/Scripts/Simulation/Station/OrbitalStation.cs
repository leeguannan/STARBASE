using System;
using System.Collections.Generic;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Simulation.Crew;

namespace Starbase.Simulation.Station
{
    public enum StationModuleActionResult
    {
        Success = 0,
        UnknownModule = 1,
        StationLocked = 2,
        PrerequisiteNotCompleted = 3,
        AlreadyCompleted = 4,
        ConstructionInProgress = 5,
        InsufficientCash = 6,
        InsufficientScience = 7
    }

    /// <summary>Mutable construction record for one configured station module.</summary>
    public sealed class StationModuleState
    {
        internal StationModuleState(OrbitalStationModuleConfig config)
        {
            Config = config;
            Status = OrbitalStationModuleStatus.Locked;
        }

        public OrbitalStationModuleConfig Config { get; private set; }
        public OrbitalStationModuleKind Kind { get { return Config.Kind; } }
        public OrbitalStationModuleStatus Status { get; internal set; }
        public long DeliveredLaunches { get; internal set; }
        public double RemainingBuildSeconds { get; internal set; }
        public long RequiredLaunches { get { return Config.RequiredSuccessfulLaunches; } }
        public int AstronautCapacity { get { return Status == OrbitalStationModuleStatus.Completed ? Config.AstronautCapacity : 0; } }
        public bool IsOperational { get { return Status == OrbitalStationModuleStatus.Completed; } }
    }

    public sealed class StationModuleCompletedEventArgs : EventArgs
    {
        public StationModuleCompletedEventArgs(OrbitalStationModuleKind kind, string moduleId, string displayName,
            double completedAtSec, double sciencePerMinute, double reputationPerMinute)
        {
            Kind = kind;
            ModuleId = moduleId;
            DisplayName = displayName;
            CompletedAtSec = completedAtSec;
            SciencePerMinute = sciencePerMinute;
            ReputationPerMinute = reputationPerMinute;
        }

        public OrbitalStationModuleKind Kind { get; private set; }
        public string ModuleId { get; private set; }
        public string DisplayName { get; private set; }
        public double CompletedAtSec { get; private set; }
        public double SciencePerMinute { get; private set; }
        public double ReputationPerMinute { get; private set; }
    }

    /// <summary>
    /// Pure-C# orbital construction state machine and O(1) production model. The orchestrator owns
    /// resource debits and ledger credits; this class owns module eligibility, delivery progress,
    /// construction time, berth capacity and the additive production coefficients.
    /// </summary>
    public sealed class OrbitalStation
    {
        private readonly OrbitalStationRules _rules;
        private readonly AstronautRoster _roster;
        private readonly StationModuleState[] _modules;
        private bool _unlocked;
        private int _buildingIndex = -1;

        public OrbitalStation(OrbitalStationRules rules, AstronautRoster roster)
        {
            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
            _roster = roster;
            _modules = new StationModuleState[rules.Count];
            for (int i = 0; i < _modules.Length; i++) { _modules[i] = new StationModuleState(rules.Modules[i]); }
        }

        public OrbitalStationRules Rules { get { return _rules; } }
        public bool IsUnlocked { get { return _unlocked; } }
        public IReadOnlyList<StationModuleState> Modules { get { return _modules; } }
        public int CompletedModuleCount
        {
            get { int count = 0; for (int i = 0; i < _modules.Length; i++) { if (_modules[i].IsOperational) { count++; } } return count; }
        }
        public int UnderConstructionCount { get { return _buildingIndex >= 0 ? 1 : 0; } }
        public int ActiveConstructionKind { get { return _buildingIndex; } }
        public double TotalScienceProduced { get; private set; }
        public double TotalReputationProduced { get; private set; }

        public StationModuleState Module(OrbitalStationModuleKind kind)
        {
            for (int i = 0; i < _modules.Length; i++) { if (_modules[i].Kind == kind) { return _modules[i]; } }
            return null;
        }

        /// <summary>Call when the unlock milestone is reached or a save is restored.</summary>
        public void RefreshUnlocked(bool unlocked)
        {
            _unlocked = unlocked;
            if (!_modules[0].IsOperational && _modules[0].Status == OrbitalStationModuleStatus.Locked && unlocked)
            {
                _modules[0].Status = OrbitalStationModuleStatus.Available;
            }
        }

        public StationModuleActionResult ValidateStart(OrbitalStationModuleKind kind)
        {
            StationModuleState module = Module(kind);
            if (module == null) { return StationModuleActionResult.UnknownModule; }
            if (!_unlocked) { return StationModuleActionResult.StationLocked; }
            if (module.Status == OrbitalStationModuleStatus.Completed) { return StationModuleActionResult.AlreadyCompleted; }
            if (_buildingIndex >= 0) { return StationModuleActionResult.ConstructionInProgress; }
            if (module.Status != OrbitalStationModuleStatus.Available) { return StationModuleActionResult.PrerequisiteNotCompleted; }
            return StationModuleActionResult.Success;
        }

        internal void BeginConstruction(OrbitalStationModuleKind kind)
        {
            StationModuleState module = Module(kind);
            module.Status = OrbitalStationModuleStatus.UnderConstruction;
            module.DeliveredLaunches = 0L;
            module.RemainingBuildSeconds = module.Config.BuildTimeSec;
            _buildingIndex = (int)kind;
        }

        /// <summary>Advances the one active construction bay and returns a newly completed module, if any.</summary>
        public bool Tick(double deltaTime, out OrbitalStationModuleKind completedKind)
        {
            if (double.IsNaN(deltaTime) || double.IsInfinity(deltaTime) || deltaTime < 0.0)
            {
                throw new ArgumentOutOfRangeException(nameof(deltaTime), "Station time step must be finite and non-negative.");
            }
            completedKind = default(OrbitalStationModuleKind);
            if (_buildingIndex < 0 || deltaTime == 0.0) { return false; }
            StationModuleState active = _modules[_buildingIndex];
            active.RemainingBuildSeconds = Math.Max(0.0, active.RemainingBuildSeconds - deltaTime);
            return TryCompleteActive(out completedKind);
        }

        /// <summary>A nominal orbital mission delivers one launch to the active construction bay.</summary>
        public bool RegisterOrbitalDelivery(out OrbitalStationModuleKind completedKind)
        {
            completedKind = default(OrbitalStationModuleKind);
            if (_buildingIndex < 0) { return false; }
            StationModuleState active = _modules[_buildingIndex];
            if (active.DeliveredLaunches < active.RequiredLaunches) { active.DeliveredLaunches++; }
            return TryCompleteActive(out completedKind);
        }

        private bool TryCompleteActive(out OrbitalStationModuleKind completedKind)
        {
            completedKind = default(OrbitalStationModuleKind);
            if (_buildingIndex < 0) { return false; }
            StationModuleState active = _modules[_buildingIndex];
            if (active.RemainingBuildSeconds > 0.0 || active.DeliveredLaunches < active.RequiredLaunches) { return false; }
            active.RemainingBuildSeconds = 0.0;
            active.DeliveredLaunches = active.RequiredLaunches;
            active.Status = OrbitalStationModuleStatus.Completed;
            completedKind = active.Kind;
            _buildingIndex = -1;
            for (int i = 1; i < _modules.Length; i++)
            {
                if (_modules[i].Status == OrbitalStationModuleStatus.Locked) { _modules[i].Status = OrbitalStationModuleStatus.Available; }
            }
            return true;
        }

        public int StationedCapacity
        {
            get
            {
                if (!_modules[0].IsOperational) { return 0; }
                int seats = 0;
                for (int i = 0; i < _modules.Length; i++) { seats += _modules[i].AstronautCapacity; }
                return Math.Min(seats, _rules.MaxStationedAstronauts);
            }
        }

        public int StationedCount { get { return _roster != null ? _roster.StationedCount : 0; } }
        public int StationedScientistCount { get { return _roster != null ? _roster.StationedScientistCount : 0; } }
        public double BaseSciencePerMinute { get { double value = 0.0; for (int i = 0; i < _modules.Length; i++) { if (_modules[i].IsOperational) { value += _modules[i].Config.SciencePerMinute; } } return value; } }
        public double BaseReputationPerMinute { get { double value = 0.0; for (int i = 0; i < _modules.Length; i++) { if (_modules[i].IsOperational) { value += _modules[i].Config.ReputationPerMinute; } } return value; } }
        public double ScienceAmplifierPercent { get { double value = 0.0; for (int i = 0; i < _modules.Length; i++) { if (_modules[i].IsOperational) { value += _modules[i].Config.ScienceAmplifierPercent; } } return value; } }
        public double ReputationAmplifierPercent { get { double value = 0.0; for (int i = 0; i < _modules.Length; i++) { if (_modules[i].IsOperational) { value += _modules[i].Config.ReputationAmplifierPercent; } } return value; } }
        public double StationedScientistBonusPercent
        {
            get { return Math.Min(_rules.MaxStationedScientistScienceBonusPercent, StationedScientistCount * _rules.ScienceBonusPerStationedScientistPercent); }
        }

        /// <summary>All percentages are additive; no completed module or scientist is multiplied twice.</summary>
        public double SciencePerMinute
        {
            get { return BaseSciencePerMinute * (1.0 + (ScienceAmplifierPercent + StationedScientistBonusPercent) * 0.01); }
        }

        public double ReputationPerMinute
        {
            get { return BaseReputationPerMinute * (1.0 + ReputationAmplifierPercent * 0.01); }
        }

        internal void RecordProduction(double science, double reputation)
        {
            TotalScienceProduced += science;
            TotalReputationProduced += reputation;
        }

        /// <summary>Validates every saved module field without changing live state.</summary>
        public void ValidateRestore(SaveOrbitalStationData saved, bool milestoneUnlocked)
        {
            const string section = "orbitalStation";
            if (saved == null) { throw new SaveFormatException("Missing " + section + "."); }
            if (saved.Modules == null || saved.Modules.Count != _modules.Length)
            {
                throw new SaveFormatException(section + ".modules must contain every configured module.");
            }
            int underConstruction = 0;
            for (int i = 0; i < _modules.Length; i++)
            {
                SaveStationModuleData record = saved.Modules[i];
                StationModuleState module = _modules[i];
                string p = section + ".modules[" + i + "]";
                if (record == null || !string.Equals(record.ModuleId, module.Config.Id, StringComparison.Ordinal))
                {
                    throw new SaveFormatException(p + ".moduleId does not match the configured order.");
                }
                if (record.Status < (int)OrbitalStationModuleStatus.Locked || record.Status > (int)OrbitalStationModuleStatus.Completed)
                {
                    throw new SaveFormatException(p + ".status is invalid.");
                }
                OrbitalStationModuleStatus status = (OrbitalStationModuleStatus)record.Status;
                bool coreReady = i == 0 ? status == OrbitalStationModuleStatus.Completed : _modules[0].Status == OrbitalStationModuleStatus.Completed;
                if (!milestoneUnlocked && status != OrbitalStationModuleStatus.Locked)
                {
                    throw new SaveFormatException(p + ".status requires the unlock milestone.");
                }
                if (i > 0 && !coreReady && status != OrbitalStationModuleStatus.Locked)
                {
                    throw new SaveFormatException(p + ".status requires a completed core module.");
                }
                long required = module.RequiredLaunches;
                if (record.DeliveredLaunches < 0L || record.DeliveredLaunches > required)
                {
                    throw new SaveFormatException(p + ".deliveredLaunches is out of range.");
                }
                if (double.IsNaN(record.RemainingBuildSeconds) || double.IsInfinity(record.RemainingBuildSeconds) || record.RemainingBuildSeconds < 0.0)
                {
                    throw new SaveFormatException(p + ".remainingBuildSeconds must be finite and non-negative.");
                }
                switch (status)
                {
                    case OrbitalStationModuleStatus.Locked:
                    case OrbitalStationModuleStatus.Available:
                        if (record.DeliveredLaunches != 0L || record.RemainingBuildSeconds != 0.0) { throw new SaveFormatException(p + " has progress without active construction."); }
                        break;
                    case OrbitalStationModuleStatus.UnderConstruction:
                        underConstruction++;
                        if (record.RemainingBuildSeconds < 0.0 || record.RemainingBuildSeconds > module.Config.BuildTimeSec)
                        {
                            throw new SaveFormatException(p + ".remainingBuildSeconds is outside the construction interval.");
                        }
                        break;
                    case OrbitalStationModuleStatus.Completed:
                        if (record.DeliveredLaunches != required || record.RemainingBuildSeconds != 0.0) { throw new SaveFormatException(p + " has incomplete completion counters."); }
                        break;
                }
                _modules[i].Status = status;
            }
            if (underConstruction > 1) { throw new SaveFormatException(section + " has more than one active construction."); }
            if (!IsFiniteNonNegative(saved.TotalScienceProduced) || !IsFiniteNonNegative(saved.TotalReputationProduced))
            {
                throw new SaveFormatException(section + " cumulative production must be finite and non-negative.");
            }
            for (int i = 1; i < _modules.Length; i++)
            {
                if (_modules[i].Status == OrbitalStationModuleStatus.Locked && _modules[0].IsOperational) { _modules[i].Status = OrbitalStationModuleStatus.Available; }
            }
        }

        internal void Restore(SaveOrbitalStationData saved)
        {
            _buildingIndex = -1;
            for (int i = 0; i < _modules.Length; i++)
            {
                SaveStationModuleData record = saved.Modules[i];
                _modules[i].Status = (OrbitalStationModuleStatus)record.Status;
                _modules[i].DeliveredLaunches = record.DeliveredLaunches;
                _modules[i].RemainingBuildSeconds = record.RemainingBuildSeconds;
                if (_modules[i].Status == OrbitalStationModuleStatus.UnderConstruction) { _buildingIndex = i; }
            }
            TotalScienceProduced = saved.TotalScienceProduced;
            TotalReputationProduced = saved.TotalReputationProduced;
        }

        private static bool IsFiniteNonNegative(double value)
        {
            return !double.IsNaN(value) && !double.IsInfinity(value) && value >= 0.0;
        }
    }
}
