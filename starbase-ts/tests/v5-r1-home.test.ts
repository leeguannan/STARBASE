import { describe, expect, it } from 'vitest';
import { TESTING_ECONOMY } from '../src/config/economy';
import { FACILITIES, FACILITY_ORDER } from '../src/config/facilities';
import {
  HOME_TABS,
  MORE_FACILITY_LABEL,
  allTabFacilities,
  defaultHomeTab,
  homeTabDef,
  homeTabFacilities,
  homeTabOfFacility,
} from '../src/config/facilityTabs';
import { COUNTDOWN_LABELS, COUNTDOWN_MANUAL_SEC, RECOVERY_STAGE_GATE } from '../src/config/fieldOps';
import { GameSimulation } from '../src/core/GameSimulation';
import { bottleneckFacility, isBottleneckFacility } from '../src/core/bottleneck';
import { trackPreview } from '../src/core/upgradePreview';
import { parseSave, serializeSave } from '../src/core/save';
import { SceneRenderer } from '../src/render/SceneRenderer';
import type { ActiveFlight, FacilityId } from '../src/core/types';

const NOW = Date.UTC(2026, 0, 6, 9, 0, 0);

function builtMap(ids: FacilityId[]): Record<FacilityId, boolean> {
  const out = {} as Record<FacilityId, boolean>;
  for (const id of FACILITY_ORDER) out[id] = ids.includes(id);
  return out;
}

describe('V5 R1 主界面升级坞：4 常驻页签 + 1「更多设施」折叠槽', () => {
  it('四个常驻页签为 工厂/发射台/货运/回收台，折叠槽无损承接总装/低温/深空', () => {
    expect(HOME_TABS.map((t) => t.id)).toEqual(['factory', 'pad1', 'transport', 'asds', 'more']);
    expect(HOME_TABS.map((t) => t.label)).toEqual(['工厂', '发射台', '货运', '回收台', '更多设施']);
    expect(homeTabDef('more').facilities).toEqual(['vab', 'cryo', 'pad2_deep']);
    expect(homeTabFacilities('more')).toEqual(['vab', 'cryo', 'pad2_deep']);
    expect(MORE_FACILITY_LABEL.vab).toBe('垂直总装');
    expect(MORE_FACILITY_LABEL.cryo).toBe('低温农场');
    expect(MORE_FACILITY_LABEL.pad2_deep).toBe('深空发射台');
  });

  it('7 个设施全部可映射到唯一页签：前四个各自直达，其余三个落进「更多设施」', () => {
    expect(FACILITY_ORDER).toHaveLength(7);
    expect(homeTabOfFacility('factory')).toBe('factory');
    expect(homeTabOfFacility('pad1')).toBe('pad1');
    expect(homeTabOfFacility('transport')).toBe('transport');
    expect(homeTabOfFacility('asds')).toBe('asds');
    expect(homeTabOfFacility('vab')).toBe('more');
    expect(homeTabOfFacility('cryo')).toBe('more');
    expect(homeTabOfFacility('pad2_deep')).toBe('more');

    const covered = allTabFacilities();
    expect(covered).toHaveLength(7);
    expect(new Set(covered).size).toBe(7);
    for (const id of FACILITY_ORDER) {
      const tab = homeTabOfFacility(id);
      expect(homeTabFacilities(tab)).toContain(id);
    }
  });

  it('7 个设施的全部轨道都能在页签下找到（每设施 3 条，共 21 条），无遗漏', () => {
    let total = 0;
    for (const fid of allTabFacilities()) {
      const tracks = FACILITIES[fid].tracks;
      expect(tracks).toHaveLength(3);
      total += tracks.length;
      const tab = homeTabOfFacility(fid);
      expect(tab === 'more' || tab === fid).toBe(true);
    }
    expect(total).toBe(21);
  });

  it('老存档迁移：按已建成设施推断默认页签，全未建时才落回「工厂」', () => {
    expect(defaultHomeTab(builtMap([]))).toBe('factory');
    expect(defaultHomeTab(builtMap(['pad1']))).toBe('pad1');
    expect(defaultHomeTab(builtMap(['pad1', 'factory']))).toBe('factory');
    expect(defaultHomeTab(builtMap(['pad1', 'factory', 'transport', 'vab', 'cryo', 'asds', 'pad2_deep']))).toBe('factory');
    // 只有中后期设施建成（理论上的老档）：落进「更多设施」而不丢入口
    expect(defaultHomeTab(builtMap(['vab', 'cryo', 'pad2_deep']))).toBe('more');
    expect(defaultHomeTab(builtMap(['pad1', 'asds']))).toBe('pad1');
  });
});

