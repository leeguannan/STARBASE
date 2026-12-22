using System;
using System.Collections.Generic;
using System.Globalization;
using Starbase.Data;
using Starbase.Data.Configuration;
using Starbase.Data.Persistence;
using Starbase.Simulation.Flight;
using Starbase.Simulation.Recovery;
using Starbase.Simulation.Crew;
using Starbase.Simulation.Contracts;
using Starbase.Simulation.Station;
using Starbase.Simulation.Starport;

namespace Starbase.Simulation.Pipeline
{
    /// <summary>
    /// Owns the three-facility pipeline, economy, event dispatch and bottleneck
    /// diagnosis. No Unity APIs, file IO or worker threads are used here.
    /// </summary>
    public sealed class PipelineOrchestrator
    {
        // Large host deltas are sliced to keep event order and turnaround drift bounded.
        private const double MaximumIntegrationStepSec = 0.05;
        private const double IntegrationEpsilon = 1e-12;
        private readonly PipelineRules _rules;
        private readonly RocketTable _rockets;
        private readonly MilestoneTable _milestones;
        private readonly EconomyState _economy;
        private readonly StarportDevelopment _starport;
        private readonly bool _offersIntroductoryContracts;
        private FacilityConfig _vabConfig;
        private FacilityConfig _launchConfig;
        private FacilityConfig _recoveryConfig;
        private double _manualAssistCooldownRemainingSec;
        private readonly RocketPerformanceCalculator _performance;
        private readonly IRandomSource _random;
        private readonly AstronautTable _astronautTable;
        private readonly ContractTable _contractTable;
        private AstronautRoster _roster;
        private ContractBoard _contracts;
        private OrbitalStation _station;
        private const int CrewedComplement = 4;
        private static readonly string[] EmptyMilestoneIds = new string[0];
        private RocketConfig _activeRocket;
        private bool _suspendDiagnostics;
        private bool _restoring;
        private double _elapsedSec;
        private OfflineEarningsOffer _pendingOfflineOffer;
        private long _nextOfflineOfferSequence = 1L;
        private string _lastClaimedOfflineOfferId = "";
        private long _nextManualFlightAttemptSequence;
        private long _openManualFlightAttemptId;
        private readonly Dictionary<long, ManualFlightSettlement> _manualFlightSettlements =
            new Dictionary<long, ManualFlightSettlement>();
        private long _nextRecoveryAttemptSequence;
        private long _openRecoveryAttemptId;
        private int _recoveryCharges;
        private int _recoveryLaunchProgress;
        private int _recoveryComboCount;
        private bool _crewedModeEnabled;
        private long _crewedLaunches;
        private long _crewedSuccesses;
        private long _escapeSuccesses;
        private double _crewedReputation;
        private readonly Dictionary<long, RecoverySettlement> _recoverySettlements =
            new Dictionary<long, RecoverySettlement>();
        private double _overclockRemainingSec;
        private ManualFlightSettlement _pendingManualFlightBonusOffer;
        private RecoverySettlement _pendingRecoveryBonusOffer;
        private long _lastBonusedManualAttemptId;
        private long _lastBonusedRecoveryAttemptId;
        private long _bonusedManualFlightCount;
        private long _bonusedRecoveryCount;
        private BigDouble _lastFlightBonusCash = BigDouble.Zero;
        private double _lastFlightBonusScience;

        public PipelineOrchestrator(
            RocketTable rockets,
            FacilityTable facilities,
            PipelineRules rules,
            MilestoneTable milestones = null,
            EconomyState economy = null,
            IRandomSource random = null,
            BigDouble? initialCash = null,
            AstronautTable astronauts = null,
            ContractTable contracts = null,
            bool legacyStarport = true,
            TestingEconomyConfig testingEconomy = null)
        {
            _rockets = rockets ?? throw new ArgumentNullException(nameof(rockets));
            if (facilities == null)
            {
                throw new ArgumentNullException(nameof(facilities));
            }

            _rules = rules ?? throw new ArgumentNullException(nameof(rules));
            if (_rules.Starport == null) { throw new ArgumentException("Pipeline rules must include starport construction rules.", nameof(rules)); }
            _milestones = milestones;
            _economy = economy ?? new EconomyState(initialCash ?? BigDouble.FromLong(1000));
            _economy.ConfigureTestingEconomy(testingEconomy ?? _rules.TestingEconomy);
            _offersIntroductoryContracts = !legacyStarport;
            _starport = new StarportDevelopment(_rules.Starport, _economy, legacyStarport);
            _starport.OnFacilityChanged += HandleStarportFacilityChanged;
            _performance = new RocketPerformanceCalculator(_rules);
            _random = random ?? new SystemRandomSource();
            _astronautTable = astronauts;
            _contractTable = contracts;
            if (astronauts != null) { _roster = new AstronautRoster(astronauts, _rules.CrewProgram); }
            _station = new OrbitalStation(_rules.OrbitalStation, _roster);
            if (contracts != null)
            {
                _contracts = new ContractBoard(contracts, _rules.ContractBoard);
                _contracts.BindEligibility(CanOfferContract);
                _contracts.OnChanged += NotifyPersistentStateChanged;
            }
            Milestones = milestones != null ? new MilestoneTracker(milestones, _economy) : null;
            if (Milestones != null) { Milestones.OnMilestoneUnlocked += HandleMilestoneUnlocked; }

            FacilityConfig vabConfig = FindFacility(facilities, FacilityType.Vab);
            FacilityConfig launchConfig = FindFacility(facilities, FacilityType.LaunchComplex);
            FacilityConfig recoveryConfig = FindFacility(facilities, FacilityType.RecoveryFacility);
            _vabConfig = vabConfig;
            _launchConfig = launchConfig;
            _recoveryConfig = recoveryConfig;
            Vab = new VabFacility(vabConfig, _economy, _rockets, _rules);
            Launch = new LaunchComplex(launchConfig, _economy, _rockets, _rules);
            Recovery = new RecoveryFacility(recoveryConfig, _economy, _rules, null, random);
            Vab.BindStateChanged(HandleFacilityStateChanged);
            Launch.BindStateChanged(HandleFacilityStateChanged);
            Recovery.BindStateChanged(HandleFacilityStateChanged);

            EngineLevel = _rules.InitialEngineLevel;
            TankLevel = _rules.InitialTankLevel;
            AerodynamicsLevel = _rules.InitialAerodynamicsLevel;
            AvionicsLevel = _rules.InitialAvionicsLevel;
            PadSafetyLevel = _rules.InitialPadSafetyLevel;
            FairingLevel = _rules.InitialFairingLevel;

            Vab.OnRocketAssembled += HandleRocketAssembled;
            Vab.CanStartAssembly = CanVabStartAssembly;
            Launch.OnRocketLaunched += HandleRocketLaunched;
            Launch.OnLaunchStageRevenue += HandleLaunchStageRevenue;
            Launch.LaunchValueProvider = ComputeLaunchValue;
            Launch.CoordinationMultiplierProvider = GetCoordinationMultiplier;
            Recovery.OnBoosterRecovered += HandleBoosterRecovered;
            Recovery.RecoverySuccessProbabilityProvider = ResolveRecoverySuccessProbability;

            _activeRocket = _rockets.Tiers[0];
            _recoveryCharges = Math.Max(0, Math.Min(_rules.PrecisionRecovery.Charge.MaximumCharges,
                _rules.PrecisionRecovery.Charge.InitialCharges));
            Vab.SelectRocket(_activeRocket);
            Launch.SelectRocket(_activeRocket);
            RefreshBottleneck(true);
            SyncWorkforce();
            _station.RefreshUnlocked(Milestones != null && Milestones.IsUnlocked(_rules.OrbitalStation.UnlockMilestoneId));
            if (_contracts != null) { _contracts.FillVacancies(); }
            _starport.SyncUpgradeTiers(Vab, Launch, Recovery, _vabConfig, _launchConfig, _recoveryConfig);
        }

        public VabFacility Vab { get; private set; }
        public LaunchComplex Launch { get; private set; }
        public RecoveryFacility Recovery { get; private set; }
        public EconomyState Economy { get { return _economy; } }
        public StarportDevelopment Starport { get { return _starport; } }
        public double ManualAssistCooldownRemainingSec { get { return _manualAssistCooldownRemainingSec; } }
        public event EventHandler<StarportFacilityChangedEventArgs> OnStarportFacilityChanged;
        public AstronautRoster Roster { get { return _roster; } }
        public ContractBoard Contracts { get { return _contracts; } }
        public OrbitalStation Station { get { return _station; } }
        public double Reputation { get { return _crewedReputation; } }
        public double FlightToleranceMultiplier { get { return _roster != null ? _roster.FlightManualToleranceMultiplier : 1.0; } }
        public double FlightRecoveryToleranceMultiplier { get { return _roster != null ? _roster.FlightRecoveryToleranceMultiplier : 1.0; } }
        public event Action<ContractClaimReceipt> OnContractClaimed;
        public event Action<string, AstronautActionResult> OnAstronautChanged;
        public event EventHandler<StationModuleCompletedEventArgs> OnStationModuleCompleted;
        public PipelineRules Rules { get { return _rules; } }
        public RocketTable Rockets { get { return _rockets; } }
        public RocketConfig ActiveRocket { get { return _activeRocket; } }
        public RocketPerformanceCalculator Performance { get { return _performance; } }
        public double ElapsedSeconds { get { return _elapsedSec; } }
        public double EngineLevel { get; private set; }
        public double TankLevel { get; private set; }
        public double AerodynamicsLevel { get; private set; }
        public double AvionicsLevel { get; private set; }
        public double PadSafetyLevel { get; private set; }
        public double FairingLevel { get; private set; }
        public bool HasCrewPod { get; private set; }
        public bool HasEscapeTower { get; private set; }
        public bool CrewedModeEnabled { get { return _crewedModeEnabled; } }
        public long CrewedLaunches { get { return _crewedLaunches; } }
        public long CrewedSuccesses { get { return _crewedSuccesses; } }
        public long CrewEscapeSuccesses { get { return _escapeSuccesses; } }
        public double CrewedReputation { get { return _crewedReputation; } }
        /// <summary>The LAS contract always resolves to an intact cabin; this counter never increments.</summary>
        public long CrewedCasualties { get { return 0L; } }
        public long ZeroCasualties { get { return 0L; } }
        public bool IsCrewedActiveRocketCertified { get { return CertificationFailure(_activeRocket) == CrewedCertificationFailure.None; } }
        public double ActiveCrewedRevenueMultiplier
        {
            get
            {
                RocketPerformanceResult performance = EvaluateCrewedPotential(_activeRocket);
                double commander = _roster != null ? _roster.CommanderCrewedRevenueMultiplier : 1.0;
                return _rules.CrewedProgram.Revenue.MultiplierFor(_activeRocket.Tier, performance.Reliability) * commander;
            }
        }
        public MilestoneTracker Milestones { get; private set; }
        public IReadOnlyList<string> UnlockedMilestones
        {
            get { return Milestones != null ? Milestones.UnlockedMilestoneIds : EmptyMilestoneIds; }
        }
        public double MaxAltitudeReachedKm { get { return Milestones != null ? Milestones.MaxAltitudeReachedKm : 0.0; } }
        public MilestoneConfig NextMilestone { get { return Milestones != null ? Milestones.NextMilestone : null; } }

        public BottleneckState CurrentBottleneck { get; private set; }
        public double VabRpm { get; private set; }
        public double PadRpm { get; private set; }
        public double RecoveryRpm { get; private set; }
        /// <summary>Total boosters abandoned because the recovery queue was full.</summary>
        public long RecoveryOverflowCount { get; private set; }
        public bool IsBalancedBonusActive { get { return CurrentBottleneck == BottleneckState.BALANCED; } }
        public double CurrentCoordinationMultiplier { get { return GetCoordinationMultiplier(); } }

        /// <summary>Raised after a completed vehicle enters the launch transfer queue.</summary>
        public event EventHandler<RocketAssembledEventArgs> OnRocketAssembled;

        /// <summary>Raised when a pad accepts a vehicle and begins its launch clock.</summary>
        public event EventHandler<RocketLaunchedEventArgs> OnRocketLaunched;

        /// <summary>Raised after the corresponding cash has been credited to the economy.</summary>
        public event EventHandler<LaunchStageRevenueEventArgs> OnLaunchStageRevenue;

        /// <summary>Raised when an orbital booster is handed to the recovery queue.</summary>
        public event EventHandler<BoosterLandingStartedEventArgs> OnBoosterLandingStarted;

        /// <summary>Raised after recovery or RUD salvage has settled cash and science.</summary>
        public event EventHandler<BoosterRecoveredEventArgs> OnBoosterRecovered;

        /// <summary>Raised when a completed booster cannot enter the full recovery queue.</summary>
        public event EventHandler<BoosterRecoveryOverflowedEventArgs> OnBoosterRecoveryOverflowed;

        /// <summary>Raised when diagnosis changes, including enablement of a new facility.</summary>
        public event EventHandler<BottleneckChangedEventArgs> OnBottleneckChanged;

