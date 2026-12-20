using System;
using System.Collections.Generic;

namespace Starbase.Data.Configuration
{
    public sealed class PresentationRuntimeConfig
    {
        internal PresentationRuntimeConfig(long startingFunds, int startRocketTier, string autoUnlockMilestoneId, double telemetryRefreshIntervalSec)
        {
            StartingFunds = startingFunds;
            StartRocketTier = startRocketTier;
            AutoUnlockMilestoneId = autoUnlockMilestoneId;
            TelemetryRefreshIntervalSec = telemetryRefreshIntervalSec;
        }
        public long StartingFunds { get; private set; }
        public int StartRocketTier { get; private set; }
        public string AutoUnlockMilestoneId { get; private set; }
        public double TelemetryRefreshIntervalSec { get; private set; }
    }

    public sealed class PresentationPointConfig
    {
        internal PresentationPointConfig(double x, double y, double z) { X = x; Y = y; Z = z; }
        public double X { get; private set; }
        public double Y { get; private set; }
        public double Z { get; private set; }
    }

    public sealed class PresentationCameraConfig
    {
        internal PresentationCameraConfig(double x, double y, double z, double tiltDeg, double orthographicSize)
        { X = x; Y = y; Z = z; TiltDeg = tiltDeg; OrthographicSize = orthographicSize; }
        public double X { get; private set; }
        public double Y { get; private set; }
        public double Z { get; private set; }
        public double TiltDeg { get; private set; }
        public double OrthographicSize { get; private set; }
    }

    public sealed class PresentationLayoutConfig
    {
        internal PresentationLayoutConfig(PresentationCameraConfig camera, PresentationPointConfig vab, PresentationPointConfig pad, PresentationPointConfig recovery, double flightTopY, double flightHorizontalDrift)
        {
            Camera = camera; Vab = vab; Pad = pad; Recovery = recovery;
            FlightTopY = flightTopY; FlightHorizontalDrift = flightHorizontalDrift;
        }
        public PresentationCameraConfig Camera { get; private set; }
        public PresentationPointConfig Vab { get; private set; }
        public PresentationPointConfig Pad { get; private set; }
        public PresentationPointConfig Recovery { get; private set; }
        public double FlightTopY { get; private set; }
        public double FlightHorizontalDrift { get; private set; }
    }

    public sealed class PresentationTimingConfig
    {
        internal PresentationTimingConfig(double transferDurationSec, double ascentDurationSec, double popupDurationSec, double popupRise, double landingStartY, double mistDurationSec, double burstDurationSec, double flashDurationSec,
            double flamePulseRadiansPerSec, double descentSwayRadiansPerSec, double descentSwayAmplitude, double landingFlameCutoffProgress)
        {
            TransferDurationSec = transferDurationSec; AscentDurationSec = ascentDurationSec;
            PopupDurationSec = popupDurationSec; PopupRise = popupRise; LandingStartY = landingStartY;
            MistDurationSec = mistDurationSec; BurstDurationSec = burstDurationSec; FlashDurationSec = flashDurationSec;
            FlamePulseRadiansPerSec = flamePulseRadiansPerSec; DescentSwayRadiansPerSec = descentSwayRadiansPerSec;
            DescentSwayAmplitude = descentSwayAmplitude; LandingFlameCutoffProgress = landingFlameCutoffProgress;
        }
        public double TransferDurationSec { get; private set; }
        public double AscentDurationSec { get; private set; }
        public double PopupDurationSec { get; private set; }
        public double PopupRise { get; private set; }
        public double LandingStartY { get; private set; }
        public double MistDurationSec { get; private set; }
        public double BurstDurationSec { get; private set; }
        public double FlashDurationSec { get; private set; }
        public double FlamePulseRadiansPerSec { get; private set; }
        public double DescentSwayRadiansPerSec { get; private set; }
        public double DescentSwayAmplitude { get; private set; }
        public double LandingFlameCutoffProgress { get; private set; }
    }

    public sealed class PresentationPoolConfig
    {
        internal PresentationPoolConfig(int rocketCount, int boosterCount, int mistCount, int burstCount, int popupCount, int crewEscapeCount)
        { RocketCount = rocketCount; BoosterCount = boosterCount; MistCount = mistCount; BurstCount = burstCount; PopupCount = popupCount; CrewEscapeCount = crewEscapeCount; }
        public int RocketCount { get; private set; }
        public int BoosterCount { get; private set; }
        public int MistCount { get; private set; }
        public int BurstCount { get; private set; }
        public int PopupCount { get; private set; }
        public int CrewEscapeCount { get; private set; }
    }

