using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using Starbase.Data.Configuration;

namespace Starbase.Data.Persistence
{
    /// <summary>Lossless UTF-16 JSON codec for SaveData; storage stays behind IPlatformService.</summary>
    public static class SaveSerializer
    {
        private static readonly SaveMigrationPipeline Migrations = SaveMigrationPipeline.CreateDefault();

        public static string Serialize(SaveData save)
        {
            if (save == null) { throw new ArgumentNullException(nameof(save)); }
            if (save.SchemaVersion != SaveMigrationPipeline.CurrentVersion)
            {
                throw new SaveFormatException("Only the current schema can be written.");
            }
            if (save.Economy == null || save.Vab == null || save.Launch == null || save.Recovery == null ||
                save.Modules == null || save.Milestones == null || save.Offline == null || save.PrecisionRecovery == null
                || save.CrewedProgram == null || save.CrewRoster == null || save.ContractBoard == null || save.ContractBoard.Offers == null
                || save.OrbitalStation == null || save.OrbitalStation.Modules == null || save.OrbitalStation.StationedAstronautIds == null
                || save.Monetization == null || save.Starport == null || save.Starport.BuiltFacilityIds == null
                || save.Starport.UpgradeTiers == null || save.Starport.BuiltFacilityIds.Count != save.Starport.UpgradeTiers.Count
                || save.Starport.BuiltFacilityIds.Count > 5)
            {
                throw new SaveFormatException("Save data contains a missing required section.");
            }
            var b = new StringBuilder(1024);
            b.Append("{\"schemaVersion\":").Append(Int(save.SchemaVersion));
            b.Append(",\"lastSavedUnixSec\":").Append(Long(save.LastSavedUnixSec));
            b.Append(",\"activeRocketTier\":").Append(Int(save.ActiveRocketTier));
            b.Append(",\"economy\":{\"cashMantissa\":").Append(Number(save.Economy.CashMantissa));
            b.Append(",\"cashExponent\":").Append(Long(save.Economy.CashExponent));
            b.Append(",\"science\":").Append(Number(save.Economy.Science));
            b.Append(",\"milestoneMultiplier\":").Append(Number(save.Economy.MilestoneMultiplier)).Append('}');
            AppendFacility(b, "vab", save.Vab);
            AppendFacility(b, "launch", save.Launch);
            AppendFacility(b, "recovery", save.Recovery);
            b.Append(",\"modules\":{\"engine\":").Append(Number(save.Modules.Engine));
            b.Append(",\"tank\":").Append(Number(save.Modules.Tank));
            b.Append(",\"fairing\":").Append(Number(save.Modules.Fairing));
            b.Append(",\"aerodynamics\":").Append(Number(save.Modules.Aerodynamics));
            b.Append(",\"avionics\":").Append(Number(save.Modules.Avionics)).Append('}');
            b.Append(",\"milestones\":{\"maxAltitudeReachedKm\":").Append(Number(save.Milestones.MaxAltitudeReachedKm));
            b.Append(",\"unlockedMilestoneIds\":[");
            for (int i = 0; i < save.Milestones.UnlockedMilestoneIds.Count; i++)
            {
                if (i > 0) { b.Append(','); }
                AppendString(b, save.Milestones.UnlockedMilestoneIds[i]);
            }
            b.Append("]}");
            b.Append(",\"offline\":{\"nextOfferSequence\":").Append(Long(save.Offline.NextOfferSequence));
            b.Append(",\"lastClaimedOfferId\":");
            AppendString(b, save.Offline.LastClaimedOfferId ?? "");
            b.Append(",\"pending\":");
            if (save.Offline.Pending == null) { b.Append("null"); }
            else
            {
                SaveOfflineOfferData p = save.Offline.Pending;
                b.Append("{\"offerId\":");
                AppendString(b, p.OfferId);
                b.Append(",\"accruedSeconds\":").Append(Number(p.AccruedSeconds));
                b.Append(",\"baseCashMantissa\":").Append(Number(p.BaseCashMantissa));
                b.Append(",\"baseCashExponent\":").Append(Long(p.BaseCashExponent));
                b.Append(",\"rewardMultiplier\":").Append(Number(p.RewardMultiplier));
                b.Append(",\"baseScience\":").Append(Number(p.BaseScience));
                b.Append(",\"baseReputation\":").Append(Number(p.BaseReputation)).Append('}');
            }
            b.Append("},\"precisionRecovery\":{\"storedCharges\":").Append(Int(save.PrecisionRecovery.StoredCharges));
            b.Append(",\"launchProgress\":").Append(Int(save.PrecisionRecovery.LaunchProgress));
            b.Append(",\"comboCount\":").Append(Int(save.PrecisionRecovery.ComboCount));
            SaveCrewedProgramData crew = save.CrewedProgram;
            b.Append("},\"crewedProgram\":{\"hasCrewPod\":").Append(crew.HasCrewPod ? "true" : "false");
            b.Append(",\"hasEscapeTower\":").Append(crew.HasEscapeTower ? "true" : "false");
            b.Append(",\"crewedModeEnabled\":").Append(crew.CrewedModeEnabled ? "true" : "false");
            b.Append(",\"crewedLaunches\":").Append(Long(crew.CrewedLaunches));
            b.Append(",\"crewedSuccesses\":").Append(Long(crew.CrewedSuccesses));
            b.Append(",\"escapeSuccesses\":").Append(Long(crew.EscapeSuccesses));
            b.Append(",\"reputation\":").Append(Number(crew.Reputation)).Append("},\"crewRoster\":[");
            for (int i = 0; i < save.CrewRoster.Count; i++)
            {
                SaveAstronautRecordData r = save.CrewRoster[i];
                if (r == null) { throw new SaveFormatException("Save data contains a null astronaut record."); }
                if (i > 0) { b.Append(','); }
                b.Append("{\"id\":");
                AppendString(b, r.Id ?? "");
                b.Append(",\"level\":").Append(Int(r.Level));
                b.Append(",\"assigned\":").Append(r.Assigned ? "true" : "false").Append('}');
            }
            SaveContractBoardData board = save.ContractBoard;
            b.Append("],\"contractBoard\":{\"nextOfferSerial\":").Append(Long(board.NextOfferSerial));
            b.Append(",\"claimedCount\":").Append(Long(board.ClaimedCount));
            b.Append(",\"expiredCount\":").Append(Long(board.ExpiredCount));
            b.Append(",\"adRefreshCount\":").Append(Long(board.AdRefreshCount));
            b.Append(",\"adCooldownRemainingSec\":").Append(Number(board.AdCooldownRemainingSec));
            b.Append(",\"offers\":[");
            for (int i = 0; i < board.Offers.Count; i++)
            {
                SaveActiveContractData o = board.Offers[i];
                if (o == null) { throw new SaveFormatException("Save data contains a null contract offer."); }
                if (i > 0) { b.Append(','); }
                b.Append("{\"contractId\":");
                AppendString(b, o.ContractId ?? "");
                b.Append(",\"offerId\":").Append(Long(o.OfferId));
                b.Append(",\"progress\":").Append(Int(o.Progress));
                b.Append(",\"remainingSeconds\":").Append(Number(o.RemainingSeconds));
                b.Append(",\"completed\":").Append(o.Completed ? "true" : "false").Append('}');
            }
            SaveOrbitalStationData station = save.OrbitalStation;
            b.Append("]},\"orbitalStation\":{\"modules\":[");
            for (int i = 0; i < station.Modules.Count; i++)
            {
                SaveStationModuleData m = station.Modules[i];
                if (m == null) { throw new SaveFormatException("Save data contains a null station module."); }
                if (i > 0) { b.Append(','); }
                b.Append("{\"moduleId\":");
                AppendString(b, m.ModuleId ?? "");
                b.Append(",\"status\":").Append(Int(m.Status));
                b.Append(",\"deliveredLaunches\":").Append(Long(m.DeliveredLaunches));
                b.Append(",\"remainingBuildSeconds\":").Append(Number(m.RemainingBuildSeconds)).Append('}');
            }
            b.Append("],\"stationedAstronautIds\":[");
            for (int i = 0; i < station.StationedAstronautIds.Count; i++)
            {
                if (i > 0) { b.Append(','); }
                AppendString(b, station.StationedAstronautIds[i] ?? "");
            }
            b.Append("],\"totalScienceProduced\":").Append(Number(station.TotalScienceProduced));
            b.Append(",\"totalReputationProduced\":").Append(Number(station.TotalReputationProduced)).Append("}");
            SaveMonetizationData money = save.Monetization;
            if (double.IsNaN(money.OverclockRemainingSec) || double.IsInfinity(money.OverclockRemainingSec) || money.OverclockRemainingSec < 0.0)
            { throw new SaveFormatException("Save data contains an invalid overclock clock."); }
            if (money.RewardedCompleted < 0L || money.RewardedDeclined < 0L || money.SharesCount < 0L)
            { throw new SaveFormatException("Save data contains a negative monetization counter."); }
            b.Append(",\"monetization\":{\"overclockRemainingSec\":").Append(Number(money.OverclockRemainingSec));
            b.Append(",\"hapticsEnabled\":").Append(money.HapticsEnabled ? "true" : "false");
            b.Append(",\"bgmEnabled\":").Append(money.BgmEnabled ? "true" : "false");
            b.Append(",\"sfxEnabled\":").Append(money.SfxEnabled ? "true" : "false");
            b.Append(",\"rewardedCompleted\":").Append(Long(money.RewardedCompleted));
            b.Append(",\"rewardedDeclined\":").Append(Long(money.RewardedDeclined));
            b.Append(",\"sharesCount\":").Append(Long(money.SharesCount));
            b.Append(",\"inviteSource\":");
            AppendString(b, money.InviteSource ?? "");
            b.Append("},\"starport\":{\"builtFacilityIds\":[");
            for (int i = 0; i < save.Starport.BuiltFacilityIds.Count; i++)
            {
                if (i > 0) { b.Append(','); }
                string id = save.Starport.BuiltFacilityIds[i];
                if (id == null) { throw new SaveFormatException("Save data contains a null starport facility id."); }
                AppendString(b, id);
            }
            b.Append("],\"upgradeTiers\":[");
            for (int i = 0; i < save.Starport.UpgradeTiers.Count; i++)
            {
                if (i > 0) { b.Append(','); }
                b.Append(Int(save.Starport.UpgradeTiers[i]));
            }
            b.Append("]}}");
            return b.ToString();
        }