        /// <summary>Raised after a module level and its cash cost have been committed.</summary>
        public event EventHandler<RocketModuleUpgradedEventArgs> OnRocketModuleUpgraded;

        /// <summary>Raised after the active production generation changes.</summary>
        public event EventHandler<ActiveRocketTierChangedEventArgs> OnActiveRocketTierChanged;

        /// <summary>Raised after a milestone reward and its gated recovery feature are committed.</summary>
        public event EventHandler<MilestoneUnlockedEventArgs> OnMilestoneUnlocked;
        /// <summary>Raised once for every crewed mission whose cabin survived via LAS.</summary>
        public event EventHandler<CrewEscapeTriggeredEventArgs> OnCrewEscapeTriggered;
        /// <summary>Raised after a crewed mission's final revenue stage has committed.</summary>
        public event EventHandler<CrewedMissionCompletedEventArgs> OnCrewedMissionCompleted;
        /// <summary>Raised after a cash + research purchase commits.</summary>
        public event Action<CrewedModuleKind> OnCrewedModulePurchased;

        /// <summary>Raised after committed progression changes and before the next autosave.</summary>
        public event Action OnPersistentStateChanged;

        public int RecoveryCharges { get { return _recoveryCharges; } }
        public int RecoveryMaximumCharges { get { return _rules.PrecisionRecovery.Charge.MaximumCharges; } }
        public int RecoveryLaunchesPerCharge { get { return _rules.PrecisionRecovery.Charge.LaunchesPerCharge; } }
        public int RecoveryLaunchProgress { get { return _recoveryLaunchProgress; } }
        public int RecoveryLaunchesToNextCharge { get { return Math.Max(0, RecoveryLaunchesPerCharge - _recoveryLaunchProgress); } }
        public int RecoveryComboCount { get { return _recoveryComboCount; } }
        public bool CanBeginRecovery { get { return _openRecoveryAttemptId == 0L && Recovery.IsUnlocked && _recoveryCharges > 0; } }

        /// <summary>Begins a recovery attempt and consumes exactly one stored energy cell.</summary>
        public long BeginRecoveryAttempt()
        {
            if (_openRecoveryAttemptId != 0L)
            {
                throw new InvalidOperationException("A precision recovery attempt is already open.");
            }
            if (!Recovery.IsUnlocked)
            {
                throw new InvalidOperationException("The recovery facility is locked.");
            }
            if (_recoveryCharges <= 0)
            {
                throw new InvalidOperationException("No precision recovery charge is stored.");
            }
            _recoveryCharges--;
            _pendingRecoveryBonusOffer = null;
            _openRecoveryAttemptId = ++_nextRecoveryAttemptSequence;
            NotifyPersistentStateChanged();
            return _openRecoveryAttemptId;
        }

        /// <summary>
        /// Grades measured touchdown telemetry and posts one idempotent ledger entry.
        /// Replaying an attempt id returns the original receipt, including after RUD.
        /// </summary>
        public RecoverySettlement CommitRecovery(long attemptId, double lateralOffsetMeters,
            double touchdownSpeedMps, RecoveryFailureReason failureReason = RecoveryFailureReason.None)
        {
            RecoverySettlement existing;
            if (_recoverySettlements.TryGetValue(attemptId, out existing))
            {
                if (existing == null) { throw new InvalidOperationException("The precision recovery settlement is already being committed."); }
                return existing;
            }
            if (attemptId == 0L || attemptId != _openRecoveryAttemptId)
            {
                throw new InvalidOperationException("The precision recovery attempt is not open.");
            }
            RecoveryGradingRules gradeRules = _rules.PrecisionRecovery.Grading;
            RecoveryRewardRules rewardRules = _rules.PrecisionRecovery.Rewards;
            double recoveryTolerance = _roster != null ? _roster.FlightRecoveryToleranceMultiplier : 1.0;
            double recoveryRewardMultiplier = _roster != null ? _roster.FlightRecoveryRewardMultiplier : 1.0;
            double sOffsetLimit = gradeRules.GradeSMaxOffsetMetersFor(AvionicsLevel) * recoveryTolerance;
            double sSpeedLimit = gradeRules.GradeSMaxSpeedMpsFor(AvionicsLevel) * recoveryTolerance;
            double aOffsetLimit = gradeRules.GradeAMaxOffsetMetersFor(AvionicsLevel) * recoveryTolerance;
            double aSpeedLimit = gradeRules.GradeAMaxSpeedMpsFor(AvionicsLevel) * recoveryTolerance;
            if (double.IsNaN(lateralOffsetMeters) || double.IsInfinity(lateralOffsetMeters) || lateralOffsetMeters < 0.0)
            {
                throw new ArgumentOutOfRangeException(nameof(lateralOffsetMeters), "Landing offset must be finite and non-negative.");
            }
            if (double.IsNaN(touchdownSpeedMps) || double.IsInfinity(touchdownSpeedMps) || touchdownSpeedMps < 0.0)
            {
                throw new ArgumentOutOfRangeException(nameof(touchdownSpeedMps), "Touchdown speed must be finite and non-negative.");
            }
            RecoveryFailureReason reason = failureReason;
            RecoveryGrade grade;
            if (reason == RecoveryFailureReason.None && lateralOffsetMeters > _rules.PrecisionRecovery.Descent.SplashdownOffsetMeters * recoveryTolerance)
            {
                reason = RecoveryFailureReason.Splashdown;
            }
            if (reason == RecoveryFailureReason.None && touchdownSpeedMps > aSpeedLimit)
            {
                reason = RecoveryFailureReason.Overspeed;
            }
            if (reason != RecoveryFailureReason.None) { grade = RecoveryGrade.Rud; }
            else if (lateralOffsetMeters <= sOffsetLimit && touchdownSpeedMps <= sSpeedLimit) { grade = RecoveryGrade.S; }
            else if (lateralOffsetMeters <= aOffsetLimit && touchdownSpeedMps <= aSpeedLimit) { grade = RecoveryGrade.A; }
            else { grade = RecoveryGrade.Rud; }

            int nextCombo = grade == RecoveryGrade.S ? _recoveryComboCount + 1 : 0;
            double comboBonus = grade == RecoveryGrade.S
                ? Math.Min(rewardRules.MaximumComboBonus, rewardRules.ComboStepBonus * Math.Max(0, nextCombo - 1)) : 0.0;
            double cashMultiplier = grade == RecoveryGrade.S ? rewardRules.GradeSCashMultiplier + comboBonus
                : (grade == RecoveryGrade.A ? rewardRules.GradeACashMultiplier : rewardRules.RudCashMultiplier);
            double science = grade == RecoveryGrade.S ? rewardRules.GradeSScience
                : (grade == RecoveryGrade.A ? rewardRules.GradeAScience : rewardRules.RudScience);
            BigDouble baseValue = EstimateOfflineLaunchValue() * BigDouble.FromDouble(Recovery.ReuseCashRatio);
            BigDouble reward = baseValue * BigDouble.FromDouble(cashMultiplier);
            if (recoveryRewardMultiplier != 1.0)
            {
                reward = reward * BigDouble.FromDouble(recoveryRewardMultiplier);
                science = science * recoveryRewardMultiplier;
            }
            if (!baseValue.IsFinite || baseValue.Sign < 0 || !reward.IsFinite || reward.Sign < 0
                || double.IsNaN(science) || double.IsInfinity(science) || science < 0.0)
            {
                throw new InvalidOperationException("Precision recovery settlement produced an invalid reward.");
            }
            // Reserve before any observable mutation so re-entrant commits cannot consume the same id twice.
            _recoverySettlements.Add(attemptId, null);
            _openRecoveryAttemptId = 0L;
            _recoveryComboCount = nextCombo;
            BigDouble creditedReward = _economy.IncomeCash(reward);
            _economy.CreditAlreadyAdjusted(creditedReward);
            double creditedScience = _economy.ScienceRewardValue(science);
            _economy.CreditAlreadyAdjustedScience(creditedScience);
            RecoverySettlement result = new RecoverySettlement(attemptId, lateralOffsetMeters, touchdownSpeedMps,
                grade, reason, baseValue, nextCombo, comboBonus, cashMultiplier, creditedReward, creditedScience, gradeRules.ToleranceForAvionics(AvionicsLevel) * recoveryTolerance);
            _recoverySettlements[attemptId] = result;
            _pendingRecoveryBonusOffer = result;
            NotifyPersistentStateChanged();
            return result;
        }

        /// <summary>Raised only after a pending offline offer is actually credited.</summary>
        public event EventHandler<OfflineEarningsClaimedEventArgs> OnOfflineEarningsClaimed;

        public OfflineEarningsOffer PendingOfflineOffer { get { return _pendingOfflineOffer; } }

        /// <summary>Remaining base-wide overclock time in real seconds; zero means inactive.</summary>
        public double OverclockRemainingSec { get { return _overclockRemainingSec; } }
        public bool IsOverclockActive { get { return _overclockRemainingSec > 0.0; } }
        public double OverclockDurationSec { get { return _rules.Monetization.Overclock.DurationSec; } }
        public double OverclockStackCapSec { get { return _rules.Monetization.Overclock.StackCapSec; } }
        /// <summary>Real-time multiplier applied to VAB, launch pad and recovery cycles right now.</summary>
        public double OverclockSpeedMultiplier
        {
            get { return _overclockRemainingSec > 0.0 ? _rules.Monetization.Overclock.SpeedMultiplier : 1.0; }
        }

        /// <summary>Adds one voluntary rewarded overclock grant, capped at the configured stack ceiling.</summary>
        public bool ActivateOverclockReward()
        {
            double cap = _rules.Monetization.Overclock.StackCapSec;
            if (_overclockRemainingSec >= cap) { return false; }
            double next = _overclockRemainingSec + _rules.Monetization.Overclock.DurationSec;
            _overclockRemainingSec = Math.Min(cap, next);
            NotifyPersistentStateChanged();
            return true;
        }

        public bool HasPendingFlightBonusOffer { get { return _pendingManualFlightBonusOffer != null || _pendingRecoveryBonusOffer != null; } }
        public ManualFlightSettlement PendingManualFlightBonusOffer { get { return _pendingManualFlightBonusOffer; } }
        public RecoverySettlement PendingRecoveryBonusOffer { get { return _pendingRecoveryBonusOffer; } }
        public long BonusedFlightCount { get { return _bonusedManualFlightCount + _bonusedRecoveryCount; } }
        public BigDouble LastFlightBonusCash { get { return _lastFlightBonusCash; } }
        public FlightRewardBonusReceipt LastFlightBonusReceipt { get; private set; }
        public double LastFlightBonusScience { get { return _lastFlightBonusScience; } }

        /// <summary>Builds the voluntary share payload for the current altitude record, tier and latest milestone.</summary>
        public ShareRecordData CreateShareRecord()
        {
            int tier = _activeRocket != null ? _activeRocket.Tier : 1;
            string milestoneId = "";
            if (Milestones != null && Milestones.UnlockedMilestoneIds != null && Milestones.UnlockedMilestoneIds.Count > 0)
            {
                milestoneId = Milestones.UnlockedMilestoneIds[Milestones.UnlockedMilestoneIds.Count - 1] ?? "";
            }
            return ShareRecordFormatter.Create(MaxAltitudeReachedKm, tier, milestoneId, _rules.Monetization);
        }

        /// <summary>Clears any pending voluntary 2x offer when a flight settles its return to base.</summary>
        public void ClearFlightRewardOffer()
        {
            _pendingManualFlightBonusOffer = null;
            _pendingRecoveryBonusOffer = null;
        }

        /// <summary>
        /// Grants the single voluntary 2x bonus for a manual-flight receipt. The base payout was
        /// already credited by CommitManualFlight; only the difference is credited here, at most once.
        /// </summary>
        public bool TryClaimManualFlightBonus(long attemptId, out FlightRewardBonusReceipt receipt)
        {
            receipt = null;
            ManualFlightSettlement offer = _pendingManualFlightBonusOffer;
            if (offer == null || offer.AttemptId != attemptId || _lastBonusedManualAttemptId == attemptId) { return false; }
            double multiplier = _rules.Monetization.FlightRewardBonusMultiplier;
            BigDouble bonusCash = offer.CashReward * BigDouble.FromDouble(multiplier - 1.0);
            double bonusScience = offer.ScienceReward * (multiplier - 1.0);
            if (!bonusCash.IsFinite || bonusCash.Sign < 0 || double.IsNaN(bonusScience) || double.IsInfinity(bonusScience) || bonusScience < 0.0)
            { throw new InvalidOperationException("Flight bonus settlement produced an invalid reward."); }
            double creditedScience = offer.ScienceReward * (multiplier - 1.0);
            _economy.CreditAlreadyAdjusted(bonusCash);
            _economy.CreditAlreadyAdjustedScience(creditedScience);
            _pendingManualFlightBonusOffer = null;
            _lastBonusedManualAttemptId = attemptId;
            _bonusedManualFlightCount++;
            _lastFlightBonusCash = bonusCash;
            _lastFlightBonusScience = creditedScience;
            receipt = new FlightRewardBonusReceipt(attemptId, false, multiplier, bonusCash, creditedScience,
                _economy.Cash, _economy.Science);
            LastFlightBonusReceipt = receipt;
            NotifyPersistentStateChanged();
            return true;
        }

