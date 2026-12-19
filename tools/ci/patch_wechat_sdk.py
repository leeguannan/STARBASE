#!/usr/bin/env python3
"""Repair optional assembly references in the pinned transform SDK, in place.

SDK 0.1.1 (71c054b) publishes WxWasmSDKRuntime.asmdef with a GUID that is not
present in the package. Its WxEditor.asmdef also references
Unity.InstantGame.Editor unconditionally even though every direct InstantGame
use is guarded by UNITY_INSTANTGAME or reflection. Without the optional 0.3.1
package the whole converter assembly is dropped. Remove only that optional
reference. The audited, path-normalized copy used for export lives in
Assets/WX-WASM-SDK-V3; PackageCache and Packages candidates remain supported
for a fresh upstream import.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path


BROKEN_REFERENCE = '"GUID:39e0a8d734341a748a11d45f50641371"'
COMPATIBLE_REFERENCE = '"UnityEngine.UI"'
ASMDEF = Path("Runtime/WxWasmSDKRuntime.asmdef")
EDITOR_ASMDEF = Path("Editor/WxWasmSDKEditor.asmdef")
OPTIONAL_INSTANT_GAME = "Unity.InstantGame.Editor"
VENDORED_SDK = Path("Assets/WX-WASM-SDK-V3")


def assembly_candidates(root: Path, relative: Path) -> list[Path]:
    candidates = sorted((root / "Library" / "PackageCache").glob("com.qq.weixin.minigame@*/" + str(relative)))
    if not candidates:
        candidates = [root / "Packages" / "com.qq.weixin.minigame" / relative]
    if not any(path.is_file() for path in candidates):
        candidates = [root / VENDORED_SDK / relative]
    return [path for path in candidates if path.is_file()]


def patch_editor_asmdef(root: Path) -> tuple[bool, bool]:
    candidates = assembly_candidates(root, EDITOR_ASMDEF)
    changed = False
    for asmdef in candidates:
        document = json.loads(asmdef.read_text(encoding="utf-8"))
        references = document.get("references", [])
        if OPTIONAL_INSTANT_GAME in references:
            document["references"] = [item for item in references if item != OPTIONAL_INSTANT_GAME]
            asmdef.write_text(json.dumps(document, indent=4, ensure_ascii=False) + "\n", encoding="utf-8")
            changed = True
    return changed, bool(candidates)


def patch_root(root: Path) -> str:
    candidates = assembly_candidates(root, ASMDEF)
    runtime_present = bool(candidates)
    changed = False
    for asmdef in candidates:
        text = asmdef.read_text(encoding="utf-8")
        if BROKEN_REFERENCE in text:
            asmdef.write_text(text.replace(BROKEN_REFERENCE, COMPATIBLE_REFERENCE), encoding="utf-8")
            changed = True
        elif COMPATIBLE_REFERENCE not in text:
            raise RuntimeError("Unexpected Wx assembly references: " + str(asmdef))
    editor_changed, editor_present = patch_editor_asmdef(root)
    changed = editor_changed or changed
    if not runtime_present and not editor_present:
        return "SDK_NOT_IMPORTED"
    return "PATCHED" if changed else "ALREADY_COMPATIBLE"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
    args = parser.parse_args()
    print(patch_root(args.root.resolve()))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
