using System;
using UnityEngine;

namespace Starbase.Platform
{
    /// <summary>
    /// Player-side boot configuration transport. The JSON documents are compiled into
    /// Resources by the player build, so initialization and loads never issue HTTP,
    /// WXGameKit, or StreamingAssets requests. Editor play mode continues to use YooAsset.
    /// </summary>
    public sealed class EmbeddedConfigAssetService : IAssetService
    {
        public const string ResourceRoot = "Yoo/Boot/";
        private readonly string _packageName;
        private bool _initialized;

        public EmbeddedConfigAssetService(string packageName)
        {
            if (string.IsNullOrWhiteSpace(packageName)) { throw new ArgumentException("Package name is required.", nameof(packageName)); }
            _packageName = packageName;
        }

        public string PackageName { get { return _packageName; } }
        public bool IsInitialized { get { return _initialized; } }

        public void Initialize(Action<AssetOperationResult> onComplete)
        {
            _initialized = true;
            onComplete?.Invoke(AssetOperationResult.Success());
        }

        public IAssetHandle LoadAssetAsync<TAsset>(string location, uint priority = 0) where TAsset : UnityEngine.Object
        {
            if (string.IsNullOrWhiteSpace(location)) { throw new ArgumentException("Asset location is required.", nameof(location)); }
            if (!_initialized) { throw new InvalidOperationException("Embedded asset package is not initialized."); }
            TextAsset document = Resources.Load<TextAsset>(ResourceRoot + location);
            if (document == null)
            {
                throw new InvalidOperationException("Embedded boot configuration is missing: " + location);
            }
            TAsset asset = document as TAsset;
            if (asset == null)
            {
                throw new InvalidCastException("Embedded boot configuration " + location + " is not a " + typeof(TAsset).Name + ".");
            }
            return new EmbeddedAssetHandle(location, asset);
        }

        public void UnloadUnusedAssets(Action<AssetOperationResult> onComplete)
        {
            // Unity owns Resources lifetime; the bootstrap releases each ticket after parsing.
            onComplete?.Invoke(AssetOperationResult.Success());
        }

        private sealed class EmbeddedAssetHandle : IAssetHandle
        {
            private readonly UnityEngine.Object _asset;
            private bool _released;
            public EmbeddedAssetHandle(string location, UnityEngine.Object asset) { Location = location; _asset = asset; IsDone = true; Progress = 1f; }
            public event Action<IAssetHandle> Completed { add { if (value != null) { value(this); } } remove { } }
            public string Location { get; private set; }
            public bool IsDone { get; private set; }
            public float Progress { get; private set; }
            public bool IsValid { get { return !_released && _asset != null; } }
            public UnityEngine.Object AssetObject { get { return _released ? null : _asset; } }
            public T GetAssetObject<T>() where T : UnityEngine.Object { return _released ? null : _asset as T; }
            public void Release() { _released = true; }
        }

    }
}
