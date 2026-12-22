using System;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using Starbase.Data;
using Starbase.Data.Configuration;

namespace Starbase.Tests.EditMode
{
    [TestFixture]
    public sealed class ConfigSchemaTests
    {
        private static readonly string ConfigDirectory = FindConfigDirectory();
        private static readonly string RocketsJson = ReadConfig("rockets.json");
        private static readonly string FacilitiesJson = ReadConfig("facilities.json");
        private static readonly string MilestonesJson = ReadConfig("milestones.json");
        private static readonly string ContractsJson = ReadConfig("contracts.json");
        private static readonly string AstronautsJson = ReadConfig("astronauts.json");

        private const string MinimalRocketWithoutVersionOrTier =
            "{\"tiers\":[{\"id\":\"tier_7_custom\",\"name\":\"Test\",\"unlockMilestoneId\":\"ms_start\"," +
            "\"unlockScienceCost\":0,\"baseValue\":100,\"baseAltitudeKm\":35,\"baseReliability\":0.72," +
            "\"supportsRecovery\":false,\"supportsCrew\":false,\"defaultBuildTimeSec\":8,\"defaultLaunchTimeSec\":10}]}";

        private static string FindConfigDirectory()
        {
            var directory = new DirectoryInfo(TestContext.CurrentContext.TestDirectory);
            while (directory != null)
            {
                string candidate = Path.Combine(directory.FullName, "Assets", "_Project", "Configs");
                if (File.Exists(Path.Combine(candidate, "rockets.json")))
                {
                    return candidate;
                }

                directory = directory.Parent;
            }

            throw new DirectoryNotFoundException("Assets/_Project/Configs was not found above " +
                TestContext.CurrentContext.TestDirectory + ".");
        }

        private static string ReadConfig(string fileName)
        {
            return File.ReadAllText(Path.Combine(ConfigDirectory, fileName));
        }

        private static string ReplaceOnce(string source, string oldValue, string newValue)
        {
            int index = source.IndexOf(oldValue, StringComparison.Ordinal);
            Assert.That(index, Is.GreaterThanOrEqualTo(0), "Fixture no longer contains: " + oldValue);
            return source.Substring(0, index) + newValue + source.Substring(index + oldValue.Length);
        }

        private static T Throws<T>(Action code) where T : Exception
        {
            return Assert.Throws<T>((TestDelegate)(() => { code(); }));
        }

        private static ConfigException Rejects(Action load, string expectedPath)
        {
            ConfigException exception = Throws<ConfigException>(load);
            Assert.That(exception.Message, Does.Contain(expectedPath));
            return exception;
        }

        [Test]
        public void Rockets_AllFiveTiers_MatchDesignTable()
        {
            RocketTable table = ConfigLoader.LoadRockets(RocketsJson);
            string[] ids =
            {
                "tier_1_sounding", "tier_2_falcon", "tier_3_heavy", "tier_4_starship", "tier_5_deep_space_ark"
            };
            string[] names =
            {
                "探空者 Mk-I", "猎隼 IX", "重型猎隼 Heavy", "星港重箭 Starship", "载人深空方舟 DeepSpace Ark"
            };
            string[] unlocks = { "ms_start", "ms_karman", "ms_geo", "ms_lunar", "ms_mars_transfer" };
            long[] scienceCosts = { 0, 50, 500, 3000, 8000 };
            long[] values = { 100, 1200, 18000, 350000, 8000000 };
            double[] altitudes = { 35, 160, 650, 12000, 180000 };
            double[] reliability = { 0.72, 0.78, 0.82, 0.85, 0.88 };
            double[] build = { 8, 12, 18, 26, 36 };
            double[] launch = { 10, 12, 16, 22, 28 };
            bool[][] programs =
            {
                new[] { false, false }, new[] { true, true }, new[] { true, true },
                new[] { true, true }, new[] { true, true }
            };

            Assert.That(table, Is.Not.Null);
            Assert.That(table.SchemaVersion, Is.EqualTo(1));
            Assert.That(table.Tiers.Count, Is.EqualTo(5));
            Assert.That(ConfigLoader.CurrentSchemaVersion, Is.EqualTo(1));
            for (int i = 0; i < ids.Length; i++)
            {
                RocketConfig r = table.Tiers[i];
                Assert.That(r.Tier, Is.EqualTo(i + 1));
                Assert.That(r.Id, Is.EqualTo(ids[i]));
                Assert.That(r.Name, Is.EqualTo(names[i]));
                Assert.That(r.UnlockMilestoneId, Is.EqualTo(unlocks[i]));
                Assert.That(r.UnlockScienceCost, Is.EqualTo(scienceCosts[i]));
                Assert.That(r.BaseValue, Is.EqualTo(values[i]));
                Assert.That(r.BaseAltitudeKm, Is.EqualTo(altitudes[i]));
                Assert.That(r.BaseReliability, Is.EqualTo(reliability[i]));
                Assert.That(r.SupportsRecovery, Is.EqualTo(programs[i][0]));
                Assert.That(r.SupportsCrew, Is.EqualTo(programs[i][1]));
                Assert.That(r.DefaultBuildTimeSec, Is.EqualTo(build[i]));
                Assert.That(r.DefaultLaunchTimeSec, Is.EqualTo(launch[i]));
            }
        }

