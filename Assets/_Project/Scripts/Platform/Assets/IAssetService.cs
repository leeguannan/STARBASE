using System;

namespace Starbase.Platform
{
    /// <summary>
    /// Resource boundary for game code. Implementations own packaging, manifests and
    /// reference counting so outer layers never bind to YooAsset types.
    /// </summary>
    public interface IAssetService
    {
        string PackageName { get; }
        bool IsInitialized { get; }

        /// <summary>Initializes the package and loads its manifest; completion is main-thread only.</summary>
        void Initialize(Action<AssetOperationResult> onComplete);

        /// <summary>Starts an asynchronous typed load; release the returned ticket after use.</summary>
        IAssetHandle LoadAssetAsync<TAsset>(string location, uint priority = 0)
            where TAsset : UnityEngine.Object;

        /// <summary>Releases only unreferenced resources; completion is main-thread only.</summary>
        void UnloadUnusedAssets(Action<AssetOperationResult> onComplete);
    }
}
