using System;
using System.Collections.Generic;
using Starbase.Platform;
using UnityEngine;

internal static class Program
{
    private static int _passed;

    public static int Main()
    {
        try
        {
            Run();
            Console.WriteLine(
                "PASS EditorMockPlatformService: {0} checks; PlayerPrefs and simulated callbacks verified.",
                _passed);
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine("FAIL EditorMockPlatformService: {0}", error.Message);
            return 1;
        }
    }

    private static void Run()
    {
        PlayerPrefs.DeleteAll();
        Debug.Clear();
        EditorMockPlatformService service = new EditorMockPlatformService();
        Check(!service.IsInitialized, "mock starts uninitialized");

        int readyCount = 0;
        service.Initialize(() => readyCount++);
        Check(service.IsInitialized, "Initialize marks ready");
        Check(readyCount == 1, "Initialize invokes ready callback once");
        service.Initialize(() => readyCount++);
        Check(service.IsInitialized && readyCount == 2, "Initialize stays usable");

        Check(service.LoadString("missing", "fallback") == "fallback", "missing key uses default");
        Check(service.LoadString("missing") == "", "missing key defaults to empty");
        service.SaveString("pilot", "侠客");
        Check(service.LoadString("pilot") == "侠客", "string persists through PlayerPrefs");
        Check(PlayerPrefs.GetString("pilot", "") == "侠客", "mock writes the real Editor store boundary");
        service.SaveString("pilot", "领航员");
        Check(service.LoadString("pilot") == "领航员" && service.SaveCount == 2, "saving overwrites existing value");
        service.SaveString("nullable", null);
        Check(service.LoadString("nullable", "fallback") == "", "null is stored as empty string");
        ExpectArgumentException(() => service.SaveString(null, "x"), "SaveString rejects null key");
        ExpectArgumentException(() => service.SaveString("", "x"), "SaveString rejects empty key");
        ExpectArgumentException(() => service.LoadString(null), "LoadString rejects null key");
        ExpectArgumentException(() => service.LoadString(""), "LoadString rejects empty key");

        bool? granted = null;
        service.ShowRewardedVideoAd("reward-double-credits", value => granted = value);
        Check(granted == true, "valid rewarded placement grants synchronously");
        Check(service.LastAdPlacementId == "reward-double-credits" && service.LastRewardGranted == true,
            "rewarded placement is observable");
        service.ShowRewardedVideoAd("", value => granted = value);
        Check(granted == false && service.LastRewardGranted == false, "empty placement denies reward");
        service.ShowRewardedVideoAd(null, value => granted = value);
        Check(granted == false && service.LastAdPlacementId == "", "null placement denies reward");
        granted = null;
        service.ShowRewardedVideoAd("reward-double-credits", null);
        Check(service.LastRewardGranted == true && granted == null, "null reward observer is accepted");

        service.ShareGame("STARBASE", "https://example.invalid/share.png", "from=editor");
        Check(service.LastShareTitle == "STARBASE"
            && service.LastShareImageUrl == "https://example.invalid/share.png"
            && service.LastShareQuery == "from=editor", "share payload is captured");
        service.ShareGame(null, null, null);
        Check(service.LastShareTitle == "" && service.LastShareImageUrl == "" && service.LastShareQuery == "",
            "null share fields are normalized");

        service.VibrateShort(HapticStyle.Light);
        Check(service.LastHapticStyle == HapticStyle.Light, "light haptic is simulated");
        service.VibrateShort(HapticStyle.Medium);
        Check(service.LastHapticStyle == HapticStyle.Medium, "medium haptic is simulated");
        service.VibrateShort(HapticStyle.Heavy);
        Check(service.LastHapticStyle == HapticStyle.Heavy, "heavy haptic is simulated");

        service.TriggerGC();
        service.TriggerGC();
        Check(service.TriggerGCCount == 2, "GC hints are counted without forcing Editor collection");

        List<string> lifecycle = new List<string>();
        service.OnAppHide += () => lifecycle.Add("hide");
        service.OnAppShow += () => lifecycle.Add("show");
        service.SimulateAppHide();
        service.SimulateAppShow();
        Check(string.Join(",", lifecycle) == "hide,show", "lifecycle simulation raises events in order");
        Check(Debug.Lines.Count > 0, "mock diagnostics use UnityEngine.Debug");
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
