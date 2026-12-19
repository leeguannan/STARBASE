using System;
using Starbase.Data.Configuration;
using Starbase.Presentation.Boot;
using Starbase.Simulation.Pipeline;
using UnityEngine;

namespace Starbase.Presentation.Runtime
{
    /// <summary>
    /// Scene composition for the embedded M1 milestone. The installer wires the five immutable
    /// TextAssets; no file IO occurs at runtime. The asynchronous YooAsset path lives in
    /// AsynchronousBootstrap and can replace this entry when remote packages are published.
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class SpaceportSceneEntry : MonoBehaviour
    {
        [SerializeField] private SpaceportRuntime _runtime;
        [SerializeField] private TextAsset _rockets;
        [SerializeField] private TextAsset _facilities;
        [SerializeField] private TextAsset _milestones;
        [SerializeField] private TextAsset _pipeline;
        [SerializeField] private TextAsset _presentation;
        private PipelineOrchestrator _orchestrator;
        private bool _started;

        public PipelineOrchestrator Orchestrator { get { return _orchestrator; } }

        private void Start()
        {
            if (_started) { return; }
            _started = true;
            try
            {
                if (_runtime == null) { throw new InvalidOperationException("SpaceportRuntime is not assigned."); }
                if (_rockets == null || _facilities == null || _milestones == null || _pipeline == null || _presentation == null)
                {
                    throw new InvalidOperationException("All five scene config assets must be assigned.");
                }
                var documents = new GameConfigDocuments(_rockets.text, _facilities.text, _milestones.text, _pipeline.text, _presentation.text);
                PresentationRules rules;
                _orchestrator = GameBootFactory.CreateOrchestrator(documents, out rules);
                _runtime.Prepare(rules);
                _runtime.Bind(_orchestrator);
            }
            catch (Exception exception)
            {
                Debug.LogException(exception, this);
                enabled = false;
            }
        }
    }
}
