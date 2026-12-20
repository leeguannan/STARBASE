using System;
using Starbase.Data;
using Starbase.Data.Configuration;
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
        private double _heightKm;
        private double _reliability;
        private double _fairingIncome;
        private double _milestoneHighestKm;
        private double _milestoneNextKm;
        private double _milestoneMultiplier;
        private float _milestoneProgress;
        private int _milestoneUnlockedCount;
        private int _milestoneTotalCount;
        private bool _milestoneComplete;
        private FixedTextBuffer _fundsBuffer;
        private FixedTextBuffer _scienceBuffer;
        private FixedTextBuffer _vabBuffer;
        private FixedTextBuffer _padBuffer;
        private FixedTextBuffer _recoveryBuffer;
        private FixedTextBuffer _rocketNameBuffer;
        private FixedTextBuffer _heightBuffer;
        private FixedTextBuffer _reliabilityBuffer;
        private FixedTextBuffer _fairingBuffer;
        private FixedTextBuffer _milestoneBuffer;

        public TelemetryViewModel()
        {
            _fundsBuffer = new FixedTextBuffer(48);
            _scienceBuffer = new FixedTextBuffer(32);
            _vabBuffer = new FixedTextBuffer(32);
            _padBuffer = new FixedTextBuffer(32);
            _recoveryBuffer = new FixedTextBuffer(32);
            _rocketNameBuffer = new FixedTextBuffer(32);
            _heightBuffer = new FixedTextBuffer(32);
            _reliabilityBuffer = new FixedTextBuffer(16);
            _fairingBuffer = new FixedTextBuffer(16);
            _milestoneBuffer = new FixedTextBuffer(128);
            _fundsBuffer.Append("$0.00");
            _scienceBuffer.Append("0.0 RP");
            _vabBuffer.Append("0.00 RPM");
            _padBuffer.Append("0.00 RPM");
            _recoveryBuffer.Append("0.00 RPM");
            _rocketNameBuffer.Append("--");
            _heightBuffer.Append("0.0 KM");
            _reliabilityBuffer.Append("0.0%");
            _fairingBuffer.Append("1.00x");
            _milestoneMultiplier = 1.0;
            _milestoneBuffer.Append("PEAK 0.0 KM  //  NEXT --  //  TOTAL 1.00x");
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
        public string HeightText { get { return _heightBuffer.ToString(); } }
        public string ReliabilityText { get { return _reliabilityBuffer.ToString(); } }
        public string FairingIncomeText { get { return _fairingBuffer.ToString(); } }
        public string MilestoneProgressText { get { return _milestoneBuffer.ToString(); } }
        public char[] RocketNameCharacters { get { return _rocketNameBuffer.Raw; } }
        public int RocketNameLength { get { return _rocketNameBuffer.Length; } }
        public char[] HeightCharacters { get { return _heightBuffer.Raw; } }
        public int HeightLength { get { return _heightBuffer.Length; } }
        public char[] ReliabilityCharacters { get { return _reliabilityBuffer.Raw; } }
        public int ReliabilityLength { get { return _reliabilityBuffer.Length; } }
        public char[] FairingIncomeCharacters { get { return _fairingBuffer.Raw; } }
        public int FairingIncomeLength { get { return _fairingBuffer.Length; } }
        public char[] MilestoneProgressCharacters { get { return _milestoneBuffer.Raw; } }
        public int MilestoneProgressLength { get { return _milestoneBuffer.Length; } }
        public double MilestoneHighestKm { get { return _milestoneHighestKm; } }
        public double MilestoneNextKm { get { return _milestoneNextKm; } }
        public double MilestoneIncomeMultiplier { get { return _milestoneMultiplier; } }
        public float MilestoneProgress01 { get { return _milestoneProgress; } }
        public int MilestoneUnlockedCount { get { return _milestoneUnlockedCount; } }
        public int MilestoneTotalCount { get { return _milestoneTotalCount; } }
        public bool MilestonesComplete { get { return _milestoneComplete; } }
        public string NextMilestoneId { get; private set; }
        public string BottleneckText { get; private set; }
        public string RocketName { get; private set; }
        public string RocketDisplayName { get; private set; }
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
            string rocketName = orchestrator.ActiveRocket.DisplayName;
            if (!string.Equals(rocketName, _rocketName, StringComparison.Ordinal))
            {
                _rocketName = rocketName;
                RocketName = orchestrator.ActiveRocket.Name;
                RocketDisplayName = rocketName;
                _rocketNameBuffer.Clear();
                _rocketNameBuffer.Append(rocketName);
                changed = true;
            }
            RocketPerformanceResult performance = orchestrator.EvaluateActiveRocketPerformance();
            if (!performance.TheoreticalMaxHeightKm.Equals(_heightKm))
            {
                _heightKm = performance.TheoreticalMaxHeightKm;
                _heightBuffer.Clear();
                _heightBuffer.AppendFixed(_heightKm, 1);
                _heightBuffer.Append(" KM");
                changed = true;
            }
            if (!performance.Reliability.Equals(_reliability))
            {
                _reliability = performance.Reliability;
                _reliabilityBuffer.Clear();
                _reliabilityBuffer.AppendFixed(_reliability * 100.0, 1);
                _reliabilityBuffer.Append('%');
                changed = true;
            }
            if (!performance.FairingIncomeMultiplier.Equals(_fairingIncome))
            {
                _fairingIncome = performance.FairingIncomeMultiplier;
                _fairingBuffer.Clear();
                _fairingBuffer.AppendFixed(_fairingIncome, 2);
                _fairingBuffer.Append('x');
                changed = true;
            }
            double highestKm = orchestrator.MaxAltitudeReachedKm;
            MilestoneTracker tracker = orchestrator.Milestones;
            MilestoneConfig next = orchestrator.NextMilestone;
            bool hasNext = next != null && next.TargetAltitudeKm.HasValue;
            double nextKm = hasNext ? next.TargetAltitudeKm.Value : 0.0;
            bool complete = tracker != null && next == null;
            double multiplier = orchestrator.Economy.MilestoneMultiplier;
            float progress = complete ? 1f : (hasNext && nextKm > 0.0
                ? (float)Math.Max(0.0, Math.Min(1.0, highestKm / nextKm)) : 0f);
            int unlockedCount = tracker != null ? tracker.UnlockedCount : 0;
            int totalCount = tracker != null ? tracker.Count : 0;
            if (!highestKm.Equals(_milestoneHighestKm) || !nextKm.Equals(_milestoneNextKm)
                || !multiplier.Equals(_milestoneMultiplier) || complete != _milestoneComplete
                || !progress.Equals(_milestoneProgress) || unlockedCount != _milestoneUnlockedCount
                || totalCount != _milestoneTotalCount)
            {
                _milestoneHighestKm = highestKm;
                _milestoneNextKm = nextKm;
                _milestoneMultiplier = multiplier;
                _milestoneProgress = progress;
                _milestoneUnlockedCount = unlockedCount;
                _milestoneTotalCount = totalCount;
                _milestoneComplete = complete;
                NextMilestoneId = next != null ? next.Id : null;
                _milestoneBuffer.Clear();
                _milestoneBuffer.Append("PEAK ");
                _milestoneBuffer.AppendFixed(highestKm, 1);
                _milestoneBuffer.Append(" KM  //  NEXT ");
                if (hasNext)
                {
                    _milestoneBuffer.AppendFixed(nextKm, 0);
                    _milestoneBuffer.Append(" KM");
                }
                else
                {
                    _milestoneBuffer.Append(complete ? "DEEP SPACE COMPLETE" : "NO TRACKER");
                }
                _milestoneBuffer.Append("  //  TOTAL ");
                _milestoneBuffer.AppendFixed(multiplier, 2);
                _milestoneBuffer.Append('x');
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
