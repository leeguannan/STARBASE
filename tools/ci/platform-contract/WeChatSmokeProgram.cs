using System;
using System.Collections.Generic;
using Starbase.Platform;
using UnityEngine;
using WeChatWASM;
using WxApi = WeChatWASM.WX;

internal static class Program
{
    private static int _passed;

    public static int Main()
    {
        try
        {
            TestInitialization();
            TestStorage();
            TestRewardCompletionAndSlotReuse();
            TestAdRequestGuards();
            TestRewardFailurePaths();
            TestPlacementConfiguration();
            TestShareAndHapticsAndGc();
            TestLifecycle();
            Console.WriteLine(
                "PASS WeChatPlatformService: {0} checks; init/storage/reward/share/haptic/GC/lifecycle verified against SDK-shaped stubs.",
                _passed);
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine("FAIL WeChatPlatformService: {0}", error.Message);
            return 1;
        }
    }

    private static void TestInitialization()
    {
        ResetStubs();
        WeChatPlatformService service = new WeChatPlatformService();
        int readyOne = 0;
        int readyTwo = 0;
        int readyThree = 0;
        int readyFour = 0;

        service.Initialize(() => readyOne++);
        Check(!service.IsReady && readyOne == 0, "SDK init is asynchronous");
        Check(WxApi.InitSdkCalls == 1, "first Initialize starts WX.InitSDK once");
        Check(WxApi.HideRegistrations == 1 && WxApi.ShowRegistrations == 1,
            "lifecycle listeners register before SDK readiness");
        service.Initialize(() => readyTwo++);
        Check(WxApi.InitSdkCalls == 1 && readyTwo == 0, "concurrent Initialize joins pending init");

        WxApi.CompleteInit(500);
        Check(!service.IsReady, "non-200 init code keeps service not ready");
        Check(readyOne == 0 && readyTwo == 0, "failed init withholds ready callbacks");
        Check(HasLog("ERROR", "500"), "failed init reports the host error code");

        service.Initialize(() => readyThree++);
        Check(WxApi.InitSdkCalls == 2, "failed init can be retried");
        Check(WxApi.HideRegistrations == 1 && WxApi.ShowRegistrations == 1,
            "retry does not duplicate lifecycle listeners");
        WxApi.CompleteInit(200);
        Check(service.IsReady, "code 200 marks SDK ready");
        Check(readyOne == 1 && readyTwo == 1 && readyThree == 1, "all queued ready callbacks run once");
        Check(WxApi.ShareMenuCalls == 1, "successful init enables sharing once");
        Check(WxApi.LastShareMenu.menus.Length == 2
            && WxApi.LastShareMenu.menus[0] == "shareAppMessage"
            && WxApi.LastShareMenu.menus[1] == "shareTimeline", "share menu exposes both channels");

        service.Initialize(() => readyFour++);
        Check(readyFour == 1 && WxApi.InitSdkCalls == 2 && WxApi.HideRegistrations == 1,
            "ready Initialize invokes callback immediately without reinitializing");
    }

    private static void TestStorage()
    {
        WeChatPlatformService service = NewReadyService();
        Check(service.LoadString("missing", "fallback") == "fallback", "missing storage key uses default");
        service.SaveString("pilot", "侠客");
        Check(service.LoadString("pilot") == "侠客", "storage round-trips Unicode text");
        Check(WxApi.Storage["pilot"] == "侠客", "storage writes the SDK string store");
        service.SaveString("pilot", "领航员");
        Check(service.LoadString("pilot", "ignored") == "领航员", "storage overwrites existing value");
        service.SaveString("nullable", null);
        Check(service.LoadString("nullable", "fallback") == "", "null value persists as empty string");
        ExpectArgumentException(() => service.SaveString(null, "x"), "SaveString rejects null key");
        ExpectArgumentException(() => service.SaveString("", "x"), "SaveString rejects empty key");
        ExpectArgumentException(() => service.LoadString(null), "LoadString rejects null key");
        ExpectArgumentException(() => service.LoadString(""), "LoadString rejects empty key");
    }