        [Test]
        public void Facilities_AllThreeTypes_MatchCurvesSlotsAndCaps()
        {
            FacilityTable table = ConfigLoader.LoadFacilities(FacilitiesJson);
            Assert.That(table.SchemaVersion, Is.EqualTo(1));
            Assert.That(table.Facilities.Count, Is.EqualTo(3));

            FacilityConfig vab = table.Facilities[0];
            Assert.That(vab.Id, Is.EqualTo("vab"));
            Assert.That(vab.Name, Is.EqualTo("总装建造厂"));
            Assert.That(vab.FacilityType, Is.EqualTo(FacilityType.Vab));
            Assert.That(vab.UnlockMilestoneId, Is.EqualTo("ms_start"));
            Assert.That(vab.InitialLevel, Is.EqualTo(1));
            Assert.That(vab.MaxLevel, Is.EqualTo(100));
            Assert.That(vab.InitialSlots, Is.EqualTo(1));
            Assert.That(vab.Speed.BaseCycleTimeSec, Is.EqualTo(8.0));
            Assert.That(vab.Speed.MinimumCycleTimeSec, Is.EqualTo(1.2));
            Assert.That(vab.Speed.ReductionPerLevel, Is.EqualTo(0.18));
            Assert.That(vab.Speed.BaseUpgradeCost, Is.EqualTo(150));
            Assert.That(vab.Speed.UpgradeCostGrowthRate, Is.EqualTo(1.18));
            Assert.That(vab.Benefit.BenefitType, Is.EqualTo(FacilityBenefitType.Additive));
            Assert.That(vab.Benefit.BaseValue, Is.EqualTo(1.0));
            Assert.That(vab.Benefit.PerLevel, Is.EqualTo(0.15));
            Assert.That(vab.Benefit.Cap, Is.Null);
            Assert.That(vab.Benefit.BaseUpgradeCost, Is.EqualTo(300));
            Assert.That(vab.Benefit.UpgradeCostGrowthRate, Is.EqualTo(1.28));
            Assert.That(vab.SlotUpgrades.Count, Is.EqualTo(2));
            Assert.That(vab.SlotUpgrades[0].AddedSlots, Is.EqualTo(1));
            Assert.That(vab.SlotUpgrades[0].RequiredFacilityLevel, Is.EqualTo(5));
            Assert.That(vab.SlotUpgrades[0].Cost, Is.EqualTo(2500));
            Assert.That(vab.SlotUpgrades[1].RequiredFacilityLevel, Is.EqualTo(12));
            Assert.That(vab.SlotUpgrades[1].Cost, Is.EqualTo(18000));
            Assert.That(vab.MaxSlots, Is.EqualTo(3));

            FacilityConfig launch = table.Facilities[1];
            Assert.That(launch.FacilityType, Is.EqualTo(FacilityType.LaunchComplex));
            Assert.That(launch.UnlockMilestoneId, Is.EqualTo("ms_start"));
            Assert.That(launch.Speed.BaseCycleTimeSec, Is.EqualTo(10.0));
            Assert.That(launch.Speed.MinimumCycleTimeSec, Is.EqualTo(1.5));
            Assert.That(launch.Benefit.BenefitType, Is.EqualTo(FacilityBenefitType.Multiplicative));
            Assert.That(launch.Benefit.PerLevel, Is.EqualTo(1.22));
            Assert.That(launch.Benefit.Cap, Is.Null);
            Assert.That(launch.Benefit.BaseUpgradeCost, Is.EqualTo(500));
            Assert.That(launch.SlotUpgrades[0].RequiredFacilityLevel, Is.EqualTo(8));
            Assert.That(launch.SlotUpgrades[0].Cost, Is.EqualTo(12000));
            Assert.That(launch.MaxSlots, Is.EqualTo(2));

            FacilityConfig recovery = table.Facilities[2];
            Assert.That(recovery.Id, Is.EqualTo("recovery_facility"));
            Assert.That(recovery.Name, Is.EqualTo("回收整备厂"));
            Assert.That(recovery.FacilityType, Is.EqualTo(FacilityType.RecoveryFacility));
            Assert.That(recovery.UnlockMilestoneId, Is.EqualTo("ms_karman"));
            Assert.That(recovery.Speed.BaseCycleTimeSec, Is.EqualTo(12.0));
            Assert.That(recovery.Benefit.BenefitType, Is.EqualTo(FacilityBenefitType.Additive));
            Assert.That(recovery.Benefit.BaseValue, Is.EqualTo(0.30));
            Assert.That(recovery.Benefit.PerLevel, Is.EqualTo(0.03));
            Assert.That(recovery.Benefit.Cap, Is.EqualTo(0.90));
            Assert.That(recovery.Benefit.BaseUpgradeCost, Is.EqualTo(400));
            Assert.That(recovery.SlotUpgrades[0].RequiredFacilityLevel, Is.EqualTo(10));
            Assert.That(recovery.SlotUpgrades[0].Cost, Is.EqualTo(30000));
            Assert.That(recovery.MaxSlots, Is.EqualTo(2));
        }

