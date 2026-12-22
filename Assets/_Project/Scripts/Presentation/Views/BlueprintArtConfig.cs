using System;
using UnityEngine;

namespace Starbase.Presentation.Views
{
    /// <summary>
    /// Presentation-only art tokens for the Dark Sci-Fi Aerospace Blueprint stage.
    /// Every geometry, palette and easing value is authored in Resources/Blueprint/blueprint_art.json.
    /// </summary>
    public sealed class BlueprintArtConfig
    {
        public const string ResourcePath = "Blueprint/blueprint_art";
        private static BlueprintArtConfig _shared;

        public PaletteSpec palette;
        public LineSpec line;
        public LayoutSpec layout;
        public VabSpec vab;
        public ConveyorSpec conveyor;
        public PadSpec pad;
        public RocketSpec rocket;
        public EffectsSpec effects;
        public RecoverySpec recovery;
        public SeaSpec sea;
        public BackgroundSpec background;
        public OrbitSpec orbit;
        public PopupSpec popup;

        public static BlueprintArtConfig Shared
        {
            get
            {
                if (_shared == null) { _shared = Load(); }
                return _shared;
            }
        }

        public static void ResetShared() { _shared = null; }

        public static BlueprintArtConfig Load()
        {
            TextAsset asset = Resources.Load<TextAsset>(ResourcePath);
            if (asset == null) { throw new InvalidOperationException("Missing blueprint art config at Resources/" + ResourcePath + ".json"); }
            return Parse(asset.text);
        }

        public static BlueprintArtConfig Parse(string json)
        {
            if (string.IsNullOrEmpty(json)) { throw new InvalidOperationException("Blueprint art config is empty."); }
            BlueprintArtConfig config = JsonUtility.FromJson<BlueprintArtConfig>(json);
            if (config == null || config.palette == null || config.rocket == null || config.orbit == null)
            {
                throw new InvalidOperationException("Blueprint art config is malformed.");
            }
            if (config.rocket.heights == null || config.rocket.heights.Length < 5 || config.rocket.radii.Length < 5)
            {
                throw new InvalidOperationException("Blueprint art config must describe five rocket tiers.");
            }
            return config;
        }

        public static Color Srgb(string hex)
        {
            Color parsed;
            if (!ColorUtility.TryParseHtmlString(hex, out parsed)) { throw new InvalidOperationException("Invalid blueprint color: " + hex); }
            return parsed;
        }

        /// <summary>Linear-space color baked into vertex streams for URP linear rendering.</summary>
        public static Color Lin(string hex) { return Srgb(hex).linear; }
        public static Color Lin(string hex, float alpha) { Color linear = Srgb(hex).linear; linear.a = alpha; return linear; }

        public static Color WithAlpha(Color color, float alpha) { color.a = alpha; return color; }

        [Serializable]
        public sealed class PaletteSpec
        {
            public string vab, vabDim, vabGhostFill, vabGhostLine, factory, factoryDim;
            public string rocket, rocketFill, rocketFillAlt, rocketDetail, rocketAccent;
            public string recovery, recoveryDim, recoveryFill, arms, armsDim;
            public string sea, seaBright, divider, padLine, padDim, beacon;
            public string yield, recovered, salvage, alert, information;
        }

        [Serializable]
        public sealed class LineSpec
        {
            public float hair, thin, @default, bold, glowStrength, coreHalfWidth, intensity;
        }

        [Serializable]
        public sealed class LayoutSpec
        {
            public float groundY, dividerX, dividerTop, dividerDash, dividerGap;
            public int groundHatchCount;
            public float groundHatchHeight, leftGroundInset, leftGroundEndInset;
        }

        [Serializable]
        public sealed class VabSpec
        {
            public float x0, x1, baseY, topY, crownChamfer, cornerRadius;
            public int columns, floors;
            public float inset, braceFillAlpha, floorLineAlpha, hatchInset;
            public VabGhost ghost;
            public VabBar bar;
            public Crane crane;
            public float roofBeaconX, roofBeaconY;
        }

        [Serializable]
        public sealed class VabGhost
        {
            public float centerX, baseY, topY, radius, noseStartFraction;
            public string fill, line;
            public float lineAlpha, detailAlpha;
        }

        [Serializable]
        public sealed class VabBar
        {
            public float x0, x1, y0, y1, padding, outlineAlpha;
            public string background, outline, low, mid, high;
            public int ticks;
        }

