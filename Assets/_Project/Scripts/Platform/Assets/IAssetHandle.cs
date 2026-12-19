namespace Starbase.Platform
{
    /// <summary>A caller-owned load ticket; release it when the resource is no longer used.</summary>
    public interface IAssetHandle
    {
        string Location { get; }
        bool IsDone { get; }
        float Progress { get; }
        bool IsValid { get; }
        UnityEngine.Object AssetObject { get; }
        TAsset GetAssetObject<TAsset>() where TAsset : UnityEngine.Object;
        void Release();
    }
}
