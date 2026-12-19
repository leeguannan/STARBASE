using System;
using System.Reflection;
using Starbase.Presentation;
using Starbase.Presentation.Runtime;
using Starbase.Simulation.Pipeline;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Profiling;
using Unity.Profiling;

namespace Starbase.EditorTools
{
    /// <summary>Developer smoke probe: plays the bootstrap scene in the GUI Editor and captures one frame.</summary>
    [InitializeOnLoad]
    public static class StarbasePlayProbe
    {
        private const string ActiveKey = "Starbase.PlayProbe.Active";
        private const string StartedKey = "Starbase.PlayProbe.Started";
        private const string CapturedKey = "Starbase.PlayProbe.Captured";
        private const string StartTimeKey = "Starbase.PlayProbe.StartTime";
        private const string DurationKey = "Starbase.PlayProbe.Duration";
        private const string IdleKey = "Starbase.PlayProbe.IdleBaseline";
        private const string CapturePath = "/tmp/starbase-t4-play.png";
        private static PipelineOrchestrator _observed;
        private static long _assembled;
        private static long _launched;
        private static long _recovered;
        private static long _overflowed;
        private static long _stageRevenueEvents;
        private static float _nextSample;
        private static int _lastFrame;
        private static int _batches = -1;
        private static int _drawCalls = -1;
        private static ProfilerRecorder _batchesRecorder;
        private static ProfilerRecorder _drawCallsRecorder;
        private static ProfilerRecorder _gcAllocRecorder;
        private static ProfilerRecorder _mainThreadRecorder;
        private static float _boundAt;
        private static int _profiledFrame = -1;
        private static long _steadyFrames;
        private static long _steadyGcBytes;
        private static long _steadyGcMax;
        private static long _steadyCpuNs;
        private static long _steadyCpuMax;
        private static int _windowFrames;
        private static long _windowGcBytes;
        private static long _windowGcMax;
        private static long _windowCpuNs;
        private static long _windowCpuMax;

        static StarbasePlayProbe() { EditorApplication.update += Tick; }

        [MenuItem("STARBASE/Run 12s Play Smoke And Capture")]
        public static void Begin()
        {
            Prepare(12f);
        }

        [MenuItem("STARBASE/Run 10 Minute Soak")]
        public static void BeginSoak()
        {
            Prepare(600f);
        }

        [MenuItem("STARBASE/Run 75s Render Counter Validation")]
        public static void BeginRenderCounterValidation()
        {
            Prepare(75f);
        }

        [MenuItem("STARBASE/Run 15s Editor Idle Allocation Baseline")]
        public static void BeginIdleAllocationBaseline()
        {
            Prepare(15f);
            SessionState.SetBool(IdleKey, true);
        }

        private static void Prepare(float seconds)
        {
            ConfigurePortraitGameView();
            StarbaseYooAssetPackageBuilder.EnsureCollectorSetting();
            AssetDatabase.SaveAssets();
            SessionState.SetBool(ActiveKey, true);
            SessionState.SetBool(StartedKey, false);
            SessionState.SetBool(CapturedKey, false);
            SessionState.SetFloat(DurationKey, seconds);
            SessionState.SetBool(IdleKey, false);
            _observed = null;
            _assembled = _launched = _recovered = _overflowed = _stageRevenueEvents = 0;
            _nextSample = 5f;
            _lastFrame = 0;
            _batches = -1;
            _drawCalls = -1;
            _batchesRecorder.Dispose();
            _drawCallsRecorder.Dispose();
            _gcAllocRecorder.Dispose();
            _mainThreadRecorder.Dispose();
            _profiledFrame = -1;
            _steadyFrames = _steadyGcBytes = _steadyGcMax = _steadyCpuNs = _steadyCpuMax = 0;
            _windowFrames = 0;
            _windowGcBytes = _windowGcMax = _windowCpuNs = _windowCpuMax = 0;
            EditorSceneManager.OpenScene("Assets/_Project/Scenes/00_Bootstrap.unity");
            EditorApplication.EnterPlaymode();
        }

