using System;
using System.Collections.Generic;
using Starbase.Platform;
using YooAsset;
using UObject = UnityEngine.Object;

internal static class Program
{
    private const string PackageName = "DefaultPackage";
    private static int _passed;

    private sealed class TestAsset : UObject
    {
        public int Id { get; set; }
    }

    public static int Main()
    {
        try
        {
            TestConstruction();
            TestInitializationLifecycle();
            TestExistingHostPackageIsReused();
            TestInitializationFailuresAndRetry();
            TestThrowingOperations();
            TestNullOperations();
            TestLoadAndHandleRelease();
            TestCompletionObservation();
            TestUnload();
            Console.WriteLine(
                "PASS YooAssetPackageService: {0} checks; init/manifest/load/handle/unload verified against v3.0.7-shaped stubs.",
                _passed);
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine("FAIL YooAssetPackageService: {0}", error.Message);
            return 1;
        }
    }

    private static void TestConstruction()
    {
        Expect<ArgumentException>(() => NewService(null), "null package name is rejected");
        Expect<ArgumentException>(() => NewService(""), "empty package name is rejected");
        Expect<ArgumentException>(() => NewService(" \t"), "whitespace package name is rejected");
        Expect<ArgumentNullException>(
            () => new YooAssetPackageService(PackageName, null, new LoadPackageManifestOptions("v1")),
            "null initialize options are rejected");

        YooAssetPackageService service = NewService(PackageName);
        Check(service.PackageName == PackageName, "package name is exposed");
        Check(!service.IsInitialized, "constructed service starts uninitialized");
    }

    private static void TestInitializationLifecycle()
    {
        YooAssets.Reset();
        YooAssetPackageService service = NewService(PackageName);
        List<AssetOperationResult> results = new List<AssetOperationResult>();

        service.Initialize(results.Add);
        ResourcePackage package = YooAssets.GetRegistered(PackageName);
        Check(YooAssets.InitializeCalls == 1 && YooAssets.CreatePackageCalls == 1,
            "first adapter initializes YooAssets and creates its package");
        Check(package.InitializeCalls == 1 && package.ManifestCalls == 0 && results.Count == 0,
            "Initialize starts package initialization asynchronously");
        Check(package.LastInitializeOptions is WebPlayModeOptions,
            "bootstrap-owned WebPlayModeOptions reach the package unchanged");

        service.Initialize(results.Add);
        service.Initialize(null);
        Check(package.InitializeCalls == 1 && results.Count == 0,
            "Initialize calls during package initialization join the pending operation");
        package.LastInitializeOperation.Complete(EOperationStatus.Succeeded);
        Check(package.ManifestCalls == 1 && package.ManifestCalls == 1 && results.Count == 0,
            "package success advances to manifest loading");
        Check(package.LastManifestOptions.PackageVersion == "v1.0",
            "bootstrap-owned manifest options reach the package unchanged");

        service.Initialize(results.Add);
        Check(package.InitializeCalls == 1 && package.ManifestCalls == 1 && results.Count == 0,
            "Initialize calls during manifest loading join the pending operation");
        Check(!service.IsInitialized, "service is not ready before manifest completion");
        package.LastManifestOperation.Complete(EOperationStatus.Succeeded);

        Check(service.IsInitialized, "manifest success marks the adapter ready");
        Check(results.Count == 3 && AllSucceeded(results),
            "three queued observers are released on success and the null observer is tolerated");
        Check(YooAssets.InitializeCalls == 1 && YooAssets.CreatePackageCalls == 1
            && package.InitializeCalls == 1 && package.ManifestCalls == 1,
            "successful flow performs each host step once");

        service.Initialize(results.Add);
        Check(results.Count == 4 && results[3].Succeeded,
            "ready Initialize completes synchronously with success");
        Check(package.InitializeCalls == 1 && package.ManifestCalls == 1,
            "ready Initialize does not touch the package again");
    }

