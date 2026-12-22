using System;
using System.Collections.Generic;

namespace Starbase.Data.Configuration
{
    /// <summary>One payout checkpoint during an automatic launch.</summary>
    public sealed class LaunchStageConfig
    {
        internal LaunchStageConfig(string id, double offsetSec, double revenueShare)
        {
            Id = id;
            OffsetSec = offsetSec;
            RevenueShare = revenueShare;
        }

        public string Id { get; private set; }
        public double OffsetSec { get; private set; }
        public double RevenueShare { get; private set; }
    }

    /// <summary>Away-production bounds and payout rates, expressed in pipeline economy seconds.</summary>
    public sealed class OfflineEarningsConfig
    {
        internal OfflineEarningsConfig(double minimumOfflineSec, double maximumOfflineSec, double baseIncomeShare, double rewardedMultiplier)
        {
            MinimumOfflineSec = minimumOfflineSec;
            MaximumOfflineSec = maximumOfflineSec;
            BaseIncomeShare = baseIncomeShare;
            RewardedMultiplier = rewardedMultiplier;
        }
        public double MinimumOfflineSec { get; private set; }
        public double MaximumOfflineSec { get; private set; }
        public double BaseIncomeShare { get; private set; }
        public double RewardedMultiplier { get; private set; }
    }

    /// <summary>
    /// Data-driven economy rules used by the pipeline simulation. Balance
    /// coefficients live in pipeline.json; the simulation only applies them.
    /// </summary>
    public sealed class PipelineRules
    {
        internal PipelineRules(
            int schemaVersion,
            double bottleneckThresholdRatio,
            double balancedBonusMultiplier,
            int transferQueueCapacity,
            IReadOnlyList<LaunchStageConfig> launchStages,
            double engineHeightPerLevel,
            double tankHeightPerLevel,
            double aerodynamicsHeightPerLevel,
            double automaticHeightFactor,
            double reliabilityCap,
            double avionicsReliabilityPerLevel,
            double aerodynamicsReliabilityPerLevel,
            double padSafetyReliabilityPerLevel,
            double crewedReliabilityThreshold,
            double initialEngineLevel,
            double initialTankLevel,
            double initialAerodynamicsLevel,
            double initialAvionicsLevel,
            double initialPadSafetyLevel,
            double rocketBuildMultiplier,
            double crewMultiplier,
            double externalBoostMultiplier,
            double salvageValueShare,
            double salvageScience,
            double fairingIncomePerLevel,
            double initialFairingLevel,
            RocketModuleRules rocketModules,
            OfflineEarningsConfig offlineEarnings,
            ManualFlightRules manualFlight,
            PrecisionRecoveryRules precisionRecovery,
            CrewedProgramRules crewedProgram,
            CrewProgramRules crewProgram,
            ContractBoardRules contractBoard, OrbitalStationRules orbitalStation, MonetizationConfig monetization,
            StarportRules starport = null, TestingEconomyConfig testingEconomy = null)
        {
            SchemaVersion = schemaVersion;
            BottleneckThresholdRatio = bottleneckThresholdRatio;
            BalancedBonusMultiplier = balancedBonusMultiplier;
            TransferQueueCapacity = transferQueueCapacity;
            LaunchStages = launchStages;
            EngineHeightPerLevel = engineHeightPerLevel;
            TankHeightPerLevel = tankHeightPerLevel;
            AerodynamicsHeightPerLevel = aerodynamicsHeightPerLevel;
            AutomaticHeightFactor = automaticHeightFactor;
            ReliabilityCap = reliabilityCap;
            AvionicsReliabilityPerLevel = avionicsReliabilityPerLevel;
            AerodynamicsReliabilityPerLevel = aerodynamicsReliabilityPerLevel;
            PadSafetyReliabilityPerLevel = padSafetyReliabilityPerLevel;
            CrewedReliabilityThreshold = crewedReliabilityThreshold;
            InitialEngineLevel = initialEngineLevel;
            InitialTankLevel = initialTankLevel;
            InitialAerodynamicsLevel = initialAerodynamicsLevel;
            InitialAvionicsLevel = initialAvionicsLevel;
            InitialPadSafetyLevel = initialPadSafetyLevel;
            DefaultRocketBuildMultiplier = rocketBuildMultiplier;
            DefaultCrewMultiplier = crewMultiplier;
            DefaultExternalBoostMultiplier = externalBoostMultiplier;
            SalvageValueShare = salvageValueShare;
            SalvageScience = salvageScience;
            FairingIncomePerLevel = fairingIncomePerLevel;
            InitialFairingLevel = initialFairingLevel;
            RocketModules = rocketModules;
            OfflineEarnings = offlineEarnings;
            ManualFlight = manualFlight;
            PrecisionRecovery = precisionRecovery;
            CrewedProgram = crewedProgram;
            CrewProgram = crewProgram;
            ContractBoard = contractBoard;
            OrbitalStation = orbitalStation;
            Monetization = monetization;
            Starport = starport;
            TestingEconomy = testingEconomy ?? TestingEconomyConfig.Disabled;
        }

