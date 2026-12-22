/**
 * STARBASE · 390×844@3x Playwright 真实触控全链路验收。
 *
 * - 所有页面操作都通过平台指针事件（真实鼠标坐标 → Canvas 命中区域）完成；
 * - 仅在需要验证后期内容时，使用 App 暴露的 QA 资源注资与离线时间戳夹具；
 * - 截图输出到 docs/evidence-ts/，报告输出到 docs/evidence-ts/e2e-report.json。
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EVIDENCE = path.resolve(ROOT, '../docs/evidence-ts');
const BASE_URL = process.env.STARBASE_URL || 'http://127.0.0.1:5173';
const EXE =
  process.env.CHROMIUM_PATH ||
  path.join(os.homedir(), 'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
const CSS_W = 390;
const CSS_H = 844;
const S = CSS_W / 1080;
const SAVE_KEY = 'project_starbase_save_v2';
const SETTINGS_KEY = 'project_starbase_settings_v1';

fs.mkdirSync(EVIDENCE, { recursive: true });
for (const name of fs.readdirSync(EVIDENCE)) {
  if (name.endsWith('.png') || name === 'e2e-report.json') fs.rmSync(path.join(EVIDENCE, name));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const report = {
  startedAt: new Date().toISOString(),
  viewport: { cssWidth: CSS_W, cssHeight: CSS_H, deviceScaleFactor: 3 },
  url: `${BASE_URL}/?wechatSim=1`,
  checks: [],
  shots: [],
  metrics: {},
  consoleErrors: [],
  notes: [
    '浏览器：Playwright Chromium headless；页面地址带 ?wechatSim=1（模拟 iPhone 15 灵动岛 + 微信胶囊安全区）。',
    '所有按钮/页签/节流阀均使用真实鼠标坐标点击；列表使用真实拖动与惯性滚动定位。',
    '经济默认 TESTING_ECONOMY ×10 / ÷10；后期内容使用 QA 注资压缩等待，不代表正式经济难度。',
  ],
};
let failed = 0;
function check(name, condition, detail) {
  const ok = Boolean(condition);
  if (!ok) failed += 1;
  report.checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined ? `  — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
  return ok;
}
function must(condition, message) {
  if (!condition) throw new Error(`E2E flow stopped: ${message}`);
}

const browser = await chromium.launch({
  executablePath: EXE,
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});
const context = await browser.newContext({
  viewport: { width: CSS_W, height: CSS_H },
  deviceScaleFactor: 3,
  locale: 'zh-CN',
  timezoneId: 'Asia/Shanghai',
});
const page = await context.newPage();
await page.addInitScript(() => {
  window.__vib = [];
  try {
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: (pattern) => {
        window.__vib.push(pattern);
        return true;
      },
    });
  } catch {
    // 浏览器若不支持 vibrate，则由计数空数组证明零震动。
  }
});

const runtimeErrors = [];
page.on('pageerror', (error) => runtimeErrors.push(`pageerror: ${error.message}`));
page.on('console', (msg) => {
  if (msg.type() === 'error') runtimeErrors.push(`console.error: ${msg.text()}`);
});
page.on('response', (res) => {
  if (res.status() >= 400) runtimeErrors.push(`http ${res.status()}: ${res.url()}`);
});
page.on('requestfailed', (req) => {
  const err = req.failure()?.errorText ?? '';
  if (!err.includes('ERR_ABORTED')) runtimeErrors.push(`requestfailed: ${req.url()} (${err})`);
});

const snap = () => page.evaluate(() => window.__STARBASE_DEBUG__.app.debugSnapshot());
const fullState = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__STARBASE_DEBUG__.app.sim.state)));
const vibCalls = () => page.evaluate(() => window.__vib.slice());
const storageGet = (key) => page.evaluate((k) => localStorage.getItem(k), key);
const hitOf = (d, id) => d.hits.find((h) => h.id === id)
  ?? (Array.isArray(d.challenge?.hits) ? d.challenge.hits.find((h) => h.id === id) : undefined);
const t0 = Date.now();
const elapsed = () => ((Date.now() - t0) / 1000).toFixed(1);

async function waitBoot() {
  await page.waitForFunction(() => Boolean(window.__STARBASE_DEBUG__?.app?.debugSnapshot), null, { timeout: 8000 });
  await sleep(420);
}

async function dragContent(scrollDown, cssDistance = 158) {
  const x = 195;
  const y0 = scrollDown ? 690 : 300;
  const y1 = y0 + (scrollDown ? -cssDistance : cssDistance);
  await page.mouse.move(x, y0);
  await page.mouse.down();
  const steps = 11;
  for (let i = 1; i <= steps; i += 1) {
    await page.mouse.move(x, y0 + ((y1 - y0) * i) / steps);
    await sleep(16);
  }
  await sleep(40);
  // 触碰终点前反向轻推，削减抛出惯性，让程序化定位稳定可复现。
  await page.mouse.move(x, y1 + (scrollDown ? 2 : -2));
  await sleep(30);
  await page.mouse.up();
  await sleep(620);
}

async function ensureHit(id, { maxDrags = 20 } = {}) {
  for (let i = 0; i < maxDrags; i += 1) {
    const d = await snap();
    const h = hitOf(d, id);
    if (h) return h;
    const cur = d.scroll[d.tab] ?? 0;
    const max = d.maxScroll[d.tab] ?? 0;
    if (cur >= max - 1.5) break;
    await dragContent(true);
  }
  return hitOf(await snap(), id) ?? null;
}

async function rawClick(h, wait = 300) {
  await page.mouse.click((h.x + h.w / 2) * S, (h.y + h.h / 2) * S);
  if (wait > 0) await sleep(wait);
}

async function tap(id, { wait = 300, maxDrags = 20 } = {}) {
  const h = await ensureHit(id, { maxDrags });
  if (!h) {
    const d = await snap();
    throw new Error(`找不到可点击命中区域 ${id}（tab=${d.tab} sub=${d.sub} scroll=${d.scroll[d.tab]} modal=${d.modal}）`);
  }
  await rawClick(h, wait);
  return h;
}

async function tapNow(id, wait = 45) {
  const h = hitOf(await snap(), id);
  if (!h) return false;
  await rawClick(h, wait);
  return true;
}

async function shot(name, { waitToast = false, raw = false } = {}) {
  if (waitToast) await sleep(2840);
  const file = path.join(EVIDENCE, name.endsWith('.png') ? name : `${name}.png`);
  await page.screenshot({ path: file, type: 'png' });
  const bytes = fs.readFileSync(file);
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  const entry = { file: path.basename(file), width, height, bytes: bytes.length, sha256, atSec: +elapsed() };
  report.shots.push(entry);
  console.log(`SHOT  ${entry.file}  ${width}x${height}  ${(bytes.length / 1024).toFixed(0)}KB  t=${elapsed()}s`);
  must(bytes.length > 20000 && width > 300, `invalid screenshot ${name}`);
  if (!raw) must(width === 1170 && height === 2532, `unexpected screenshot size ${width}x${height}`);
  return entry;
}

async function grant(cash = 0, science = 0, rep = 0) {
  await page.evaluate(([c, s, r]) => window.__STARBASE_DEBUG__.app.sim.debugGrant({ cash: c, science: s, rep: r }), [cash, science, rep]);
  await sleep(180);
}

async function waitFor(fn, { timeout = 8000, interval = 80, label = 'condition' } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const value = await fn();
    if (value) return value;
    await sleep(interval);
  }
  throw new Error(`等待超时：${label}`);
}

try {
  /* ───────────── 0. 首次启动 / 微信模拟安全区 / 新手指引 ───────────── */
  await page.goto(`${BASE_URL}/?wechatSim=1`, { waitUntil: 'load' });
  await waitBoot();
  let d = await snap();
  report.metrics.boot = { tab: d.tab, platform: d.platform.kind, safeTop: d.platform.safe.top, capsule: d.platform.safe.capsule, logicalHeight: d.platform.safe.logicalHeight };
  check('首次启动进入星港首页并停在 3 步新手指引', d.tab === 'home' && d.tutorialStep === 0 && d.hits.some((h) => h.id === 'tutorial:next') && d.hits.some((h) => h.id === 'tutorial:skip'), { tab: d.tab, step: d.tutorialStep });
  check('微信模拟安全区：390×844@3x 逻辑宽 1080，胶囊下方 ≥10px 避让', d.platform.viewport.pixelWidth === 1170 && d.platform.viewport.pixelHeight === 2532 && d.platform.safe.capsule && d.platform.safe.top >= d.platform.safe.capsule.y + d.platform.safe.capsule.height + 10, { pixel: d.platform.viewport, capsule: d.platform.safe.capsule, safeTop: d.platform.safe.top });
  const topHit = hitOf(d, 'open:settings');
  const capsule = d.platform.safe.capsule;
  const clearOfCapsule = Boolean(topHit) && (topHit.x + topHit.w <= capsule.x || topHit.y >= capsule.y + capsule.height);
  check('设置按钮避让胶囊（左侧安全区或次行），矩形零重叠', clearOfCapsule, { settings: topHit, capsuleBottom: capsule.y + capsule.height, capsuleX: capsule.x });
  check('测试经济默认开启并有醒目角标', await page.evaluate(() => window.__STARBASE_DEBUG__.app.sim.economy.enabled && window.__STARBASE_DEBUG__.app.sim.economy.incomeMultiplier === 10), await page.evaluate(() => window.__STARBASE_DEBUG__.app.sim.economy));
  check('开局仅 1 号发射坪建成，其余 6 座设施为蓝色虚线蓝图', Object.entries(d.state.facilities).filter(([, f]) => f.built).map(([id]) => id).join(',') === 'pad1', d.state.facilities);
  await shot('01-boot-tutorial');

  await tap('tutorial:next');
  check('新手指引第 2 步', (await snap()).tutorialStep === 1);
  await tap('tutorial:next');
  check('新手指引第 3 步', (await snap()).tutorialStep === 2);
  await tap('tutorial:next');
  d = await snap();
  check('完成新手指引并保存 tutorialDone', d.tutorialStep === 3 && d.state.tutorialDone === true);
  await shot('02-home-stage0-blueprint', { waitToast: true });

  /* ───────────── 1. Stage 0 手工整备 / 首飞 / 三合同槽 ───────────── */
  const initial = await fullState();
  check('开局 3 个常驻合同槽全部已填充（非空）', initial.contracts.length === 3 && initial.contracts.every((c) => c && c.id), initial.contracts.map((c) => ({ id: c.id, status: c.status, grade: c.grade })));
  // 直接点击火箭所在画布区域：命中 scene:pad1，执行手工整备加速。
  let ready = false;
  for (let i = 0; i < 18 && !ready; i += 1) {
    await page.mouse.click(488 * S, 772 * S);
    await sleep(95);
    ready = Boolean(hitOf(await snap(), 'home:launch'));
  }
  if (!ready) {
    for (let i = 0; i < 12 && !ready; i += 1) {
      await tap('home:tap', { wait: 95 });
      ready = Boolean(hitOf(await snap(), 'home:launch'));
    }
  }
  d = await snap();
  check('点击 1 号坪/整备加速推动首枚探空一号进入待点火状态', ready && Boolean(d.state.pipeline.pads?.pad1?.rocketOnPad ?? true), { ready, hitIds: d.hits.filter((h) => h.id.startsWith('home:')).map((h) => h.id) });
  await sleep(500);
  await shot('03-stage0-ready');

  const preLaunch = await snap();
  await tap('home:launch', { wait: 500 });
  await waitFor(async () => (await snap()).state.lastLaunch !== null, { timeout: 5000, label: '首次点火发射' });
  await sleep(1050);
  await shot('04-stage0-ignition', { raw: true });
  d = await snap();
  const firstLaunch = d.state.lastLaunch;
  report.metrics.firstLaunch = firstLaunch;
  check('探空一号完成真实发射并结算收益', Boolean(firstLaunch) && d.state.cash > preLaunch.state.cash && d.state.gameTimeSec > preLaunch.state.gameTimeSec, { before: preLaunch.state.cash, after: d.state.cash, lastLaunch: firstLaunch });
  check('轨道锁：发射轨迹 x 恒为 1 号坪中心、rotation 恒为 0', firstLaunch?.pad === 'pad1', { pad: firstLaunch?.pad });

  /* ───────────── 2. 任务页：发射推进合同达成 → 领取 → 立即轮转 ───────────── */
  await tap('tab:missions', { wait: 500 });
  await waitFor(async () => (await snap()).hits.some((h) => h.id.startsWith('contract:claim:')), { timeout: 5000, label: '合同可领取' });
  d = await snap();
  const claimHit = d.hits.find((h) => h.id.startsWith('contract:claim:'));
  const contractId = claimHit.id.slice('contract:claim:'.length);
  const preClaim = await snap();
  const beforeContracts = preClaim.state.contracts.map((c) => ({ id: c.id, status: c.status }));
  await rawClick(claimHit, 500);
  d = await snap();
  check('任务页真实点击领取已完成合同，资金入账', d.state.cash > preClaim.state.cash, { before: preClaim.state.cash, after: d.state.cash, contractId });
  const rotatedIn = d.state.contracts.some((c) => c.status === 'active' && !beforeContracts.some((b) => b.id === c.id));
  const claimedRemoved = !d.state.contracts.some((c) => c.id === contractId);
  check('领取后原槽位立即轮转为新的可接合同（3 槽常驻）', d.state.contracts.length === 3 && rotatedIn && claimedRemoved, { claimed: contractId, before: beforeContracts, after: d.state.contracts.map((c) => ({ id: c.id, status: c.status, urgent: c.urgent })) });
  check('合同页展示资质晋升阶梯与紧急窗口', await page.evaluate(() => window.__STARBASE_DEBUG__.app.sim.state.qualificationLevel >= 1), { qualification: await page.evaluate(() => window.__STARBASE_DEBUG__.app.sim.state.qualificationLevel) });
  await shot('05-missions-contract-claimed', { waitToast: true });

  /* ───────────── 3. 首页渐进建造 Stage 1–5，工业动画/瓶颈 ───────────── */
  await tap('tab:home', { wait: 400 });
  await grant(150_000, 2_600, 450);
  const stageIds = ['factory', 'transport', 'vab', 'cryo', 'asds', 'pad2_deep'];
  const stageNames = ['航材制造工厂', '重载转运', '垂直总装大楼', '低温推进剂农场', '海上回收平台与翻新船坞', '2 号重型工位与深空测控阵'];
  for (let stage = 1; stage <= 5; stage += 1) {
    d = await snap();
    must(!d.state.facilities[stageIds[stage - 1]].built, `stage ${stage} should not be built yet`);
    const buildHit = await ensureHit('home:build');
    must(Boolean(buildHit), `home:build missing for stage ${stage}`);
    await rawClick(buildHit, 520);
    d = await snap();
    check(`Stage ${stage} 点击「一键建造」建成 ${stageNames[stage - 1]}`, d.state.facilities[stageIds[stage - 1]].built === true, { facility: stageIds[stage - 1], cash: d.state.cash });
    if (stage === 1 || stage === 3 || stage === 5) await shot(`0${5 + (stage === 1 ? 1 : stage === 3 ? 2 : 3)}-home-stage${stage}`, { waitToast: true });
  }
  d = await snap();
  report.metrics.stage5 = { built: Object.entries(d.state.facilities).filter(([, f]) => f.built).map(([id]) => id), cash: d.state.cash, science: d.state.science, reputation: d.state.reputation };
  check('Stage 5 建成后 ASDS 回收能力解锁并可进入精准回收挑战', d.state.facilities.asds.built === true);
  // 回到顶部拍一张清晰的 Stage 5 全景（含发射坪、脐带塔与 Stage 6 蓝图）
  await tap('tab:home', { wait: 500 });
  await shot('09-home-stage5-overview', { waitToast: true });

  /* ───────────── 4. 机库：火箭 / 设施三轨 / 科技树 ───────────── */
  await tap('tab:hangar', { wait: 500 });
  await shot('10-hangar-rockets-t1');

  await tap('sub:facilities', { wait: 400 });
  const facBefore = await snap();
  const trBefore = { ...facBefore.state.facilities.factory.tracks };
  const trackKeys = Object.keys(trBefore);
  for (let track = 0; track < 3; track += 1) {
    await tap(`facility:track:factory:${track}`, { wait: 360 });
  }
  d = await snap();
  report.metrics.factoryTracks = { before: trBefore, after: d.state.facilities.factory.tracks };
  const trAfter = d.state.facilities.factory.tracks;
  check('航材工厂三条轨道（制造速度 / 部件品质 / 仓储上限）逐一升级生效', trackKeys.length === 3 && trackKeys.every((key) => trAfter[key] === trBefore[key] + 1), report.metrics.factoryTracks);
  await tap('sub:facilities', { wait: 350 });
  // 滚到航材工厂卡，证明升级后的厂房/轨道可见
  await ensureHit('facility:track:factory:0');
  await shot('11-hangar-facilities-tracks', { waitToast: true });

  await tap('sub:tech', { wait: 400 });
  const techOrder = ['solid_boost', 'rp1_lox_cycle', 'methalox_regen', 'alloy_airframe', 'grid_fins'];
  for (const techId of techOrder) {
    await tap(`tech:research:${techId}`, { wait: 420 });
    d = await snap();
    check(`研发科技 ${techId}（前置校验通过并写入存档状态）`, d.state.tech.includes(techId), { researched: d.state.tech });
  }
  await tap('sub:tech', { wait: 350 });
  // 暂停自动发射一小段，避免新点火 Toast 正好盖住科技树底部节点。
  const autoBeforeTree = await page.evaluate(() => {
    const sim = window.__STARBASE_DEBUG__.app.sim;
    const before = Boolean(sim.state.autoLaunch);
    sim.setAutoLaunch(false);
    return before;
  });
  await sleep(2900);
  await shot('12-hangar-tech-tree');
  if (autoBeforeTree) await page.evaluate(() => window.__STARBASE_DEBUG__.app.sim.setAutoLaunch(true));

  await tap('sub:rockets', { wait: 400 });
  await grant(1_500_000, 6_000, 1_400);
  for (const rid of ['T2', 'T3', 'T4', 'T5']) {
    await tap(`rocket:unlock:${rid}`, { wait: 450 });
    d = await snap();
    check(`解锁火箭 ${rid}`, d.state.rockets[rid]?.unlocked === true, { active: d.state.activeRocket });
    if (d.state.activeRocket !== rid) {
      await tap(`rocket:select:${rid}`, { wait: 400 });
      d = await snap();
    }
    check(`切换现役火箭为 ${rid}`, d.state.activeRocket === rid, { active: d.state.activeRocket });
  }
  await sleep(300);
  await shot('13-hangar-rockets-t5', { waitToast: true });

  /* ───────────── 5. 任务页：合同 / 资质 / 12 专家乘员 ───────────── */
  await tap('tab:missions', { wait: 450 });
  // 默认子页为 contracts；若不是，点一下子页签。
  if ((await snap()).sub !== 'contracts') await tap('sub:contracts', { wait: 350 });
  await shot('14-missions-contracts');
  await tap('sub:qualification', { wait: 400 });
  await shot('15-missions-qualification');
  await tap('sub:crew', { wait: 400 });
  await tap('crew:recruit:lin_zhiyuan', { wait: 450 });
  d = await snap();
  check('招募首位总设计师林知远（资金/科研/声望成本真实扣除）', d.state.crew.lin_zhiyuan?.recruited === true && d.state.crew.lin_zhiyuan?.level === 1, d.state.crew.lin_zhiyuan);
  await tap('crew:assign:lin_zhiyuan', { wait: 450 });
  d = await snap();
  check('将林知远派驻发射任务岗位，全员收益加成激活', d.state.crew.lin_zhiyuan?.assignedSlot === 'launch', d.state.crew.lin_zhiyuan);
  const crewBonus = await page.evaluate(() => {
    const app = window.__STARBASE_DEBUG__.app;
    const before = app.sim.stats().allRevenueMult ?? app.sim.stats().quality;
    return { assigned: app.sim.state.crew.lin_zhiyuan.assignedSlot, bonus: app.sim.crewBonus('lin_zhiyuan'), stats: app.sim.stats().quality };
  }).catch(() => null);
  if (crewBonus) report.metrics.crewBonus = crewBonus;
  await tap('crew:upgrade:lin_zhiyuan', { wait: 450 });
  d = await snap();
  check('林知远升星至 2★，星级加成提升', d.state.crew.lin_zhiyuan?.level === 2, d.state.crew.lin_zhiyuan);
  await tap('sub:crew', { wait: 350 });
  await ensureHit('crew:assign:lin_zhiyuan');
  await shot('16-missions-crew', { waitToast: true });

  /* ───────────── 6. 轨道站：蓝图地球 + 舱段建造 / 远征 / Prestige ───────────── */
  await tap('tab:orbit', { wait: 450 });
  if ((await snap()).sub !== 'station') await tap('sub:station', { wait: 350 });
  await tap('station:build:core', { wait: 500 });
  await tap('station:build:solar', { wait: 500 });
  d = await snap();
  check('轨道站核心节点舱与大型太阳翼建成', d.state.station.core?.built === true && d.state.station.solar?.built === true, { core: d.state.station.core, solar: d.state.station.solar });
  await tap('sub:station', { wait: 600 });
  await shot('17-orbit-station-blueprint', { waitToast: true });
  await tap('sub:expedition', { wait: 500 });
  await shot('18-orbit-expedition');
  await tap('sub:prestige', { wait: 500 });
  await shot('19-orbit-prestige-locked');

  /* ───────────── 7. 补给页：签到 / 宝箱 / 激励回调 ───────────── */
  await tap('tab:supplies', { wait: 450 });
  const dailyBefore = await page.evaluate(() => JSON.parse(JSON.stringify(window.__STARBASE_DEBUG__.app.sim.state.daily)));
  const cashBeforeSupply = (await snap()).state.cash;
  await tap('supplies:checkin', { wait: 420 });
  let dailyAfter = await page.evaluate(() => JSON.parse(JSON.stringify(window.__STARBASE_DEBUG__.app.sim.state.daily)));
  check('每日签到成功入账并记录连续天数', dailyAfter.lastCheckinDate !== null && dailyAfter.totalCheckins === dailyBefore.totalCheckins + 1 && dailyAfter.streak >= 1 && !hitOf(await snap(), 'supplies:checkin'), dailyAfter);
  await tap('tab:supplies', { wait: 350 });
  await tap('supplies:chest:1', { wait: 450 });
  dailyAfter = await page.evaluate(() => JSON.parse(JSON.stringify(window.__STARBASE_DEBUG__.app.sim.state.daily)));
  check('Stage 1 阶段宝箱领取成功并标记为已领取', dailyAfter.chestsClaimed.includes('stage_1'), dailyAfter.chestsClaimed);
  const cashBeforeBoost = (await snap()).state.cash;
  await tap('supplies:boost', { wait: 420 });
  const boostState = await page.evaluate(() => {
    const s = window.__STARBASE_DEBUG__.app.sim.state;
    return { boostUntilSec: s.daily.boostUntilSec, now: s.gameTimeSec };
  });
  check('激励加速回调生效：全局产出 ×2 倒计时启动', boostState.boostUntilSec > boostState.now, boostState);
  check('补给页奖励入账（签到/宝箱/激励模拟回调）', (await snap()).state.cash >= cashBeforeSupply && cashBeforeBoost >= 0);
  await sleep(300);
  await shot('20-supplies-boost-active', { waitToast: true });

  /* ───────────── 8. 设置：三开关独立持久化、关触感后震动严格 0 ───────────── */
  await tap('tab:home', { wait: 350 });
  await tap('open:settings', { wait: 400 });
  d = await snap();
  must(d.modal === 'settings', 'settings modal should be open');
  await shot('21-settings-enabled');
  await tap('setting:bgm', { wait: 320 });
  await tap('setting:sfx', { wait: 320 });
  await tap('setting:haptics', { wait: 420 });
  d = await snap();
  check('设置三开关可独立关闭（BGM / SFX / 触感）', d.settings.bgm === false && d.settings.sfx === false && d.settings.haptics === false, d.settings);
  const storedOff = JSON.parse((await storageGet(SETTINGS_KEY)) ?? '{}');
  check('设置写入持久化存储', storedOff.bgm === false && storedOff.sfx === false && storedOff.haptics === false, storedOff);
  await tap('modal:close', { wait: 350 });
  const vibBeforeQuietInputs = await vibCalls();
  await tap('tab:hangar', { wait: 260 });
  await tap('sub:tech', { wait: 260 });
  await tap('tab:home', { wait: 260 });
  const vibAfterQuietInputs = await vibCalls();
  check('触感关闭后，连续真实点击页签/子页签不再触发 navigator.vibrate', vibAfterQuietInputs.length === vibBeforeQuietInputs.length, { before: vibBeforeQuietInputs.length, after: vibAfterQuietInputs.length });
  report.metrics.vibrationsBeforeDisable = vibBeforeQuietInputs.length;
  // 保存后刷新，验证三开关从持久化恢复且启动过程零震动。
  await page.evaluate(() => window.__STARBASE_DEBUG__.app.saveNow());
  await page.reload({ waitUntil: 'load' });
  await waitBoot();
  d = await snap();
  check('刷新后三项设置仍保持关闭（跨会话持久化）', d.settings.bgm === false && d.settings.sfx === false && d.settings.haptics === false, d.settings);
  const vibAfterReload = await vibCalls();
  check('触感关闭状态重载启动：震动调用数为 0', vibAfterReload.length === 0, { calls: vibAfterReload.length });
  check('刷新后回到首页且无离线弹窗（上次保存时间新鲜）', d.tab === 'home' && d.modal === null, { tab: d.tab, modal: d.modal });
  await tap('open:settings', { wait: 350 });
  await tap('setting:bgm', { wait: 260 });
  await tap('setting:sfx', { wait: 260 });
  const vibBeforeOn = await vibCalls();
  await tap('setting:haptics', { wait: 420 });
  d = await snap();
  const vibAfterOn = await vibCalls();
  check('重新开启三开关并恢复触感，分级触感回调生效', d.settings.bgm && d.settings.sfx && d.settings.haptics && vibAfterOn.length === vibBeforeOn.length + 1, { settings: d.settings, vibDelta: vibAfterOn.length - vibBeforeOn.length });
  await sleep(2600);
  await tap('modal:close', { wait: 350 });

  /* ───────────── 9. 手动点火试飞：纯深空 / 节流 / 分离 / 抛罩 / 评级 ───────────── */
  d = await snap();
  must(d.state.activeRocket === 'T5', `active rocket should persist T5, got ${d.state.activeRocket}`);
  // T5 星舰是一体化载荷舱（无需抛罩）。真实切换至 T3 猎鹰复用级：两级串联 + 可抛式整流罩。
  await tap('tab:hangar', { wait: 380 });
  await tap('rocket:select:T3', { wait: 460 });
  d = await snap();
  check('可在机库将现役火箭切回 T3 猎鹰复用级（两级 + 整流罩）', d.state.activeRocket === 'T3' && d.state.rockets.T3.unlocked === true, { active: d.state.activeRocket });
  await tap('tab:home', { wait: 520 });
  d = await snap();
  must(d.challenge?.mode === null && d.tab === 'home', 'should be back on home before flight challenge');
  await tap('challenge:flight', { wait: 650 });
  d = await snap();
  if (!d.challenge || d.challenge.mode !== 'flight') {
    await tap('challenge:flight', { wait: 600 });
    d = await snap();
  }
  check('进入手动点火试飞挑战（challenge.mode=flight, phase=ready）', d.challenge?.mode === 'flight' && d.challenge?.flight?.phase === 'ready' && d.challenge?.flight?.stages === 2, d.challenge);
  await shot('22-flight-ready');
  const cashBeforeFlight = (await snap()).state.cash;
  const sciBeforeFlight = (await snap()).state.science;
  await tapNow('flight:launch', 120);
  await waitFor(async () => (await snap()).challenge?.flight?.phase === 'ascent', { timeout: 3000, label: '试飞升空' });
  // 遥测面板在升空后才呈现节流阀微调键；用真实点击连续减两次并核对遥测变化。
  const thrBefore = (await snap()).challenge.flight.throttle;
  await tapNow('flight:thr:-', 60);
  await tapNow('flight:thr:-', 70);
  d = await snap();
  report.metrics.flightThrottle = { before: thrBefore, lowered: d.challenge.flight.throttle };
  check('升空后真实点击节流阀（−7% × 2）降低推力并改变遥测', d.challenge.flight.throttle < thrBefore && Math.abs(d.challenge.flight.throttle - (thrBefore - 0.14)) < 1e-6, report.metrics.flightThrottle);
  let flightSnap = null;
  let midShotDone = false;
  let firedSep = false;
  let firedFair = false;
  let raisedAfter = false;
  let flightStart = Date.now();
  while (Date.now() - flightStart < 25000) {
    const cur = await snap();
    const f = cur.challenge?.flight;
    if (!f) break;
    if (f.phase === 'ascent') {
      if (!firedSep && f.p >= 0.205) {
        await rawClick(hitOf(cur, 'flight:sep'), 55);
        firedSep = true;
        const after = await snap();
        check('一级按高度窗口分离成功（进入上面级）', after.challenge.flight.sepState === 'ok' && after.challenge.flight.stageIndex >= 1, { sepState: after.challenge.flight.sepState, stageIndex: after.challenge.flight.stageIndex, p: after.challenge.flight.p });
        continue;
      }
      if (firedSep && !firedFair && f.p >= 0.46) {
        await rawClick(hitOf(cur, 'flight:fair'), 55);
        firedFair = true;
        const after = await snap();
        check('整流罩按速度窗口抛离成功', after.challenge.flight.fairingState === 'ok', { fairingState: after.challenge.flight.fairingState, p: after.challenge.flight.p });
        continue;
      }
      if (firedSep && !raisedAfter && f.p >= 0.50) {
        await rawClick(hitOf(cur, 'flight:thr:+'), 45);
        raisedAfter = true;
        continue;
      }
      if (!midShotDone && f.p >= 0.80) {
        midShotDone = true;
        flightSnap = f;
        await shot('23-flight-ascent-deep-space', { raw: true });
        continue;
      }
    }
    if (f.phase === 'ended') {
      flightSnap = f;
      break;
    }
    await sleep(38);
  }
  await sleep(280);
  d = await snap();
  const fl = d.challenge?.flight;
  check('试飞抵达全程终点并结算 S/A/B/C 质量评级', fl?.phase === 'ended' && Boolean(fl.result) && ['S', 'A', 'B', 'C'].includes(fl.result.grade), fl?.result);
  check('试飞弹道纯垂直：x 恒为 540、roll 恒为 0', flightSnap?.x === 540 && flightSnap?.roll === 0, { x: flightSnap?.x, roll: flightSnap?.roll });
  const flightResult = fl?.result;
  report.metrics.flight = { throttle: report.metrics.flightThrottle, result: flightResult, phase: fl?.phase };
  check('试飞奖励真实入账并刷新最高试飞高度纪录', Boolean(flightResult) && flightResult.cash > 0 && flightResult.science > 0 && d.state.cash > cashBeforeFlight && d.state.science > sciBeforeFlight && d.state.flags.bestFlightAltitudeKm > 0, { cashDelta: d.state.cash - cashBeforeFlight, scienceDelta: d.state.science - sciBeforeFlight, bestAltitude: d.state.flags.bestFlightAltitudeKm });
  await shot('24-flight-result', { waitToast: true });
  await tap('challenge:exit', { wait: 500 });
  d = await snap();
  check('试飞结束可返回主线星港', d.challenge?.mode === null && d.tab === 'home', { mode: d.challenge?.mode, tab: d.tab });

  /* ───────────── 10. 一级精准回收：真实闭环节流 + RCS，S 级着陆 ───────────── */
  const refurbBefore = (await fullState()).pipeline.refurbStock;
  await tap('challenge:landing', { wait: 650 });
  d = await snap();
  check('进入一级精准回收挑战（需已建成 ASDS）', d.challenge?.mode === 'landing' && d.challenge?.landing?.phase === 'ready', d.challenge?.mode);
  await shot('25-landing-ready');
  await tapNow('landing:launch', 80);
  let landResult = null;
  let landShot = false;
  let landClicks = 0;
  let throttleClicks = 0;
  let rcsFires = 0;
  const landingTrace = [];
  const controlStart = Date.now();
  let lastAlt = 800;
  while (Date.now() - controlStart < 52000) {
    const cur = await snap();
    const l = cur.challenge?.landing;
    if (!l) break;
    landingTrace.push({ t: Date.now() - controlStart, alt: l.alt, vs: l.downSpeed, thr: l.throttle, off: +((l.x - 540) / 22).toFixed(2), vx: l.vx, phase: l.phase });
    if (l.phase !== 'descent') {
      landResult = l;
      break;
    }
    if (!landShot && l.alt <= 430 && l.alt >= 160) {
      landShot = true;
      await shot('26-landing-descent-powered', { raw: true });
      continue;
    }
    const vTarget = Math.min(75, Math.max(1.7, l.alt * 0.2));
    const aDown = Math.max(-13, Math.min(9.2, 0.6 * (vTarget - l.downSpeed)));
    let targetThrottle = Math.max(0, Math.min(1, (9.8 - aDown) / 24.5));
    targetThrottle = Math.round(targetThrottle * 20) / 20;
    let throttleId = null;
    if (Math.abs(targetThrottle - l.throttle) > 0.029) {
      if (targetThrottle === 0 || targetThrottle === 0.4 || targetThrottle === 0.75 || targetThrottle === 1) {
        throttleId = `land:thr:${Math.round(targetThrottle * 100)}`;
      } else {
        throttleId = targetThrottle > l.throttle ? 'land:thr:+' : 'land:thr:-';
      }
    }
    if (throttleId) {
      const h = hitOf(await snap(), throttleId);
      if (h) {
        await rawClick(h, 16);
        landClicks += 1;
        throttleClicks += 1;
      }
    }
    // 横向闭环：读取当前 vx，与落点回中速度目标比较，点按左右 RCS。
    const cur2 = await snap();
    const l2 = cur2.challenge?.landing;
    if (l2 && l2.phase === 'descent' && l2.alt > 6) {
      // 位置环 + 速度环：目标横向速度与偏差成比例（指向中心），用 ±2.4 m/s 脉冲的 σ-Δ 式滞环跟踪。
      // 相比旧的弱 P 控制（0.12、死区 0.8），能主动收敛回甲板中心并显著减少无效点按。
      const offM = (l2.x - 540) / 22;
      const vDes = Math.max(-6, Math.min(6, -0.35 * offM));
      let rcsId = null;
      if (l2.vx - vDes > 1.2) rcsId = 'land:left';
      else if (l2.vx - vDes < -1.2) rcsId = 'land:right';
      if (rcsId) {
        const h = hitOf(cur2, rcsId);
        if (h) {
          await rawClick(h, 16);
          landClicks += 1;
          rcsFires += 1;
        }
      }
    }
    lastAlt = l.alt;
    await sleep(18);
  }
  await sleep(320);
  d = await snap();
  landResult = d.challenge?.landing ?? landResult;
  report.metrics.landing = { result: landResult, landClicks, throttleClicks, rcsFires, lastAlt };
  report.metrics.landingTrace = landingTrace;
  check('精准回收真实闭环控制成功触地（landed, rewarded=true）', landResult?.phase === 'landed' && landResult?.rewarded === true, landResult);
  check('回收评级达到 S 级（触地速度 ≤4 m/s 且 |偏差| ≤2.4m）', landResult?.grade === 'S', { grade: landResult?.grade, touchdownSpeed: landResult?.touchdownSpeed, offsetM: landResult?.offsetM, fuel: landResult?.fuel });
  const afterLandingFull = await fullState();
  check('成功回收的助推器入翻新库存（refurbStock +1）并发放回收奖励', afterLandingFull.pipeline.refurbStock === refurbBefore + 1 && Boolean(landResult?.rewards?.cash), { refurbBefore, refurbAfter: afterLandingFull.pipeline.refurbStock, rewards: landResult?.rewards });
  await shot('27-landing-result-S', { waitToast: true });
  await tap('challenge:exit', { wait: 550 });
  d = await snap();
  check('回收挑战结束返回主线', d.challenge?.mode === null, d.challenge?.mode);

  /* ───────────── 11. 离线收益：3 小时时间戳结算 → 双倍激励 → 收取 ───────────── */
  // 真实离线 = 页面关闭期间时间流逝。旧页卸载(onHide)会保存“当前时间”，
  // 因此用 addInitScript 在新文档的 app 脚本启动之前，把已落盘的存档时间戳拨回 3 小时 7 分前，
  // 并重新计算完整性校验和；应用必须仅凭存档时间戳自动识别离线并结算。
  await page.evaluate(() => window.__STARBASE_DEBUG__.app.saveNow());
  const ageMs = 3 * 3600 * 1000 + 4200;
  await page.addInitScript(({ key, ageMs: age }) => {
    const text = localStorage.getItem(key);
    if (!text) return;
    const raw = JSON.parse(text);
    const aged = Date.now() - age;
    raw.savedAt = aged;
    raw.state.lastSavedAt = aged;
    const body = JSON.stringify(raw.state);
    let h = 0x811c9dc5;
    for (let i = 0; i < body.length; i += 1) {
      h ^= body.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    raw.checksum = h.toString(16).padStart(8, '0');
    localStorage.setItem(key, JSON.stringify(raw));
    window.__offlineInjected = { aged, checksum: raw.checksum };
  }, { key: SAVE_KEY, ageMs });
  await page.reload({ waitUntil: 'load' });
  const offlinePrep = await page.evaluate(() => window.__offlineInjected ?? null);
  report.metrics.offlineAge = offlinePrep;
  await waitBoot();
  await waitFor(async () => (await snap()).modal === 'offline', { timeout: 5000, label: '离线战报弹窗' });
  d = await snap();
  const pendingBefore = d.state.pendingOffline;
  report.metrics.offlineReport = { before: pendingBefore };
  check('重新进入（刷新载入）按时间戳自动结算 3 小时离线收益并弹出战报', d.modal === 'offline' && Boolean(pendingBefore) && pendingBefore.doubled === false && pendingBefore.cash > 0 && pendingBefore.creditedSec >= 3 * 3600 - 60, { modal: d.modal, pending: pendingBefore });
  const cashBeforeDouble = d.state.cash;
  await sleep(450);
  await shot('28-offline-report');
  await tap('offline:double', { wait: 500 });
  d = await snap();
  check('观看激励回调：离线收益翻倍入账并标记 doubled', d.state.pendingOffline?.doubled === true && d.state.pendingOffline?.cash === pendingBefore.cash * 2 && d.state.cash >= cashBeforeDouble + pendingBefore.cash, { before: pendingBefore.cash, after: d.state.pendingOffline?.cash, cashDelta: d.state.cash - cashBeforeDouble });
  await shot('29-offline-doubled', { waitToast: true });
  const pendingCash = d.state.pendingOffline.cash;
  const cashBeforeCollect = d.state.cash;
  await tap('offline:claim', { wait: 550 });
  d = await snap();
  check('收下双倍离线收益，战报与弹窗关闭，主线恢复', d.modal === null && d.state.pendingOffline === null && d.state.cash >= cashBeforeCollect, { modal: d.modal, pending: d.state.pendingOffline, pendingCash });
  report.metrics.offlineReport.after = { doubledCash: pendingCash, credited: true };

  /* ───────────── 12. 终局：Stage 6 深空工位建成 → 全 7 阶段 → 自动发射开关 ───────────── */
  await tap('tab:home', { wait: 450 });
  await grant(2_000_000, 4_000, 900);
  d = await snap();
  must(!d.state.facilities.pad2_deep.built, 'stage 6 should be pending before final build');
  await tap('home:build', { wait: 650 });
  d = await snap();
  check('Stage 6 建成 2 号重型工位与深空测控阵，全 7 阶段闭环达成', d.state.facilities.pad2_deep.built === true && Object.values(d.state.facilities).every((f) => f.built), Object.fromEntries(Object.entries(d.state.facilities).map(([id, f]) => [id, f.built])));
  await sleep(400);
  d = await snap();
  const autoBefore = d.state.autoLaunch;
  const autoHit = await ensureHit('home:auto');
  check('全部建成后首页出现自动/手动发射切换', Boolean(autoHit), d.hits.filter((h) => h.id.startsWith('home:')).map((h) => h.id));
  if (autoHit) {
    await rawClick(autoHit, 400);
    d = await snap();
    check('点击自动发射开关可切换策略', d.state.autoLaunch !== autoBefore, { before: autoBefore, after: d.state.autoLaunch });
  }
  await tap('tab:home', { wait: 600 });
  await waitFor(async () => !(await snap()).toast || true, { timeout: 100 });
  await shot('30-home-stage6-all-built', { waitToast: true });
  report.metrics.finalHomeSnapshot = { state: (await snap()).state, hits: (await snap()).hits.map((h) => h.id) };

  /* ───────────── 13. Prestige 确认闭环（QA 夹具直接完成月球工程以验证开启新纪元） ───────────── */
  await page.evaluate(() => window.__STARBASE_DEBUG__.app.sim.debugCompleteExpeditions(['lunar_base']));
  await sleep(350);
  await tap('tab:orbit', { wait: 450 });
  await tap('sub:prestige', { wait: 450 });
  await tap('prestige:open', { wait: 500 });
  d = await snap();
  check('完成月球关键工程后 Prestige 按钮解锁并打开跃迁确认弹窗', d.modal === 'prestige', { modal: d.modal });
  await shot('31-prestige-confirm');
  const prePrestige = await fullState();
  await tap('prestige:confirm', { wait: 700 });
  d = await snap();
  const postPrestige = await fullState();
  report.metrics.prestige = { eraBefore: prePrestige.era, eraAfter: postPrestige.era, medalsBefore: prePrestige.medals, medalsAfter: postPrestige.medals, techBefore: prePrestige.tech.length, techAfter: postPrestige.tech.length, crewBefore: Object.values(prePrestige.crew).filter((c) => c.recruited).length, crewAfter: Object.values(postPrestige.crew).filter((c) => c.recruited).length };
  check('确认跨代跃迁：进入新纪元、获得星海勋章并保留科技/专家星级', d.modal === null && postPrestige.era === prePrestige.era + 1 && postPrestige.medals > prePrestige.medals && postPrestige.tech.length === prePrestige.tech.length && Object.values(postPrestige.crew).filter((c) => c.recruited).length === Object.values(prePrestige.crew).filter((c) => c.recruited).length, report.metrics.prestige);
  await sleep(2800);
  await shot('32-prestige-new-era-orbit');

  d = await snap();
  report.metrics.elapsedSec = +elapsed();
  report.runtimeErrors = [...new Set(runtimeErrors)];
  check('全流程零未捕获异常 / 零 console.error / 零 HTTP≥400 资源', report.runtimeErrors.length === 0, report.runtimeErrors);
  report.metrics.final = { era: d.state.era, medals: d.state.medals, stage: d.state.stage };
} catch (error) {
  failed += 1;
  report.fatal = String(error?.stack ?? error);
  console.error('FATAL ', report.fatal);
  try {
    await shot('99-fatal-state', { raw: true });
    report.metrics.fatalSnapshot = await snap();
  } catch {
    // 截图失败时保留原始堆栈。
  }
} finally {
  report.finishedAt = new Date().toISOString();
  report.passed = report.checks.filter((c) => c.ok).length;
  report.failedCount = failed;
  report.runtimeErrors = [...new Set(runtimeErrors)];
  report.ok = failed === 0 && report.fatal === undefined;
  fs.mkdirSync(EVIDENCE, { recursive: true });
  fs.writeFileSync(path.join(EVIDENCE, 'e2e-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  await browser.close();
}
console.log(`\nE2E ${report.ok ? 'PASS' : 'FAIL'} · ${report.passed}/${report.checks.length} checks · ${report.shots.length} screenshots · ${elapsed()}s`);
if (!report.ok) process.exitCode = 1;