        [Test]
        public void Milestones_SevenAltitudesAndDeepSpace_MatchRewardsAndFeatures()
        {
            MilestoneTable table = ConfigLoader.LoadMilestones(MilestonesJson);
            string[] ids =
            {
                "ms_stratosphere", "ms_karman", "ms_leo", "ms_station", "ms_geo", "ms_lunar", "ms_mars_transfer"
            };
            string[] names =
            {
                "平流层突破", "卡门线", "近地轨道 LEO", "轨道空间站", "地球同步轨道 GEO",
                "地月转移 / 绕月", "火星转移轨道"
            };
            double?[] altitudes = { 50, 100, 400, 420, 35786, 384400, 55000000 };
            double[] multipliers = { 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 5.0 };
            double[] science = { 30, 80, 200, 500, 1000, 2800, 10000 };
            string[] features =
            {
                "MANUAL_FLIGHT_REWARD_BOOST", "RECOVERY_FACILITY", "CREWED_PROGRAM_AND_CONTRACTS",
                "CREWED_PROGRAM_AND_STATION", "HEAVY_ROCKET_AND_LAND_RECOVERY", "STARSHIP_AND_LUNAR_PROGRAM",
                "DEEP_SPACE_ARK_AND_PRESTIGE"
            };

            Assert.That(table.SchemaVersion, Is.EqualTo(1));
            Assert.That(table.Milestones.Count, Is.EqualTo(7));
            for (int i = 0; i < ids.Length; i++)
            {
                MilestoneConfig m = table.Milestones[i];
                Assert.That(m.Id, Is.EqualTo(ids[i]));
                Assert.That(m.Name, Is.EqualTo(names[i]));
                Assert.That(m.TargetType, Is.EqualTo(i == 6 ? MilestoneTargetType.DeepSpace : MilestoneTargetType.Altitude));
                Assert.That(m.TargetAltitudeKm, Is.EqualTo(altitudes[i]));
                Assert.That(m.PermanentIncomeMultiplier, Is.EqualTo(multipliers[i]));
                Assert.That(m.ScienceReward, Is.EqualTo(science[i]));
                Assert.That(m.UnlockFeature, Is.EqualTo(features[i]));
            }
        }

        [Test]
        public void Contracts_FourMissionTemplates_MatchWindowsRequirementsAndRewards()
        {
            ContractTable table = ConfigLoader.LoadContracts(ContractsJson);
            string[] ids =
            {
                "contract_leo_constellation", "contract_station_resupply", "contract_space_tourism",
                "contract_deep_space_probe"
            };
            string[] names =
            {
                "低轨通信星座组网", "空间站货运补给", "商业太空旅游", "深空探测器窗口发射"
            };
            ContractCategory[] categories =
            {
                ContractCategory.SatelliteConstellation, ContractCategory.StationResupply,
                ContractCategory.SpaceTourism, ContractCategory.DeepSpaceProbe
            };
            string[] unlocks = { "ms_leo", "ms_leo", "ms_station", "ms_lunar" };
            int[] tiers = { 2, 3, 2, 4 };
            bool[] human = { false, false, true, false };
            bool[] crew = { false, false, true, false };
            double[] payload = { 0, 15, 0, 2 };
            int[] launches = { 10, 1, 1, 1 };
            double[] windows = { 180, 300, 600, 120 };
            string[] funds = { "$25.00K", "$180.00K", "$600.00K", "$1.50M" };
            double[] reputation = { 50, 120, 300, 200 };
            double[] science = { 25, 80, 50, 1200 };

            Assert.That(table.SchemaVersion, Is.EqualTo(1));
            Assert.That(table.Contracts.Count, Is.EqualTo(7));
            for (int i = 0; i < ids.Length; i++)
            {
                ContractConfig c = table.Contracts[i];
                Assert.That(c.Id, Is.EqualTo(ids[i]));
                Assert.That(c.Name, Is.EqualTo(names[i]));
                Assert.That(c.Description, Is.Not.Empty);
                Assert.That(c.Category, Is.EqualTo(categories[i]));
                Assert.That(c.UnlockMilestoneId, Is.EqualTo(unlocks[i]));
                Assert.That(c.RequiredRocketTier, Is.EqualTo(tiers[i]));
                Assert.That(c.RequiresHumanRating, Is.EqualTo(human[i]));
                Assert.That(c.RequiresCrew, Is.EqualTo(crew[i]));
                Assert.That(c.RequiredPayloadTons, Is.EqualTo(payload[i]));
                Assert.That(c.RequiredLaunchCount, Is.EqualTo(launches[i]));
                Assert.That(c.TimeLimitSec, Is.EqualTo(windows[i]));
                Assert.That(c.RewardFunds.Format(), Is.EqualTo(funds[i]));
                Assert.That(c.RewardReputation, Is.EqualTo(reputation[i]));
                Assert.That(c.RewardScience, Is.EqualTo(science[i]));
            }
            for (int i = 4; i < table.Contracts.Count; i++)
            {
                ContractConfig starter = table.Contracts[i];
                Assert.That(starter.IntroductoryOffer, Is.True);
                Assert.That(starter.UnlockMilestoneId, Is.Empty);
                Assert.That(starter.RequiredRocketTier, Is.EqualTo(1));
                Assert.That(starter.RequiredLaunchCount, Is.GreaterThan(0));
                Assert.That(starter.TimeLimitSec, Is.GreaterThan(0.0));
            }
        }