        private static void ConfigurePortraitGameView()
        {
            try
            {
                Assembly editor = typeof(EditorWindow).Assembly;
                Type gameViewType = editor.GetType("UnityEditor.GameView");
                Type sizesType = editor.GetType("UnityEditor.GameViewSizes");
                Type sizeType = editor.GetType("UnityEditor.GameViewSize");
                Type sizeKindType = editor.GetType("UnityEditor.GameViewSizeType");
                if (gameViewType == null || sizesType == null || sizeType == null || sizeKindType == null)
                {
                    throw new InvalidOperationException("GameView sizing API is unavailable.");
                }
                const BindingFlags Instance = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;
                EditorWindow gameView = EditorWindow.GetWindow(gameViewType);
                object sizes = sizesType.BaseType.GetProperty("instance", BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic).GetValue(null, null);
                object group = sizesType.GetProperty("currentGroup", Instance).GetValue(sizes, null);
                int count = (int)group.GetType().GetMethod("GetTotalCount", Instance).Invoke(group, null);
                int selected = -1;
                for (int i = 0; i < count; i++)
                {
                    object item = group.GetType().GetMethod("GetGameViewSize", Instance).Invoke(group, new object[] { i });
                    if ((string)item.GetType().GetProperty("displayText", Instance).GetValue(item, null) == "STARBASE Portrait 1080x1920")
                    {
                        selected = i;
                        break;
                    }
                }
                if (selected < 0)
                {
                    object size = Activator.CreateInstance(sizeType, Instance, null,
                        new object[] { Enum.Parse(sizeKindType, "FixedResolution"), 1080, 1920, "STARBASE Portrait 1080x1920" }, null);
                    group.GetType().GetMethod("AddCustomSize", Instance).Invoke(group, new[] { size });
                    selected = (int)group.GetType().GetMethod("GetTotalCount", Instance).Invoke(group, null) - 1;
                }
                gameViewType.GetMethod("SizeSelectionCallback", Instance).Invoke(gameView, new object[] { selected, null });
                gameView.Repaint();
                Debug.Log("[STARBASE-PROBE] GameView portrait size selected: index=" + selected);
            }
            catch (Exception error)
            {
                Debug.LogWarning("[STARBASE-PROBE] Portrait GameView selection failed: " + error);
            }
        }

