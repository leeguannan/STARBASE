using System;
using System.Collections.Generic;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Simulation.Pipeline;

namespace Starbase.Simulation.Crew
{
    /// <summary>One persistently mutable crew member. Recruited officers start at level one.</summary>
    public sealed class AstronautRecord
    {
        internal AstronautRecord(AstronautConfig config)
        {
            Config = config;
        }

        public AstronautConfig Config { get; private set; }
        public string Id { get { return Config.Id; } }
        public AstronautRole Role { get { return Config.Role; } }
        public bool IsRecruited { get; internal set; }
        public bool IsAssigned { get; internal set; }
        public bool IsStationed { get; internal set; }
        public int Level { get; internal set; }
        public int MaxLevel { get { return Config.MaxLevel; } }
        public double OverloadTolerance { get { return Config.BaseOverloadTolerance + Config.OverloadTolerancePerLevel * Math.Max(0, Level - 1); } }
        public double ControlPrecision { get { return Config.BaseControlPrecision + Config.ControlPrecisionPerLevel * Math.Max(0, Level - 1); } }
        public double ScienceBonusPercent { get { return Config.BaseScienceBonusPercent + Config.ScienceBonusPerLevelPercent * Math.Max(0, Level - 1); } }
        public BigDouble TrainingFundsCost
        {
            get { return Config.BaseTrainingCostFunds * BigDouble.Pow(Config.TrainingCostGrowthRate, Math.Max(0, Level - 1)); }
        }
        public double TrainingScienceCost
        {
            get { return Config.BaseTrainingScienceCost * Math.Pow(Config.TrainingScienceCostGrowthRate, Math.Max(0, Level - 1)); }
        }
    }

    public enum AstronautActionResult
    {
        Success = 0,
        UnknownAstronaut = 1,
        AlreadyRecruited = 2,
        NotRecruited = 3,
        Locked = 4,
        HumanRatingRequired = 5,
        InsufficientCash = 6,
        InsufficientScience = 7,
        MaxLevel = 8,
        AlreadyAssigned = 9,
        NotAssigned = 10,
        AssignmentSlotsFull = 11,
        AlreadyStationed = 12,
        NotStationed = 13,
        StationSlotsFull = 14,
        StationLocked = 15
    }

    public sealed class ContractClaimReceipt
    {
        internal ContractClaimReceipt(string offerId, string contractId, BigDouble cash, double reputation, double science)
        {
            OfferId = offerId; ContractId = contractId; Cash = cash; Reputation = reputation; Science = science;
        }
        public string OfferId { get; private set; }
        public string ContractId { get; private set; }
        public BigDouble Cash { get; private set; }
        public double Reputation { get; private set; }
        public double Science { get; private set; }
    }

    /// <summary>Pure C# roster and passive bonus projection. PipelineOrchestrator owns all debits.</summary>
    public sealed class AstronautRoster
    {
        private readonly AstronautRecord[] _records;
        private readonly CrewProgramRules _rules;
        private double _commanderReliability;
        private double _commanderRevenue;
        private double _manualTolerance;
        private double _manualReward;
        private double _recoveryTolerance;
        private double _recoveryReward;
        private double _engineerSpeed;
        private double _scienceMultiplier = 1.0;

        public AstronautRoster(AstronautTable table, CrewProgramRules rules)
        {
            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
            if (table == null) { _records = new AstronautRecord[0]; }
            else
            {
                _records = new AstronautRecord[table.Astronauts.Count];
                for (int i = 0; i < _records.Length; i++) { _records[i] = new AstronautRecord(table.Astronauts[i]); }
            }
            Recalculate();
        }

        public IReadOnlyList<AstronautRecord> Records { get { return _records; } }
        public int MaxAssignedSlots { get { return _rules.MaxAssignedSlots; } }
        public int AssignedCount { get; private set; }
        public int RecruitedCount { get; private set; }
        public int StationedCount { get; private set; }
        public int StationedScientistCount { get; private set; }
        public double CommanderReliabilityBonus { get { return _commanderReliability; } }
        public double CommanderCrewedRevenueMultiplier { get { return 1.0 + _commanderRevenue; } }
        public double FlightManualToleranceMultiplier { get { return 1.0 + _manualTolerance; } }
        public double FlightManualRewardMultiplier { get { return 1.0 + _manualReward; } }
        public double FlightRecoveryToleranceMultiplier { get { return 1.0 + _recoveryTolerance; } }
        public double FlightRecoveryRewardMultiplier { get { return 1.0 + _recoveryReward; } }
        public double EngineerCycleSpeedMultiplier { get { return 1.0 + _engineerSpeed; } }
        public double ScienceRewardMultiplier { get { return _scienceMultiplier; } }

        public AstronautRecord Find(string id)
        {
            if (string.IsNullOrEmpty(id)) { return null; }
            for (int i = 0; i < _records.Length; i++) { if (_records[i].Id == id) { return _records[i]; } }
            return null;
        }