        [Test]
        public void Astronauts_FourClasses_MatchRoleSpecializationAndCosts()
        {
            AstronautTable table = ConfigLoader.LoadAstronauts(AstronautsJson);
            string[] ids =
            {
                "astronaut_commander", "astronaut_flight_specialist", "astronaut_payload_scientist",
                "astronaut_space_engineer"
            };
            string[] names = { "指令长", "飞行专家", "载荷科学家", "太空工程师" };
            AstronautRole[] roles =
            {
                AstronautRole.Commander, AstronautRole.FlightSpecialist, AstronautRole.PayloadScientist,
                AstronautRole.SpaceEngineer
            };
            double[] overload = { 88, 82, 62, 72 };
            double[] overloadGrowth = { 2.0, 2.0, 1.5, 1.8 };
            double[] control = { 78, 92, 68, 84 };
            double[] controlGrowth = { 2.0, 1.5, 1.8, 1.8 };
            double[] science = { 6, 3, 25, 14 };
            double[] scienceGrowth = { 1.0, 0.5, 3.0, 2.2 };
            string[] recruit = { "$250.00K", "$220.00K", "$180.00K", "$200.00K" };
            string[] training = { "$25.00K", "$22.00K", "$18.00K", "$20.00K" };

            Assert.That(table.SchemaVersion, Is.EqualTo(1));
            Assert.That(table.Astronauts.Count, Is.EqualTo(4));
            for (int i = 0; i < ids.Length; i++)
            {
                AstronautConfig a = table.Astronauts[i];
                Assert.That(a.Id, Is.EqualTo(ids[i]));
                Assert.That(a.Name, Is.EqualTo(names[i]));
                Assert.That(a.Description, Is.Not.Empty);
                Assert.That(a.Role, Is.EqualTo(roles[i]));
                Assert.That(a.UnlockMilestoneId, Is.EqualTo("ms_station"));
                Assert.That(a.RequiresHumanRating, Is.True);
                Assert.That(a.MaxLevel, Is.EqualTo(10));
                Assert.That(a.BaseOverloadTolerance, Is.EqualTo(overload[i]));
                Assert.That(a.OverloadTolerancePerLevel, Is.EqualTo(overloadGrowth[i]));
                Assert.That(a.BaseControlPrecision, Is.EqualTo(control[i]));
                Assert.That(a.ControlPrecisionPerLevel, Is.EqualTo(controlGrowth[i]));
                Assert.That(a.BaseScienceBonusPercent, Is.EqualTo(science[i]));
                Assert.That(a.ScienceBonusPerLevelPercent, Is.EqualTo(scienceGrowth[i]));
                Assert.That(a.RecruitCostFunds.Format(), Is.EqualTo(recruit[i]));
                Assert.That(a.BaseTrainingCostFunds.Format(), Is.EqualTo(training[i]));
                Assert.That(a.TrainingCostGrowthRate, Is.EqualTo(1.28));
            }

            Assert.That(table.Astronauts[0].BaseOverloadTolerance,
                Is.GreaterThan(table.Astronauts[1].BaseOverloadTolerance));
            Assert.That(table.Astronauts[1].BaseControlPrecision,
                Is.GreaterThan(table.Astronauts[0].BaseControlPrecision));
            Assert.That(table.Astronauts[2].BaseScienceBonusPercent,
                Is.GreaterThan(table.Astronauts[3].BaseScienceBonusPercent));
            Assert.That(table.Astronauts[2].ScienceBonusPerLevelPercent,
                Is.GreaterThan(table.Astronauts[0].ScienceBonusPerLevelPercent));
        }

