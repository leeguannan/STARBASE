import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { TESTING_ECONOMY } from '../src/config/economy';
import { GameSimulation } from '../src/core/GameSimulation';
import { SceneRenderer } from '../src/render/SceneRenderer';
import type { Ctx } from '../src/render/CanvasKit';
import { DS, R } from '../src/ui/design';

const ROOT = path.resolve(__dirname, '..');
const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function fakeCtx(): Ctx {
  const gradient = () => ({ addColorStop: () => undefined });
  const target: Record<string, unknown> = {};
  const handler: ProxyHandler<Record<string, unknown>> = {
    get(t, prop) {
      if (prop === 'measureText') return (text: string) => ({ width: String(text).length * 13 });
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return gradient;
      if (prop in t) return (t as Record<PropertyKey, unknown>)[prop];
      return () => undefined;
    },
    set(t, prop, value) {
      t[prop as string] = value;
      return true;
    },
  };
  return new Proxy(target, handler) as unknown as Ctx;
}

describe('V5.0 R1.5 极简工程蓝图界面契约', () => {
  it('设计令牌：深空底 + 翡翠绿主操作 / 科技青 / 琥珀金，全为扁平锐利微圆角', () => {
    expect(DS.bgDeep).toBe('#060C14');
    expect(DS.bgTop).toBe('#07101B');
    expect(DS.green).toBe('#17C983');
    expect(DS.cyan).toBe('#29C7E8');
    expect(DS.amber).toBe('#E5A93B');
    expect(DS.card).toBe('#0B1420');
    expect(DS.tabOn).toBe('#1BA6D6');
    for (const v of Object.values(R)) {
      if (typeof v === 'number') expect(v).toBeLessThanOrEqual(10);
    }
  });

  it('顶栏：无框三列（航程/科研/声誉 | 发射场名 + 每分钟收益 | 现金 + 线框齿轮），不再有亮黄药丸', () => {
    const chrome = read('src/ui/Chrome.ts');
    const body = chrome.slice(chrome.indexOf('export function renderTopBar'), chrome.indexOf('export function tabLocks'));
    expect(body).not.toContain('pill(');
    expect(body).toContain('每分钟收益');
    expect(body).toContain('/分钟');
    expect(body).toContain("'cash'");
    expect(body).toContain("'science'");
    expect(body).toContain("'rep'");
    expect(body).toContain("'gear'");
    expect(body).not.toContain('资金');
    expect(body).not.toContain('CASH');
    // 底栏 5 大主入口
    for (const label of ['商店', '星球', '发射场', '研发', '控制中心']) expect(chrome).toContain(`'${label}'`);
    // 顶栏避让微信胶囊：y 取 safeTop 与胶囊底部较大者
    expect(body).toContain('host.safe.capsule');
  });

  it('首页：取消亮黄主按钮与场景文字气泡，保留里程碑条 / 领取 / 4+1 页签 / 批量 / 升级卡命中区', () => {
    const home = read('src/ui/HomeScreen.ts');
    expect(home).not.toContain('home:primary');
    expect(home).not.toContain('综合点火可靠度');
    expect(home).not.toContain('drawWrappedText');
    expect(home).not.toContain('产出链诊断');
    expect(home).toContain('scene.draw');
    expect(home).toContain('scene:${next}');
    for (const id of ['home:milestone', 'home:claim-flight', 'goal:claim', 'home:tab:', 'home:more:', 'home:batch:', 'home:track:', 'home:build:', 'home:config', 'home:event']) {
      expect(home).toContain(id);
    }
    expect(home).toContain('飞行领取');
    expect(home).toContain('生产瓶颈');
    // 旧式亮黄渐变药丸（amberBright 填充 / 径向辉光）不得回流首页
    expect(home).not.toContain('amberBright');
  });

  it('场景：三层蓝图构图比例（火箭占舞台 62–74%、工厂 58%、地表线距舞台底 122px、隧道完整落在带内）', () => {
    const scene = new SceneRenderer();
    // 实测舞台带高：SE2 短屏 ≈704px、全面屏 ≈1135px
    const cases: Array<[number, number]> = [
      [1080, 704],
      [1080, 1135],
    ];
    for (const [W, bandH] of cases) {
      const bandTop = 200;
      const bandBottom = bandTop + bandH;
      const H = bandBottom + 600;
      const L = scene.layout(W, H, 0, 0, 'T1', bandTop, bandBottom);
      expect(L.bandTop).toBe(bandTop);
      expect(L.bandBottom).toBe(bandBottom);
      expect(L.groundY).toBe(bandBottom - 122);
      const rocketRatio = L.rocket.height / bandH;
      expect(rocketRatio).toBeGreaterThan(0.62);
      expect(rocketRatio).toBeLessThanOrEqual(0.74);
      // 火箭底座在舞台带内，顶部留呼吸
      expect(L.rocket.baseY).toBeLessThanOrEqual(L.groundY);
      expect(L.rocket.topY).toBeGreaterThan(L.bandTop);
      expect(L.rocket.topY - L.bandTop).toBeLessThan(bandH * 0.24);
      // 三分区落位
      expect(L.factory.x).toBeGreaterThanOrEqual(36);
      expect(L.factory.x + L.factory.w).toBeLessThan(L.rocket.towerX);
      expect(L.rocket.cx - L.rocket.towerX).toBeLessThan(L.dividerX - L.rocket.towerX);
      expect(L.rec.cx - L.rec.w / 2).toBeGreaterThan(L.dividerX);
      expect(L.rec.cx + L.rec.w / 2).toBeLessThan(L.W);
      // 地下隧道（高 54 + 读数余量）完整落在舞台带内
      const tunnelBottom = L.groundY + 24 + 54;
      expect(tunnelBottom + 30).toBeLessThanOrEqual(L.bandBottom);
    }
  });

  it('场景：无底框微字与极简线稿存在；旧的气泡标签与城市剪影已移除', () => {
    const src = read('src/render/SceneRenderer.ts');
    for (const legacy of ['drawFarSkyline', 'drawBadges', '¥18.00K', '¥500.0K', 'drawOffshore', 'drawKitTransport', 'drawCountdown', 'drawRecoveryZone']) {
      expect(src).not.toContain(legacy);
    }
    for (const modern of ['drawFactory', 'drawTunnel', 'drawRail', 'drawPad', 'drawRecoveryTower', 'drawStageLabels', 'drawBooster', 'drawDropoff']) {
      expect(src).toContain(modern);
    }
    expect(src).toContain('rgba(120,185,230,0.055)');
    expect(src).toContain('已装 ${installed}/${need}');
    expect(src).toContain('const label = `▲ Lv.${maxLv}`');
  });

  it('场景命中区：工厂 / 发射台 / 回收台在带内模式全部注册', () => {
    const sim = GameSimulation.fresh(1735000000000, TESTING_ECONOMY, 21);
    const scene = new SceneRenderer();
    const ids: string[] = [];
    scene.draw(fakeCtx(), sim, {
      W: 1080,
      H: 2337,
      safeTop: 0,
      safeBottom: 0,
      interactive: true,
      viewTop: 200,
      viewBottom: 1490,
      onHit: (h) => ids.push(h.id),
    });
    expect(ids).toContain('scene:factory');
    expect(ids).toContain('scene:pad1');
    expect(ids).toContain('scene:asds');
  });
});
