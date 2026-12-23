import { describe, expect, it } from 'vitest';
import { TESTING_ECONOMY } from '../src/config/economy';
import { FACILITIES, FACILITY_ORDER } from '../src/config/facilities';
import { ROCKETS, ROCKET_ORDER } from '../src/config/rockets';
import { GameSimulation } from '../src/core/GameSimulation';
import {
  UMBILICAL_HEIGHT_RATIO,
  rocketLeftEdgeX,
  umbilicalGeometry,
  validateRocketHeights,
} from '../src/render/RocketArt';
import { SceneRenderer } from '../src/render/SceneRenderer';
import {
  LAUNCH_ANIM_SEC,
  SCENE_GEO,
  buildSceneModel,
  computeLaunchPose,
  facilityBlueprintItems,
  facilityVisualTier,
} from '../src/render/sceneModel';
import type { Ctx } from '../src/render/CanvasKit';

const NOW = 1735000000000;

function fakeCtx(): { ctx: Ctx; calls: string[] } {
  const calls: string[] = [];
  const gradient = () => {
    const g = { addColorStop: () => undefined };
    return g;
  };
  const target: Record<string, unknown> = {};
  const handler: ProxyHandler<Record<string, unknown>> = {
    get(t, prop) {
      if (prop === 'measureText') return (text: string) => ({ width: String(text).length * 13 });
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient' || prop === 'createPattern') return gradient;
      if (prop in t) return (t as Record<PropertyKey, unknown>)[prop];
      return (..._args: unknown[]) => {
        calls.push(String(prop));
        return undefined;
      };
    },
    set(t, prop, value) {
      t[prop as string] = value;
      return true;
    },
  };
  return { ctx: new Proxy(target, handler) as unknown as Ctx, calls };
}

describe('火箭—脐带塔几何比例锁', () => {
  it('所有 8 级火箭高度均在 185–265px 逻辑画幅内', () => {
    expect(validateRocketHeights()).toBe(true);
    expect(ROCKET_ORDER).toHaveLength(8);
    for (const id of ROCKET_ORDER) {
      expect(ROCKETS[id].heightPx).toBeGreaterThanOrEqual(185);
      expect(ROCKETS[id].heightPx).toBeLessThanOrEqual(265);
    }
  });

  it.each(ROCKET_ORDER)('%s：塔高严格为火箭高度 1.08–1.18×，且双摆臂右端误差 ≤2px 贴合箭体', (id) => {
    const cx = SCENE_GEO.pad1.centerX;
    const baseY = SCENE_GEO.pad1.baseY;
    const geo = umbilicalGeometry(id, cx, baseY);
    expect(geo.tower.heightRatio).toBeCloseTo(UMBILICAL_HEIGHT_RATIO, 6);
    expect(geo.tower.heightRatio).toBeGreaterThanOrEqual(1.08);
    expect(geo.tower.heightRatio).toBeLessThanOrEqual(1.18);
    expect(geo.tower.height).toBeCloseTo(ROCKETS[id].heightPx * 1.12, 5);
    expect(geo.tower.topY).toBeLessThan(geo.rocketTopY);
    expect(geo.arms).toHaveLength(2);
    for (const arm of geo.arms) {
      const edge = rocketLeftEdgeX(id, cx, arm.localHeightFrac);
      expect(Math.abs(arm.toX - edge)).toBeLessThanOrEqual(2);
      expect(arm.gapPx).toBeLessThanOrEqual(2);
      // 摆臂在火箭箭体高度内，绝不在头锥上方空气里
      expect(arm.y).toBeGreaterThan(geo.rocketTopY);
      expect(arm.y).toBeLessThan(baseY);
      expect(arm.toX).toBeLessThan(cx);
      expect(arm.fromX).toBe(geo.tower.rightX);
      expect(arm.toX).toBeGreaterThan(arm.fromX);
    }
  });

  it('4 阶建筑视觉进化阈值：Lv.1–4 / 5–14 / 15–29 / 30+', () => {
    expect([1, 4, 5, 14, 15, 29, 30, 45, 99].map(facilityVisualTier)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 3]);
  });
});

describe('发射姿态纯垂直锁', () => {
  for (const id of ROCKET_ORDER) {
    it(`${id}：所有发射进度下 x = padCenterX、rotation 恒为 0`, () => {
      for (const p of [0, 0.05, 0.16, 0.3, 0.5, 0.8, 0.95, 1.1]) {
        const pad1 = computeLaunchPose(id, 'pad1', p, SCENE_GEO.pad1.centerX, SCENE_GEO.pad1.baseY);
        expect(pad1.x).toBe(SCENE_GEO.pad1.centerX);
        expect(pad1.rotation).toBe(0);
        expect(pad1.lift).toBeGreaterThanOrEqual(0);
        const pad2 = computeLaunchPose(id, 'pad2', p, SCENE_GEO.pad2.centerX, SCENE_GEO.pad2.baseY);
        expect(pad2.x).toBe(SCENE_GEO.pad2.centerX);
        expect(pad2.rotation).toBe(0);
      }
    });
  }
});

