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

    def test_unexpected_upstream_change_is_not_overwritten(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            asmdef = root / "Packages/com.qq.weixin.minigame/Runtime/WxWasmSDKRuntime.asmdef"
            asmdef.parent.mkdir(parents=True)
            asmdef.write_text('{"references":["Some.New.Assembly"]}')
            with self.assertRaises(RuntimeError):
                patch_root(root)
            self.assertEqual(asmdef.read_text(), '{"references":["Some.New.Assembly"]}')


if __name__ == "__main__":
    unittest.main()
