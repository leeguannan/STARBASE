using System;
using System.Globalization;
using Starbase.Data;
using Starbase.Simulation.Pipeline;

namespace Starbase.Presentation.Telemetry
{
    /// <summary>Change-detected, engine-free telemetry projection for the HUD.</summary>
    public sealed class TelemetryViewModel
    {
        private BigDouble _funds;
        private double _science;
        private double _vabRpm;
        private double _padRpm;
        private double _recoveryRpm;
        private BottleneckState _bottleneck;
        private string _rocketName;

        public TelemetryViewModel()
        {
            FundsText = "$0.00";
            ScienceText = "0.0 RP";
            VabRpmText = "0.00 RPM";
            PadRpmText = "0.00 RPM";
            RecoveryRpmText = "0.00 RPM";
            BottleneckText = BottleneckState.BOTTLENECK_VAB.ToString();
            RocketName = "--";
            IsDirty = true;
        }

        public string FundsText { get; private set; }
        public string ScienceText { get; private set; }
        public string VabRpmText { get; private set; }
        public string PadRpmText { get; private set; }
        public string RecoveryRpmText { get; private set; }
        public string BottleneckText { get; private set; }
        public string RocketName { get; private set; }
        public BottleneckState Bottleneck { get { return _bottleneck; } }
        public bool IsDirty { get; private set; }
        public int Revision { get; private set; }

        public bool Refresh(PipelineOrchestrator orchestrator)
        {
            if (orchestrator == null) { throw new ArgumentNullException(nameof(orchestrator)); }
            bool changed = false;
            BigDouble funds = orchestrator.Economy.Cash;
            if (!funds.Equals(_funds))
            {
                _funds = funds;
                FundsText = funds.Format();
                changed = true;
            }
            double science = orchestrator.Economy.Science;
            if (!science.Equals(_science))
            {
                _science = science;
                ScienceText = science.ToString("F1", CultureInfo.InvariantCulture) + " RP";
                changed = true;
            }
            string vab = VabRpmText;
            string pad = PadRpmText;
            string recovery = RecoveryRpmText;
            bool vabChanged = SetRate(orchestrator.VabRpm, ref _vabRpm, ref vab);
            bool padChanged = SetRate(orchestrator.PadRpm, ref _padRpm, ref pad);
            bool recoveryChanged = SetRate(orchestrator.RecoveryRpm, ref _recoveryRpm, ref recovery);
            if (vabChanged) { VabRpmText = vab; changed = true; }
            if (padChanged) { PadRpmText = pad; changed = true; }
            if (recoveryChanged) { RecoveryRpmText = recovery; changed = true; }
            BottleneckState bottleneck = orchestrator.CurrentBottleneck;
            if (bottleneck != _bottleneck)
            {
                _bottleneck = bottleneck;
                BottleneckText = BottleneckLabel(bottleneck);
                changed = true;
            }
            string rocketName = orchestrator.ActiveRocket.Name;
            if (!string.Equals(rocketName, _rocketName, StringComparison.Ordinal))
            {
                _rocketName = rocketName;
                RocketName = rocketName;
                changed = true;
            }
            if (changed)
            {
                Revision++;
                IsDirty = true;
            }
            return changed;
        }

        public void MarkApplied()
        {
            IsDirty = false;
        }

        public static string BottleneckLabel(BottleneckState state)
        {
            switch (state)
            {
                case BottleneckState.BOTTLENECK_VAB: return "VAB THROUGHPUT";
                case BottleneckState.BOTTLENECK_PAD: return "LAUNCH PAD";
                case BottleneckState.BOTTLENECK_RECOVERY: return "RECOVERY BAY";
                case BottleneckState.BALANCED: return "BALANCED / 1.10x";
                default: return state.ToString();
            }
        }

        private bool SetRate(double value, ref double slot, ref string text)
        {
            if (value.Equals(slot)) { return false; }
            slot = value;
            text = value.ToString("F2", CultureInfo.InvariantCulture) + " RPM";
            return true;
        }
    }
}
