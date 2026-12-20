using System;
using Starbase.Data.Configuration;
using UnityEngine;
using UnityEngine.Rendering;

namespace Starbase.Presentation.Views
{
    /// <summary>
    /// Socket-based rocket assembler. Every part is created once while the pool warms;
    /// module and generation changes only toggle parts and adjust transforms/materials.
    /// </summary>
    public sealed class RocketAssembler
    {
        private readonly PresentationAssemblerConfig _config;
        private readonly StageMaterials _materials;

        public RocketAssembler(PresentationAssemblerConfig config, StageMaterials materials)
        {
            _config = config ?? throw new ArgumentNullException(nameof(config));
            _materials = materials ?? throw new ArgumentNullException(nameof(materials));
        }

        public RocketRig Build(Transform root)
        {
            var rig = new RocketRig(root);
            rig.TankSocket = Socket(root, "TankSocket", new Vector3(0f, 0.46f, 0f));
            rig.EngineSocket = Socket(root, "EngineSocket", new Vector3(0f, 0.46f, 0f));
            rig.FairingSocket = Socket(root, "FairingSocket", new Vector3(0f, 1.66f, 0f));
            rig.GridFinsSocket = Socket(root, "GridFinsSocket", new Vector3(0f, 1.52f, 0f));
            rig.AvionicsSocket = Socket(root, "AvionicsSocket", new Vector3(0f, 1.66f, 0f));
            rig.SideBoosterSocket = Socket(root, "SideBoosterSocket", new Vector3(0f, 0.40f, 0f));

            rig.CoreTank = Part(rig.TankSocket, "CoreTank", PrimitiveType.Cylinder, new Vector3(0f, 0.60f, 0f), new Vector3(0.38f, 0.60f, 0.38f), _materials.Hull);

            rig.NozzleLeft = Part(rig.EngineSocket, "EngineBellPort", PrimitiveType.Cylinder, new Vector3(-0.15f, -0.02f, 0f), new Vector3(0.105f, 0.11f, 0.105f), _materials.DarkSteel);
            rig.NozzleCenter = Part(rig.EngineSocket, "EngineBellCentre", PrimitiveType.Cylinder, new Vector3(0f, -0.02f, 0f), new Vector3(0.115f, 0.12f, 0.115f), _materials.DarkSteel);
            rig.NozzleRight = Part(rig.EngineSocket, "EngineBellStarboard", PrimitiveType.Cylinder, new Vector3(0.15f, -0.02f, 0f), new Vector3(0.105f, 0.11f, 0.105f), _materials.DarkSteel);

            rig.Flame = Part(rig.EngineSocket, "EnginePlume", PrimitiveType.Cylinder, new Vector3(0f, -0.61f, 0f), new Vector3(0.25f, 0.57f, 0.25f), _materials.FlameOuter);
            rig.MachRingLower = Part(rig.EngineSocket, "MachRingLower", PrimitiveType.Cylinder, new Vector3(0f, -0.75f, 0f), new Vector3(0.30f, 0.035f, 0.30f), _materials.FlameCore);
            rig.MachRingUpper = Part(rig.EngineSocket, "MachRingUpper", PrimitiveType.Cylinder, new Vector3(0f, -0.46f, 0f), new Vector3(0.28f, 0.035f, 0.28f), _materials.FlameCore);
            rig.OuterPlumeRenderer = rig.Flame.GetComponent<MeshRenderer>();
            // The two Mach rings remain authored on the engine socket but stay hidden:
            // one clean plume plus the main and booster bells keeps the upgraded scene
            // below the presentation batch budget during three-bay production.
            rig.ThrustRenderers = new[] { rig.OuterPlumeRenderer };
            rig.OuterPlumeRenderer.enabled = false;
            rig.MachRingLower.GetComponent<MeshRenderer>().enabled = false;
            rig.MachRingUpper.GetComponent<MeshRenderer>().enabled = false;

            rig.FairingShell = Part(rig.FairingSocket, "PayloadFairing", PrimitiveType.Sphere, new Vector3(0f, 0.18f, 0f), new Vector3(0.37f, 0.34f, 0.37f), _materials.Hull);
            rig.FairingBand = Part(rig.FairingSocket, "PayloadBand", PrimitiveType.Cylinder, new Vector3(0f, 0.035f, 0f), new Vector3(0.40f, 0.055f, 0.40f), _materials.Orange);
            rig.FairingShell.SetActive(true);
            rig.FairingBand.SetActive(true);
            // Human-rated hardware is welded into the rig once at pool warm-up.
            // Crewed flights only switch these sockets; no geometry is created in flight.
            rig.CrewPod = Part(rig.FairingSocket, "CrewPod", PrimitiveType.Sphere, new Vector3(0f, 0.19f, 0f), new Vector3(0.34f, 0.36f, 0.34f), _materials.Titanium);
            rig.CrewPortholeRing = Part(rig.FairingSocket, "CrewPortholeRing", PrimitiveType.Cylinder, new Vector3(0f, 0.20f, 0f), new Vector3(0.36f, 0.032f, 0.36f), _materials.Cyan);
            rig.LaunchAbortTower = Part(rig.FairingSocket, "LaunchAbortTower", PrimitiveType.Cylinder, new Vector3(0f, 0.53f, 0f), new Vector3(0.085f, 0.21f, 0.085f), _materials.Orange);
            rig.LaunchAbortTip = Part(rig.FairingSocket, "LaunchAbortTip", PrimitiveType.Sphere, new Vector3(0f, 0.78f, 0f), new Vector3(0.095f, 0.105f, 0.095f), _materials.Amber);
            rig.CrewPod.SetActive(false);
            rig.CrewPortholeRing.SetActive(false);
            rig.LaunchAbortTower.SetActive(false);
            rig.LaunchAbortTip.SetActive(false);

            rig.GridFinPort = Part(rig.GridFinsSocket, "TitaniumGridFinPort", PrimitiveType.Cube, new Vector3(-0.31f, 0f, 0f), new Vector3(0.24f, 0.045f, 0.25f), _materials.DarkSteel);
            rig.GridFinStarboard = Part(rig.GridFinsSocket, "TitaniumGridFinStarboard", PrimitiveType.Cube, new Vector3(0.31f, 0f, 0f), new Vector3(0.24f, 0.045f, 0.25f), _materials.DarkSteel);
            rig.GridFinPort.transform.localRotation = Quaternion.Euler(0f, 0f, -12f);
            rig.GridFinStarboard.transform.localRotation = Quaternion.Euler(0f, 0f, 12f);
            rig.GridFinPort.SetActive(false);
            rig.GridFinStarboard.SetActive(false);

            rig.Antenna = Part(rig.AvionicsSocket, "GuidanceAntenna", PrimitiveType.Cube, new Vector3(0.34f, 0.27f, 0f), new Vector3(0.035f, 0.29f, 0.035f), _materials.AvionicsGlow);
            rig.SensorRing = Part(rig.AvionicsSocket, "AvionicsSensorRing", PrimitiveType.Cylinder, new Vector3(0f, -0.13f, 0f), new Vector3(0.47f, 0.028f, 0.47f), _materials.AvionicsGlow);
            rig.Antenna.SetActive(false);
            rig.SensorRing.SetActive(false);

            rig.BoosterPort = CreateBooster(rig.SideBoosterSocket, "SideBoosterPort", -1f, rig);
            rig.BoosterStarboard = CreateBooster(rig.SideBoosterSocket, "SideBoosterStarboard", 1f, rig);
            rig.BoosterPort.SetActive(false);
            rig.BoosterStarboard.SetActive(false);
            rig.ThrustRenderers = AppendThrust(rig.ThrustRenderers, rig.BoosterPort, rig.BoosterStarboard);
            rig.ResetCache();
            return rig;
        }