        /// <summary>Grants the single voluntary 2x bonus for a precision-recovery receipt, at most once.</summary>
        public bool TryClaimRecoveryBonus(long attemptId, out FlightRewardBonusReceipt receipt)
        {
            receipt = null;
            RecoverySettlement offer = _pendingRecoveryBonusOffer;
            if (offer == null || offer.AttemptId != attemptId || _lastBonusedRecoveryAttemptId == attemptId) { return false; }
            double multiplier = _rules.Monetization.FlightRewardBonusMultiplier;
            BigDouble bonusCash = offer.CashReward * BigDouble.FromDouble(multiplier - 1.0);
            double bonusScience = offer.ScienceReward * (multiplier - 1.0);
            if (!bonusCash.IsFinite || bonusCash.Sign < 0 || double.IsNaN(bonusScience) || double.IsInfinity(bonusScience) || bonusScience < 0.0)
            { throw new InvalidOperationException("Recovery bonus settlement produced an invalid reward."); }
            double creditedScience = offer.ScienceReward * (multiplier - 1.0);
            _economy.CreditAlreadyAdjusted(bonusCash);
            _economy.CreditAlreadyAdjustedScience(creditedScience);
            _pendingRecoveryBonusOffer = null;
            _lastBonusedRecoveryAttemptId = attemptId;
            _bonusedRecoveryCount++;
            _lastFlightBonusCash = bonusCash;
            _lastFlightBonusScience = creditedScience;
            receipt = new FlightRewardBonusReceipt(attemptId, true, multiplier, bonusCash, creditedScience,
                _economy.Cash, _economy.Science);
            LastFlightBonusReceipt = receipt;
            NotifyPersistentStateChanged();
            return true;
        }

        /// <summary>Reserves the only open manual-flight attempt id. Settlement is a separate one-way commit.</summary>
        public long BeginManualFlightAttempt()
        {
            if (_openManualFlightAttemptId != 0L)
            {
                throw new InvalidOperationException("A manual flight attempt is already open.");
            }
            _pendingManualFlightBonusOffer = null;
            _openManualFlightAttemptId = ++_nextManualFlightAttemptSequence;
            return _openManualFlightAttemptId;
        }

        /// <summary>
        /// Single ledger commit for an ascent. Cash, research, altitude progression
        /// and the persistent dirty notification happen atomically here. Replaying
        /// the same attempt id returns the original receipt without crediting again.
        /// </summary>
        public ManualFlightSettlement CommitManualFlight(long attemptId, double mIgnition, double mMaxQ,
            double mStaging, double hManualKm, bool overheated = false)
        {
            ManualFlightSettlement existing;
            if (_manualFlightSettlements.TryGetValue(attemptId, out existing))
            {
                if (existing == null) { throw new InvalidOperationException("The manual flight settlement is already being committed."); }
                return existing;
            }
            if (attemptId == 0L || attemptId != _openManualFlightAttemptId)
            {
                throw new InvalidOperationException("The manual flight attempt is not open.");
            }
            RequireFlightCoefficient(mIgnition, nameof(mIgnition));
            RequireFlightCoefficient(mMaxQ, nameof(mMaxQ));
            RequireFlightCoefficient(mStaging, nameof(mStaging));
            if (double.IsNaN(hManualKm) || double.IsInfinity(hManualKm) || hManualKm < 0.0)
            {
                throw new ArgumentOutOfRangeException(nameof(hManualKm), "Manual altitude must be finite and non-negative.");
            }

            ManualFlightRules rules = _rules.ManualFlight;
            ManualFlightSettlementRules settle = rules.Settlement;
            double factor = settle.BaseHeightFactor + settle.IgnitionHeightWeight * mIgnition
                + settle.MaxQHeightWeight * mMaxQ + settle.StagingHeightWeight * mStaging;
            factor = Math.Max(settle.MinimumHeightFactor, Math.Min(settle.MaximumHeightFactor, factor));
            double hMaxKm = EvaluateActiveRocketPerformance().TheoreticalMaxHeightKm;
            double expectedAltitudeKm = hMaxKm * factor;
            double toleranceKm = Math.Max(1.0, expectedAltitudeKm) * 1e-9;
            if (Math.Abs(expectedAltitudeKm - hManualKm) > toleranceKm)
            {
                throw new ArgumentException("Manual altitude does not match the configured ascent formula.", nameof(hManualKm));
            }

            double qualityRange = settle.MaximumHeightFactor - settle.MinimumHeightFactor;
            double quality = qualityRange > 0.0 ? (factor - settle.MinimumHeightFactor) / qualityRange : 1.0;
            quality = Math.Max(0.0, Math.Min(1.0, quality));
            ManualFlightGrade grade = factor >= settle.GradeSThreshold ? ManualFlightGrade.S
                : (factor >= settle.GradeAThreshold ? ManualFlightGrade.A : ManualFlightGrade.B);
            double cashMultiplier = settle.CashMultiplierMin + (settle.CashMultiplierMax - settle.CashMultiplierMin) * quality;
            double science = settle.ScienceMin + (settle.ScienceMax - settle.ScienceMin) * quality;
            BigDouble cashReward = EstimateOfflineLaunchValue() * BigDouble.FromDouble(cashMultiplier);
            if (_roster != null && _roster.FlightManualRewardMultiplier != 1.0)
            {
                double flightReward = _roster.FlightManualRewardMultiplier;
                cashReward = cashReward * BigDouble.FromDouble(flightReward);
                science = science * flightReward;
            }
            if (!cashReward.IsFinite || cashReward.Sign < 0 || double.IsNaN(science) || double.IsInfinity(science) || science < 0.0)
            {
                throw new InvalidOperationException("Manual flight settlement produced an invalid reward.");
            }

            // Reserve the id before publishing any event so a re-entrant caller cannot pay twice.
            _manualFlightSettlements.Add(attemptId, null);
            _openManualFlightAttemptId = 0L;
            int unlockedBefore = Milestones != null ? Milestones.UnlockedCount : 0;
            BigDouble creditedCash = _economy.IncomeCash(cashReward);
            _economy.CreditAlreadyAdjusted(creditedCash);
            double creditedScience = _economy.ScienceRewardValue(science);
            _economy.CreditAlreadyAdjustedScience(creditedScience);
            if (Milestones != null)
            {
                Milestones.ReportAltitude(hManualKm, _elapsedSec);
            }
            int unlockedAfter = Milestones != null ? Milestones.UnlockedCount : 0;
            string[] newlyUnlocked = unlockedAfter > unlockedBefore ? new string[unlockedAfter - unlockedBefore] : EmptyMilestoneIds;
            for (int i = 0; i < newlyUnlocked.Length; i++)
            {
                newlyUnlocked[i] = Milestones.UnlockedMilestoneIds[unlockedBefore + i];
            }
            ManualFlightSettlement result = new ManualFlightSettlement(attemptId, mIgnition, mMaxQ, mStaging,
                factor, hMaxKm, hManualKm, grade, creditedCash, creditedScience, newlyUnlocked.Length,
                newlyUnlocked, overheated);
            _manualFlightSettlements[attemptId] = result;
            _pendingManualFlightBonusOffer = result;
            if (!overheated && hManualKm + 1e-9 >= _rules.OrbitalStation.OrbitalDeliveryAltitudeKm) { RegisterStationDelivery(); }
            if (_contracts != null)
            {
                int progressed;
                _contracts.AdvanceLaunchForTier(_activeRocket.Tier, PayloadCapacityTons(_activeRocket.Tier),
                    ContractProgressSource.ManualFlight, out progressed);
            }
            NotifyPersistentStateChanged();
            return result;
        }

        private static void RequireFlightCoefficient(double value, string parameterName)
        {
            if (double.IsNaN(value) || double.IsInfinity(value) || value < 0.0 || value > 1.0)
            {
                throw new ArgumentOutOfRangeException(parameterName, "Flight coefficient must be within [0, 1].");
            }
        }

        public void SelectRocket(int tier)
        {
            RocketConfig selected = null;
            for (int i = 0; i < _rockets.Tiers.Count; i++)
            {
                if (_rockets.Tiers[i].Tier == tier)
                {
                    selected = _rockets.Tiers[i];
                    break;
                }
            }

            if (selected == null)
            {
                throw new ArgumentOutOfRangeException(nameof(tier), "Unknown rocket tier " + tier + ".");
            }

            RocketConfig previous = _activeRocket;
            _suspendDiagnostics = true;
            try
            {
                _activeRocket = selected;
                Vab.SelectRocket(selected);
                Launch.SelectRocket(selected);
            }
            finally
            {
                _suspendDiagnostics = false;
            }

            RefreshBottleneck();
            if (!ReferenceEquals(previous, _activeRocket))
            {
                EventHandler<ActiveRocketTierChangedEventArgs> changed = OnActiveRocketTierChanged;
                if (changed != null)
                {
                    changed(this, new ActiveRocketTierChangedEventArgs(previous, _activeRocket,
                        EvaluateActiveRocketPerformance(), _elapsedSec));
                }
                NotifyPersistentStateChanged();
            }
        }

        /// <summary>Selects an unlocked production generation in the evolvable Tier 1–4 range.</summary>
        public bool TrySelectRocket(int tier)
        {
            if (!IsRocketGenerationUnlocked(tier)) { return false; }
            if (_activeRocket.Tier == tier) { return true; }
            SelectRocket(tier);
            return true;
        }

        public bool IsRocketGenerationUnlocked(int tier)
        {
            RocketConfig candidate = null;
            for (int i = 0; i < _rockets.Tiers.Count; i++)
            {
                if (_rockets.Tiers[i].Tier == tier) { candidate = _rockets.Tiers[i]; break; }
            }
            if (candidate == null || tier < 1 || tier > 4) { return false; }
            return tier == 1
                || ((_starport.IsLegacySandbox || _starport.IsBuilt(StarportFacilityKind.Assembly))
                    && Milestones != null && Milestones.IsUnlocked(candidate.UnlockMilestoneId));
        }

        /// <summary>The propellant tower opens the deep-module bay; the legacy sandbox keeps its historical fixture behaviour.</summary>
        public bool IsRocketModuleUnlocked(RocketModuleKind module)
        {
            return (_starport.IsLegacySandbox || _starport.IsBuilt(StarportFacilityKind.Propellant))
                && module >= RocketModuleKind.Engine && module <= RocketModuleKind.Avionics;
        }

        public double RocketModuleLevel(RocketModuleKind module)
        {
            switch (module)
            {
                case RocketModuleKind.Engine: return EngineLevel;
                case RocketModuleKind.Tank: return TankLevel;
                case RocketModuleKind.Fairing: return FairingLevel;
                case RocketModuleKind.Aerodynamics: return AerodynamicsLevel;
                case RocketModuleKind.Avionics: return AvionicsLevel;
                default: throw new ArgumentOutOfRangeException(nameof(module));
            }
        }

        private double InitialModuleLevel(RocketModuleKind module)
        {
            switch (module)
            {
                case RocketModuleKind.Engine: return _rules.InitialEngineLevel;
                case RocketModuleKind.Tank: return _rules.InitialTankLevel;
                case RocketModuleKind.Fairing: return _rules.InitialFairingLevel;
                case RocketModuleKind.Aerodynamics: return _rules.InitialAerodynamicsLevel;
                case RocketModuleKind.Avionics: return _rules.InitialAvionicsLevel;
                default: throw new ArgumentOutOfRangeException(nameof(module));
            }
        }

        public BigDouble RocketModuleUpgradeCost(RocketModuleKind module)
        {
            return _economy.CostCash(NominalRocketModuleUpgradeCost(module));
        }

        private BigDouble NominalRocketModuleUpgradeCost(RocketModuleKind module)
        {
            RocketModuleUpgradeConfig config = _rules.RocketModules.For(module);
            double completed = Math.Max(0.0, Math.Floor(RocketModuleLevel(module) - InitialModuleLevel(module)));
            return BigDouble.FromLong(config.BaseUpgradeCost) * BigDouble.FromDouble(config.CostGrowthRate).Pow(completed);
        }

        public bool RocketModuleAtMaxLevel(RocketModuleKind module)
        {
            return RocketModuleLevel(module) >= _rules.RocketModules.For(module).MaxLevel;
        }

