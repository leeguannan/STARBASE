using System;
using YooAsset;

namespace Starbase.Platform
{
    /// <summary>
    /// Owns the player/editor provider choice. Editor Play uses YooAsset's real virtual
    /// bundles and manifest from a simulated build. Web players read the built package
    /// by its pinned version through YooAsset's web server file system.
    /// </summary>
    public static class YooAssetRuntime
    {
        public const string PackageName = "Spaceport";
        public const string EditorPackageVersion = "Simulate";
        public const string PlayerPackageVersion = "v1";

        public static IAssetService CreateForCurrentPlatform()
        {
#if UNITY_EDITOR
            PackageBuildResult build = EditorSimulateBuildInvoker.Build(
                PackageName, (int)EBundleType.VirtualAssetBundle);
            if (build == null || string.IsNullOrEmpty(build.PackageRootDirectory))
            {
                throw new InvalidOperationException("YooAsset did not produce an editor simulate package.");
            }
            var editorOptions = new EditorSimulateModeOptions
            {
                EditorFileSystemParameters = FileSystemParameters.CreateDefaultEditorFileSystemParameters(build.PackageRootDirectory),
            };
            return new YooAssetPackageService(
                PackageName, editorOptions,
                new LoadPackageManifestOptions(EditorPackageVersion, 60));
#else
            var webOptions = new WebPlayModeOptions
            {
                WebServerFileSystemParameters = FileSystemParameters.CreateDefaultWebServerFileSystemParameters(),
            };
            return new YooAssetPackageService(
                PackageName, webOptions,
                new LoadPackageManifestOptions(PlayerPackageVersion, 60));
#endif
        }
    }
}