        internal void Recruit(AstronautRecord record)
        {
            if (record == null || record.IsRecruited) { throw new InvalidOperationException("Astronaut cannot be recruited."); }
            record.IsRecruited = true; record.Level = 1; record.IsAssigned = false; record.IsStationed = false; Recalculate();
        }

        internal void Train(AstronautRecord record)
        {
            if (record == null || !record.IsRecruited || record.Level >= record.MaxLevel)
            { throw new InvalidOperationException("Astronaut cannot be trained."); }
            record.Level++; Recalculate();
        }

        internal void Assign(AstronautRecord record, bool assigned)
        {
            if (record == null || !record.IsRecruited) { throw new InvalidOperationException("Astronaut is not recruited."); }
            if (record.IsAssigned == assigned) { return; }
            if (assigned && AssignedCount >= _rules.MaxAssignedSlots) { throw new InvalidOperationException("Assignment slots are full."); }
            record.IsAssigned = assigned; Recalculate();
        }

        /// <summary>Station duty is exclusive with a ground post; callers validate station capacity.</summary>
        internal void Station(AstronautRecord record, bool stationed)
        {
            if (record == null || !record.IsRecruited) { throw new InvalidOperationException("Astronaut is not recruited."); }
            if (record.IsStationed == stationed) { return; }
            if (stationed && record.IsAssigned) { throw new InvalidOperationException("Astronaut already holds a ground post."); }
            record.IsStationed = stationed; Recalculate();
        }

        private void Recalculate()
        {
            AssignedCount = 0; RecruitedCount = 0; StationedCount = 0; StationedScientistCount = 0;
            _commanderReliability = _commanderRevenue = _manualTolerance = _manualReward = 0.0;
            _recoveryTolerance = _recoveryReward = _engineerSpeed = 0.0;
            double sciencePercent = 0.0;
            for (int i = 0; i < _records.Length; i++)
            {
                AstronautRecord r = _records[i]; if (!r.IsRecruited) { continue; }
                RecruitedCount++;
                if (r.IsStationed) { StationedCount++; if (r.Role == AstronautRole.PayloadScientist) { StationedScientistCount++; } continue; }
                if (!r.IsAssigned) { continue; }
                AssignedCount++;
                // Mission research output is the Payload Scientist's station duty; line officers do not replace that post.
                if (r.Role == AstronautRole.PayloadScientist) { sciencePercent += r.ScienceBonusPercent; }
                int steps = Math.Max(1, r.Level);
                switch (r.Role)
                {
                    case AstronautRole.Commander:
                        _commanderReliability = Math.Min(_rules.MaxCommanderReliabilityBonus, steps * _rules.CommanderReliabilityBonusPerLevel);
                        _commanderRevenue = Math.Min(_rules.MaxCommanderCrewedRevenueBonus, steps * _rules.CommanderCrewedRevenueBonusPerLevel); break;
                    case AstronautRole.FlightSpecialist:
                        _manualTolerance = Math.Min(_rules.MaxFlightManualToleranceBonus, steps * _rules.FlightManualToleranceBonusPerLevel);
                        _manualReward = Math.Min(_rules.MaxFlightManualRewardBonus, steps * _rules.FlightManualRewardBonusPerLevel);
                        _recoveryTolerance = Math.Min(_rules.MaxFlightRecoveryToleranceBonus, steps * _rules.FlightRecoveryToleranceBonusPerLevel);
                        _recoveryReward = Math.Min(_rules.MaxFlightRecoveryRewardBonus, steps * _rules.FlightRecoveryRewardBonusPerLevel); break;
                    case AstronautRole.SpaceEngineer:
                        _engineerSpeed = Math.Min(_rules.MaxEngineerCycleSpeedBonus, steps * _rules.EngineerCycleSpeedBonusPerLevel); break;
                }
            }
            _scienceMultiplier = 1.0 + sciencePercent / 100.0;
        }

        internal void RestoreEntry(string id, int level, bool assigned)
        {
            AstronautRecord r = Find(id);
            if (r == null || level < 1 || level > r.MaxLevel)
            { throw new ArgumentOutOfRangeException(nameof(id), "Invalid saved astronaut state."); }
            r.IsRecruited = true; r.Level = level; r.IsAssigned = assigned; r.IsStationed = false;
        }

        internal void ResetForRestore()
        {
            for (int i = 0; i < _records.Length; i++)
            { _records[i].IsRecruited = false; _records[i].IsAssigned = false; _records[i].Level = 0; }
        }

        internal void RestoreStation(string id)
        {
            AstronautRecord r = Find(id);
            if (r == null || !r.IsRecruited || r.IsAssigned || r.IsStationed)
            { throw new ArgumentOutOfRangeException(nameof(id), "Invalid saved station duty."); }
            r.IsStationed = true;
        }

        internal void EndRestore() { Recalculate(); }
    }
}
