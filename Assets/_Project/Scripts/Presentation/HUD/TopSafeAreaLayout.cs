using System;
using System.Reflection;
using UnityEngine;

namespace Starbase.Presentation.HUD
{
    /// <summary>
    /// Single source of truth for the top HUD keep-out. Safe-area crop is combined with the live
    /// WeChat capsule bottom (CSS pixels, top-left origin) and converted into Canvas reference units.
    /// </summary>
    public static class TopSafeAreaLayout
    {
        public const float CapsuleBreathingPx = 10f;
        public const float HeaderContentTop = 20f;
        public const float FlightContentTop = 22f;

        public static float ComputeTopInset(float screenWidth, float screenHeight, float referenceWidth, float referenceHeight,
            Rect safeArea, Rect capsule, bool capsuleAvailable)
        {
            if (screenWidth <= 0f || screenHeight <= 0f || referenceWidth <= 0f || referenceHeight <= 0f) { return 0f; }
            float scale = Mathf.Min(screenWidth / referenceWidth, screenHeight / referenceHeight);
            if (scale <= 0f || float.IsNaN(scale) || float.IsInfinity(scale)) { return 0f; }
            float safeTop = Mathf.Max(0f, (screenHeight - safeArea.yMax) / scale);
            float capsuleTop = 0f;
            if (capsuleAvailable && capsule.height > 0f && capsule.width > 0f)
            {
                capsuleTop = Mathf.Max(0f, capsule.yMax / scale + CapsuleBreathingPx);
            }
            return Mathf.Max(safeTop, capsuleTop);
        }

        /// <summary>Reads the live device. Editor and non-WeChat players have no capsule, only Screen.safeArea.</summary>
        public static float CurrentTopInset(float referenceWidth, float referenceHeight)
        {
            Rect capsule = new Rect();
            bool available = TryReadWeChatCapsule(out capsule);
            return ComputeTopInset(Screen.width, Screen.height, referenceWidth, referenceHeight, Screen.safeArea, capsule, available);
        }

        public static float HeaderShift(float inset) { return Mathf.Max(0f, inset - HeaderContentTop); }
        public static float FlightShift(float inset) { return Mathf.Max(0f, inset - FlightContentTop); }

        public static void PlaceHeader(RectTransform rect, float referenceWidth, float referenceHeight)
        {
            if (rect == null) { return; }
            Vector2 p = rect.anchoredPosition; p.y = -HeaderShift(CurrentTopInset(referenceWidth, referenceHeight)); rect.anchoredPosition = p;
        }

        public static void PlaceFlightBand(RectTransform rect, float referenceWidth, float referenceHeight, float baseY)
        {
            if (rect == null) { return; }
            Vector2 p = rect.anchoredPosition;
            // Flight bands stretch horizontally while their vertical anchors sit at the top edge.
            // TopStretch authored anchoredPosition.y at half the negative height (pivot 0.5), so setting
            // it to zero would lift the band out of the display. Keep that authored centre and only add
            // the safe-area displacement.
            p.y = FlightBandAnchoredY(rect.rect.height, rect.pivot.y, CurrentTopInset(referenceWidth, referenceHeight), baseY);
            rect.anchoredPosition = p;
        }

        /// <summary>Vertical position of a top-stretched flight band, before its authored offsets are applied.</summary>
        public static float FlightBandAnchoredY(float height, float pivotY, float inset, float baseY)
        {
            return -(1f - pivotY) * height + baseY - FlightShift(inset);
        }

        private static bool TryReadWeChatCapsule(out Rect result)
        {
            result = new Rect();
#if (UNITY_WEIXINMINIGAME || WEIXINMINIGAME || UNITY_WEBGL) && !UNITY_EDITOR
            try
            {
                Type wx = null;
                Assembly[] assemblies = AppDomain.CurrentDomain.GetAssemblies();
                for (int i = 0; i < assemblies.Length && wx == null; i++)
                {
                    wx = assemblies[i].GetType("WX", false);
                }
                if (wx == null) { return false; }
                MethodInfo method = wx.GetMethod("GetMenuButtonBoundingClientRect", BindingFlags.Public | BindingFlags.Static);
                if (method == null) { return false; }
                object info = method.Invoke(null, null);
                if (info == null) { return false; }
                float left = ReadFloat(info, "left"), top = ReadFloat(info, "top");
                float right = ReadFloat(info, "right"), bottom = ReadFloat(info, "bottom");
                float width = ReadFloat(info, "width"), height = ReadFloat(info, "height");
                if (width <= 0f && right > left) { width = right - left; }
                if (height <= 0f && bottom > top) { height = bottom - top; }
                if (width <= 0f || height <= 0f) { return false; }
                // WX reports CSS/viewport pixels from the top. Unity Screen.safeArea and Screen.width use the
                // backbuffer, which may be scaled by pixelRatio. Normalise with the live window viewport first.
                float xScale = 1f, yScale = 1f;
                MethodInfo windowMethod = wx.GetMethod("GetWindowInfo", BindingFlags.Public | BindingFlags.Static);
                object window = windowMethod != null ? windowMethod.Invoke(null, null) : null;
                if (window != null)
                {
                    float windowWidth = ReadFloat(window, "windowWidth");
                    float windowHeight = ReadFloat(window, "windowHeight");
                    if (windowWidth > 0f && Screen.width > 0) { xScale = Screen.width / windowWidth; }
                    else { float ratio = ReadFloat(window, "pixelRatio"); if (ratio > 0f) { xScale = ratio; } }
                    if (windowHeight > 0f && Screen.height > 0) { yScale = Screen.height / windowHeight; } else { yScale = xScale; }
                }
                // Rect.yMax is the capsule bottom, now in the same pixel space as Screen.safeArea.
                result = new Rect(left * xScale, top * yScale, width * xScale, height * yScale);
                return true;
            }
            catch (Exception) { return false; }
#else
            return false;
#endif
        }

        private static float ReadFloat(object instance, string name)
        {
            Type type = instance.GetType();
            FieldInfo field = type.GetField(name, BindingFlags.Public | BindingFlags.Instance);
            if (field != null) { return Convert.ToSingle(field.GetValue(instance)); }
            PropertyInfo property = type.GetProperty(name, BindingFlags.Public | BindingFlags.Instance);
            return property != null ? Convert.ToSingle(property.GetValue(instance, null)) : 0f;
        }
    }
}
