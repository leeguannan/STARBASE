#!/usr/bin/env python3
"""Repair the UGUI assembly reference in the pinned transform SDK, in place.

SDK 0.1.1 (71c054b) publishes WxWasmSDKRuntime.asmdef with a GUID that is not
present in the package. WxEditor then never becomes available. PackageCache is
derived data, so re-run this after restoring Library; the source package is
never modified.
"""

from __future__ import annotations

import argparse
from pathlib import Path


BROKEN_REFERENCE = '"GUID:39e0a8d734341a748a11d45f50641371"'
COMPATIBLE_REFERENCE = '"UnityEngine.UI"'
ASMDEF = Path("Runtime/WxWasmSDKRuntime.asmdef")


def patch_root(root: Path) -> str:
    packages = root / "Library" / "PackageCache"
    candidates = sorted(packages.glob("com.qq.weixin.minigame@*/" + str(ASMDEF)))
    if not candidates:
        candidates = sorted((root / "Packages" / "com.qq.weixin.minigame" / ASMDEF,))
        candidates = [p for p in candidates if p.is_file()]
    if not candidates:
        return "SDK_NOT_IMPORTED"
    changed = False
    for asmdef in candidates:
        text = asmdef.read_text(encoding="utf-8")
        if BROKEN_REFERENCE in text:
            asmdef.write_text(text.replace(BROKEN_REFERENCE, COMPATIBLE_REFERENCE), encoding="utf-8")
            changed = True
        elif COMPATIBLE_REFERENCE not in text:
            raise RuntimeError("Unexpected Wx assembly references: " + str(asmdef))
    return "PATCHED" if changed else "ALREADY_COMPATIBLE"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
    args = parser.parse_args()
    print(patch_root(args.root.resolve()))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
