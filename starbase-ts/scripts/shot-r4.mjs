/**
 * R4 封版证据截图（6 张）：
 *   01 3D 线框蓝图地球仪（地球 · 拖拽旋转 · 锚点索引 · 发射场详情）
 *   02 月球 / 火星深空挂载（月球视图 · 远征任务线）
 *   03 控制中心 · 6 大核心岗位与值守乘员
 *   04 每日轮换（7 日签到 + 30 分钟现金竞速）
 *   05 太空计划周目（本轮重置 / 新纪元永久保留）
 *   06 「欢迎回来」离线结算蓝图弹窗（50% 效率 · 4h 上限 · 领取双倍）
 *
 * 用法：
 *   npm run build:web   # 产出 dist-web（5173 端口的静态服务直接读它）
 *   node scripts/shot-r4.mjs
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
const OUT = path.resolve('..', 'docs', 'evidence-ts-r4');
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
// 造一个中后期存档：设施全开、七箭解锁、部件 12 级、空间站六舱在轨、
// 四条深空任务线完成（月球极地基地 / 火星先遣前哨已达转生资格）。
// ---------------------------------------------------------------------------
await page.evaluate(() => {
  const a = window.__STARBASE_DEBUG__.app;
  const s = a.sim.state;
  a.sim.completeTutorial();
  s.cash = 52_000_000;
  s.science = 88_000;
  s.reputation = 4_200;
  s.totalReputation = 42_000;
  s.launchesTotal = 188;
  s.launchesSucceeded = 170;
  s.launchesFailed = 12;
  for (const id of Object.keys(s.facilities)) {
    s.facilities[id].built = true;
    for (const k of Object.keys(s.facilities[id].tracks)) s.facilities[id].tracks[k] = 12;
  }
  for (const id of Object.keys(s.rockets)) {
    s.rockets[id].unlocked = true;
    for (const k of Object.keys(s.rockets[id].parts)) s.rockets[id].parts[k] = 12;
  }
  s.activeRocket = 'T5';
  for (const id of Object.keys(s.station)) {
    s.station[id].built = true;
    s.station[id].level = 8;
  }
  for (const id of Object.keys(s.expeditions)) {
    const def = { leo_constellation: 80, geo_relay: 220, lunar_base: 420, mars_outpost: 800, europa_station: 1400 }[id];
    s.expeditions[id].tons = def ? def * (id === 'europa_station' ? 0.18 : 1) : 0;
    s.expeditions[id].completed = id !== 'europa_station';
  }
  // 12 名乘员全部招募（经由真实 API，入册图鉴 + 开包资源），再自动上岗并练几级专精。
  for (const id of Object.keys(s.crew)) {
    if (!s.crew[id].recruited) a.sim.recruitCrew(id);
  }
  a.sim.autoAssignPosts();
  s.flags.trainingPoints = 40;
  for (const [id, spec] of [['lin_zhiyuan', 'throughput'], ['gu_qinglan', 'precision'], ['su_xinghe', 'safety'], ['bai_yu', 'resilience']]) {
    for (let i = 0; i < 3; i++) a.sim.trainSpecialty(id, spec);
    a.sim.upgradeCrew(id);
  }
  a.sim.assignCrewPost('bai_yu', 'recovery');
  s.flags.bestFlightAltitudeKm = 220;
  s.flags.claimedMilestones = [40, 80, 120, 140, 160];
  s.gameTimeSec = 400;
  s.lastTickAt = Date.now();
  a.sim.invalidate();
  a.stats = a.sim.stats();
  a.state = a.sim.state;
});
await page.waitForTimeout(500);

const shots = [];

// ---------------------------------------------------------------------------
// 1) 星球 · 地球仪
// ---------------------------------------------------------------------------
await page.evaluate(() => window.__STARBASE_DEBUG__.app.switchTab('missions', 'earth'));
await page.waitForTimeout(1100);
await page.screenshot({ path: path.join(OUT, '01-globe-earth.png') });
shots.push('01-globe-earth.png');

// ---------------------------------------------------------------------------
// 2) 星球 · 月球视图（深空远征挂载）
// ---------------------------------------------------------------------------
await page.evaluate(() => window.__STARBASE_DEBUG__.app.switchTab('missions', 'moon'));
await page.waitForTimeout(1100);
await page.screenshot({ path: path.join(OUT, '02-planets-moon.png') });
shots.push('02-planets-moon.png');

// ---------------------------------------------------------------------------
// 3) 控制中心 · 6 大岗位与值守乘员
// ---------------------------------------------------------------------------
await page.evaluate(() => window.__STARBASE_DEBUG__.app.switchTab('orbit', 'posts'));
await page.waitForTimeout(900);
await page.screenshot({ path: path.join(OUT, '03-control-center-posts.png') });
shots.push('03-control-center-posts.png');

// ---------------------------------------------------------------------------
// 4) 每日轮换（签到 + 现金竞速）
// ---------------------------------------------------------------------------
await page.evaluate(() => {
  const a = window.__STARBASE_DEBUG__.app;
  a.sim.claimDailySignIn();
  a.sim.startCashRace();
  a.openRotation();
});
await page.waitForTimeout(1200);
await page.screenshot({ path: path.join(OUT, '04-rotation-daily.png') });
shots.push('04-rotation-daily.png');

// ---------------------------------------------------------------------------
// 5) 太空计划周目（重置项 / 永久保留项）
// ---------------------------------------------------------------------------
await page.evaluate(() => window.__STARBASE_DEBUG__.app.switchTab('orbit', 'era'));
await page.waitForTimeout(900);
await page.screenshot({ path: path.join(OUT, '05-space-program-era.png') });
shots.push('05-space-program-era.png');

// ---------------------------------------------------------------------------
// 6) 「欢迎回来」离线结算蓝图弹窗
// ---------------------------------------------------------------------------
await page.evaluate(() => {
  const a = window.__STARBASE_DEBUG__.app;
  a.sim.applyOfflineRewards(3 * 3600 + 1200);
  a.modal = 'offline';
});
await page.waitForTimeout(900);
await page.screenshot({ path: path.join(OUT, '06-offline-welcome.png') });
shots.push('06-offline-welcome.png');

const snap = await page.evaluate(() => {
  const a = window.__STARBASE_DEBUG__.app;
  const s = a.sim.state;
  return {
    hits: a.debugSnapshot().hits.length,
    era: s.era,
    medals: s.medals,
    expeditions: Object.fromEntries(Object.entries(s.expeditions).map(([k, v]) => [k, { tons: Math.round(v.tons), completed: v.completed }])),
    station: Object.fromEntries(Object.entries(s.station).map(([k, v]) => [k, v.level])),
    offline: s.pendingOfflineReport ? { elapsedSec: s.pendingOfflineReport.elapsedSec, cash: Math.round(s.pendingOfflineReport.cash) } : null,
  };
});
console.log(JSON.stringify({ shots, snap, errs }, null, 2));
await browser.close();
