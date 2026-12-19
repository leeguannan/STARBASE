using System;
using System.Collections.Generic;

namespace Starbase.Data.Configuration
{
    /// <summary>
    /// Entry points for turning UTF-8 JSON text into validated, immutable tables.
    /// Reading the files is the caller's responsibility: in Unity/WeChat this is
    /// fed from an asynchronous platform loader, never synchronous file I/O.
    /// </summary>
    public static class ConfigLoader
    {
        public const int CurrentSchemaVersion = 1;

        public static RocketTable LoadRockets(string json)
        {
            JsonValue root = ParseRoot(json, "rockets.json");
            int version = ReadSchemaVersion(root, "rockets.json");
            IReadOnlyList<JsonValue> rows = ConfigFields.Array(
                ConfigFields.Required(root, "tiers", "rockets.json"), "rockets.json.tiers");
            if (rows.Count == 0)
            {
                ConfigFields.Fail("rockets.json.tiers", "must contain at least one rocket tier");
            }

            var rockets = new RocketConfig[rows.Count];
            var ids = new HashSet<string>(StringComparer.Ordinal);
            var tiers = new HashSet<int>();
            for (int i = 0; i < rows.Count; i++)
            {
                string path = "rockets.json.tiers[" + i + "]";
                RocketConfig rocket = RocketConfig.FromJson(rows[i], path);
                if (!ids.Add(rocket.Id))
                {
                    ConfigFields.Fail(path + ".id", "duplicate rocket id '" + rocket.Id + "'");
                }

                if (!tiers.Add(rocket.Tier))
                {
                    ConfigFields.Fail(path + ".tier", "duplicate rocket tier " + rocket.Tier);
                }

                rockets[i] = rocket;
            }

            return new RocketTable(version, Array.AsReadOnly(rockets));
        }

        public static PresentationRules LoadPresentationRules(string json)
        {
            JsonValue root = ParseRoot(json, "presentation.json");
            int version = ReadSchemaVersion(root, "presentation.json");
            return PresentationRules.FromJson(root, version);
        }

        public static PipelineRules LoadPipelineRules(string json)
        {
            JsonValue root = ParseRoot(json, "pipeline.json");
            int version = ReadSchemaVersion(root, "pipeline.json");
            return PipelineRules.FromJson(root, version);
        }

        public static FacilityTable LoadFacilities(string json)
        {
            JsonValue root = ParseRoot(json, "facilities.json");
            int version = ReadSchemaVersion(root, "facilities.json");
            IReadOnlyList<JsonValue> rows = ConfigFields.Array(
                ConfigFields.Required(root, "facilities", "facilities.json"), "facilities.json.facilities");
            if (rows.Count == 0)
            {
                ConfigFields.Fail("facilities.json.facilities", "must contain at least one facility");
            }

            var facilities = new FacilityConfig[rows.Count];
            var ids = new HashSet<string>(StringComparer.Ordinal);
            var types = new HashSet<FacilityType>();
            for (int i = 0; i < rows.Count; i++)
            {
                string path = "facilities.json.facilities[" + i + "]";
                FacilityConfig facility = FacilityConfig.FromJson(rows[i], path);
                if (!ids.Add(facility.Id))
                {
                    ConfigFields.Fail(path + ".id", "duplicate facility id '" + facility.Id + "'");
                }

                if (!types.Add(facility.FacilityType))
                {
                    ConfigFields.Fail(path + ".facilityType", "duplicate facility type " + facility.FacilityType);
                }

                facilities[i] = facility;
            }

            return new FacilityTable(version, Array.AsReadOnly(facilities));
        }