        /// <summary>Applies integer thresholds and continuous stretch without constructing or allocating objects.</summary>
        public void Apply(PooledVehicleView view, int tier, double engineLevel, double tankLevel,
            double fairingLevel, double aerodynamicsLevel, double avionicsLevel, bool crewed = false)
        {
            RocketRig rig = view.Rig;
            if (rig == null) { return; }
            int engine = engineLevel >= _config.TripleEngineLevel ? 3 : engineLevel >= _config.TwinEngineLevel ? 2 : 1;
            // Tier III is the Heavy stack with two side cores. Falcon gains strap-on boosters
            // from the engine track; Sounder and Starship keep clean core silhouettes.
            bool boosters = tier == 3 || (tier == 2 && engineLevel >= _config.SideBoostersLevel);
            double tankStretch = Math.Min(_config.MaxTankStretch, 1.0 + _config.TankStretchPerLevel * Math.Max(0.0, tankLevel - 1.0));
            int fairingBand = fairingLevel >= _config.HeavyFairingLevel ? 2 : fairingLevel >= _config.CommercialFairingLevel ? 1 : 0;
            bool fins = tier >= 4 || aerodynamicsLevel >= _config.GridFinsLevel;
            bool titanium = tier >= 4 || aerodynamicsLevel >= _config.TitaniumGridFinsLevel;
            bool antenna = avionicsLevel >= _config.AntennaLevel;
            bool sensor = avionicsLevel >= _config.SensorRingLevel;
            int fairingStretchLevel = Math.Max(0, (int)Math.Floor(fairingLevel - 1.0));
            double fairingStretch = Math.Min(_config.MaxFairingStretch, 1.0 + _config.FairingStretchPerLevel * fairingStretchLevel);
            if (rig.Matches(tier, engine, boosters, tankStretch, fairingBand, fairingStretch, fins, titanium, antenna, sensor, crewed)) { return; }
            rig.Store(tier, engine, boosters, tankStretch, fairingBand, fairingStretch, fins, titanium, antenna, sensor, crewed);

            float hullWidth = (float)_config.HullWidthForTier(tier);
            float hullHeight = (float)_config.HullHeightForTier(tier);
            float diameterFactor = hullWidth / 0.38f;
            Material hullMaterial = tier >= 4 ? _materials.Titanium : tier == 1 ? _materials.Orange : _materials.Hull;
            rig.CoreTank.GetComponent<MeshRenderer>().sharedMaterial = hullMaterial;
            rig.FairingShell.GetComponent<MeshRenderer>().sharedMaterial = hullMaterial;
            float tankHalf = 0.60f * (float)tankStretch * hullHeight;
            rig.CoreTank.transform.localScale = new Vector3(hullWidth, tankHalf, hullWidth);
            rig.CoreTank.transform.localPosition = new Vector3(0f, tankHalf, 0f);
            float top = 0.46f + tankHalf * 2f;
            rig.FairingSocket.localPosition = new Vector3(0f, top, 0f);
            rig.AvionicsSocket.localPosition = new Vector3(0f, top, 0f);
            rig.GridFinsSocket.localPosition = new Vector3(0f, top - 0.12f, 0f);

            rig.NozzleLeft.SetActive(engine >= 2);
            rig.NozzleRight.SetActive(engine >= 2);
            rig.NozzleCenter.SetActive(engine != 2);
            rig.BoosterPort.SetActive(boosters);
            rig.BoosterStarboard.SetActive(boosters);
            float podCenter = hullWidth * 0.5f + 0.0525f - 0.014f;
            rig.BoosterPort.transform.localPosition = new Vector3(-podCenter, 0f, 0f);
            rig.BoosterStarboard.transform.localPosition = new Vector3(podCenter, 0f, 0f);
            float width = engine == 3 ? 0.38f : engine == 2 ? 0.33f : 0.25f;
            rig.Flame.transform.localScale = new Vector3(width, 0.57f, width);
            rig.MachRingLower.transform.localScale = new Vector3(width + 0.055f, 0.035f, width + 0.055f);
            rig.MachRingUpper.transform.localScale = new Vector3(width + 0.035f, 0.035f, width + 0.035f);
            view.FlameBaseScale = rig.Flame.transform.localScale;

            bool methalox = tier >= _config.MethaloxStartTier;
            Material outer = methalox ? _materials.MethaloxOuter : _materials.FlameOuter;
            rig.OuterPlumeRenderer.sharedMaterial = outer;
            rig.PortPlume.sharedMaterial = outer;
            rig.StarboardPlume.sharedMaterial = outer;

            float shellX = (fairingBand == 2 ? 0.49f : fairingBand == 1 ? 0.42f : 0.37f) * diameterFactor;
            float shellY = (fairingBand == 2 ? 0.54f : fairingBand == 1 ? 0.44f : 0.34f) * diameterFactor * (float)fairingStretch;
            rig.FairingShell.transform.localScale = new Vector3(shellX, shellY, shellX);
            rig.FairingShell.transform.localPosition = new Vector3(0f, shellY * 0.50f, 0f);
            rig.FairingBand.transform.localScale = new Vector3(shellX + 0.025f, 0.055f, shellX + 0.025f);
            rig.FairingBand.GetComponent<MeshRenderer>().sharedMaterial = fairingBand > 0 ? _materials.Amber : _materials.Orange;
            // Human-rating appearance: a titanium capsule with an illuminated porthole ring
            // and an orange launch-abort tower replaces the cargo fairing on the same socket.
            rig.FairingShell.SetActive(!crewed);
            rig.FairingBand.SetActive(!crewed);
            rig.CrewPod.SetActive(crewed);
            rig.CrewPortholeRing.SetActive(crewed);
            rig.LaunchAbortTower.SetActive(crewed);
            rig.LaunchAbortTip.SetActive(crewed);
            if (crewed)
            {
                float podWidth = shellX * 0.96f;
                float podHeight = shellY * 1.18f;
                rig.CrewPod.transform.localPosition = new Vector3(0f, podHeight * 0.48f, 0f);
                rig.CrewPod.transform.localScale = new Vector3(podWidth, podHeight, podWidth);
                rig.CrewPortholeRing.transform.localPosition = new Vector3(0f, podHeight * 0.55f, 0f);
                rig.CrewPortholeRing.transform.localScale = new Vector3(podWidth * 1.035f, Math.Max(0.026f, podHeight * 0.075f), podWidth * 1.035f);
                float towerBase = podHeight * 0.92f;
                float towerHeight = shellY * 0.62f;
                rig.LaunchAbortTower.transform.localPosition = new Vector3(0f, towerBase + towerHeight, 0f);
                rig.LaunchAbortTower.transform.localScale = new Vector3(podWidth * 0.25f, towerHeight, podWidth * 0.25f);
                rig.LaunchAbortTip.transform.localPosition = new Vector3(0f, towerBase + towerHeight * 2f + shellY * 0.045f, 0f);
                rig.LaunchAbortTip.transform.localScale = Vector3.one * (podWidth * 0.28f);
            }

            rig.GridFinPort.SetActive(fins);
            rig.GridFinStarboard.SetActive(fins);
            Material finMaterial = titanium ? _materials.Titanium : _materials.DarkSteel;
            rig.GridFinPort.GetComponent<MeshRenderer>().sharedMaterial = finMaterial;
            rig.GridFinStarboard.GetComponent<MeshRenderer>().sharedMaterial = finMaterial;
            float finSpan = titanium ? 0.30f : 0.24f;
            rig.GridFinPort.transform.localPosition = new Vector3(-(shellX * 0.5f + finSpan * 0.5f - 0.06f), 0f, 0f);
            rig.GridFinStarboard.transform.localPosition = new Vector3(shellX * 0.5f + finSpan * 0.5f - 0.06f, 0f, 0f);
            rig.GridFinPort.transform.localScale = new Vector3(finSpan, 0.045f, 0.25f);
            rig.GridFinStarboard.transform.localScale = new Vector3(finSpan, 0.045f, 0.25f);

            // One illuminated guidance instrument per hull: antenna first, then the sensor ring.
            rig.Antenna.SetActive(antenna && !sensor);
            rig.SensorRing.SetActive(sensor);
            rig.Antenna.transform.localPosition = new Vector3(shellX * 0.5f - 0.055f, 0.25f, 0f);
            float sensorDiameter = (0.47f + (float)(tankStretch - 1.0) * 0.2f) * diameterFactor;
            rig.SensorRing.transform.localScale = new Vector3(sensorDiameter, 0.028f, sensorDiameter);
        }

