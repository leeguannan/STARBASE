using Starbase.Data;
using Starbase.Presentation.Telemetry;
using TMPro;
using UnityEngine;

namespace Starbase.Presentation.Views
{
    public enum VehicleVisualMode { Hidden, VabTransfer, Ascent, BoosterDescent }
    public enum PopupTone { Yield, Recovered, Salvage, Alert, Information }

    /// <summary>A prebuilt low-poly vehicle. Geometry is never constructed after pool warm-up.</summary>
    public sealed class PooledVehicleView
    {
        public PooledVehicleView(Transform root, MeshRenderer flame, bool booster)
        {
            Root = root; Flame = flame; IsBooster = booster;
        }
        public Transform Root { get; private set; }
        public MeshRenderer Flame { get; private set; }
        public bool IsBooster { get; private set; }
        public RocketRig Rig;
        public MeshRenderer[] ThrustRenderers;
        public Vector3 FlameBaseScale;
        public VehicleVisualMode Mode;
        public object SimulationIdentity;
        public float Age;
        public float AscentStartAge;
        public bool LaunchAccepted;
        public Vector3 Origin;
        public Vector3 Destination;
        public void Hide()
        {
            Mode = VehicleVisualMode.Hidden;
            SimulationIdentity = null;
            LaunchAccepted = false;
            Age = 0f;
            SetThrust(false);
            if (Root.gameObject.activeSelf) { Root.gameObject.SetActive(false); }
        }
        public void SetThrust(bool enabled)
        {
            if (Rig != null) { Rig.SetThrust(enabled); return; }
            if (ThrustRenderers == null) { Flame.enabled = enabled; return; }
            for (int i = 0; i < ThrustRenderers.Length; i++) { ThrustRenderers[i].enabled = enabled; }
        }
    }

    /// <summary>Pooled emissive puff used for cold oxygen venting and landing bursts.</summary>
    public sealed class PooledEffectView
    {
        public PooledEffectView(GameObject root, MeshRenderer renderer)
        {
            Root = root; Renderer = renderer;
        }
        public GameObject Root { get; private set; }
        public MeshRenderer Renderer { get; private set; }
        public float Age;
        public float Duration;
        public Vector3 StartPosition;
        public Vector3 Velocity;
        public Vector3 StartScale;
        public Vector3 EndScale;
        public int Kind;
        public float Seed;
        public float SpinDegreesPerSec;
        public float SwirlRadius;
        public float SwirlPhase;
        public float FadeInFraction;
        public float FadeOutStart;
        public float AlphaScale;
        public Color Tint;
        public float GlowFalloff;
        public float GlowIntensity;
        public void Hide()
        {
            if (Root.activeSelf) { Root.SetActive(false); }
        }
    }

    /// <summary>A prebuilt LAS capsule. Only its transform, plume and activity change in flight.</summary>
    public sealed class PooledCrewEscapeView
    {
        public PooledCrewEscapeView(Transform root, MeshRenderer flame)
        {
            Root = root; Flame = flame;
        }
        public Transform Root { get; private set; }
        public MeshRenderer Flame { get; private set; }
        public float Age;
        public float Duration;
        public float ArcHeight;
        public float SpinDegrees;
        public float FlameCutoff;
        public Vector3 Origin;
        public Vector3 Destination;
        public void Hide()
        {
            Age = 0f;
            if (Flame != null) { Flame.enabled = false; }
            if (Root != null && Root.gameObject.activeSelf) { Root.gameObject.SetActive(false); }
        }
    }

    /// <summary>One preallocated TMP label used for payout and recovery feedback.</summary>
    public sealed class PooledPopupView
    {
        public PooledPopupView(GameObject root, RectTransform rect, TextMeshProUGUI label)
        {
            Root = root; Rect = rect; Label = label;
            Text = new FixedTextBuffer(128);
        }
        public GameObject Root { get; private set; }
        public RectTransform Rect { get; private set; }
        public TextMeshProUGUI Label { get; private set; }
        public FixedTextBuffer Text;
        public float Age;
        public float Duration;
        public bool IsNotice;
        public Vector2 StartAnchoredPosition;
        public float Rise;
        public int Tone;
        public int Lane;
        public float Delay;
        public Vector2 Anchor;
        public float OffsetX;
        public float FadeOutFraction;
        public bool Announced;
        public void WriteCurrency(string prefix, BigDouble amount)
        {
            Text.Clear();
            Text.Append(prefix);
            Text.AppendCurrency(amount);
            Label.SetCharArray(Text.Raw, 0, Text.Length);
        }
        public void WriteStagePayout(string stageId, BigDouble amount)
        {
            // Stage payouts are deliberately amount-only callouts: five staggered
            // rewards must stay legible above the vehicle without label collisions.
            Text.Clear();
            Text.Append('+');
            Text.AppendCurrency(amount);
            Label.SetCharArray(Text.Raw, 0, Text.Length);
        }
        public static void Hide(PooledPopupView view)
        {
            view.Announced = false;
            if (view.Root.activeSelf) { view.Root.SetActive(false); }
        }
    }
}
