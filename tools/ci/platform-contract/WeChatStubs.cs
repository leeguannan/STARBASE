using System;
using System.Collections.Generic;

// Compile-time facade mirroring the WeChatWASM 0.1.1 API surface used by
// WeChatPlatformService. Tests drive the callbacks that the real bridge emits.
namespace WeChatWASM
{
    public sealed class WXTextResponse
    {
        public int errCode;
    }

    public sealed class WXADErrorResponse
    {
        public int errCode;
        public string errMsg;
    }

    public sealed class WXRewardedVideoAdOnCloseResponse
    {
        public int errCode;
        public bool isEnded;
    }

    public sealed class GeneralCallbackResult
    {
        public string errMsg;
    }

    public sealed class OnShowListenerResult
    {
    }

    public sealed class WXCreateRewardedVideoAdParam
    {
        public string adUnitId;
    }

    public sealed class LaunchOptionsGame
    {
        public Dictionary<string, string> query;
    }

    public sealed class WXShareAppMessageParam
    {
        public string title;
        public string imageUrl;
        public string query;
    }

    public sealed class ShowShareMenuOption
    {
        public string[] menus;
        public bool? withShareTicket;
    }

    public sealed class ShareAppMessageOption
    {
        public string title;
        public string imageUrl;
        public string query;
    }

    public sealed class VibrateShortOption
    {
        public string type;
    }

    public sealed class WXRewardedVideoAd
    {
        public WXRewardedVideoAd(WXCreateRewardedVideoAdParam param)
        {
            Param = param;
        }

        public WXCreateRewardedVideoAdParam Param { get; }
        public string AdUnitId => Param.adUnitId;
        public int LoadCalls { get; private set; }
        public int ShowCalls { get; private set; }
        public int ErrorSubscriptions { get; private set; }
        public bool ThrowOnLoad;
        public bool ThrowOnShow;

        private Action<WXTextResponse> _loadSucceeded;
        private Action<WXADErrorResponse> _loadFailed;
        private Action<WXTextResponse> _showSucceeded;
        private Action<WXADErrorResponse> _showFailed;
        private Action<WXRewardedVideoAdOnCloseResponse> _closed;
        private Action<WXADErrorResponse> _errored;

        public void OnClose(Action<WXRewardedVideoAdOnCloseResponse> listener)
        {
            _closed = listener;
        }

        public void OnError(Action<WXADErrorResponse> listener)
        {
            _errored = listener;
            ErrorSubscriptions++;
        }

        public void Load(Action<WXTextResponse> succeeded, Action<WXADErrorResponse> failed)
        {
            LoadCalls++;
            _loadSucceeded = succeeded;
            _loadFailed = failed;
            if (ThrowOnLoad)
            {
                throw new InvalidOperationException("stub Load dispatch failure");
            }
        }

        public void Show(Action<WXTextResponse> succeeded, Action<WXADErrorResponse> failed)
        {
            ShowCalls++;
            _showSucceeded = succeeded;
            _showFailed = failed;
            if (ThrowOnShow)
            {
                throw new InvalidOperationException("stub Show dispatch failure");
            }
        }

        public void CompleteLoad()
        {
            _loadSucceeded?.Invoke(new WXTextResponse());
        }

        public void FailLoad()
        {
            _loadFailed?.Invoke(new WXADErrorResponse { errCode = 1004, errMsg = "stub load failure" });
        }

        public void CompleteShow()
        {
            _showSucceeded?.Invoke(new WXTextResponse());
        }

        public void FailShow()
        {
            _showFailed?.Invoke(new WXADErrorResponse { errCode = 1004, errMsg = "stub show failure" });
        }

        public void Close(bool isEnded)
        {
            _closed?.Invoke(new WXRewardedVideoAdOnCloseResponse { isEnded = isEnded });
        }

        public void EmitError()
        {
            _errored?.Invoke(new WXADErrorResponse { errCode = 1004, errMsg = "stub SDK error" });
        }
    }

    public static class WX
    {
        public static readonly List<WXRewardedVideoAd> CreatedAds = new List<WXRewardedVideoAd>();
        public static readonly List<ShareAppMessageOption> ShareMessages = new List<ShareAppMessageOption>();
        public static readonly List<VibrateShortOption> Vibrations = new List<VibrateShortOption>();
        public static readonly Dictionary<string, string> Storage = new Dictionary<string, string>();

