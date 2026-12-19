#!/usr/bin/env python3
"""Regression probes for the STARBASE architecture guard."""

from __future__ import annotations

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import check_architecture as guard


class WeChatSdkLayerRedlineTests(unittest.TestCase):
    FORBIDDEN_LAYERS = ("Data", "Simulation", "Gameplay", "Presentation")
    PROBES = (
        "using WeChatWASM;",
        "using WX = WeChatWASM;",
        "using static WeChatWASM.WX;",
        "var sdk = global::WeChatWASM.WX.CreateRewardedVideoAd(param);",
        "class Adapter : WeChatWASM.WXBaseAd {}",
        "global using WeChatWASM;",
    )

    def test_every_non_platform_layer_is_blocked(self):
        for layer in self.FORBIDDEN_LAYERS:
            for probe in self.PROBES:
                with self.subTest(layer=layer, probe=probe):
                    findings = guard.scan_source("Probe.cs", layer, probe)
                    self.assertEqual(len(findings), 1, findings)
                    self.assertIn("Probe.cs:1:", findings[0])
                    self.assertIn("[wechat-sdk-layer]", findings[0])
                    self.assertIn("only Platform may depend", findings[0])

    def test_platform_layer_may_use_sdk(self):
        for probe in self.PROBES:
            with self.subTest(probe=probe):
                self.assertEqual(guard.scan_source("Probe.cs", "Platform", probe), [])

    def test_comments_literals_and_unrelated_identifiers_are_not_findings(self):
        source = "\n".join(
            (
                "// WeChatWASM is named only in a comment",
                "/* using WeChatWASM; */",
                'const string label = "WeChatWASM";',
                "class WeChatWASMCompatible {}",
                'const string verbatim = @"WeChatWASM";',
            )
        )
        self.assertEqual(guard.scan_source("Probe.cs", "Data", source), [])

    def test_each_line_is_reported_once(self):
        findings = guard.scan_source(
            "Probe.cs", "Gameplay", "using WeChatWASM;\nvar x = WeChatWASM.WX.env;"
        )
        self.assertEqual([finding.split(":")[1] for finding in findings], ["1", "2"])

    def test_vendored_sdk_assemblies_are_outside_layer_ownership(self):
        with TemporaryDirectory() as directory:
            original = guard.ROOT
            try:
                guard.ROOT = Path(directory)
                vendor = guard.ROOT / "Assets" / "WX-WASM-SDK-V3" / "Runtime"
                vendor.mkdir(parents=True)
                (vendor / "WxWasmSDKRuntime.asmdef").write_text(
                    '{"name":"Wx","references":["UnityEngine.UI"]}', encoding="utf-8"
                )
                errors = []
                self.assertEqual(guard.check_assemblies(errors), 0)
                self.assertFalse(any("Unexpected assembly" in error for error in errors))
            finally:
                guard.ROOT = original


if __name__ == "__main__":
    unittest.main()