        /// <summary>Atomically debits the next level; a failed purchase changes neither cash nor stats.</summary>
        public bool TryUpgradeRocketModule(RocketModuleKind module)
        {
            RocketModuleUpgradeConfig config = _rules.RocketModules.For(module);
            double previous = RocketModuleLevel(module);
            if (previous >= config.MaxLevel || !IsRocketModuleUnlocked(module)) { return false; }
            BigDouble nominalCost = NominalRocketModuleUpgradeCost(module);
            BigDouble cost = _economy.CostCash(nominalCost);
            if (!_economy.TryDebit(nominalCost)) { return false; }
            double next = previous + 1.0;
            switch (module)
            {
                case RocketModuleKind.Engine: EngineLevel = next; break;
                case RocketModuleKind.Tank: TankLevel = next; break;
                case RocketModuleKind.Fairing: FairingLevel = next; break;
                case RocketModuleKind.Aerodynamics: AerodynamicsLevel = next; break;
                case RocketModuleKind.Avionics: AvionicsLevel = next; break;
                default: throw new ArgumentOutOfRangeException(nameof(module));
            }

            RocketPerformanceResult performance = EvaluateActiveRocketPerformance();
            EventHandler<RocketModuleUpgradedEventArgs> changed = OnRocketModuleUpgraded;
            if (changed != null)
            {
                changed(this, new RocketModuleUpgradedEventArgs(module, previous, next, cost,
                    _economy.Cash, performance, _elapsedSec));
            }
            NotifyPersistentStateChanged();
            return true;
        }

        public bool UnlockRecovery()
        {
            return Recovery.Unlock();
        }

        /// <summary>Recruits one officer with a single cash debit; human rating and milestones are checked live.</summary>
        public AstronautActionResult TryRecruitAstronaut(string AstronautId)
        {
            AstronautRecord record = _roster != null ? _roster.Find(AstronautId) : null;
            if (record == null) { return AstronautActionResult.UnknownAstronaut; }
            if (record.IsRecruited) { return AstronautActionResult.AlreadyRecruited; }
            if (Milestones == null || !Milestones.IsUnlocked(record.Config.UnlockMilestoneId))
            { return AstronautActionResult.Locked; }
            if (record.Config.RequiresHumanRating && (!HasCrewPod || !HasEscapeTower || !IsCrewedActiveRocketCertified))
            { return AstronautActionResult.HumanRatingRequired; }
            if (!_economy.TryDebit(record.Config.RecruitCostFunds)) { return AstronautActionResult.InsufficientCash; }
            _roster.Recruit(record);
            SyncWorkforce();
            NotifyPersistentStateChanged();
            RaiseAstronautChanged(record.Id, AstronautActionResult.Success);
            return AstronautActionResult.Success;
        }

        /// <summary>Trains a recruited officer by one level, atomically charging both ledgers.</summary>
        public AstronautActionResult TryTrainAstronaut(string AstronautId)
        {
            AstronautRecord record = _roster != null ? _roster.Find(AstronautId) : null;
            if (record == null) { return AstronautActionResult.UnknownAstronaut; }
            if (!record.IsRecruited) { return AstronautActionResult.NotRecruited; }
            if (record.Level >= record.MaxLevel) { return AstronautActionResult.MaxLevel; }
            BigDouble cashCost = record.TrainingFundsCost;
            double scienceCost = record.TrainingScienceCost;
            if (!_economy.CanAffordCash(cashCost)) { return AstronautActionResult.InsufficientCash; }
            if (!_economy.CanAffordScience(scienceCost)) { return AstronautActionResult.InsufficientScience; }
            if (!_economy.TryDebit(cashCost) || !_economy.TryDebitScience(scienceCost))
            { throw new InvalidOperationException("Astronaut training debit failed after preflight checks."); }
            _roster.Train(record);
            SyncWorkforce();
            NotifyPersistentStateChanged();
            RaiseAstronautChanged(record.Id, AstronautActionResult.Success);
            return AstronautActionResult.Success;
        }

        /// <summary>Assigns or recalls one recruited officer. Three active slots may be filled at once.</summary>
        public AstronautActionResult TryAssignAstronaut(string AstronautId, bool assigned)
        {
            AstronautRecord record = _roster != null ? _roster.Find(AstronautId) : null;
            if (record == null) { return AstronautActionResult.UnknownAstronaut; }
            if (!record.IsRecruited) { return AstronautActionResult.NotRecruited; }
            if (assigned && record.IsStationed) { return AstronautActionResult.AlreadyStationed; }
            if (record.IsAssigned == assigned) { return assigned ? AstronautActionResult.AlreadyAssigned : AstronautActionResult.NotAssigned; }
            if (assigned && _roster.AssignedCount >= _roster.MaxAssignedSlots) { return AstronautActionResult.AssignmentSlotsFull; }
            _roster.Assign(record, assigned);
            SyncWorkforce();
            NotifyPersistentStateChanged();
            RaiseAstronautChanged(record.Id, AstronautActionResult.Success);
            return AstronautActionResult.Success;
        }

        /// <summary>Starts one station module after an atomic cash and research preflight.</summary>
        public StationModuleActionResult TryStartStationModule(OrbitalStationModuleKind kind)
        {
            StationModuleActionResult eligibility = _station.ValidateStart(kind);
            if (eligibility != StationModuleActionResult.Success) { return eligibility; }
            OrbitalStationModuleConfig config = _station.Module(kind).Config;
            if (!_economy.CanAffordCash(config.CashCost)) { return StationModuleActionResult.InsufficientCash; }
            if (!_economy.CanAffordScience(config.ScienceCost)) { return StationModuleActionResult.InsufficientScience; }
            if (!_economy.TryDebit(config.CashCost) || !_economy.TryDebitScience(config.ScienceCost))
            { throw new InvalidOperationException("Station module debit failed after preflight checks."); }
            _station.BeginConstruction(kind);
            NotifyPersistentStateChanged();
            return StationModuleActionResult.Success;
        }

        /// <summary>Posts or recalls an officer for station duty; ground posts and berths are exclusive.</summary>
        public AstronautActionResult TryStationAstronaut(string astronautId, bool stationed)
        {
            AstronautRecord record = _roster != null ? _roster.Find(astronautId) : null;
            if (record == null) { return AstronautActionResult.UnknownAstronaut; }
            if (!record.IsRecruited) { return AstronautActionResult.NotRecruited; }
            if (!stationed)
            {
                if (!record.IsStationed) { return AstronautActionResult.NotStationed; }
                _roster.Station(record, false);
                NotifyPersistentStateChanged();
                RaiseAstronautChanged(record.Id, AstronautActionResult.Success);
                return AstronautActionResult.Success;
            }
            if (record.IsStationed) { return AstronautActionResult.AlreadyStationed; }
            if (!_station.Module(OrbitalStationModuleKind.CoreModule).IsOperational) { return AstronautActionResult.StationLocked; }
            if (record.IsAssigned) { return AstronautActionResult.AlreadyAssigned; }
            if (_roster.StationedCount >= _station.StationedCapacity) { return AstronautActionResult.StationSlotsFull; }
            _roster.Station(record, true);
            NotifyPersistentStateChanged();
            RaiseAstronautChanged(record.Id, AstronautActionResult.Success);
            return AstronautActionResult.Success;
        }

        /// <summary>Claims one completed offer exactly once and credits funds, reputation and science together.</summary>
        public ContractClaimFailure TryClaimContract(long offerId, out ContractClaimReceipt receipt)
        {
            receipt = null;
            if (_contracts == null) { return ContractClaimFailure.LedgerUnavailable; }
            ActiveContract claimed;
            ContractClaimFailure failure = _contracts.TakeClaimable(offerId, out claimed);
            if (failure != ContractClaimFailure.None) { return failure; }
            BigDouble funds = claimed.Config.RewardFunds;
            double reputation = claimed.Config.RewardReputation;
            double science = claimed.Config.RewardScience;
            if (!funds.IsFinite || funds.Sign < 0 || double.IsNaN(reputation) || double.IsInfinity(reputation) || reputation < 0.0
                || double.IsNaN(science) || double.IsInfinity(science) || science < 0.0)
            { throw new InvalidOperationException("Contract reward is invalid."); }
            BigDouble creditedFunds = _economy.IncomeCash(funds);
            double creditedReputation = _economy.IncomeValue(reputation);
            _economy.CreditAlreadyAdjusted(creditedFunds);
            double creditedScience = _economy.ScienceRewardValue(science);
            _economy.CreditAlreadyAdjustedScience(creditedScience);
            _crewedReputation += creditedReputation;
            receipt = new ContractClaimReceipt(claimed.OfferIdText, claimed.Config.Id, creditedFunds, creditedReputation, creditedScience);
            NotifyPersistentStateChanged();
            Action<ContractClaimReceipt> handler = OnContractClaimed;
            if (handler != null) { handler(receipt); }
            return ContractClaimFailure.None;
        }

        /// <summary>Applies a rewarded-ad refresh only after the platform reports a completed view.</summary>
        public bool TryRefreshContractsWithAd()
        {
            if (_contracts == null || !_contracts.CanRefreshWithAd) { return false; }
            return _contracts.RefreshUnfinishedWithAd();
        }

        public bool CanOfferContract(ContractConfig contract)
        {
            if (contract == null || _contracts == null) { return false; }
            if (contract.IntroductoryOffer && !_offersIntroductoryContracts) { return false; }
            bool milestoneReady = contract.IntroductoryOffer || (Milestones != null && Milestones.IsUnlocked(contract.UnlockMilestoneId));
            if (!milestoneReady || !IsRocketGenerationUnlocked(contract.RequiredRocketTier)) { return false; }
            if (PayloadCapacityTons(contract.RequiredRocketTier) + 1e-9 < contract.RequiredPayloadTons) { return false; }
            if ((contract.RequiresCrew || contract.RequiresHumanRating) && !IsCrewedActiveRocketCertified) { return false; }
            return true;
        }

        public double PayloadCapacityTons(int rocketTier)
        {
            double[] capacities = _rules.ContractBoard.PayloadCapacityTonsByTier;
            return rocketTier >= 0 && rocketTier < capacities.Length ? capacities[rocketTier] : 0.0;
        }

        private void SyncWorkforce()
        {
            double speed = _roster != null ? _roster.EngineerCycleSpeedMultiplier : 1.0;
            Vab.SetWorkforceSpeedMultiplier(speed);
            Launch.SetWorkforceSpeedMultiplier(speed);
            Recovery.SetWorkforceSpeedMultiplier(speed);
            _economy.SetScienceRewardMultiplier(_roster != null ? _roster.ScienceRewardMultiplier : 1.0);
        }

        private void RaiseAstronautChanged(string id, AstronautActionResult result)
        {
            Action<string, AstronautActionResult> handler = OnAstronautChanged;
            if (handler != null) { handler(id, result); }
        }

        /// <summary>Applies a permanently multiplying milestone and any gated feature.</summary>
        public bool UnlockMilestone(string milestoneId)
        {
            if (Milestones == null) { throw new InvalidOperationException("No milestone table was supplied."); }
            return Milestones.UnlockExplicit(milestoneId, _elapsedSec);
        }

        /// <summary>
        /// Reports the highest altitude reached by a flight. Every newly crossed
        /// milestone is settled in ascending order and raises OnMilestoneUnlocked.
        /// </summary>
        public bool ReportAltitude(double altitudeKm)
        {
            if (Milestones == null) { throw new InvalidOperationException("No milestone table was supplied."); }
            return Milestones.ReportAltitude(altitudeKm, _elapsedSec);
        }

        /// <summary>
        /// Adds an absence to the unpaid offer. Away time is bounded by the configured
        /// cap; reloading and reporting the same absence cannot mint a second offer.
        /// </summary>
        public OfflineEarningsOffer AccrueOfflineEarnings(double awaySeconds)
        {
            OfflineEarningsConfig config = _rules.OfflineEarnings;
            double available = _pendingOfflineOffer == null ? config.MaximumOfflineSec
                : config.MaximumOfflineSec - _pendingOfflineOffer.AccruedSeconds;
            if (available <= 0.0 || double.IsNaN(awaySeconds) || double.IsInfinity(awaySeconds) || awaySeconds <= 0.0)
            {
                return _pendingOfflineOffer;
            }
            double requested = Math.Min(awaySeconds, available);
            OfflineEarningsQuote quote = OfflineEarningsCalculator.Calculate(this, requested);
            if (!quote.IsEligible) { return _pendingOfflineOffer; }
            if (_pendingOfflineOffer == null)
            {
                string id = "offline-" + _nextOfflineOfferSequence.ToString(CultureInfo.InvariantCulture);
                _nextOfflineOfferSequence++;
                _pendingOfflineOffer = new OfflineEarningsOffer(id, quote.AccruedSeconds, quote.BaseCash, config.RewardedMultiplier,
                    quote.BaseScience, quote.BaseReputation);
            }
            else
            {
                BigDouble merged = _pendingOfflineOffer.BaseCash + quote.BaseCash;
                double mergedScience = _pendingOfflineOffer.BaseScience + quote.BaseScience;
                double mergedReputation = _pendingOfflineOffer.BaseReputation + quote.BaseReputation;
                if (!merged.IsFinite || double.IsNaN(mergedScience) || double.IsInfinity(mergedScience)
                    || double.IsNaN(mergedReputation) || double.IsInfinity(mergedReputation))
                { throw new OverflowException("Merging offline earnings produced a non-finite amount."); }
                _pendingOfflineOffer = new OfflineEarningsOffer(_pendingOfflineOffer.OfferId,
                    _pendingOfflineOffer.AccruedSeconds + quote.AccruedSeconds, merged, _pendingOfflineOffer.RewardedMultiplier,
                    mergedScience, mergedReputation);
            }
            NotifyPersistentStateChanged();
            return _pendingOfflineOffer;
        }

