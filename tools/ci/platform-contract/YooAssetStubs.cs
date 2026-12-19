using System;
using System.Collections.Generic;

// Compile-time facade of the YooAsset 3.0.7 public surface consumed by
// YooAssetPackageService. It models operation completion, handles and failures.
namespace YooAsset
{
    public enum EOperationStatus
    {
        None,
        Processing,
        Succeeded,
        Failed,
    }

    public abstract class AsyncOperationBase
    {
        public EOperationStatus Status { get; private set; }
        public string Error { get; private set; } = "";
        public event Action<AsyncOperationBase> Completed;

        public void Complete(EOperationStatus status, string error = "")
        {
            Status = status;
            Error = error ?? "";
            Completed?.Invoke(this);
        }
    }

    public abstract class InitializePackageOptions
    {
    }

    public sealed class WebPlayModeOptions : InitializePackageOptions
    {
    }

    public readonly struct LoadPackageManifestOptions
    {
        public LoadPackageManifestOptions(string packageVersion)
        {
            PackageVersion = packageVersion;
        }

        public string PackageVersion { get; }
    }

    public sealed class InitializePackageOperation : AsyncOperationBase
    {
    }

    public sealed class LoadPackageManifestOperation : AsyncOperationBase
    {
    }

    public sealed class UnloadUnusedAssetsOperation : AsyncOperationBase
    {
    }

    public sealed class AssetHandle
    {
        private Action<AssetHandle> _completed;
        public bool IsDone { get; set; }
        public bool IsValid { get; set; }
        public float Progress { get; set; }
        public UnityEngine.Object AssetObject { get; set; }
        public int ReleaseCalls { get; private set; }

        // Mirrors YooAsset 3.0.7: late subscribers are called immediately.
        public event Action<AssetHandle> Completed
        {
            add
            {
                if (!IsValid)
                {
                    throw new InvalidOperationException("asset handle is invalid");
                }

                if (IsDone)
                {
                    value(this);
                }
                else
                {
                    _completed += value;
                }
            }
            remove
            {
                if (!IsValid)
                {
                    throw new InvalidOperationException("asset handle is invalid");
                }

                _completed -= value;
            }
        }

        public void Complete()
        {
            IsDone = true;
            Progress = 1f;
            Action<AssetHandle> handlers = _completed;
            _completed = null;
            if (handlers != null)
            {
                handlers(this);
            }
        }

        public TAsset GetAssetObject<TAsset>() where TAsset : UnityEngine.Object
        {
            return AssetObject as TAsset;
        }

        public void Release()
        {
            ReleaseCalls++;
            IsValid = false;
            _completed = null;
        }
    }

    public sealed class ResourcePackage
    {
        public ResourcePackage(string packageName)
        {
            PackageName = packageName;
        }

        public string PackageName { get; }
        public bool PackageValid { get; set; } = true;
        public EOperationStatus InitializeStatus => LastInitializeOperation == null ? EOperationStatus.None : LastInitializeOperation.Status;
        public int InitializeCalls { get; private set; }
        public int ManifestCalls { get; private set; }
        public int LoadCalls { get; private set; }
        public int UnloadCalls { get; private set; }
        public string LastLocation { get; private set; }
        public uint LastPriority { get; private set; }
        public InitializePackageOptions LastInitializeOptions { get; private set; }
        public LoadPackageManifestOptions LastManifestOptions { get; private set; }

        public InitializePackageOperation LastInitializeOperation { get; private set; }
        public LoadPackageManifestOperation LastManifestOperation { get; private set; }
        public UnloadUnusedAssetsOperation LastUnloadOperation { get; private set; }
        public AssetHandle NextAssetHandle;
        public bool ThrowOnInitialize;
        public bool ThrowOnManifest;
        public bool ThrowOnLoad;
        public bool ThrowOnUnload;
        public bool ReturnNullOnInitialize;
        public bool ReturnNullOnManifest;
        public bool ReturnNullOnUnload;

        public InitializePackageOperation InitializePackageAsync(InitializePackageOptions options)
        {
            InitializeCalls++;
            LastInitializeOptions = options;
            if (ThrowOnInitialize)
            {
                throw new InvalidOperationException("stub package initialization failure");
            }

            LastInitializeOperation = ReturnNullOnInitialize ? null : new InitializePackageOperation();
            return LastInitializeOperation;
        }

        public LoadPackageManifestOperation LoadPackageManifestAsync(LoadPackageManifestOptions options)
        {
            ManifestCalls++;
            LastManifestOptions = options;
            if (ThrowOnManifest)
            {
                throw new InvalidOperationException("stub manifest failure");
            }

            LastManifestOperation = ReturnNullOnManifest ? null : new LoadPackageManifestOperation();
            return LastManifestOperation;
        }

        public AssetHandle LoadAssetAsync<TAsset>(string location, uint priority)
            where TAsset : UnityEngine.Object
        {
            LoadCalls++;
            LastLocation = location;
            LastPriority = priority;
            if (ThrowOnLoad)
            {
                throw new InvalidOperationException("stub asset load failure");
            }

            return NextAssetHandle;
        }

        public UnloadUnusedAssetsOperation UnloadUnusedAssetsAsync()
        {
            UnloadCalls++;
            if (ThrowOnUnload)
            {
                throw new InvalidOperationException("stub unload failure");
            }

            LastUnloadOperation = ReturnNullOnUnload ? null : new UnloadUnusedAssetsOperation();
            return LastUnloadOperation;
        }
    }

    public static class YooAssets
    {
        private static readonly Dictionary<string, ResourcePackage> Registered =
            new Dictionary<string, ResourcePackage>(StringComparer.Ordinal);

        public static bool IsInitialized { get; private set; }
        public static int InitializeCalls { get; private set; }
        public static int CreatePackageCalls { get; private set; }

        public static void Reset()
        {
            Registered.Clear();
            IsInitialized = false;
            InitializeCalls = 0;
            CreatePackageCalls = 0;
        }

        public static void Initialize()
        {
            InitializeCalls++;
            IsInitialized = true;
        }

        public static ResourcePackage CreatePackage(string packageName)
        {
            CreatePackageCalls++;
            ResourcePackage package = new ResourcePackage(packageName);
            Registered.Add(packageName, package);
            return package;
        }

        public static bool TryGetPackage(string packageName, out ResourcePackage package)
        {
            return Registered.TryGetValue(packageName, out package);
        }

        public static ResourcePackage GetRegistered(string packageName)
        {
            return Registered[packageName];
        }
    }
}
