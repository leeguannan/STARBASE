import { describe, expect, it } from 'vitest';
import type { BannerEvent, GameState } from '../src/core/types';
import { createFreshState } from '../src/core/state';
import { FTUE_STEPS, ftueStepById } from '../src/config/ftue';
import {
  advanceFtue,
  completeFtueStep,
  currentFtueStep,
  ftueCompletedStepIds,
  ftueEnabled,
  ftueFlightTipNeeded,
  ftueProgress,
  ftueStepDone,
  markFtueFlightTipSeen,
  setFtueEnabled,
  syncFtueProgress,
} from '../src/core/ftue';

/** 首日链路必须覆盖的语义 id。 */
const CHAIN_IDS = [
  'build_factory',
  'upgrade_factory',
  'load_cargo',
  'first_launch',
  'open_hangar',
  'upgrade_part',
  'claim_flight',
  'flight_tips',
  'unlock_facility',
  'orbit_hint',
];

/** 干净的新档：清空发射台，便于逐步验证「装填 → 发射」链路。 */
function fresh(): GameState {
  const s = createFreshState(1_000, 42);
  const pad = s.pipeline.pads.pad1;
  pad.rocketOnPad = false;
  pad.rocketId = null;
  pad.fuelLoaded = 0;
  pad.prepProgress = 0;
  pad.buildParts = 0;
  return s;
}

function event(type: BannerEvent['type'], text = ''): BannerEvent {
  return { type, text, at: 0 };
}

describe('R3 FTUE 配置表', () => {
  it('覆盖首日链路 10 个语义 id，且 id 唯一', () => {
    expect(FTUE_STEPS.length).toBeGreaterThanOrEqual(9);
    const ids = FTUE_STEPS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of CHAIN_IDS) {
      expect(ftueStepById(id), `缺少步骤 ${id}`).toBeTruthy();
    }
  });

  it('requires 指向存在的 id，文案长度达标，锚点非空', () => {
    const ids = FTUE_STEPS.map((s) => s.id);
    for (const def of FTUE_STEPS) {
      for (const req of def.requires ?? []) {
        expect(ids, `${def.id} 的 requires 指向了不存在的 ${req}`).toContain(req);
      }
      expect(def.anchorId.length).toBeGreaterThan(0);
      expect(def.anchorId).toContain(':');
      expect([...def.title].length, `${def.id} 标题过长`).toBeLessThanOrEqual(10);
      expect([...def.body].length, `${def.id} 正文过长`).toBeLessThanOrEqual(30);
      expect(['home', 'hangar', 'missions', 'orbit', 'supplies', 'flight']).toContain(def.screen);
      // 每一步要么有状态达成条件，要么允许「知道了」手动完成。
      expect(def.completeWhen || def.manual, `${def.id} 既不会自动完成也不能手动完成`).toBeTruthy();
    }
  });
});