    public sealed class PresentationHudConfig
    {
        internal PresentationHudConfig(double referenceWidth, double referenceHeight, double sideMargin, double topMargin, double bottomMargin, double panelHeight, double bottomPanelHeight, double factoryRowHeight, double buttonWidth, double padding, double titleFontSize, double labelFontSize, double valueFontSize, double smallFontSize, double buttonFontSize)
        {
            ReferenceWidth = referenceWidth; ReferenceHeight = referenceHeight; SideMargin = sideMargin;
            TopMargin = topMargin; BottomMargin = bottomMargin; PanelHeight = panelHeight;
            BottomPanelHeight = bottomPanelHeight; FactoryRowHeight = factoryRowHeight; ButtonWidth = buttonWidth;
            Padding = padding; TitleFontSize = titleFontSize; LabelFontSize = labelFontSize;
            ValueFontSize = valueFontSize; SmallFontSize = smallFontSize; ButtonFontSize = buttonFontSize;
        }
        public double ReferenceWidth { get; private set; }
        public double ReferenceHeight { get; private set; }
        public double SideMargin { get; private set; }
        public double TopMargin { get; private set; }
        public double BottomMargin { get; private set; }
        public double PanelHeight { get; private set; }
        public double BottomPanelHeight { get; private set; }
        public double FactoryRowHeight { get; private set; }
        public double ButtonWidth { get; private set; }
        public double Padding { get; private set; }
        public double TitleFontSize { get; private set; }
        public double LabelFontSize { get; private set; }
        public double ValueFontSize { get; private set; }
        public double SmallFontSize { get; private set; }
        public double ButtonFontSize { get; private set; }
    }

    public sealed class PresentationPaletteConfig
    {
        internal PresentationPaletteConfig(string background, string water, string land, string concrete, string hull, string darkSteel, string orange, string amber, string cyan, string green, string red, string mist, string flameCore, string flameOuter, string hudPanel, string hudBorder, string hudText, string hudMuted, string hudButton, string hudButtonDisabled)
        {
            Background = background; Water = water; Land = land; Concrete = concrete; Hull = hull;
            DarkSteel = darkSteel; Orange = orange; Amber = amber; Cyan = cyan; Green = green;
            Red = red; Mist = mist; FlameCore = flameCore; FlameOuter = flameOuter; HudPanel = hudPanel;
            HudBorder = hudBorder; HudText = hudText; HudMuted = hudMuted; HudButton = hudButton; HudButtonDisabled = hudButtonDisabled;
        }
        public string Background { get; private set; }
        public string Water { get; private set; }
        public string Land { get; private set; }
        public string Concrete { get; private set; }
        public string Hull { get; private set; }
        public string DarkSteel { get; private set; }
        public string Orange { get; private set; }
        public string Amber { get; private set; }
        public string Cyan { get; private set; }
        public string Green { get; private set; }
        public string Red { get; private set; }
        public string Mist { get; private set; }
        public string FlameCore { get; private set; }
        public string FlameOuter { get; private set; }
        public string HudPanel { get; private set; }
        public string HudBorder { get; private set; }
        public string HudText { get; private set; }
        public string HudMuted { get; private set; }
        public string HudButton { get; private set; }
        public string HudButtonDisabled { get; private set; }
    }

    /// <summary>Layout and timing for the altitude telemetry strip and queued milestone banner.</summary>
    public sealed class PresentationMilestoneHudConfig
    {
        internal PresentationMilestoneHudConfig(double panelGap, double panelHeight, double progressBarHeight,
            double celebrateDurationSec, double bannerHeight, int celebrationQueueCapacity)
        {
            PanelGap = panelGap;
            PanelHeight = panelHeight;
            ProgressBarHeight = progressBarHeight;
            CelebrateDurationSec = celebrateDurationSec;
            BannerHeight = bannerHeight;
            CelebrationQueueCapacity = celebrationQueueCapacity;
        }
        public double PanelGap { get; private set; }
        public double PanelHeight { get; private set; }
        public double ProgressBarHeight { get; private set; }
        public double CelebrateDurationSec { get; private set; }
        public double BannerHeight { get; private set; }
        public int CelebrationQueueCapacity { get; private set; }
    }

    /// <summary>Visual thresholds for the five socket-attached rocket modules and generation plumes.</summary>
    public sealed class PresentationAssemblerConfig
    {
        internal PresentationAssemblerConfig(int twinEngineLevel, int tripleEngineLevel, int sideBoostersLevel,
            int gridFinsLevel, int titaniumGridFinsLevel, int commercialFairingLevel, int heavyFairingLevel,
            int antennaLevel, int sensorRingLevel, double tankStretchPerLevel, double maxTankStretch,
            double fairingStretchPerLevel, double maxFairingStretch, int methaloxStartTier,
            double[] tierHullWidths, double[] tierHullHeights, string methaloxCore, string methaloxOuter,
            string titanium, string avionicsGlow)
        {
            TwinEngineLevel = twinEngineLevel; TripleEngineLevel = tripleEngineLevel; SideBoostersLevel = sideBoostersLevel;
            GridFinsLevel = gridFinsLevel; TitaniumGridFinsLevel = titaniumGridFinsLevel;
            CommercialFairingLevel = commercialFairingLevel; HeavyFairingLevel = heavyFairingLevel;
            AntennaLevel = antennaLevel; SensorRingLevel = sensorRingLevel;
            TankStretchPerLevel = tankStretchPerLevel; MaxTankStretch = maxTankStretch;
            FairingStretchPerLevel = fairingStretchPerLevel; MaxFairingStretch = maxFairingStretch;
            MethaloxStartTier = methaloxStartTier; TierHullWidths = tierHullWidths; TierHullHeights = tierHullHeights;
            MethaloxCore = methaloxCore; MethaloxOuter = methaloxOuter; Titanium = titanium; AvionicsGlow = avionicsGlow;
        }
        public int TwinEngineLevel { get; private set; }
        public int TripleEngineLevel { get; private set; }
        public int SideBoostersLevel { get; private set; }
        public int GridFinsLevel { get; private set; }
        public int TitaniumGridFinsLevel { get; private set; }
        public int CommercialFairingLevel { get; private set; }
        public int HeavyFairingLevel { get; private set; }
        public int AntennaLevel { get; private set; }
        public int SensorRingLevel { get; private set; }
        public double TankStretchPerLevel { get; private set; }
        public double MaxTankStretch { get; private set; }
        public double FairingStretchPerLevel { get; private set; }
        public double MaxFairingStretch { get; private set; }
        public int MethaloxStartTier { get; private set; }
        public double[] TierHullWidths { get; private set; }
        public double[] TierHullHeights { get; private set; }
        public double HullWidthForTier(int tier) { return TierHullWidths[Math.Max(0, Math.Min(TierHullWidths.Length - 1, tier - 1))]; }
        public double HullHeightForTier(int tier) { return TierHullHeights[Math.Max(0, Math.Min(TierHullHeights.Length - 1, tier - 1))]; }
        public string MethaloxCore { get; private set; }
        public string MethaloxOuter { get; private set; }
        public string Titanium { get; private set; }
        public string AvionicsGlow { get; private set; }
    }