        public static SaveData Deserialize(string json)
        {
            if (string.IsNullOrWhiteSpace(json)) { throw new SaveFormatException("Save payload is empty."); }
            JsonValue root;
            try { root = JsonParser.Parse(json); }
            catch (ConfigException exception) { throw new SaveFormatException("Save payload is not valid JSON: " + exception.Message, exception); }
            if (root.Kind != JsonValueKind.Object) { throw new SaveFormatException("Save root must be an object."); }
            int version = Integer(root, "schemaVersion", "save");
            if (version < 0 || version > SaveMigrationPipeline.CurrentVersion)
            {
                throw new SaveFormatException("Unsupported save schema version " + version.ToString() + ".");
            }
            var data = new SaveData { SchemaVersion = version };
            data.LastSavedUnixSec = Integer64(root, "lastSavedUnixSec", "save");
            data.ActiveRocketTier = Integer(root, "activeRocketTier", "save");
            JsonValue economy = Object(root, "economy", "save");
            data.Economy = new SaveEconomyData
            {
                CashMantissa = Number(economy, "cashMantissa", "economy"),
                CashExponent = Integer64(economy, "cashExponent", "economy"),
                Science = Number(economy, "science", "economy"),
                MilestoneMultiplier = Number(economy, "milestoneMultiplier", "economy")
            };
            data.Vab = Facility(root, "vab");
            data.Launch = Facility(root, "launch");
            data.Recovery = Facility(root, "recovery");
            JsonValue modules = Object(root, "modules", "save");
            data.Modules = new SaveRocketModulesData
            {
                Engine = Number(modules, "engine", "modules"),
                Tank = Number(modules, "tank", "modules"),
                Fairing = Number(modules, "fairing", "modules"),
                Aerodynamics = Number(modules, "aerodynamics", "modules"),
                Avionics = Number(modules, "avionics", "modules")
            };
            JsonValue milestones = Object(root, "milestones", "save");
            data.Milestones = new SaveMilestoneData
            {
                MaxAltitudeReachedKm = Number(milestones, "maxAltitudeReachedKm", "milestones")
            };
            IReadOnlyList<JsonValue> ids = Array(milestones, "unlockedMilestoneIds", "milestones");
            for (int i = 0; i < ids.Count; i++)
            {
                if (ids[i].Kind != JsonValueKind.String) { throw new SaveFormatException("milestones.unlockedMilestoneIds[" + i.ToString() + "] must be a string."); }
                data.Milestones.UnlockedMilestoneIds.Add(ids[i].GetString());
            }
            JsonValue offline;
            if (root.TryGetProperty("offline", out offline) && offline.Kind != JsonValueKind.Null)
            {
                offline = Object(root, "offline", "save");
                data.Offline.NextOfferSequence = Integer64(offline, "nextOfferSequence", "offline");
                data.Offline.LastClaimedOfferId = Text(offline, "lastClaimedOfferId", "offline");
                JsonValue pending;
                if (offline.TryGetProperty("pending", out pending) && pending.Kind != JsonValueKind.Null)
                {
                    pending = Object(offline, "pending", "offline");
                    data.Offline.Pending = new SaveOfflineOfferData
                    {
                        OfferId = Text(pending, "offerId", "offline.pending"),
                        AccruedSeconds = Number(pending, "accruedSeconds", "offline.pending"),
                        BaseCashMantissa = Number(pending, "baseCashMantissa", "offline.pending"),
                        BaseCashExponent = Integer64(pending, "baseCashExponent", "offline.pending"),
                        RewardMultiplier = Number(pending, "rewardMultiplier", "offline.pending"),
                        BaseScience = version >= 5 ? Number(pending, "baseScience", "offline.pending") : 0.0,
                        BaseReputation = version >= 5 ? Number(pending, "baseReputation", "offline.pending") : 0.0
                    };
                }
            }
            JsonValue recovery;
            if (root.TryGetProperty("precisionRecovery", out recovery) && recovery.Kind != JsonValueKind.Null)
            {
                recovery = Object(root, "precisionRecovery", "save");
                data.PrecisionRecovery = new SavePrecisionRecoveryData
                {
                    StoredCharges = Integer(recovery, "storedCharges", "precisionRecovery"),
                    LaunchProgress = Integer(recovery, "launchProgress", "precisionRecovery"),
                    ComboCount = Integer(recovery, "comboCount", "precisionRecovery")
                };
            }
            else if (version >= 2)
            {
                throw new SaveFormatException("save.precisionRecovery is required.");
            }
            JsonValue crewed;
            if (version >= 3 && root.TryGetProperty("crewedProgram", out crewed) && crewed.Kind != JsonValueKind.Null)
            {
                crewed = Object(root, "crewedProgram", "save");
                data.CrewedProgram = new SaveCrewedProgramData
                {
                    HasCrewPod = Boolean(crewed, "hasCrewPod", "crewedProgram"),
                    HasEscapeTower = Boolean(crewed, "hasEscapeTower", "crewedProgram"),
                    CrewedModeEnabled = Boolean(crewed, "crewedModeEnabled", "crewedProgram"),
                    CrewedLaunches = Integer64(crewed, "crewedLaunches", "crewedProgram"),
                    CrewedSuccesses = Integer64(crewed, "crewedSuccesses", "crewedProgram"),
                    EscapeSuccesses = Integer64(crewed, "escapeSuccesses", "crewedProgram"),
                    Reputation = Number(crewed, "reputation", "crewedProgram")
                };
            }
            else if (version >= 3)
            {
                throw new SaveFormatException("save.crewedProgram is required.");
            }
            if (version >= 4)
            {
                IReadOnlyList<JsonValue> roster = Array(root, "crewRoster", "save");
                for (int i = 0; i < roster.Count; i++)
                {
                    if (roster[i].Kind != JsonValueKind.Object) { throw new SaveFormatException("crewRoster[" + i.ToString() + "] must be an object."); }
                    data.CrewRoster.Add(new SaveAstronautRecordData
                    {
                        Id = Text(roster[i], "id", "crewRoster"),
                        Level = Integer(roster[i], "level", "crewRoster"),
                        Assigned = Boolean(roster[i], "assigned", "crewRoster")
                    });
                }
                JsonValue board = Object(root, "contractBoard", "save");
                var restoredBoard = new SaveContractBoardData
                {
                    NextOfferSerial = Integer64(board, "nextOfferSerial", "contractBoard"),
                    ClaimedCount = Integer64(board, "claimedCount", "contractBoard"),
                    ExpiredCount = Integer64(board, "expiredCount", "contractBoard"),
                    AdRefreshCount = Integer64(board, "adRefreshCount", "contractBoard"),
                    AdCooldownRemainingSec = Number(board, "adCooldownRemainingSec", "contractBoard")
                };
                if (restoredBoard.NextOfferSerial < 1 || restoredBoard.ClaimedCount < 0 || restoredBoard.ExpiredCount < 0 || restoredBoard.AdRefreshCount < 0 || restoredBoard.AdCooldownRemainingSec < 0.0)
                { throw new SaveFormatException("contractBoard contains negative counters or cooldown."); }
                IReadOnlyList<JsonValue> offers = Array(board, "offers", "contractBoard");
                for (int i = 0; i < offers.Count; i++)
                {
                    if (offers[i].Kind != JsonValueKind.Object) { throw new SaveFormatException("contractBoard.offers[" + i.ToString() + "] must be an object."); }
                    restoredBoard.Offers.Add(new SaveActiveContractData
                    {
                        ContractId = Text(offers[i], "contractId", "contractBoard.offers"),
                        OfferId = Integer64(offers[i], "offerId", "contractBoard.offers"),
                        Progress = Integer(offers[i], "progress", "contractBoard.offers"),
                        RemainingSeconds = Number(offers[i], "remainingSeconds", "contractBoard.offers"),
                        Completed = Boolean(offers[i], "completed", "contractBoard.offers")
                    });
                }
                data.ContractBoard = restoredBoard;
            }
            if (version >= 5)
            {
                JsonValue station = Object(root, "orbitalStation", "save");
                var restoredStation = new SaveOrbitalStationData
                {
                    TotalScienceProduced = Number(station, "totalScienceProduced", "orbitalStation"),
                    TotalReputationProduced = Number(station, "totalReputationProduced", "orbitalStation")
                };
                IReadOnlyList<JsonValue> stationModules = Array(station, "modules", "orbitalStation");
                for (int i = 0; i < stationModules.Count; i++)
                {
                    if (stationModules[i].Kind != JsonValueKind.Object) { throw new SaveFormatException("orbitalStation.modules[" + i.ToString() + "] must be an object."); }
                    restoredStation.Modules.Add(new SaveStationModuleData
                    {
                        ModuleId = Text(stationModules[i], "moduleId", "orbitalStation.modules"),
                        Status = Integer(stationModules[i], "status", "orbitalStation.modules"),
                        DeliveredLaunches = Integer64(stationModules[i], "deliveredLaunches", "orbitalStation.modules"),
                        RemainingBuildSeconds = Number(stationModules[i], "remainingBuildSeconds", "orbitalStation.modules")
                    });
                }
                IReadOnlyList<JsonValue> stationed = Array(station, "stationedAstronautIds", "orbitalStation");
                for (int i = 0; i < stationed.Count; i++)
                {
                    if (stationed[i].Kind != JsonValueKind.String) { throw new SaveFormatException("orbitalStation.stationedAstronautIds[" + i.ToString() + "] must be a string."); }
                    restoredStation.StationedAstronautIds.Add(stationed[i].GetString());
                }
                data.OrbitalStation = restoredStation;
            }
            if (version >= 6)
            {
                JsonValue money = Object(root, "monetization", "save");
                string moneyPath = "save.monetization";
                var restoredMoney = new SaveMonetizationData
                {
                    OverclockRemainingSec = Number(money, "overclockRemainingSec", moneyPath),
                    HapticsEnabled = Boolean(money, "hapticsEnabled", moneyPath),
                    RewardedCompleted = Integer64(money, "rewardedCompleted", moneyPath),
                    RewardedDeclined = Integer64(money, "rewardedDeclined", moneyPath),
                    SharesCount = Integer64(money, "sharesCount", moneyPath),
                    InviteSource = Text(money, "inviteSource", moneyPath)
                };
                if (double.IsNaN(restoredMoney.OverclockRemainingSec) || double.IsInfinity(restoredMoney.OverclockRemainingSec)
                    || restoredMoney.OverclockRemainingSec < 0.0 || restoredMoney.OverclockRemainingSec > SaveMonetizationLimits.MaximumOverclockSec)
                { throw new SaveFormatException("save.monetization.overclockRemainingSec is outside the supported range."); }
                if (restoredMoney.RewardedCompleted < 0L || restoredMoney.RewardedDeclined < 0L || restoredMoney.SharesCount < 0L)
                { throw new SaveFormatException("save.monetization counters must not be negative."); }
                if (version >= 7)
                {
                    restoredMoney.BgmEnabled = Boolean(money, "bgmEnabled", moneyPath);
                    restoredMoney.SfxEnabled = Boolean(money, "sfxEnabled", moneyPath);
                }
                if (restoredMoney.InviteSource.Length > SaveMonetizationLimits.MaximumInviteSourceLength)
                { throw new SaveFormatException("save.monetization.inviteSource is too long."); }
                data.Monetization = restoredMoney;
            }
            if (version >= 7)
            {
                JsonValue starport = Object(root, "starport", "save");
                const string starportPath = "save.starport";
                IReadOnlyList<JsonValue> starIds = Array(starport, "builtFacilityIds", starportPath);
                IReadOnlyList<JsonValue> starTiers = Array(starport, "upgradeTiers", starportPath);
                if (starIds.Count != starTiers.Count || starIds.Count > 5) { throw new SaveFormatException("save.starport ledger arrays must have equal length up to five."); }
                var restoredStarport = new SaveStarportData();
                restoredStarport.BuiltFacilityIds.Clear();
                restoredStarport.UpgradeTiers.Clear();
                for (int i = 0; i < starIds.Count; i++)
                {
                    if (starIds[i].Kind != JsonValueKind.String) { throw new SaveFormatException("save.starport.builtFacilityIds must contain strings."); }
                    restoredStarport.BuiltFacilityIds.Add(starIds[i].GetString());
                    if (starTiers[i].Kind != JsonValueKind.Number) { throw new SaveFormatException("save.starport.upgradeTiers must contain integers."); }
                    try { restoredStarport.UpgradeTiers.Add(starTiers[i].GetInt32()); }
                    catch (ConfigException exception) { throw new SaveFormatException("save.starport.upgradeTiers must contain 32-bit integers.", exception); }
                }
                data.Starport = restoredStarport;
            }
            try { return Migrations.Migrate(data); }
            catch (SaveFormatException) { throw; }
            catch (Exception exception) { throw new SaveFormatException("Save migration failed: " + exception.Message, exception); }
        }