    private static void TestRewardCompletionAndSlotReuse()
    {
        WeChatPlatformService service = NewReadyService();
        List<bool> first = new List<bool>();
        WXRewardedVideoAd ad = StartReward(service, "reward-double-credits", first);
        Check(ad.LoadCalls == 1 && ad.ShowCalls == 0, "rewarded request loads before showing");
        Check(ad.ErrorSubscriptions == 1, "rewarded slot subscribes to SDK errors once");
        ad.CompleteLoad();
        Check(ad.ShowCalls == 1 && first.Count == 0, "load success shows the video without rewarding yet");
        ad.CompleteShow();
        Check(first.Count == 0, "show acknowledgement alone does not grant reward");
        ad.Close(true);
        Check(Joined(first) == "True", "isEnded=true grants reward exactly once");
        ad.Close(false);
        ad.EmitError();
        Check(first.Count == 1, "late close or error callbacks after completion are ignored");

        List<bool> second = new List<bool>();
        service.ShowRewardedVideoAd("reward-double-credits", second.Add);
        Check(WxApi.CreatedAds.Count == 1, "finished placement reuses its WXRewardedVideoAd instance");
        Check(ad.LoadCalls == 2 && second.Count == 0, "reused slot reloads before the next showing");
        ad.CompleteLoad();
        Check(ad.ShowCalls == 2, "reused slot shows after reload");
        ad.Close(false);
        Check(Joined(second) == "False", "isEnded=false denies reward");
        ad.Close(true);
        Check(second.Count == 1, "duplicate close after denial is ignored");
    }

    private static void TestAdRequestGuards()
    {
        WeChatPlatformService service = NewReadyService();
        List<bool> invalid = new List<bool>();
        service.ShowRewardedVideoAd("", invalid.Add);
        service.ShowRewardedVideoAd(null, invalid.Add);
        service.ShowRewardedVideoAd(" \t", invalid.Add);
        Check(Joined(invalid) == "False,False,False", "missing placements are denied synchronously");
        Check(WxApi.CreatedAds.Count == 0, "missing placements never create an ad");

        List<bool> primary = new List<bool>();
        WXRewardedVideoAd ad = StartReward(service, "reward-revive", primary);
        List<bool> concurrent = new List<bool>();
        service.ShowRewardedVideoAd("reward-revive", concurrent.Add);
        Check(Joined(concurrent) == "False", "second request while loading is rejected");
        Check(WxApi.CreatedAds.Count == 1 && ad.LoadCalls == 1 && primary.Count == 0,
            "rejected duplicate leaves the active request untouched");
        ad.Close(true);
        Check(primary.Count == 0, "close cannot finish a request that is not showing");
        ad.FailLoad();
        Check(Joined(primary) == "False", "load error denies the original request");
        ad.Close(true);
        ad.FailLoad();
        Check(primary.Count == 1, "load failure is delivered once");

        List<bool> reentrant = new List<bool>();
        List<bool> nested = new List<bool>();
        service.ShowRewardedVideoAd("reward-revive", value =>
        {
            reentrant.Add(value);
            service.ShowRewardedVideoAd("reward-revive", nested.Add);
            Check(nested.Count == 0 && ad.LoadCalls == 3,
                "completion callback can safely queue the next request");
        });
        Check(ad.LoadCalls == 2 && WxApi.CreatedAds.Count == 1, "next request after failure reuses slot");
        ad.CompleteLoad();
        ad.Close(true);
        Check(Joined(reentrant) == "True" && nested.Count == 0,
            "slot releases before notifying completion, allowing a queued retry");
        List<bool> afterNested = new List<bool>();
        service.ShowRewardedVideoAd("reward-revive", afterNested.Add);
        Check(Joined(afterNested) == "False" && WxApi.CreatedAds.Count == 1 && ad.LoadCalls == 3,
            "queued retry is now active and rejects a concurrent request");
        ad.FailLoad();
        Check(Joined(nested) == "False" && reentrant.Count == 1,
            "queued retry receives only its own completion");
    }