describe('R3 FTUE 状态机', () => {
  it('初始返回第一步，逐步完成后推进到下一步', () => {
    const s = fresh();
    expect(currentFtueStep(s)?.id).toBe('build_factory');
    completeFtueStep(s, 'build_factory');
    expect(currentFtueStep(s)?.id).toBe('upgrade_factory');
    completeFtueStep(s, 'upgrade_factory');
    expect(currentFtueStep(s)?.id).toBe('load_cargo');
    completeFtueStep(s, 'load_cargo');
    expect(currentFtueStep(s)?.id).toBe('first_launch');
    expect(ftueStepDone(s, 'first_launch')).toBe(false);
  });

  it('跳步调用（完成后面的步骤）也能正确推进', () => {
    const s = fresh();
    completeFtueStep(s, 'build_factory');
    completeFtueStep(s, 'first_launch'); // 跳过 load_cargo
    expect(ftueStepDone(s, 'first_launch')).toBe(true);
    // 更早的未完成步骤优先展示
    expect(currentFtueStep(s)?.id).toBe('upgrade_factory');
    completeFtueStep(s, 'upgrade_factory');
    expect(currentFtueStep(s)?.id).toBe('load_cargo');
  });

  it('老存档自动跳过：已造过工厂并发射过的步骤不再提示', () => {
    const s = fresh();
    s.facilities.factory.built = true;
    s.flags.firstFactoryBuilt = true;
    s.facilities.factory.tracks.speed = 1;
    s.launchesTotal = 1;
    s.flags.bestFlightAltitudeKm = 45;
    s.flags.claimedMilestones = [40];
    const pad = s.pipeline.pads.pad1;
    pad.rocketOnPad = true;
    pad.rocketId = 'T1';
    pad.fuelLoaded = 1;

    syncFtueProgress(s);
    const done = ftueProgress(s).done;
    expect(done).toContain('build_factory');
    expect(done).toContain('upgrade_factory');
    expect(done).toContain('load_cargo');
    expect(done).toContain('first_launch');
    expect(done).toContain('claim_flight');

    const cur = currentFtueStep(s);
    expect(cur?.id).not.toBe('build_factory');
    expect(cur?.id).not.toBe('upgrade_factory');
    expect(cur?.id).not.toBe('first_launch');
    expect(cur?.id).not.toBe('claim_flight');
    expect(cur?.id).toBe('open_hangar');
    expect(ftueCompletedStepIds(s)).toContain('build_factory');
  });

  it('requires 链：前置未完成时后面步骤不出现', () => {
    const s = fresh();
    expect(currentFtueStep(s)?.id).toBe('build_factory');
    completeFtueStep(s, 'build_factory');
    const cur = currentFtueStep(s);
    expect(cur?.id).toBe('upgrade_factory');
    expect(cur?.id).not.toBe('load_cargo');
    expect(cur?.id).not.toBe('first_launch');
    expect(cur?.id).not.toBe('open_hangar');

    // 跳步完成后置步骤，依然要回到未完成的最早步骤
    const s2 = fresh();
    completeFtueStep(s2, 'upgrade_factory');
    expect(currentFtueStep(s2)?.id).toBe('build_factory');
  });

  it('when 谓词不满足时该步骤不出现', () => {
    const s = fresh();
    for (const id of ['build_factory', 'upgrade_factory', 'load_cargo', 'first_launch', 'open_hangar', 'upgrade_part']) {
      completeFtueStep(s, id);
    }
    // 尚无 40km 里程碑 → claim_flight 的 when 不成立
    expect(s.flags.bestFlightAltitudeKm).toBe(0);
    const cur = currentFtueStep(s);
    expect(cur?.id).not.toBe('claim_flight');
    expect(cur?.id).toBe('flight_tips');

    // 航程达标后 claim_flight 出现
    s.flags.bestFlightAltitudeKm = 60;
    expect(currentFtueStep(s)?.id).toBe('claim_flight');
  });

  it('setFtueEnabled(false) 后不再返回任何步骤，重新开启后恢复', () => {
    const s = fresh();
    expect(currentFtueStep(s)?.id).toBe('build_factory');
    setFtueEnabled(s, false);
    expect(ftueEnabled(s)).toBe(false);
    expect(currentFtueStep(s)).toBeNull();
    expect(ftueProgress(s).step).toBe('');

    setFtueEnabled(s, true);
    expect(ftueEnabled(s)).toBe(true);
    expect(currentFtueStep(s)?.id).toBe('build_factory');
  });

  it('completeFtueStep 幂等：done 不出现重复项', () => {
    const s = fresh();
    completeFtueStep(s, 'build_factory');
    completeFtueStep(s, 'build_factory');
    completeFtueStep(s, 'build_factory');
    const done = ftueProgress(s).done;
    expect(done.filter((id) => id === 'build_factory').length).toBe(1);
    expect(done.length).toBe(new Set(done).size);
  });

  it('飞行微提示：三条都只在首次出现，标记后永久不再出现', () => {
    const s = fresh();
    expect(ftueFlightTipNeeded(s, 'separation')).toBe(true);
    markFtueFlightTipSeen(s, 'separation');
    expect(ftueFlightTipNeeded(s, 'separation')).toBe(false);
    expect(ftueProgress(s).seenSeparationTip).toBe(true);

    expect(ftueFlightTipNeeded(s, 'heat')).toBe(true);
    markFtueFlightTipSeen(s, 'heat');
    expect(ftueFlightTipNeeded(s, 'heat')).toBe(false);

    expect(ftueFlightTipNeeded(s, 'fuel')).toBe(true);
    markFtueFlightTipSeen(s, 'fuel');
    expect(ftueFlightTipNeeded(s, 'fuel')).toBe(false);

    // 重复标记不改变结果
    markFtueFlightTipSeen(s, 'separation');
    expect(ftueFlightTipNeeded(s, 'separation')).toBe(false);

    // 关闭总开关后不再弹提示
    setFtueEnabled(s, false);
    expect(ftueFlightTipNeeded(s, 'heat')).toBe(false);
  });

  it("advanceFtue 吃 'launch' 事件后 first_launch 变为完成", () => {
    const s = fresh();
    advanceFtue(s, [event('launch', '探空一号升空')]);
    expect(ftueStepDone(s, 'first_launch')).toBe(true);
    expect(ftueProgress(s).done).toContain('first_launch');

    const s2 = fresh();
    advanceFtue(s2, [event('build', '航材制造工厂建成投产')]);
    expect(ftueStepDone(s2, 'build_factory')).toBe(true);

    const s3 = fresh();
    advanceFtue(s3, [event('info', '无关事件')]);
    expect(ftueStepDone(s3, 'first_launch')).toBe(false);
  });
});
