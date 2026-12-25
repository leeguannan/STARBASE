/**
 * R3 · 存档 v4 加固（完整性校验 / 写入后回读验证 / 坏档备份 / 老档平滑迁移）。
 *
 * 覆盖：
 * - v4 存档序列化 → parse 回来字段一致（deviceId 稳定、claimedOfflineUntil 持久化、ftue 进度）；
 * - 写入后回读验证成功路径；
 * - 回读校验失败 → 自动备份 <SAVE_KEY>.bad（内容等于损坏原文）+ 安全回退全新存档不抛错；
 * - 损坏 JSON（截断字符串）→ recovered + .bad 备份 + 新档可用；
 * - 校验和不匹配 → recovered + .bad 备份；
 * - v2 裸 state 旧档迁移：status 'migrated'，既有进度（claimedMilestones / 火箭 parts / claimedGoals）无损；
 * - v3 envelope 旧档迁移：status 'migrated'，进度无损。
 */
import { describe, expect, it } from 'vitest';
import { GameSimulation } from '../src/core/GameSimulation';
import { TESTING_ECONOMY } from '../src/config/economy';
import {
  SAVE_BACKUP_KEY,
  SAVE_KEY,
  backupBadSave,
  fnv1a,
  loadStateFromStorage,
  parseSave,
  saveStateToStorage,
  serializeSave,
  verifySaveEnvelope,
  type SaveStorage,
} from '../src/core/save';
import { SAVE_VERSION, createFreshState } from '../src/core/state';

const NOW = 1735000000000;
const SEED = 20250308;

/** 内存存储：模拟 wx.setStorageSync / wx.getStorageSync。 */
function memStorage(): SaveStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: (key: string) => (data.has(key) ? (data.get(key) as string) : null),
    set: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

function freshState() {
  const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
  sim.completeTutorial();
  return sim.state;
}