        /// <summary>Credits exactly once for the current offer; ad completion is a caller-supplied boolean.</summary>
        public bool TryClaimOfflineEarnings(string offerId, bool rewarded, out OfflineEarningsSettlement settlement)
        {
            settlement = default(OfflineEarningsSettlement);
            OfflineEarningsOffer offer = _pendingOfflineOffer;
            if (offer == null || string.IsNullOrEmpty(offerId) || !string.Equals(offer.OfferId, offerId, StringComparison.Ordinal)
                || string.Equals(_lastClaimedOfflineOfferId, offerId, StringComparison.Ordinal))
            {
                return false;
            }
            BigDouble payout = rewarded ? offer.RewardedCash : offer.BaseCash;
            double sciencePayout = rewarded ? offer.RewardedScience : offer.BaseScience;
            double reputationPayout = rewarded ? offer.RewardedReputation : offer.BaseReputation;
            BigDouble creditedCash = _economy.IncomeCash(payout);
            double creditedScience = _economy.IncomeValue(sciencePayout);
            double creditedReputation = _economy.IncomeValue(reputationPayout);
            if (!payout.IsFinite || payout.Sign < 0 || double.IsNaN(sciencePayout) || double.IsInfinity(sciencePayout) || sciencePayout < 0.0
                || double.IsNaN(reputationPayout) || double.IsInfinity(reputationPayout) || reputationPayout < 0.0
                || !_economy.CanCreditCashAndDirectScience(payout, sciencePayout)
                || double.IsInfinity(_crewedReputation + creditedReputation) || double.IsNaN(_crewedReputation + creditedReputation))
            { return false; }
            // All three resources are preflighted; no ledger is mutated if any payout would overflow.
            _economy.CreditAlreadyAdjusted(creditedCash);
            _economy.CreditAlreadyAdjustedScience(creditedScience);
            _crewedReputation += creditedReputation;
            _station.RecordProduction(creditedScience, creditedReputation);
            _lastClaimedOfflineOfferId = offer.OfferId;
            _pendingOfflineOffer = null;
            settlement = new OfflineEarningsSettlement(offer.OfferId, creditedCash, rewarded, creditedScience, creditedReputation);
            NotifyPersistentStateChanged();
            EventHandler<OfflineEarningsClaimedEventArgs> handler = OnOfflineEarningsClaimed;
            if (handler != null) { handler(this, new OfflineEarningsClaimedEventArgs(settlement)); }
            return true;
        }

        /// <summary>Captures durable progression only; no live flight or queued presentation state is serialized.</summary>
        public SaveData ExportSaveSnapshot(long nowUnixSec)
        {
            if (nowUnixSec < 0L) { throw new ArgumentOutOfRangeException(nameof(nowUnixSec)); }
            var data = new SaveData
            {
                SchemaVersion = SaveMigrationPipeline.CurrentVersion,
                LastSavedUnixSec = nowUnixSec,
                ActiveRocketTier = _activeRocket.Tier,
                Economy = new SaveEconomyData
                {
                    CashMantissa = _economy.Cash.Mantissa,
                    CashExponent = _economy.Cash.Exponent,
                    Science = _economy.Science,
                    MilestoneMultiplier = _economy.MilestoneMultiplier
                },
                Vab = new SaveFacilityData { SpeedLevel = Vab.SpeedLevel, BenefitLevel = Vab.BenefitLevel, Slots = Vab.Slots },
                Launch = new SaveFacilityData { SpeedLevel = Launch.SpeedLevel, BenefitLevel = Launch.BenefitLevel, Slots = Launch.Slots },
                Recovery = new SaveFacilityData { SpeedLevel = Recovery.SpeedLevel, BenefitLevel = Recovery.BenefitLevel, Slots = Recovery.Slots },
                Modules = new SaveRocketModulesData
                {
                    Engine = EngineLevel, Tank = TankLevel, Fairing = FairingLevel,
                    Aerodynamics = AerodynamicsLevel, Avionics = AvionicsLevel
                },
                Milestones = new SaveMilestoneData
                {
                    MaxAltitudeReachedKm = MaxAltitudeReachedKm,
                    UnlockedMilestoneIds = new List<string>(UnlockedMilestones)
                },
                Offline = new SaveOfflineLedgerData
                {
                    NextOfferSequence = _nextOfflineOfferSequence,
                    LastClaimedOfferId = _lastClaimedOfflineOfferId
                },
                PrecisionRecovery = new SavePrecisionRecoveryData
                {
                    StoredCharges = _recoveryCharges, LaunchProgress = _recoveryLaunchProgress, ComboCount = _recoveryComboCount
                },
                CrewedProgram = new SaveCrewedProgramData
                {
                    HasCrewPod = HasCrewPod, HasEscapeTower = HasEscapeTower, CrewedModeEnabled = _crewedModeEnabled,
                    CrewedLaunches = _crewedLaunches, CrewedSuccesses = _crewedSuccesses,
                    EscapeSuccesses = _escapeSuccesses, Reputation = _crewedReputation
                }
            };
            data.Monetization.OverclockRemainingSec = _overclockRemainingSec;
            data.Starport = _starport.ExportState();
            if (_pendingOfflineOffer != null)
            {
                data.Offline.Pending = new SaveOfflineOfferData
                {
                    OfferId = _pendingOfflineOffer.OfferId,
                    AccruedSeconds = _pendingOfflineOffer.AccruedSeconds,
                    BaseCashMantissa = _pendingOfflineOffer.BaseCash.Mantissa,
                    BaseCashExponent = _pendingOfflineOffer.BaseCash.Exponent,
                    RewardMultiplier = _pendingOfflineOffer.RewardedMultiplier,
                    BaseScience = _pendingOfflineOffer.BaseScience,
                    BaseReputation = _pendingOfflineOffer.BaseReputation
                };
            }
            if (_roster != null)
            {
                for (int i = 0; i < _roster.Records.Count; i++)
                {
                    AstronautRecord r = _roster.Records[i];
                    if (!r.IsRecruited) { continue; }
                    data.CrewRoster.Add(new SaveAstronautRecordData { Id = r.Id, Level = r.Level, Assigned = r.IsAssigned });
                }
            }
            if (_contracts != null)
            {
                data.ContractBoard = new SaveContractBoardData
                {
                    NextOfferSerial = Math.Max(1L, _contracts.NextOfferSerial),
                    ClaimedCount = _contracts.CompletedClaimCount,
                    ExpiredCount = _contracts.ExpiredCount,
                    AdRefreshCount = _contracts.AdRefreshCount,
                    AdCooldownRemainingSec = _contracts.AdRefreshCooldownRemainingSec
                };
                for (int i = 0; i < _contracts.Slots.Count; i++)
                {
                    ActiveContract c = _contracts.Slots[i];
                    if (c == null) { continue; }
                    data.ContractBoard.Offers.Add(new SaveActiveContractData
                    {
                        ContractId = c.Config.Id, OfferId = c.OfferId, Progress = c.Progress,
                        RemainingSeconds = c.RemainingSeconds, Completed = c.IsCompleted
                    });
                }
            }
            data.OrbitalStation = new SaveOrbitalStationData
            {
                TotalScienceProduced = _station.TotalScienceProduced,
                TotalReputationProduced = _station.TotalReputationProduced
            };
            for (int i = 0; i < _station.Modules.Count; i++)
            {
                StationModuleState module = _station.Modules[i];
                data.OrbitalStation.Modules.Add(new SaveStationModuleData
                {
                    ModuleId = module.Config.Id, Status = (int)module.Status,
                    DeliveredLaunches = module.DeliveredLaunches, RemainingBuildSeconds = module.RemainingBuildSeconds
                });
            }
            if (_roster != null)
            {
                for (int i = 0; i < _roster.Records.Count; i++)
                {
                    AstronautRecord r = _roster.Records[i];
                    if (r.IsRecruited && r.IsStationed) { data.OrbitalStation.StationedAstronautIds.Add(r.Id); }
                }
            }
            return data;
        }