        [Test]
        public void CrossReferences_EveryUnlockAndProgramRequirement_ResolvesInTables()
        {
            RocketTable rockets = ConfigLoader.LoadRockets(RocketsJson);
            FacilityTable facilities = ConfigLoader.LoadFacilities(FacilitiesJson);
            MilestoneTable milestones = ConfigLoader.LoadMilestones(MilestonesJson);
            ContractTable contracts = ConfigLoader.LoadContracts(ContractsJson);
            AstronautTable astronauts = ConfigLoader.LoadAstronauts(AstronautsJson);
            var milestoneIds = new HashSet<string>(StringComparer.Ordinal) { "ms_start" };
            foreach (MilestoneConfig milestone in milestones.Milestones)
            {
                Assert.That(milestoneIds.Add(milestone.Id), Is.True, "Duplicate milestone id " + milestone.Id);
            }

            var rocketByTier = new Dictionary<int, RocketConfig>();
            foreach (RocketConfig rocket in rockets.Tiers)
            {
                Assert.That(milestoneIds.Contains(rocket.UnlockMilestoneId), Is.True, rocket.Id);
                rocketByTier.Add(rocket.Tier, rocket);
            }

            foreach (FacilityConfig facility in facilities.Facilities)
            {
                Assert.That(milestoneIds.Contains(facility.UnlockMilestoneId), Is.True, facility.Id);
                Assert.That(facility.Speed.MinimumCycleTimeSec,
                    Is.LessThanOrEqualTo(facility.Speed.BaseCycleTimeSec));
                foreach (SlotUpgradeConfig slot in facility.SlotUpgrades)
                {
                    Assert.That(slot.RequiredFacilityLevel, Is.InRange(facility.InitialLevel, facility.MaxLevel));
                }
            }

            foreach (ContractConfig contract in contracts.Contracts)
            {
                if (contract.IntroductoryOffer) { Assert.That(contract.UnlockMilestoneId, Is.Empty, contract.Id); }
                else { Assert.That(milestoneIds.Contains(contract.UnlockMilestoneId), Is.True, contract.Id); }
                Assert.That(rocketByTier.ContainsKey(contract.RequiredRocketTier), Is.True, contract.Id);
                if (contract.RequiresCrew)
                {
                    Assert.That(contract.RequiresHumanRating, Is.True, contract.Id);
                    Assert.That(rocketByTier[contract.RequiredRocketTier].SupportsCrew, Is.True, contract.Id);
                }
            }

            foreach (AstronautConfig astronaut in astronauts.Astronauts)
            {
                Assert.That(milestoneIds.Contains(astronaut.UnlockMilestoneId), Is.True, astronaut.Id);
                Assert.That(astronaut.RequiresHumanRating, Is.True, astronaut.Id);
            }
        }

        [Test]
        public void SchemaVersion_DefaultsToOneAndRocketTierCanBeInferredFromId()
        {
            RocketTable table = ConfigLoader.LoadRockets(MinimalRocketWithoutVersionOrTier);

            Assert.That(table.SchemaVersion, Is.EqualTo(1));
            Assert.That(table.Tiers.Count, Is.EqualTo(1));
            Assert.That(table.Tiers[0].Tier, Is.EqualTo(7));
            Assert.That(table.Tiers[0].Id, Is.EqualTo("tier_7_custom"));
            Assert.That(table.Tiers[0].SupportsCrew, Is.False);
        }

        [Test]
        public void Json_BigDoubleCostsBeyondDoubleRange_RemainExactWhileNonFiniteIsRejected()
        {
            string withHugeReward = ReplaceOnce(ContractsJson, "\"rewardFunds\": 25000", "\"rewardFunds\": 1e400");
            ContractTable table = ConfigLoader.LoadContracts(withHugeReward);

            Assert.That(table.Contracts[0].RewardFunds.IsFinite, Is.True);
            Assert.That(table.Contracts[0].RewardFunds.Exponent, Is.EqualTo(400L));
            Assert.That(table.Contracts[0].RewardFunds.Mantissa, Is.EqualTo(1.0));
            Assert.That(table.Contracts[1].RewardFunds.Format(), Is.EqualTo("$180.00K"));

            string overflow = ReplaceOnce(ContractsJson, "\"rewardFunds\": 25000",
                "\"rewardFunds\": 1e999999999999999999999999");
            ConfigException tooLarge = Rejects(() => ConfigLoader.LoadContracts(overflow),
                "contracts.json.contracts[0].rewardFunds");
            Assert.That(tooLarge.Message, Does.Contain("finite"));

            string underflow = ReplaceOnce(ContractsJson, "\"rewardFunds\": 25000",
                "\"rewardFunds\": 1e-999999999999999999999999");
            Rejects(() => ConfigLoader.LoadContracts(underflow), "contracts.json.contracts[0].rewardFunds");
        }

