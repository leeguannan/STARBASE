using System;
using System.Collections.Generic;

namespace Starbase.Data.Persistence
{
    public sealed class SaveFormatException : Exception
    {
        public SaveFormatException(string message) : base(message) { }
        public SaveFormatException(string message, Exception inner) : base(message, inner) { }
    }

    public interface ISaveMigration
    {
        int FromVersion { get; }
        int ToVersion { get; }
        void Apply(SaveData save);
    }

    /// <summary>Ordered, in-memory schema upgrades; no I/O and no implicit economy rewards.</summary>
    public sealed class SaveMigrationPipeline
    {
        public const int CurrentVersion = 7;
        private readonly ISaveMigration[] _migrations;

        public SaveMigrationPipeline(IEnumerable<ISaveMigration> migrations)
        {
            if (migrations == null) { throw new ArgumentNullException(nameof(migrations)); }
            var list = new List<ISaveMigration>();
            foreach (ISaveMigration migration in migrations)
            {
                if (migration == null) { throw new ArgumentException("Migration must not be null.", nameof(migrations)); }
                if (migration.ToVersion <= migration.FromVersion)
                {
                    throw new ArgumentException("A migration must advance the schema version.", nameof(migrations));
                }
                list.Add(migration);
            }
            _migrations = list.ToArray();
        }

        public static SaveMigrationPipeline CreateDefault()
        {
            return new SaveMigrationPipeline(new ISaveMigration[]
            {
                new LegacyV0ToV1Migration(), new V1ToV2PrecisionRecoveryMigration(), new V2ToV3CrewedProgramMigration(),
                new V3ToV4CrewProgramMigration(), new V4ToV5OrbitalStationMigration(), new V5ToV6MonetizationMigration(),
                new V6ToV7ProgressiveStarportMigration()
            });
        }

        public SaveData Migrate(SaveData save)
        {
            if (save == null) { throw new ArgumentNullException(nameof(save)); }
            if (save.SchemaVersion < 0 || save.SchemaVersion > CurrentVersion)
            {
                throw new SaveFormatException("Unsupported save schema version " + save.SchemaVersion.ToString() + ".");
            }
            while (save.SchemaVersion < CurrentVersion)
            {
                ISaveMigration next = null;
                for (int i = 0; i < _migrations.Length; i++)
                {
                    if (_migrations[i].FromVersion == save.SchemaVersion) { next = _migrations[i]; break; }
                }
                if (next == null)
                {
                    throw new SaveFormatException("No migration is registered for schema version " + save.SchemaVersion.ToString() + ".");
                }
                if (next.ToVersion > CurrentVersion)
                {
                    throw new SaveFormatException("Migration advances beyond the supported schema.");
                }
                next.Apply(save);
                if (save.SchemaVersion != next.ToVersion)
                {
                    throw new SaveFormatException("Migration did not commit its declared destination version.");
                }
            }
            return save;
        }

        private sealed class LegacyV0ToV1Migration : ISaveMigration
        {
            public int FromVersion { get { return 0; } }
            public int ToVersion { get { return 1; } }
            public void Apply(SaveData save)
            {
                // v0 predates background production. It restores progression only.
                if (save.Offline == null) { save.Offline = new SaveOfflineLedgerData(); }
                save.SchemaVersion = 1;
            }
        }

        private sealed class V1ToV2PrecisionRecoveryMigration : ISaveMigration
        {
            public int FromVersion { get { return 1; } }
            public int ToVersion { get { return 2; } }
            public void Apply(SaveData save)
            {
                if (save.PrecisionRecovery == null) { save.PrecisionRecovery = new SavePrecisionRecoveryData(); }
                save.SchemaVersion = 2;
            }
        }

        private sealed class V2ToV3CrewedProgramMigration : ISaveMigration
        {
            public int FromVersion { get { return 2; } }
            public int ToVersion { get { return 3; } }
            public void Apply(SaveData save)
            {
                // Human rating did not exist before v3. Never adopt an injected section
                // from an older document: every legacy profile starts uncertified.
                save.CrewedProgram = new SaveCrewedProgramData();
                save.SchemaVersion = 3;
            }
        }

        private sealed class V3ToV4CrewProgramMigration : ISaveMigration
        {
            public int FromVersion { get { return 3; } }
            public int ToVersion { get { return 4; } }
            public void Apply(SaveData save)
            {
                // No gifted officers, levels, assignments, contracts or rewards on upgrade.
                save.CrewRoster = new List<SaveAstronautRecordData>();
                save.ContractBoard = new SaveContractBoardData();
                save.SchemaVersion = 4;
            }
        }

        private sealed class V4ToV5OrbitalStationMigration : ISaveMigration
        {
            public int FromVersion { get { return 4; } }
            public int ToVersion { get { return 5; } }
            public void Apply(SaveData save)
            {
                // No gifted modules, berths, production history or unearned offline rewards.
                save.OrbitalStation = new SaveOrbitalStationData
                {
                    Modules = new List<SaveStationModuleData>
                    {
                        new SaveStationModuleData { ModuleId = "core_module", Status = 0 },
                        new SaveStationModuleData { ModuleId = "solar_array", Status = 0 },
                        new SaveStationModuleData { ModuleId = "science_lab", Status = 0 },
                        new SaveStationModuleData { ModuleId = "docking_port", Status = 0 }
                    }
                };
                if (save.Offline != null && save.Offline.Pending != null)
                {
                    save.Offline.Pending.BaseScience = 0.0;
                    save.Offline.Pending.BaseReputation = 0.0;
                }
                save.SchemaVersion = 5;
            }
        }

        private sealed class V5ToV6MonetizationMigration : ISaveMigration
        {
            public int FromVersion { get { return 5; } }
            public int ToVersion { get { return 6; } }
            public void Apply(SaveData save)
            {
                // Legacy profiles start with zero overclock time, haptics on, empty invite
                // attribution and zero lifetime reward/share counters. Nothing is gifted.
                save.Monetization = new SaveMonetizationData();
                save.SchemaVersion = 6;
            }
        }

        private sealed class V6ToV7ProgressiveStarportMigration : ISaveMigration
        {
            public int FromVersion { get { return 6; } }
            public int ToVersion { get { return 7; } }
            public void Apply(SaveData save)
            {
                // v6 always rendered the whole spaceport. Preserve that investment by treating
                // every legacy facility as built; fresh profiles start with the pad ledger only.
                save.Starport = new SaveStarportData();
                string[] ids = { "launch_pad", "manufacturing", "assembly", "propellant", "offshore" };
                save.Starport.BuiltFacilityIds.Clear();
                save.Starport.UpgradeTiers.Clear();
                for (int i = 0; i < ids.Length; i++)
                {
                    save.Starport.BuiltFacilityIds.Add(ids[i]);
                    save.Starport.UpgradeTiers.Add(0);
                }
                save.SchemaVersion = 7;
            }
        }
    }
}
