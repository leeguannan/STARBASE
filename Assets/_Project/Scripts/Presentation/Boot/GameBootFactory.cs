using System;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Simulation.Pipeline;

namespace Starbase.Presentation.Boot
{
    /// <summary>The immutable text documents fetched asynchronously before any simulation is constructed.</summary>
    public sealed class GameConfigDocuments
    {
        public GameConfigDocuments(string rocketsJson, string facilitiesJson, string milestonesJson, string pipelineJson, string presentationJson, string astronautsJson = null, string contractsJson = null)
        {
            if ((astronautsJson == null) != (contractsJson == null)) { throw new ArgumentException("Astronaut and contract documents must be supplied together."); }
            AstronautsJson = astronautsJson;
            ContractsJson = contractsJson;
            RocketsJson = rocketsJson ?? throw new ArgumentNullException(nameof(rocketsJson));
            FacilitiesJson = facilitiesJson ?? throw new ArgumentNullException(nameof(facilitiesJson));
            MilestonesJson = milestonesJson ?? throw new ArgumentNullException(nameof(milestonesJson));
            PipelineJson = pipelineJson ?? throw new ArgumentNullException(nameof(pipelineJson));
            PresentationJson = presentationJson ?? throw new ArgumentNullException(nameof(presentationJson));
        }
        public string RocketsJson { get; private set; }
        public string FacilitiesJson { get; private set; }
        public string MilestonesJson { get; private set; }
        public string PipelineJson { get; private set; }
        public string PresentationJson { get; private set; }
        public string AstronautsJson { get; private set; }
        public string ContractsJson { get; private set; }
    }

    /// <summary>Pure C# composition root: document text in, wired simulation and presentation rules out.</summary>
    public static class GameBootFactory
    {
        public static PipelineOrchestrator CreateOrchestrator(GameConfigDocuments documents, out PresentationRules presentationRules, IRandomSource random = null)
        {
            if (documents == null) { throw new ArgumentNullException(nameof(documents)); }
            presentationRules = ConfigLoader.LoadPresentationRules(documents.PresentationJson);
            RocketTable rockets = ConfigLoader.LoadRockets(documents.RocketsJson);
            FacilityTable facilities = ConfigLoader.LoadFacilities(documents.FacilitiesJson);
            MilestoneTable milestones = ConfigLoader.LoadMilestones(documents.MilestonesJson);
            PipelineRules pipeline = ConfigLoader.LoadPipelineRules(documents.PipelineJson);
            string unlocked = presentationRules.Runtime.AutoUnlockMilestoneId;
            if (unlocked.Length > 0 && !HasMilestone(milestones, unlocked))
            {
                throw new ConfigException("presentation.json.runtime.autoUnlockMilestoneId references unknown milestone '" + unlocked + "'.");
            }
            AstronautTable astronauts = documents.AstronautsJson != null ? ConfigLoader.LoadAstronauts(documents.AstronautsJson) : null;
            ContractTable contracts = documents.ContractsJson != null ? ConfigLoader.LoadContracts(documents.ContractsJson) : null;
            EconomyState economy = new EconomyState(BigDouble.FromLong(presentationRules.Runtime.StartingFunds));
            PipelineOrchestrator orchestrator = new PipelineOrchestrator(rockets, facilities, pipeline, milestones, economy, random, null, astronauts, contracts, legacyStarport: false);
            if (unlocked.Length > 0) { orchestrator.UnlockMilestone(unlocked); }
            orchestrator.SelectRocket(presentationRules.Runtime.StartRocketTier);
            return orchestrator;
        }

        private static bool HasMilestone(MilestoneTable milestones, string id)
        {
            for (int i = 0; i < milestones.Milestones.Count; i++)
            {
                if (string.Equals(milestones.Milestones[i].Id, id, StringComparison.Ordinal)) { return true; }
            }
            return false;
        }
    }
}
