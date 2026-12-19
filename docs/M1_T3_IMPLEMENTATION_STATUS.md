# M1-T3 implementation status

## Delivered in source

- `PresentationRules` plus `Configs/presentation.json`: art direction, camera, stage palette, timing and starting economy are data, not constants in MonoBehaviours.
- `IAssetHandle.Completed`: a handle that is already done notifies a late subscriber synchronously on the main thread; repeated completion is suppressed. The Platform contract harness exercises both late subscription and normal completion, as well as release.
- `Presentation/Pooling/ObjectPool.cs`: fixed-capacity generic preallocated pool. Acquire/release do not allocate; exhaustion returns `null`; foreign and duplicate releases are rejected.
- `Presentation/Views`: shared URP materials, pooled rocket/booster vapour/flame/burst views, stage-marker anchors, and an event-driven world view. Assembly, transfer, launch, stage income, booster descent, recovery/RUD and bottleneck events from `Starbase.Simulation` drive the world. Pure presentation code never changes the ledger.
- `Presentation/HUD/TelemetryHud.cs`: 9:16 uGUI telemetry canvas with navy panels, monospaced amount fields, amber bottleneck status, pooled floating revenue labels and three speed-upgrade actions.
- `Presentation/Telemetry/TelemetryViewModel.cs`: engine-free change detection. Unchanged Refresh calls do not bump Revision; MarkApplied clears the dirty flag after HUD text updates.
- `Presentation/SpaceportRuntime.cs`, `Presentation/Boot/GameBootFactory.cs`, `Presentation/Runtime/AsynchronousBootstrap.cs`: callback-only boot through `IAssetService` and `IAssetHandle.Completed`; no Update polling for loading. All five documents must arrive before the simulation and view are composed.

## Verified on this host

- `dotnet test ... -c Release`: 134/134 passed. This includes the new pure-logic boot, object-pool, telemetry and presentation-rule tests plus the existing BigDouble, JSON, schema and simulation tests.
- `python3 tools/ci/check_architecture.py`: PASS, six asmdefs, 40 runtime C# files, zero redline findings.
- `python3 -m unittest discover -s tools/ci -p 'test_*.py'`: 4/4 passed.
- `bash tools/ci/test_platform_contracts.sh`: Editor 27, WeChat SDK-shaped 92, YooAsset-shaped 86 checks passed.
- TMP/UGUI, URP and World/HUD MonoBehaviour source has **not** been compiled by a real Unity/Tuanjie compiler on this host.

## Engine-dependent work still open

This host was searched again on 2026-12-19 (`/Applications`, `~/Applications`, common Hub paths, `command -v`, Spotlight). No `Tuanjie.app`, `Tuanjie` CLI, `Unity.app`, or `Unity` executable was found. Consequently the following were not fabricated or reported as passing:

1. Opening/creating the project in Tuanjie, generating `ProjectSettings/` and `Packages/manifest.json` through the editor, importing the official transform SDK and YooAsset, compiling all six asmdefs in-editor, and correcting any Unity/TMP API diagnostics compiler-only checking can expose.
2. Editor/batch-built `00_Bootstrap.unity` and `01_SpaceportMain.unity`, prefab/material/font assets with stable GUIDs and `.meta` files. No hand-written scene YAML was substituted for a real editor build.
3. Player settings: WebGL 2.0-only, Compression Disabled, Strip Engine Code + Managed Stripping High, TMP RGBA32/Alpha8 atlas excluded from ASTC, ASTC 6x6/8x8 mobile texture import and link.xml verification.
4. Real edit-mode NUnit runner, URP Frame Debugger/Profiler Batches < 60 and DrawCall measurements, WeChat build conversion, package size and WeChat Developer Tools launch.
5. Authored URP shader/material binding and font resource import (`Resources/Fonts/JetBrainsMono SDF` or a TMP default) must be checked once the editor creates assets. A missing font currently fails loudly in `SpaceportRuntime.ResolveTelemetryFont` rather than using Unity's legacy UI text.

## Editor resume checklist

1. Open the repository root with the Apple Silicon Tuanjie editor; accept generated project metadata and install official `minigame-tuanjie-transform-sdk` and `com.tuyoogame.yooasset` 3.0.x using the versions pinned by the architect.
2. Install TMP Essential Resources, import the monospaced font with a non-ASTC RGBA32/Alpha8 atlas, then import/configure the URP assets required by these scripts.
3. Compile, run all EditMode tests, and fix any editor-only API diagnostics in `Views`, `HUD`, `SpaceportRuntime` or `AsynchronousBootstrap` before creating scenes.
4. Collect the five config files as asynchronous YooAsset TextAssets at locations `rockets.json`, `facilities.json`, `milestones.json`, `pipeline.json`, `presentation.json`. Add a bootstrap scene object with `AsynchronousBootstrap`, `SpaceportRuntime`, and a host that provides the concrete `IAssetService`; begin boot only after Platform initialization.
5. Create the two scenes from the editor, add both to build settings, profile batches, export WebGL with the required policy, then run in macOS WeChat Developer Tools. Record the real logs and replace this status with measured results.