        /// <summary>Validates the whole snapshot before mutation, then restores without paying rewards twice.</summary>
        public void RestoreSaveSnapshot(SaveData snapshot)
        {
            if (snapshot == null) { throw new ArgumentNullException(nameof(snapshot)); }
            if (snapshot.SchemaVersion != SaveMigrationPipeline.CurrentVersion)
            {
                throw new SaveFormatException("Only migrated current-version snapshots can be restored.");
            }
            if (snapshot.Economy == null || snapshot.Vab == null || snapshot.Launch == null || snapshot.Recovery == null
                || snapshot.Modules == null || snapshot.Milestones == null || snapshot.Offline == null)
            {
                throw new SaveFormatException("Save snapshot is missing a required section.");
            }
            RocketConfig selected = null;
            for (int i = 0; i < _rockets.Tiers.Count; i++) { if (_rockets.Tiers[i].Tier == snapshot.ActiveRocketTier) { selected = _rockets.Tiers[i]; break; } }
            if (selected == null) { throw new SaveFormatException("Saved active rocket tier is unknown."); }
            BigDouble cash = BigDouble.FromComponents(snapshot.Economy.CashMantissa, snapshot.Economy.CashExponent);
            if (!cash.IsFinite || cash.Sign < 0) { throw new SaveFormatException("Saved cash is invalid."); }
            if (double.IsNaN(snapshot.Economy.Science) || double.IsInfinity(snapshot.Economy.Science) || snapshot.Economy.Science < 0.0)
            { throw new SaveFormatException("Saved science is invalid."); }
            if (double.IsNaN(snapshot.Economy.MilestoneMultiplier) || double.IsInfinity(snapshot.Economy.MilestoneMultiplier) || snapshot.Economy.MilestoneMultiplier <= 0.0)
            { throw new SaveFormatException("Saved milestone multiplier is invalid."); }
            if (!Vab.CanRestore(snapshot.Vab.SpeedLevel, snapshot.Vab.BenefitLevel, snapshot.Vab.Slots)
                || !Launch.CanRestore(snapshot.Launch.SpeedLevel, snapshot.Launch.BenefitLevel, snapshot.Launch.Slots)
                || !Recovery.CanRestore(snapshot.Recovery.SpeedLevel, snapshot.Recovery.BenefitLevel, snapshot.Recovery.Slots))
            { throw new SaveFormatException("Saved facility levels or slots are outside configured ranges."); }
            if (!ValidModule(snapshot.Modules.Engine, RocketModuleKind.Engine)
                || !ValidModule(snapshot.Modules.Tank, RocketModuleKind.Tank)
                || !ValidModule(snapshot.Modules.Fairing, RocketModuleKind.Fairing)
                || !ValidModule(snapshot.Modules.Aerodynamics, RocketModuleKind.Aerodynamics)
                || !ValidModule(snapshot.Modules.Avionics, RocketModuleKind.Avionics))
            { throw new SaveFormatException("Saved rocket module levels are outside configured ranges."); }
            if (Milestones == null || !Milestones.CanRestore(snapshot.Milestones.MaxAltitudeReachedKm, snapshot.Milestones.UnlockedMilestoneIds))
            { throw new SaveFormatException("Saved milestone progress is invalid."); }
            if (selected.Tier > 1)
            {
                bool generationUnlocked = false;
                for (int i = 0; i < snapshot.Milestones.UnlockedMilestoneIds.Count; i++)
                {
                    if (string.Equals(snapshot.Milestones.UnlockedMilestoneIds[i], selected.UnlockMilestoneId, StringComparison.Ordinal))
                    { generationUnlocked = true; break; }
                }
                if (!generationUnlocked)
                { throw new SaveFormatException("Saved active rocket is still locked by milestone progress."); }
            }
            SaveOfflineLedgerData ledger = snapshot.Offline;
            var starportValidator = new StarportDevelopment(_rules.Starport, _economy, false);
            if (snapshot.Starport != null) { starportValidator.RestoreState(snapshot.Starport); }
            else { starportValidator.RestoreLegacyBuilt(); }
            if (selected.Tier > 1 && !starportValidator.IsBuilt(StarportFacilityKind.Assembly))
            { throw new SaveFormatException("Saved active rocket requires the assembly centre and conveyor."); }
            bool savedModulesUnlocked = starportValidator.IsBuilt(StarportFacilityKind.Propellant);
            if (!savedModulesUnlocked && (snapshot.Modules.Engine > InitialModuleLevel(RocketModuleKind.Engine)
                || snapshot.Modules.Tank > InitialModuleLevel(RocketModuleKind.Tank)
                || snapshot.Modules.Fairing > InitialModuleLevel(RocketModuleKind.Fairing)
                || snapshot.Modules.Aerodynamics > InitialModuleLevel(RocketModuleKind.Aerodynamics)
                || snapshot.Modules.Avionics > InitialModuleLevel(RocketModuleKind.Avionics)))
            { throw new SaveFormatException("Saved rocket module upgrades require the propellant loading tower."); }
            if (ledger.NextOfferSequence < 1L || ledger.LastClaimedOfferId == null)
            { throw new SaveFormatException("Saved offline ledger is invalid."); }
            SavePrecisionRecoveryData savedRecovery = snapshot.PrecisionRecovery ?? new SavePrecisionRecoveryData();
            if (savedRecovery.StoredCharges < 0 || savedRecovery.StoredCharges > _rules.PrecisionRecovery.Charge.MaximumCharges
                || savedRecovery.LaunchProgress < 0 || savedRecovery.LaunchProgress >= _rules.PrecisionRecovery.Charge.LaunchesPerCharge
                || savedRecovery.ComboCount < 0)
            { throw new SaveFormatException("Saved precision recovery state is outside configured ranges."); }
            SaveCrewedProgramData savedCrew = snapshot.CrewedProgram;
            if (savedCrew == null || savedCrew.CrewedLaunches < 0L || savedCrew.CrewedSuccesses < 0L
                || savedCrew.EscapeSuccesses < 0L || savedCrew.CrewedSuccesses > savedCrew.CrewedLaunches
                || savedCrew.EscapeSuccesses > savedCrew.CrewedLaunches - savedCrew.CrewedSuccesses
                || double.IsNaN(savedCrew.Reputation) || double.IsInfinity(savedCrew.Reputation) || savedCrew.Reputation < 0.0
                || (savedCrew.CrewedModeEnabled && (!savedCrew.HasCrewPod || !savedCrew.HasEscapeTower)))
            { throw new SaveFormatException("Saved crewed program state is invalid."); }
            OfflineEarningsOffer pending = null;
            if (ledger.Pending != null)
            {
                SaveOfflineOfferData saved = ledger.Pending;
                OfflineEarningsConfig offlineRules = _rules.OfflineEarnings;
                BigDouble baseCash = BigDouble.FromComponents(saved.BaseCashMantissa, saved.BaseCashExponent);
                if (string.IsNullOrEmpty(saved.OfferId) || string.Equals(saved.OfferId, ledger.LastClaimedOfferId, StringComparison.Ordinal)
                    || double.IsNaN(saved.AccruedSeconds) || double.IsInfinity(saved.AccruedSeconds)
                    || saved.AccruedSeconds < offlineRules.MinimumOfflineSec || saved.AccruedSeconds > offlineRules.MaximumOfflineSec
                    || !baseCash.IsFinite || baseCash.Sign < 0 || double.IsNaN(saved.RewardMultiplier)
                    || double.IsInfinity(saved.RewardMultiplier) || saved.RewardMultiplier < 1.0
                    || double.IsNaN(saved.BaseScience) || double.IsInfinity(saved.BaseScience) || saved.BaseScience < 0.0
                    || double.IsNaN(saved.BaseReputation) || double.IsInfinity(saved.BaseReputation) || saved.BaseReputation < 0.0
                    || (baseCash.Sign == 0 && saved.BaseScience == 0.0 && saved.BaseReputation == 0.0))
                { throw new SaveFormatException("Saved pending offline offer is invalid."); }
                pending = new OfflineEarningsOffer(saved.OfferId, saved.AccruedSeconds, baseCash, saved.RewardMultiplier,
                    saved.BaseScience, saved.BaseReputation);
            }
            if (snapshot.CrewRoster == null || snapshot.ContractBoard == null || snapshot.ContractBoard.Offers == null)
            { throw new SaveFormatException("Saved crew roster or contract board is missing."); }
            if (_roster == null)
            {
                if (snapshot.CrewRoster.Count != 0) { throw new SaveFormatException("Saved crew roster has no configured table."); }
            }
            else
            {
                var seenAstronauts = new HashSet<string>(StringComparer.Ordinal);
                int assignedCount = 0;
                for (int i = 0; i < snapshot.CrewRoster.Count; i++)
                {
                    SaveAstronautRecordData r = snapshot.CrewRoster[i];
                    AstronautRecord target = r != null ? _roster.Find(r.Id) : null;
                    if (target == null || r.Level < 1 || r.Level > target.MaxLevel || !seenAstronauts.Add(r.Id))
                    { throw new SaveFormatException("Saved astronaut entry is unknown, duplicated or outside the configured levels."); }
                    if (r.Assigned) { assignedCount++; }
                }
                if (assignedCount > _roster.MaxAssignedSlots)
                { throw new SaveFormatException("Saved astronaut assignments exceed the configured active slots."); }
            }
            SaveOrbitalStationData savedStation = snapshot.OrbitalStation;
            if (savedStation == null || savedStation.Modules == null || savedStation.StationedAstronautIds == null)
            { throw new SaveFormatException("Saved orbital station section is missing."); }
            bool stationUnlocked = false;
            for (int i = 0; i < snapshot.Milestones.UnlockedMilestoneIds.Count; i++)
            { if (string.Equals(snapshot.Milestones.UnlockedMilestoneIds[i], _rules.OrbitalStation.UnlockMilestoneId, StringComparison.Ordinal)) { stationUnlocked = true; break; } }
            var stationValidator = new OrbitalStation(_rules.OrbitalStation, _roster);
            stationValidator.ValidateRestore(savedStation, stationUnlocked);
            if (_roster == null)
            {
                if (savedStation.StationedAstronautIds.Count != 0) { throw new SaveFormatException("Saved station crew has no configured roster."); }
            }
            else
            {
                var stationedSeen = new HashSet<string>(StringComparer.Ordinal);
                var recruitedById = new Dictionary<string, bool>(StringComparer.Ordinal);
                for (int i = 0; i < snapshot.CrewRoster.Count; i++) { recruitedById[snapshot.CrewRoster[i].Id] = snapshot.CrewRoster[i].Assigned; }
                if (savedStation.StationedAstronautIds.Count > stationValidator.StationedCapacity)
                { throw new SaveFormatException("Saved station crew exceeds the constructed berth capacity."); }
                for (int i = 0; i < savedStation.StationedAstronautIds.Count; i++)
                {
                    string id = savedStation.StationedAstronautIds[i];
                    bool groundAssigned;
                    if (string.IsNullOrEmpty(id) || !stationedSeen.Add(id) || !recruitedById.TryGetValue(id, out groundAssigned) || groundAssigned)
                    { throw new SaveFormatException("Saved station crew contains an unknown, duplicated, unrecruited or ground-assigned astronaut."); }
                }
            }
            if (_contracts == null)
            {
                SaveContractBoardData emptyBoard = snapshot.ContractBoard;
                if (emptyBoard.Offers.Count != 0 || emptyBoard.NextOfferSerial != 1
                    || emptyBoard.ClaimedCount != 0 || emptyBoard.ExpiredCount != 0 || emptyBoard.AdRefreshCount != 0)
                { throw new SaveFormatException("Saved contract board has no configured table."); }
            }
            else
            {
                try
                {
                    var validator = new ContractBoard(_contractTable, _rules.ContractBoard);
                    validator.Restore(snapshot.ContractBoard.NextOfferSerial, snapshot.ContractBoard.ClaimedCount,
                        snapshot.ContractBoard.ExpiredCount, snapshot.ContractBoard.AdRefreshCount,
                        snapshot.ContractBoard.AdCooldownRemainingSec, snapshot.ContractBoard.Offers);
                }
                catch (ArgumentException ex)
                { throw new SaveFormatException("Saved contract board is invalid: " + ex.Message); }
            }

            _restoring = true;
            try
            {
                _economy.Restore(cash, snapshot.Economy.Science, snapshot.Economy.MilestoneMultiplier);
                if (snapshot.Starport != null) { _starport.RestoreState(snapshot.Starport); }
                else { _starport.RestoreLegacyBuilt(); }
                Vab.Restore(snapshot.Vab.SpeedLevel, snapshot.Vab.BenefitLevel, snapshot.Vab.Slots);
                Launch.Restore(snapshot.Launch.SpeedLevel, snapshot.Launch.BenefitLevel, snapshot.Launch.Slots);
                Recovery.Restore(snapshot.Recovery.SpeedLevel, snapshot.Recovery.BenefitLevel, snapshot.Recovery.Slots);
                _recoveryCharges = savedRecovery.StoredCharges;
                _recoveryLaunchProgress = savedRecovery.LaunchProgress;
                _recoveryComboCount = savedRecovery.ComboCount;
                HasCrewPod = savedCrew.HasCrewPod;
                HasEscapeTower = savedCrew.HasEscapeTower;
                _crewedModeEnabled = savedCrew.CrewedModeEnabled;
                _crewedLaunches = savedCrew.CrewedLaunches;
                _crewedSuccesses = savedCrew.CrewedSuccesses;
                _escapeSuccesses = savedCrew.EscapeSuccesses;
                _crewedReputation = savedCrew.Reputation;
                EngineLevel = snapshot.Modules.Engine;
                TankLevel = snapshot.Modules.Tank;
                FairingLevel = snapshot.Modules.Fairing;
                AerodynamicsLevel = snapshot.Modules.Aerodynamics;
                AvionicsLevel = snapshot.Modules.Avionics;
                Milestones.Restore(snapshot.Milestones.MaxAltitudeReachedKm, snapshot.Milestones.UnlockedMilestoneIds);
                _pendingOfflineOffer = pending;
                _nextOfflineOfferSequence = ledger.NextOfferSequence;
                _lastClaimedOfflineOfferId = ledger.LastClaimedOfferId;
                if (_roster != null)
                {
                    _roster.ResetForRestore();
                    for (int i = 0; i < snapshot.CrewRoster.Count; i++)
                    {
                        SaveAstronautRecordData r = snapshot.CrewRoster[i];
                        _roster.RestoreEntry(r.Id, r.Level, r.Assigned);
                    }
                    for (int i = 0; i < savedStation.StationedAstronautIds.Count; i++) { _roster.RestoreStation(savedStation.StationedAstronautIds[i]); }
                    _roster.EndRestore();
                }
                _station.Restore(savedStation);
                _station.RefreshUnlocked(stationUnlocked);
                if (_contracts != null)
                {
                    _contracts.Restore(snapshot.ContractBoard.NextOfferSerial, snapshot.ContractBoard.ClaimedCount,
                        snapshot.ContractBoard.ExpiredCount, snapshot.ContractBoard.AdRefreshCount,
                        snapshot.ContractBoard.AdCooldownRemainingSec, snapshot.ContractBoard.Offers);
                }
                _suspendDiagnostics = true;
                try
                {
                    _activeRocket = selected;
                    Vab.SelectRocket(selected);
                    Launch.SelectRocket(selected);
                }
                finally { _suspendDiagnostics = false; }
                for (int i = 0; i < Milestones.UnlockedFeatures.Count; i++)
                {
                    if (string.Equals(Milestones.UnlockedFeatures[i], "RECOVERY_FACILITY", StringComparison.Ordinal) && _starport.IsBuilt(StarportFacilityKind.Offshore)) { Recovery.Unlock(); break; }
                }
                if (_starport.IsBuilt(StarportFacilityKind.Offshore) && !Recovery.IsUnlocked) { Recovery.Unlock(); }
                double restoredOverclock = snapshot.Monetization != null ? snapshot.Monetization.OverclockRemainingSec : 0.0;
                if (double.IsNaN(restoredOverclock) || double.IsInfinity(restoredOverclock) || restoredOverclock < 0.0)
                { throw new SaveFormatException("Saved overclock clock is invalid."); }
                _overclockRemainingSec = Math.Min(restoredOverclock, _rules.Monetization.Overclock.StackCapSec);
                _pendingManualFlightBonusOffer = null;
                _pendingRecoveryBonusOffer = null;
                RefreshBottleneck(true);
                _starport.SyncUpgradeTiers(Vab, Launch, Recovery, _vabConfig, _launchConfig, _recoveryConfig);
                SyncWorkforce();
                if (_contracts != null) { _contracts.FillVacancies(); }
            }
            finally { _restoring = false; }
        }

        /// <summary>Updates component levels used by the height and reliability equations.</summary>
        public void ConfigureRocketLevels(
            double engine,
            double tank,
            double aerodynamics,
            double avionics,
            double padSafety)
        {
            EngineLevel = RequireLevel(engine, nameof(engine));
            TankLevel = RequireLevel(tank, nameof(tank));
            AerodynamicsLevel = RequireLevel(aerodynamics, nameof(aerodynamics));
            AvionicsLevel = RequireLevel(avionics, nameof(avionics));
            PadSafetyLevel = RequireLevel(padSafety, nameof(padSafety));
        }

        public CrewedCertificationFailure EvaluateCrewedCertification(RocketConfig rocket)
        {
            if (rocket == null) { throw new ArgumentNullException(nameof(rocket)); }
            if (!rocket.SupportsCrew) { return CrewedCertificationFailure.UnsupportedGeneration; }
            double reliability = EvaluateCrewedPotential(rocket).Reliability;
            if (reliability < _rules.CrewedReliabilityThreshold) { return CrewedCertificationFailure.ReliabilityBelowThreshold; }
            if (!HasCrewPod) { return CrewedCertificationFailure.MissingCrewPod; }
            if (!HasEscapeTower) { return CrewedCertificationFailure.MissingEscapeTower; }
            return CrewedCertificationFailure.None;
        }