    private static void TestExistingHostPackageIsReused()
    {
        YooAssets.Reset();
        YooAssets.Initialize();
        ResourcePackage existing = YooAssets.CreatePackage(PackageName);
        YooAssetPackageService service = NewService(PackageName);
        List<AssetOperationResult> results = new List<AssetOperationResult>();

        service.Initialize(results.Add);
        ResourcePackage used = YooAssets.GetRegistered(PackageName);
        Check(ReferenceEquals(existing, used), "adapter binds to the existing registered package");
        Check(YooAssets.InitializeCalls == 1 && YooAssets.CreatePackageCalls == 1,
            "adapter does not reinitialize YooAssets or duplicate the package");
        Check(existing.InitializeCalls == 1 && existing.ManifestCalls == 0,
            "existing package still runs its initialization pipeline");
        existing.LastInitializeOperation.Complete(EOperationStatus.Succeeded);
        existing.LastManifestOperation.Complete(EOperationStatus.Succeeded);
        Check(service.IsInitialized, "adopted package becomes ready");
        Check(Joined(results) == "True", "adopted package reports success once");

        YooAssets.Reset();
        YooAssets.Initialize();
        YooAssetPackageService missingPackage = NewService("Spaceport");
        missingPackage.Initialize(null);
        Check(YooAssets.InitializeCalls == 1 && YooAssets.CreatePackageCalls == 1,
            "initialized YooAssets is reused while a missing named package is created");
        Check(YooAssets.GetRegistered("Spaceport") != null, "missing named package is registered");
    }

    private static void TestInitializationFailuresAndRetry()
    {
        YooAssets.Reset();
        YooAssetPackageService service = NewService(PackageName);
        List<AssetOperationResult> results = new List<AssetOperationResult>();
        service.Initialize(results.Add);
        ResourcePackage package = YooAssets.GetRegistered(PackageName);
        service.Initialize(results.Add);

        package.LastInitializeOperation.Complete(EOperationStatus.Failed, "bundle init failed");
        Check(results.Count == 2, "package failure notifies every queued callback");
        Check(AllFailedWith(results, "bundle init failed"), "package failure preserves host error");
        Check(!service.IsInitialized && package.ManifestCalls == 0,
            "failed package initialization never loads a manifest");
        Expect<InvalidOperationException>(() => service.LoadAssetAsync<UObject>("Hero"),
            "failed package refuses asset loads");

        service.Initialize(results.Add);
        Check(package.InitializeCalls == 2 && results.Count == 2,
            "retry starts a fresh package initialization");
        package.LastInitializeOperation.Complete(EOperationStatus.Succeeded);
        Check(package.ManifestCalls == 1 && results.Count == 2,
            "retry advances to manifest loading");
        package.LastManifestOperation.Complete(EOperationStatus.Failed, "manifest version missing");
        Check(results.Count == 3 && !results[2].Succeeded && results[2].Error == "manifest version missing",
            "manifest failure preserves its error");
        Check(!service.IsInitialized, "manifest failure keeps adapter not ready");
        Expect<InvalidOperationException>(() => service.LoadAssetAsync<UObject>("Hero"),
            "missing manifest refuses asset loads");

        service.Initialize(results.Add);
        Check(package.InitializeCalls == 2 && package.ManifestCalls == 2 && results.Count == 3,
            "retry after manifest failure reuses the initialized package and reloads only its manifest");
        package.LastManifestOperation.Complete(EOperationStatus.Succeeded);
        Check(service.IsInitialized && results.Count == 4 && results[3].Succeeded,
            "retry after both failures can become ready");
        Check(YooAssets.InitializeCalls == 1 && YooAssets.CreatePackageCalls == 1,
            "retries reuse one YooAssets runtime and one package registration");
        Check(results[0].Error == "bundle init failed" && results[1].Error == "bundle init failed"
            && results[2].Error == "manifest version missing", "earlier failure results remain immutable");
    }

