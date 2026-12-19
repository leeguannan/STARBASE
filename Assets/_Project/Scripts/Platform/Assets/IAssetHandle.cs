using System;

namespace Starbase.Platform
{
    /// <summary>A caller-owned load ticket; release it when the resource is no longer used.</summary>
    public interface IAssetHandle
    {
        /// <summary>
        /// Raised once the underlying operation is ready. Subscribing to an already
        /// completed handle invokes the subscriber immediately on the main thread.
        /// </summary>
        event Action<IAssetHandle> Completed;
        string Location { get; }
        bool IsDone { get; }
        float Progress { get; }
        bool IsValid { get; }
        UnityEngine.Object AssetObject { get; }
        TAsset GetAssetObject<TAsset>() where TAsset : UnityEngine.Object;
        void Release();
    }
}