    /// <summary>Storage cadence and rewarded placement selection; no platform calls live in Data.</summary>
    public sealed class PresentationPersistenceConfig
    {
        internal PresentationPersistenceConfig(string saveKey, double autoSaveIntervalSec, double eventSaveThrottleSec, string rewardedPlacementId, string contractRewardedPlacementId)
        {
            SaveKey = saveKey;
            AutoSaveIntervalSec = autoSaveIntervalSec;
            EventSaveThrottleSec = eventSaveThrottleSec;
            RewardedPlacementId = rewardedPlacementId;
            ContractRewardedPlacementId = contractRewardedPlacementId;
        }
        public string SaveKey { get; private set; }
        public double AutoSaveIntervalSec { get; private set; }
        public double EventSaveThrottleSec { get; private set; }
        public string RewardedPlacementId { get; private set; }
        public string ContractRewardedPlacementId { get; private set; }
    }

    /// <summary>Authored camera, altitude and atmosphere parameters for the isolated flight zone.</summary>
    public sealed class PresentationFlightZoneConfig
    {
        internal PresentationFlightZoneConfig() { }
        public PresentationPointConfig Origin { get; internal set; }
        public PresentationCameraConfig Camera { get; internal set; }
        public double TransitionDurationSec { get; internal set; }
        public double CommandDebounceSec { get; internal set; }
        public double BaseRevealProgress { get; internal set; }
        public double[] AltitudeStopsKm { get; internal set; }
        public double AltitudeFollowTravel { get; internal set; }
        public double AltitudeFollowResponseSec { get; internal set; }
        public double ShakeAmplitude { get; internal set; }
        public double ShakeFrequencyPrimaryHz { get; internal set; }
        public double ShakeFrequencySecondaryHz { get; internal set; }
        public double ShakeSecondaryRatio { get; internal set; }
        public double ThrustPulseAmplitude { get; internal set; }
        public double ThrustPulseHz { get; internal set; }
        public double AtmosphereDistance { get; internal set; }
        public double AtmosphereMargin { get; internal set; }
        public double StarVisibilityStart { get; internal set; }
        public double StarVisibilityFull { get; internal set; }
        public double StarDensity { get; internal set; }
        public double StarSeed { get; internal set; }
        public double StarSize { get; internal set; }
        public double StarBrightness { get; internal set; }
        public double LimbRevealStart { get; internal set; }
        public double LimbRevealEnd { get; internal set; }
        public double LimbArcBase { get; internal set; }
        public double LimbArcBulge { get; internal set; }
        public double LimbGlowWidth { get; internal set; }
        public double LimbCoreWidth { get; internal set; }
        public double LimbStrength { get; internal set; }
        public double PlanetShade { get; internal set; }
        public string SeaTop { get; internal set; }
        public string SeaHorizon { get; internal set; }
        public string StratosphereTop { get; internal set; }
        public string StratosphereHorizon { get; internal set; }
        public string NearSpaceTop { get; internal set; }
        public string NearSpaceHorizon { get; internal set; }
        public string DeepSpaceTop { get; internal set; }
        public string DeepSpaceHorizon { get; internal set; }
        public string LimbCore { get; internal set; }
        public string LimbGlow { get; internal set; }
        public string LimbPlanet { get; internal set; }
        public string Star { get; internal set; }
    }

    public sealed class PresentationRules
    {
        internal PresentationRules(int schemaVersion, PresentationRuntimeConfig runtime, PresentationLayoutConfig layout, PresentationTimingConfig timing, PresentationPoolConfig pools, PresentationHudConfig hud, PresentationPaletteConfig palette)
        { SchemaVersion = schemaVersion; Runtime = runtime; Layout = layout; Timing = timing; Pools = pools; Hud = hud; Palette = palette; }
        public int SchemaVersion { get; private set; }
        public double DirectionalLightIntensity { get; private set; }
        public double DirectionalLightEulerX { get; private set; }
        public double DirectionalLightEulerY { get; private set; }
        public PresentationRuntimeConfig Runtime { get; private set; }
        public PresentationLayoutConfig Layout { get; private set; }
        public PresentationTimingConfig Timing { get; private set; }
        public PresentationPoolConfig Pools { get; private set; }
        public PresentationHudConfig Hud { get; private set; }
        public PresentationPaletteConfig Palette { get; private set; }
        public PresentationAssemblerConfig Assembler { get; private set; }
        public PresentationMilestoneHudConfig MilestoneHud { get; private set; }
        public PresentationPersistenceConfig Persistence { get; private set; }
        public PresentationFlightZoneConfig FlightZone { get; private set; }