        [Test]
        public void Rockets_InvalidFieldsDuplicatesAndMissingTier_ReportOffendingPath()
        {
            Rejects(() => ConfigLoader.LoadRockets(ReplaceOnce(RocketsJson,
                "\"baseReliability\": 0.72", "\"baseReliability\": 1.2")), "rockets.json.tiers[0].baseReliability");
            Rejects(() => ConfigLoader.LoadRockets(ReplaceOnce(RocketsJson,
                "\"baseValue\": 100", "\"baseValue\": 0")), "rockets.json.tiers[0].baseValue");
            Rejects(() => ConfigLoader.LoadRockets(ReplaceOnce(RocketsJson,
                "\"baseAltitudeKm\": 35,", "")), "rockets.json.tiers[0].baseAltitudeKm");
            Rejects(() => ConfigLoader.LoadRockets(ReplaceOnce(RocketsJson,
                "\"baseValue\": 100", "\"baseValue\": \"100\"")), "rockets.json.tiers[0].baseValue");
            Rejects(() => ConfigLoader.LoadRockets(ReplaceOnce(RocketsJson,
                "\"baseAltitudeKm\": 35", "\"baseAltitudeKm\": 1e400")), "rockets.json.tiers[0].baseAltitudeKm");
            Rejects(() => ConfigLoader.LoadRockets(ReplaceOnce(RocketsJson,
                "\"defaultBuildTimeSec\": 8.0", "\"defaultBuildTimeSec\": 0")), "rockets.json.tiers[0].defaultBuildTimeSec");
            Rejects(() => ConfigLoader.LoadRockets(ReplaceOnce(RocketsJson,
                "\"id\": \"tier_2_falcon\"", "\"id\": \"tier_1_sounding\"")), "rockets.json.tiers[1].id");
            Rejects(() => ConfigLoader.LoadRockets(ReplaceOnce(RocketsJson,
                "\"tier\": 2,", "\"tier\": 1,")), "rockets.json.tiers[1].tier");
            Rejects(() => ConfigLoader.LoadRockets(ReplaceOnce(MinimalRocketWithoutVersionOrTier,
                "tier_7_custom", "custom_rocket")), "rockets.json.tiers[0].tier");
        }

        [Test]
        public void Facilities_InvalidCurvesGrowthCapsSlotsAndDuplicates_ReportOffendingPath()
        {
            Rejects(() => ConfigLoader.LoadFacilities(ReplaceOnce(FacilitiesJson,
                "\"minCycleTimeSec\": 1.2", "\"minCycleTimeSec\": 8.5")), "facilities.json.facilities[0].speed.minCycleTimeSec");
            Rejects(() => ConfigLoader.LoadFacilities(ReplaceOnce(FacilitiesJson,
                "\"reductionPerLevel\": 0.18", "\"reductionPerLevel\": 1.5")),
                "facilities.json.facilities[0].speed.reductionPerLevel");
            Rejects(() => ConfigLoader.LoadFacilities(ReplaceOnce(FacilitiesJson,
                "\"perLevel\": 1.22", "\"perLevel\": 1.0")), "facilities.json.facilities[1].benefit.perLevel");
            Rejects(() => ConfigLoader.LoadFacilities(ReplaceOnce(FacilitiesJson,
                "\"cap\": 0.90", "\"cap\": 0.20")), "facilities.json.facilities[2].benefit.cap");
            Rejects(() => ConfigLoader.LoadFacilities(ReplaceOnce(FacilitiesJson,
                "\"initialLevel\": 1", "\"initialLevel\": 101")), "facilities.json.facilities[0].maxLevel");
            Rejects(() => ConfigLoader.LoadFacilities(ReplaceOnce(FacilitiesJson,
                "\"requiredFacilityLevel\": 8", "\"requiredFacilityLevel\": 101")),
                "facilities.json.facilities[1].slotUpgrades[0].requiredFacilityLevel");
            Rejects(() => ConfigLoader.LoadFacilities(ReplaceOnce(FacilitiesJson,
                "\"facilityType\": \"VAB\"", "\"facilityType\": \"FACTORY\"")), "facilities.json.facilities[0].facilityType");
            Rejects(() => ConfigLoader.LoadFacilities(ReplaceOnce(FacilitiesJson,
                "\"facilityType\": \"LAUNCH_COMPLEX\"", "\"facilityType\": \"VAB\"")), "facilities.json.facilities[1].facilityType");
            Rejects(() => ConfigLoader.LoadFacilities(ReplaceOnce(FacilitiesJson,
                "\"benefitType\": \"ADDITIVE\"", "\"benefitType\": \"EXPONENTIAL\"")), "facilities.json.facilities[0].benefit.benefitType");
            Rejects(() => ConfigLoader.LoadFacilities(ReplaceOnce(FacilitiesJson,
                "\"addedSlots\": 1", "\"addedSlots\": 0")), "facilities.json.facilities[0].slotUpgrades[0].addedSlots");
        }