        public int SchemaVersion { get; private set; }
        public double BottleneckThresholdRatio { get; private set; }
        public double BalancedBonusMultiplier { get; private set; }
        public int TransferQueueCapacity { get; private set; }
        public IReadOnlyList<LaunchStageConfig> LaunchStages { get; private set; }
        public double EngineHeightPerLevel { get; private set; }
        public double TankHeightPerLevel { get; private set; }
        public double AerodynamicsHeightPerLevel { get; private set; }
        public double AutomaticHeightFactor { get; private set; }
        public double ReliabilityCap { get; private set; }
        public double AvionicsReliabilityPerLevel { get; private set; }
        public double AerodynamicsReliabilityPerLevel { get; private set; }
        public double PadSafetyReliabilityPerLevel { get; private set; }
        public double CrewedReliabilityThreshold { get; private set; }
        public double InitialEngineLevel { get; private set; }
        public double InitialTankLevel { get; private set; }
        public double InitialAerodynamicsLevel { get; private set; }
        public double InitialAvionicsLevel { get; private set; }
        public double InitialPadSafetyLevel { get; private set; }
        public double DefaultRocketBuildMultiplier { get; private set; }
        public double DefaultCrewMultiplier { get; private set; }
        public double DefaultExternalBoostMultiplier { get; private set; }
        public double SalvageValueShare { get; private set; }
        public double SalvageScience { get; private set; }
        public double FairingIncomePerLevel { get; private set; }
        public double InitialFairingLevel { get; private set; }
        public RocketModuleRules RocketModules { get; private set; }
        public OfflineEarningsConfig OfflineEarnings { get; private set; }
        public ManualFlightRules ManualFlight { get; private set; }
        public PrecisionRecoveryRules PrecisionRecovery { get; private set; }
        public CrewedProgramRules CrewedProgram { get; private set; }
        public CrewProgramRules CrewProgram { get; private set; }
        public ContractBoardRules ContractBoard { get; private set; }
        public OrbitalStationRules OrbitalStation { get; private set; }
        public MonetizationConfig Monetization { get; private set; }
        public StarportRules Starport { get; private set; }
        public TestingEconomyConfig TestingEconomy { get; private set; }