        [Serializable]
        public sealed class Crane
        {
            public float mastX, mastTopY, mastHalfWidth, jibRootX, jibTipX, jibY, jibDepth;
            public float trolleyX, hookBottomY, cableWidth, cabWidth, cabHeight;
        }

        [Serializable]
        public sealed class ConveyorSpec
        {
            public string color;
            public FactorySpec factory;
            public float beltY, beltX0, beltX1, beltHalfHeight, railWidth, rollerRadius, rollerSpacing, rollerHubRadius, rollerSpokeAlpha, postWidth;
            public float riserX, riserHalfWidth, riserFootHalfWidth, riserTopY, armY1, armY2, armEndX;
            public int riserRungs, itemCount;
            public float itemSize, itemCoreSize, itemSpeed, itemPhase;
            public string itemColor, itemCoreColor;
        }

        [Serializable]
        public sealed class FactorySpec
        {
            public float x0, x1, baseY, wallY, toothPeakY, chimneyX, chimneyTopY, chimneyHalfWidth, windowW, windowH;
            public int toothCount, windowRows, windowCols;
            public string fill;
        }

        [Serializable]
        public sealed class PadSpec
        {
            public float centerX, deckY, baseY, deckHalfWidth, deckFootHalfWidth, deckThickness, trenchHalfWidth, trenchDepth;
            public float clampOffsetX, clampHeight, clampWidth, mastX, mastBaseY, mastTopY, mastHalfWidth, mastBeaconRadius;
            public int chevronCount, mastCrossArms;
        }

        [Serializable]
        public sealed class RocketSpec
        {
            public float anchorX, anchorY;
            public float[] heights, radii, interstageFraction, noseStartFraction, noseShapePower;
            public int[] bodyWeldRings, engineCounts, sideBoosters, boosterEngines;
            public float[] boosterRadius, boosterOffsetX, boosterHeightFactor, finSpan, finRootY, finHeight, finTipChord;
            public float[] landingLegSpan, landingLegTopFraction, gridFinSpan, gridFinY, canardSpan, canardY, canardChord;
            public float[] aftFlapSpan, aftFlapY, aftFlapChord, fairingHalfWidthFactor, fairingStartFraction;
            public int[] fairingBandCount;
            public float detailAlpha, weldAlpha, seamSweepDeg, bellHeight, bellTopHalfWidth, bellExitHalfWidth, bellSpacingFactor;
            public float tankStretchPerLevel, maxTankStretch, fairingStretchPerLevel, maxFairingStretch;
            public int twinEngineLevel, tripleEngineLevel, sideBoostersLevel, gridFinsLevel, titaniumGridFinsLevel, commercialFairingLevel, heavyFairingLevel, antennaLevel, sensorRingLevel;
            public float windowRadius, windowOffsetY, crewHeightExtra, crewCapsuleHalfWidthFactor, crewCapsuleHeight, crewTowerHeight, crewTowerHalfWidth, crewTowerBaseWidth;
            public int windowCount, crewTowerRungs, crewNozzleCount, gridFinCells;
            public float boosterHeight, boosterRadiusWorld, boosterGridFinSpan, boosterGridFinSize, boosterDetailAlpha;
            public int boosterLegs, boosterWeldRings;
        }

        [Serializable]
        public sealed class EffectsSpec
        {
            public FlameSpec flame;
            public HaloSpec launchHalo, boosterHalo;
            public MistSpec mist;
            public BurstSpec burst;
        }

        [Serializable]
        public sealed class FlameSpec
        {
            public float lengthFactor, minLength, maxLength, outerHalfWidthFactor, outerAlpha, outerFalloff, outerLengthFactor;
            public string outerColor;
            public float innerAlpha, innerHalfWidthFactor, innerFalloff, innerLengthFactor;
            public string innerColor;
            public float hotAlpha, hotHalfWidthFactor, hotLengthFactor, hotFalloff;
            public string hotColor;
            public float nozzleDropFraction, boosterOuterAlpha, boosterInnerAlpha, boosterLengthFactor, boosterWidth;
            public string boosterOuterColor, boosterInnerColor, boosterHotColor;
        }

        [Serializable]
        public sealed class HaloSpec
        {
            public string color;
            public float alpha, radiusX, radiusY, centerY, falloff, pulseAmount, pulseHz, riseFadeDistance;
        }

