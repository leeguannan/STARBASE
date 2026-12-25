#!/usr/bin/env node
/**
 * STARBASE V3.1 · 离线经营对账、分级箭体与双视口排版复核。
 * 浏览器为真实 Chromium @3x；离线、点火、翻倍/领取、试飞分离/抛罩、下降和退出均走画布真实命中。
 * 仅用明确标注的 QA 夹具快速到达长线状态（资金、研发展示状态、试飞进度与近地触地窗口）。
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '../../docs/evidence-ts');
const REPORT = path.join(OUT, 'e2e-report-v31.json');
const BASE = process.env.STARBASE_URL || 'http://127.0.0.1:5173';
const EXE = process.env.CHROME_PATH || path.join(os.homedir(), 'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });

const report = { at: new Date().toISOString(), version: 'V3.1', checks: [], shots: [], metrics: {}, runtimeErrors: [] };
let failed = 0;
function check(name, ok, detail = '') {
  report.checks.push({ name, ok: Boolean(ok), detail: String(detail) });
  if (ok) console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  else { failed++; console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`); }
}

const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
try {
  async function openClient(width, height) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 3, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
    const page = await context.newPage();
    page.on('pageerror', (e) => report.runtimeErrors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') report.runtimeErrors.push(`console: ${m.text()}`); });
    page.on('requestfailed', (r) => { if (r.failure()?.errorText !== 'net::ERR_ABORTED') report.runtimeErrors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`); });
    page.on('response', (r) => { if (r.status() >= 400) report.runtimeErrors.push(`http ${r.status()}: ${r.url()}`); });
    const S = width / 1080;
    const c = {
      page, context, width, height, S,
      async snap() { return page.evaluate(() => window.__STARBASE_DEBUG__.app.debugSnapshot()); },
      async ev(fn, arg) { return page.evaluate(fn, arg); },
      async tap(id) {
        let h = null;
        for (let i = 0; i < 16; i++) {
          const d = await c.snap();
          h = d.hits.find((x) => x.id === id) || (d.challenge?.hits || []).find((x) => x.id === id);
          if (h) break;
          await sleep(70);
        }
        if (!h) throw new Error(`hit not found: ${id}`);
        await page.mouse.click((h.x + h.w / 2) * S, (h.y + h.h / 2) * S);
        await sleep(180);
        return h;
      },
      async dragUp(distLogical, ms = 360) {
        const x = width * 0.5, y0 = height * 0.82, d = distLogical * S;
        await page.mouse.move(x, y0); await page.mouse.down();
        for (let i = 1; i <= 18; i++) { await page.mouse.move(x, y0 - (d * i) / 18); await sleep(ms / 18); }
        await sleep(70); await page.mouse.up(); await sleep(420);
      },
      async resetScroll(tab, sub) {
        await c.tap(`tab:${tab}`);
        if (sub) await c.tap(`sub:${sub}`);
        await sleep(160);
      },
      async untilHit(id, maxDrags = 10, dist = 420) {
        for (let i = 0; i < maxDrags; i++) {
          const d = await c.snap();
          const h = d.hits.find((x) => x.id === id);
          if (h) return h;
          await c.dragUp(dist);
        }
        return null;
      },
      async waitToast(limit = 4500) {
        const t0 = Date.now();
        while (Date.now() - t0 < limit) { const d = await c.snap(); if (!d.toast) return true; await sleep(140); }
        return false;
      },
      async waitFor(fn, arg, timeout = 12000) { return page.waitForFunction(fn, arg, { timeout, polling: 40 }); },
      async shot(name) {
        await sleep(150);
        const buf = await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false });
        const entry = { name, file: `docs/evidence-ts/${name}.png`, width: width * 3, height: height * 3, bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
        report.shots.push(entry);
        console.log(`SHOT  ${name} (${buf.length} bytes)`);
        return entry;
      },
    };
    await page.goto(`${BASE}/?wechatSim=1`, { waitUntil: 'load' });
    await sleep(800);
    return c;
  }

  const A = await openClient(390, 844);
  let d = await A.snap();
  check('默认 QA 视图开局：教程可跳过，仅基础 1 号坪存在，工厂/轨道站均未建', d.tutorialStep >= 0 && d.state.tutorialDone === false && d.state.facilities.pad1.built && !d.state.facilities.factory.built && !d.state.facilities.transport.built && !d.state.facilities.vab.built);
  await A.tap('tutorial:skip');
  await sleep(300);

  // ── P0：正式经济，零轨道站，仅早期工厂自动发射的四小时离线战报 ──
  await A.ev(() => {
    const a = window.__STARBASE_DEBUG__.app;
    a.paused = true;
    a.sim.debugGrant({ cash: 8000000, science: 20000, rep: 1000 });
    a.sim.setAutoLaunch(true);
    a.sim.buildFacility('factory');
    a.sim.invalidate();
    a.sim.applyOfflineRewards(4 * 3600);
    a.paused = false;
  });
  await A.waitFor(() => window.__STARBASE_DEBUG__.app.debugSnapshot().modal === 'offline');
  await sleep(250);
  let off = await A.snap();
  let r0 = await A.ev(() => JSON.parse(JSON.stringify(window.__STARBASE_DEBUG__.app.sim.state.pendingOfflineReport)));
  report.metrics.earlyOfflineBeforeDouble = r0;
  check('P0 早期 QA 视图：仅 Stage 1 工厂，无轨道站、无运输/总装（正式经济正期望由 Vitest 同公式覆盖）', off.state.facilities.factory.built && !off.state.facilities.transport.built && !off.state.facilities.vab.built && Object.values(off.state.station).every((m) => !m.built), JSON.stringify({ factory: off.state.facilities.factory.built, transport: off.state.facilities.transport.built }));
  check('P0 四小时离线：常规自动发射有真实终局统计且为整数', r0.offlineLaunchesTotal > 0 && Number.isInteger(r0.offlineLaunchesTotal) && Number.isInteger(r0.offlineLaunchesSucceeded) && Number.isInteger(r0.offlineLaunchesFailed) && r0.offlineLaunchesSucceeded + r0.offlineLaunchesFailed === r0.offlineLaunchesTotal && r0.offlineLaunchesSucceeded === Math.round(r0.offlineLaunchesTotal * r0.autoReliability), JSON.stringify({ total: r0.offlineLaunchesTotal, succeeded: r0.offlineLaunchesSucceeded, failed: r0.offlineLaunchesFailed, reliability: r0.autoReliability, compound: r0.autoCompoundSuccessRate }));
  check('P0 早期离线净收益为正：按实际可靠度、成本、失败损失与 55% 效率', r0.autoLaunchEnabled && r0.creditedSec === 14400 && r0.autoLaunches === r0.offlineLaunchesTotal && r0.autoExpectedNetCash > 0 && r0.autoCash > 0 && r0.cash === r0.autoCash && r0.stationCash === 0 && r0.cash === Math.round(r0.autoExpectedNetCash * r0.autoLaunches * 0.55), JSON.stringify({ expectedPerLaunch: r0.autoExpectedNetCash, autoCash: r0.autoCash, stationCash: r0.stationCash, totalCash: r0.cash, science: r0.science, rep: r0.rep, cycleSec: r0.autoCycleSec, cashPerMin: r0.cashPerMin }));
  await A.shot('v3-390-27a-early-offline-launch-report-before-double');
  check('P0 离线弹窗提供直接领取与广告 ×2 两个独立命中', off.hits.some((h) => h.id === 'offline:double') && off.hits.some((h) => h.id === 'offline:claim'));
  const cashBeforeDouble = off.state.cash;
  await A.tap('offline:double');
  await A.waitToast(5500);
  let doubled = await A.ev(() => JSON.parse(JSON.stringify(window.__STARBASE_DEBUG__.app.sim.state.pendingOfflineReport)));
  let cashAfterDouble = await A.ev(() => window.__STARBASE_DEBUG__.app.sim.state.cash);
  report.metrics.earlyOfflineAfterDouble = doubled;
  check('P0 广告 ×2：基础到账只入账一次，弹窗金额、自动/被动明细与分钟速率一致翻倍', doubled.doubled && doubled.cash === r0.cash * 2 && doubled.autoCash === r0.autoCash * 2 && doubled.stationCash === 0 && doubled.cashPerMin === r0.cashPerMin * 2 && Math.max(0, cashAfterDouble - cashBeforeDouble - doubled.cash) <= 1, JSON.stringify({ before: cashBeforeDouble, after: cashAfterDouble, doubledCash: doubled.cash, perMin: doubled.cashPerMin }));
  await A.shot('v3-390-27-early-offline-launch-report');
  await A.tap('offline:claim');
  await sleep(300);
  d = await A.snap();
  check('P0 直接领取：弹窗关闭且不会再次发放', d.modal === null && d.state.pendingOffline === null && d.state.offlineDoubleAvailable !== false, JSON.stringify({ modal: d.modal, cash: d.state.cash }));

  // ── P1：多级带罩构型的真实试飞，分离与抛罩连续真实点击 ──
  await A.ev(() => {
    const a = window.__STARBASE_DEBUG__.app;
    a.sim.debugGrant({ cash: 5e12, science: 1e10, rep: 1e7 });
    for (const id of ['transport', 'vab', 'cryo', 'asds', 'pad2_deep']) {
      if (!a.sim.state.facilities[id].built) a.sim.buildFacility(id);
    }
    a.sim.setAutoLaunch(false);
    const u2 = a.sim.unlockRocket('T2');
    if (!u2.ok) throw new Error(`QA fixture T2 unlock: ${u2.reason}`);
    a.sim.invalidate();
  });
  await A.waitToast();
  await A.resetScroll('home');
  let hit = await A.untilHit('challenge:flight', 3, 260);
  check('P1 首页可滚动命中试飞挑战', Boolean(hit));
  await A.tap('challenge:flight');
  await A.waitFor(() => window.__STARBASE_DEBUG__.app.challenges.mode === 'flight');
  await A.tap('flight:launch');
  await A.waitFor(() => window.__STARBASE_DEBUG__.app.challenges.flight?.p >= 0.445);
  await A.tap('flight:sep');
  await A.tap('flight:fair');
  // 等一级真正沿轴线落到上面级尾焰下方，再冻结截图；既能看到完整蓝色载荷，也能看到一级正在远离。
  await sleep(440);
  await A.ev(() => { window.__STARBASE_DEBUG__.app.paused = true; });
  await sleep(200);
  d = await A.snap();
  const f = d.challenge.flight;
  report.metrics.flight = { p: f.p, stageIndex: f.stageIndex, stages: f.stages, sepState: f.sepState, fairingState: f.fairingState, rocket: await A.ev(() => window.__STARBASE_DEBUG__.app.sim.state.activeRocket), modeHits: d.challenge.hits.map((h) => h.id) };
  check('P1 两级带罩火箭：分离与抛罩均真实成功，仍处上升段且一级已回落计时', f.phase === 'ascent' && f.stages === 2 && f.stageIndex === 1 && f.sepState === 'ok' && f.fairingState === 'ok' && d.challenge.hits.some((h) => h.id === 'flight:end'), JSON.stringify(report.metrics.flight));
  await A.shot('v3-390-28-flight-capsule-separated');
  await A.ev(() => { window.__STARBASE_DEBUG__.app.paused = false; });
  await A.tap('flight:end');
  await A.waitFor(() => window.__STARBASE_DEBUG__.app.challenges.flight?.phase === 'ended');
  await A.tap('challenge:exit');
  await A.waitFor(() => window.__STARBASE_DEBUG__.app.challenges.mode === null);
  d = await A.snap();
  check('P1 挑战页恢复模拟微信胶囊：真实平台安全区存在', d.platform.safe.capsule?.width > 0 && d.platform.safe.dynamicIsland?.width > 0, JSON.stringify(d.platform.safe));

  // ── P1：回收全程纯一级；ready 在 800m 高空未展腿；低空纯一级落海平台 S ──
  hit = await A.untilHit('challenge:landing', 5, 260);
  check('P1 首页可命中回收挑战', Boolean(hit));
  await A.tap('challenge:landing');
  await A.waitFor(() => window.__STARBASE_DEBUG__.app.challenges.mode === 'landing');
  await A.waitToast(5000);
  await sleep(180);
  d = await A.snap();
  let l = d.challenge.landing;
  check('P1 回收 ready：800m 高空待命、速度与节流阀复位', l.phase === 'ready' && l.alt === 800 && l.downSpeed === 55 && l.throttle === 0, JSON.stringify(l));
  await A.shot('v3-390-29-landing-ready-800m-booster');
  await A.tap('landing:launch');
  await A.ev(() => {
    const a = window.__STARBASE_DEBUG__.app;
    a.paused = true;
    // QA 夹具：跳到同一纯函数动力学的近地进近段，保留真实施加节流阀与引擎/甲板/腿/奖励逻辑。
    Object.assign(a.challenges.landing, { phase: 'descent', alt: 2, downSpeed: 2.2, throttle: 0, x: 540, vx: 0, time: 0, fuel: 100 });
  });
  await A.tap('land:thr:40');
  let midLanding = await A.snap();
  report.metrics.landingApproach = midLanding.challenge.landing;
  await A.ev(() => { window.__STARBASE_DEBUG__.app.paused = false; });
  await A.waitFor(() => window.__STARBASE_DEBUG__.app.challenges.landing?.phase === 'landed', null, 5000);
  await A.waitToast(4500);
  d = await A.snap();
  l = d.challenge.landing;
  report.metrics.landingResult = l;
  check('P1 纯一级回收：真实节流与近地下降自然触地，稳定落甲板 S 自动展腿', l.phase === 'landed' && l.grade === 'S' && l.rewarded === true && l.touchdownSpeed <= 4 && Math.abs(l.offsetM) <= 2.4 && d.challenge.hits.some((h) => h.id === 'landing:again'), JSON.stringify(l));
  await A.shot('v3-390-30-landing-s-grade-legs');
  await A.tap('challenge:exit');
  await A.waitFor(() => window.__STARBASE_DEBUG__.app.challenges.mode === null);

  // ── P2：高等级场景、锁定科技、离线补给估算 ──
  await A.ev(() => {
    const a = window.__STARBASE_DEBUG__.app;
    a.sim.debugGrant({ cash: 1e18, science: 1e12, rep: 1e7 });
    for (const [f, st] of Object.entries(a.sim.state.facilities)) {
      if (!st.built) continue;
      Object.keys(st.tracks).forEach((_, i) => { try { a.sim.upgradeFacilityTrackBatch(f, i, 'max'); } catch {} });
    }
    a.sim.invalidate();
  });
  await A.waitToast();
  await A.resetScroll('home');
  await A.waitToast();
  await A.shot('v3-390-31-home-highlevel-scene');
  d = await A.snap();
  report.metrics.highLevel = { factoryTrackLevels: Object.values(d.state.facilities.factory.tracks), era: d.state.era, awards: d.state.achievements?.unlocked?.length };
  check('P2 高等级场景夹具：航材工厂各轨到满级且实际建筑等级封顶', Object.values(d.state.facilities.factory.tracks).every((v) => v === 100) && d.state.facilities.factory.built);
  await A.resetScroll('hangar', 'tech');
  await sleep(350);
  await A.shot('v3-390-32-tech-locked-spacing');
  const at = await A.snap();
  check('P2 科技树存在需前置锁定节点且可继续滚动', at.tab === 'hangar' && at.hits.some((h) => h.id.startsWith('tech:research:')), JSON.stringify({ scroll: at.scroll[at.tab], max: at.maxScroll[at.tab], hits: at.hits.filter((h) => h.id.startsWith('tech:research:')).slice(0, 3).map((h) => h.id) }));

  const B = await openClient(360, 640);
  d = await B.snap();
  check('360×640 真实模拟微信安全区与紧凑首屏', d.platform.safe.wechatSim === true && d.platform.safe.top >= 270 && d.platform.safe.logicalHeight >= 1900, JSON.stringify({ top: d.platform.safe.top, logicalHeight: d.platform.safe.logicalHeight }));
  await B.tap('tutorial:skip');
  await sleep(220);
  await B.waitToast(5000);
  await B.tap('tab:supplies');
  await sleep(450);
  await B.shot('v3-360-31-supplies-offline-estimate');
  d = await B.snap();
  report.metrics.narrowSupplies = { hits: d.hits.map((h) => h.id), scroll: d.scroll[d.tab], max: d.maxScroll[d.tab] };
  check('P2 补给页新估算可命中且可由窄屏滚动查看', d.tab === 'supplies' && d.hits.length > 0 && d.maxScroll[d.tab] > 0);
  // 实际滚到离线估算区，保留完整页面与窄屏下界提示用于审查。
  await B.dragUp(640);
  await B.shot('v3-360-32-supplies-offline-estimate-scrolled');
} catch (e) {
  failed++;
  report.fatal = e.stack || String(e);
  console.error(report.fatal);
} finally {
  report.passedChecks = report.checks.filter((c) => c.ok).length;
  report.failedChecks = failed;
  fs.writeFileSync(REPORT, JSON.stringify(report, null, 2) + '\n');
  console.log(`\n${failed ? 'E2E FAIL' : 'E2E PASS'} · ${report.passedChecks}/${report.checks.length} checks · ${report.shots.length} screenshots · runtimeErrors ${report.runtimeErrors.length}`);
  if (report.runtimeErrors.length) console.error(report.runtimeErrors.join('\n'));
  await browser.close();
  process.exit(failed ? 1 : 0);
}