        [Test]
        public void Milestones_InvalidTargetsRewardsAndDuplicates_ReportOffendingPath()
        {
            Rejects(() => ConfigLoader.LoadMilestones(ReplaceOnce(MilestonesJson,
                "\"targetAltitudeKm\": 50,", "")), "milestones.json.milestones[0].targetAltitudeKm");
            Rejects(() => ConfigLoader.LoadMilestones(ReplaceOnce(MilestonesJson,
                "\"targetAltitudeKm\": 400,", "\"targetAltitudeKm\": 420,")),
                "milestones.json.milestones[3].targetAltitudeKm");
            Rejects(() => ConfigLoader.LoadMilestones(ReplaceOnce(MilestonesJson,
                "\"targetAltitudeKm\": 55000000,", "")),
                "milestones.json.milestones[6].targetAltitudeKm");
            Rejects(() => ConfigLoader.LoadMilestones(ReplaceOnce(MilestonesJson,
                "\"targetAltitudeKm\": 50,", "\"targetType\": \"ORBIT\", \"targetAltitudeKm\": 50,")),
                "milestones.json.milestones[0].targetType");
            Rejects(() => ConfigLoader.LoadMilestones(ReplaceOnce(MilestonesJson,
                "\"targetAltitudeKm\": 50", "\"targetAltitudeKm\": -1")), "milestones.json.milestones[0].targetAltitudeKm");
            Rejects(() => ConfigLoader.LoadMilestones(ReplaceOnce(MilestonesJson,
                "\"permanentIncomeMultiplier\": 1.5", "\"permanentIncomeMultiplier\": 1.0")),
                "milestones.json.milestones[0].permanentIncomeMultiplier");
            Rejects(() => ConfigLoader.LoadMilestones(ReplaceOnce(MilestonesJson,
                "\"scienceReward\": 30", "\"scienceReward\": -1")), "milestones.json.milestones[0].scienceReward");
            Rejects(() => ConfigLoader.LoadMilestones(ReplaceOnce(MilestonesJson,
                "\"id\": \"ms_karman\"", "\"id\": \"ms_stratosphere\"")), "milestones.json.milestones[1].id");
        }

        [Test]
        public void Contracts_InvalidRequirementsTypesRewardsAndDuplicates_ReportOffendingPath()
        {
            Rejects(() => ConfigLoader.LoadContracts(ReplaceOnce(ContractsJson,
                "\"requiresCrew\": true", "\"requiresCrew\": false")), "contracts.json.contracts[2].requiresCrew");
            Rejects(() => ConfigLoader.LoadContracts(ReplaceOnce(ContractsJson,
                "\"category\": \"SATELLITE_CONSTELLATION\"", "\"category\": \"UNKNOWN\"")),
                "contracts.json.contracts[0].category");
            Rejects(() => ConfigLoader.LoadContracts(ReplaceOnce(ContractsJson,
                "\"requiredRocketTier\": 2,", "\"requiredRocketTier\": 6,")), "contracts.json.contracts[0].requiredRocketTier");
            Rejects(() => ConfigLoader.LoadContracts(ReplaceOnce(ContractsJson,
                "\"requiredPayloadTons\": 15.0", "\"requiredPayloadTons\": -1")),
                "contracts.json.contracts[1].requiredPayloadTons");
            Rejects(() => ConfigLoader.LoadContracts(ReplaceOnce(ContractsJson,
                "\"requiredLaunchCount\": 10", "\"requiredLaunchCount\": 0")),
                "contracts.json.contracts[0].requiredLaunchCount");
            Rejects(() => ConfigLoader.LoadContracts(ReplaceOnce(ContractsJson,
                "\"timeLimitSec\": 180.0", "\"timeLimitSec\": 0")), "contracts.json.contracts[0].timeLimitSec");
            Rejects(() => ConfigLoader.LoadContracts(ReplaceOnce(ContractsJson,
                "\"rewardFunds\": 25000", "\"rewardFunds\": 0")), "contracts.json.contracts[0].rewardFunds");
            Rejects(() => ConfigLoader.LoadContracts(ReplaceOnce(ContractsJson,
                "\"rewardFunds\": 25000", "\"rewardFunds\": \"25000\"")), "contracts.json.contracts[0].rewardFunds");
            Rejects(() => ConfigLoader.LoadContracts(ReplaceOnce(ContractsJson,
                "\"rewardScience\": 1200", "\"rewardScience\": -1")), "contracts.json.contracts[3].rewardScience");
            Rejects(() => ConfigLoader.LoadContracts(ReplaceOnce(ContractsJson,
                "\"id\": \"contract_station_resupply\"", "\"id\": \"contract_leo_constellation\"")),
                "contracts.json.contracts[1].id");
        }