        private GameObject CreateBooster(Transform socket, string name, float side, RocketRig rig)
        {
            GameObject pod = new GameObject(name);
            pod.transform.SetParent(socket, false);
            pod.transform.localPosition = new Vector3(side * 0.43f, 0f, 0f);
            Part(pod.transform, "BoosterBody", PrimitiveType.Cylinder, new Vector3(0f, 0.42f, 0f), new Vector3(0.105f, 0.42f, 0.105f), _materials.Hull);
            Part(pod.transform, "BoosterNose", PrimitiveType.Sphere, new Vector3(0f, 0.91f, 0f), new Vector3(0.14f, 0.23f, 0.14f), _materials.Orange);
            GameObject nozzle = Part(pod.transform, "BoosterNozzle", PrimitiveType.Cylinder, new Vector3(0f, -0.035f, 0f), new Vector3(0.082f, 0.065f, 0.082f), _materials.DarkSteel);
            nozzle.SetActive(false);
            GameObject plume = Part(pod.transform, "BoosterPlume", PrimitiveType.Cylinder, new Vector3(0f, -0.34f, 0f), new Vector3(0.105f, 0.30f, 0.105f), _materials.FlameOuter);
            MeshRenderer plumeRenderer = plume.GetComponent<MeshRenderer>();
            plumeRenderer.enabled = false;
            if (side < 0f) { rig.PortPlume = plumeRenderer; } else { rig.StarboardPlume = plumeRenderer; }
            return pod;
        }

