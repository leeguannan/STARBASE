using System;
using System.IO;
using System.Reflection;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Starbase.EditorTools
{
    /// <summary>Non-interactive WebGL validation build used by local release checks and CI.</summary>
    public static class StarbaseBuildValidator
    {
        private const string Output = "/tmp/starbase-webgl-validation/Build";

        [MenuItem("STARBASE/Build WebGL Validation")]
        public static void BuildWebGL()
        {
            BuildTarget target = BuildTarget.WebGL;
            string output = Output;
            Run(target, output);
        }

        [MenuItem("STARBASE/Build WeChat MiniGame Validation")]
        public static void BuildWeChatMiniGame()
        {
            // Direct player build validates the Tuanjie/WeChat defines and official SDK binding.
            Run(BuildTarget.WeixinMiniGame, "/tmp/starbase-wechat-validation/Build");
        }

        [MenuItem("STARBASE/Export WeChat MiniGame Validation")]
        public static void ExportWeChatMiniGame()
        {
            const BindingFlags Static = BindingFlags.Public | BindingFlags.Static;
            const BindingFlags Instance = BindingFlags.Public | BindingFlags.Instance;
            Type converter = null;
            foreach (Assembly assembly in AppDomain.CurrentDomain.GetAssemblies())
            {
                converter = assembly.GetType("WeChatWASM.WXConvertCore", false);
                if (converter != null) { break; }
            }
            try
            {
                if (converter == null) { throw new InvalidOperationException("WxEditor converter type is unavailable."); }
                object config = converter.GetProperty("config", Static).GetValue(null, null);
                object project = config.GetType().GetField("ProjectConf", Instance).GetValue(config);
                object compile = config.GetType().GetField("CompileOptions", Instance).GetValue(config);
                project.GetType().GetField("relativeDST", Instance).SetValue(project, "/tmp/starbase-wechat-export");
                // The generated MiniGameConfig.asset is ignored in git. Pin the shipping
                // identity and package mode here so every clean checkout exports identically.
                project.GetType().GetField("Appid", Instance).SetValue(project, StarbaseWeChatExportFinalizer.RequiredAppId);
                project.GetType().GetField("assetLoadType", Instance).SetValue(project, 1);
                project.GetType().GetField("compressDataPackage", Instance).SetValue(project, false);
                project.GetType().GetField("CDN", Instance).SetValue(project, string.Empty);
                compile.GetType().GetField("Webgl2", Instance).SetValue(compile, true);
                // Keep developer console diagnostics, but never interrupt play with the best-practice suggestion modal.
                compile.GetType().GetField("showMonitorSuggestModal", Instance).SetValue(compile, false);
                EditorUtility.SetDirty((UnityEngine.Object)config);
                Debug.Log("[STARBASE-WX] Starting official WXConvertCore.DoExport with WebGL2 and output /tmp/starbase-wechat-export");
                object result = converter.GetMethod("DoExport", Static).Invoke(null, new object[] { true });
                bool succeeded = string.Equals(result.ToString(), "SUCCEED", StringComparison.Ordinal);
                Debug.Log("[STARBASE-WX] Official export result=" + result);
                if (succeeded)
                {
                    bool rewritten = StarbaseWeChatExportFinalizer.FinalizeExport("/tmp/starbase-wechat-export");
                    Debug.Log("[STARBASE-WX] project.config.json compileType=game ensured rewritten=" + rewritten);
                }
                EditorApplication.Exit(succeeded ? 0 : 1);
            }
            catch (Exception error)
            {
                Debug.LogException(error is TargetInvocationException && error.InnerException != null ? error.InnerException : error);
                EditorApplication.Exit(2);
            }
        }

        private static void Run(BuildTarget target, string output)
        {
            string directory = Path.GetDirectoryName(output);
            if (Directory.Exists(directory)) { Directory.Delete(directory, true); }
            Directory.CreateDirectory(directory);
            var options = new BuildPlayerOptions
            {
                scenes = new[] { "Assets/_Project/Scenes/00_Bootstrap.unity", "Assets/_Project/Scenes/01_SpaceportMain.unity" },
                locationPathName = output,
                target = target,
                options = BuildOptions.StrictMode
            };
            BuildReport report = BuildPipeline.BuildPlayer(options);
            BuildSummary summary = report.summary;
            Debug.Log("[STARBASE-BUILD] target=" + summary.platform + " result=" + summary.result + " errors=" + summary.totalErrors +
                      " warnings=" + summary.totalWarnings + " bytes=" + summary.totalSize + " seconds=" + summary.totalTime.TotalSeconds.ToString("F1"));
            if (summary.result != BuildResult.Succeeded) { throw new InvalidOperationException(target + " validation build failed: " + summary.result); }
        }
    }
}
