using System;
using System.Collections.Generic;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Simulation.Pipeline;

namespace Starbase.Simulation.Contracts
{
    /// <summary>An issued contract. Progress freezes at completion until the player claims its reward.</summary>
    public sealed class ActiveContract
    {
        internal ActiveContract(long offerId, ContractConfig config)
        {
            OfferId = offerId; Config = config; RemainingSeconds = config.TimeLimitSec;
        }
        public long OfferId { get; private set; }
        public string OfferIdText { get { return "CT-" + OfferId.ToString("D4"); } }
        public ContractConfig Config { get; private set; }
        public int Progress { get; internal set; }
        public double RemainingSeconds { get; internal set; }
        public bool IsCompleted { get; internal set; }
        public double ProgressFraction { get { return Math.Min(1.0, Progress / (double)Math.Max(1, Config.RequiredLaunchCount)); } }
    }

    public enum ContractClaimFailure
    {
        None = 0, UnknownOffer = 1, NotCompleted = 2, AlreadyClaimed = 3, LedgerUnavailable = 4
    }

    /// <summary>Pure C# contract slots, countdowns, progress routing and rewarded refresh cooldown.</summary>
    public sealed class ContractBoard
    {
        private readonly ContractTable _table;
        private readonly ContractBoardRules _rules;
        private readonly ActiveContract[] _slots;
        private Func<ContractConfig, bool> _eligibility;
        private int _rotation;
        private long _nextSerial;
        private long _claimed;
        private long _expired;
        private long _adRefreshes;

        public ContractBoard(ContractTable table, ContractBoardRules rules)
        {
            _table = table ?? throw new ArgumentNullException(nameof(table));
            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
            _slots = new ActiveContract[_rules.ActiveSlots];
        }
        /// <summary>Raised after a progress, expiry, claim or refresh mutation; never every frame.</summary>
        public event Action OnChanged;

        public IReadOnlyList<ActiveContract> Slots { get { return _slots; } }
        public int ActiveSlots { get { return _rules.ActiveSlots; } }
        public double AdRefreshCooldownRemainingSec { get; private set; }
        public bool CanRefreshWithAd { get { return AdRefreshCooldownRemainingSec <= 0.0; } }
        public long CompletedClaimCount { get { return _claimed; } }
        public long ExpiredCount { get { return _expired; } }
        public long AdRefreshCount { get { return _adRefreshes; } }
        public long NextOfferSerial { get { return _nextSerial; } }
        public int ActiveCount
        {
            get { int n = 0; for (int i = 0; i < _slots.Length; i++) { if (_slots[i] != null) { n++; } } return n; }
        }

        public void BindEligibility(Func<ContractConfig, bool> eligibility)
        {
            _eligibility = eligibility ?? throw new ArgumentNullException(nameof(eligibility));
        }

        public void Tick(double dt)
        {
            if (dt < 0 || double.IsNaN(dt) || double.IsInfinity(dt)) { throw new ArgumentOutOfRangeException(nameof(dt)); }
            bool cooldownFinished = false;
            if (AdRefreshCooldownRemainingSec > 0.0)
            {
                AdRefreshCooldownRemainingSec = Math.Max(0.0, AdRefreshCooldownRemainingSec - dt);
                cooldownFinished = AdRefreshCooldownRemainingSec <= 0.0;
            }
            bool mutated = cooldownFinished;
            for (int i = 0; i < _slots.Length; i++)
            {
                ActiveContract c = _slots[i]; if (c == null || c.IsCompleted) { continue; }
                c.RemainingSeconds -= dt;
                if (c.RemainingSeconds <= 0.0)
                {
                    c.RemainingSeconds = 0.0; _slots[i] = null; _expired++; mutated = true;
                }
            }
            FillVacancies();
            if (mutated) { RaiseChanged(); }
        }

        /// <summary>Fills empty slots from current eligible offers; never discards a claimable contract.</summary>
        public void FillVacancies()
        {
            if (_eligibility == null) { return; }
            for (int i = 0; i < _slots.Length; i++)
            {
                if (_slots[i] != null) { continue; }
                ContractConfig next = Choose();
                if (next == null) { continue; }
                _nextSerial++;
                _slots[i] = new ActiveContract(_nextSerial, next);
            }
        }

        private ContractConfig Choose()
        {
            int count = _table.Contracts.Count;
            if (count == 0) { return null; }
            for (int pass = 0; pass < 2; pass++)
            {
                for (int k = 0; k < count; k++)
                {
                    int index = (_rotation + k) % count;
                    ContractConfig candidate = _table.Contracts[index];
                    if (!_eligibility(candidate)) { continue; }
                    bool alreadyActive = false;
                    for (int s = 0; s < _slots.Length; s++) { if (_slots[s] != null && _slots[s].Config.Id == candidate.Id) { alreadyActive = true; break; } }
                    if (alreadyActive) { continue; }
                    _rotation = (index + 1) % count;
                    return candidate;
                }
            }
            return null;
        }

        /// <summary>Reward refresh rolls every unfinished slot; claimable contracts survive.</summary>
        public bool RefreshUnfinishedWithAd()
        {
            if (!CanRefreshWithAd) { return false; }
            bool any = false;
            for (int i = 0; i < _slots.Length; i++)
            {
                if (_slots[i] != null && !_slots[i].IsCompleted) { _slots[i] = null; any = true; }
            }
            if (!any) { return false; }
            AdRefreshCooldownRemainingSec = _rules.AdRefreshCooldownSec; _adRefreshes++;
            FillVacancies();
            RaiseChanged();
            return true;
        }