        internal static PipelineRules FromJson(JsonValue root, int schemaVersion)
        {
            const string Path = "pipeline.json";
            double threshold = ConfigFields.InRange(
                ConfigFields.Double(root, "bottleneckThresholdRatio", Path),
                0.000001, 1.0, Path + ".bottleneckThresholdRatio");
            double bonus = ConfigFields.AtLeast(
                ConfigFields.Double(root, "balancedBonusMultiplier", Path), 1.0,
                Path + ".balancedBonusMultiplier");
            int capacity = ConfigFields.AtLeast(
                ConfigFields.Int(root, "transferQueueCapacity", Path), 1, Path + ".transferQueueCapacity");

            IReadOnlyList<JsonValue> stageNodes = ConfigFields.Array(
                ConfigFields.Required(root, "launchStages", Path), Path + ".launchStages");
            const int RequiredStageCount = 5;
            if (stageNodes.Count != RequiredStageCount)
            {
                ConfigFields.Fail(Path + ".launchStages", "must define exactly five revenue stages");
            }

            var stages = new LaunchStageConfig[stageNodes.Count];
            var stageIds = new HashSet<string>(StringComparer.Ordinal);
            double previousOffset = 0.0;
            double shareSum = 0.0;
            for (int i = 0; i < stageNodes.Count; i++)
            {
                string stagePath = Path + ".launchStages[" + i + "]";
                JsonValue node = ConfigFields.Object(stageNodes[i], stagePath);
                string id = ConfigFields.NonEmpty(ConfigFields.String(node, "id", stagePath), stagePath + ".id");
                if (!stageIds.Add(id))
                {
                    ConfigFields.Fail(stagePath + ".id", "duplicate launch stage id '" + id + "'");
                }

                double offset = ConfigFields.GreaterThan(
                    ConfigFields.Double(node, "offsetSec", stagePath), previousOffset, stagePath + ".offsetSec");
                double share = ConfigFields.InRange(
                    ConfigFields.Double(node, "revenueShare", stagePath), 0.000001, 1.0,
                    stagePath + ".revenueShare");
                stages[i] = new LaunchStageConfig(id, offset, share);
                previousOffset = offset;
                shareSum += share;
            }

            if (Math.Abs(shareSum - 1.0) > 0.000000001)
            {
                ConfigFields.Fail(Path + ".launchStages", "revenueShare values must sum to exactly 1.0");
            }

            JsonValue performance = ConfigFields.Object(
                ConfigFields.Required(root, "rocketPerformance", Path), Path + ".rocketPerformance");
            string perfPath = Path + ".rocketPerformance";
            double engineHeight = ConfigFields.AtLeast(
                ConfigFields.Double(performance, "engineHeightPerLevel", perfPath), 0.0,
                perfPath + ".engineHeightPerLevel");
            double tankHeight = ConfigFields.AtLeast(
                ConfigFields.Double(performance, "tankHeightPerLevel", perfPath), 0.0,
                perfPath + ".tankHeightPerLevel");
            double aeroHeight = ConfigFields.AtLeast(
                ConfigFields.Double(performance, "aerodynamicsHeightPerLevel", perfPath), 0.0,
                perfPath + ".aerodynamicsHeightPerLevel");
            double autoFactor = ConfigFields.InRange(
                ConfigFields.Double(performance, "automaticHeightFactor", perfPath),
                0.000001, 1.0, perfPath + ".automaticHeightFactor");
            double reliabilityCap = ConfigFields.InRange(
                ConfigFields.Double(performance, "reliabilityCap", perfPath),
                0.0, 1.0, perfPath + ".reliabilityCap");
            double avionics = ConfigFields.AtLeast(
                ConfigFields.Double(performance, "avionicsReliabilityPerLevel", perfPath), 0.0,
                perfPath + ".avionicsReliabilityPerLevel");
            double aeroReliability = ConfigFields.AtLeast(
                ConfigFields.Double(performance, "aerodynamicsReliabilityPerLevel", perfPath), 0.0,
                perfPath + ".aerodynamicsReliabilityPerLevel");
            double padSafety = ConfigFields.AtLeast(
                ConfigFields.Double(performance, "padSafetyReliabilityPerLevel", perfPath), 0.0,
                perfPath + ".padSafetyReliabilityPerLevel");
            double fairingIncome = ConfigFields.AtLeast(
                ConfigFields.Double(performance, "fairingIncomePerLevel", perfPath), 0.0,
                perfPath + ".fairingIncomePerLevel");
            double crewThreshold = ConfigFields.InRange(
                ConfigFields.Double(performance, "crewedReliabilityThreshold", perfPath),
                0.0, 1.0, perfPath + ".crewedReliabilityThreshold");

            JsonValue initial = ConfigFields.Object(
                ConfigFields.Required(root, "initialLevels", Path), Path + ".initialLevels");
            string initPath = Path + ".initialLevels";
            double initialEngine = ConfigFields.AtLeast(
                ConfigFields.Double(initial, "engine", initPath), 0.0, initPath + ".engine");
            double initialTank = ConfigFields.AtLeast(
                ConfigFields.Double(initial, "tank", initPath), 0.0, initPath + ".tank");
            double initialAero = ConfigFields.AtLeast(
                ConfigFields.Double(initial, "aerodynamics", initPath), 0.0, initPath + ".aerodynamics");
            double initialAvionics = ConfigFields.AtLeast(
                ConfigFields.Double(initial, "avionics", initPath), 0.0, initPath + ".avionics");
            double initialFairing = ConfigFields.AtLeast(
                ConfigFields.Double(initial, "fairing", initPath), 0.0, initPath + ".fairing");
            double initialPadSafety = ConfigFields.AtLeast(
                ConfigFields.Double(initial, "padSafety", initPath), 0.0, initPath + ".padSafety");

            JsonValue defaults = ConfigFields.Object(
                ConfigFields.Required(root, "revenueDefaults", Path), Path + ".revenueDefaults");
            string defaultsPath = Path + ".revenueDefaults";
            double buildMultiplier = ConfigFields.GreaterThan(
                ConfigFields.Double(defaults, "rocketBuildMultiplier", defaultsPath), 0.0,
                defaultsPath + ".rocketBuildMultiplier");
            double crewMultiplier = ConfigFields.GreaterThan(
                ConfigFields.Double(defaults, "crewMultiplier", defaultsPath), 0.0,
                defaultsPath + ".crewMultiplier");
            double boostMultiplier = ConfigFields.GreaterThan(
                ConfigFields.Double(defaults, "externalBoostMultiplier", defaultsPath), 0.0,
                defaultsPath + ".externalBoostMultiplier");

            JsonValue recovery = ConfigFields.Object(
                ConfigFields.Required(root, "recovery", Path), Path + ".recovery");
            string recoveryPath = Path + ".recovery";
            double salvageShare = ConfigFields.InRange(
                ConfigFields.Double(recovery, "salvageValueShare", recoveryPath),
                0.0, 1.0, recoveryPath + ".salvageValueShare");
            double salvageScience = ConfigFields.AtLeast(
                ConfigFields.Double(recovery, "salvageScience", recoveryPath), 0.0,
                recoveryPath + ".salvageScience");
            JsonValue modules = ConfigFields.Object(
                ConfigFields.Required(root, "rocketModules", Path), Path + ".rocketModules");
            RocketModuleRules rocketModules = RocketModuleRules.FromJson(
                modules, initialEngine, initialTank, initialFairing, initialAero, initialAvionics);
            JsonValue offline = ConfigFields.Object(ConfigFields.Required(root, "offlineEarnings", Path), Path + ".offlineEarnings");
            string offlinePath = Path + ".offlineEarnings";
            double minimumOffline = ConfigFields.GreaterThan(
                ConfigFields.Double(offline, "minimumOfflineSec", offlinePath), 0.0, offlinePath + ".minimumOfflineSec");
            double maximumOffline = ConfigFields.GreaterThan(
                ConfigFields.Double(offline, "maximumOfflineSec", offlinePath), minimumOffline, offlinePath + ".maximumOfflineSec");
            double baseShare = ConfigFields.InRange(
                ConfigFields.Double(offline, "baseIncomeShare", offlinePath), 0.000001, 1.0, offlinePath + ".baseIncomeShare");
            double rewardedMultiplier = ConfigFields.AtLeast(
                ConfigFields.Double(offline, "rewardedMultiplier", offlinePath), 1.0, offlinePath + ".rewardedMultiplier");
            if (rewardedMultiplier > 10.0) { ConfigFields.Fail(offlinePath + ".rewardedMultiplier", "must not exceed 10.0"); }
            var offlineEarnings = new OfflineEarningsConfig(minimumOffline, maximumOffline, baseShare, rewardedMultiplier);
            ManualFlightRules manualFlight = ManualFlightRules.FromJson(
                ConfigFields.Object(ConfigFields.Required(root, "manualFlight", Path), Path + ".manualFlight"));
            PrecisionRecoveryRules precisionRecovery = PrecisionRecoveryRules.FromJson(
                ConfigFields.Object(ConfigFields.Required(root, "precisionRecovery", Path), Path + ".precisionRecovery"));
            CrewedProgramRules crewedProgram = CrewedProgramRules.FromJson(
                ConfigFields.Required(root, "crewedProgram", Path), crewThreshold, reliabilityCap);
            CrewProgramRules crewProgram = new CrewProgramRules(ConfigFields.Required(root, "crewProgram", Path));
            ContractBoardRules contractBoard = new ContractBoardRules(ConfigFields.Required(root, "contractBoard", Path));
            OrbitalStationRules orbitalStation = new OrbitalStationRules(ConfigFields.Required(root, "orbitalStation", Path));
            MonetizationConfig monetization = MonetizationConfig.FromJson(
                ConfigFields.Object(ConfigFields.Required(root, "monetization", Path), Path + ".monetization"));
            StarportRules starport = StarportRules.FromJson(
                ConfigFields.Object(ConfigFields.Required(root, "starport", Path), Path + ".starport"), Path + ".starport");
            TestingEconomyConfig testingEconomy = TestingEconomyConfig.FromJson(
                ConfigFields.Object(ConfigFields.Required(root, "testingEconomy", Path), Path + ".testingEconomy"), Path + ".testingEconomy");

            return new PipelineRules(schemaVersion, threshold, bonus, capacity, Array.AsReadOnly(stages),
                engineHeight, tankHeight, aeroHeight, autoFactor, reliabilityCap, avionics, aeroReliability,
                padSafety, crewThreshold, initialEngine, initialTank, initialAero, initialAvionics,
                initialPadSafety, buildMultiplier, crewMultiplier, boostMultiplier, salvageShare,
                salvageScience, fairingIncome, initialFairing, rocketModules, offlineEarnings, manualFlight, precisionRecovery,
                crewedProgram, crewProgram, contractBoard, orbitalStation, monetization, starport, testingEconomy);
        }
    }
}
