import { describe, expect, it } from 'vitest';
import { GameSimulation } from '../src/core/GameSimulation';
import { TESTING_ECONOMY } from '../src/config/economy';
import { parseSave, serializeSave } from '../src/core/save';
import { SAVE_VERSION, createFreshState } from '../src/core/state';

const NOW = 1735000000000;
const SEED = 987654321;

describe('save format, checksum, corruption protection and migration', () => {
  it('round-trips a full game state without losing progression', () => {
    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
    sim.debugGrant({ cash: 250000, science: 4200, rep: 1200 });
    expect(sim.buildFacility('factory').ok).toBe(true);
    expect(sim.researchTech('solid_boost').ok).toBe(true);
    expect(sim.recruitCrew('lin_zhiyuan').ok).toBe(true);
    sim.advance(12, 0.25);
    sim.state.lastSavedAt = NOW + 5000;
    const raw = serializeSave(sim.state);
    const parsed = parseSave(raw, NOW + 5000);
    expect(parsed.status).toBe('loaded');
    expect(parsed.notice).toBeUndefined();
    const a = sim.state;
    const b = parsed.state;
    expect(b.version).toBe(SAVE_VERSION);
    expect(b.cash).toBeCloseTo(a.cash, 5);
    expect(b.science).toBeCloseTo(a.science, 5);
    expect(b.totalReputation).toBeCloseTo(a.totalReputation, 5);
    expect(b.gameTimeSec).toBeCloseTo(a.gameTimeSec, 5);
    expect(b.facilities.factory.built).toBe(true);
    expect(b.facilities.pad1.built).toBe(true);
    expect(b.tech).toEqual(['solid_boost']);
    expect(b.crew.lin_zhiyuan.recruited).toBe(true);
    expect(b.launchesTotal).toBe(a.launchesTotal);
    expect(b.contracts).toHaveLength(3);
    expect(b.contracts.map((c) => c.id)).toEqual(a.contracts.map((c) => c.id));
  });

  it('recovers safely from empty, malformed, truncated and tampered saves', () => {
    const empty = parseSave(null, NOW);
    expect(empty.status).toBe('empty');
    expect(empty.state.cash).toBe(1600);

    for (const raw of ['{bad json', '{"state":', '42', '[]', '"hello"']) {
      const res = parseSave(raw, NOW);
      expect(res.status).toBe('recovered');
      expect(res.state.facilities.pad1.built).toBe(true);
      expect(res.state.cash).toBeGreaterThan(0);
    }
    const emptyObject = parseSave('{}', NOW);
    expect(['recovered', 'migrated']).toContain(emptyObject.status);
    expect(emptyObject.state.cash).toBe(1600);

    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
    sim.state.cash = 77777;
    const raw = serializeSave(sim.state);
    const tampered = raw.replace('77777', '99999');
    expect(tampered).not.toBe(raw);
    const res = parseSave(tampered, NOW);
    expect(res.status).toBe('recovered');
    expect(res.notice).toContain('校验和不匹配');
    expect(res.state.cash).toBe(1600);
  });

  it('migrates legacy v1 saves and fills missing fields with safe defaults', () => {
    const legacyState = createFreshState(NOW - 86400000, SEED);
    legacyState.version = 1;
    legacyState.cash = 4321;
    legacyState.science = 55;
    legacyState.reputation = 12;
    legacyState.totalReputation = 12;
    legacyState.gameTimeSec = 600;
    const legacy = JSON.stringify({ state: legacyState });
    const res = parseSave(legacy, NOW);
    expect(res.status).toBe('migrated');
    expect(res.state.version).toBe(SAVE_VERSION);
    expect(res.state.cash).toBe(4321);
    expect(res.state.science).toBe(55);
    expect(res.state.contracts.length).toBeGreaterThanOrEqual(3);
    expect(res.state.pipeline.pads.pad1).toBeDefined();
    expect(res.state.facilities.pad1.built).toBe(true);

    const minimal = parseSave(JSON.stringify({ state: { version: 1, cash: 8800, milestones: { crew: 12 } } }), NOW);
    expect(minimal.status).toBe('migrated');
    expect(minimal.state.cash).toBe(8800);
    expect(minimal.state.tech).toEqual([]);
  });

  it('clamps invalid and malicious numbers while normalizing', () => {
    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
    const raw = JSON.parse(serializeSave(sim.state));
    raw.state.cash = -999999;
    raw.state.science = 'not-a-number';
    raw.state.totalReputation = -5;
    raw.state.era = 999999;
    raw.state.tech = ['solid_boost', 'solid_boost', 'free_money_hack', 42];
    raw.state.contracts = [{ id: 'ctr-1', templateId: 'unknown', status: 'completed' }];
    delete raw.checksum;
    const res = parseSave(JSON.stringify(raw), NOW);
    expect(res.status).toBe('loaded');
    expect(res.state.cash).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(res.state.science)).toBe(true);
    expect(res.state.science).toBe(0);
    expect(res.state.totalReputation).toBeGreaterThanOrEqual(0);
    expect(res.state.era).toBeLessThanOrEqual(10000);
    expect(res.state.tech).toEqual(['solid_boost']);
    expect(res.state.contracts).toHaveLength(3);
    const serialized = JSON.stringify(res.state);
    expect(serialized).not.toContain('NaN');
    expect(serialized).not.toContain('Infinity');
  });

  it('settles offline income from lastSavedAt when a save is loaded', () => {
    const sim = GameSimulation.fresh(NOW - 3600 * 1000, TESTING_ECONOMY, SEED);
    sim.state.cash = 5000;
    sim.state.station.core.built = true;
    sim.state.station.core.level = 5;
    sim.state.lastSavedAt = NOW - 3600 * 1000;
    const raw = serializeSave(sim.state);
    const parsed = parseSave(raw, NOW);
    expect(parsed.status).toBe('loaded');
    const reloaded = new GameSimulation(parsed.state, TESTING_ECONOMY);
    const report = reloaded.applyLoadOffline(NOW);
    expect(report).not.toBeNull();
    expect(report!.elapsedSec).toBeCloseTo(3600, 0);
    expect(report!.capped).toBe(false);
    expect(report!.cash).toBeGreaterThan(0);
    expect(parsed.state.pendingOfflineReport).not.toBeNull();
  });
});