        private static MeshRenderer[] AppendThrust(MeshRenderer[] existing, GameObject port, GameObject starboard)
        {
            var result = new MeshRenderer[existing.Length + 2];
            Array.Copy(existing, result, existing.Length);
            result[existing.Length] = port.transform.Find("BoosterPlume").GetComponent<MeshRenderer>();
            result[existing.Length + 1] = starboard.transform.Find("BoosterPlume").GetComponent<MeshRenderer>();
            return result;
        }

        private static Transform Socket(Transform root, string name, Vector3 localPosition)
        {
            GameObject socket = new GameObject(name);
            socket.transform.SetParent(root, false);
            socket.transform.localPosition = localPosition;
            return socket.transform;
        }

        private static GameObject Part(Transform socket, string name, PrimitiveType type, Vector3 position, Vector3 scale, Material material)
        {
            GameObject part = GameObject.CreatePrimitive(type);
            part.name = name;
            part.transform.SetParent(socket, false);
            part.transform.localPosition = position;
            part.transform.localScale = scale;
            Collider collider = part.GetComponent<Collider>();
            if (collider != null) { UnityEngine.Object.Destroy(collider); }
            MeshRenderer renderer = part.GetComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            renderer.lightProbeUsage = LightProbeUsage.Off;
            renderer.reflectionProbeUsage = ReflectionProbeUsage.Off;
            renderer.motionVectorGenerationMode = MotionVectorGenerationMode.ForceNoMotion;
            renderer.allowOcclusionWhenDynamic = false;
            return part;
        }
    }
}
