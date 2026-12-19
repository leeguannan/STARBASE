using System;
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
        private FixedTextBuffer _fundsBuffer;
        private FixedTextBuffer _scienceBuffer;
        private FixedTextBuffer _vabBuffer;
        private FixedTextBuffer _padBuffer;
        private FixedTextBuffer _recoveryBuffer;

        public TelemetryViewModel()
        {
            _fundsBuffer = new FixedTextBuffer(48);
            _scienceBuffer = new FixedTextBuffer(32);
            _vabBuffer = new FixedTextBuffer(32);
            _padBuffer = new FixedTextBuffer(32);
            _recoveryBuffer = new FixedTextBuffer(32);
            _fundsBuffer.Append("$0.00");
            _scienceBuffer.Append("0.0 RP");
            _vabBuffer.Append("0.00 RPM");
            _padBuffer.Append("0.00 RPM");
            _recoveryBuffer.Append("0.00 RPM");
            _bottleneck = BottleneckState.BALANCED;
            BottleneckText = BottleneckLabel(_bottleneck);
            RocketName = "--";
            IsDirty = true;
        }

        // String accessors are for tests and diagnostics. The frame path passes the
        // preallocated arrays and lengths below straight to TMP.SetCharArray.
        public string FundsText { get { return _fundsBuffer.ToString(); } }
        public string ScienceText { get { return _scienceBuffer.ToString(); } }
        public string VabRpmText { get { return _vabBuffer.ToString(); } }
        public string PadRpmText { get { return _padBuffer.ToString(); } }
        public string RecoveryRpmText { get { return _recoveryBuffer.ToString(); } }
        public char[] FundsCharacters { get { return _fundsBuffer.Raw; } }
        public int FundsLength { get { return _fundsBuffer.Length; } }
        public char[] ScienceCharacters { get { return _scienceBuffer.Raw; } }
        public int ScienceLength { get { return _scienceBuffer.Length; } }
        public char[] VabRpmCharacters { get { return _vabBuffer.Raw; } }
        public int VabRpmLength { get { return _vabBuffer.Length; } }
        public char[] PadRpmCharacters { get { return _padBuffer.Raw; } }
        public int PadRpmLength { get { return _padBuffer.Length; } }
        public char[] RecoveryRpmCharacters { get { return _recoveryBuffer.Raw; } }
        public int RecoveryRpmLength { get { return _recoveryBuffer.Length; } }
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
                _fundsBuffer.Clear();
                _fundsBuffer.AppendCurrency(funds);
                changed = true;
            }
            double science = orchestrator.Economy.Science;
            if (!science.Equals(_science))
            {
                _science = science;
                _scienceBuffer.Clear();
                _scienceBuffer.AppendFixed(science, 1);
                _scienceBuffer.Append(" RP");
                changed = true;
            }
            if (SetRate(orchestrator.VabRpm, ref _vabRpm, ref _vabBuffer)) { changed = true; }
            if (SetRate(orchestrator.PadRpm, ref _padRpm, ref _padBuffer)) { changed = true; }
            if (SetRate(orchestrator.RecoveryRpm, ref _recoveryRpm, ref _recoveryBuffer)) { changed = true; }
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

        public void CopyVabRpm(ref FixedTextBuffer destination) { destination.Append(_vabBuffer.Raw, 0, _vabBuffer.Length); }
        public void CopyPadRpm(ref FixedTextBuffer destination) { destination.Append(_padBuffer.Raw, 0, _padBuffer.Length); }
        public void CopyRecoveryRpm(ref FixedTextBuffer destination) { destination.Append(_recoveryBuffer.Raw, 0, _recoveryBuffer.Length); }

        private static bool SetRate(double value, ref double slot, ref FixedTextBuffer buffer)
        {
            if (value.Equals(slot)) { return false; }
            slot = value;
            buffer.Clear();
            buffer.AppendFixed(value, 2);
            buffer.Append(" RPM");
            return true;
        }
    }
}
