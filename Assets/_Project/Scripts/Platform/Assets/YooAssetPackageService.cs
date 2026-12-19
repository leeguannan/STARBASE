using System;
using System.Collections.Generic;
using YooAsset;

namespace Starbase.Platform
{
    /// <summary>
    /// YooAsset 3.x adapter for a single package. The bootstrap composition root supplies
    /// WebPlayMode options (including the WeChat file system configured by the sample).
    /// All operations are driven by YooAsset's main-thread scheduler.
    /// </summary>
    public sealed class YooAssetPackageService : IAssetService
    {
        private readonly string _packageName;
        private readonly InitializePackageOptions _initializeOptions;
        private readonly LoadPackageManifestOptions _manifestOptions;
        private readonly List<Action<AssetOperationResult>> _initializeCallbacks =
            new List<Action<AssetOperationResult>>();

        private ResourcePackage _package;
        private bool _initializing;
        private bool _initialized;

        public YooAssetPackageService(
            string packageName,
            InitializePackageOptions initializeOptions,
            LoadPackageManifestOptions manifestOptions)
        {
            if (string.IsNullOrWhiteSpace(packageName))
            {
                throw new ArgumentException("Package name must not be null or whitespace.", nameof(packageName));
            }

            _packageName = packageName;
            _initializeOptions = initializeOptions
                ?? throw new ArgumentNullException(nameof(initializeOptions));
            _manifestOptions = manifestOptions;
        }

        public string PackageName => _packageName;
        public bool IsInitialized => _initialized;

        public void Initialize(Action<AssetOperationResult> onComplete)
        {
            if (_initialized)
            {
                onComplete?.Invoke(AssetOperationResult.Success());
                return;
            }

            if (onComplete != null)
            {
                _initializeCallbacks.Add(onComplete);
            }

            if (_initializing)
            {
                return;
            }

            _initializing = true;
            try
            {
                if (!YooAssets.IsInitialized)
                {
                    YooAssets.Initialize();
                }

                if (!YooAssets.TryGetPackage(_packageName, out _package))
                {
                    _package = YooAssets.CreatePackage(_packageName);
                }

                if (_package.InitializeStatus == EOperationStatus.Succeeded)
                {
                    BeginManifestLoad();
                    return;
                }

                InitializePackageOperation operation = _package.InitializePackageAsync(_initializeOptions);
                if (operation == null)
                {
                    CompleteInitialization(AssetOperationResult.Failure("YooAsset returned no initialize operation."));
                    return;
                }

                operation.Completed += HandlePackageInitialized;
            }
            catch (Exception error)
            {
                CompleteInitialization(AssetOperationResult.Failure(error.Message));
            }
        }

        public IAssetHandle LoadAssetAsync<TAsset>(string location, uint priority = 0)
            where TAsset : UnityEngine.Object
        {
            if (string.IsNullOrWhiteSpace(location))
            {
                throw new ArgumentException("Asset location must not be null or whitespace.", nameof(location));
            }

            EnsureInitialized();
            AssetHandle handle = _package.LoadAssetAsync<TAsset>(location, priority);
            if (handle == null)
            {
                throw new InvalidOperationException(
                    string.Concat("YooAsset returned no handle for location '", location, "'."));
            }

            return new YooAssetHandle(handle, location);
        }

        public void UnloadUnusedAssets(Action<AssetOperationResult> onComplete)
        {
            if (!_initialized || _package == null)
            {
                onComplete?.Invoke(AssetOperationResult.Failure("Asset package is not initialized."));
                return;
            }

            try
            {
                UnloadUnusedAssetsOperation operation = _package.UnloadUnusedAssetsAsync();
                if (operation == null)
                {
                    onComplete?.Invoke(AssetOperationResult.Failure("YooAsset returned no unload operation."));
                    return;
                }

                operation.Completed += completed =>
                    onComplete?.Invoke(ToResult(completed));
            }
            catch (Exception error)
            {
                onComplete?.Invoke(AssetOperationResult.Failure(error.Message));
            }
        }

        private void HandlePackageInitialized(AsyncOperationBase operation)
        {
            if (operation.Status != EOperationStatus.Succeeded)
            {
                CompleteInitialization(AssetOperationResult.Failure(operation.Error));
                return;
            }

            BeginManifestLoad();
        }

        private void BeginManifestLoad()
        {
            try
            {
                LoadPackageManifestOperation manifestOperation =
                    _package.LoadPackageManifestAsync(_manifestOptions);
                if (manifestOperation == null)
                {
                    CompleteInitialization(AssetOperationResult.Failure("YooAsset returned no manifest operation."));
                    return;
                }

                manifestOperation.Completed += HandleManifestLoaded;
            }
            catch (Exception error)
            {
                CompleteInitialization(AssetOperationResult.Failure(error.Message));
            }
        }

        private void HandleManifestLoaded(AsyncOperationBase operation)
        {
            CompleteInitialization(ToResult(operation));
        }

        private void CompleteInitialization(AssetOperationResult result)
        {
            _initializing = false;
            _initialized = result.Succeeded;
            // YooAsset keeps its initialization operation after a manifest failure. The next
            // attempt checks InitializeStatus and resumes from the manifest without reinitializing.

            Action<AssetOperationResult>[] callbacks = _initializeCallbacks.ToArray();
            _initializeCallbacks.Clear();
            for (int index = 0; index < callbacks.Length; index++)
            {
                callbacks[index]?.Invoke(result);
            }
        }

        private void EnsureInitialized()
        {
            if (!_initialized || _package == null || !_package.PackageValid)
            {
                throw new InvalidOperationException(
                    string.Concat("Asset package '", _packageName, "' is not initialized."));
            }
        }

        private static AssetOperationResult ToResult(AsyncOperationBase operation)
        {
            return operation.Status == EOperationStatus.Succeeded
                ? AssetOperationResult.Success()
                : AssetOperationResult.Failure(operation.Error);
        }

        private sealed class YooAssetHandle : IAssetHandle
        {
            private readonly AssetHandle _handle;
            private bool _released;
            private Action<IAssetHandle> _completed;

            public YooAssetHandle(AssetHandle handle, string location)
            {
                _handle = handle;
                Location = location;
                _handle.Completed += HandleNativeCompleted;
            }

            public event Action<IAssetHandle> Completed
            {
                add
                {
                    if (value == null || _released)
                    {
                        return;
                    }

                    _completed += value;
                    if (_handle.IsDone)
                    {
                        value(this);
                    }
                }
                remove
                {
                    _completed -= value;
                }
            }

            public string Location { get; }
            public bool IsDone => !_released && _handle.IsDone;
            public float Progress => _released ? 0f : _handle.Progress;
            public bool IsValid => !_released && _handle.IsValid;
            public UnityEngine.Object AssetObject => _released ? null : _handle.AssetObject;

            public TAsset GetAssetObject<TAsset>() where TAsset : UnityEngine.Object
            {
                return _released ? null : _handle.GetAssetObject<TAsset>();
            }

            public void Release()
            {
                if (_released)
                {
                    return;
                }

                _released = true;
                _handle.Release();
            }

            private void HandleNativeCompleted(AssetHandle handle)
            {
                if (_released)
                {
                    return;
                }

                Action<IAssetHandle> handler = _completed;
                if (handler != null)
                {
                    handler(this);
                }
            }
        }
    }
}
