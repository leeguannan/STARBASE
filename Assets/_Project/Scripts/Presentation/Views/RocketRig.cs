using UnityEngine;

namespace Starbase.Presentation.Views
{
    /// <summary>Preallocated part references owned by one pooled rocket.</summary>
    public sealed class RocketRig
    {
        public RocketRig(Transform root) { Root = root; }

        public Transform Root { get; private set; }
        public Transform TankSocket;
        public Transform EngineSocket;
        public Transform FairingSocket;
        public Transform GridFinsSocket;
        public Transform AvionicsSocket;
        public Transform SideBoosterSocket;
        public GameObject CoreTank;
        public GameObject NozzleLeft;
        public GameObject NozzleCenter;
        public GameObject NozzleRight;
        public GameObject Flame;
        public GameObject MachRingLower;
        public GameObject MachRingUpper;
        public MeshRenderer OuterPlumeRenderer;
        public MeshRenderer[] ThrustRenderers;
        public GameObject FairingShell;
        public GameObject FairingBand;
        public GameObject GridFinPort;
        public GameObject GridFinStarboard;
        public GameObject Antenna;
        public GameObject SensorRing;
        public GameObject BoosterPort;
        public GameObject BoosterStarboard;
        public MeshRenderer PortPlume;
        public MeshRenderer StarboardPlume;
        public GameObject CrewPod;
        public GameObject CrewPortholeRing;
        public GameObject LaunchAbortTower;
        public GameObject LaunchAbortTip;

        private bool _hasState;
        private int _tier;
        private int _engine;
        private bool _boosters;
        private double _tankStretch;
        private int _fairingBand;
        private double _fairingStretch;
        private bool _fins;
        private bool _titanium;
        private bool _antenna;
        private bool _sensor;
        private bool _crewed;

        public void ResetCache() { _hasState = false; }

        public bool Matches(int tier, int engine, bool boosters, double tankStretch, int fairingBand,
            double fairingStretch, bool fins, bool titanium, bool antenna, bool sensor, bool crewed = false)
        {
            return _hasState && tier == _tier && engine == _engine && boosters == _boosters &&
                tankStretch.Equals(_tankStretch) && fairingBand == _fairingBand &&
                fairingStretch.Equals(_fairingStretch) && fins == _fins && titanium == _titanium &&
                antenna == _antenna && sensor == _sensor && crewed == _crewed;
        }

        public void Store(int tier, int engine, bool boosters, double tankStretch, int fairingBand,
            double fairingStretch, bool fins, bool titanium, bool antenna, bool sensor, bool crewed = false)
        {
            _hasState = true;
            _tier = tier;
            _engine = engine;
            _boosters = boosters;
            _tankStretch = tankStretch;
            _fairingBand = fairingBand;
            _fairingStretch = fairingStretch;
            _fins = fins;
            _titanium = titanium;
            _antenna = antenna;
            _sensor = sensor;
            _crewed = crewed;
        }
    }
}