        [Serializable]
        public sealed class MistSpec
        {
            public string color;
            public float alpha, durationSec, lateralBase, lateralStep, startOffsetXFactor, startOffsetYBase, startOffsetYStep, startOffsetZ;
            public float velocityXBase, velocityXStep, velocityYBase, velocityYStep, startScale, endScaleX, endScaleY, endScaleZ, endRowShrink;
            public int count, puffsPerCloud;
            public float puffSpread, puffScaleJitter, fadeInFraction, fadeOutStart, swirlDegPerSec;
        }

        [Serializable]
        public sealed class BurstSpec
        {
            public float sizeScale, durationSec, riseFactor, startScaleFactor, spinDegPerSec;
        }

        [Serializable]
        public sealed class RecoverySpec
        {
            public float centerX, platformTopY, platformBottomY, platformHalfWidth, platformFootHalfWidth, platformFootY;
            public float[] stiltXs, platformBeaconXs;
            public float stiltHalfWidth, stiltCrossY, towerHalfWidth, towerBaseY, towerTopY, braceAlpha, levelAlpha, mastTopY, mastHalfWidth;
            public float boomTipX, boomY, boomDepth, boomTrolleyX, boomCableBottomY, armY, armGapHalf, armOpenDeg, armCloseDeg, armCloseStart, armCloseEnd, armResponseSpeed;
            public float armRootHalfHeight, armTipPadLength, armTipPadHeight, platformBeaconRadius, captureBaseY, descentEntryY, descentStartOffsetX, boosterPopupY;
            public int bays, armTrussNodes;
        }

        [Serializable]
        public sealed class SeaSpec
        {
            public float x0, x1, wavelength, width;
            public float[] baselines, amplitudes, phases, alphas;
            public int samplesPerWave;
        }

        [Serializable]
        public sealed class BackgroundSpec
        {
            public string topColor, bottomColor, flightTopColor, flightBottomColor, gridMinorColor, gridMajorColor, moonColor, starColor, arcColor;
            public float gridStep, gridMinorAlpha, gridMajorAlpha, gridFlightAlpha, worldSpan;
            public int gridMinorEvery, gridMajorEvery;
            public float moonCenterX, moonCenterY, moonRadius, moonCutOffsetX, moonCutOffsetY, moonAlpha, moonHaloAlpha, moonHaloScale;
            public float starDensity, starThreshold, starSize, starAlpha, starFlightAlpha;
            public float arcCenterX, arcCenterY, arcRadiusX, arcRadiusY, arcRotationDeg, arcWidth, arcAlpha;
            public int arcDashCount;
        }

        [Serializable]
        public sealed class OrbitSpec
        {
            public float revealStart, revealEnd, earthX, earthY, earthRadius, axisTiltDeg, centerLonDeg;
            public string haloColor, bodyColor, bodyLitColor, rimColor, secondaryRimColor, gridColor, coastColor, orbitRingColor, markerColor, markerRingColor, stationCyan, stationGold, stationFill;
            public float haloAlpha, haloFalloff, haloScale, bodyLitScale, bodyLitOffsetX, bodyLitOffsetY, rimWidth, rimAlpha, secondaryRimWidth, secondaryRimAlpha;
            public float gridAlpha, gridWidth, lonStepDeg, latStepDeg, coastWidth, coastAlpha, coastGlowAlpha;
            public float orbitRingX, orbitRingY, orbitRotationDeg, orbitRingAlpha, orbitRingWidth, orbitDash, orbitGap;
            public float markerLonDeg, markerLatDeg, markerDotRadius, markerRingRadius, markerSecondRadius, markerTickLength, markerLabelAlpha;
            public float stationX, stationY, stationScale, stationRotationDeg, stationDockedAlpha, stationBuildingAlpha, stationGhostAlpha;
            public float viewScale, viewOffsetX, viewOffsetY, viewDistance;
        }

        [Serializable]
        public sealed class PopupSpec
        {
            public string yieldColor, recoveredColor, salvageColor, alertColor, informationColor, outlineColor;
            public int maxLanes;
            public float laneStepY, columnOffsetX, delayPerLaneSec, fadeInFraction, fadeOutFraction, fontSize, outlineWidth, riseStartOffsetX, noticeFadeOutFraction, startOffsetY;
        }
    }
}