        public bool AdvanceLaunch(RocketInstance rocket, double payloadTons, ContractProgressSource source, out int advanced)
        {
            advanced = 0;
            if (rocket == null || rocket.Crewed) { return false; }
            return AdvanceLaunchForTier(rocket.Definition.Tier, payloadTons, source, out advanced);
        }
        public bool AdvanceLaunchForTier(int rocketTier, double payloadTons, ContractProgressSource source, out int advanced)
        {
            advanced = 0;
            for (int i = 0; i < _slots.Length; i++)
            {
                ActiveContract c = _slots[i]; if (c == null || c.IsCompleted) { continue; }
                ContractConfig cfg = c.Config;
                bool eligibleSource = false;
                switch (cfg.Category)
                {
                    case ContractCategory.SatelliteConstellation:
                        eligibleSource = source == ContractProgressSource.OrbitalLaunch || source == ContractProgressSource.ManualFlight; break;
                    case ContractCategory.StationResupply:
                    case ContractCategory.DeepSpaceProbe:
                        eligibleSource = (source == ContractProgressSource.OrbitalLaunch || source == ContractProgressSource.ManualFlight) && payloadTons >= cfg.RequiredPayloadTons; break;
                }
                if (!eligibleSource || rocketTier < cfg.RequiredRocketTier) { continue; }
                if (AdvanceOne(c)) { advanced++; }
            }
            if (advanced > 0) { RaiseChanged(); }
            return advanced > 0;
        }

        public bool AdvanceCrewedSuccess(RocketInstance rocket, out int advanced)
        {
            advanced = 0;
            if (rocket == null || !rocket.Crewed || rocket.CrewedEscapeAborted) { return false; }
            for (int i = 0; i < _slots.Length; i++)
            {
                ActiveContract c = _slots[i]; if (c == null || c.IsCompleted || c.Config.Category != ContractCategory.SpaceTourism) { continue; }
                if (rocket.Definition.Tier < c.Config.RequiredRocketTier) { continue; }
                if (AdvanceOne(c)) { advanced++; }
            }
            if (advanced > 0) { RaiseChanged(); }
            return advanced > 0;
        }

        /// <summary>Precision recovery is observed as a genuine operational event for recovery-class work.</summary>
        private static bool AdvanceOne(ActiveContract c)
        {
            int target = Math.Max(1, c.Config.RequiredLaunchCount);
            if (c.Progress < target) { c.Progress++; }
            if (c.Progress >= target) { c.IsCompleted = true; }
            return true;
        }

        internal ContractClaimFailure TakeClaimable(long offerId, out ActiveContract claimed)
        {
            claimed = null;
            for (int i = 0; i < _slots.Length; i++)
            {
                ActiveContract c = _slots[i]; if (c == null || c.OfferId != offerId) { continue; }
                if (!c.IsCompleted) { return ContractClaimFailure.NotCompleted; }
                claimed = c; _slots[i] = null; _claimed++; FillVacancies(); RaiseChanged(); return ContractClaimFailure.None;
            }
            return ContractClaimFailure.UnknownOffer;
        }

        internal void Restore(long nextSerial, long claimed, long expired, long adRefreshes, double cooldown,
            IReadOnlyList<SaveActiveContractData> offers)
        {
            if (nextSerial < 1 || claimed < 0 || expired < 0 || adRefreshes < 0 || adRefreshes > nextSerial
                || double.IsNaN(cooldown) || double.IsInfinity(cooldown) || cooldown < 0.0 || cooldown > _rules.AdRefreshCooldownSec + 0.0001)
            { throw new ArgumentOutOfRangeException(nameof(nextSerial), "Invalid saved contract counters."); }
            if (offers == null || offers.Count > _slots.Length) { throw new ArgumentOutOfRangeException(nameof(offers)); }
                for (int i = 0; i < _slots.Length; i++) { _slots[i] = null; }
            for (int i = 0; i < offers.Count; i++)
            {
                SaveActiveContractData s = offers[i]; if (s == null) { throw new ArgumentOutOfRangeException(nameof(offers)); }
                ContractConfig cfg = Find(s.ContractId);
                if (cfg == null || s.OfferId <= 0 || s.OfferId > nextSerial || s.Progress < 0
                    || s.Progress > cfg.RequiredLaunchCount || s.Progress < cfg.RequiredLaunchCount && s.Completed
                    || s.Progress != cfg.RequiredLaunchCount && s.Completed
                    || double.IsNaN(s.RemainingSeconds) || double.IsInfinity(s.RemainingSeconds) || s.RemainingSeconds < 0.0
                    || s.RemainingSeconds > cfg.TimeLimitSec + 0.0001 || !s.Completed && s.RemainingSeconds <= 0.0)
                { throw new ArgumentOutOfRangeException(nameof(offers), "Invalid saved contract offer " + s.ContractId + " (" + s.OfferId + "," + s.Progress + "," + s.RemainingSeconds + "," + s.Completed + "; cfg=" + (cfg == null ? "null" : cfg.Id + "," + cfg.RequiredLaunchCount + "," + cfg.TimeLimitSec) + ")."); }
                for (int k = 0; k < i; k++) { if (offers[k].OfferId == s.OfferId) { throw new ArgumentOutOfRangeException(nameof(offers)); } }
                _slots[i] = new ActiveContract(s.OfferId, cfg) { Progress = s.Progress, RemainingSeconds = s.RemainingSeconds, IsCompleted = s.Completed };
            }
            _nextSerial = nextSerial; _claimed = claimed; _expired = expired; _adRefreshes = adRefreshes;
            AdRefreshCooldownRemainingSec = cooldown; _rotation = 0;
        }

        private void RaiseChanged() { Action h = OnChanged; if (h != null) { h(); } }

        private ContractConfig Find(string id)
        {
            for (int i = 0; i < _table.Contracts.Count; i++) { if (_table.Contracts[i].Id == id) { return _table.Contracts[i]; } }
            return null;
        }
    }
}