        public static int InitSdkCalls;
        public static Action<int> PendingInit;
        public static Action<GeneralCallbackResult> HideHandler;
        public static Action<OnShowListenerResult> ShowHandler;
        public static int HideRegistrations;
        public static int ShowRegistrations;
        public static int TriggerGCCalls;
        public static int ReportGameStartCalls;
        public static int ShareMenuCalls;
        public static ShowShareMenuOption LastShareMenu;
        public static bool ThrowOnCreate;
        public static bool ReturnNullOnCreate;
        public static bool ThrowOnShareMenu;
        public static bool ThrowOnLoadForNewAds;
        public static bool ThrowOnShowForNewAds;
        public static LaunchOptionsGame LaunchOptions = new LaunchOptionsGame { query = new Dictionary<string, string>() };
        public static Action<Action<WXShareAppMessageParam>> PassiveShareRegistrar;
        public static WXShareAppMessageParam PassiveShareParam;
        public static int PassiveShareRegistrations;
        public static bool ThrowOnLaunchOptions;
        public static bool ThrowOnPassiveShare;

        public static void Reset()
        {
            CreatedAds.Clear();
            ShareMessages.Clear();
            Vibrations.Clear();
            Storage.Clear();
            InitSdkCalls = 0;
            PendingInit = null;
            HideHandler = null;
            ShowHandler = null;
            HideRegistrations = 0;
            ShowRegistrations = 0;
            TriggerGCCalls = 0;
            ShareMenuCalls = 0;
            LastShareMenu = null;
            ThrowOnCreate = false;
            ReturnNullOnCreate = false;
            ThrowOnShareMenu = false;
            ThrowOnLoadForNewAds = false;
            ThrowOnShowForNewAds = false;
            LaunchOptions = new LaunchOptionsGame { query = new Dictionary<string, string>() };
            PassiveShareRegistrar = null;
            PassiveShareParam = null;
            PassiveShareRegistrations = 0;
            ThrowOnLaunchOptions = false;
            ThrowOnPassiveShare = false;
        }

        public static LaunchOptionsGame GetLaunchOptionsSync()
        {
            if (ThrowOnLaunchOptions)
            {
                throw new InvalidOperationException("stub GetLaunchOptionsSync failure");
            }

            return LaunchOptions;
        }

        public static void OnShareAppMessage(WXShareAppMessageParam param, Action<Action<WXShareAppMessageParam>> callback)
        {
            PassiveShareRegistrations++;
            if (ThrowOnPassiveShare)
            {
                throw new InvalidOperationException("stub OnShareAppMessage failure");
            }

            PassiveShareParam = param;
            PassiveShareRegistrar = callback;
        }

        public static void InitSDK(Action<int> callback)
        {
            InitSdkCalls++;
            PendingInit = callback;
        }

        public static void CompleteInit(int code)
        {
            Action<int> callback = PendingInit;
            PendingInit = null;
            callback?.Invoke(code);
        }

        public static void StorageSetStringSync(string key, string value)
        {
            Storage[key] = value;
        }

        public static string StorageGetStringSync(string key, string defaultValue)
        {
            return Storage.TryGetValue(key, out string value) ? value : defaultValue;
        }

        public static WXRewardedVideoAd CreateRewardedVideoAd(WXCreateRewardedVideoAdParam param)
        {
            if (ThrowOnCreate)
            {
                throw new InvalidOperationException("stub CreateRewardedVideoAd failure");
            }

            if (ReturnNullOnCreate)
            {
                return null;
            }

            WXRewardedVideoAd ad = new WXRewardedVideoAd(param);
            ad.ThrowOnLoad = ThrowOnLoadForNewAds;
            ad.ThrowOnShow = ThrowOnShowForNewAds;
            CreatedAds.Add(ad);
            return ad;
        }

        public static void ShowShareMenu(ShowShareMenuOption option)
        {
            ShareMenuCalls++;
            LastShareMenu = option;
            if (ThrowOnShareMenu)
            {
                throw new InvalidOperationException("stub ShowShareMenu failure");
            }
        }

        public static void ShareAppMessage(ShareAppMessageOption option)
        {
            ShareMessages.Add(option);
        }

        public static void VibrateShort(VibrateShortOption option)
        {
            Vibrations.Add(option);
        }

        public static void TriggerGC()
        {
            TriggerGCCalls++;
        }

        // WXBase.ReportGameStart is inherited by the official SDK's partial WX class.
        public static void ReportGameStart()
        {
            ReportGameStartCalls++;
        }

        public static void OnHide(Action<GeneralCallbackResult> listener)
        {
            HideRegistrations++;
            HideHandler = listener;
        }

        public static void OnShow(Action<OnShowListenerResult> listener)
        {
            ShowRegistrations++;
            ShowHandler = listener;
        }

        public static void EmitHide()
        {
            HideHandler?.Invoke(new GeneralCallbackResult());
        }

        public static void EmitShow()
        {
            ShowHandler?.Invoke(new OnShowListenerResult());
        }
    }
}
