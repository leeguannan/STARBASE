using System.Collections.Generic;

namespace Starbase.Data.Persistence
{
    /// <summary>Hard bounds used by the save codec so a tampered clock or invite string is rejected atomically.</summary>
    public static class SaveMonetizationLimits
    {
        public const double MaximumOverclockSec = 86400.0;
        public const int MaximumInviteSourceLength = 128;
    }

    /// <summary>
    /// Versioned, lossless progression snapshot. Money is stored as the two
    /// canonical BigDouble fields so reload never re-rounds large balances.
    /// Runtime queues, flights and popup effects are deliberately transient.
    /// </summary>
    public sealed class SaveData
    {
        public int SchemaVersion { get; set; } = 7;
        public long LastSavedUnixSec { get; set; }
        public int ActiveRocketTier { get; set; } = 1;
        public SaveEconomyData Economy { get; set; } = new SaveEconomyData();
        public SaveFacilityData Vab { get; set; } = new SaveFacilityData();
        public SaveFacilityData Launch { get; set; } = new SaveFacilityData();
        public SaveFacilityData Recovery { get; set; } = new SaveFacilityData();
        public SaveRocketModulesData Modules { get; set; } = new SaveRocketModulesData();
        public SaveMilestoneData Milestones { get; set; } = new SaveMilestoneData();
        public SaveOfflineLedgerData Offline { get; set; } = new SaveOfflineLedgerData();
        public SavePrecisionRecoveryData PrecisionRecovery { get; set; } = new SavePrecisionRecoveryData();
        public SaveCrewedProgramData CrewedProgram { get; set; } = new SaveCrewedProgramData();
        public List<SaveAstronautRecordData> CrewRoster { get; set; } = new List<SaveAstronautRecordData>();
        public SaveContractBoardData ContractBoard { get; set; } = new SaveContractBoardData();
        public SaveOrbitalStationData OrbitalStation { get; set; } = new SaveOrbitalStationData();
        public SaveMonetizationData Monetization { get; set; } = new SaveMonetizationData();
        public SaveStarportData Starport { get; set; } = new SaveStarportData();
    }

    public sealed class SaveEconomyData
    {
        public double CashMantissa { get; set; }
        public long CashExponent { get; set; }
        public double Science { get; set; }
        public double MilestoneMultiplier { get; set; } = 1.0;
    }

    public sealed class SaveFacilityData
    {
        public int SpeedLevel { get; set; }
        public int BenefitLevel { get; set; }
        public int Slots { get; set; }
    }

    public sealed class SaveRocketModulesData
    {
        public double Engine { get; set; }
        public double Tank { get; set; }
        public double Fairing { get; set; }
        public double Aerodynamics { get; set; }
        public double Avionics { get; set; }
    }

    public sealed class SaveMilestoneData
    {
        public double MaxAltitudeReachedKm { get; set; }
        public List<string> UnlockedMilestoneIds { get; set; } = new List<string>();
    }

    public sealed class SaveOfflineLedgerData
    {
        public long NextOfferSequence { get; set; } = 1;
        public string LastClaimedOfferId { get; set; } = "";
        public SaveOfflineOfferData Pending { get; set; }
    }

    public sealed class SaveOfflineOfferData
    {
        public string OfferId { get; set; } = "";
        public double AccruedSeconds { get; set; }
        public double BaseCashMantissa { get; set; }
        public long BaseCashExponent { get; set; }
        public double RewardMultiplier { get; set; }
        public double BaseScience { get; set; }
        public double BaseReputation { get; set; }
    }

    /// <summary>Persistent recovery energy and streak. Version-1 saves migrate to all zeroes.</summary>
    public sealed class SavePrecisionRecoveryData
    {
        public int StoredCharges { get; set; }
        public int LaunchProgress { get; set; }
        public int ComboCount { get; set; }
    }

    /// <summary>Version-3 human-rating purchases and flight record. Older saves receive no retroactive unlocks.</summary>
    public sealed class SaveCrewedProgramData
    {
        public bool HasCrewPod { get; set; }
        public bool HasEscapeTower { get; set; }
        public bool CrewedModeEnabled { get; set; }
        public long CrewedLaunches { get; set; }
        public long CrewedSuccesses { get; set; }
        public long EscapeSuccesses { get; set; }
        public double Reputation { get; set; }
    }

    public sealed class SaveAstronautRecordData
    {
        public string Id { get; set; } = "";
        public int Level { get; set; }
        public bool Assigned { get; set; }
    }

    /// <summary>Version-4 active offers including completed-but-unclaimed rewards and refresh cooldown.</summary>
    public sealed class SaveContractBoardData
    {
        public long NextOfferSerial { get; set; } = 1;
        public long ClaimedCount { get; set; }
        public long ExpiredCount { get; set; }
        public long AdRefreshCount { get; set; }
        public double AdCooldownRemainingSec { get; set; }
        public List<SaveActiveContractData> Offers { get; set; } = new List<SaveActiveContractData>();
    }

    public sealed class SaveActiveContractData
    {
        public string ContractId { get; set; } = "";
        public long OfferId { get; set; }
        public int Progress { get; set; }
        public double RemainingSeconds { get; set; }
        public bool Completed { get; set; }
    }

    /// <summary>Version-5 orbital construction, berth assignments and lifetime station output.</summary>
    public sealed class SaveOrbitalStationData
    {
        public List<SaveStationModuleData> Modules { get; set; } = new List<SaveStationModuleData>();
        public List<string> StationedAstronautIds { get; set; } = new List<string>();
        public double TotalScienceProduced { get; set; }
        public double TotalReputationProduced { get; set; }
    }

    public sealed class SaveStationModuleData
    {
        public string ModuleId { get; set; } = "";
        public int Status { get; set; }
        public long DeliveredLaunches { get; set; }
        public double RemainingBuildSeconds { get; set; }
    }

    /// <summary>Version-6 voluntary monetization state: overclock clock, haptics and lifetime counters.</summary>
    public sealed class SaveMonetizationData
    {
        public double OverclockRemainingSec { get; set; }
        public bool HapticsEnabled { get; set; } = true;
        public bool BgmEnabled { get; set; } = true;
        public bool SfxEnabled { get; set; } = true;
        public long RewardedCompleted { get; set; }
        public long RewardedDeclined { get; set; }
        public long SharesCount { get; set; }
        public string InviteSource { get; set; } = "";
    }

    /// <summary>Version-7 progressive starport: ordered built ids and monotonic visual upgrade tiers.</summary>
    public sealed class SaveStarportData
    {
        public List<string> BuiltFacilityIds { get; set; } = new List<string> { "launch_pad" };
        public List<int> UpgradeTiers { get; set; } = new List<int> { 0 };
    }
}