        private CrewedCertificationFailure CertificationFailure(RocketConfig rocket)
        {
            return EvaluateCrewedCertification(rocket);
        }

        /// <summary>Buys one flight-proven module in a single cash + science commit. No financing or debt.</summary>
        public CrewedModulePurchaseResult TryUnlockCrewedModule(CrewedModuleKind module)
        {
            if (module != CrewedModuleKind.CrewPod && module != CrewedModuleKind.EscapeTower)
            { throw new ArgumentOutOfRangeException(nameof(module)); }
            if ((module == CrewedModuleKind.CrewPod && HasCrewPod) || (module == CrewedModuleKind.EscapeTower && HasEscapeTower))
            { return CrewedModulePurchaseResult.AlreadyOwned; }
            CrewedResearchRules research = _rules.CrewedProgram.Research;
            BigDouble cashCost = research.CashCost(module);
            double scienceCost = research.ScienceCost(module);
            if (!_economy.CanAffordCash(cashCost)) { return CrewedModulePurchaseResult.InsufficientCash; }
            if (!_economy.CanAffordScience(scienceCost)) { return CrewedModulePurchaseResult.InsufficientScience; }
            if (!_economy.TryDebit(cashCost) || !_economy.TryDebitScience(scienceCost))
            { throw new InvalidOperationException("Crewed module purchase failed after preflight checks."); }
            if (module == CrewedModuleKind.CrewPod) { HasCrewPod = true; } else { HasEscapeTower = true; }
            Action<CrewedModuleKind> purchased = OnCrewedModulePurchased;
            if (purchased != null) { purchased(module); }
            NotifyPersistentStateChanged();
            return CrewedModulePurchaseResult.Purchased;
        }

        /// <summary>Disabling is always safe; enabling revalidates all three gates without changing loadout.</summary>
        public CrewedCertificationFailure TrySetCrewedMode(bool enabled)
        {
            if (!enabled)
            {
                if (_crewedModeEnabled)
                {
                    _crewedModeEnabled = false;
                    NotifyPersistentStateChanged();
                }
                return CrewedCertificationFailure.None;
            }
            CrewedCertificationFailure failure = EvaluateCrewedCertification(_activeRocket);
            if (failure != CrewedCertificationFailure.None) { return failure; }
            if (!_crewedModeEnabled)
            {
                _crewedModeEnabled = true;
                NotifyPersistentStateChanged();
            }
            return CrewedCertificationFailure.None;
        }

        public void ConfigureFairingLevel(double fairing)
        {
            FairingLevel = RequireLevel(fairing, nameof(fairing));
        }

        public RocketPerformanceResult EvaluateActiveRocketPerformance()
        {
            return EvaluatePerformance(_activeRocket, false);
        }

        public RocketPerformanceResult EvaluatePerformance(RocketConfig rocket, bool crewed)
        {
            RocketPerformanceResult result = EvaluateCrewedPotential(rocket, crewed);
            if (crewed)
            {
                _performance.EnsureCrewedLaunchAllowed(result, rocket, true);
            }
            return result;
        }

        private RocketPerformanceResult EvaluateCrewedPotential(RocketConfig rocket, bool includeCommander = true)
        {
            if (rocket == null)
            {
                throw new ArgumentNullException(nameof(rocket));
            }

            RocketPerformanceResult result = _performance.Evaluate(
                rocket,
                EngineLevel,
                TankLevel,
                AerodynamicsLevel,
                AvionicsLevel,
                PadSafetyLevel,
                HasCrewPod,
                HasEscapeTower,
                false,
                FairingLevel,
                includeCommander && _roster != null ? _roster.CommanderReliabilityBonus : 0.0);
            return result;
        }

        /// <summary>Advances every facility by the supplied host delta time.</summary>
        public void Tick(double deltaTime)
        {
            if (double.IsNaN(deltaTime) || double.IsInfinity(deltaTime) || deltaTime < 0.0)
            {
                throw new ArgumentOutOfRangeException(nameof(deltaTime), "Delta time must be finite and non-negative.");
            }

            double remaining = deltaTime;
            if (_manualAssistCooldownRemainingSec > 0.0)
            {
                _manualAssistCooldownRemainingSec = Math.Max(0.0, _manualAssistCooldownRemainingSec - deltaTime);
            }
            while (remaining > IntegrationEpsilon)
            {
                double step = Math.Min(MaximumIntegrationStepSec, remaining);
                double speed = _overclockRemainingSec > 0.0 ? _rules.Monetization.Overclock.SpeedMultiplier : 1.0;
                double facilityStep = step * speed;
                Recovery.Tick(facilityStep);
                Launch.Tick(facilityStep * _starport.LaunchSpeedMultiplier);
                Vab.Tick(facilityStep * _starport.SpeedMultiplier);
                _elapsedSec += step;
                if (_contracts != null) { _contracts.Tick(step); }
                TickStation(step);
                if (_overclockRemainingSec > 0.0)
                {
                    _overclockRemainingSec -= step;
                    if (_overclockRemainingSec < IntegrationEpsilon) { _overclockRemainingSec = 0.0; }
                }
                remaining -= step;
            }

            // Start work released at the end of the delta without advancing time twice.
            double tailSpeed = _overclockRemainingSec > 0.0 ? _rules.Monetization.Overclock.SpeedMultiplier : 1.0;
            Vab.Tick(0.0 * tailSpeed);
            Launch.Tick(0.0);
            Recovery.Tick(0.0);
        }

        private void TickStation(double step)
        {
            OrbitalStationModuleKind completedKind;
            if (_station.Tick(step, out completedKind)) { RaiseStationCompleted(completedKind); }
            double science = _station.SciencePerMinute * step / 60.0;
            double reputation = _station.ReputationPerMinute * step / 60.0;
            if (science == 0.0 && reputation == 0.0) { return; }
            double creditedScience = _economy.IncomeValue(science);
            double creditedReputation = _economy.IncomeValue(reputation);
            double nextReputation = _crewedReputation + creditedReputation;
            if (double.IsNaN(_economy.Science + creditedScience) || double.IsInfinity(_economy.Science + creditedScience)
                || double.IsNaN(nextReputation) || double.IsInfinity(nextReputation))
            { throw new OverflowException("Orbital production would make a ledger non-finite."); }
            _economy.CreditAlreadyAdjustedScience(creditedScience);
            _crewedReputation = nextReputation;
            _station.RecordProduction(creditedScience, creditedReputation);
        }

        private void RegisterStationDelivery()
        {
            OrbitalStationModuleKind completedKind;
            if (_station.RegisterOrbitalDelivery(out completedKind)) { RaiseStationCompleted(completedKind); }
        }

        private void RaiseStationCompleted(OrbitalStationModuleKind kind)
        {
            StationModuleState module = _station.Module(kind);
            EventHandler<StationModuleCompletedEventArgs> handler = OnStationModuleCompleted;
            if (handler != null)
            {
                handler(this, new StationModuleCompletedEventArgs(kind, module.Config.Id, module.Config.DisplayName,
                    _elapsedSec, _economy.IncomeValue(_station.SciencePerMinute), _economy.IncomeValue(_station.ReputationPerMinute)));
            }
            NotifyPersistentStateChanged();
        }

        private void HandleRocketAssembled(RocketInstance rocket, BigDouble assemblyCost, double completedAtSec)
        {
            RocketPerformanceResult plain = EvaluateCrewedPotential(rocket.Definition, false);
            RocketPerformanceResult crewedPotential = EvaluateCrewedPotential(rocket.Definition);
            rocket.AutomaticHeightKm = plain.AutomaticHeightKm;
            bool crewed = _crewedModeEnabled && crewedPotential.CanLaunchCrewed;
            rocket.Crewed = crewed;
            rocket.CrewCount = crewed ? CrewedComplement : 0;
            rocket.CrewedReliability = crewed ? crewedPotential.Reliability : 0.0;
            double commanderRevenue = _roster != null ? _roster.CommanderCrewedRevenueMultiplier : 1.0;
            rocket.CrewedRevenueMultiplier = crewed
                ? _rules.CrewedProgram.Revenue.MultiplierFor(rocket.Definition.Tier, crewedPotential.Reliability) * commanderRevenue : 1.0;
            rocket.BaseLaunchValue = ComputeLaunchValue(rocket);
            rocket.SupportsRecoveryInUse = rocket.Definition.SupportsRecovery;
            if (!Launch.TryEnqueue(rocket))
            {
                throw new InvalidOperationException("Launch transfer queue capacity invariant was violated.");
            }

            EventHandler<RocketAssembledEventArgs> handler = OnRocketAssembled;
            if (handler != null)
            {
                handler(this, new RocketAssembledEventArgs(rocket, assemblyCost, completedAtSec));
            }
        }

        private void HandleRocketLaunched(RocketInstance rocket, int padSlot, double launchedAtSec)
        {
            RegisterAutomaticLaunch();
            CrewEscapeTriggeredEventArgs escape = null;
            if (rocket.Crewed)
            {
                _crewedLaunches++;
                double failureProbability = 1.0 - rocket.CrewedReliability;
                double draw = _random.NextUnit();
                if (draw < failureProbability)
                {
                    if (!Launch.AbortFlight(rocket))
                    { throw new InvalidOperationException("Crewed abort could not release the active flight."); }
                    rocket.CrewedEscapeAborted = true;
                    EscapeSystemRules las = _rules.CrewedProgram.EscapeSystem;
                    BigDouble insurance = rocket.BaseLaunchValue * BigDouble.FromDouble(las.InsurancePayoutCoefficient);
                    BigDouble creditedInsurance = _economy.IncomeCash(insurance);
                    _economy.CreditAlreadyAdjusted(creditedInsurance);
                    double creditedScience = _economy.ScienceRewardValue(las.SafetyTelemetryScience);
                    _economy.CreditAlreadyAdjustedScience(creditedScience);
                    _escapeSuccesses++;
                    escape = new CrewEscapeTriggeredEventArgs(rocket, rocket.CrewedReliability, failureProbability,
                        draw, creditedInsurance, creditedScience, launchedAtSec, _escapeSuccesses);
                }
            }
            EventHandler<RocketLaunchedEventArgs> handler = OnRocketLaunched;
            if (handler != null)
            {
                handler(this, new RocketLaunchedEventArgs(rocket, padSlot, launchedAtSec));
            }
            if (escape != null)
            {
                EventHandler<CrewEscapeTriggeredEventArgs> escaped = OnCrewEscapeTriggered;
                if (escaped != null) { escaped(this, escape); }
            }
            NotifyPersistentStateChanged();
        }

        private void RegisterAutomaticLaunch()
        {
            if (_recoveryCharges >= _rules.PrecisionRecovery.Charge.MaximumCharges) { return; }
            _recoveryLaunchProgress++;
            if (_recoveryLaunchProgress >= _rules.PrecisionRecovery.Charge.LaunchesPerCharge)
            {
                _recoveryLaunchProgress = 0;
                _recoveryCharges++;
            }
        }

        private void HandleLaunchStageRevenue(LaunchStageRevenueEventArgs args)
        {
            BigDouble creditedAmount = _economy.IncomeCash(args.Amount);
            _economy.CreditAlreadyAdjusted(creditedAmount);
            LaunchStageRevenueEventArgs creditedArgs = new LaunchStageRevenueEventArgs(args.Rocket, args.PadSlot,
                args.StageIndex, args.StageId, creditedAmount, args.EventTimeSec, args.IsFinalStage);
            CrewedMissionCompletedEventArgs completed = null;
            if (args.IsFinalStage && args.Rocket.Crewed && !args.Rocket.CrewedEscapeAborted && !args.Rocket.CrewedSuccessRewarded)
            {
                args.Rocket.CrewedSuccessRewarded = true;
                CrewedSuccessRewardRules rewards = _rules.CrewedProgram.SuccessRewards;
                double creditedScience = _economy.ScienceRewardValue(rewards.Science);
                _economy.CreditAlreadyAdjustedScience(creditedScience);
                double creditedReputation = _economy.IncomeValue(rewards.Reputation);
                _crewedReputation += creditedReputation;
                _crewedSuccesses++;
                completed = new CrewedMissionCompletedEventArgs(args.Rocket, args.Rocket.CrewedRevenueMultiplier,
                    creditedReputation, creditedScience, creditedAmount, args.EventTimeSec, _crewedSuccesses);
            }
            EventHandler<LaunchStageRevenueEventArgs> handler = OnLaunchStageRevenue;
            if (handler != null)
            {
                handler(this, creditedArgs);
            }
            if (completed != null)
            {
                EventHandler<CrewedMissionCompletedEventArgs> done = OnCrewedMissionCompleted;
                if (done != null) { done(this, completed); }
            }
            if (args.IsFinalStage && !(args.Rocket.Crewed && args.Rocket.CrewedEscapeAborted)
                && args.Rocket.AutomaticHeightKm >= _rules.OrbitalStation.OrbitalDeliveryAltitudeKm) { RegisterStationDelivery(); }
            if (args.IsFinalStage && _contracts != null)
            {
                int contracted;
                if (args.Rocket.Crewed && !args.Rocket.CrewedEscapeAborted)
                { _contracts.AdvanceCrewedSuccess(args.Rocket, out contracted); }
                else if (!args.Rocket.Crewed)
                {
                    _contracts.AdvanceLaunch(args.Rocket, PayloadCapacityTons(args.Rocket.Definition.Tier),
                        ContractProgressSource.OrbitalLaunch, out contracted);
                }
            }

            ReportFlightProgress(args);
            NotifyPersistentStateChanged();

            if (args.IsFinalStage && Recovery.IsUnlocked && args.Rocket.SupportsRecoveryInUse)
            {
                if (!Recovery.TryEnqueue(args.Rocket))
                {
                    // Recovery is best-effort: a full queue abandons this booster
                    // without disturbing the queue or stopping assembly and launch.
                    RecoveryOverflowCount++;
                    EventHandler<BoosterRecoveryOverflowedEventArgs> overflow = OnBoosterRecoveryOverflowed;
                    if (overflow != null)
                    {
                        overflow(this, new BoosterRecoveryOverflowedEventArgs(
                            args.Rocket,
                            args.EventTimeSec,
                            RecoveryOverflowCount));
                    }

                    return;
                }

                EventHandler<BoosterLandingStartedEventArgs> landing = OnBoosterLandingStarted;
                if (landing != null)
                {
                    landing(this, new BoosterLandingStartedEventArgs(args.Rocket, args.EventTimeSec));
                }
            }
        }

