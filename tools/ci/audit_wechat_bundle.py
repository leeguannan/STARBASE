#!/usr/bin/env python3
"""Byte-level audit of a real Tuanjie/WXConvertCore export. Standard library only."""
import argparse
import datetime as dt
import gzip
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile

REQUIRED_PROJECT_SETTINGS = {
    "webGLCompressionFormat": 0,
    "weixinMiniGameCompressionFormat": 0,
    "webGLWasmArithmeticExceptions": 0,
    "weixinMiniGameWasmArithmeticExceptions": 0,
    "webGLThreadsSupport": 0,
    "weixinMiniGameThreadsSupport": 0,
}


def digest(path):
    h = hashlib.sha256()
    with open(path, "rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def gzip_size(data):
    return len(gzip.compress(data, compresslevel=9, mtime=0))


def brotli_size(path, brotli="brotli"):
    """Quality 11 is WXConvertCore's shipping configuration; never rewrites the input."""
    with tempfile.TemporaryDirectory(prefix="starbase-brotli-audit-") as tmp:
        target = Path(tmp) / "payload.br"
        result = subprocess.run([brotli, "-f", "-q", "11", "-o", str(target), str(path)],
                                stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        if result.returncode != 0 or not target.is_file():
            raise RuntimeError("brotli estimate failed: " + result.stderr.decode("utf-8", "replace"))
        return target.stat().st_size


def settings_values(text):
    values = {}
    for line in text.splitlines():
        for key in REQUIRED_PROJECT_SETTINGS:
            prefix = "  " + key + ": "
            if line.startswith(prefix):
                values[key] = int(line[len(prefix):].strip())
    return values


def classify_minigame(relative, policy):
    parts = relative.split("/")
    if any(relative.endswith(s) for s in policy["ignoredDevSuffixes"]):
        return "ignoredDevelopment"
    if len(parts) > 1 and parts[0] in policy["declaredSubpackages"]:
        return "dataSubpackage" if parts[0] == "data-package" else "wasmCodeSubpackage"
    return "mainPackage"


def wechat_project_is_game(project_config):
    """DevTools decides game vs miniprogram from this top-level field alone."""
    return isinstance(project_config, dict) and project_config.get("compileType") == "game"


def compression_candidates(root, policy):
    """YooAsset names bundles by content hash; follow the lock rather than a stale literal."""
    yoo_export = policy["yooAssetExport"].rstrip("/")
    yoo_bundles = [name for name in policy["requiredYooArtifacts"] if name.endswith(".bundle")]
    rows = [("yooAssetVersion", yoo_export + "/Spaceport_v1.bytes", None)]
    rows += [("yooAssetBundle" if index == 0 else "yooAssetBundle:" + name, yoo_export + "/" + name, None)
             for index, name in enumerate(yoo_bundles)]
    return [row for row in rows if (root / row[1]).is_file()]


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", required=True)
    parser.add_argument("--repo", default=".")
    parser.add_argument("--policy", default="Assets/_Project/Settings/release_policy.json")
    parser.add_argument("--report")
    parser.add_argument("--skip-compress-estimates", action="store_true")
    args = parser.parse_args(argv)
    repo = Path(args.repo).resolve()
    root = Path(args.root).resolve()
    policy = json.loads((repo / args.policy).read_text())["bundleAudit"]
    brotli = os.environ.get("STARBASE_BROTLI", "/opt/homebrew/bin/brotli")
    failures = []

    files = []
    for base, dirs, names in os.walk(root, followlinks=False):
        dirs[:] = sorted(d for d in dirs if not (Path(base) / d).is_symlink())
        for name in sorted(names):
            path = Path(base) / name
            mode = path.lstat().st_mode
            if not stat.S_ISREG(mode):
                continue
            rel = path.relative_to(root).as_posix()
            item = {"path": rel, "bytes": path.stat().st_size, "sha256": digest(path)}
            if rel.startswith("minigame/"):
                item["category"] = classify_minigame(rel[len("minigame/"):], policy)
            elif rel.startswith("webgl/"):
                item["category"] = "webglStaging"
            else:
                item["category"] = "converterMetadata"
            files.append(item)

    by = {f["path"]: f for f in files}
    for rel in policy["requiredRawArtifacts"] + ["minigame/project.config.json", "minigame/wx-game-kit/config.json"]:
        if rel not in by:
            failures.append("missing artifact: " + rel)
    totals = {}
    for f in files:
        totals[f["category"]] = totals.get(f["category"], 0) + f["bytes"]
    main_bytes = totals.get("mainPackage", 0)
    total_bytes = main_bytes + totals.get("wasmCodeSubpackage", 0) + totals.get("dataSubpackage", 0)
    data_payloads = [f for f in files if f.get("category") == "dataSubpackage"
                     and not f["path"].endswith("/game.js") and f["bytes"] >= policy.get("minimumDataPayloadBytes", 1)]
    data_bytes = sum(f["bytes"] for f in data_payloads)
    checks = {
        "firstPackageWithinLimit": main_bytes <= policy["firstPackageLimitBytes"],
        "totalPackageWithinLimit": total_bytes <= policy["totalPackageLimitBytes"],
        "wechatProjectIsGame": False,
        "wechatAppIdMatches": False,
        "dataPackageHasPayload": bool(data_payloads),
        "dataPackagePayloadMatchesRawData": False,
        "loadDataPackageFromSubpackage": False,
    }
    if not checks["firstPackageWithinLimit"]:
        failures.append("main package %d > %d" % (main_bytes, policy["firstPackageLimitBytes"]))
    if not checks["totalPackageWithinLimit"]:
        failures.append("roll-up package %d > %d" % (total_bytes, policy["totalPackageLimitBytes"]))

    settings = settings_values((repo / "ProjectSettings/ProjectSettings.asset").read_text())
    for key, expected in REQUIRED_PROJECT_SETTINGS.items():
        if settings.get(key) != expected:
            failures.append("ProjectSettings %s=%r expected %r" % (key, settings.get(key), expected))

    source_dir = repo / policy["yooAssetSource"]
    export_dir = root / policy["yooAssetExport"]
    source_map, export_map = {}, {}
    for mapping, directory in ((source_map, source_dir), (export_map, export_dir)):
        if directory.is_dir():
            for path in sorted(directory.rglob("*")):
                if path.is_file() and path.suffix != ".meta":
                    mapping[path.relative_to(directory).as_posix()] = {"bytes": path.stat().st_size, "sha256": digest(path)}
    for name in policy["requiredYooArtifacts"]:
        if name not in source_map or name not in export_map:
            failures.append("missing YooAsset artifact: " + name)
        elif source_map[name] != export_map[name]:
            failures.append("YooAsset source/export mismatch: " + name)
    mismatches = sorted(name for name in source_map.keys() & export_map.keys() if source_map[name] != export_map[name])
    missing_export = sorted(source_map.keys() - export_map.keys())
    if missing_export:
        failures.append("YooAsset files missing from export: " + ", ".join(missing_export))

    deployment = {}
    for name in ("minigame/game.json", "minigame/project.config.json", "minigame/wx-game-kit/config.json", "minigame/unity-namespace.js", "minigame/texture-config.js"):
        path = root / name
        if path.is_file():
            raw = path.read_bytes()
            deployment[name] = {"bytes": len(raw), "sha256": digest(path)}
            if name.endswith(".json"):
                try:
                    deployment[name]["json"] = json.loads(raw)
                except ValueError as error:
                    failures.append("invalid JSON %s: %s" % (name, error))

    project_config = deployment.get("minigame/project.config.json", {}).get("json", {})
    checks["wechatProjectIsGame"] = wechat_project_is_game(project_config)
    if not checks["wechatProjectIsGame"]:
        failures.append("minigame/project.config.json compileType=%r expected 'game'" % project_config.get("compileType"))
    required_appid = policy.get("requiredAppId")
    checks["wechatAppIdMatches"] = bool(required_appid) and project_config.get("appid") == required_appid
    if not checks["wechatAppIdMatches"]:
        failures.append("minigame/project.config.json appid=%r expected %r" % (project_config.get("appid"), required_appid))
    launch_config = deployment.get("minigame/wx-game-kit/config.json", {}).get("json", {})
    launch_data = launch_config.get("launch", {}).get("data", {}) if isinstance(launch_config, dict) else {}
    checks["loadDataPackageFromSubpackage"] = launch_data.get("loadFromSubpackage") is True
    if not checks["loadDataPackageFromSubpackage"]:
        failures.append("wx-game-kit/config.json launch.data.loadFromSubpackage=%r expected True" % launch_data.get("loadFromSubpackage"))
    checks["dataPackageHasPayload"] = bool(data_payloads)
    if not checks["dataPackageHasPayload"]:
        failures.append("minigame/data-package has no non-empty data payload")

    # Compression figures are estimates for raw files. The deployed WASM code package
    # is already Brotli output from WXConvertCore and is measured directly, not recompressed.
    k = 1024
    candidates = [
        ("wasm", "webgl/Build/webgl.wasm", next((f["path"] for f in files if f["path"].startswith("minigame/wasmcode/") and f["path"].endswith(".wasm.br")), None)),
        ("frameworkJs", "webgl/Build/webgl.framework.js", None),
        ("data", "webgl/Build/webgl.data", None),
    ] + compression_candidates(root, policy)
    compression = []
    for label, rel, deployed in candidates:
        path = root / rel
        if not path.is_file():
            continue
        raw = path.read_bytes()
        row = {"item": label, "source": rel, "rawBytes": len(raw), "gzipBytes": gzip_size(raw)}
        if not args.skip_compress_estimates:
            row["brotliBytes"] = brotli_size(path, brotli)
        if deployed and deployed in by:
            row["deployedBrotliBytes"] = by[deployed]["bytes"]
            row["deployedPath"] = deployed
        compression.append(row)

    raw_wasm = by.get("webgl/Build/webgl.wasm")
    if raw_wasm and raw_wasm["bytes"] >= 4 and Path(root / "webgl/Build/webgl.wasm").read_bytes()[:4] == b"\x00asm":
        pass
    else:
        failures.append("webgl.wasm is not a raw WebAssembly module")
    if by.get("webgl/Build/webgl.data"):
        # Unity's Disabled format is raw bytes: identical to the converter's copied .data.bin.
        a = by.get("webgl/Build/webgl.data")
        b = next((f for f in files if f["path"].startswith("webgl/") and f["path"].endswith(".data.bin")), None)
        checks["unityDataUncompressedRawCopy"] = b is not None and a["bytes"] == b["bytes"] and a["sha256"] == b["sha256"]
        if not checks["unityDataUncompressedRawCopy"]:
            failures.append("webgl.data differs from converter raw .data.bin copy")
        payload_name = str(launch_data.get("fileMD5", "")) + ".data.bin"
        payload_path = root / "minigame/data-package" / payload_name
        if payload_path.is_file() and b is not None:
            if launch_data.get("isCompressed") is True:
                decoded = subprocess.run([brotli, "-d", "-c", str(payload_path)], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
                matches = decoded.returncode == 0 and hashlib.sha256(decoded.stdout).hexdigest() == a["sha256"]
            else:
                matches = by.get("minigame/data-package/" + payload_name, {}).get("sha256") == a["sha256"]
            checks["dataPackagePayloadMatchesRawData"] = matches
        if not checks["dataPackagePayloadMatchesRawData"]:
            failures.append("data-package payload is missing or does not match webgl/Build/webgl.data")
    checks["projectSettingsDisabled"] = not any(x.startswith("ProjectSettings ") for x in failures)
    checks["yooAssetSourceMatchesExport"] = not mismatches and not missing_export and all(n in export_map for n in policy["requiredYooArtifacts"])

    report = {
        "schemaVersion": 1,
        "tool": "tools/ci/audit_wechat_bundle.py",
        "generatedAtUtc": dt.datetime.now(dt.timezone.utc).isoformat(),
        "exportRoot": str(root),
        "limits": {"firstPackageLimitBytes": policy["firstPackageLimitBytes"], "totalPackageLimitBytes": policy["totalPackageLimitBytes"]},
        "summaries": {"mainPackageBytes": main_bytes, "wasmCodeSubpackageBytes": totals.get("wasmCodeSubpackage", 0), "dataSubpackageBytes": totals.get("dataSubpackage", 0), "dataPayloadBytes": data_bytes, "totalPackageBytes": total_bytes, "categories": totals},
        "checks": checks,
        "failures": failures,
        "projectSettings": settings,
        "compressionEstimates": compression,
        "yooAsset": {"source": policy["yooAssetSource"], "export": policy["yooAssetExport"], "sourceFiles": source_map, "exportFiles": export_map, "mismatches": mismatches},
        "deployment": deployment,
        "files": files,
    }
    print("[STARBASE-BUNDLE-AUDIT] main=%d total=%d limits=%d/%d files=%d failures=%d" % (main_bytes, total_bytes, policy["firstPackageLimitBytes"], policy["totalPackageLimitBytes"], len(files), len(failures)))
    for row in compression:
        print("[STARBASE-BUNDLE-AUDIT] %s raw=%d brotli=%s gzip=%d deployed=%s" % (row["item"], row["rawBytes"], row.get("brotliBytes", "skipped"), row["gzipBytes"], row.get("deployedBrotliBytes", "-")))
    for name, ok in checks.items():
        print("[STARBASE-BUNDLE-AUDIT] %s %s" % ("PASS" if ok else "FAIL", name))
    for failure in failures:
        print("[STARBASE-BUNDLE-AUDIT] FAILURE " + failure)
    if args.report:
        Path(args.report).write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    return 0 if not failures else 1


if __name__ == "__main__":
    sys.exit(main())