        private static void Tick()
        {
            if (!SessionState.GetBool(ActiveKey, false)) { return; }
            if (!EditorApplication.isPlaying)
            {
                if (SessionState.GetBool(StartedKey, false)) { EditorApplication.Exit(0); }
                return;
            }
            if (!SessionState.GetBool(StartedKey, false))
            {
                SessionState.SetBool(StartedKey, true);
                SessionState.SetFloat(StartTimeKey, (float)EditorApplication.timeSinceStartup);
                Debug.Log("[STARBASE-PROBE] Play Mode entered.");
            }
            float elapsed = (float)(EditorApplication.timeSinceStartup - SessionState.GetFloat(StartTimeKey, 0f));
            float duration = Mathf.Max(1f, SessionState.GetFloat(DurationKey, 12f));
            SpaceportRuntime runtime = UnityEngine.Object.FindObjectOfType<SpaceportRuntime>();
            SpaceportSceneEntry entry = UnityEngine.Object.FindObjectOfType<SpaceportSceneEntry>();
            if (entry != null && entry.BootFailed)
            {
                SessionState.SetBool(ActiveKey, false);
                Debug.LogError("[STARBASE-PROBE] Async YooAsset boot failed: " + entry.LastError);
                EditorApplication.Exit(1);
                return;
            }
            if (_observed == null && runtime != null && runtime.IsBound && entry != null && entry.Orchestrator != null)
            {
                _observed = entry.Orchestrator;
                _observed.OnRocketAssembled += (sender, args) => _assembled++;
                _observed.OnRocketLaunched += (sender, args) => _launched++;
                _observed.OnBoosterRecovered += (sender, args) => _recovered++;
                _observed.OnBoosterRecoveryOverflowed += (sender, args) => _overflowed++;
                _observed.OnLaunchStageRevenue += (sender, args) => _stageRevenueEvents++;
                _boundAt = elapsed;
                if (SessionState.GetBool(IdleKey, false))
                {
                    Debug.Log("[STARBASE-PROFILE] Baseline stops the STARBASE runtime after binding; Editor and probe remain active.");
                    runtime.Dispose();
                }
            }
            AccumulateProfiler(elapsed);
            if (elapsed >= 3f && !SessionState.GetBool(CapturedKey, false))
            {
                SessionState.SetBool(CapturedKey, true);
                bool bound = runtime != null && runtime.IsBound && entry != null && entry.Orchestrator != null;
                double simTime = entry != null && entry.Orchestrator != null ? entry.Orchestrator.ElapsedSeconds : -1d;
                Debug.Log("[STARBASE-PROBE] bound=" + bound + " simSeconds=" + simTime.ToString("F2") +
                          " pixels=" + Screen.width + "x" + Screen.height + " capture=" + CapturePath);
                ScreenCapture.CaptureScreenshot(CapturePath, 2);
            }
            if (_observed != null && elapsed >= _nextSample)
            {
                _nextSample = elapsed + 30f;
                // Measure retained managed memory, not the transient allocation sawtooth.
                long managed = GC.GetTotalMemory(true);
                long mono = Profiler.GetMonoUsedSizeLong();
                long native = Profiler.GetTotalAllocatedMemoryLong();
                long reserved = Profiler.GetTotalReservedMemoryLong();
                int transforms = Resources.FindObjectsOfTypeAll<Transform>().Length;
                int renderers = Resources.FindObjectsOfTypeAll<Renderer>().Length;
                RenderStats(out _batches, out _drawCalls);
                int frames = Time.frameCount - _lastFrame;
                _lastFrame = Time.frameCount;
                Debug.Log("[STARBASE-SOAK] elapsed=" + elapsed.ToString("F1") + " sim=" + _observed.ElapsedSeconds.ToString("F2") +
                          " assembled=" + _assembled + " launched=" + _launched + " recovered=" + _recovered +
                          " overflow=" + _overflowed + " revenueEvents=" + _stageRevenueEvents +
                          " managedBytes=" + managed + " monoUsedBytes=" + mono + " nativeBytes=" + native + " reservedBytes=" + reserved +
                          " batches=" + _batches + " drawCalls=" + _drawCalls + " frames=" + frames +
                          " transforms=" + transforms + " renderers=" + renderers);
                LogWindow("window30s");
                _windowFrames = 0;
                _windowGcBytes = _windowGcMax = _windowCpuNs = _windowCpuMax = 0;
            }
            if (elapsed >= duration)
            {
                SessionState.SetBool(ActiveKey, false);
                RenderStats(out _batches, out _drawCalls);
                Debug.Log("[STARBASE-PROBE] GUI run finished: requestedSeconds=" + duration.ToString("F0") + " simSeconds=" +
                          (_observed != null ? _observed.ElapsedSeconds.ToString("F2") : "unbound") + " assembled=" + _assembled +
                          " launched=" + _launched + " recovered=" + _recovered + " overflow=" + _overflowed +
                          " revenueEvents=" + _stageRevenueEvents + " managedBytes=" + GC.GetTotalMemory(false) +
                          " monoUsedBytes=" + Profiler.GetMonoUsedSizeLong() + " batches=" + _batches + " drawCalls=" + _drawCalls +
                          " nativeBytes=" + Profiler.GetTotalAllocatedMemoryLong() + " reservedBytes=" + Profiler.GetTotalReservedMemoryLong() + ".");
                LogWindow("steady_total");
                EditorApplication.Exit(0);
            }
        }