        private void HandleBoosterRecovered(BoosterRecoveredEventArgs args)
        {
            EventHandler<BoosterRecoveredEventArgs> handler = OnBoosterRecovered;
            if (handler != null)
            {
                handler(this, args);
            }
            NotifyPersistentStateChanged();
        }

        private void ReportFlightProgress(LaunchStageRevenueEventArgs args)
        {
            if (Milestones == null || args.Rocket.AutomaticHeightKm <= 0.0) { return; }
            IReadOnlyList<LaunchStageConfig> stages = _rules.LaunchStages;
            double progress = args.IsFinalStage ? 1.0 : 0.0;
            if (!args.IsFinalStage && stages.Count > 0)
            {
                double finalOffset = stages[stages.Count - 1].OffsetSec;
                int stageIndex = Math.Max(0, Math.Min(stages.Count - 1, args.StageIndex));
                if (finalOffset > 0.0) { progress = Math.Max(0.0, Math.Min(1.0, stages[stageIndex].OffsetSec / finalOffset)); }
            }

            if (progress > 0.0)
            {
                Milestones.ReportAltitude(args.Rocket.AutomaticHeightKm * progress, args.EventTimeSec);
            }
        }

        private void HandleMilestoneUnlocked(object sender, MilestoneUnlockedEventArgs args)
        {
            _suspendDiagnostics = true;
            try
            {
                if (string.Equals(args.Milestone.UnlockFeature, "RECOVERY_FACILITY", StringComparison.Ordinal))
                {
                    if (_starport.IsBuilt(StarportFacilityKind.Offshore)) { Recovery.Unlock(); }
                }
            }
            finally
            {
                _suspendDiagnostics = false;
            }

            _station.RefreshUnlocked(Milestones.IsUnlocked(_rules.OrbitalStation.UnlockMilestoneId));
            RefreshBottleneck();
            EventHandler<MilestoneUnlockedEventArgs> handler = OnMilestoneUnlocked;
            if (handler != null) { handler(this, args); }
            NotifyPersistentStateChanged();
        }

        private void HandleFacilityStateChanged()
        {
            if (_restoring || _suspendDiagnostics) { return; }
            _starport.SyncUpgradeTiers(Vab, Launch, Recovery, _vabConfig, _launchConfig, _recoveryConfig);
            RefreshBottleneck();
            NotifyPersistentStateChanged();
        }

        /// <summary>Marks durable host-side state (haptics toggle, share stats, invite source) as changed.</summary>
        public void NotifyExternalPersistentChange()
        {
            NotifyPersistentStateChanged();
        }

        private void NotifyPersistentStateChanged()
        {
            if (_restoring) { return; }
            Action handler = OnPersistentStateChanged;
            if (handler != null) { handler(); }
        }

        private bool ValidModule(double level, RocketModuleKind kind)
        {
            RocketModuleUpgradeConfig config = _rules.RocketModules.For(kind);
            double initial = InitialModuleLevel(kind);
            double completed = level - initial;
            return !double.IsNaN(level) && !double.IsInfinity(level)
                && Math.Abs(completed - Math.Round(completed)) <= 0.000000001
                && completed >= 0.0 && completed <= config.MaxLevel - initial;
        }

        private bool CanVabStartAssembly()
        {
            return Launch.QueueCount + Vab.BusyBayCount < _rules.TransferQueueCapacity;
        }

        private BigDouble ComputeLaunchValue(RocketInstance rocket)
        {
            BigDouble value = ComputeLaunchValue(rocket.Definition, rocket.QualityMultiplier);
            return rocket.Crewed ? value * BigDouble.FromDouble(rocket.CrewedRevenueMultiplier) : value;
        }

        private BigDouble ComputeLaunchValue(RocketConfig rocket, BigDouble qualityMultiplier)
        {
            BigDouble value = BigDouble.FromLong(rocket.BaseValue)
                * _rules.DefaultRocketBuildMultiplier
                * qualityMultiplier
                * Launch.BenefitMultiplier
                * _economy.MilestoneMultiplier
                * _rules.DefaultCrewMultiplier
                * _rules.DefaultExternalBoostMultiplier
                * EvaluatePerformance(rocket, false).FairingIncomeMultiplier;
            value = value * _starport.ProductionMultiplier * _starport.RevenueMultiplier;
            if (!value.IsFinite || value.Sign < 0)
            {
                throw new InvalidOperationException("Launch valuation produced a non-finite amount.");
            }

            return value;
        }

        internal BigDouble EstimateOfflineLaunchValue()
        {
            return ComputeLaunchValue(_activeRocket, BigDouble.FromDouble(Vab.QualityMultiplier));
        }

        internal double EstimateOfflineRecoveryProbability()
        {
            return EvaluatePerformance(_activeRocket, false).Reliability;
        }

        private double GetCoordinationMultiplier()
        {
            return CurrentBottleneck == BottleneckState.BALANCED ? _rules.BalancedBonusMultiplier : 1.0;
        }

        private double ResolveRecoverySuccessProbability(RocketInstance rocket)
        {
            return EvaluatePerformance(rocket.Definition, false).Reliability;
        }

        private void RefreshBottleneck()
        {
            RefreshBottleneck(false);
        }

        /// <summary>Builds the next sequential facility and unlocks its gameplay on the committing frame.</summary>
        public bool TryBuildNextFacility(out StarportFacilityKind built, out string error)
        {
            built = _starport.NextBuildable;
            if (!_starport.TryBuildNext(out built, out error)) { return false; }
            if (built == StarportFacilityKind.Offshore && !Recovery.IsUnlocked) { Recovery.Unlock(); }
            _starport.SyncUpgradeTiers(Vab, Launch, Recovery, _vabConfig, _launchConfig, _recoveryConfig);
            RefreshBottleneck();
            NotifyPersistentStateChanged();
            return true;
        }

        public bool TryBuildFacility(StarportFacilityKind kind, out string error)
        {
            if (!_starport.TryBuild(kind, out error)) { return false; }
            if (kind == StarportFacilityKind.Offshore && !Recovery.IsUnlocked) { Recovery.Unlock(); }
            _starport.SyncUpgradeTiers(Vab, Launch, Recovery, _vabConfig, _launchConfig, _recoveryConfig);
            RefreshBottleneck();
            NotifyPersistentStateChanged();
            return true;
        }

        /// <summary>Buys one real facility upgrade; facility ownership is a prerequisite for every track.</summary>
        public bool TryUpgradeStarport(StarportFacilityKind kind, FacilityUpgradeTrack track)
        {
            if (!_starport.IsBuilt(kind) || !SupportsUpgradeTrack(kind, track)) { return false; }
            bool bought;
            if (kind == StarportFacilityKind.LaunchPad || kind == StarportFacilityKind.Propellant)
            { bought = PurchaseTrack(Launch, track); }
            else if (kind == StarportFacilityKind.Offshore)
            { bought = PurchaseTrack(Recovery, track); }
            else
            { bought = PurchaseTrack(Vab, track); }
            if (bought)
            {
                _starport.SyncUpgradeTiers(Vab, Launch, Recovery, _vabConfig, _launchConfig, _recoveryConfig);
                RefreshBottleneck();
                NotifyPersistentStateChanged();
            }
            return bought;
        }

        /// <summary>Each construction owns only the production tracks represented by its world model.</summary>
        public static bool SupportsUpgradeTrack(StarportFacilityKind kind, FacilityUpgradeTrack track)
        {
            switch (kind)
            {
                case StarportFacilityKind.LaunchPad: return track == FacilityUpgradeTrack.Speed;
                case StarportFacilityKind.Manufacturing: return track == FacilityUpgradeTrack.Revenue;
                case StarportFacilityKind.Assembly: return track == FacilityUpgradeTrack.Speed || track == FacilityUpgradeTrack.Capacity;
                case StarportFacilityKind.Propellant: return track == FacilityUpgradeTrack.Revenue || track == FacilityUpgradeTrack.Capacity;
                case StarportFacilityKind.Offshore:
                    return track == FacilityUpgradeTrack.Speed || track == FacilityUpgradeTrack.Revenue || track == FacilityUpgradeTrack.Capacity;
                default: return false;
            }
        }

        private static bool PurchaseTrack(ProductionFacility facility, FacilityUpgradeTrack track)
        {
            switch (track)
            {
                case FacilityUpgradeTrack.Speed: return facility.TryUpgradeSpeed();
                case FacilityUpgradeTrack.Revenue: return facility.TryUpgradeBenefit();
                case FacilityUpgradeTrack.Capacity: return facility.TryUpgradeNextSlot();
                default: return false;
            }
        }

        /// <summary>Tap-to-assist adds bounded real progress to the pad; a cooldown prevents zero-cost automation.</summary>
        public bool TryAssistLaunchPad()
        {
            if (_manualAssistCooldownRemainingSec > 0.0) { return false; }
            _manualAssistCooldownRemainingSec = _rules.Starport.ManualAssistCooldownSec;
            double seconds = _rules.Starport.ManualAssistSeconds * _starport.LaunchSpeedMultiplier;
            Launch.Tick(seconds);
            Vab.Tick(0.000001);
            RefreshBottleneck();
            return true;
        }

        private void HandleStarportFacilityChanged(object sender, StarportFacilityChangedEventArgs args)
        {
            if (_restoring) { return; }
            EventHandler<StarportFacilityChangedEventArgs> handler = OnStarportFacilityChanged;
            if (handler != null) { handler(this, args); }
        }

        private void RefreshBottleneck(bool forceNotification)
        {
            if (_suspendDiagnostics)
            {
                return;
            }

            double vabRpm = Vab.Rpm;
            double padRpm = Launch.Rpm;
            double recoveryRpm = Recovery.IsUnlocked ? Recovery.Rpm : 0.0;
            double effectiveRpm = Math.Min(vabRpm, padRpm);
            double threshold = _rules.BottleneckThresholdRatio;
            BottleneckState next;
            if (vabRpm < threshold * padRpm)
            {
                next = BottleneckState.BOTTLENECK_VAB;
            }
            else if (padRpm < threshold * vabRpm)
            {
                next = BottleneckState.BOTTLENECK_PAD;
            }
            else if (Recovery.IsUnlocked && recoveryRpm < threshold * effectiveRpm)
            {
                next = BottleneckState.BOTTLENECK_RECOVERY;
            }
            else
            {
                next = BottleneckState.BALANCED;
            }

            BottleneckState previous = CurrentBottleneck;
            VabRpm = vabRpm;
            PadRpm = padRpm;
            RecoveryRpm = recoveryRpm;
            CurrentBottleneck = next;
            if (forceNotification || previous != next)
            {
                EventHandler<BottleneckChangedEventArgs> handler = OnBottleneckChanged;
                if (handler != null)
                {
                    handler(this, new BottleneckChangedEventArgs(previous, next, vabRpm, padRpm, recoveryRpm));
                }
            }
        }

        private static FacilityConfig FindFacility(FacilityTable table, FacilityType type)
        {
            for (int i = 0; i < table.Facilities.Count; i++)
            {
                if (table.Facilities[i].FacilityType == type)
                {
                    return table.Facilities[i];
                }
            }

            throw new ArgumentException("Facility table is missing " + type + ".", nameof(table));
        }

        private static double RequireLevel(double value, string parameterName)
        {
            if (double.IsNaN(value) || double.IsInfinity(value) || value < 0.0)
            {
                throw new ArgumentOutOfRangeException(parameterName, "Component level must be finite and non-negative.");
            }

            return value;
        }
    }
}