describe('R3 · 存档 v4 加固', () => {
  it('v4 存档序列化 → parse 回来字段一致（deviceId 稳定 / claimedOfflineUntil / ftue）', () => {
    expect(SAVE_VERSION).toBe(4);
    const state = freshState();
    state.flags.claimedOfflineUntil = NOW - 1234;
    state.flags.ftue = { enabled: false, step: 'step_launch', done: ['step_intro'], seenSeparationTip: true };

    const raw = serializeSave(state);
    const res = parseSave(raw, NOW);
    expect(res.status).toBe('loaded');
    expect(res.version).toBe(4);
    expect(res.sourceVersion).toBe(4);
    expect(res.state.deviceId).toBe(state.deviceId);
    expect(res.state.deviceId).toMatch(/^sb-[a-z0-9]+-[a-z0-9]+$/);
    expect(res.state.flags.claimedOfflineUntil).toBe(NOW - 1234);
    expect(res.state.flags.ftue).toEqual({
      enabled: false,
      step: 'step_launch',
      done: ['step_intro'],
      seenSeparationTip: true,
    });

    // 同一份存档反复读档：deviceId 稳定不漂移。
    const again = parseSave(raw, NOW + 9999);
    expect(again.state.deviceId).toBe(state.deviceId);
    expect(verifySaveEnvelope(raw)).toBe(true);
  });

  it('写入后回读验证成功路径：ok / verified / attempts=1', () => {
    const state = freshState();
    const storage = memStorage();
    const res = saveStateToStorage(state, storage, NOW);
    expect(res.ok).toBe(true);
    expect(res.status).toBe('verified');
    expect(res.verified).toBe(true);
    expect(res.attempts).toBe(1);
    expect(res.backedUp).toBe(false);
    expect(storage.get(SAVE_KEY)).toBeTruthy();
    expect(storage.get(SAVE_BACKUP_KEY)).toBeNull();

    const loaded = loadStateFromStorage(storage, NOW);
    expect(loaded.status).toBe('loaded');
    expect(loaded.state.deviceId).toBe(state.deviceId);
  });

  it('回读校验失败 → 自动备份 <key>.bad（内容等于损坏原文）+ 安全回退全新存档不抛错', () => {
    const state = freshState();
    const corrupted = '{"version":4,"savedAt":0,"checksum":"deadbeef","state":{"cash":';
    const storage = memStorage();
    // 存储层把内容截断：写进去的东西读回来必然损坏。
    storage.set = (key: string, value: string) => {
      storage.data.set(key, key === SAVE_KEY ? corrupted : value);
    };

    const res = saveStateToStorage(state, storage, NOW);
    expect(res.ok).toBe(false);
    expect(res.verified).toBe(false);
    expect(res.status).toBe('recovered');
    expect(res.attempts).toBe(2);
    expect(res.backedUp).toBe(true);
    expect(res.backupKey).toBe(SAVE_BACKUP_KEY);
    expect(storage.get(SAVE_BACKUP_KEY)).toBe(corrupted);

    // 主档已被污染：回退到全新存档，绝不抛错、绝不崩。
    const loaded = loadStateFromStorage(storage, NOW);
    expect(loaded.status).toBe('recovered');
    expect(loaded.state.cash).toBe(1600);
    expect(loaded.state.facilities.pad1.built).toBe(true);
    expect(loaded.state.deviceId).toMatch(/^sb-/);
  });

  it('损坏 JSON（截断字符串）→ recovered + .bad 备份 + 新档可用', () => {
    const storage = memStorage();
    const broken = '{"version":4,"savedAt":1735000000000,"checksum":"abc","state":{"cash":1';
    storage.set(SAVE_KEY, broken);
    const res = loadStateFromStorage(storage, NOW);
    expect(res.status).toBe('recovered');
    expect(res.backedUp).toBe(true);
    expect(storage.get(SAVE_BACKUP_KEY)).toBe(broken);
    expect(res.state.cash).toBe(1600);
    expect(res.state.facilities.pad1.built).toBe(true);
    expect(res.state.flags.ftue).toEqual({ enabled: true, step: '', done: [], seenSeparationTip: false });
    expect(res.state.flags.claimedOfflineUntil).toBe(0);
  });

  it('校验和不匹配 → recovered + .bad 备份', () => {
    const state = freshState();
    const raw = serializeSave(state);
    const env = JSON.parse(raw) as Record<string, unknown>;
    env.checksum = 'deadbeef';
    const tampered = JSON.stringify(env);

    const storage = memStorage();
    storage.set(SAVE_KEY, tampered);
    const res = loadStateFromStorage(storage, NOW);
    expect(res.status).toBe('recovered');
    expect(res.backedUp).toBe(true);
    expect(storage.get(SAVE_BACKUP_KEY)).toBe(tampered);
    expect(res.state.cash).toBe(1600);
    expect(res.notice).toContain(SAVE_BACKUP_KEY);
  });

  it('v2 裸 state 旧档迁移：status migrated，既有进度（里程碑 / 部件等级 / claimedGoals）无损', () => {
    const legacy = {
      version: 2,
      cash: 8800,
      science: 4200,
      reputation: 130,
      createdAt: NOW - 86400000,
      lastSavedAt: NOW - 3600000,
      flags: {
        claimedMilestones: [10, 20],
        claimedGoals: ['goal_a'],
        bestFlightAltitudeKm: 42,
      },
      rockets: {
        T1: { unlocked: true, parts: { engine: 7, fairing: 3, fins: 2, heatShield: 1 }, launches: 9 },
      },
      crew: {},
      station: {},
    };
    const res = parseSave(JSON.stringify(legacy), NOW);
    expect(res.status).toBe('migrated');
    expect(res.sourceVersion).toBe(2);
    expect(res.version).toBe(4);
    expect(res.state.cash).toBe(8800);
    expect(res.state.science).toBe(4200);
    expect(res.state.reputation).toBe(130);
    expect(res.state.flags.claimedMilestones).toEqual([10, 20]);
    expect(res.state.flags.claimedGoals).toEqual(['goal_a']);
    expect(res.state.flags.bestFlightAltitudeKm).toBe(42);
    expect(res.state.rockets.T1.parts.engine).toBe(7);
    expect(res.state.rockets.T1.parts.fairing).toBe(3);
    expect(res.state.rockets.T1.parts.fins).toBe(2);
    expect(res.state.rockets.T1.parts.heatShield).toBe(1);
    expect(res.state.rockets.T1.launches).toBe(9);
    // v4 新字段从旧档安全补齐
    expect(res.state.deviceId).toMatch(/^sb-/);
    expect(res.state.flags.claimedOfflineUntil).toBe(0);
    expect(res.state.flags.ftue).toEqual({ enabled: true, step: '', done: [], seenSeparationTip: false });
  });

  it('v3 envelope 旧档迁移：status migrated，进度无损', () => {
    const legacyState = {
      version: 3,
      cash: 6600,
      science: 3300,
      reputation: 88,
      lastSavedAt: NOW - 7200000,
      flags: {
        claimedMilestones: [30, 40],
        claimedGoals: ['goal_b', 'goal_c'],
      },
      rockets: {
        T1: { unlocked: true, parts: { engine: 4, fairing: 5, fins: 6, heatShield: 2 }, launches: 12 },
      },
    };
    const envelope = {
      version: 3,
      savedAt: NOW - 7200000,
      checksum: fnv1a(JSON.stringify(legacyState)),
      state: legacyState,
    };
    const res = parseSave(JSON.stringify(envelope), NOW);
    expect(res.status).toBe('migrated');
    expect(res.sourceVersion).toBe(3);
    expect(res.version).toBe(4);
    expect(res.state.cash).toBe(6600);
    expect(res.state.science).toBe(3300);
    expect(res.state.reputation).toBe(88);
    expect(res.state.flags.claimedMilestones).toEqual([30, 40]);
    expect(res.state.flags.claimedGoals).toEqual(['goal_b', 'goal_c']);
    expect(res.state.rockets.T1.parts.engine).toBe(4);
    expect(res.state.rockets.T1.parts.fairing).toBe(5);
    expect(res.state.rockets.T1.parts.fins).toBe(6);
    expect(res.state.rockets.T1.parts.heatShield).toBe(2);
    expect(res.state.rockets.T1.launches).toBe(12);
    expect(res.state.deviceId).toMatch(/^sb-/);
    expect(res.state.flags.ftue).toEqual({ enabled: true, step: '', done: [], seenSeparationTip: false });
  });

  it('坏档备份只写一次，且默认不覆盖已有 .bad', () => {
    const storage = memStorage();
    expect(backupBadSave('first-broken', storage)).toBe(true);
    expect(storage.get(SAVE_BACKUP_KEY)).toBe('first-broken');
    expect(backupBadSave('second-broken', storage)).toBe(false);
    expect(storage.get(SAVE_BACKUP_KEY)).toBe('first-broken');
    expect(backupBadSave('second-broken', storage, true)).toBe(true);
    expect(storage.get(SAVE_BACKUP_KEY)).toBe('second-broken');
  });

  it('全新存档自带 deviceId / claimedOfflineUntil / ftue 默认值', () => {
    const state = createFreshState(NOW, SEED);
    expect(state.deviceId).toMatch(/^sb-[a-z0-9]+-[a-z0-9]+$/);
    expect(state.flags.claimedOfflineUntil).toBe(0);
    expect(state.flags.ftue).toEqual({ enabled: true, step: '', done: [], seenSeparationTip: false });
  });
});
