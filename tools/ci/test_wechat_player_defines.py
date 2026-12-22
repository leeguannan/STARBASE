from pathlib import Path
import json
import re
import unittest

ROOT = Path(__file__).resolve().parents[2]
PLATFORM = ROOT / "Assets/_Project/Scripts/Platform"


class WeChatPlayerDefinesTests(unittest.TestCase):
    def test_runtime_accepts_tuanjie_wechat_and_webgl_player_macros(self):
        source = (PLATFORM / "PlatformServiceRuntime.cs").read_text(encoding="utf-8")
        self.assertRegex(source, r"#elif\s+UNITY_WEIXINMINIGAME\s*\|\|\s*UNITY_WEBGL\s*\|\|\s*WEIXINMINIGAME\s*\r?\n\s*return new WeChatPlatformService\(\);")
        self.assertNotRegex(source, r"#elif\s+WEIXINMINIGAME\s*\r?\n")

    def test_adapter_is_present_for_all_three_player_symbols_not_editor(self):
        source = (PLATFORM / "WeChatPlatformService.cs").read_text(encoding="utf-8")
        self.assertTrue(source.startswith("#if (UNITY_WEIXINMINIGAME || UNITY_WEBGL || WEIXINMINIGAME) && !UNITY_EDITOR\n"))
        self.assertTrue(source.rstrip().endswith("#endif"))

    def test_platform_assembly_references_the_real_wx_runtime_and_pure_layers_stay_free(self):
        platform = json.loads((PLATFORM / "Starbase.Platform.asmdef").read_text(encoding="utf-8"))
        self.assertIn("Wx", platform["references"])
        sdk = json.loads((ROOT / "Assets/WX-WASM-SDK-V3/Runtime/WxWasmSDKRuntime.asmdef").read_text(encoding="utf-8"))
        self.assertEqual(sdk["name"], "Wx")
        for layer in ("Data", "Simulation"):
            assembly = json.loads((ROOT / ("Assets/_Project/Scripts/%s/Starbase.%s.asmdef" % (layer, layer))).read_text(encoding="utf-8"))
            self.assertNotIn("Wx", assembly["references"])
            self.assertNotIn("YooAsset", assembly["references"])
            for source in (ROOT / ("Assets/_Project/Scripts/%s" % layer)).rglob("*.cs"):
                text = source.read_text(encoding="utf-8")
                self.assertNotRegex(text, r"\bWeChatWASM\b|\bWX\.", str(source))

    def test_launch_report_runs_once_on_success_through_official_sdk_and_is_guarded(self):
        source = (PLATFORM / "WeChatPlatformService.cs").read_text(encoding="utf-8")
        success = re.search(r"private void HandleSdkInitialized\(int code\)\s*\{(?P<body>.*?)\n        \}", source, re.S)
        self.assertIsNotNone(success)
        body = success.group("body")
        self.assertLess(body.index("_sdkReady = true;"), body.index("ReportGameStartOnce();"))
        self.assertLess(body.index("ReportGameStartOnce();"), body.index("EnsureShareMenu();"))
        self.assertIn("if (_gameStartReported)", source)
        self.assertIn("WX.ReportGameStart();", source)
        self.assertIn("catch (Exception error)", source)


if __name__ == "__main__":
    unittest.main()