        internal static PresentationRules FromJson(JsonValue root, int schemaVersion)
        {
            const string Path = "presentation.json";
            JsonValue runtime = ConfigFields.Object(ConfigFields.Required(root, "runtime", Path), "presentation.json.runtime");
            JsonValue layout = ConfigFields.Object(ConfigFields.Required(root, "layout", Path), "presentation.json.layout");
            JsonValue timing = ConfigFields.Object(ConfigFields.Required(root, "timing", Path), "presentation.json.timing");
            JsonValue pools = ConfigFields.Object(ConfigFields.Required(root, "pools", Path), "presentation.json.pools");
            JsonValue hud = ConfigFields.Object(ConfigFields.Required(root, "hud", Path), "presentation.json.hud");
            JsonValue palette = ConfigFields.Object(ConfigFields.Required(root, "palette", Path), "presentation.json.palette");
            JsonValue assembler = ConfigFields.Object(ConfigFields.Required(root, "assembler", Path), "presentation.json.assembler");
            JsonValue milestoneHud = ConfigFields.Object(ConfigFields.Required(root, "milestoneHud", Path), "presentation.json.milestoneHud");

            string unlock = ConfigFields.OptionalString(runtime, "autoUnlockMilestoneId", "presentation.json.runtime", "");
            if (unlock.Length > 0) { ConfigFields.NonEmpty(unlock, "presentation.json.runtime.autoUnlockMilestoneId"); }
            var rc = new PresentationRuntimeConfig(
                ConfigFields.AtLeast(ConfigFields.Long(runtime, "startingFunds", Path + ".runtime"), 0L, Path + ".runtime.startingFunds"),
                ConfigFields.AtLeast(ConfigFields.Int(runtime, "startRocketTier", Path + ".runtime"), 1, Path + ".runtime.startRocketTier"),
                unlock,
                ConfigFields.InRange(ConfigFields.Double(runtime, "telemetryRefreshIntervalSec", Path + ".runtime"), 0.01, 10.0, Path + ".runtime.telemetryRefreshIntervalSec"));
            if (rc.StartRocketTier > 5) { ConfigFields.Fail(Path + ".runtime.startRocketTier", "must be between 1 and 5"); }

            JsonValue camera = ConfigFields.Object(ConfigFields.Required(layout, "camera", Path + ".layout"), Path + ".layout.camera");
            var cc = new PresentationCameraConfig(
                PointValue(camera, "x", Path + ".layout.camera"), PointValue(camera, "y", Path + ".layout.camera"), PointValue(camera, "z", Path + ".layout.camera"),
                ConfigFields.InRange(ConfigFields.Double(camera, "tiltDeg", Path + ".layout.camera"), 0.0, 45.0, Path + ".layout.camera.tiltDeg"),
                ConfigFields.GreaterThan(ConfigFields.Double(camera, "orthographicSize", Path + ".layout.camera"), 0.1, Path + ".layout.camera.orthographicSize"));
            var lc = new PresentationLayoutConfig(
                cc, ReadPoint(layout, "vab", Path + ".layout"), ReadPoint(layout, "pad", Path + ".layout"), ReadPoint(layout, "recovery", Path + ".layout"),
                ConfigFields.GreaterThan(ConfigFields.Double(layout, "flightTopY", Path + ".layout"), 0.1, Path + ".layout.flightTopY"),
                ConfigFields.GreaterThan(ConfigFields.Double(layout, "flightHorizontalDrift", Path + ".layout"), 0.0, Path + ".layout.flightHorizontalDrift"));

            var tc = new PresentationTimingConfig(
                Positive(timing, "transferDurationSec", Path + ".timing"), Positive(timing, "ascentDurationSec", Path + ".timing"),
                Positive(timing, "popupDurationSec", Path + ".timing"), Positive(timing, "popupRise", Path + ".timing"),
                PointValue(timing, "landingStartY", Path + ".timing"), Positive(timing, "mistDurationSec", Path + ".timing"),
                Positive(timing, "burstDurationSec", Path + ".timing"), Positive(timing, "flashDurationSec", Path + ".timing"),
                Positive(timing, "flamePulseRadiansPerSec", Path + ".timing"), Positive(timing, "descentSwayRadiansPerSec", Path + ".timing"),
                NonNegative(timing, "descentSwayAmplitude", Path + ".timing"), ConfigFields.InRange(ConfigFields.Double(timing, "landingFlameCutoffProgress", Path + ".timing"), 0.0, 1.0, Path + ".timing.landingFlameCutoffProgress"));

            var pc = new PresentationPoolConfig(
                PoolCount(pools, "rocketCount", Path + ".pools"), PoolCount(pools, "boosterCount", Path + ".pools"),
                PoolCount(pools, "mistCount", Path + ".pools"), PoolCount(pools, "burstCount", Path + ".pools"), PoolCount(pools, "popupCount", Path + ".pools"),
                PoolCount(pools, "crewEscapeCount", Path + ".pools"));

            var hc = new PresentationHudConfig(
                Hf(hud, "referenceWidth", Path), Hf(hud, "referenceHeight", Path), Hf(hud, "sideMargin", Path), Hf(hud, "topMargin", Path), Hf(hud, "bottomMargin", Path),
                Hf(hud, "panelHeight", Path), Hf(hud, "bottomPanelHeight", Path), Hf(hud, "factoryRowHeight", Path), Hf(hud, "buttonWidth", Path),
                Hf(hud, "padding", Path), Hf(hud, "titleFontSize", Path), Hf(hud, "labelFontSize", Path), Hf(hud, "valueFontSize", Path), Hf(hud, "smallFontSize", Path), Hf(hud, "buttonFontSize", Path));
            if (hc.PanelHeight <= 0 || hc.BottomPanelHeight <= 0 || hc.FactoryRowHeight <= 0 || hc.ButtonWidth <= 0 || hc.ReferenceWidth <= 0 || hc.ReferenceHeight <= 0 || hc.TitleFontSize <= 0 || hc.LabelFontSize <= 0 || hc.ValueFontSize <= 0 || hc.SmallFontSize <= 0 || hc.ButtonFontSize <= 0)
            { ConfigFields.Fail(Path + ".hud", "dimensions and font sizes must be positive"); }

            var pc2 = new PresentationPaletteConfig(
                ColorHex(palette, "background", Path), ColorHex(palette, "water", Path), ColorHex(palette, "land", Path), ColorHex(palette, "concrete", Path),
                ColorHex(palette, "hull", Path), ColorHex(palette, "darkSteel", Path), ColorHex(palette, "orange", Path), ColorHex(palette, "amber", Path),
                ColorHex(palette, "cyan", Path), ColorHex(palette, "green", Path), ColorHex(palette, "red", Path), ColorHex(palette, "mist", Path),
                ColorHex(palette, "flameCore", Path), ColorHex(palette, "flameOuter", Path), ColorHex(palette, "hudPanel", Path), ColorHex(palette, "hudBorder", Path),
                ColorHex(palette, "hudText", Path), ColorHex(palette, "hudMuted", Path), ColorHex(palette, "hudButton", Path), ColorHex(palette, "hudButtonDisabled", Path));
            if (hc.ReferenceWidth < 100 || hc.SideMargin < 0 || hc.TopMargin < 0 || hc.BottomMargin < 0 || hc.Padding < 0) { ConfigFields.Fail(Path + ".hud", "invalid margins or reference size"); }
            JsonValue lighting = ConfigFields.Object(ConfigFields.Required(root, "lighting", Path), Path + ".lighting");
            double lightIntensity = ConfigFields.InRange(ConfigFields.Double(lighting, "intensity", Path + ".lighting"), 0.0, 8.0, Path + ".lighting.intensity");
            double lightX = PointValue(lighting, "eulerX", Path + ".lighting");
            double lightY = PointValue(lighting, "eulerY", Path + ".lighting");
            var result = new PresentationRules(schemaVersion, rc, lc, tc, pc, hc, pc2);
            result.DirectionalLightIntensity = lightIntensity;
            result.DirectionalLightEulerX = lightX;
            result.DirectionalLightEulerY = lightY;
            string ap = "presentation.json.assembler";
            int twin = ConfigFields.AtLeast(ConfigFields.Int(assembler, "twinEngineLevel", ap), 1, ap + ".twinEngineLevel");
            int triple = ConfigFields.AtLeast(ConfigFields.Int(assembler, "tripleEngineLevel", ap), twin, ap + ".tripleEngineLevel");
            int sideBoosters = ConfigFields.AtLeast(ConfigFields.Int(assembler, "sideBoostersLevel", ap), 1, ap + ".sideBoostersLevel");
            int gridFins = ConfigFields.AtLeast(ConfigFields.Int(assembler, "gridFinsLevel", ap), 1, ap + ".gridFinsLevel");
            int titanium = ConfigFields.AtLeast(ConfigFields.Int(assembler, "titaniumGridFinsLevel", ap), gridFins, ap + ".titaniumGridFinsLevel");
            int commercial = ConfigFields.AtLeast(ConfigFields.Int(assembler, "commercialFairingLevel", ap), 1, ap + ".commercialFairingLevel");
            int heavy = ConfigFields.AtLeast(ConfigFields.Int(assembler, "heavyFairingLevel", ap), commercial, ap + ".heavyFairingLevel");
            int antenna = ConfigFields.AtLeast(ConfigFields.Int(assembler, "antennaLevel", ap), 1, ap + ".antennaLevel");
            int sensorRing = ConfigFields.AtLeast(ConfigFields.Int(assembler, "sensorRingLevel", ap), antenna, ap + ".sensorRingLevel");
            double tankStretch = NonNegative(assembler, "tankStretchPerLevel", ap);
            double maxTank = ConfigFields.AtLeast(ConfigFields.Double(assembler, "maxTankStretch", ap), 1.0, ap + ".maxTankStretch");
            double fairingStretch = NonNegative(assembler, "fairingStretchPerLevel", ap);
            double maxFairing = ConfigFields.AtLeast(ConfigFields.Double(assembler, "maxFairingStretch", ap), 1.0, ap + ".maxFairingStretch");
            int methaloxTier = ConfigFields.AtLeast(ConfigFields.Int(assembler, "methaloxStartTier", ap), 1, ap + ".methaloxStartTier");
            if (methaloxTier > 5) { ConfigFields.Fail(ap + ".methaloxStartTier", "must be between 1 and 5"); }
            double[] tierWidths = ReadTierProfile(assembler, "tierHullWidths", ap, 0.15, 1.5);
            double[] tierHeights = ReadTierProfile(assembler, "tierHullHeights", ap, 0.5, 3.0);
            result.Assembler = new PresentationAssemblerConfig(twin, triple, sideBoosters, gridFins, titanium, commercial, heavy,
                antenna, sensorRing, tankStretch, maxTank, fairingStretch, maxFairing,
                methaloxTier, tierWidths, tierHeights,
                ColorHex(assembler, "methaloxCore", ap), ColorHex(assembler, "methaloxOuter", ap),
                ColorHex(assembler, "titanium", ap), ColorHex(assembler, "avionicsGlow", ap));
            string mp = "presentation.json.milestoneHud";
            double panelGap = ConfigFields.InRange(ConfigFields.Double(milestoneHud, "panelGap", mp), 0.0, 100.0, mp + ".panelGap");
            double panelHeight = ConfigFields.InRange(ConfigFields.Double(milestoneHud, "panelHeight", mp), 96.0, 400.0, mp + ".panelHeight");
            double progressBarHeight = ConfigFields.InRange(ConfigFields.Double(milestoneHud, "progressBarHeight", mp), 4.0, panelHeight, mp + ".progressBarHeight");
            double celebrateDuration = ConfigFields.InRange(ConfigFields.Double(milestoneHud, "celebrateDurationSec", mp), 0.5, 20.0, mp + ".celebrateDurationSec");
            double bannerHeight = ConfigFields.InRange(ConfigFields.Double(milestoneHud, "bannerHeight", mp), 48.0, 240.0, mp + ".bannerHeight");
            int celebrationCapacity = ConfigFields.AtLeast(ConfigFields.Int(milestoneHud, "celebrationQueueCapacity", mp), 1, mp + ".celebrationQueueCapacity");
            if (celebrationCapacity > 32) { ConfigFields.Fail(mp + ".celebrationQueueCapacity", "must not exceed 32"); }
            result.MilestoneHud = new PresentationMilestoneHudConfig(panelGap, panelHeight, progressBarHeight, celebrateDuration, bannerHeight, celebrationCapacity);
            JsonValue persistence = ConfigFields.Object(ConfigFields.Required(root, "persistence", Path), Path + ".persistence");
            string pp = Path + ".persistence";
            string saveKey = ConfigFields.NonEmpty(ConfigFields.String(persistence, "saveKey", pp), pp + ".saveKey");
            double autoSaveInterval = ConfigFields.InRange(ConfigFields.Double(persistence, "autoSaveIntervalSec", pp), 0.5, 600.0, pp + ".autoSaveIntervalSec");
            double eventSaveThrottle = ConfigFields.InRange(ConfigFields.Double(persistence, "eventSaveThrottleSec", pp), 0.0, 60.0, pp + ".eventSaveThrottleSec");
            string placementId = ConfigFields.NonEmpty(ConfigFields.String(persistence, "rewardedPlacementId", pp), pp + ".rewardedPlacementId");
            string contractPlacementId = ConfigFields.NonEmpty(ConfigFields.String(persistence, "contractRewardedPlacementId", pp), pp + ".contractRewardedPlacementId");
            result.Persistence = new PresentationPersistenceConfig(saveKey, autoSaveInterval, eventSaveThrottle, placementId, contractPlacementId);
            JsonValue flight = ConfigFields.Object(ConfigFields.Required(root, "flightZone", Path), Path + ".flightZone");
            string fp = Path + ".flightZone";
            PresentationPointConfig origin = ReadPoint(flight, "origin", fp);
            JsonValue flightCamera = ConfigFields.Object(ConfigFields.Required(flight, "camera", fp), fp + ".camera");
            PresentationCameraConfig fc = new PresentationCameraConfig(
                PointValue(flightCamera, "x", fp + ".camera"), PointValue(flightCamera, "y", fp + ".camera"), PointValue(flightCamera, "z", fp + ".camera"),
                ConfigFields.InRange(ConfigFields.Double(flightCamera, "tiltDeg", fp + ".camera"), 0.0, 45.0, fp + ".camera.tiltDeg"),
                ConfigFields.GreaterThan(ConfigFields.Double(flightCamera, "orthographicSize", fp + ".camera"), 0.1, fp + ".camera.orthographicSize"));
            IReadOnlyList<JsonValue> stopValues = ConfigFields.Array(ConfigFields.Required(flight, "altitudeStopsKm", fp), fp + ".altitudeStopsKm");
            if (stopValues.Count != 4) { ConfigFields.Fail(fp + ".altitudeStopsKm", "must contain exactly four altitude anchors"); }
            double[] stops = new double[4];
            for (int i = 0; i < stops.Length; i++)
            {
                double stop;
                try { stop = stopValues[i].GetDouble(); }
                catch (ConfigException) { ConfigFields.Fail(fp + ".altitudeStopsKm[" + i + "]", "must be a finite number"); return null; }
                if (double.IsNaN(stop) || double.IsInfinity(stop) || stop < 0.0 || stop > 100000.0 || (i == 0 && stop != 0.0) || (i > 0 && stop <= stops[i - 1]))
                { ConfigFields.Fail(fp + ".altitudeStopsKm[" + i + "]", "must start at zero and increase strictly"); }
                stops[i] = stop;
            }
            var fz = new PresentationFlightZoneConfig();
            fz.Origin = origin;
            fz.Camera = fc;
            fz.AltitudeStopsKm = stops;
            fz.TransitionDurationSec = ConfigFields.InRange(ConfigFields.Double(flight, "transitionDurationSec", fp), 0.1, 5.0, fp + ".transitionDurationSec");
            fz.CommandDebounceSec = ConfigFields.InRange(ConfigFields.Double(flight, "commandDebounceSec", fp), 0.0, 2.0, fp + ".commandDebounceSec");
            fz.BaseRevealProgress = ConfigFields.InRange(ConfigFields.Double(flight, "baseRevealProgress", fp), 0.0, 0.9, fp + ".baseRevealProgress");
            fz.AltitudeFollowTravel = NonNegative(flight, "altitudeFollowTravel", fp);
            fz.AltitudeFollowResponseSec = ConfigFields.InRange(ConfigFields.Double(flight, "altitudeFollowResponseSec", fp), 0.001, 10.0, fp + ".altitudeFollowResponseSec");
            fz.ShakeAmplitude = ConfigFields.InRange(ConfigFields.Double(flight, "shakeAmplitude", fp), 0.0, 0.5, fp + ".shakeAmplitude");
            fz.ShakeFrequencyPrimaryHz = ConfigFields.InRange(ConfigFields.Double(flight, "shakeFrequencyPrimaryHz", fp), 0.1, 60.0, fp + ".shakeFrequencyPrimaryHz");
            fz.ShakeFrequencySecondaryHz = ConfigFields.InRange(ConfigFields.Double(flight, "shakeFrequencySecondaryHz", fp), 0.1, 80.0, fp + ".shakeFrequencySecondaryHz");
            fz.ShakeSecondaryRatio = ConfigFields.InRange(ConfigFields.Double(flight, "shakeSecondaryRatio", fp), 0.0, 1.0, fp + ".shakeSecondaryRatio");
            fz.ThrustPulseAmplitude = ConfigFields.InRange(ConfigFields.Double(flight, "thrustPulseAmplitude", fp), 0.0, 0.8, fp + ".thrustPulseAmplitude");
            fz.ThrustPulseHz = ConfigFields.InRange(ConfigFields.Double(flight, "thrustPulseHz", fp), 0.1, 120.0, fp + ".thrustPulseHz");
            fz.AtmosphereDistance = ConfigFields.GreaterThan(ConfigFields.Double(flight, "atmosphereDistance", fp), 0.1, fp + ".atmosphereDistance");
            fz.AtmosphereMargin = ConfigFields.InRange(ConfigFields.Double(flight, "atmosphereMargin", fp), 1.0, 2.0, fp + ".atmosphereMargin");
            fz.StarVisibilityStart = ConfigFields.InRange(ConfigFields.Double(flight, "starVisibilityStart", fp), 0.0, 0.99, fp + ".starVisibilityStart");
            fz.StarVisibilityFull = ConfigFields.InRange(ConfigFields.Double(flight, "starVisibilityFull", fp), fz.StarVisibilityStart + 0.001, 1.0, fp + ".starVisibilityFull");
            fz.StarDensity = ConfigFields.InRange(ConfigFields.Double(flight, "starDensity", fp), 4.0, 96.0, fp + ".starDensity");
            fz.StarSeed = ConfigFields.InRange(ConfigFields.Double(flight, "starSeed", fp), 0.0, 100.0, fp + ".starSeed");
            fz.StarSize = ConfigFields.InRange(ConfigFields.Double(flight, "starSize", fp), 0.005, 0.5, fp + ".starSize");
            fz.StarBrightness = ConfigFields.InRange(ConfigFields.Double(flight, "starBrightness", fp), 0.0, 3.0, fp + ".starBrightness");
            fz.LimbRevealStart = ConfigFields.InRange(ConfigFields.Double(flight, "limbRevealStart", fp), 0.0, 0.99, fp + ".limbRevealStart");
            fz.LimbRevealEnd = ConfigFields.InRange(ConfigFields.Double(flight, "limbRevealEnd", fp), fz.LimbRevealStart + 0.001, 1.0, fp + ".limbRevealEnd");
            fz.LimbArcBase = ConfigFields.InRange(ConfigFields.Double(flight, "limbArcBase", fp), 0.05, 0.45, fp + ".limbArcBase");
            fz.LimbArcBulge = ConfigFields.InRange(ConfigFields.Double(flight, "limbArcBulge", fp), 0.0, 0.3, fp + ".limbArcBulge");
            fz.LimbGlowWidth = ConfigFields.InRange(ConfigFields.Double(flight, "limbGlowWidth", fp), 0.01, 0.4, fp + ".limbGlowWidth");
            fz.LimbCoreWidth = ConfigFields.InRange(ConfigFields.Double(flight, "limbCoreWidth", fp), 0.002, 0.2, fp + ".limbCoreWidth");
            fz.LimbStrength = ConfigFields.InRange(ConfigFields.Double(flight, "limbStrength", fp), 0.0, 3.0, fp + ".limbStrength");
            fz.PlanetShade = ConfigFields.InRange(ConfigFields.Double(flight, "planetShade", fp), 0.0, 1.0, fp + ".planetShade");
            fz.SeaTop = FlightHex(flight, "seaTop", fp);
            fz.SeaHorizon = FlightHex(flight, "seaHorizon", fp);
            fz.StratosphereTop = FlightHex(flight, "stratosphereTop", fp);
            fz.StratosphereHorizon = FlightHex(flight, "stratosphereHorizon", fp);
            fz.NearSpaceTop = FlightHex(flight, "nearSpaceTop", fp);
            fz.NearSpaceHorizon = FlightHex(flight, "nearSpaceHorizon", fp);
            fz.DeepSpaceTop = FlightHex(flight, "deepSpaceTop", fp);
            fz.DeepSpaceHorizon = FlightHex(flight, "deepSpaceHorizon", fp);
            fz.LimbCore = FlightHex(flight, "limbCore", fp);
            fz.LimbGlow = FlightHex(flight, "limbGlow", fp);
            fz.LimbPlanet = FlightHex(flight, "limbPlanet", fp);
            fz.Star = FlightHex(flight, "star", fp);
            result.FlightZone = fz;
            return result;
        }