        [Test]
        public void Astronauts_InvalidStatsGrowthCostsRolesAndDuplicates_ReportOffendingPath()
        {
            Rejects(() => ConfigLoader.LoadAstronauts(ReplaceOnce(AstronautsJson,
                "\"baseOverloadTolerance\": 88.0", "\"baseOverloadTolerance\": -1")),
                "astronauts.json.astronauts[0].baseOverloadTolerance");
            Rejects(() => ConfigLoader.LoadAstronauts(ReplaceOnce(AstronautsJson,
                "\"role\": \"COMMANDER\"", "\"role\": \"CAPTAIN\"")), "astronauts.json.astronauts[0].role");
            Rejects(() => ConfigLoader.LoadAstronauts(ReplaceOnce(AstronautsJson,
                "\"trainingCostGrowthRate\": 1.28", "\"trainingCostGrowthRate\": 0.9")),
                "astronauts.json.astronauts[0].trainingCostGrowthRate");
            Rejects(() => ConfigLoader.LoadAstronauts(ReplaceOnce(AstronautsJson,
                "\"recruitCostFunds\": 250000", "\"recruitCostFunds\": 0")), "astronauts.json.astronauts[0].recruitCostFunds");
            Rejects(() => ConfigLoader.LoadAstronauts(ReplaceOnce(AstronautsJson,
                "\"maxLevel\": 10", "\"maxLevel\": 0")), "astronauts.json.astronauts[0].maxLevel");
            Rejects(() => ConfigLoader.LoadAstronauts(ReplaceOnce(AstronautsJson,
                "\"name\": \"指令长\",", "")), "astronauts.json.astronauts[0].name");
            Rejects(() => ConfigLoader.LoadAstronauts(ReplaceOnce(AstronautsJson,
                "\"id\": \"astronaut_flight_specialist\"", "\"id\": \"astronaut_commander\"")),
                "astronauts.json.astronauts[1].id");
        }

        [Test]
        public void Loaders_NullNonObjectWrongVersionAndEmptyTables_AreRejected()
        {
            Throws<ArgumentNullException>(() => ConfigLoader.LoadRockets(null));
            Throws<ArgumentNullException>(() => ConfigLoader.LoadFacilities(null));
            Throws<ArgumentNullException>(() => ConfigLoader.LoadMilestones(null));
            Throws<ArgumentNullException>(() => ConfigLoader.LoadContracts(null));
            Throws<ArgumentNullException>(() => ConfigLoader.LoadAstronauts(null));
            Assert.That(Throws<ConfigException>(() => ConfigLoader.LoadRockets("[]")).Message,
                Does.Contain("rockets.json: must be a JSON object"));
            Assert.That(Throws<ConfigException>(() => ConfigLoader.LoadFacilities("[]")).Message,
                Does.Contain("facilities.json: must be a JSON object"));
            Assert.That(Throws<ConfigException>(() => ConfigLoader.LoadMilestones("{\"schemaVersion\":1,")).Message,
                Does.StartWith("Invalid JSON at position "));

            string future = ReplaceOnce(RocketsJson, "\"schemaVersion\": 1", "\"schemaVersion\": 2");
            ConfigException version = Rejects(() => ConfigLoader.LoadRockets(future), "rockets.json.schemaVersion");
            Assert.That(version.Message, Does.Contain("unsupported schema version 2"));
            string versionType = ReplaceOnce(RocketsJson, "\"schemaVersion\": 1", "\"schemaVersion\": \"1\"");
            Rejects(() => ConfigLoader.LoadRockets(versionType), "rockets.json.schemaVersion");
            Rejects(() => ConfigLoader.LoadRockets("{\"schemaVersion\":1,\"tiers\":[]}"), "rockets.json.tiers");
            Rejects(() => ConfigLoader.LoadFacilities("{\"schemaVersion\":1}"), "facilities.json.facilities");
            Rejects(() => ConfigLoader.LoadMilestones("{\"schemaVersion\":1,\"milestones\":{}}"), "milestones.json.milestones");
            Rejects(() => ConfigLoader.LoadContracts("{\"schemaVersion\":1,\"contracts\":[]}"), "contracts.json.contracts");
            Rejects(() => ConfigLoader.LoadAstronauts("{\"schemaVersion\":1,\"astronauts\":[]}"), "astronauts.json.astronauts");
        }

    }
}
