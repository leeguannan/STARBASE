import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("audit_wechat_bundle", HERE / "audit_wechat_bundle.py")
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class BundleAuditTests(unittest.TestCase):
    def test_disabled_settings_parser_reads_exact_keys(self):
        text = "  webGLCompressionFormat: 0\n  webGLThreadsSupport: 1\n  weixinMiniGameCompressionFormat: 0\n  other: 2\n"
        self.assertEqual(audit.settings_values(text), {"webGLCompressionFormat": 0, "weixinMiniGameCompressionFormat": 0, "webGLThreadsSupport": 1})

    def test_classification_excludes_ignored_symbols_and_declared_subpackages(self):
        policy = {"ignoredDevSuffixes": [".symbols.unityweb", ".symbols.unityweb.br"], "declaredSubpackages": ["wasmcode", "data-package"]}
        self.assertEqual(audit.classify_minigame("framework.js", policy), "mainPackage")
        self.assertEqual(audit.classify_minigame("wx-game-kit/config.json", policy), "mainPackage")
        self.assertEqual(audit.classify_minigame("wasmcode/game.js", policy), "wasmCodeSubpackage")
        self.assertEqual(audit.classify_minigame("data-package/game.js", policy), "dataSubpackage")
        self.assertEqual(audit.classify_minigame("webgl.wasm.symbols.unityweb.br", policy), "ignoredDevelopment")

    def test_audit_reports_byte_sums_hash_parity_and_limit_failure(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo, root = Path(tmp) / "repo", Path(tmp) / "export"
            policy = {
                "firstPackageLimitBytes": 30, "totalPackageLimitBytes": 50,
                "ignoredDevSuffixes": [".symbols.unityweb"], "declaredSubpackages": ["wasmcode", "data-package"],
                "requiredRawArtifacts": ["minigame/game.json", "webgl/Build/webgl.wasm", "webgl/Build/webgl.data"],
                "yooAssetSource": "Assets/StreamingAssets/yoo/Spaceport", "yooAssetExport": "webgl/StreamingAssets/yoo/Spaceport", "requiredYooArtifacts": ["Spaceport_v1.bytes"],
            }
            (repo / "ProjectSettings").mkdir(parents=True)
            (repo / "ProjectSettings/ProjectSettings.asset").write_text("".join("  %s: 0\n" % k for k in audit.REQUIRED_PROJECT_SETTINGS))
            (repo / "Assets/_Project/Settings").mkdir(parents=True)
            (repo / "Assets/_Project/Settings/release_policy.json").write_text(json.dumps({"bundleAudit": policy}))
            (repo / "Assets/StreamingAssets/yoo/Spaceport").mkdir(parents=True)
            (repo / "Assets/StreamingAssets/yoo/Spaceport/Spaceport_v1.bytes").write_bytes(b"version")
            for rel, data in [("minigame/game.json", b"{}"), ("minigame/project.config.json", b"{\"compileType\":\"game\"}"), ("minigame/wx-game-kit/config.json", b"{}"), ("minigame/wasmcode/code.wasm.br", b"br" * 8), ("webgl/Build/webgl.wasm", b"\x00asm\x01\x00\x00\x00")]:
                (root / rel).parent.mkdir(parents=True, exist_ok=True)
                (root / rel).write_bytes(data)
            (root / "webgl/Build/webgl.data").write_bytes(b"rawdata")
            (root / "webgl/raw.data.bin").write_bytes(b"rawdata")
            (root / "webgl/StreamingAssets/yoo/Spaceport").mkdir(parents=True)
            (root / "webgl/StreamingAssets/yoo/Spaceport/Spaceport_v1.bytes").write_bytes(b"version")
            report = Path(tmp) / "report.json"
            code = audit.main(["--root", str(root), "--repo", str(repo), "--policy", str(repo / "Assets/_Project/Settings/release_policy.json"), "--report", str(report), "--skip-compress-estimates"])
            self.assertEqual(code, 0)
            result = json.loads(report.read_text())
            self.assertEqual(result["summaries"]["mainPackageBytes"], 26)
            self.assertEqual(result["summaries"]["totalPackageBytes"], 42)
            self.assertTrue(result["checks"]["firstPackageWithinLimit"])
            self.assertTrue(result["checks"]["totalPackageWithinLimit"])
            self.assertTrue(result["checks"]["unityDataUncompressedRawCopy"])
            self.assertTrue(result["checks"]["yooAssetSourceMatchesExport"])
            self.assertTrue(result["checks"]["wechatProjectIsGame"])
            self.assertEqual(len([f for f in result["files"] if f["sha256"]]), 8)

    def test_audit_rejects_miniprogram_project_type(self):
        self.assertTrue(audit.wechat_project_is_game({"compileType": "game"}))
        self.assertFalse(audit.wechat_project_is_game({"compileType": "miniprogram"}))
        self.assertFalse(audit.wechat_project_is_game({}))

    def test_compression_estimates_follow_the_content_addressed_yoo_bundle(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "export"
            bundle = root / "webgl/StreamingAssets/yoo/Spaceport/0123456789abcdef.bundle"
            bundle.parent.mkdir(parents=True)
            bundle.write_bytes(b"yoo-bundle")
            (bundle.parent / "Spaceport_v1.bytes").write_bytes(b"1")
            policy = {"requiredYooArtifacts": ["Spaceport_v1.bytes", "0123456789abcdef.bundle"], "yooAssetExport": "webgl/StreamingAssets/yoo/Spaceport"}
            self.assertEqual(audit.compression_candidates(root, policy), [
                ("yooAssetVersion", "webgl/StreamingAssets/yoo/Spaceport/Spaceport_v1.bytes", None),
                ("yooAssetBundle", "webgl/StreamingAssets/yoo/Spaceport/0123456789abcdef.bundle", None),
            ])


if __name__ == "__main__":
    unittest.main()
