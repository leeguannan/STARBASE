#!/usr/bin/env python3
"""STARBASE M0 architecture guard.

Validates the five-layer assembly graph and scans production C# sources for the
M0 redlines: UnityEngine/UnityEditor in pure layers, synchronous
System.IO.File access, System.Threading.Thread, and WeChatWASM references
outside the Platform layer.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
PROJECT = ROOT / "Assets" / "_Project"
# Vendored upstream assemblies are outside the six-layer ownership model.
THIRD_PARTY_ASSEMBLY_ROOTS = ("Assets/WX-WASM-SDK-V3/",)
SCRIPTS = PROJECT / "Scripts"

EXPECTED_ASSEMBLIES = {
    "Starbase.Data": {
        "path": "Assets/_Project/Scripts/Data/Starbase.Data.asmdef",
        "references": set(),
        "pure": True,
    },
    "Starbase.Simulation": {
        "path": "Assets/_Project/Scripts/Simulation/Starbase.Simulation.asmdef",
        "references": {"Starbase.Data"},
        "pure": True,
    },
    "Starbase.Platform": {
        "path": "Assets/_Project/Scripts/Platform/Starbase.Platform.asmdef",
        "references": {"YooAsset", "Wx"},
        "pure": False,
    },
    "Starbase.Gameplay": {
        "path": "Assets/_Project/Scripts/Gameplay/Starbase.Gameplay.asmdef",
        "references": {"Starbase.Data", "Starbase.Simulation", "Starbase.Platform"},
        "pure": False,
    },
    "Starbase.Presentation": {
        "path": "Assets/_Project/Scripts/Presentation/Starbase.Presentation.asmdef",
        "references": {
            "Starbase.Data",
            "Starbase.Simulation",
            "Starbase.Gameplay",
            "Starbase.Platform",
            "Unity.TextMeshPro",
        },
        "pure": False,
    },
}

TEST_ASSEMBLY = "Starbase.Tests.EditMode"
TEST_PATH = "Assets/_Project/Scripts/Tests/EditMode/Starbase.Tests.EditMode.asmdef"
TEST_REQUIRED_REFERENCES = {"Starbase.Data", "Starbase.Simulation"}
TEST_ALLOWED_REFERENCES = TEST_REQUIRED_REFERENCES | {
    "UnityEngine.TestRunner",
    "UnityEditor.TestRunner",
    "Starbase.Presentation",
    # Integration fixtures host the real save coordinator with fake platform
    # contracts; production dependency direction above remains unchanged.
    "Starbase.Gameplay",
    "Starbase.Platform",
}

# M5-T2 release tooling is editor-only and never ships in the runtime player.
# Its test assembly may reference only that tooling plus Unity's test/TMP APIs.
EDITOR_TOOL_ASSEMBLIES = {
    "Starbase.Editor": {
        "path": "Assets/_Project/Scripts/Editor/Release/Starbase.Editor.asmdef",
        "references": {"Unity.TextMeshPro"},
    },
    "Starbase.Tests.Editor": {
        "path": "Assets/_Project/Scripts/Tests/Editor/Starbase.Tests.Editor.asmdef",
        "references": {"Starbase.Editor", "Unity.TextMeshPro", "UnityEngine.TestRunner", "UnityEditor.TestRunner"},
    },
}

LAYER_DIRECTORIES = ("Data", "Simulation", "Platform", "Gameplay", "Presentation")
PURE_LAYERS = {"Data", "Simulation"}

ENGINE_REFERENCE = re.compile(r"\bUnity(?:Engine|Editor)\b")
WECHAT_WASM_REFERENCE = re.compile(r"\bWeChatWASM\b")
WECHAT_SDK_LAYER = "Platform"
QUALIFIED_FILE = re.compile(r"\b(?:global\s*::\s*)?System\s*\.\s*IO\s*\.\s*File\b")
QUALIFIED_THREAD = re.compile(
    r"\b(?:global\s*::\s*)?System\s*\.\s*Threading\s*\.\s*Thread\b"
)
IO_NAMESPACE_USING = re.compile(
    r"\busing\s+(?!static\b)(?:global\s*::\s*)?System\s*\.\s*IO\s*;"
)
IO_NAMESPACE_ALIAS = re.compile(
    r"\busing\s+([A-Za-z_]\w*)\s*=\s*(?:global\s*::\s*)?System\s*\.\s*IO\s*;"
)
IO_FILE_ALIAS = re.compile(
    r"\busing\s+([A-Za-z_]\w*)\s*=\s*(?:global\s*::\s*)?System\s*\.\s*IO\s*\.\s*File\s*;"
)
IO_STATIC_FILE = re.compile(
    r"\busing\s+static\s+(?:global\s*::\s*)?System\s*\.\s*IO\s*\.\s*File\s*;"
)
THREADING_NAMESPACE_USING = re.compile(
    r"\busing\s+(?!static\b)(?:global\s*::\s*)?System\s*\.\s*Threading\s*;"
)
THREADING_NAMESPACE_ALIAS = re.compile(
    r"\busing\s+([A-Za-z_]\w*)\s*=\s*(?:global\s*::\s*)?System\s*\.\s*Threading\s*;"
)
THREAD_ALIAS = re.compile(
    r"\busing\s+([A-Za-z_]\w*)\s*=\s*(?:global\s*::\s*)?System\s*\.\s*Threading\s*\.\s*Thread\s*;"
)
THREADING_STATIC_THREAD = re.compile(
    r"\busing\s+static\s+(?:global\s*::\s*)?System\s*\.\s*Threading\s*\.\s*Thread\s*;"
)


def line_of(text: str, offset: int) -> int:
    return text.count("\n", 0, offset) + 1


def check_assemblies(errors):
    found = {}
    assets = ROOT / "Assets"
    if not assets.is_dir():
        errors.append("Missing Assets directory: {}".format(assets))
        return 0

    for path in sorted(assets.rglob("*.asmdef")):
        relative = path.relative_to(ROOT).as_posix()
        if relative.startswith(THIRD_PARTY_ASSEMBLY_ROOTS):
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
            errors.append("{}: invalid asmdef JSON ({})".format(relative, exc))
            continue

        if not isinstance(data, dict):
            errors.append("{}: asmdef root must be a JSON object".format(relative))
            continue

        name = data.get("name")
        if not isinstance(name, str) or not name:
            errors.append("{}: missing string 'name'".format(relative))
            continue
        if name in found:
            errors.append(
                "{}: duplicate assembly name '{}' (also at {})".format(
                    relative, name, found[name][0]
                )
            )
            continue
        found[name] = (relative, data)

    for name, spec in sorted(EXPECTED_ASSEMBLIES.items()):
        if name not in found:
            errors.append("Missing assembly definition '{}' at {}".format(name, spec["path"]))
            continue
        relative, data = found[name]
        if relative != spec["path"]:
            errors.append("{}: expected at {}, found at {}".format(name, spec["path"], relative))

        references = data.get("references", [])
        if not isinstance(references, list) or not all(isinstance(ref, str) for ref in references):
            errors.append("{}: 'references' must be an array of assembly names".format(name))
            continue
        actual = set(references)
        missing = spec["references"] - actual
        unexpected = actual - spec["references"]
        if missing:
            errors.append("{}: missing allowed references {}".format(name, sorted(missing)))
        if unexpected:
            errors.append("{}: forbidden or undeclared references {}".format(name, sorted(unexpected)))
        if spec["pure"] and data.get("noEngineReferences") is not True:
            errors.append("{}: pure layer must set noEngineReferences=true".format(name))

    tests = found.get(TEST_ASSEMBLY)
    if tests is None:
        errors.append("Missing assembly definition '{}' at {}".format(TEST_ASSEMBLY, TEST_PATH))
    else:
        relative, data = tests
        if relative != TEST_PATH:
            errors.append(
                "{}: expected at {}, found at {}".format(TEST_ASSEMBLY, TEST_PATH, relative)
            )
        references = data.get("references", [])
        if not isinstance(references, list) or not all(isinstance(ref, str) for ref in references):
            errors.append("{}: 'references' must be an array of assembly names".format(TEST_ASSEMBLY))
        else:
            actual = set(references)
            missing = TEST_REQUIRED_REFERENCES - actual
            forbidden = actual - TEST_ALLOWED_REFERENCES
            if missing:
                errors.append("{}: missing references {}".format(TEST_ASSEMBLY, sorted(missing)))
            if forbidden:
                errors.append(
                    "{}: tests may not reference production outer layers {}".format(
                        TEST_ASSEMBLY, sorted(forbidden)
                    )
                )
        if data.get("includePlatforms") != ["Editor"]:
            errors.append("{}: includePlatforms must be exactly ['Editor']".format(TEST_ASSEMBLY))
        if data.get("overrideReferences") is not True:
            errors.append("{}: overrideReferences must be true for NUnit".format(TEST_ASSEMBLY))
        precompiled = data.get("precompiledReferences", [])
        if not isinstance(precompiled, list) or "nunit.framework.dll" not in precompiled:
            errors.append("{}: precompiledReferences must include nunit.framework.dll".format(TEST_ASSEMBLY))
        constraints = data.get("defineConstraints", [])
        if not isinstance(constraints, list) or "UNITY_INCLUDE_TESTS" not in constraints:
            errors.append("{}: defineConstraints must include UNITY_INCLUDE_TESTS".format(TEST_ASSEMBLY))

    for name, spec in sorted(EDITOR_TOOL_ASSEMBLIES.items()):
        entry = found.get(name)
        if entry is None:
            errors.append("Missing editor assembly definition '{}' at {}".format(name, spec["path"]))
            continue
        relative, data = entry
        if relative != spec["path"]:
            errors.append("{}: expected at {}, found at {}".format(name, spec["path"], relative))
        actual = set(data.get("references", []))
        if actual != spec["references"]:
            errors.append("{}: editor references must be exactly {} (found {})".format(name, sorted(spec["references"]), sorted(actual)))
        if data.get("includePlatforms") != ["Editor"]:
            errors.append("{}: editor tooling must be Editor-only".format(name))
        if data.get("allowUnsafeCode") is not False:
            errors.append("{}: unsafe code is forbidden".format(name))
    tests_editor = found.get("Starbase.Tests.Editor")
    if tests_editor is not None:
        data = tests_editor[1]
        if data.get("overrideReferences") is not True or data.get("precompiledReferences") != ["nunit.framework.dll"]:
            errors.append("Starbase.Tests.Editor: NUnit must be the only precompiled reference")
        if data.get("defineConstraints") != ["UNITY_INCLUDE_TESTS"]:
            errors.append("Starbase.Tests.Editor: defineConstraints must be exactly ['UNITY_INCLUDE_TESTS']")

    for name in sorted(set(found) - set(EXPECTED_ASSEMBLIES) - {TEST_ASSEMBLY} - set(EDITOR_TOOL_ASSEMBLIES)):
        errors.append("Unexpected assembly definition '{}' at {}".format(name, found[name][0]))

    return len(found)


def blank_char(ch: str) -> str:
    return "\n" if ch == "\n" else ("\r" if ch == "\r" else " ")


def sanitize_csharp(source: str) -> str:
    """Blank comments and literals while preserving every newline and offset."""
    out = []
    i = 0
    n = len(source)
    while i < n:
        c = source[i]
        nxt = source[i + 1] if i + 1 < n else ""

        if c == "/" and nxt == "/":
            out.append("  ")
            i += 2
            while i < n and source[i] not in "\r\n":
                out.append(" ")
                i += 1
            continue

        if c == "/" and nxt == "*":
            out.append("  ")
            i += 2
            while i < n:
                if source[i] == "*" and i + 1 < n and source[i + 1] == "/":
                    out.append("  ")
                    i += 2
                    break
                out.append(blank_char(source[i]))
                i += 1
            continue

        if c == '"':
            verbatim = i > 0 and source[i - 1] == "@"
            out.append(" ")
            i += 1
            while i < n:
                ch = source[i]
                if verbatim and ch == '"':
                    if i + 1 < n and source[i + 1] == '"':
                        out.append("  ")
                        i += 2
                        continue
                    out.append(" ")
                    i += 1
                    break
                if not verbatim and ch == "\\":
                    out.append(" ")
                    i += 1
                    if i < n:
                        out.append(blank_char(source[i]))
                        i += 1
                    continue
                if not verbatim and ch == '"':
                    out.append(" ")
                    i += 1
                    break
                out.append(blank_char(ch))
                i += 1
            continue

        if c == "'":
            out.append(" ")
            i += 1
            while i < n:
                ch = source[i]
                if ch == "\\":
                    out.append(" ")
                    i += 1
                    if i < n:
                        out.append(blank_char(source[i]))
                        i += 1
                    continue
                if ch == "'":
                    out.append(" ")
                    i += 1
                    break
                out.append(blank_char(ch))
                i += 1
            continue

        out.append(c)
        i += 1

    return "".join(out)


def scan_source(relative: str, layer: str, source: str):
    findings = []
    seen = set()
    code = sanitize_csharp(source)

    def add(offset, rule, message):
        key = (line_of(code, offset), rule)
        if key in seen:
            return
        seen.add(key)
        findings.append("{}:{}: {} [{}]".format(relative, key[0], message, rule))

    if layer in PURE_LAYERS:
        for match in ENGINE_REFERENCE.finditer(code):
            add(
                match.start(),
                "pure-layer-engine-reference",
                "{} may not reference {}; keep Data/Simulation engine-free".format(
                    layer, match.group(0)
                ),
            )

    if layer != WECHAT_SDK_LAYER:
        for match in WECHAT_WASM_REFERENCE.finditer(code):
            add(
                match.start(),
                "wechat-sdk-layer",
                "{} may not reference {}; only Platform may depend on the WeChat SDK".format(
                    layer, match.group(0)
                ),
            )

    for match in QUALIFIED_FILE.finditer(code):
        add(match.start(), "sync-file-io", "synchronous System.IO.File is forbidden")
    for match in IO_STATIC_FILE.finditer(code):
        add(
            match.start(),
            "sync-file-io",
            "using static System.IO.File imports forbidden synchronous file APIs",
        )
    for match in IO_FILE_ALIAS.finditer(code):
        add(
            match.start(),
            "sync-file-io",
            "alias to System.IO.File is forbidden",
        )
    io_namespace_imported = IO_NAMESPACE_USING.search(code) is not None
    for alias in set(IO_NAMESPACE_ALIAS.findall(code)):
        pattern = re.compile(r"\b{}\s*\.\s*File\b".format(re.escape(alias)))
        for match in pattern.finditer(code):
            add(
                match.start(),
                "sync-file-io",
                "alias '{}' resolves to forbidden System.IO.File".format(alias),
            )
    if io_namespace_imported:
        for match in re.finditer(r"\bFile\s*\.", code):
            add(
                match.start(),
                "sync-file-io",
                "unqualified File resolves to forbidden System.IO.File",
            )

    for match in QUALIFIED_THREAD.finditer(code):
        add(match.start(), "threading", "System.Threading.Thread is forbidden")
    for match in THREADING_STATIC_THREAD.finditer(code):
        add(
            match.start(),
            "threading",
            "using static System.Threading.Thread imports a forbidden type",
        )
    for match in THREAD_ALIAS.finditer(code):
        add(
            match.start(),
            "threading",
            "alias to System.Threading.Thread is forbidden",
        )
    threading_namespace_imported = THREADING_NAMESPACE_USING.search(code) is not None
    for alias in set(THREADING_NAMESPACE_ALIAS.findall(code)):
        pattern = re.compile(r"\b{}\s*\.\s*Thread\b".format(re.escape(alias)))
        for match in pattern.finditer(code):
            add(
                match.start(),
                "threading",
                "alias '{}' resolves to forbidden System.Threading.Thread".format(alias),
            )
    if threading_namespace_imported:
        for match in re.finditer(r"\bThread\b", code):
            add(
                match.start(),
                "threading",
                "Thread resolves to forbidden System.Threading.Thread via using directive",
            )

    return findings


def scan_sources(errors):
    scanned = 0
    findings = []
    for layer in LAYER_DIRECTORIES:
        base = SCRIPTS / layer
        if not base.is_dir():
            errors.append("Missing layer scripts directory: Assets/_Project/Scripts/{}".format(layer))
            continue
        for path in sorted(base.rglob("*.cs")):
            relative = path.relative_to(ROOT).as_posix()
            scanned += 1
            try:
                source = path.read_text(encoding="utf-8")
            except (OSError, UnicodeDecodeError) as exc:
                errors.append("{}: cannot read source ({})".format(relative, exc))
                continue
            findings.extend(scan_source(relative, layer, source))
    return scanned, findings


def main() -> int:
    errors = []
    assembly_count = check_assemblies(errors)
    scanned, findings = scan_sources(errors)

    for error in errors:
        print("[architecture-guard] ERROR {}".format(error), file=sys.stderr)
    for finding in findings:
        print("[architecture-guard] REDLINE {}".format(finding), file=sys.stderr)

    if errors or findings:
        print(
            "[architecture-guard] FAIL: {} architecture error(s), {} redline finding(s), {} runtime C# file(s) scanned".format(
                len(errors), len(findings), scanned
            ),
            file=sys.stderr,
        )
        return 1

    print(
        "[architecture-guard] PASS: {} asmdef(s) validated, dependency direction OK, {} runtime C# file(s) scanned, 0 redline findings".format(
            assembly_count, scanned
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