        private static SaveFacilityData Facility(JsonValue root, string name)
        {
            JsonValue value = Object(root, name, "save");
            string path = "save." + name;
            return new SaveFacilityData
            {
                SpeedLevel = Integer(value, "speedLevel", path),
                BenefitLevel = Integer(value, "benefitLevel", path),
                Slots = Integer(value, "slots", path)
            };
        }

        private static JsonValue Object(JsonValue owner, string name, string path)
        {
            JsonValue value = Required(owner, name, path);
            if (value.Kind != JsonValueKind.Object) { throw new SaveFormatException(path + "." + name + " must be an object."); }
            return value;
        }

        private static JsonValue Required(JsonValue owner, string name, string path)
        {
            JsonValue value;
            if (!owner.TryGetProperty(name, out value) || value.Kind == JsonValueKind.Null)
            {
                throw new SaveFormatException(path + "." + name + " is required.");
            }
            return value;
        }

        private static IReadOnlyList<JsonValue> Array(JsonValue owner, string name, string path)
        {
            JsonValue value = Required(owner, name, path);
            if (value.Kind != JsonValueKind.Array) { throw new SaveFormatException(path + "." + name + " must be an array."); }
            return value.GetArray();
        }

        private static string Text(JsonValue owner, string name, string path)
        {
            JsonValue value = Required(owner, name, path);
            if (value.Kind != JsonValueKind.String) { throw new SaveFormatException(path + "." + name + " must be a string."); }
            return value.GetString();
        }