describe('场景模型：Stage 0 蓝图纪律', () => {
  it('开局仅 1 号坪激活，其余 6 座设施只有蓝图态，无任何浮空进度条', () => {
    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, 7);
    const model = buildSceneModel(sim.state, sim.stats().facilityLevel);
    const pad1 = model.facilities.find((f) => f.id === 'pad1');
    expect(pad1?.built).toBe(true);
    expect(pad1?.showProgressBar).toBe(true);
    expect(model.showUmbilical).toBe(false);
    expect(model.pad2Rocket).toBeNull();
    expect(model.anyUnbuiltFloatingProgress).toBe(false);
    const blueprints = model.facilities.filter((f) => f.mode === 'blueprint');
    expect(blueprints.map((f) => f.id).sort()).toEqual(
      ['asds', 'cryo', 'factory', 'pad2_deep', 'transport', 'vab'].sort(),
    );
    for (const f of blueprints) {
      expect(f.built).toBe(false);
      expect(f.showProgressBar).toBe(false);
      expect(f.tier).toBe(0);
    }
    expect(facilityBlueprintItems(sim.state)).toHaveLength(6);
    expect(facilityBlueprintItems(sim.state)).not.toContain('pad1');
  });

  it('Stage 0 与全设施点亮两种极端状态均可完整渲染，绘制调用无异常', () => {
    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, 11);
    const scene = new SceneRenderer();
    const { ctx, calls } = fakeCtx();
    scene.update(0.016, sim);
    expect(() => scene.draw(ctx, sim, { W: 1080, H: 1920, safeTop: 0, safeBottom: 0, interactive: true })).not.toThrow();
    expect(calls.length).toBeGreaterThan(200);
    expect(calls).toContain('fillText');
    expect(calls).toContain('stroke');
    expect(calls).toContain('ellipse');

    // 全设施 Lv.31（四阶外观）渲染压力
    for (const id of FACILITY_ORDER) {
      sim.state.facilities[id].built = true;
      const tracks: Record<string, number> = {};
      for (const tr of FACILITIES[id].tracks) tracks[tr.id] = 30;
      sim.state.facilities[id].tracks = tracks;
    }
    const fake2 = fakeCtx();
    scene.update(0.016, sim);
    expect(() => scene.draw(fake2.ctx, sim, { W: 1080, H: 1920, safeTop: 0, safeBottom: 0, interactive: true })).not.toThrow();
    expect(fake2.calls.length).toBeGreaterThan(600);
  });

  it('发射动画驱动 update 后摆臂在点火保持前收回、发射结束后回位', () => {
    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, 13);
    sim.debugGrant({ cash: 1e9, science: 1e9, rep: 1e6 });
    sim.state.facilities.cryo.built = true;
    sim.state.facilities.factory.built = true;
    const scene = new SceneRenderer() as unknown as {
      armRetract: number;
      update: (dt: number, s: GameSimulation) => void;
      seenLaunchSeq: number;
      launch: unknown;
    };
    scene.armRetract = 0;
    sim.state.pipeline.pads.pad1.launchQueued = true;
    sim.state.pipeline.pads.pad1.holdSec = 0.2;
    for (let i = 0; i < 60; i++) scene.update(0.05, sim);
    expect(scene.armRetract).toBeGreaterThan(0.95);
    // 注入一次发射事件，验证 1.16× 动画时长窗口内保持收回后回位
    sim.state.pipeline.pads.pad1.holdSec = 0;
    sim.state.pipeline.pads.pad1.launchQueued = false;
    sim.fx.launch = { pad: 'pad1', rocketId: 'T1', seq: 999, at: sim.state.gameTimeSec, manual: false };
    sim.fx.launchSeq = 999;
    scene.update(0.016, sim);
    expect(scene.launch).not.toBeNull();
    // 推进到动画中段
    sim.state.gameTimeSec += LAUNCH_ANIM_SEC * 0.3;
    const before = scene.armRetract;
    scene.update(0.05, sim);
    expect(scene.armRetract).toBeGreaterThan(0.9);
    // 推进到动画结束
    sim.state.gameTimeSec += LAUNCH_ANIM_SEC;
    for (let i = 0; i < 120; i++) scene.update(0.05, sim);
    expect(scene.launch).toBeNull();
    expect(scene.armRetract).toBeLessThan(before === 0 ? 0.01 : 0.2);
  });
});
