// R1 主界面渲染取证：SE2 短屏 + 全面屏（初始态 / 中期升级态 / 更多设施折叠槽）。
// 用法：先 `node scripts/dev-web.mjs`，再 `node scripts/shot-r1.mjs`。
import { chromium } from 'playwright-core';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const EXE = process.env.CHROME_PATH || path.join(
  os.homedir(),
  'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
);
const OUT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', 'docs', 'evidence-ts-r1');
fs.mkdirSync(OUT, { recursive: true });
const PAGE_URL = process.env.SB_URL || 'http://127.0.0.1:5173/?wechatSim=1';

const browser = await chromium.launch({
  executablePath: EXE,
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});

async function shot(name, width, height, setup) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.goto(PAGE_URL, { waitUntil: 'load' });
  await page.waitForTimeout(700);
  if (setup) await page.evaluate(setup);
  await page.waitForTimeout(1400);
  await page.screenshot({ path: path.join(OUT, name + '.png') });
  const info = await page.evaluate(() => {
    const app = window.__STARBASE_DEBUG__.app;
    const d = app.debugSnapshot();
    return {
      tab: d.tab, homeTab: d.homeTab, homeFacility: d.homeFacility,
      hits: d.hits.length, toast: d.toast, cash: d.state.cash, drawer: d.drawer,
      hitIds: d.hits.map((h) => h.id),
    };
  });
  console.log(`[shot] ${name}.png ${width}x${height}@2x`, JSON.stringify({ ...info, hitIds: info.hitIds.length }), errs.join(' | '));
  if (errs.length) throw new Error('page errors: ' + errs.join(' | '));
  await ctx.close();
  return info;
}

// 1) SE2 短屏（375×667）：初始归档态
await shot('r1-se2-home', 375, 667, null);
// 2) 全面屏（390×844）：初始归档态
await shot('r1-full-home', 390, 844, null);

// 3) 全面屏：中期经营态（工厂/转运/总装/加注/回收船全部建成并升若干级），停在「发射台」页签展示三段式升级卡
const midGame = () => {
  const app = window.__STARBASE_DEBUG__.app;
  const sim = app.sim;
  sim.debugGrant({ cash: 8e6, science: 8e4, rep: 2000 });
  for (const id of ['factory', 'transport', 'vab', 'cryo', 'asds']) sim.buildFacility(id);
  sim.upgradeFacilityTrackBatch('pad1', 0, 3);
  sim.upgradeFacilityTrackBatch('pad1', 1, 2);
  sim.upgradeFacilityTrackBatch('factory', 0, 4);
  sim.upgradeFacilityTrackBatch('factory', 2, 2);
  app.openBuildingDrawer('pad1');
};
const mid = await shot('r1-full-upgrade', 390, 844, midGame);
if (!mid.hitIds.includes('home:track:pad1:0')) throw new Error('升级卡命中区缺失: home:track:pad1:0');

// 4) 全面屏：中期经营态切到「工厂」页签（观察瓶颈角标）
await shot('r1-full-factory', 390, 844, () => {
  const app = window.__STARBASE_DEBUG__.app;
  const sim = app.sim;
  sim.debugGrant({ cash: 8e6, science: 8e4, rep: 2000 });
  for (const id of ['factory', 'transport', 'vab', 'cryo', 'asds']) sim.buildFacility(id);
  sim.upgradeFacilityTrackBatch('pad1', 0, 3);
  sim.upgradeFacilityTrackBatch('factory', 0, 4);
  app.setHomeTab('factory');
});

// 5) 全面屏：展开「更多设施」折叠槽（总装 / 低温 / 深空）
await shot('r1-full-more', 390, 844, () => {
  const app = window.__STARBASE_DEBUG__.app;
  const sim = app.sim;
  sim.debugGrant({ cash: 8e6, science: 8e4, rep: 2000 });
  for (const id of ['factory', 'transport', 'vab', 'cryo', 'asds']) sim.buildFacility(id);
  app.setHomeTab('more');
  app.setHomeFacility('vab');
});

await browser.close();
console.log('[shot-r1] done ->', OUT);