        private static bool Boolean(JsonValue owner, string name, string path)
        {
            JsonValue value = Required(owner, name, path);
            if (value.Kind != JsonValueKind.Boolean) { throw new SaveFormatException(path + "." + name + " must be a boolean."); }
            return value.GetBoolean();
        }

        private static double Number(JsonValue owner, string name, string path)
        {
            return Number(Required(owner, name, path), path + "." + name);
        }

        private static double Number(JsonValue value, string path)
        {
            if (value.Kind != JsonValueKind.Number) { throw new SaveFormatException(path + " must be a number."); }
            double result;
            try { result = value.GetDouble(); }
            catch (ConfigException exception) { throw new SaveFormatException(path + " is not a finite number.", exception); }
            if (double.IsNaN(result) || double.IsInfinity(result)) { throw new SaveFormatException(path + " is not a finite number."); }
            return result;
        }

        private static int Integer(JsonValue owner, string name, string path)
        {
            JsonValue value = Required(owner, name, path);
            if (value.Kind != JsonValueKind.Number) { throw new SaveFormatException(path + "." + name + " must be an integer."); }
            try { return value.GetInt32(); }
            catch (ConfigException exception) { throw new SaveFormatException(path + "." + name + " must be a 32-bit integer.", exception); }
        }

        private static long Integer64(JsonValue owner, string name, string path)
        {
            JsonValue value = Required(owner, name, path);
            if (value.Kind != JsonValueKind.Number) { throw new SaveFormatException(path + "." + name + " must be an integer."); }
            try { return value.GetInt64(); }
            catch (ConfigException exception) { throw new SaveFormatException(path + "." + name + " must be a 64-bit integer.", exception); }
        }

