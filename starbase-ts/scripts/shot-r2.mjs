/**
 * R2 证据截图：研发页（火箭部件 / 基础设施）、飞行（起飞前 / 中段 / 结算）、里程碑列表。
 *
 * 用法：
 *   npm run build:web && npm run dev:web   # 另开一个终端
 *   node scripts/shot-r2.mjs
 */
import { chromium } from 'playwright-core';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const EXE =
  process.env.CHROME_PATH ||
  path.join(
    os.homedir(),
    'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  );
const OUT = path.resolve('..', 'docs', 'evidence-ts-r2');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: EXE,
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  locale: 'zh-CN',
  timezoneId: 'Asia/Shanghai',
});
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errs.push('console: ' + m.text());
});

await page.goto('http://127.0.0.1:5173/?wechatSim=1', { waitUntil: 'load' });
await page.waitForTimeout(600);

// ---------------------------------------------------------------------------
// 造一个中期存档：多箭解锁 + 部件已升级 + 里程碑已部分领取
// ---------------------------------------------------------------------------
await page.evaluate(() => {
  const a = window.__STARBASE_DEBUG__.app;
  const s = a.sim.state;
  a.sim.completeTutorial();
  s.cash = 52_000_000;
  s.science = 88_000;
  s.reputation = 4_200;
  s.totalReputation = 42_000;
  s.launchesTotal = 88;
  s.launchesSucceeded = 70;
  s.launchesFailed = 12;
  for (const id of Object.keys(s.facilities)) {
    s.facilities[id].built = true;
    for (const k of Object.keys(s.facilities[id].tracks)) s.facilities[id].tracks[k] = 12;
  }
  for (const id of Object.keys(s.rockets)) {
    s.rockets[id].unlocked = true;
    for (const k of Object.keys(s.rockets[id].parts)) s.rockets[id].parts[k] = 12;
  }
  s.activeRocket = 'T3';
  s.flags.bestFlightAltitudeKm = 220;
  s.flags.claimedMilestones = [40, 80, 120, 140, 160];
  // 个人历史最佳轨迹（走廊比例），用于幽灵虚影
  s.flags.bestFlightTrace = Array.from({ length: 46 }, (_, i) => Math.min(0.52, i * 0.0115));
  s.gameTimeSec = 400;
  s.lastTickAt = Date.now();
  a.sim.invalidate();
  a.stats = a.sim.stats();
  a.state = a.sim.state;
});
await page.waitForTimeout(400);

const shots = [];

// ---------------------------------------------------------------------------
// 1) 研发页 · 火箭部件
// ---------------------------------------------------------------------------
await page.evaluate(() => window.__STARBASE_DEBUG__.app.switchTab('hangar', 'rockets'));
await page.waitForTimeout(700);
await page.screenshot({ path: path.join(OUT, '01-hangar-rocket-parts.png') });
shots.push('01-hangar-rocket-parts.png');

// ---------------------------------------------------------------------------
// 2) 研发页 · 基础设施
// ---------------------------------------------------------------------------
await page.evaluate(() => window.__STARBASE_DEBUG__.app.switchTab('hangar', 'tech'));
await page.waitForTimeout(700);
await page.screenshot({ path: path.join(OUT, '02-hangar-infrastructure.png') });
shots.push('02-hangar-infrastructure.png');

// ---------------------------------------------------------------------------
// 3) 飞行 · 起飞前
// ---------------------------------------------------------------------------
await page.evaluate(() => window.__STARBASE_DEBUG__.app.startFlight(1));
await page.waitForTimeout(900);
await page.screenshot({ path: path.join(OUT, '03-flight-preflight.png') });
shots.push('03-flight-preflight.png');

// ---------------------------------------------------------------------------
// 4) 飞行 · 中段（温度条 / 燃料条 / 高度标尺 / 级间分离 / 幽灵虚影）
// ---------------------------------------------------------------------------
await page.mouse.move(195, 620);
await page.mouse.down();
await page.waitForFunction(() => {
  const a = window.__STARBASE_DEBUG__.app;
  return a.flight && a.flight.session && a.flight.session.separated === true;
}, { timeout: 40000 });
await page.waitForTimeout(420);
await page.screenshot({ path: path.join(OUT, '04-flight-ascent.png') });
shots.push('04-flight-ascent.png');

// ---------------------------------------------------------------------------
// 5) 飞行 · 结算
// ---------------------------------------------------------------------------
await page.waitForFunction(() => {
  const a = window.__STARBASE_DEBUG__.app;
  return a.flight && a.flight.session && a.flight.session.phase === 'settled';
}, { timeout: 60000 });
await page.mouse.up();
await page.waitForTimeout(1400);
await page.screenshot({ path: path.join(OUT, '05-flight-settlement.png') });
shots.push('05-flight-settlement.png');

// ---------------------------------------------------------------------------
// 6) 里程碑清单
// ---------------------------------------------------------------------------
await page.evaluate(() => {
  const a = window.__STARBASE_DEBUG__.app;
  a.exitFlight();
  a.switchTab('home');
});
await page.waitForTimeout(500);
await page.evaluate(() => {
  window.__STARBASE_DEBUG__.app.milestoneOpen = true;
});
await page.waitForTimeout(600);
await page.screenshot({ path: path.join(OUT, '06-milestone-list.png') });
shots.push('06-milestone-list.png');

const snap = await page.evaluate(() => {
  const a = window.__STARBASE_DEBUG__.app;
  const s = a.sim.state;
  return {
    tab: a.debugSnapshot().tab,
    hits: a.debugSnapshot().hits.length,
    bestKm: s.flags.bestFlightAltitudeKm,
    claimed: s.flags.claimedMilestones,
    incomeMult: a.sim.stats().incomeMult,
    parts: s.rockets.T3.parts,
  };
});
console.log(JSON.stringify({ shots, snap, errs }, null, 2));
await browser.close();
