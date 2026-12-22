using System;
using UnityEditor;
using UnityEngine;

namespace Starbase.EditorTools
{
    /// <summary>Batch entry points that require the default editor assembly's YooAsset helpers.</summary>
    public static class StarbaseReleasePipeline
    {
        public static void RefreshYooAssetsAndExit()
        {
            int exit = 1;
            try
            {
                StarbaseYooAssetPackageBuilder.EnsureEmbeddedBootConfigs();
                StarbaseYooAssetPackageBuilder.PrepareEditorPackage();
                StarbaseYooAssetPackageBuilder.BuildPlayerPackage();
                Debug.Log("[STARBASE-RELEASE] YooAsset editor and player packages refreshed.");
                exit = 0;
            }
            catch (Exception error)
            {
                Debug.LogException(error);
            }
            EditorApplication.Exit(exit);
        }
    }
}