describe('V5 R1 老存档兼容：缺失 R1 字段的旧档可无损载入', () => {
  it('旧档缺 claimedGoals / claimedMilestones 时归一化为空数组，设施轨道原地保留', () => {
    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, 3);
    sim.state.facilities.factory.built = true;
    sim.state.facilities.factory.tracks.speed = 7;
    sim.state.facilities.pad1.tracks.quality = 4;
    // 构造「真正的旧档」：字段不存在，且校验和按旧形态计算，载入后应命中原生归一化/迁移路径。
    delete sim.state.flags.claimedGoals;
    delete sim.state.flags.claimedMilestones;
    delete (sim.state.pipeline.pads.pad1 as { countdownSec?: number }).countdownSec;
    delete (sim.state.pipeline.pads.pad1 as { countdownManual?: boolean }).countdownManual;
    const raw = serializeSave(sim.state);
    const res = parseSave(raw, NOW);
    expect(['loaded', 'migrated']).toContain(res.status);
    expect(res.state).not.toBeNull();
    const st = res.state!;
    expect(st.flags.claimedGoals).toEqual([]);
    expect(st.flags.claimedMilestones).toEqual([]);
    expect(st.facilities.factory.built).toBe(true);
    expect(st.facilities.factory.tracks.speed).toBe(7);
    expect(st.facilities.pad1.tracks.quality).toBe(4);
    expect(st.pipeline.pads.pad1.countdownSec).toBe(0);
    expect(st.pipeline.pads.pad1.countdownManual).toBe(false);
    // 载入后即可继续玩：可提交点火请求
    const reloaded = new GameSimulation(st, TESTING_ECONOMY);
    expect(reloaded.requestLaunch('pad1').ok).toBe(true);
  });

  it('新档默认带空领取记录且目标/里程碑视图可查询', () => {
    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, 4);
    expect(sim.state.flags.claimedGoals).toEqual([]);
    expect(sim.state.flags.claimedMilestones).toEqual([]);
    const goals = sim.goalList();
    expect(goals.length).toBeGreaterThan(0);
    expect(goals[0].claimed).toBe(false);
  });
});

describe('V5 R1 点火倒计时与回收动画门控（≥60%）', () => {
  it('手动发射走 T-3 → T-2 → T-1 → 点火 节拍，倒计时走完前不会起飞', () => {
    expect(COUNTDOWN_LABELS).toEqual(['T-3', 'T-2', 'T-1', '点火']);
    expect(COUNTDOWN_MANUAL_SEC).toBeCloseTo(3.0, 5);
    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, 21);
    expect(sim.requestLaunch('pad1').ok).toBe(true);
    const slot = sim.state.pipeline.pads.pad1;
    expect(slot.launchQueued).toBe(true);
    expect(slot.countdownSec).toBeCloseTo(COUNTDOWN_MANUAL_SEC, 5);
    // 3 秒后仍在倒计时（先 1.6s 摆臂/保持窗口，再 3.0s 倒计时），绝不提前起飞
    sim.advance(3.0, 0.1);
    expect(slot.flight).toBeNull();
    expect(slot.countdownSec).toBeGreaterThan(0);
    // 继续推进：倒计时归零后起飞
    sim.advance(2.5, 0.1);
    expect(slot.flight).not.toBeNull();
    expect(slot.launchQueued).toBe(false);
    expect(slot.countdownSec).toBe(0);
    expect(sim.state.launchesTotal).toBe(1);
  });

  it('自动发射不占用手动倒计时（保持高频产能）', () => {
    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, 22);
    sim.setAutoLaunch(true);
    const slot = sim.state.pipeline.pads.pad1;
    // 自动发射：holdSec 到点后直接点火，countdownSec 始终为 0
    sim.advance(2.4, 0.1);
    expect(slot.countdownSec).toBe(0);
    expect(sim.state.launchesTotal).toBeGreaterThanOrEqual(1);
  });

  it('一级助推器只在飞行进度 ≥ 60%（级间分离）后才生成返航，杜绝刚起飞即回收', () => {
    expect(RECOVERY_STAGE_GATE).toBeCloseTo(0.6, 6);
    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, 31);
    const flight = {
      id: 'r1-flight', pad: 'pad1', rocketId: 'T1',
      startedAt: 0, durationSec: 100, elapsedSec: 0, success: null,
    } as unknown as ActiveFlight;
    sim.state.pipeline.pads.pad1.flight = flight;
    const scene = new SceneRenderer() as unknown as {
      update: (dt: number, s: GameSimulation) => void;
      booster: unknown;
    };
    expect(scene.booster ?? null).toBeNull();
    for (const pct of [5, 20, 40, 55, 59]) {
      flight.elapsedSec = pct;
      scene.update(0.016, sim);
      expect(scene.booster, `progress ${pct}% should not release booster`).toBeNull();
    }
    flight.elapsedSec = 60;
    scene.update(0.016, sim);
    expect(scene.booster).not.toBeNull();
  });
});

