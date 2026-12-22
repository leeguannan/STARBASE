using System;
using System.Collections.Generic;
using System.IO;
using Starbase.Platform;
using UnityEditor;
using UnityEngine;
using YooAsset;
using YooAsset.Editor;

namespace Starbase.EditorTools
{
    /// <summary>Creates the source-backed collector and validates a real YooAsset package.</summary>
    public static class StarbaseYooAssetPackageBuilder
    {
        private const string SettingsPath = "Assets/_Project/Settings/YooAssetCollector.asset";
        private const string ConfigFolder = "Assets/_Project/Configs";
        private const string GroupName = "BootConfigs";

        [MenuItem("STARBASE/YooAsset/Prepare Editor Package")]
        public static void PrepareEditorPackage()
        {
            EnsureCollectorSetting();
            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();
            PackageBuildResult result = EditorSimulateBuildInvoker.Build(
                YooAssetRuntime.PackageName, (int)EBundleType.VirtualAssetBundle);
            if (result == null || string.IsNullOrEmpty(result.PackageRootDirectory))
            {
                throw new InvalidOperationException("YooAsset editor package build returned no root directory.");
            }
            Debug.Log("[STARBASE-YOO] Editor package ready root=" + result.PackageRootDirectory);
        }

        [MenuItem("STARBASE/YooAsset/Build Player Package")]
        public static void BuildPlayerPackage()
        {
            EnsureCollectorSetting();
            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();
            string projectPath = Path.GetDirectoryName(Application.dataPath);
            string bundledRoot = Path.Combine(Application.dataPath, "StreamingAssets");
            Directory.CreateDirectory(bundledRoot);
            var parameters = new LegacyBuildParameters
            {
                BuildOutputRoot = Path.Combine(projectPath, "Bundles", "MiniGame"),
                BundledFileRoot = bundledRoot,
                BuildPipeline = EBuildPipeline.LegacyBuildPipeline.ToString(),
                BuildBundleType = (int)EBundleType.AssetBundle,
                BuildTarget = BuildTarget.WeixinMiniGame,
                PackageName = YooAssetRuntime.PackageName,
                PackageVersion = YooAssetRuntime.PlayerPackageVersion,
                EnableSharePackRule = true,
                VerifyBuildingResult = true,
                FileNameStyle = EFileNameStyle.HashName,
                BundledCopyOption = EBundledCopyOption.None,
                CompressOption = ECompressOption.Uncompressed,
                ClearBuildCacheFiles = true,
                UseAssetDependencyDB = true,
            };
            BuildResult result = new LegacyBuildPipeline().Run(parameters, true);
            if (!result.Success) { throw new InvalidOperationException(result.ErrorInfo); }
            string destination = Path.Combine(bundledRoot, "yoo", YooAssetRuntime.PackageName);
            if (Directory.Exists(destination)) { Directory.Delete(destination, true); }
            Directory.CreateDirectory(destination);
            string source = result.OutputPackageDirectory;
            foreach (string file in Directory.GetFiles(source, "*", SearchOption.AllDirectories))
            {
                string relative = file.Substring(source.Length).TrimStart(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
                string target = Path.Combine(destination, relative);
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                File.Copy(file, target, true);
            }
            AssetDatabase.Refresh();
            Debug.Log("[STARBASE-YOO] Player package ready source=" + source + " destination=" + destination);
        }

        public const string EmbeddedConfigFolder = "Assets/_Project/Resources/Yoo/Boot";

        /// <summary>Keeps the player's embedded boot documents byte-identical to their authored sources.</summary>
        public static void EnsureEmbeddedBootConfigs()
        {
            string source = Path.GetFullPath(ConfigFolder);
            string destination = Path.GetFullPath(EmbeddedConfigFolder);
            Directory.CreateDirectory(destination);
            bool changed = false;
            foreach (string file in Directory.GetFiles(source, "*.json", SearchOption.TopDirectoryOnly))
            {
                string target = Path.Combine(destination, Path.GetFileName(file));
                if (!File.Exists(target) || !string.Equals(File.ReadAllText(file), File.Exists(target) ? File.ReadAllText(target) : null, StringComparison.Ordinal))
                {
                    File.Copy(file, target, true);
                    changed = true;
                }
            }
            if (changed) { AssetDatabase.Refresh(); }
        }

        public static void EnsureCollectorSetting()
        {
            BundleCollectorSetting setting = AssetDatabase.LoadAssetAtPath<BundleCollectorSetting>(SettingsPath);
            if (setting == null)
            {
                setting = ScriptableObject.CreateInstance<BundleCollectorSetting>();
                AssetDatabase.CreateAsset(setting, SettingsPath);
            }

            BundleCollectorPackage package = setting.Packages.Find(item => item.PackageName == YooAssetRuntime.PackageName);
            if (package == null)
            {
                package = new BundleCollectorPackage
                {
                    PackageName = YooAssetRuntime.PackageName,
                    PackageDesc = "Spaceport boot configuration documents",
                    EnableAddressable = true,
                    SupportExtensionless = false,
                    LocationToLower = false,
                    IncludeAssetGUID = false,
                    AutoCollectShaders = false,
                };
                setting.Packages.Add(package);
            }
            package.EnableAddressable = true;
            package.AutoCollectShaders = false;

            BundleCollectorGroup group = package.Groups.Find(item => item.GroupName == GroupName);
            if (group == null)
            {
                group = new BundleCollectorGroup { GroupName = GroupName, GroupDesc = "Versioned JSON assets" };
                package.Groups.Add(group);
            }

            string guid = AssetDatabase.AssetPathToGUID(ConfigFolder);
            if (string.IsNullOrEmpty(guid))
            {
                throw new InvalidOperationException("YooAsset collector folder is missing: " + ConfigFolder);
            }
            BundleCollector collector = group.Collectors.Find(item => item.CollectPath == ConfigFolder);
            if (collector == null)
            {
                collector = new BundleCollector();
                group.Collectors.Add(collector);
            }
            collector.CollectPath = ConfigFolder;
            collector.CollectorGUID = guid;
            collector.CollectorType = ECollectorType.MainAssetCollector;
            collector.AddressRuleName = "AddressByFileName";
            collector.PackRuleName = "PackDirectory";
            collector.FilterRuleName = "CollectAll";
            EditorUtility.SetDirty(setting);
        }
    }
}
