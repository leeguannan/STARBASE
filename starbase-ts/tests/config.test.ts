import { describe, expect, it } from 'vitest';
import { FACILITIES, FACILITY_ORDER } from '../src/config/facilities';
import { ROCKETS, ROCKET_ORDER } from '../src/config/rockets';
import { TECH_BRANCH_ORDER, TECHS, TECH_MAP } from '../src/config/tech';
import { CREW, CREW_ORDER } from '../src/config/crew';
import { STATION_MODULES, STATION_MODULE_ORDER } from '../src/config/station';
import { EXPEDITIONS, EXPEDITION_ORDER } from '../src/config/expeditions';
import { CONTRACT_GRADES, CONTRACT_TEMPLATES } from '../src/config/contracts';
import { QA_ECONOMY, NORMAL_ECONOMY, TESTING_ECONOMY } from '../src/config/economy';
import { createFreshState } from '../src/core/state';

describe('content catalogue integrity', () => {
  it('has 7 progressive facilities with 3 upgrade tracks each', () => {
    expect(FACILITY_ORDER).toHaveLength(7);
    expect(FACILITY_ORDER.map((id) => FACILITIES[id].stage)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    for (const id of FACILITY_ORDER) {
      const f = FACILITIES[id];
      expect(f.tracks).toHaveLength(3);
      expect(new Set(f.tracks.map((t) => t.id)).size).toBe(3);
      for (const t of f.tracks) {
        expect(t.baseCost).toBeGreaterThan(0);
        expect(t.costGrowth).toBeGreaterThan(1);
        expect(t.maxLevel).toBeGreaterThanOrEqual(10);
      }
      expect(f.visualTiers).toEqual([1, 5, 15, 30]);
    }
  });

  it('has 8 rockets with distinct silhouettes, fuels, heights and subsystem upgrades', () => {
    expect(ROCKET_ORDER).toHaveLength(8);
    const shapes = new Set<string>();
    const heights: number[] = [];
    for (const id of ROCKET_ORDER) {
      const r = ROCKETS[id];
      expect(r.parts.map((s) => s.id)).toEqual(['fairing', 'fins', 'heatShield', 'engine']);
      expect(r.stages).toBeGreaterThanOrEqual(1);
      expect(r.heightPx).toBeGreaterThanOrEqual(185);
      expect(r.heightPx).toBeLessThanOrEqual(265);
      heights.push(r.heightPx);
      shapes.add(`${r.stages}:${r.fuelType}:${r.heightPx}:${r.bodyHalfWidth}`);
    }
    expect(shapes.size).toBe(8);
    expect(new Set(heights).size).toBeGreaterThanOrEqual(6);
    expect(ROCKETS.T1.maxAltitudeKm).toBe(80);
    expect(ROCKETS.T2.maxAltitudeKm).toBe(250);
    expect(ROCKETS.T3.maxAltitudeKm).toBe(500);
    expect(ROCKETS.T4.maxAltitudeKm).toBe(1200);
    expect(ROCKETS.T5.maxAltitudeKm).toBe(35786);
    expect(ROCKETS.T6.maxAltitudeKm).toBe(384400);
    expect(ROCKETS.T7.maxAltitudeKm).toBe(55000000);
    expect(ROCKETS.T8.maxAltitudeKm).toBeGreaterThan(55000000);
    expect(ROCKETS.T3.reusable).toBe(true);
    expect(ROCKETS.T5.reusable).toBe(true);
    expect(ROCKETS.T4.stages).toBe(3);
  });

  it('has a 24-node, 5-branch tech tree with valid acyclic prerequisites', () => {
    expect(TECHS).toHaveLength(24);
    expect(TECH_BRANCH_ORDER).toEqual(['common', 'factory', 'launch', 'cargo', 'recovery']);
    const expectedPerBranch: Record<string, number> = { common: 5, factory: 5, launch: 5, cargo: 5, recovery: 4 };
    for (const branch of TECH_BRANCH_ORDER) {
      const nodes = TECHS.filter((t) => t.branch === branch);
      expect(nodes).toHaveLength(expectedPerBranch[branch]);
      // 每组 tier 必须是从 1 起连续递增
      expect(nodes.map((t) => t.tier).sort((a, b) => a - b)).toEqual(nodes.map((_, i) => i + 1));
    }
    const visiting = new Set<string>();
    const done = new Set<string>();
    const visit = (id: string) => {
      expect(TECH_MAP[id]).toBeDefined();
      if (done.has(id)) return;
      expect(visiting.has(id)).toBe(false);
      visiting.add(id);
      for (const req of TECH_MAP[id].requires) visit(req);
      visiting.delete(id);
      done.add(id);
    };
    for (const t of TECHS) visit(t.id);
    for (const t of TECHS) expect(Object.keys(t.effects).length).toBeGreaterThan(0);
  });

  it('has 12 crew across four classes with concrete bonuses and unique ids', () => {
    expect(CREW_ORDER).toHaveLength(12);
    expect(new Set(CREW_ORDER).size).toBe(12);
    const classes = new Set(CREW_ORDER.map((id) => CREW[id].crewClass));
    expect(classes.size).toBe(4);
    for (const id of CREW_ORDER) {
      const c = CREW[id];
      expect(c.baseBonus).toBeGreaterThan(0);
      expect(c.maxLevel).toBeGreaterThanOrEqual(3);
      expect(c.recruitCash).toBeGreaterThan(0);
    }
  });

  it('has 6 station modules, 5 expeditions, and a complete contract pool', () => {
    expect(STATION_MODULE_ORDER).toHaveLength(6);
    for (const id of STATION_MODULE_ORDER) {
      const m = STATION_MODULES[id];
      expect(m.maxLevel).toBeGreaterThanOrEqual(5);
      expect(m.cashPerMin + m.sciencePerMin + m.repPerMin).toBeGreaterThan(0);
    }
    expect(EXPEDITION_ORDER).toHaveLength(5);
    for (let i = 1; i < EXPEDITION_ORDER.length; i++) {
      expect(EXPEDITIONS[EXPEDITION_ORDER[i]].requiredTons).toBeGreaterThan(EXPEDITIONS[EXPEDITION_ORDER[i - 1]].requiredTons);
    }
    for (const grade of CONTRACT_GRADES) {
      expect(CONTRACT_TEMPLATES.some((t) => t.grade === grade)).toBe(true);
    }
    expect(CONTRACT_TEMPLATES.length).toBeGreaterThanOrEqual(10);
  });

  it('R4 封版：正式经济默认生效，QA 快速通道独立开关', () => {
    expect(TESTING_ECONOMY.enabled).toBe(false);
    expect(TESTING_ECONOMY.incomeMultiplier).toBe(10);
    expect(TESTING_ECONOMY.costMultiplier).toBe(0.1);
    expect(NORMAL_ECONOMY.enabled).toBe(false);
    expect(NORMAL_ECONOMY.incomeMultiplier).toBe(0.4);
    expect(NORMAL_ECONOMY.costMultiplier).toBe(1);
    expect(QA_ECONOMY.enabled).toBe(true);
    expect(QA_ECONOMY.incomeMultiplier).toBe(10);
    expect(QA_ECONOMY.costMultiplier).toBe(0.1);
  });

  it('fresh state starts with only pad1 built and three ready contract slots', () => {
    const s = createFreshState(1735000000000, 42);
    expect(s.facilities.pad1.built).toBe(true);
    for (const id of FACILITY_ORDER.slice(1)) expect(s.facilities[id].built).toBe(false);
    expect(s.contracts).toHaveLength(3);
    expect(s.contracts.every((c) => c.status === 'active' && c.progress === 0)).toBe(true);
    expect(s.contracts.filter((c) => c.urgent)).toHaveLength(1);
    expect(s.era).toBe(1);
    expect(s.pipeline.assembledKits.T1).toBe(1);
    expect(Object.entries(s.rockets).filter(([, r]) => r.unlocked).map(([id]) => id)).toEqual(['T1']);
  });
});
