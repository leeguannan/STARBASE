from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from patch_wechat_sdk import patch_root


class WeChatSdkCompatibilityTests(unittest.TestCase):
    def test_missing_cache_and_idempotent_repair(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.assertEqual(patch_root(root), "SDK_NOT_IMPORTED")
            asmdef = root / "Library/PackageCache/com.qq.weixin.minigame@71c054b05c/Runtime/WxWasmSDKRuntime.asmdef"
            asmdef.parent.mkdir(parents=True)
            original = '{"name":"Wx","references":["GUID:39e0a8d734341a748a11d45f50641371"]}'
            asmdef.write_text(original, encoding="utf-8")
            self.assertEqual(patch_root(root), "PATCHED")
            self.assertEqual(patch_root(root), "ALREADY_COMPATIBLE")
            self.assertEqual(asmdef.read_text(), '{"name":"Wx","references":["UnityEngine.UI"]}')

    def test_optional_instant_game_reference_is_removed_from_editor(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            asmdef = root / "Library/PackageCache/com.qq.weixin.minigame@71c054b05c/Editor/WxWasmSDKEditor.asmdef"
            asmdef.parent.mkdir(parents=True)
            asmdef.write_text('{"name":"WxEditor","references":["Wx","Unity.InstantGame.Editor"],"includePlatforms":["Editor"]}')
            self.assertEqual(patch_root(root), "PATCHED")
            self.assertEqual(patch_root(root), "ALREADY_COMPATIBLE")
            document = __import__("json").loads(asmdef.read_text())
            self.assertEqual(document["references"], ["Wx"])
            self.assertEqual(document["includePlatforms"], ["Editor"])

    def test_unexpected_upstream_change_is_not_overwritten(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            asmdef = root / "Packages/com.qq.weixin.minigame/Runtime/WxWasmSDKRuntime.asmdef"
            asmdef.parent.mkdir(parents=True)
            asmdef.write_text('{"references":["Some.New.Assembly"]}')
            with self.assertRaises(RuntimeError):
                patch_root(root)
            self.assertEqual(asmdef.read_text(), '{"references":["Some.New.Assembly"]}')

    def test_vendored_sdk_is_checked_without_package_cache(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            runtime = root / "Assets/WX-WASM-SDK-V3/Runtime/WxWasmSDKRuntime.asmdef"
            editor = root / "Assets/WX-WASM-SDK-V3/Editor/WxWasmSDKEditor.asmdef"
            runtime.parent.mkdir(parents=True)
            editor.parent.mkdir(parents=True)
            runtime.write_text('{"name":"Wx","references":["UnityEngine.UI"]}')
            editor.write_text('{"name":"WxEditor","references":["Wx"]}')
            self.assertEqual(patch_root(root), "ALREADY_COMPATIBLE")
            self.assertEqual(runtime.read_text(), '{"name":"Wx","references":["UnityEngine.UI"]}')


if __name__ == "__main__":
    unittest.main()