        private static string FlightHex(JsonValue owner, string name, string path)
        {
            string value = ConfigFields.String(owner, name, path + ".colors");
            if (value.Length != 7 && value.Length != 9) { ConfigFields.Fail(path + "." + name, "expected #RRGGBB or #RRGGBBAA"); }
            if (value.Length == 0 || value[0] != '#') { ConfigFields.Fail(path + "." + name, "expected a leading #"); }
            for (int i = 1; i < value.Length; i++)
            {
                char c = value[i];
                if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F'))) { ConfigFields.Fail(path + "." + name, "contains a non-hex character"); }
            }
            return value;
        }

        private static double[] ReadTierProfile(JsonValue owner, string name, string path, double minimum, double maximum)
        {
            string fieldPath = path + "." + name;
            IReadOnlyList<JsonValue> items = ConfigFields.Array(ConfigFields.Required(owner, name, path), fieldPath);
            if (items.Count != 5) { ConfigFields.Fail(fieldPath, "must contain one value for each of the five rocket tiers"); }
            double[] profile = new double[items.Count];
            for (int i = 0; i < items.Count; i++)
            {
                double value;
                try { value = items[i].GetDouble(); }
                catch (ConfigException) { ConfigFields.Fail(fieldPath + "[" + i + "]", "must be a finite number"); return null; }
                if (double.IsNaN(value) || double.IsInfinity(value) || value < minimum || value > maximum)
                { ConfigFields.Fail(fieldPath + "[" + i + "]", "must be within [" + minimum + ", " + maximum + "]"); }
                profile[i] = value;
            }
            return profile;
        }

