using System;
using Starbase.Data.Configuration;
using Starbase.Platform;
using Starbase.Presentation.Boot;
using Starbase.Simulation.Pipeline;
using UnityEngine;

namespace Starbase.Presentation.Runtime
{
    /// <summary>
    /// Scene composition root. A real YooAsset package supplies the five immutable config
    /// documents; simulation and presentation are constructed only after all assets arrive.
    /// The serialized TextAssets remain as editor authoring references, not runtime input.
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
        private AsynchronousBootstrap _bootstrap;
        private bool _started;

        public PipelineOrchestrator Orchestrator { get { return _bootstrap != null ? _bootstrap.Orchestrator : _orchestrator; } }
        public bool IsReady { get { return _bootstrap != null && _bootstrap.IsReady; } }
        public bool BootFailed { get; private set; }
        public string LastError { get; private set; }

        private void Start()
        {
            if (_started) { return; }
            _started = true;
            try
            {
                if (_runtime == null) { throw new InvalidOperationException("SpaceportRuntime is not assigned."); }
                _bootstrap = gameObject.AddComponent<AsynchronousBootstrap>();
                _bootstrap.OnBootCompleted += HandleBootCompleted;
                _bootstrap.OnBootFailed += HandleBootFailed;
                _bootstrap.Begin(YooAssetRuntime.CreateForCurrentPlatform(), _runtime, PlatformServiceRuntime.CreateForCurrentPlatform());
            }
            catch (Exception exception)
            {
                BootFailed = true;
                LastError = exception.Message;
                Debug.LogException(exception, this);
                enabled = false;
            }
        }

        private void HandleBootCompleted(PipelineOrchestrator orchestrator)
        {
            _orchestrator = orchestrator;
            BootFailed = false;
            LastError = null;
        }

        private void HandleBootFailed(string message)
        {
            BootFailed = true;
            LastError = message;
        }
    }
}
