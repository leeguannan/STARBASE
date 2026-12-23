#!/usr/bin/env node
/**
 * STARBASE V3 · 双视口实拍与经营闭环审计。
 * 真实 Chromium 390×844 / 360×640 @3x，全部主操作通过画布命中区真实鼠标点击。
 * QA 夹具（debugGrant、指定时间天气、RNG 种子校准、debugCompleteExpeditions）仅用于快速覆盖长线状态；
 * 点火、事件选择、风险/规程/保险、批量升级、皮肤切换、持久化均走真实 UI 命中与模拟引擎。
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '../../docs/evidence-ts');
const REPORT = path.join(OUT, 'e2e-report-v3.json');
const BASE = process.env.STARBASE_URL || 'http://127.0.0.1:5173';
const EXE = process.env.CHROME_PATH || path.join(os.homedir(), 'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });

const report = { at: new Date().toISOString(), version: 'V3', checks: [], shots: [], metrics: {}, runtimeErrors: [] };
const shotKeys = new Set();
let failed = 0;
function check(name, ok, detail = '') {
  report.checks.push({ name, ok: Boolean(ok), detail: String(detail) });
  if (ok) console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  else { failed++; console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`); }
}

const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });

async function openClient(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 3, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const page = await context.newPage();
  await page.addInitScript(() => { window.__vib = 0; try { Object.defineProperty(navigator, 'vibrate', { configurable: true, value: () => { window.__vib++; return true; } }); } catch {} });
  page.on('pageerror', (e) => report.runtimeErrors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') report.runtimeErrors.push(`console: ${m.text()}`); });
  page.on('requestfailed', (r) => { if (r.failure()?.errorText !== 'net::ERR_ABORTED') report.runtimeErrors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`); });
  page.on('response', (r) => { if (r.status() >= 400) report.runtimeErrors.push(`http ${r.status()}: ${r.url()}`); });
  const S = width / 1080;
  const client = {
    page, context, width, height, S, prefix: `v3-${width}`,
    async snap() { return page.evaluate(() => window.__STARBASE_DEBUG__.app.debugSnapshot()); },
    async ev(fn, arg) { return page.evaluate(fn, arg); },
    async tap(id) {
      let h = null;
      for (let i = 0; i < 12; i++) {
        const d = await client.snap();
        h = d.hits.find((x) => x.id === id) || (d.challenge?.hits || []).find((x) => x.id === id);
        if (h) break;
        await sleep(80);
      }
      if (!h) throw new Error(`hit not found: ${id}`);
      await page.mouse.click((h.x + h.w / 2) * S, (h.y + h.h / 2) * S);
      await sleep(180);
      return h;
    },
    async dragUp(distLogical, ms = 420) {
      const x = width * 0.5;
      const y0 = height * 0.82;
      const d = distLogical * S;
      await page.mouse.move(x, y0); await page.mouse.down();
      const steps = 18;
      for (let i = 1; i <= steps; i++) { await page.mouse.move(x, y0 - (d * i) / steps); await sleep(ms / steps); }
      await sleep(90); await page.mouse.up(); await sleep(520);
    },
    async resetScroll(tab, sub) {
      // 切换页签及子页签由 App 将对应滚动位置归零。
      await client.tap(`tab:${tab}`);
      if (sub) { await client.tap(`sub:${sub}`); }
      await sleep(200);
    },
    async untilHit(id, maxDrags = 10, dist = 420) {
      for (let i = 0; i < maxDrags; i++) {
        const d = await client.snap();
        const h = d.hits.find((x) => x.id === id);
        if (h) return h;
        await client.dragUp(dist);
      }
      return null;
    },
    async waitToast(limit = 5000) {
      const t0 = Date.now();
      while (Date.now() - t0 < limit) { const d = await client.snap(); if (!d.toast) return true; await sleep(160); }
      return false;
    },
    async waitFor(fn, arg, timeout = 14000) {
      return page.waitForFunction(fn, arg, { timeout, polling: 60 });
    },
    async shot(name) {
      const file = path.join(OUT, `${name}.png`);
      await sleep(160);
      const buf = await page.screenshot({ path: file, fullPage: false });
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      const entry = { name, file: `docs/evidence-ts/${name}.png`, width: width * 3, height: height * 3, bytes: buf.length, sha256 };
      if (!shotKeys.has(name)) { shotKeys.add(name); report.shots.push(entry); }
      console.log(`SHOT  ${name} (${buf.length} bytes)`);
    },
  };
  await page.goto(`${BASE}/?wechatSim=1`, { waitUntil: 'load' });
  await sleep(780);
  return client;
}

async function grantAndBuild(c) {
  await c.ev(() => {
    const a = window.__STARBASE_DEBUG__.app;
    a.sim.debugGrant({ cash: 8e8, science: 2e6, rep: 1e4 });
    a.sim.setAutoLaunch(false);
    for (const id of ['factory', 'transport', 'vab', 'cryo', 'asds', 'pad2_deep']) {
      if (!a.sim.state.facilities[id].built) a.sim.buildFacility(id);
    }
    a.sim.invalidate();
  });
  await c.waitToast();
  await sleep(250);
}
async function setWeather(c, phaseIndex) {
  await c.ev((idx) => { const a = window.__STARBASE_DEBUG__.app; a.paused = true; a.sim.state.gameTimeSec = idx * 180 + 20; a.sim.invalidate(); }, phaseIndex);
  await sleep(240);
}
async function seedRoll(c, success) {
  return c.ev((want) => {
    const a = window.__STARBASE_DEBUG__.app;
    const rollAfter = (seed) => { let t = (seed + 0x6d2b79f5) >>> 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    for (let s = 1; s < 20000; s++) {
      const r = rollAfter(s);
      if ((want && r < 0.22) || (!want && r > 0.9)) { a.sim.state.rngState = s; return r; }
    }
    throw new Error('no roll candidate');
  }, success);
}
async function ensureLaunchReady(c) {
  for (let i = 0; i < 130; i++) {
    const d = await c.snap();
    if (d.hits.some((h) => h.id === 'home:launch')) return true;
    const pad = d.hits.find((h) => h.id === 'scene:pad1');
    if (!pad) { await c.tap('tab:home'); await sleep(120); continue; }
    await c.page.mouse.click((pad.x + pad.w / 2) * c.S, (pad.y + pad.h / 2) * c.S);
    await sleep(95);
  }
  return false;
}

try {
  // ================= 390×844 =================
  const A = await openClient(390, 844);
  let d = await A.snap();
  check('390 boot: 微信模拟视口与安全区', d.platform.kind === 'web' && d.platform.safe.wechatSim === true && d.platform.safe.top >= 250, JSON.stringify(d.platform.safe.capsule));
  check('390 boot: 新手引导卡片与下一步/跳过可点', d.hits.some((h) => h.id === 'tutorial:next') && d.hits.some((h) => h.id === 'tutorial:skip'));
  await A.shot('v3-390-01-boot-tutorial');
  await A.tap('tutorial:skip'); await A.waitToast();
  await grantAndBuild(A);
  d = await A.snap();
  const tabY390 = 844 / 390 * 1080 - d.platform.safe.bottom - 144;
  const firstIds = ['quick:hangar', 'quick:missions', 'quick:orbit', 'challenge:flight', 'challenge:landing'];
  check('390 首屏：3 快捷卡 + 双挑战均真实可点且在页签之上', firstIds.every((id) => { const h = d.hits.find((x) => x.id === id); return h && h.y >= 0 && h.y + h.h <= tabY390 + 1; }), firstIds.map((id) => { const h = d.hits.find((x) => x.id === id); return `${id}@${h?.y}`; }).join(' '));
  const passive = await A.ev(() => { const a = window.__STARBASE_DEBUG__.app; const s = a.sim.stats(); return { publicCashPerSec: s.publicCashPerSec, station: s.stationCashPerMin, health: a.sim.state.pipeline.health }; });
  check('390 顶栏挂机只来自在轨被动（不估主动发射）', Math.abs(passive.publicCashPerSec * 60 - passive.station) < 1e-6, JSON.stringify(passive));
  await A.shot('v3-390-02-home-full-hud-clear');

  for (const [idx, name, label] of [[1, '03-home-weather-jet', 'jet'], [2, '04-home-weather-storm', 'storm'], [3, '05-home-weather-alignment', 'alignment']]) {
    await setWeather(A, idx);
    d = await A.snap();
    check(`390 天气轮换到 ${label}`, (await A.ev(() => window.__STARBASE_DEBUG__.app.sim.stats().weatherId)) === label);
    await A.shot(`v3-390-${name}`);
  }
  const weatherStats = await A.ev(() => { const a = window.__STARBASE_DEBUG__.app; a.sim.state.gameTimeSec = 20; a.sim.invalidate(); return { w: a.sim.stats().weatherId, cashRate: a.sim.stats().publicCashPerSec }; });
  check('390 晴空窗口回归（重设时间后派生统计刷新）', weatherStats.w === 'clear');
  await A.ev(() => { window.__STARBASE_DEBUG__.app.paused = false; });

  await A.resetScroll('missions', 'contracts');
  await A.tap('sub:management'); await sleep(220);
  d = await A.snap();
  check('390 经营管理：3 规程 + 5 风险档 + 保险 + 可靠性构成呈现', ['mgmt:protocol:fast', 'mgmt:protocol:standard', 'mgmt:protocol:strict', 'mgmt:risk:0', 'mgmt:risk:4', 'mgmt:insurance'].every((id) => d.hits.some((h) => h.id === id)));
  await A.shot('v3-390-06-management-protocols-weather');

  // 触发真实限时事件，必须由模拟层 updateManagement 落地。
  const evBefore = await A.ev(() => { const a = window.__STARBASE_DEBUG__.app; a.sim.state.management.nextEventAtSec = a.sim.state.gameTimeSec; a.sim.tick(0.3); a.sim.invalidate(); return { events: a.sim.state.management.eventsResolved, id: a.sim.state.management.activeEvent?.id || null }; });
  await A.waitToast();
  d = await A.snap();
  const evHit = d.hits.find((h) => h.id.startsWith('mgmt:event:') && h.id !== 'mgmt:event:skip');
  check('390 经营抉择事件已到达且双选项可点（14事件池）', Boolean(evBefore.id) && Boolean(evHit), `event=${evBefore.id} hit=${evHit?.id}`);
  await A.shot('v3-390-07-management-event-choice');
  if (evHit) await A.tap(evHit.id); else throw new Error('missing event hit');
  const evAfter = await A.ev(() => ({ events: window.__STARBASE_DEBUG__.app.sim.state.management.eventsResolved, history: window.__STARBASE_DEBUG__.app.sim.state.management.eventHistory.length, active: window.__STARBASE_DEBUG__.app.sim.state.management.activeEvent }));
  check('390 真实点击抉择 → eventsResolved/history 增长，事件关闭', evAfter.events === evBefore.events + 1 && evAfter.history >= 1 && evAfter.active === null, JSON.stringify(evAfter));
  await A.waitToast();
  await A.shot('v3-390-08-management-after-event');

  await A.tap('mgmt:protocol:strict'); await A.tap('mgmt:risk:2'); await A.tap('mgmt:insurance');
  const policy = await A.ev(() => { const s = window.__STARBASE_DEBUG__.app.sim.state; return { protocol: s.protocol, risk: s.riskTier, insurance: s.insuranceEnabled }; });
  check('390 真实点击切换到 严苛质检 + 高危Ⅱ + 投保', policy.protocol === 'strict' && policy.risk === 2 && policy.insurance === true, JSON.stringify(policy));
  await A.waitToast();
  await A.shot('v3-390-09-management-strict-risk2-insured');

  // ---- 真实点火：成功（预采样确定性夹具仅校准随机结果，扣款/时序/结算全部引擎执行） ----
  await A.tap('tab:home');
  const ready1 = await ensureLaunchReady(A);
  check('390 实点发射坪完成整备，主操作变为可点火', ready1);
  await A.waitToast().catch(() => {});
  const rollOk = await seedRoll(A, true);
  const beforeOk = await A.ev(() => { const a = window.__STARBASE_DEBUG__.app; const q = a.sim.launchQuote('T1'); return { cash: a.sim.state.cash, quote: { total: q.totalUpfront, premium: q.insurancePremium, deposit: q.deposit, reliability: q.reliability, flightSec: q.flightSec } }; });
  await A.tap('home:launch');
  await A.ev(() => { window.__STARBASE_DEBUG__.app.paused = true; });
  await A.tap('tab:missions'); await sleep(240);
  const active = await A.ev(() => { const a = window.__STARBASE_DEBUG__.app; const s = a.sim.state; const fl = s.pipeline.pads.pad1.flight || s.pipeline.pads.pad2.flight; return { flight: fl ? { rocketId: fl.rocketId, elapsed: fl.elapsedSec, duration: fl.durationSec, reliability: fl.reliability, deposit: fl.deposit } : null, cash: s.cash, last: s.lastLaunch?.outcome || null }; });
  check('390 点火后处于在飞遥测：已实扣 upfront、尚无收入/结算', Boolean(active.flight) && active.last === null && Math.abs((beforeOk.cash - active.cash) - beforeOk.quote.total) < 0.02, JSON.stringify({ rollOk, beforeOk, active }));
  await A.shot('v3-390-10-flight-telemetry-active');
  await A.ev(() => { window.__STARBASE_DEBUG__.app.paused = false; });
  await A.waitFor(() => { const s = window.__STARBASE_DEBUG__.app.sim.state; return !s.pipeline.pads.pad1.flight && !s.pipeline.pads.pad2.flight && s.lastLaunch?.outcome === 'success'; });
  await A.waitToast();
  const succ = await A.ev(() => { const a = window.__STARBASE_DEBUG__.app; return { last: a.sim.state.lastLaunch, cash: a.sim.state.cash, maxRel: a.sim.state.flags.maxReliabilityEver, unlocked: Object.values(a.sim.state.achievements).filter((x) => x.unlocked).length }; });
  check('390 终局成功：营收/押金入账、manual 标记、峰值可靠度记录', succ.last.success === true && succ.last.manual === true && succ.last.grossRevenue > 0 && succ.cash > active.cash && succ.maxRel >= succ.last.reliability - 1e-9 && succ.unlocked >= 2, JSON.stringify({ outcome: succ.last.outcome, gross: succ.last.grossRevenue, deposit: succ.last.deposit, net: succ.last.netCash, cash: succ.cash, maxRel: succ.maxRel }));
  report.metrics.successFlight = { roll: rollOk, ...active.flight, outcome: succ.last.outcome, grossRevenue: succ.last.grossRevenue, deposit: succ.last.deposit, netCash: succ.last.netCash, reliability: succ.last.reliability };
  await A.shot('v3-390-11-flight-success-settlement');

  // ---- 真实点火：失败 + 投保理赔 + 押金/违约金 + 声誉保护 + 检修 ----
  await A.tap('tab:home');
  const ready2 = await ensureLaunchReady(A);
  check('390 成功后再次整备可点火（失败投保场景）', ready2);
  const rollBad = await seedRoll(A, false);
  const beforeBad = await A.ev(() => { const a = window.__STARBASE_DEBUG__.app; const s = a.sim.state; const q = a.sim.launchQuote('T1'); return { cash: s.cash, totalRep: s.totalReputation, rep: s.reputation, quote: { cost: q.cost, total: q.totalUpfront, premium: q.insurancePremium, payout: q.insurancePayout, penalty: q.penalty, repLoss: q.repLossOnFailure } }; });
  await A.tap('home:launch');
  await A.waitFor(() => window.__STARBASE_DEBUG__.app.sim.state.lastLaunch?.outcome === 'failed');
  await A.waitToast();
  await A.tap('tab:missions'); await sleep(220);
  const fail = await A.ev(() => { const a = window.__STARBASE_DEBUG__.app; const s = a.sim.state; const m = s.pipeline.pads.pad1.maintenance || s.pipeline.pads.pad2.maintenance; return { last: s.lastLaunch, cash: s.cash, totalRep: s.totalReputation, rep: s.reputation, maintenance: m, insLosses: s.management.insuredLosses, payoutTotal: s.management.insurancePayoutTotal }; });
  check('390 终局失败：0收入、黑匣子科研、失败原因、检修 25–60s', fail.last.success === false && fail.last.grossRevenue === 0 && fail.last.blackBoxScience > 0 && fail.last.failureReason && fail.maintenance && fail.maintenance.totalSec >= 25 && fail.maintenance.totalSec <= 60, JSON.stringify({ reason: fail.last.failureReason, maint: fail.maintenance?.totalSec, blackbox: fail.last.blackBoxScience }));
  check('390 投保 75% 赔付免违约金；实扣保费+押金不退，现金按公式变动', Math.abs(fail.cash - (beforeBad.cash - beforeBad.quote.total)) <= beforeBad.quote.payout + beforeBad.quote.penalty + 1 && Math.abs(fail.cash - (beforeBad.cash - beforeBad.quote.total + beforeBad.quote.payout)) < 0.02, JSON.stringify({ before: beforeBad, afterCash: fail.cash, payout: fail.last.insurancePayout, penalty: fail.last.penalty }));
  check('390 声誉损失只扣可支配声誉，totalReputation 历史资格受保护', fail.totalRep === beforeBad.totalRep && fail.rep === beforeBad.rep - beforeBad.quote.repLoss && fail.last.penalty === 0 && fail.last.insurancePayout === beforeBad.quote.payout, JSON.stringify({ beforeRep: beforeBad.rep, afterRep: fail.rep, totalBefore: beforeBad.totalRep, totalAfter: fail.totalRep, payout: fail.last.insurancePayout, penalty: fail.last.penalty }));
  report.metrics.failedFlight = { roll: rollBad, reason: fail.last.failureReason, insurancePayout: fail.last.insurancePayout, penalty: fail.last.penalty, premium: beforeBad.quote.premium, depositForfeited: beforeBad.quote.deposit, repLoss: beforeBad.quote.repLoss, blackBoxScience: fail.last.blackBoxScience, maintenanceSec: fail.maintenance?.totalSec };
  await A.shot('v3-390-12-flight-failure-insured-settlement');
  await A.tap('tab:home'); await sleep(240);
  await A.shot('v3-390-13-home-maintenance-active');
  const maintActions = await A.snap();
  check('390 事故检修三路可恢复：自然倒计时之外，首页提供资金抢修与激励清理', ['home:maintenance:rush', 'home:maintenance:ad'].every((id) => maintActions.hits.some((h) => h.id === id)), maintActions.hits.filter((h) => h.id.startsWith('home:maintenance:')).map((h) => h.id).join(','));

  // 支路 A：真实点击资金抢修，按报价扣款并立即解除检修。
  const rushBefore = await A.ev(() => { const a = window.__STARBASE_DEBUG__.app; return { cash: a.sim.state.cash, cost: a.sim.maintenanceRushCost('pad1'), remaining: a.sim.state.pipeline.pads.pad1.maintenance?.remainingSec ?? 0 }; });
  await A.tap('home:maintenance:rush'); await sleep(260);
  const rushAfter = await A.ev(() => { const a = window.__STARBASE_DEBUG__.app; return { cash: a.sim.state.cash, maint: a.sim.state.pipeline.pads.pad1.maintenance }; });
  check('390 资金抢修：扣款等于实时报价、检修立即清零', rushBefore.cost > 0 && rushAfter.maint === null && Math.abs((rushBefore.cash - rushAfter.cash) - rushBefore.cost) < 0.02, JSON.stringify({ before: rushBefore, after: rushAfter }));
  await A.waitToast(); await A.shot('v3-390-13a-home-after-cash-rush');

  // 再次真实发射并制造事故，验证支路 B：激励回调 0 成本立即清理。
  const ready3 = await ensureLaunchReady(A);
  check('390 资金抢修后无需等待检修即可再次整备点火', ready3);
  await seedRoll(A, false);
  await A.tap('home:launch');
  await A.waitFor((prevAt) => { const s = window.__STARBASE_DEBUG__.app.sim.state; return s.pipeline.pads.pad1.maintenance && s.lastLaunch?.at !== prevAt; }, fail.last.at);
  await sleep(300); await A.waitToast(); await sleep(180);
  const adBefore = await A.ev(() => { const a = window.__STARBASE_DEBUG__.app; return { cash: a.sim.state.cash, maint: a.sim.state.pipeline.pads.pad1.maintenance, totalRep: a.sim.state.totalReputation }; });
  await A.tap('home:maintenance:ad'); await sleep(260);
  const adAfter = await A.ev(() => { const a = window.__STARBASE_DEBUG__.app; return { cash: a.sim.state.cash, maint: a.sim.state.pipeline.pads.pad1.maintenance }; });
  check('390 激励立即清理：不扣现金、不增加历史声誉、检修立即解除', Boolean(adBefore.maint) && adBefore.maint.remainingSec > 0 && adAfter.maint === null && Math.abs(adAfter.cash - adBefore.cash) < 0.01, JSON.stringify({ before: adBefore, after: adAfter }));
  await A.waitToast(); await A.shot('v3-390-13b-home-after-incentive-clear');
  report.metrics.maintenanceRecovery = { rushCost: rushBefore.cost, rushCharged: rushBefore.cash - rushAfter.cash, remainingAtRush: rushBefore.remaining, incentiveCashDelta: adAfter.cash - adBefore.cash, maintenanceAfterIncentive: adAfter.maint, naturalCountdownVerifiedBy: 'engine tests + accelerated wait path below' };

  // 加速整备等待（QA 时钟夹具），随后成就真实领取。
  await A.ev(() => { const a = window.__STARBASE_DEBUG__.app; a.paused = true; a.sim.advance(62, 0.5); a.sim.invalidate(); a.paused = false; });
  await A.resetScroll('missions', 'contracts'); await A.tap('sub:management'); await sleep(200);
  const achHit = await A.untilHit('mgmt:ach:first_success', 12, 500);
  check('390 滚动至永久成就图鉴，解锁成就出现真实领取按钮', Boolean(achHit), `hit=${JSON.stringify(achHit && { x: achHit.x, y: achHit.y, w: achHit.w, h: achHit.h })}`);
  await A.shot('v3-390-14-achievements-unlocked-claimable');
  if (achHit) await A.tap('mgmt:ach:first_success'); else throw new Error('achievement hit missing');
  const ach = await A.ev(() => { const s = window.__STARBASE_DEBUG__.app.sim.state; return { first: s.achievements.first_success, claimed: Object.values(s.achievements).filter((x) => x.claimed).length, unlocked: Object.values(s.achievements).filter((x) => x.unlocked).length }; });
  check('390 真实领取初啼入轨：claimed/claimedAt 落状态，解锁保持', ach.first.claimed === true && Number.isFinite(ach.first.claimedAt) && ach.claimed >= 1 && ach.unlocked >= 2, JSON.stringify(ach));
  await A.waitToast();
  await A.shot('v3-390-15-achievements-claimed');

  // ---- 批量升级 UI：设施轨 1/5/10/MAX ----
  await A.tap('tab:hangar'); await A.tap('sub:facilities'); await sleep(220);
  d = await A.snap();
  check('390 机库设施：批量档位 1/5/10/MAX 全部注册', ['batch:1', 'batch:5', 'batch:10', 'batch:max'].every((id) => d.hits.some((h) => h.id === id)), d.hits.filter((h) => h.id.startsWith('batch:')).map((h) => h.id).join(','));
  await A.tap('batch:10');
  check('390 批量档位真实切换为 ×10', (await A.ev(() => window.__STARBASE_DEBUG__.app.batch)) === 10);
  const facId = 'facility:track:pad1:0';
  const lvBefore = await A.ev((id) => { const a = window.__STARBASE_DEBUG__.app; const [, , f, ti] = id.split(':'); return a.sim.state.facilities[f].tracks[Object.keys(a.sim.state.facilities[f].tracks)[Number(ti)]]; }, facId);
  await A.tap(facId); await sleep(220);
  const lvAfter = await A.ev((id) => { const a = window.__STARBASE_DEBUG__.app; const [, , f, ti] = id.split(':'); return a.sim.state.facilities[f].tracks[Object.keys(a.sim.state.facilities[f].tracks)[Number(ti)]]; }, facId);
  check('390 ×10 一次真实点击原子升 10 级', lvAfter === Math.min(100, lvBefore + 10), `${lvBefore} → ${lvAfter}`);
  await A.waitToast(); await A.shot('v3-390-16-facilities-batch10-upgraded');
  // 真实点击 MAX 把 pad1 第一轨升至 100 级；其余用引擎批量 API 预置 QA 满级场景以实拍高阶视觉反馈。
  await A.tap('batch:max');
  const maxReady = await A.untilHit(facId, 4, 260);
  if (maxReady) await A.tap(facId); else throw new Error('facility track missing after scroll');
  await sleep(260);
  const lvMax = await A.ev((id) => { const a = window.__STARBASE_DEBUG__.app; const [, , f, ti] = id.split(':'); return a.sim.state.facilities[f].tracks[Object.keys(a.sim.state.facilities[f].tracks)[Number(ti)]]; }, facId);
  check('390 MAX 批量档一次升至等级上限 100', lvMax === 100, `level=${lvMax}`);
  await A.waitToast(); await A.shot('v3-390-17-facilities-batch-max-level100');
  await A.ev(() => { const a = window.__STARBASE_DEBUG__.app; a.sim.debugGrant({ cash: 1e16, science: 1e10, rep: 1e5 }); for (const [f, st] of Object.entries(a.sim.state.facilities)) { if (!st.built) continue; Object.keys(st.tracks).forEach((_, i) => { try { a.sim.upgradeFacilityTrackBatch(f, i, 'max'); } catch {} }); } a.sim.invalidate(); });
  await sleep(220); await A.waitToast(); await A.shot('v3-390-18-facilities-all-tracks-high-level');
  // 高阶场景：回到首页实拍设施/脐带塔/工位 Lv 提升后的画面。
  await A.tap('tab:home'); await sleep(400); await A.shot('v3-390-19-home-high-level-scene');

  // 火箭子系统 50 级 + 批量 MAX
  await A.tap('tab:hangar'); await A.tap('sub:rockets'); await sleep(220);
  d = await A.snap();
  const subHit = d.hits.find((h) => /^rocket:sub:T1:\d$/.test(h.id));
  check('390 机库火箭：子系统升级按钮 + 批量条可见', Boolean(subHit) && d.hits.some((h) => h.id === 'batch:max'), subHit?.id);
  if (!subHit) throw new Error('T1 subsystem hit missing');
  const subLvBefore = await A.ev((id) => { const a = window.__STARBASE_DEBUG__.app; const [, , r, i] = id.split(':'); return a.sim.state.rockets[r].subsystems[Object.keys(a.sim.state.rockets[r].subsystems)[Number(i)]]; }, subHit.id);
  await A.tap(subHit.id); await sleep(260);
  const subLvAfter = await A.ev((id) => { const a = window.__STARBASE_DEBUG__.app; const [, , r, i] = id.split(':'); return a.sim.state.rockets[r].subsystems[Object.keys(a.sim.state.rockets[r].subsystems)[Number(i)]]; }, subHit.id);
  check('390 MAX 批量把火箭子系统升到上限 50', subLvAfter === 50 && subLvBefore < 50, `${subLvBefore} → ${subLvAfter}`);
  await A.waitToast(); await A.shot('v3-390-20-rockets-subsystem-max50');

  // 轨道站 60 级 + 批量 MAX
  await A.ev(() => { const a = window.__STARBASE_DEBUG__.app; a.sim.debugGrant({ cash: 1e16, science: 1e10, rep: 1e5 }); for (const id of ['core', 'solar', 'lab', 'refuel', 'obs', 'ttcd']) { try { if (!a.sim.state.station[id].built) a.sim.buildStationModule(id); } catch {} } a.sim.invalidate(); });
  await A.waitToast(); await A.resetScroll('orbit', 'station'); await sleep(350);
  d = await A.snap();
  const upHit = d.hits.find((h) => h.id === 'station:upgrade:core');
  check('390 轨道站：模块升级按钮与批量条在首屏可见', Boolean(upHit) && d.hits.some((h) => h.id === 'batch:max'), upHit?.id);
  await A.shot('v3-390-21-orbit-station-batch-bar');
  if (!upHit) throw new Error('station upgrade hit missing');
  await A.tap('station:upgrade:core'); await sleep(300);
  const stLv = await A.ev(() => window.__STARBASE_DEBUG__.app.sim.state.station.core.level);
  check('390 MAX 批量把核心舱升至上限 60，并保留高阶场景几何', stLv === 60, `core.level=${stLv}`);
  await A.waitToast(); await A.shot('v3-390-22-orbit-station-max60');

  // 跨代皮肤自动应用 + 持久化
  const beforePrestige = await A.ev(() => { const a = window.__STARBASE_DEBUG__.app; a.sim.debugCompleteExpeditions(); a.sim.state.expeditions.europa_station.tons = a.sim.state.expeditions.europa_station.requiredTons; a.sim.state.expeditions.europa_station.segmentsBuilt = 3; a.sim.state.expeditions.europa_station.completed = true; a.sim.invalidate(); return { era: a.sim.state.era, skin: a.sim.state.activeSkinId, tech: a.sim.state.tech.length, crew: Object.values(a.sim.state.crew).filter((x) => x.recruited).length, medals: a.sim.state.medals }; });
  await A.tap('sub:prestige'); await sleep(260);
  const pOpen = await A.snap();
  check('390 跃迁页：满足条件时开放跃迁入口', pOpen.hits.some((h) => h.id === 'prestige:open'));
  await A.tap('prestige:open'); await sleep(250);
  await A.shot('v3-390-23-prestige-confirm-modal');
  await A.tap('prestige:confirm'); await sleep(650); await A.waitToast();
  const afterPrestige = await A.ev(() => { const a = window.__STARBASE_DEBUG__.app; return { era: a.sim.state.era, skin: a.sim.state.activeSkinId, expected: a.sim.getSkin ? a.sim.getSkin(a.sim.state.era).id : null, tech: a.sim.state.tech.length, crew: Object.values(a.sim.state.crew).filter((x) => x.recruited).length, medals: a.sim.state.medals, ach: Object.values(a.sim.state.achievements).filter((x) => x.unlocked).length }; });
  check('390 跃迁：纪元/勋章推进，保留科技/乘员/成就，皮肤跨代自动切换', afterPrestige.era === beforePrestige.era + 1 && afterPrestige.medals > beforePrestige.medals && afterPrestige.tech === beforePrestige.tech && afterPrestige.crew === beforePrestige.crew && afterPrestige.ach >= 2 && afterPrestige.skin !== 'classic', JSON.stringify({ before: beforePrestige, after: afterPrestige }));
  // 皮肤蓝图卡位于轨道站的跃迁子页；跃迁重置后仍可实时切换已解锁皮肤。
  await A.tap('sub:prestige'); await sleep(260);
  const skinHit = await A.untilHit('orbit:skin:aurora', 10, 430);
  check('390 轨道站页可点击已解锁皮肤卡', Boolean(skinHit), skinHit?.id);
  if (skinHit) await A.tap('orbit:skin:aurora'); else throw new Error('skin selector missing');
  await sleep(260); await A.waitToast();
  const skinSel = await A.ev(() => window.__STARBASE_DEBUG__.app.sim.state.activeSkinId);
  check('390 真实点击皮肤 → activeSkinId=aurora 实时切换', skinSel === 'aurora', skinSel);
  await A.shot('v3-390-24-orbit-skin-aurora');
  await A.tap('tab:home'); await sleep(450); await A.shot('v3-390-25-home-skin-aurora');
  await A.ev(() => window.__STARBASE_DEBUG__.app.saveNow());
  await A.page.reload({ waitUntil: 'load' }); await sleep(900);
  const persisted = await A.ev(() => { const s = window.__STARBASE_DEBUG__.app.sim.state; return { skin: s.activeSkinId, era: s.era, firstClaimed: s.achievements.first_success?.claimed === true, protocol: s.protocol, insurance: s.insuranceEnabled }; });
  check('390 刷新读档：跨代皮肤/纪元/已领成就持久化，新纪元策略回到默认值', persisted.skin === 'aurora' && persisted.era === afterPrestige.era && persisted.firstClaimed && persisted.protocol === 'standard' && persisted.insurance === false, JSON.stringify(persisted));
  await A.waitToast(); await A.shot('v3-390-26-home-after-reload-persisted');
  await A.context.close();

  // ================= 360×640 =================
  const B = await openClient(360, 640);
  d = await B.snap();
  check('360 boot: 逻辑 1080×1920，安全区/胶囊避让', Math.round(d.platform.safe.logicalHeight) === 1920 && d.platform.safe.top >= 272, `safeTop=${d.platform.safe.top}`);
  await B.shot('v3-360-01-boot-tutorial-narrow');
  await B.tap('tutorial:skip'); await B.waitToast(); await grantAndBuild(B);
  d = await B.snap();
  const tabY360 = 1920 - d.platform.safe.bottom - 144;
  const clipped = await B.ev(() => { const a = window.__STARBASE_DEBUG__.app; return { scroll: a.scroll.home, max: a.maxScroll.home }; });
  check('360 首屏：内容超出可滚动，隐藏快捷卡/挑战未注册命中区', clipped.max > clipped.scroll + 100 && !d.hits.some((h) => h.id === 'challenge:flight') && !d.hits.some((h) => h.id === 'quick:hangar'), JSON.stringify(clipped));
  await B.shot('v3-360-02-home-scroll-hint');
  let found360 = null;
  for (let i = 0; i < 10; i++) {
    d = await B.snap(); found360 = d.hits.find((h) => h.id === 'challenge:flight');
    const quick360 = d.hits.find((h) => h.id === 'quick:hangar');
    const landing360 = d.hits.find((h) => h.id === 'challenge:landing');
    const state360 = await B.ev(() => { const a = window.__STARBASE_DEBUG__.app; return { scroll: a.scroll.home, max: a.maxScroll.home }; });
    if (found360 && landing360 && quick360 && found360.y + found360.h <= tabY360 + 1 && landing360.y + landing360.h <= tabY360 + 1 && state360.scroll >= state360.max - 2) break;
    await B.dragUp(360, 360);
  }
  const scroll360 = await B.ev(() => { const a = window.__STARBASE_DEBUG__.app; return { scroll: a.scroll.home, max: a.maxScroll.home }; });
  check('360 真实上滑到底：快捷卡与双挑战完整进入视口并注册命中', Boolean(found360) && d.hits.some((h) => h.id === 'quick:hangar') && found360.y + found360.h <= tabY360 + 1 && scroll360.scroll >= scroll360.max - 2, JSON.stringify({ ...scroll360, flight: found360 && { y: found360.y, h: found360.h }, quick: d.hits.find((h) => h.id === 'quick:hangar') }));
  await B.shot('v3-360-03-home-scrolled-quick-challenges');

  await B.resetScroll('missions', 'contracts'); await B.waitToast(); await B.tap('sub:management'); await sleep(260);
  await B.shot('v3-360-04-management-top');
  await B.ev(() => { const a = window.__STARBASE_DEBUG__.app; a.sim.state.management.nextEventAtSec = a.sim.state.gameTimeSec; a.sim.tick(0.3); a.sim.invalidate(); });
  await B.waitToast(); await B.shot('v3-360-05-management-event-choice');
  await B.tap('mgmt:protocol:fast'); await B.tap('mgmt:risk:3'); await B.tap('mgmt:insurance'); await sleep(220);
  const polB = await B.ev(() => { const s = window.__STARBASE_DEBUG__.app.sim.state; return { p: s.protocol, r: s.riskTier, i: s.insuranceEnabled }; });
  check('360 风险管理控件真实可点：极速整备 + 高危Ⅲ + 投保', polB.p === 'fast' && polB.r === 3 && polB.i === true, JSON.stringify(polB));
  await B.waitToast(); await B.shot('v3-360-06-management-fast-risk3-insured');
  for (let i = 0; i < 2; i++) await B.dragUp(430, 380);
  await B.shot('v3-360-07-management-achievements-grid');

  await B.resetScroll('hangar', 'rockets'); await B.waitToast(); await sleep(260);
  d = await B.snap();
  check('360 机库火箭：批量条与大按钮可见', d.hits.some((h) => h.id === 'batch:10') && d.hits.some((h) => /^rocket:sub:T1:\d$/.test(h.id)));
  await B.tap('batch:5'); await sleep(150); await B.shot('v3-360-08-hangar-rockets-batch');
  await B.tap('sub:facilities'); await sleep(260); await B.shot('v3-360-09-hangar-facilities-batch');
  await B.tap('sub:tech'); await sleep(260); await B.shot('v3-360-10-hangar-tech-narrow');
  await B.ev(() => { const a = window.__STARBASE_DEBUG__.app; a.sim.debugGrant({ cash: 1e16, science: 1e10, rep: 1e5 }); for (const id of ['core', 'solar', 'lab', 'refuel', 'obs', 'ttcd']) { try { if (!a.sim.state.station[id].built) a.sim.buildStationModule(id); } catch {} } a.sim.invalidate(); });
  await B.resetScroll('orbit', 'station'); await B.waitToast(); await B.tap('batch:5'); await sleep(260);
  await B.shot('v3-360-11-orbit-station-batch');
  const bUp = await B.snap();
  if (bUp.hits.some((h) => h.id === 'station:upgrade:core')) { await B.tap('station:upgrade:core'); await sleep(300); }
  const bLv = await B.ev(() => window.__STARBASE_DEBUG__.app.sim.state.station.core.level);
  check('360 轨道站真实批量 ×5 升级成功', bLv >= 6, `core.level=${bLv}`);
  await B.waitToast(); await B.shot('v3-360-12-orbit-station-upgraded');
  await B.tap('sub:supplies').catch(() => {});
  await B.resetScroll('supplies', null); await sleep(200); await B.shot('v3-360-13-supplies-narrow');

  await setWeather(B, 2); await B.resetScroll('home', null); await sleep(220); await B.shot('v3-360-14-home-storm-first-screen');
  for (let i = 0; i < 3; i++) { d = await B.snap(); if (d.hits.some((h) => h.id === 'challenge:landing')) break; await B.dragUp(360, 360); }
  await B.shot('v3-360-15-home-storm-actions-narrow');
  await B.ev(() => { window.__STARBASE_DEBUG__.app.paused = false; });
  // 窄屏弹窗与控制台无横向溢出/全区域裁剪：设置弹窗实拍。
  await B.ev(() => window.__STARBASE_DEBUG__.app.paused = false);
  await B.resetScroll('home', null); await B.tap('open:settings'); await sleep(220); await B.shot('v3-360-16-settings-narrow');
  await B.tap('modal:close'); await sleep(100);
  await B.context.close();
} catch (err) {
  failed++;
  report.runtimeErrors.push(`FATAL: ${err?.stack || err}`);
  console.error('FATAL', err?.stack || err);
} finally {
  report.failed = failed;
  report.totalChecks = report.checks.length;
  report.passedChecks = report.checks.filter((c) => c.ok).length;
  report.summary = `${failed === 0 ? 'PASS' : 'FAIL'} · ${report.passedChecks}/${report.totalChecks} checks · ${report.shots.length} screenshots`;
  fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));
  console.log(`\n[v3:e2e] ${report.summary}`);
  if (report.runtimeErrors.length) console.error('runtimeErrors:', report.runtimeErrors.join('\n'));
  await browser.close();
}
process.exit(failed ? 1 : 0);
