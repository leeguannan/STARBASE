using System;
using System.IO;
using System.Reflection;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.UI;
using TMPro;
using Starbase.Gameplay;
using Starbase.Presentation;
using Starbase.Presentation.HUD;
using Starbase.Simulation.Pipeline;

namespace Starbase.EditorTools
{
    /// <summary>Real Play Mode gallery of the shipping Chinese Blueprint HUD, tab by tab.</summary>
    [InitializeOnLoad]
    public static class M6T2UiProbe
    {
        private const string ActiveKey = "Starbase.M6T2UiProbe.Active";
        private const string StartedKey = "Starbase.M6T2UiProbe.Started";
        private const string ScenePath = "Assets/_Project/Scenes/00_Bootstrap.unity";
        private const string Tag = "[STARBASE-M6T2]";
        private const string Out = "/Users/gary/Workspace/STARBASE/docs/evidence/m6-t2-raw/";
        private const BindingFlags Private = BindingFlags.Instance | BindingFlags.NonPublic;
        private static TelemetryHud _hud; private static PipelineOrchestrator _orch;
        private static System.Diagnostics.Stopwatch _wall; private static bool _playing; private static int _step; private static double _next; private static int _errors; private static string _err = ""; private static double _finishAt;

        static M6T2UiProbe() { EditorApplication.update -= Tick; EditorApplication.update += Tick; Application.logMessageReceived -= OnLog; Application.logMessageReceived += OnLog; }

        [MenuItem("STARBASE/M6-T2 Chinese UI Capture")]
        public static void Begin()
        {
            if (EditorApplication.isPlaying) { throw new InvalidOperationException("Exit Play Mode first."); }
            Time.timeScale = 1f; Directory.CreateDirectory(Out); foreach (string old in Directory.GetFiles(Out, "*.png")) { File.Delete(old); }
            _hud = null; _orch = null; _playing = false; _step = 0; _next = 0; _errors = 0; _err = ""; _finishAt = 0; _wall = new System.Diagnostics.Stopwatch();
            SessionState.SetBool(ActiveKey, true); SessionState.SetBool(StartedKey, false);
            ConfigurePortrait();
            EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single); EditorApplication.EnterPlaymode(); Debug.Log(Tag + " queued UI capture");
        }
        private static void OnLog(string m, string s, LogType t) { if (!SessionState.GetBool(ActiveKey, false)) { return; } if (t == LogType.Error || t == LogType.Exception || t == LogType.Assert) { _errors++; if (_err.Length < 2000) { _err += m.Replace("\n", " | ") + " || "; } } }
        private static string F(double v) { return v.ToString("0.000", System.Globalization.CultureInfo.InvariantCulture); }
        private static void Invoke(string method) { typeof(TelemetryHud).GetMethod(method, Private).Invoke(_hud, null); }
        private static void InvokeInt(string method, int value) { typeof(TelemetryHud).GetMethod(method, Private).Invoke(_hud, new object[] { value }); }
        private static void ClickTab(int i) { Button[] buttons = (Button[])typeof(TelemetryHud).GetField("_bpNavButtons", Private).GetValue(_hud); buttons[i].onClick.Invoke(); }