        public static MilestoneTable LoadMilestones(string json)
        {
            JsonValue root = ParseRoot(json, "milestones.json");
            int version = ReadSchemaVersion(root, "milestones.json");
            IReadOnlyList<JsonValue> rows = ConfigFields.Array(
                ConfigFields.Required(root, "milestones", "milestones.json"), "milestones.json.milestones");
            if (rows.Count == 0)
            {
                ConfigFields.Fail("milestones.json.milestones", "must contain at least one milestone");
            }

            var milestones = new MilestoneConfig[rows.Count];
            var ids = new HashSet<string>(StringComparer.Ordinal);
            double previousTargetKm = 0.0;
            for (int i = 0; i < rows.Count; i++)
            {
                string path = "milestones.json.milestones[" + i + "]";
                MilestoneConfig milestone = MilestoneConfig.FromJson(rows[i], path);
                if (!ids.Add(milestone.Id))
                {
                    ConfigFields.Fail(path + ".id", "duplicate milestone id '" + milestone.Id + "'");
                }
                if (milestone.TargetAltitudeKm.Value <= previousTargetKm)
                {
                    ConfigFields.Fail(path + ".targetAltitudeKm", "milestones must be ordered by strictly increasing altitude");
                }

                previousTargetKm = milestone.TargetAltitudeKm.Value;
                milestones[i] = milestone;
            }

            return new MilestoneTable(version, Array.AsReadOnly(milestones));
        }

        public static ContractTable LoadContracts(string json)
        {
            JsonValue root = ParseRoot(json, "contracts.json");
            int version = ReadSchemaVersion(root, "contracts.json");
            IReadOnlyList<JsonValue> rows = ConfigFields.Array(
                ConfigFields.Required(root, "contracts", "contracts.json"), "contracts.json.contracts");
            if (rows.Count == 0)
            {
                ConfigFields.Fail("contracts.json.contracts", "must contain at least one contract");
            }

            var contracts = new ContractConfig[rows.Count];
            var ids = new HashSet<string>(StringComparer.Ordinal);
            for (int i = 0; i < rows.Count; i++)
            {
                string path = "contracts.json.contracts[" + i + "]";
                ContractConfig contract = ContractConfig.FromJson(rows[i], path);
                if (!ids.Add(contract.Id))
                {
                    ConfigFields.Fail(path + ".id", "duplicate contract id '" + contract.Id + "'");
                }

                contracts[i] = contract;
            }

            return new ContractTable(version, Array.AsReadOnly(contracts));
        }

        public static AstronautTable LoadAstronauts(string json)
        {
            JsonValue root = ParseRoot(json, "astronauts.json");
            int version = ReadSchemaVersion(root, "astronauts.json");
            IReadOnlyList<JsonValue> rows = ConfigFields.Array(
                ConfigFields.Required(root, "astronauts", "astronauts.json"), "astronauts.json.astronauts");
            if (rows.Count == 0)
            {
                ConfigFields.Fail("astronauts.json.astronauts", "must contain at least one astronaut class");
            }

            var astronauts = new AstronautConfig[rows.Count];
            var ids = new HashSet<string>(StringComparer.Ordinal);
            for (int i = 0; i < rows.Count; i++)
            {
                string path = "astronauts.json.astronauts[" + i + "]";
                AstronautConfig astronaut = AstronautConfig.FromJson(rows[i], path);
                if (!ids.Add(astronaut.Id))
                {
                    ConfigFields.Fail(path + ".id", "duplicate astronaut id '" + astronaut.Id + "'");
                }

                astronauts[i] = astronaut;
            }

            return new AstronautTable(version, Array.AsReadOnly(astronauts));
        }

        private static JsonValue ParseRoot(string json, string fileName)
        {
            if (json == null)
            {
                throw new ArgumentNullException(nameof(json));
            }

            JsonValue root = JsonParser.Parse(json);
            return ConfigFields.Object(root, fileName);
        }

        private static int ReadSchemaVersion(JsonValue root, string fileName)
        {
            JsonValue versionNode = ConfigFields.Optional(root, "schemaVersion");
            if (versionNode == null)
            {
                return CurrentSchemaVersion;
            }

            int version;
            try
            {
                version = versionNode.GetInt32();
            }
            catch (ConfigException exception)
            {
                throw new ConfigException(fileName + ".schemaVersion: " + exception.Message, exception);
            }

            if (version != CurrentSchemaVersion)
            {
                ConfigFields.Fail(fileName + ".schemaVersion",
                    "unsupported schema version " + version + "; expected " + CurrentSchemaVersion);
            }

            return version;
        }
    }
}
