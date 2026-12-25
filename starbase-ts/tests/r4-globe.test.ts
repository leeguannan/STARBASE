/**
 * R4 · 3D 线框蓝图地球仪的纯数学/几何单测（不依赖 DOM）。
 */
import { describe, expect, it } from 'vitest';
import {
  GLOBE_MAX_PITCH,
  GLOBE_MIN_PITCH,
  GlobeRenderer,
  formatLatLon,
  globeAnchorHit,
  globeProject,
  type GlobeAnchor,
  type GlobeFrame,
} from '../src/render/Globe';
import type { Ctx } from '../src/render/CanvasKit';

const FRAME: GlobeFrame = { cx: 300, cy: 300, r: 140, yaw: 0, pitch: 0, time: 0 };

/** 无 DOM 的 Canvas 2D 替身：只记录调用，用于验证渲染不抛错且线段数在预算内。 */
function mockCtx(): { ctx: Ctx; counts: Record<string, number> } {
  const counts: Record<string, number> = {
    moveTo: 0,
    lineTo: 0,
    stroke: 0,
    fill: 0,
    fillText: 0,
    arc: 0,
    rect: 0,
    setLineDash: 0,
  };
  const bump = (name: string): void => {
    counts[name] = (counts[name] ?? 0) + 1;
  };
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'left' as CanvasTextAlign,
    textBaseline: 'middle' as CanvasTextBaseline,
    lineCap: 'round' as CanvasLineCap,
    lineJoin: 'miter' as CanvasLineJoin,
    save: () => undefined,
    restore: () => undefined,
    beginPath: () => undefined,
    closePath: () => undefined,
    moveTo: () => bump('moveTo'),
    lineTo: () => bump('lineTo'),
    stroke: () => bump('stroke'),
    fill: () => bump('fill'),
    arc: () => bump('arc'),
    rect: () => bump('rect'),
    setLineDash: () => bump('setLineDash'),
    fillText: () => bump('fillText'),
    measureText: (text: string) => ({ width: text.length * 6 }),
  };
  return { ctx: ctx as unknown as Ctx, counts };
}