    private static void TestRewardFailurePaths()
    {
        WeChatPlatformService service = NewReadyService();
        WxApi.ThrowOnCreate = true;
        List<bool> createThrows = new List<bool>();
        service.ShowRewardedVideoAd("reward-create-throws", createThrows.Add);
        Check(Joined(createThrows) == "False" && WxApi.CreatedAds.Count == 0,
            "CreateRewardedVideoAd exception denies without creating a slot");
        Check(HasLog("ERROR", "reward-create-throws"), "creation exception is diagnosed");
        WxApi.ThrowOnCreate = false;

        WxApi.ReturnNullOnCreate = true;
        List<bool> createNull = new List<bool>();
        service.ShowRewardedVideoAd("reward-create-null", createNull.Add);
        Check(Joined(createNull) == "False" && WxApi.CreatedAds.Count == 0,
            "null ad from SDK denies without caching");
        WxApi.ReturnNullOnCreate = false;

        WxApi.ThrowOnLoadForNewAds = true;
        List<bool> loadThrows = new List<bool>();
        service.ShowRewardedVideoAd("reward-load-throws", loadThrows.Add);
        Check(Joined(loadThrows) == "False" && WxApi.CreatedAds.Count == 1,
            "synchronous Load exception denies once");
        Check(HasLog("ERROR", "reward-load-throws"), "load exception is diagnosed");
        WXRewardedVideoAd loadAd = WxApi.CreatedAds[0];
        loadAd.Close(true);
        loadAd.EmitError();
        Check(loadThrows.Count == 1, "slot reset after Load exception ignores stale callbacks");
        WxApi.ThrowOnLoadForNewAds = false;

        WeChatPlatformService showService = NewReadyService();
        WxApi.ThrowOnShowForNewAds = true;
        List<bool> showThrows = new List<bool>();
        showService.ShowRewardedVideoAd("reward-show-throws", showThrows.Add);
        WXRewardedVideoAd showAd = WxApi.CreatedAds[0];
        Check(showAd.LoadCalls == 1 && showAd.ShowCalls == 0 && showThrows.Count == 0,
            "Show exception is pending until SDK reports load success");
        showAd.CompleteLoad();
        Check(Joined(showThrows) == "False", "synchronous Show exception denies once");
        Check(HasLog("ERROR", "reward-show-throws"), "show exception is diagnosed");
        showAd.Close(true);
        showAd.FailShow();
        Check(showThrows.Count == 1, "slot reset after Show exception ignores stale callbacks");
        WxApi.ThrowOnShowForNewAds = false;

        List<bool> sdkError = new List<bool>();
        WXRewardedVideoAd errorAd = StartReward(showService, "reward-sdk-error", sdkError);
        errorAd.CompleteLoad();
        errorAd.EmitError();
        Check(Joined(sdkError) == "False", "SDK error while showing denies once");
        errorAd.Close(true);
        errorAd.FailShow();
        Check(sdkError.Count == 1, "late callbacks after SDK error cannot grant reward");

        List<bool> loadFail = new List<bool>();
        WXRewardedVideoAd failAd = StartReward(showService, "reward-show-fail", loadFail);
        failAd.CompleteLoad();
        failAd.FailShow();
        Check(Joined(loadFail) == "False", "SDK Show failure denies once");
        failAd.Close(true);
        Check(loadFail.Count == 1, "late close after Show failure cannot grant reward");
    }

    private static void TestPlacementConfiguration()
    {
        WeChatPlatformService service = NewReadyService();
        Check(service is IRewardedPlacementConfigurator, "WeChat service exposes the host ad-unit configurator contract");
        IRewardedPlacementConfigurator configurator = service;
        configurator.ConfigureAdUnits(new Dictionary<string, string>
        {
            { "offline_earnings_x2", "adunit-formal-offline" },
            { "facility_overclock_15m", "  adunit-formal-overclock  " },
            { "flight_reward_x2", "   " },
            { "contract_refresh", null }
        });
        List<RewardedAdResult> missing = new List<RewardedAdResult>();
        service.RequestRewardedAd("flight_reward_x2", missing.Add);
        service.RequestRewardedAd("contract_refresh", missing.Add);
        service.RequestRewardedAd("unknown_placement", missing.Add);
        Check(string.Join(",", missing) == "Unavailable,Unavailable,Unavailable" && WxApi.CreatedAds.Count == 0,
            "unconfigured placement keys settle Unavailable without creating SDK ads");

        List<RewardedAdResult> mapped = new List<RewardedAdResult>();
        service.RequestRewardedAd("facility_overclock_15m", mapped.Add);
        Check(WxApi.CreatedAds.Count == 1 && WxApi.CreatedAds[0].AdUnitId == "adunit-formal-overclock" && mapped.Count == 0,
            "placement key resolves to the trimmed configured WX ad unit id");
        Check(WxApi.CreatedAds[0].LoadCalls == 1, "configured placement begins the normal rewarded load");
        WxApi.CreatedAds[0].FailLoad();
        Check(string.Join(",", mapped) == "LoadFailed", "structured LoadFailed maps a load failure without rewarding");
    }

