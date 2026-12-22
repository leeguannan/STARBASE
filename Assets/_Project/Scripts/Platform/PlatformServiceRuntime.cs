using System;

namespace Starbase.Platform
{
    /// <summary>Selects the concrete host adapter once at the composition root.</summary>
    public static class PlatformServiceRuntime
    {
        public static IPlatformService CreateForCurrentPlatform()
        {
#if UNITY_EDITOR
            return new EditorMockPlatformService();
#elif UNITY_WEIXINMINIGAME || UNITY_WEBGL || WEIXINMINIGAME
            return new WeChatPlatformService();
#else
            throw new PlatformNotSupportedException("No IPlatformService adapter is available for this player target.");
#endif
        }
    }
}