describe('R4 · 线框蓝图地球仪', () => {
  it('globeProject 对赤道/极点/任意点返回有限数，且 front 与 z 符号一致', () => {
    const cases: Array<[number, number]> = [
      [0, 0],
      [0, 90],
      [0, -179.5],
      [90, 0],
      [-90, 0],
      [89.999, 45],
      [45, 179.999],
      [-23.4, 118.1],
      [12.7, -43.2],
    ];
    for (const [lat, lon] of cases) {
      const p = globeProject(FRAME, lat, lon);
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
      expect(Number.isFinite(p.z)).toBe(true);
      expect(Number.isFinite(p.scale)).toBe(true);
      expect(p.scale).toBeGreaterThan(0);
      // front 必须与深度符号严格一致
      expect(p.front).toBe(p.z > 0);
      if (Math.abs(p.z) > 1e-9) {
        expect(Math.sign(p.z)).toBe(p.front ? 1 : -1);
      }
      // 归一化深度范围
      expect(p.z).toBeGreaterThanOrEqual(-1 - 1e-9);
      expect(p.z).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  it('globeProject 对任意经纬度组合都有限，且落在球体圆盘内', () => {
    for (let lat = -90; lat <= 90; lat += 15) {
      for (let lon = -180; lon < 180; lon += 15) {
        const p = globeProject({ ...FRAME, yaw: 0.7, pitch: 0.4 }, lat, lon);
        expect(Number.isFinite(p.x)).toBe(true);
        expect(Number.isFinite(p.y)).toBe(true);
        const dx = p.x - FRAME.cx;
        const dy = p.y - FRAME.cy;
        expect(Math.sqrt(dx * dx + dy * dy)).toBeLessThanOrEqual(FRAME.r + 1e-6);
      }
    }
  });

  it('经度相差 180° 的两点在 yaw=0 时 x 关于球心对称', () => {
    for (const pitch of [0, 0.35, -0.9]) {
      const frame: GlobeFrame = { ...FRAME, yaw: 0, pitch };
      for (const lat of [-60, -25, 0, 23.4, 70]) {
        for (const lon of [-170, -40, 10, 95, 160]) {
          const a = globeProject(frame, lat, lon);
          const b = globeProject(frame, lat, lon + 180);
          // 关于球心严格对称：(a.x - cx) === -(b.x - cx)
          expect(a.x - frame.cx).toBeCloseTo(-(b.x - frame.cx), 9);
        }
      }
    }
  });

  it('yaw=0/pitch=0 时正对相机的点是 0° 经线赤道点，其深度为 +1', () => {
    const p = globeProject(FRAME, 0, 0);
    expect(p.front).toBe(true);
    expect(p.z).toBeCloseTo(1, 9);
    // 对跖点落在同一屏幕位置但属于背面
    const back = globeProject(FRAME, 0, 180);
    expect(back.front).toBe(false);
    expect(back.z).toBeCloseTo(-1, 9);
    expect(back.x).toBeCloseTo(p.x, 9);
    expect(back.y).toBeCloseTo(p.y, 9);
  });

  it('rotateBy 改变 yaw/pitch 且 pitch 被 clamp 到 ±1.2', () => {
    const g = new GlobeRenderer();
    const yaw0 = g.yaw;
    const pitch0 = g.pitch;
    g.rotateBy(100, 50);
    expect(g.yaw).toBeCloseTo(yaw0 + 100 * 0.006, 10);
    expect(g.pitch).toBeCloseTo(pitch0 + 50 * 0.006, 10);

    g.rotateBy(0, 100000);
    expect(g.pitch).toBeCloseTo(GLOBE_MAX_PITCH, 10);
    expect(g.pitch).toBeLessThanOrEqual(GLOBE_MAX_PITCH);

    g.rotateBy(0, -100000);
    expect(g.pitch).toBeCloseTo(GLOBE_MIN_PITCH, 10);
    expect(g.pitch).toBeGreaterThanOrEqual(GLOBE_MIN_PITCH);

    // 自定义比例同样生效
    const g2 = new GlobeRenderer({ yaw: 0.2, pitch: 0.1 });
    g2.rotateBy(10, 0, 0.05);
    expect(g2.yaw).toBeCloseTo(0.2 + 0.5, 10);
    expect(g2.pitch).toBeCloseTo(0.1, 10);
  });

  it('globeAnchorHit 在锚点屏幕位置附近命中该锚点 id，远离时不命中', () => {
    const anchors: GlobeAnchor[] = [
      { id: 'alpha', label: 'ALPHA', lat: 20, lon: 40 },
      { id: 'beta', label: 'BETA', lat: -35, lon: 130 },
      { id: 'locked', label: 'LOCK', lat: 10, lon: -60, locked: true },
    ];
    const pAlpha = globeProject(FRAME, 20, 40);
    expect(pAlpha.front).toBe(true);
    expect(globeAnchorHit(FRAME, anchors, pAlpha.x, pAlpha.y)).toBe('alpha');
    expect(globeAnchorHit(FRAME, anchors, pAlpha.x + 6, pAlpha.y - 5)).toBe('alpha');
    // 远离所有锚点
    expect(globeAnchorHit(FRAME, anchors, FRAME.cx + FRAME.r + 200, FRAME.cy)).toBeNull();

    // 锁定锚点位于正面，同样可命中
    const pLocked = globeProject(FRAME, 10, -60);
    expect(globeAnchorHit(FRAME, anchors, pLocked.x, pLocked.y)).toBe('locked');
  });

  it('globeAnchorHit 不命中背面锚点（返回 null）', () => {
    const backAnchor: GlobeAnchor[] = [{ id: 'beta', label: 'BETA', lat: -35, lon: 130 }];
    const p = globeProject(FRAME, -35, 130);
    expect(p.front).toBe(false);
    expect(globeAnchorHit(FRAME, backAnchor, p.x, p.y)).toBeNull();
    // 正面锚点存在时，背面锚点也不会因为"离得近"被误命中
    const mixed: GlobeAnchor[] = [
      { id: 'beta', label: 'BETA', lat: -35, lon: 130 },
      { id: 'alpha', label: 'ALPHA', lat: 20, lon: 40 },
    ];
    expect(globeAnchorHit(FRAME, mixed, p.x, p.y)).not.toBe('beta');
  });

  it('formatLatLon 输出形如 23.4°N / 118.1°E', () => {
    expect(formatLatLon(23.4, 118.1)).toBe('23.4°N / 118.1°E');
    expect(formatLatLon(-33.9, 151.2)).toBe('33.9°S / 151.2°E');
    expect(formatLatLon(10, -70)).toBe('10.0°N / 70.0°W');
    expect(formatLatLon(0, 0)).toBe('0.0°N / 0.0°E');
    // 经度越界自动归一化到 [-180,180]
    expect(formatLatLon(0, 190)).toBe('0.0°N / 170.0°W');
  });

  it('自转：update(1) 后 yaw 增加且与 spinSpeed 一致；reset() 后 yaw 回到初值', () => {
    const g = new GlobeRenderer();
    expect(g.spinSpeed).toBeCloseTo(0.06, 10);
    const yaw0 = g.yaw;
    g.update(1);
    expect(g.yaw).toBeGreaterThan(yaw0);
    expect(g.yaw).toBeCloseTo(yaw0 + g.spinSpeed, 10);

    g.update(2);
    expect(g.yaw).toBeCloseTo(yaw0 + 3 * g.spinSpeed, 10);

    g.reset();
    expect(g.yaw).toBe(0);
    expect(g.pitch).toBe(0);

    // 自定义 spinSpeed 同样按秒计
    const g2 = new GlobeRenderer({ spinSpeed: 0.5 });
    g2.update(3);
    expect(g2.yaw).toBeCloseTo(1.5, 10);
  });

  it('draw() 在无 DOM 环境下不抛错，且描边线段数控制在 600 以内', () => {
    const { ctx, counts } = mockCtx();
    const anchors: GlobeAnchor[] = [
      { id: 'alpha', label: 'ALPHA', lat: 20, lon: 40 },
      { id: 'beta', label: 'BETA', lat: -35, lon: 130 },
      { id: 'locked', label: 'LOCK', lat: 10, lon: -60, locked: true },
      { id: 'wide', label: 'WIDE', lat: -8, lon: 25, radiusDeg: 12 },
    ];
    const g = new GlobeRenderer();
    expect(() => g.draw(ctx, { ...FRAME, time: 12.5 }, anchors)).not.toThrow();

    // 每段线贡献一次 moveTo + 一次 lineTo
    const segments = (counts.moveTo + counts.lineTo) / 2;
    expect(segments).toBeGreaterThan(100);
    expect(segments).toBeLessThanOrEqual(600);
    // 锚点标签确实被绘制
    expect(counts.fillText).toBeGreaterThanOrEqual(anchors.length);
  });

  it('draw() 支持关闭轨道环与背面锚点', () => {
    const { ctx, counts } = mockCtx();
    const g = new GlobeRenderer();
    const anchors: GlobeAnchor[] = [
      { id: 'alpha', label: 'ALPHA', lat: 20, lon: 40 },
      { id: 'beta', label: 'BETA', lat: -35, lon: 130 },
    ];
    g.draw(ctx, FRAME, anchors, { showOrbits: false, showBackAnchors: false });
    expect(counts.setLineDash).toBe(0); // 轨道环虚线没有启用
    // 背面锚点只画一个极暗小点，不画标签
    expect(counts.fillText).toBe(2); // 正面锚点：名称 + 坐标
  });
});