describe('V5 R1 产出链瓶颈识别', () => {
  it('瓶颈 code 精确映射到应当高亮的设施', () => {
    expect(bottleneckFacility('manual')).toBe('pad1');
    expect(bottleneckFacility('depot_full')).toBe('pad1');
    expect(bottleneckFacility('no_transport')).toBe('transport');
    expect(bottleneckFacility('transport')).toBe('transport');
    expect(bottleneckFacility('buffer_full')).toBe('transport');
    expect(bottleneckFacility('no_vab')).toBe('vab');
    expect(bottleneckFacility('vab')).toBe('vab');
    expect(bottleneckFacility('no_cryo')).toBe('cryo');
    expect(bottleneckFacility('cryo')).toBe('cryo');
    expect(bottleneckFacility('factory')).toBe('factory');
    expect(bottleneckFacility('balanced')).toBeNull();
    expect(bottleneckFacility('ok')).toBeNull();
  });

  it('只有 warn 级瓶颈才打「生产瓶颈」角标，且只落在一个设施上', () => {
    const warn = { code: 'vab', severity: 'warn' as const };
    expect(isBottleneckFacility('vab', warn)).toBe(true);
    expect(isBottleneckFacility('factory', warn)).toBe(false);
    expect(isBottleneckFacility('vab', { code: 'vab', severity: 'info' })).toBe(false);
    expect(isBottleneckFacility('vab', { code: 'balanced', severity: 'warn' })).toBe(false);
    expect(isBottleneckFacility('vab', null)).toBe(false);
  });

  it('新档：派生属性自带的瓶颈为手工装配工位，高亮落在发射坪', () => {
    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, 41);
    const s = sim.stats();
    expect(['manual', 'no_transport']).toContain(s.bottleneck.code);
    expect(isBottleneckFacility('pad1', s.bottleneck) || isBottleneckFacility('transport', s.bottleneck)).toBe(true);
    expect(isBottleneckFacility('asds', s.bottleneck)).toBe(false);
    expect(isBottleneckFacility('cryo', s.bottleneck)).toBe(false);
  });

  it('升级卡读数：当前值 → 下一档 只做纯派生，不污染真实等级', () => {
    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, 42);
    sim.state.facilities.factory.built = true;
    sim.state.facilities.factory.tracks.speed = 3;
    const pv = trackPreview(sim.state, 'factory', 0);
    expect(pv).not.toBeNull();
    expect(pv!.now).not.toBe(pv!.next);
    expect(pv!.now).toMatch(/件\/秒/);
    expect(sim.state.facilities.factory.tracks.speed).toBe(3);
    expect(trackPreview(sim.state, 'factory', 9)).toBeNull();
  });
});