        private static void ConfigurePortrait()
        {
            try
            {
                Assembly editor = typeof(EditorWindow).Assembly;
                Type gameViewType = editor.GetType("UnityEditor.GameView"); Type sizesType = editor.GetType("UnityEditor.GameViewSizes"); Type sizeType = editor.GetType("UnityEditor.GameViewSize"); Type sizeKindType = editor.GetType("UnityEditor.GameViewSizeType");
                const BindingFlags Instance = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;
                EditorWindow gameView = EditorWindow.GetWindow(gameViewType);
                object sizes = sizesType.BaseType.GetProperty("instance", BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic).GetValue(null, null);
                object group = sizesType.GetProperty("currentGroup", Instance).GetValue(sizes, null);
                int count = (int)group.GetType().GetMethod("GetTotalCount", Instance).Invoke(group, null); int selected = -1;
                for (int i = 0; i < count; i++) { object item = group.GetType().GetMethod("GetGameViewSize", Instance).Invoke(group, new object[] { i }); if ((string)item.GetType().GetProperty("displayText", Instance).GetValue(item, null) == "STARBASE Portrait 1080x1920") { selected = i; break; } }
                if (selected < 0) { object size = Activator.CreateInstance(sizeType, Instance, null, new object[] { Enum.Parse(sizeKindType, "FixedResolution"), 1080, 1920, "STARBASE Portrait 1080x1920" }, null); group.GetType().GetMethod("AddCustomSize", Instance).Invoke(group, new[] { size }); selected = (int)group.GetType().GetMethod("GetTotalCount", Instance).Invoke(group, null) - 1; }
                gameViewType.GetMethod("SizeSelectionCallback", Instance).Invoke(gameView, new object[] { selected, null }); gameView.Repaint();
            }
            catch (Exception error) { Debug.LogWarning(Tag + " portrait selection: " + error.Message); }
        }