    private static void TestShareAndHapticsAndGc()
    {
        WeChatPlatformService service = NewReadyService();
        int menusAfterInit = WxApi.ShareMenuCalls;
        service.ShareGame("星港远征", "https://example.invalid/share.png", "mode=coop&from=invite");
        service.ShareGame("第二次分享", "https://example.invalid/two.png");
        Check(WxApi.ShareMenuCalls == menusAfterInit, "share calls do not recreate a working share menu");
        Check(WxApi.ShareMessages.Count == 2, "each ShareGame dispatches one share message");
        Check(WxApi.ShareMessages[0].title == "星港远征"
            && WxApi.ShareMessages[0].imageUrl == "https://example.invalid/share.png"
            && WxApi.ShareMessages[0].query == "mode=coop&from=invite", "share payload reaches SDK intact");
        Check(WxApi.ShareMessages[1].query == "", "omitted share query becomes empty string");
        service.ShareGame(null, null, null);
        Check(WxApi.ShareMessages[2].title == "" && WxApi.ShareMessages[2].imageUrl == ""
            && WxApi.ShareMessages[2].query == "", "null share fields are normalized");

        service.VibrateShort(HapticStyle.Light);
        service.VibrateShort(HapticStyle.Medium);
        service.VibrateShort(HapticStyle.Heavy);
        service.VibrateShort((HapticStyle)999);
        Check(WxApi.Vibrations.Count == 4, "each haptic hint is forwarded");
        Check(WxApi.Vibrations[0].type == "light" && WxApi.Vibrations[1].type == "medium"
            && WxApi.Vibrations[2].type == "heavy" && WxApi.Vibrations[3].type == "medium",
            "haptic styles map to SDK strings");

        service.TriggerGC();
        service.TriggerGC();
        Check(WxApi.TriggerGCCalls == 2, "GC hints forward to WX.TriggerGC");

        ResetStubs();
        WxApi.ThrowOnShareMenu = true;
        WeChatPlatformService recovering = new WeChatPlatformService();
        recovering.Initialize(() => { });
        WxApi.CompleteInit(200);
        Check(recovering.IsReady && WxApi.ShareMenuCalls == 1, "share menu exception does not fail SDK init");
        Check(HasLog("WARNING", "Share menu"), "share menu failure is diagnosed as warning");
        WxApi.ThrowOnShareMenu = false;
        recovering.ShareGame("恢复分享", "https://example.invalid/recover.png", "retry=1");
        Check(WxApi.ShareMenuCalls == 2 && WxApi.ShareMessages.Count == 1,
            "failed share menu setup retries on the next share without dropping it");
        recovering.ShareGame("再次分享", "https://example.invalid/again.png", "retry=2");
        Check(WxApi.ShareMenuCalls == 2 && WxApi.ShareMessages.Count == 2,
            "successful share menu setup stays memoized");
    }

    private static void TestLifecycle()
    {
        WeChatPlatformService service = NewReadyService();
        List<string> seen = new List<string>();
        service.OnAppHide += () => seen.Add("hide");
        service.OnAppShow += () => seen.Add("show");
        WxApi.EmitHide();
        WxApi.EmitShow();
        Check(string.Join(",", seen) == "hide,show", "SDK lifecycle callbacks raise service events in order");
        Check(WxApi.HideRegistrations == 1 && WxApi.ShowRegistrations == 1,
            "lifecycle registration remains singular");
    }

    private static WeChatPlatformService NewReadyService()
    {
        ResetStubs();
        WeChatPlatformService service = new WeChatPlatformService();
        int ready = 0;
        service.Initialize(() => ready++);
        Check(!service.IsReady && ready == 0 && WxApi.InitSdkCalls == 1,
            "fresh service waits for SDK initialization");
        WxApi.CompleteInit(200);
        Check(service.IsReady && ready == 1, "fresh service becomes ready on code 200");
        return service;
    }

    private static WXRewardedVideoAd StartReward(
        WeChatPlatformService service,
        string placementId,
        List<bool> results)
    {
        int before = WxApi.CreatedAds.Count;
        service.ShowRewardedVideoAd(placementId, results.Add);
        Check(WxApi.CreatedAds.Count == before + 1, "uncached placement creates one rewarded ad");
        return WxApi.CreatedAds[WxApi.CreatedAds.Count - 1];
    }

    private static void ResetStubs()
    {
        WxApi.Reset();
        Debug.Clear();
    }

    private static bool HasLog(string level, string fragment)
    {
        string prefix = string.Concat(level, " ");
        return Debug.Lines.Exists(line =>
            line.StartsWith(prefix, StringComparison.Ordinal)
            && line.IndexOf(fragment, StringComparison.Ordinal) >= 0);
    }

    private static string Joined(List<bool> values)
    {
        return string.Join(",", values);
    }

    private static void ExpectArgumentException(Action action, string name)
    {
        try
        {
            action();
        }
        catch (ArgumentException)
        {
            _passed++;
            return;
        }

        throw new Exception(name);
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