    private static void TestThrowingOperations()
    {
        YooAssets.Reset();
        YooAssets.Initialize();
        ResourcePackage package = YooAssets.CreatePackage(PackageName);
        package.ThrowOnInitialize = true;
        YooAssetPackageService service = NewService(PackageName);
        List<AssetOperationResult> results = new List<AssetOperationResult>();

        service.Initialize(results.Add);
        Check(results.Count == 1 && !results[0].Succeeded
            && results[0].Error == "stub package initialization failure",
            "synchronous package initialization exception becomes a failed result");
        Check(!service.IsInitialized, "throwing package initialization is not ready");

        package.ThrowOnInitialize = false;
        package.ThrowOnManifest = true;
        service.Initialize(results.Add);
        package.LastInitializeOperation.Complete(EOperationStatus.Succeeded);
        Check(results.Count == 2 && !results[1].Succeeded && results[1].Error == "stub manifest failure",
            "synchronous manifest exception becomes a failed result");
        Check(!service.IsInitialized, "throwing manifest load is not ready");

        package.ThrowOnManifest = false;
        service.Initialize(results.Add);
        package.LastInitializeOperation.Complete(EOperationStatus.Succeeded);
        package.LastManifestOperation.Complete(EOperationStatus.Succeeded);
        Check(service.IsInitialized && results.Count == 3 && results[2].Succeeded,
            "adapter recovers after synchronous host exceptions");
        Check(YooAssets.InitializeCalls == 1 && YooAssets.CreatePackageCalls == 1,
            "exception recovery does not recreate host objects");
    }

    private static void TestNullOperations()
    {
        YooAssets.Reset();
        YooAssets.Initialize();
        ResourcePackage package = YooAssets.CreatePackage(PackageName);
        package.ReturnNullOnInitialize = true;
        YooAssetPackageService service = NewService(PackageName);
        List<AssetOperationResult> results = new List<AssetOperationResult>();

        service.Initialize(results.Add);
        Check(results.Count == 1 && results[0].Error == "YooAsset returned no initialize operation.",
            "null package initialization operation becomes a failed result");
        package.ReturnNullOnInitialize = false;
        package.ReturnNullOnManifest = true;
        service.Initialize(results.Add);
        package.LastInitializeOperation.Complete(EOperationStatus.Succeeded);
        Check(results.Count == 2 && results[1].Error == "YooAsset returned no manifest operation.",
            "null manifest operation becomes a failed result");
        package.ReturnNullOnManifest = false;
        service.Initialize(results.Add);
        package.LastInitializeOperation.Complete(EOperationStatus.Succeeded);
        package.LastManifestOperation.Complete(EOperationStatus.Succeeded);
        Check(service.IsInitialized && results.Count == 3 && results[2].Succeeded,
            "adapter recovers after null host operations");
    }