        private static void AccumulateProfiler(float elapsed)
        {
            if (_observed == null || elapsed - _boundAt < 3f) { return; }
            int frame = Time.frameCount;
            if (frame == _profiledFrame) { return; }
            _profiledFrame = frame;
            if (!_gcAllocRecorder.Valid)
            {
                _gcAllocRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Memory, "GC Allocated In Frame", 1);
                _mainThreadRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Internal, "Main Thread", 1);
                Debug.Log("[STARBASE-PROFILE] gcValid=" + _gcAllocRecorder.Valid + " mainThreadValid=" + _mainThreadRecorder.Valid);
            }
            long gc = _gcAllocRecorder.Valid ? _gcAllocRecorder.LastValue : -1;
            long cpu = _mainThreadRecorder.Valid ? _mainThreadRecorder.LastValue : -1;
            if (gc < 0 || cpu < 0) { return; }
            _steadyFrames++;
            _steadyGcBytes += gc;
            _steadyGcMax = Math.Max(_steadyGcMax, gc);
            _steadyCpuNs += cpu;
            _steadyCpuMax = Math.Max(_steadyCpuMax, cpu);
            _windowFrames++;
            _windowGcBytes += gc;
            _windowGcMax = Math.Max(_windowGcMax, gc);
            _windowCpuNs += cpu;
            _windowCpuMax = Math.Max(_windowCpuMax, cpu);
        }

        private static void LogWindow(string label)
        {
            long meanGc = _windowFrames > 0 ? _windowGcBytes / _windowFrames : -1;
            long meanCpu = _windowFrames > 0 ? _windowCpuNs / _windowFrames : -1;
            Debug.Log("[STARBASE-PROFILE] " + label + " frames=" + _windowFrames + " gcAllocBytes=" + _windowGcBytes +
                      " gcAllocMeanBytesPerFrame=" + meanGc + " gcAllocMaxBytes=" + _windowGcMax +
                      " mainThreadNs=" + _windowCpuNs + " mainThreadMeanNs=" + meanCpu + " mainThreadMaxNs=" + _windowCpuMax +
                      " steadyFrames=" + _steadyFrames + " steadyGcAllocBytes=" + _steadyGcBytes +
                      " steadyGcAllocMeanBytesPerFrame=" + (_steadyFrames > 0 ? _steadyGcBytes / _steadyFrames : -1));
        }

        private static void RenderStats(out int batches, out int drawCalls)
        {
            batches = -1;
            drawCalls = -1;
            if (!_batchesRecorder.Valid)
            {
                _batchesRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Batches Count", 15);
                _drawCallsRecorder = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Draw Calls Count", 15);
            }
            if (_batchesRecorder.Valid) { batches = (int)_batchesRecorder.LastValue; }
            if (_drawCallsRecorder.Valid) { drawCalls = (int)_drawCallsRecorder.LastValue; }
            if (batches >= 0 && drawCalls >= 0) { return; }
            Type stats = null;
            foreach (Assembly assembly in AppDomain.CurrentDomain.GetAssemblies())
            {
                stats = assembly.GetType("UnityEditor.UnityStats", false);
                if (stats != null) { break; }
            }
            if (stats == null) { return; }
            PropertyInfo batchesProperty = stats.GetProperty("batches", BindingFlags.Public | BindingFlags.Static);
            PropertyInfo callsProperty = stats.GetProperty("drawCalls", BindingFlags.Public | BindingFlags.Static);
            if (batchesProperty != null) { batches = Convert.ToInt32(batchesProperty.GetValue(null, null)); }
            if (callsProperty != null) { drawCalls = Convert.ToInt32(callsProperty.GetValue(null, null)); }
        }
    }
}