        private static double PointValue(JsonValue owner, string name, string path)
        {
            double value = ConfigFields.Double(owner, name, path);
            if (value < -1000.0 || value > 1000.0) { ConfigFields.Fail(path + "." + name, "must be within [-1000, 1000]"); }
            return value;
        }
        private static PresentationPointConfig ReadPoint(JsonValue owner, string name, string path)
        {
            string p = path + "." + name;
            JsonValue point = ConfigFields.Object(ConfigFields.Required(owner, name, path), p);
            return new PresentationPointConfig(PointValue(point, "x", p), PointValue(point, "y", p), PointValue(point, "z", p));
        }
        private static double Positive(JsonValue owner, string name, string path) { return ConfigFields.GreaterThan(ConfigFields.Double(owner, name, path), 0.0, path + "." + name); }
        private static double NonNegative(JsonValue owner, string name, string path) { return ConfigFields.AtLeast(ConfigFields.Double(owner, name, path), 0.0, path + "." + name); }
        private static int PoolCount(JsonValue owner, string name, string path)
        {
            int value = ConfigFields.AtLeast(ConfigFields.Int(owner, name, path), 1, path + "." + name);
            if (value > 32) { ConfigFields.Fail(path + "." + name, "pool capacity above 32 is not supported"); }
            return value;
        }
        private static double Hf(JsonValue owner, string name, string path)
        {
            double value = ConfigFields.Double(owner, name, path + ".hud");
            if (value < 0.0 || value > 10000.0) { ConfigFields.Fail(path + ".hud." + name, "must be within [0, 10000]"); }
            return value;
        }
        private static string ColorHex(JsonValue owner, string name, string path)
        {
            string value = ConfigFields.NonEmpty(ConfigFields.String(owner, name, path + ".palette"), path + ".palette." + name);
            if (value.Length != 7 && value.Length != 9) { ConfigFields.Fail(path + ".palette." + name, "expected #RRGGBB or #RRGGBBAA"); }
            if (value[0] != '#') { ConfigFields.Fail(path + ".palette." + name, "expected a leading #"); }
            for (int i = 1; i < value.Length; i++)
            {
                char c = value[i];
                bool hex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
                if (!hex) { ConfigFields.Fail(path + ".palette." + name, "contains a non-hex character"); }
            }
            return value;
        }
    }
}