        private static void DumpText()
        {
            GameObject root = (GameObject)typeof(TelemetryHud).GetField("_bpCanvasRoot", Private).GetValue(_hud);
            TextMeshProUGUI[] texts = root.GetComponentsInChildren<TextMeshProUGUI>(true);
            TMP_FontAsset probeFont = texts.Length > 0 ? texts[0].font : null;
            if (probeFont != null)
            {
                string probeChars = "资金科研声誉星港轨道计划机库工坊现役运载火箭猎隼探空者重型深空方舟推力比冲推进剂容量货运收益容廓回收控制裕度可靠性与载人认证";
                string missingChars = ""; foreach (char c in probeChars) { if (!probeFont.HasCharacter(c, false, false)) { missingChars += c; } }
                Debug.Log(Tag + " FONT mode=" + probeFont.atlasPopulationMode + " multi=" + probeFont.isMultiAtlasTexturesEnabled + " glyphs=" + probeFont.glyphTable.Count + " chars=" + probeFont.characterTable.Count + " atlases=" + probeFont.atlasTextures.Length + " missing=[" + missingChars + "]");
            }
            int shown = 0;
            foreach (TextMeshProUGUI t in texts)
            {
                if (shown >= 24) { break; }
                if (t.name == "Caption" || t.name == "Value" || t.name == "DeckTitle" || t.name == "DeckSubtitle" || t.name == "Overline" || t.name == "Wordmark" || t.name == "ChineseTitle" || t.name == "AgeText")
                {
                    shown++;
                    Debug.Log(Tag + " TXT " + t.transform.parent.name + "/" + t.name + " active=" + t.gameObject.activeInHierarchy + " enabled=" + t.enabled + " len=" + t.text.Length + " chars=" + t.textInfo.characterCount + " glyph=" + (t.font != null ? t.font.characterTable.Count.ToString() : "null") + " pref=" + F(t.preferredWidth) + " b=" + t.bounds + " col=" + t.color + " alpha=" + (t.canvasRenderer != null ? t.canvasRenderer.GetAlpha().ToString() : "x") + " size=" + F(t.fontSize) + " auto=" + t.enableAutoSizing + " style=" + t.fontStyle + " text=" + t.text);
                }
            }
        }
        private static void Tick()
        {
            if (!SessionState.GetBool(ActiveKey, false)) { return; }
            try
            {
                if (!_playing)
                {
                    if (!EditorApplication.isPlaying || EditorApplication.isCompiling) { return; }
                    if (!SessionState.GetBool(StartedKey, false)) { SessionState.SetBool(StartedKey, true); _wall = new System.Diagnostics.Stopwatch(); _wall.Restart(); Debug.Log(Tag + " play mode entered"); }
                    if (_wall.Elapsed.TotalSeconds < 0.8) { return; }
                    SpaceportRuntime runtime = UnityEngine.Object.FindObjectOfType<SpaceportRuntime>();
                    if (runtime == null || !runtime.IsBound || runtime.SaveManager == null) { return; }
                    _hud = runtime.Hud; FieldInfo f = typeof(SaveManager).GetField("_orchestrator", Private); _orch = f.GetValue(runtime.SaveManager) as PipelineOrchestrator;
                    if (_hud == null || _orch == null) { throw new InvalidOperationException("UI probe could not bind."); }
                    _playing = true; _wall.Restart(); _next = 1.2; _step = 0; _finishAt = 0;
                    Debug.Log(Tag + " BOUND screen=" + Screen.width + "x" + Screen.height + " cash=" + _orch.Economy.Cash);
                    Starbase.Presentation.Audio.StarbaseAudioEngine audio = runtime.Audio;
                    bool audioReady = audio != null && audio.IsInitialized;
                    if (audioReady)
                    {
                        audio.SetMuted(true); bool gateClosed = audio.IsMuted; audio.PlayClick(); int silentCount = audio.PlayedCueCount;
                        audio.SetMuted(false); audio.PlayClick(); int soundedCount = audio.PlayedCueCount;
                        Debug.Log(Tag + " AUDIO ready=True clickSec=" + audio.DurationClick.ToString("F3") + " upgradeSec=" + audio.DurationUpgrade.ToString("F3") + " payoutSec=" + audio.DurationPayoutStage.ToString("F3") + " ignitionSec=" + audio.DurationIgnition.ToString("F3") + " milestoneSec=" + audio.DurationMilestone.ToString("F3") + " payoutStages=" + Starbase.Presentation.Audio.StarbaseAudioEngine.PayoutStageCount + " muteGate=" + (gateClosed && silentCount == 0 && soundedCount == 1) + " sampleRate=" + Starbase.Presentation.Audio.StarbaseAudioEngine.SampleRate);
                    }
                    else { Debug.LogError(Tag + " AUDIO ready=False"); }
                    return;
                }
                double t = _wall.Elapsed.TotalSeconds; if (_finishAt > 0) { if (t >= _finishAt) { Finish(0); } return; }
                if (t < _next) { return; }
                string file = null;
                switch (_step)
                {
                    case 0: file = "01-home.png"; break;
                    case 1: ClickTab(1); file = "02-hangar-rockets.png"; break;
                    case 2: InvokeInt("BpSetHangarMode", 1); break;
                    case 3: file = "03-hangar-factories.png"; break;
                    case 4: ClickTab(2); file = "04-missions-contracts.png"; break;
                    case 5: InvokeInt("BpSetMissionMode", 1); break;
                    case 6: file = "05-missions-crew.png"; break;
                    case 7: ClickTab(3); file = "06-orbital-station.png"; break;
                    case 8: ClickTab(4); file = "07-supply-shop.png"; break;
                    case 9: Invoke("BpOpenSettings"); break;
                    case 10: file = "08-settings-age.png"; break;
                }
                if (file != null) { ScreenCapture.CaptureScreenshot(Out + file, 2); _next = t + 0.9; Debug.Log(Tag + " CAPTURE " + file + " t=" + F(t)); }
                else { _next = t + 0.65; }
                _step++;
                if (_step > 11) { _finishAt = t + 9.0; }
            }
            catch (Exception e) { Debug.Log(Tag + " FAIL " + e.GetType().Name + ": " + e.Message + "\n" + e.StackTrace); Finish(2); }
        }
        private static void Finish(int code)
        {
            Debug.Log(Tag + " COMPLETE errors=" + _errors + " detail=" + _err + " steps=" + _step);
            SessionState.SetBool(ActiveKey, false); SessionState.SetBool(StartedKey, false); EditorApplication.Exit(code);
        }
    }
}
