using System;
using System.Collections.Generic;
using Starbase.Data.Configuration;
using Starbase.Gameplay;
using Starbase.Platform;
using Starbase.Presentation.Boot;
using Starbase.Simulation.Pipeline;
using TMPro;
using UnityEngine;

namespace Starbase.Presentation.Runtime
{
    /// <summary>
    /// Non-blocking composition entry. Config documents and the YooAsset package load through Platform
    /// callbacks; the stage is built only after every resource is ready, then the first simulation tick runs.
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class AsynchronousBootstrap : MonoBehaviour
    {
        private static readonly string[] ConfigNames = { "rockets", "facilities", "milestones", "pipeline", "presentation", "astronauts", "contracts" };
        [SerializeField] private SpaceportRuntime _runtime;
        private readonly List<IAssetHandle> _handles = new List<IAssetHandle>(ConfigNames.Length);
        private readonly string[] _texts = new string[ConfigNames.Length];
        private IAssetService _assets;
        private IPlatformService _platform;
        private Action<AssetOperationResult> _initializeCallback;
        private Action<IAssetHandle> _loadCallback;
        private int _remaining;
        private bool _disposed;
        private bool _bootStarted;
        private bool _failed;
        private bool _platformReady;

        public event Action<PipelineOrchestrator> OnBootCompleted;
        public event Action<string> OnBootFailed;
        public bool IsReady { get; private set; }
        public PipelineOrchestrator Orchestrator { get; private set; }
        public SaveManager SaveManager { get; private set; }
        public IPlatformService Platform { get { return _platform; } }
        /// <summary>Optional deterministic entropy supplied by a play-mode harness before boot completes.</summary>
        public IRandomSource RandomSource { get; set; }

        public void Begin(IAssetService assets, SpaceportRuntime runtime)
        {
            Begin(assets, runtime, PlatformServiceRuntime.CreateForCurrentPlatform());
        }

        public void Begin(IAssetService assets, SpaceportRuntime runtime, IPlatformService platform)
        {
            if (_bootStarted) { throw new InvalidOperationException("Bootstrap has already started."); }
            _assets = assets ?? throw new ArgumentNullException(nameof(assets));
            _runtime = runtime ?? throw new ArgumentNullException(nameof(runtime));
            _platform = platform ?? throw new ArgumentNullException(nameof(platform));
            _bootStarted = true;
            _initializeCallback = HandleAssetsInitialized;
            _loadCallback = HandleConfigLoaded;
            try { _platform.Initialize(HandlePlatformReady); }
            catch (Exception exception) { Fail(exception.Message); }
        }

        private void HandlePlatformReady()
        {
            if (_disposed || _failed || IsReady || _platformReady) { return; }
            _platformReady = true;
            if (_assets.IsInitialized) { HandleAssetsInitialized(AssetOperationResult.Success()); }
            else { _assets.Initialize(_initializeCallback); }
        }

        private void HandleAssetsInitialized(AssetOperationResult result)
        {
            if (_disposed) { return; }
            if (!result.Succeeded) { Fail(result.Error.Length > 0 ? result.Error : "Asset package initialization failed."); return; }
            _remaining = ConfigNames.Length;
            try
            {
                for (int i = 0; i < ConfigNames.Length; i++)
                {
                    IAssetHandle handle = _assets.LoadAssetAsync<TextAsset>(ConfigNames[i]);
                    if (handle == null) { Fail("Asset loader returned no handle for " + ConfigNames[i] + "."); return; }
                    _handles.Add(handle);
                    handle.Completed += _loadCallback;
                }
            }
            catch (Exception exception) { Fail(exception.Message); }
        }

        private void HandleConfigLoaded(IAssetHandle handle)
        {
            if (_disposed || IsReady || _failed) { return; }
            int index = _handles.IndexOf(handle);
            if (index < 0) { return; }
            try
            {
                if (!handle.IsValid) { Fail("Loaded handle is invalid: " + handle.Location); return; }
                TextAsset document = handle.GetAssetObject<TextAsset>();
                if (document == null) { Fail("Config document is not a TextAsset: " + handle.Location); return; }
                _texts[index] = document.text;
                _remaining--;
                if (_remaining == 0) { CompleteBoot(); }
            }
            catch (Exception exception) { Fail(exception.Message); }
        }

        private void CompleteBoot()
        {
            try
            {
                GameConfigDocuments documents = new GameConfigDocuments(_texts[0], _texts[1], _texts[2], _texts[3], _texts[4], _texts[5], _texts[6]);
                PresentationRules presentation;
                PipelineOrchestrator orchestrator = GameBootFactory.CreateOrchestrator(documents, out presentation, RandomSource);
                ConfigureRewardedPlacements(_platform, orchestrator.Rules.Monetization);
                _runtime.Prepare(presentation);
                SaveManager saveManager = new SaveManager(orchestrator, _platform, presentation);
                _runtime.Bind(orchestrator, saveManager, _platform);
                SaveManager = saveManager;
                saveManager.Start();
                Orchestrator = orchestrator;
                IsReady = true;
                ReleaseHandles();
                Action<PipelineOrchestrator> completed = OnBootCompleted;
                if (completed != null) { completed(orchestrator); }
            }
            catch (Exception exception) { Fail(exception.Message); }
        }

        /// <summary>
        /// Bridges external monetization.adUnitIds to a vendor host before gameplay can request an ad.
        /// Empty entries are intentionally omitted by the host, so an unconfigured placement stays Unavailable.
        /// </summary>
        private static void ConfigureRewardedPlacements(IPlatformService platform, MonetizationConfig monetization)
        {
            IRewardedPlacementConfigurator configurator = platform as IRewardedPlacementConfigurator;
            if (configurator == null || monetization == null) { return; }
            Dictionary<string, string> mapping = new Dictionary<string, string>(RewardPlacements.All.Length, StringComparer.Ordinal);
            for (int i = 0; i < RewardPlacements.All.Length; i++)
            {
                string placement = RewardPlacements.All[i];
                mapping[placement] = monetization.AdUnitId(placement);
            }
            configurator.ConfigureAdUnits(mapping);
        }

        private void Fail(string message)
        {
            if (_disposed || _failed || IsReady) { return; }
            _failed = true;
            ReleaseHandles();
            Debug.LogError("[STARBASE] Bootstrap failed: " + message);
            Action<string> failed = OnBootFailed;
            if (failed != null) { failed(message); }
        }

        private void ReleaseHandles()
        {
            for (int i = 0; i < _handles.Count; i++)
            {
                IAssetHandle handle = _handles[i];
                if (handle != null) { handle.Completed -= _loadCallback; handle.Release(); }
            }
            _handles.Clear();
            if (_assets != null) { _assets = null; }
        }

        private void OnDestroy()
        {
            _disposed = true;
            ReleaseHandles();
        }
    }
}