    private static void TestLoadAndHandleRelease()
    {
        YooAssets.Reset();
        YooAssetPackageService uninitialized = NewService(PackageName);
        Expect<ArgumentException>(() => uninitialized.LoadAssetAsync<UObject>(null), "null location is rejected");
        Expect<ArgumentException>(() => uninitialized.LoadAssetAsync<UObject>(""), "empty location is rejected");
        Expect<ArgumentException>(() => uninitialized.LoadAssetAsync<UObject>(" \t"), "whitespace location is rejected");
        Expect<InvalidOperationException>(() => uninitialized.LoadAssetAsync<UObject>("Hero/Prefab"),
            "asset load requires a ready package");

        YooAssetPackageService service = NewReadyService(out ResourcePackage package);
        TestAsset asset = new TestAsset { Id = 42 };
        AssetHandle raw = new AssetHandle
        {
            IsDone = false,
            IsValid = true,
            Progress = 0.25f,
            AssetObject = asset,
        };
        package.NextAssetHandle = raw;
        IAssetHandle handle = service.LoadAssetAsync<UObject>("Hero/Prefab", 7);

        Check(package.LoadCalls == 1 && package.LastLocation == "Hero/Prefab" && package.LastPriority == 7u,
            "typed asset request reaches YooAsset with location and priority");
        Check(handle.Location == "Hero/Prefab" && !handle.IsDone && handle.IsValid,
            "asset handle exposes its location and in-flight state");
        Check(Math.Abs(handle.Progress - 0.25f) < 0.0001f, "asset handle exposes loading progress");
        Check(ReferenceEquals(handle.AssetObject, asset), "asset handle exposes the loaded Unity object");
        Check(ReferenceEquals(handle.GetAssetObject<TestAsset>(), asset) && handle.GetAssetObject<TestAsset>().Id == 42,
            "typed access returns the concrete asset");
        Check(handle.GetAssetObject<UObject>() is TestAsset, "base-type access returns the same asset");
        Check(handle.GetAssetObject<EditorMockProbe>() == null, "mismatched typed access returns null");
        raw.IsDone = true;
        raw.Progress = 1f;
        Check(handle.IsDone && Math.Abs(handle.Progress - 1f) < 0.0001f,
            "asset handle reflects completed provider state");

        handle.Release();
        Check(raw.ReleaseCalls == 1 && !raw.IsValid, "releasing the public handle releases YooAsset once");
        Check(!handle.IsValid && !handle.IsDone && handle.Progress == 0f,
            "released handle is terminal and exposes no progress");
        Check(handle.AssetObject == null && handle.GetAssetObject<TestAsset>() == null,
            "released handle exposes no asset references");
        handle.Release();
        raw.IsDone = false;
        Check(raw.ReleaseCalls == 1 && !handle.IsDone, "release is idempotent and cannot be revived by provider state");

        package.NextAssetHandle = null;
        InvalidOperationException nullError = Capture<InvalidOperationException>(
            () => service.LoadAssetAsync<UObject>("Hero/Missing"), "null load handle is rejected");
        Check(nullError.Message.Contains("Hero/Missing"), "null handle error identifies the requested location");

        package.ThrowOnLoad = true;
        InvalidOperationException hostError = Capture<InvalidOperationException>(
            () => service.LoadAssetAsync<UObject>("Hero/Broken"), "host load exception is not swallowed");
        Check(hostError.Message == "stub asset load failure", "host load exception propagates intact");
        package.ThrowOnLoad = false;

        package.PackageValid = false;
        Expect<InvalidOperationException>(() => service.LoadAssetAsync<UObject>("Hero/Prefab"),
            "invalidated YooAsset package refuses loads");
        package.PackageValid = true;
    }

    private static void TestCompletionObservation()
    {
        YooAssetPackageService service = NewReadyService(out ResourcePackage package);
        AssetHandle raw = new AssetHandle { IsValid = true, IsDone = false, Progress = 0.5f };
        package.NextAssetHandle = raw;
        IAssetHandle handle = service.LoadAssetAsync<UObject>("Stage/Pad");
        int first = 0;
        int second = 0;
        IAssetHandle observed = null;
        Action<IAssetHandle> firstHandler = sender => { first++; observed = sender; };
        Action<IAssetHandle> secondHandler = sender => second++;
        handle.Completed += firstHandler;
        handle.Completed += secondHandler;
        Check(first == 0 && second == 0, "in-flight completion does not fire early");
        raw.Complete();
        Check(first == 1 && second == 1 && ReferenceEquals(observed, handle),
            "both subscribers receive the completed public handle once");
        handle.Completed += secondHandler;
        Check(second == 2, "late subscriber is invoked immediately exactly once");
        handle.Completed -= secondHandler;
        raw.Complete();
        Check(second == 2, "unsubscribed completion observer is not called");

        int releasedCallback = 0;
        AssetHandle cancelledRaw = new AssetHandle { IsValid = true };
        package.NextAssetHandle = cancelledRaw;
        IAssetHandle cancelled = service.LoadAssetAsync<UObject>("Stage/Tower");
        cancelled.Completed += sender => releasedCallback++;
        cancelled.Release();
        cancelledRaw.Complete();
        cancelled.Completed += sender => releasedCallback++;
        Check(releasedCallback == 0, "released handle suppresses native and late completion callbacks");
        package.NextAssetHandle = null;

        AssetHandle alreadyDone = new AssetHandle { IsValid = true };
        alreadyDone.Complete();
        package.NextAssetHandle = alreadyDone;
        IAssetHandle lateHandle = service.LoadAssetAsync<UObject>("Stage/Ready");
        int late = 0;
        lateHandle.Completed += sender => late++;
        Check(late == 1 && ReferenceEquals(lateHandle.AssetObject, null),
            "already completed provider handle notifies on subscription");
        lateHandle.Release();
    }