        private static void AppendFacility(StringBuilder b, string name, SaveFacilityData facility)
        {
            b.Append(",\"").Append(name).Append("\":{\"speedLevel\":").Append(Int(facility.SpeedLevel));
            b.Append(",\"benefitLevel\":").Append(Int(facility.BenefitLevel));
            b.Append(",\"slots\":").Append(Int(facility.Slots)).Append('}');
        }

        private static string Int(int value) { return value.ToString(CultureInfo.InvariantCulture); }
        private static string Long(long value) { return value.ToString(CultureInfo.InvariantCulture); }
        private static string Number(double value)
        {
            if (double.IsNaN(value) || double.IsInfinity(value)) { throw new SaveFormatException("A save number is not finite."); }
            return value.ToString("R", CultureInfo.InvariantCulture);
        }

        private static void AppendString(StringBuilder b, string value)
        {
            if (value == null) { b.Append("null"); return; }
            b.Append('"');
            for (int i = 0; i < value.Length; i++)
            {
                char c = value[i];
                switch (c)
                {
                    case '"': b.Append("\\\""); break;
                    case '\\': b.Append("\\\\"); break;
                    case '\b': b.Append("\\b"); break;
                    case '\f': b.Append("\\f"); break;
                    case '\n': b.Append("\\n"); break;
                    case '\r': b.Append("\\r"); break;
                    case '\t': b.Append("\\t"); break;
                    default:
                        if (c < 0x20) { b.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture)); }
                        else { b.Append(c); }
                        break;
                }
            }
            b.Append('"');
        }
    }
}