    private static void TestUnload()
    {
        YooAssets.Reset();
        YooAssetPackageService uninitialized = NewService(PackageName);
        List<AssetOperationResult> early = new List<AssetOperationResult>();
        uninitialized.UnloadUnusedAssets(early.Add);
        Check(early.Count == 1 && early[0].Error == "Asset package is not initialized.",
            "unload before initialization fails through callback");
        uninitialized.UnloadUnusedAssets(null);

        YooAssetPackageService service = NewReadyService(out ResourcePackage package);
        List<AssetOperationResult> results = new List<AssetOperationResult>();
        service.UnloadUnusedAssets(results.Add);
        Check(package.UnloadCalls == 1 && results.Count == 0,
            "unload starts asynchronously and waits for host completion");
        package.LastUnloadOperation.Complete(EOperationStatus.Succeeded);
        Check(results.Count == 1 && results[0].Succeeded, "unload success reaches callback");

        service.UnloadUnusedAssets(results.Add);
        package.LastUnloadOperation.Complete(EOperationStatus.Failed, "pinned asset");
        Check(results.Count == 2 && !results[1].Succeeded && results[1].Error == "pinned asset",
            "unload failure preserves host error");

        package.ReturnNullOnUnload = true;
        service.UnloadUnusedAssets(results.Add);
        Check(results.Count == 3 && !results[2].Succeeded
            && results[2].Error == "YooAsset returned no unload operation.",
            "null unload operation fails through callback");
        package.ReturnNullOnUnload = false;

        package.ThrowOnUnload = true;
        service.UnloadUnusedAssets(results.Add);
        Check(results.Count == 4 && !results[3].Succeeded && results[3].Error == "stub unload failure",
            "synchronous unload exception fails through callback");
        package.ThrowOnUnload = false;
        service.UnloadUnusedAssets(null);
        Check(package.LastUnloadOperation != null, "null unload observer still runs the host operation");
        package.LastUnloadOperation.Complete(EOperationStatus.Succeeded);
        service.UnloadUnusedAssets(results.Add);
        package.LastUnloadOperation.Complete(EOperationStatus.Succeeded);
        Check(results.Count == 5 && results[4].Succeeded, "adapter remains usable after caught unload failures");
    }

    private sealed class EditorMockProbe : UObject
    {
    }

    private static YooAssetPackageService NewReadyService(out ResourcePackage package)
    {
        YooAssets.Reset();
        YooAssetPackageService service = NewService(PackageName);
        List<AssetOperationResult> results = new List<AssetOperationResult>();
        service.Initialize(results.Add);
        package = YooAssets.GetRegistered(PackageName);
        package.LastInitializeOperation.Complete(EOperationStatus.Succeeded);
        package.LastManifestOperation.Complete(EOperationStatus.Succeeded);
        Check(service.IsInitialized && Joined(results) == "True", "test fixture reaches ready state");
        return service;
    }

    private static YooAssetPackageService NewService(string packageName)
    {
        return new YooAssetPackageService(
            packageName,
            new WebPlayModeOptions(),
            new LoadPackageManifestOptions("v1.0"));
    }

    private static bool AllSucceeded(List<AssetOperationResult> results)
    {
        return results.TrueForAll(result => result.Succeeded);
    }

    private static bool AllFailedWith(List<AssetOperationResult> results, string error)
    {
        return results.TrueForAll(result => !result.Succeeded && result.Error == error);
    }

    private static string Joined(List<AssetOperationResult> results)
    {
        return string.Join(",", results.ConvertAll(result => result.Succeeded ? "True" : "False"));
    }

    private static TException Capture<TException>(Action action, string name) where TException : Exception
    {
        try
        {
            action();
        }
        catch (TException expected)
        {
            _passed++;
            return expected;
        }

        throw new Exception(name);
    }

    private static void Expect<TException>(Action action, string name) where TException : Exception
    {
        Capture<TException>(action, name);
    }

    private static void Check(bool condition, string name)
    {
        if (!condition)
        {
            throw new Exception(name);
        }

        _passed++;
    }
}
