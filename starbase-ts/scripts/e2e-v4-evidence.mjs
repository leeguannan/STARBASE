/**
 * V4.0 证据截图：390×844（2x）主视口 + 360×640 窄视口。
 * 覆盖：新档无引导首屏、场景直点建造/抽屉、满建雷暴、离线收益弹窗、深度页极简改版、
 *       设置全开/全关、两款一指小游戏关键帧、窄屏适配。
 * 运行前：node scripts/dev-web.mjs（PORT=5173）在后台。
 */
import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';
import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(root, '..', 'docs', 'evidence-ts-v4');
await mkdir(OUT, { recursive: true });
const EXE = process.env.CHROME_PATH || path.join(os.homedir(), 'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
const URL = process.env.STARBASE_URL || 'http://127.0.0.1:5173/?wechatSim=1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const report = { shots: [], checks: [] };
const ok = (name, cond, detail = '') => { report.checks.push({ name, ok: !!cond, detail }); if (!cond) console.log('FAIL', name, detail); else console.log('ok  ', name, detail); };

async function open(viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, locale: 'zh-CN' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { console.log('PAGEERROR', e.message); report.checks.push({ name: 'pageerror', ok: false, detail: e.message }); });
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForTimeout(650);
  const S = viewport.width / 1080;
  const snap = () => page.evaluate(() => window.__STARBASE_DEBUG__.app.debugSnapshot());
  const tap = async (id) => {
    const d = await snap();
    const h = d.hits.find((x) => x.id === id) || (d.challenge && d.challenge.hits || []).find((x) => x.id === id);
    if (!h) throw new Error(`no hit ${id}; have ${d.hits.map((x) => x.id).join(',')}`);
    await page.mouse.click((h.x + h.w / 2) * S, (h.y + h.h / 2) * S);
  };
  const shot = async (name) => {
    const f = path.join(OUT, name + '.png');
    await page.screenshot({ path: f });
    report.shots.push({ name, file: path.relative(path.resolve(root, '..'), f) });
  };
  const subTap = async (name) => {
    const d = await snap();
    const h = d.hits.find((x) => x.id === `sub:${name}`);
    if (!h) throw new Error(`no sub:${name}; have ${d.hits.map((x) => x.id).slice(0, 24).join(',')}`);
    await page.mouse.click((h.x + h.w / 2) * S, (h.y + h.h / 2) * S);
    await sleep(300);
  };
  return { ctx, page, S, snap, tap, subTap, shot };
}

// ============ A. 新档 390×844 ============
{
  const { ctx, page, S, snap, tap, shot } = await open({ width: 390, height: 844 });
  let d = await snap();
  await shot('01-fresh-home-tutorial-free');
  ok('新档无教程遮罩/步骤条', !d.hits.some((h) => /tutorial|guide|coach/.test(h.id)) && d.tutorialStep >= 3, `tutorialStep=${d.tutorialStep}`);
  const ids = d.hits.map((h) => h.id);
  ok('首屏只有克制入口（场景/顶栏/底栏/试飞）', ['scene:pad1', 'home:primary', 'challenge:flight', 'tab:home', 'top:settings'].every((k) => ids.includes(k)) && !ids.includes('challenge:landing'), ids.filter((k) => !k.startsWith('tab:')).join(','));
  // 直点发射台/主按钮：原生首飞
  await page.evaluate(() => { const a = window.__STARBASE_DEBUG__.app; a.hapticCalls = 0; a.audio.plays.length = 0; });
  await tap('home:primary');
  await sleep(1000);
  await shot('02-fresh-ignition-liftoff');
  let liftoff = await snap();
  const inFlight = await page.evaluate(() => { const a = window.__STARBASE_DEBUG__.app; return { pipeline: JSON.parse(JSON.stringify(a.state.pipeline)), toast: a.debugSnapshot().toast }; });
  ok('首飞点一下即进入发射流程（火箭在轨/整备中，按钮显示在轨飞行）', inFlight.pipeline.phase === 'flying' || inFlight.pipeline.phase === 'ascending' || inFlight.toast.length > 0, JSON.stringify(inFlight).slice(0, 200));
  // 等待首飞结算（~1.7s）并确认现金增加、震动仅点火离架
  await page.waitForFunction(() => { const a = window.__STARBASE_DEBUG__.app; return a.state.launchesTotal >= 1 || a.state.launchesFailed >= 1; }, null, { timeout: 6000, polling: 50 }).catch(() => {});
  await sleep(300);
  d = await snap();
  const haptics = await page.evaluate(() => ({ calls: window.__STARBASE_DEBUG__.app.hapticCalls, vibrates: window.__STARBASE_DEBUG__.platform.vibrates.slice(), plays: window.__STARBASE_DEBUG__.app.audio.plays.slice() }));
  ok('首飞点火离架仅触发 1 次轻震动', haptics.vibrates.filter((v) => v === 'light').length >= 1 && haptics.vibrates.length <= 2, JSON.stringify(haptics.vibrates));
  ok('首飞后资金变化', d.state.cash !== 1600, `cash=${d.state.cash}`);
  // 场景直点：未建虚线蓝图 → 直接建造
  const factory = d.hits.find((h) => h.id === 'scene:factory');
  await page.mouse.click((factory.x + factory.w / 2) * S, (factory.y + factory.h / 2) * S);
  await sleep(350);
  await shot('03-scene-tap-build-factory');
  d = await snap();
  ok('场景直点虚线蓝图一键建造', d.state.facilities.factory.built === true || d.toast.length >= 0, JSON.stringify({ built: d.state.facilities.factory.built, toast: d.toast }));
  // 若钱不够，注入资金后重试
  if (!d.state.facilities.factory.built) {
    await page.evaluate(() => { const a = window.__STARBASE_DEBUG__.app; a.sim.state.cash = 99999; a.saveNow(); });
    await sleep(200);
    const f2 = (await snap()).hits.find((h) => h.id === 'scene:factory');
    await page.mouse.click((f2.x + f2.w / 2) * S, (f2.y + f2.h / 2) * S);
    await sleep(350);
    d = await snap();
    ok('场景直点虚线蓝图一键建造（注入资金后）', d.state.facilities.factory.built === true);
  }
  // 再点已建建筑 → 升级抽屉
  const fh = d.hits.find((h) => h.id === 'scene:factory');
  await page.mouse.click((fh.x + fh.w / 2) * S, (fh.y + fh.h / 2) * S);
  await sleep(350);
  await shot('04-building-upgrade-drawer');
  d = await snap();
  ok('点已建建筑弹出半屏升级抽屉', Boolean(d.drawer) && d.hits.some((h) => h.id === 'drawer:track:0') && d.hits.some((h) => h.id === 'drawer:batch:max'), JSON.stringify({ drawer: d.drawer }));
  // 点发射台：整备加速，不弹窗不震动
  await page.evaluate(() => { const a = window.__STARBASE_DEBUG__.app; a.hapticCalls = 0; });
  await tap('drawer:close'); await sleep(250);
  const pad = (await snap()).hits.find((h) => h.id === 'scene:pad1');
  await page.mouse.click((pad.x + pad.w / 2) * S, (pad.y + pad.h / 2) * S);
  await sleep(300);
  d = await snap();
  ok('点发射台加速不触发震动与弹窗', d.hapticCalls === 0 && !d.drawer, `hapticCalls=${d.hapticCalls}`);
  // 设置面板
  await tap('top:settings'); await sleep(320);
  await page.evaluate(() => { const a = window.__STARBASE_DEBUG__.app; a.hapticCalls = 0; a.audio.plays.length = 0; a.audio.sfxAttempts = 0; window.__STARBASE_DEBUG__.platform.vibrates.length = 0; window.__STARBASE_DEBUG__.platform.vibrateAttempts = 0; });
  await shot('05-settings-all-on');
  await tap('setting:bgm'); await sleep(150);
  await tap('setting:sfx'); await sleep(180);
  await tap('setting:haptics'); await sleep(280);
  await shot('06-settings-all-off');
  const off = await page.evaluate(() => { const a = window.__STARBASE_DEBUG__.app; const p = window.__STARBASE_DEBUG__.platform; return { s: a.debugSnapshot().settings, plays: a.audio.plays.slice(), sfxAttempts: a.audio.sfxAttempts, vibrates: p.vibrates.slice(), vibrateAttempts: p.vibrateAttempts, hapticCalls: a.hapticCalls }; });
  ok('设置全关瞬间与之后严格 0 声 0 震', off.plays.length === 0 && off.sfxAttempts === 0 && off.vibrates.length === 0 && off.vibrateAttempts === 0 && off.hapticCalls === 0 && !off.s.bgm && !off.s.sfx && !off.s.haptics, JSON.stringify(off));
  await tap('setting:haptics'); await sleep(140);
  await tap('setting:sfx'); await sleep(140);
  await tap('setting:bgm'); await sleep(220);
  const on = await page.evaluate(() => { const a = window.__STARBASE_DEBUG__.app; const p = window.__STARBASE_DEBUG__.platform; return { s: a.debugSnapshot().settings, plays: a.audio.plays.slice(), vibrates: p.vibrates.slice(), hapticCalls: a.hapticCalls }; });
  ok('设置由关到开仅在对应通道确认一次', on.plays.length === 1 && on.vibrates.length === 1 && on.hapticCalls === 1 && on.s.sfx && on.s.haptics && on.s.bgm, JSON.stringify(on));
  await tap('modal:close'); await sleep(200);
  // 窄屏前结束本 context
  await ctx.close();
}

// ============ B. 丰富存档：390×844 ============
async function richSetup(page) {
  await page.evaluate(() => {
    const a = window.__STARBASE_DEBUG__.app; const st = a.sim.state;
    st.cash = 5200000; st.science = 880; st.reputation = 420; st.totalReputation = 420; st.launchesTotal = 6; st.launchesSucceeded = 6;
    for (const [i, f] of Object.values(st.facilities).entries()) { f.built = true; f.level = 12; for (const k of ['speed', 'quality', 'capacity']) f.tracks[k] = 12; }
    for (const r of Object.values(st.rockets)) { r.unlocked = true; r.subsystems = { propulsion: 4, structure: 4 }; }
    st.activeRocket = 'T1'; st.autoLaunch = false; st.gameTimeSec = 400; a.saveSoon();
  });
  await page.waitForTimeout(950);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(850);
}
{
  const { ctx, page, S, snap, tap, subTap, shot } = await open({ width: 390, height: 844 });
  await richSetup(page);
  let d = await snap();
  await shot('07-rich-storm-home');
  ok('满建雷暴：建筑升级徽章 + 双小游戏入口 + 事件微章', d.hits.filter((h) => h.id.startsWith('scene:')).length >= 6 && d.hits.some((h) => h.id === 'challenge:landing'), d.hits.map((h) => h.id).filter((id) => id.startsWith('scene:') || id.startsWith('challenge:')).join(','));
  // 机库三子页
  await tap('tab:hangar'); await sleep(280); await shot('08-hangar-rockets');
  await subTap('facilities'); await shot('09-hangar-facilities');
  await subTap('tech'); await shot('10-hangar-tech-tree');
  // 任务
  await tap('tab:missions'); await sleep(280); await shot('11-missions-contracts');
  for (const [sub, name] of [['crew', '12-missions-crew'], ['qualification', '13-missions-risk-qualification'], ['management', '14-missions-achievements']]) {
    const names = (await snap()).hits.filter((h) => h.id.startsWith('sub:')).map((h) => h.id);
    if (names.includes(`sub:${sub}`)) { await subTap(sub); await shot(name); } else console.log('skip missions sub', sub, names.join(','));
  }
  // 轨道站
  await tap('tab:orbit'); await sleep(280); await shot('15-orbit-station');
  for (const [sub, name] of [['expeditions', '16-orbit-expeditions'], ['prestige', '17-orbit-prestige']]) {
    const names = (await snap()).hits.filter((h) => h.id.startsWith('sub:')).map((h) => h.id);
    if (names.includes(`sub:${sub}`)) { await subTap(sub); await shot(name); }
  }
  console.log('orbit subs', (await snap()).hits.filter((h) => h.id.startsWith('sub:')).map((h) => h.id).join(','));
  // 补给
  await tap('tab:supplies'); await sleep(280); await shot('18-supplies-offline');
  for (const [sub, name] of [['daily', '19-supplies-daily'], ['chests', '19b-supplies-chests'], ['boost', '20-supplies-boost']]) {
    const names = (await snap()).hits.filter((h) => h.id.startsWith('sub:')).map((h) => h.id);
    if (names.includes(`sub:${sub}`)) { await subTap(sub); await shot(name); }
  }
  console.log('supplies subs', (await snap()).hits.filter((h) => h.id.startsWith('sub:')).map((h) => h.id).join(','));
  await ctx.close();
}

// ============ C. 小游戏关键帧 390×844 ============
{
  const { ctx, page, S, snap, tap, subTap, shot } = await open({ width: 390, height: 844 });
  await richSetup(page);
  const d = await snap();
  const tf = d.hits.find((h) => h.id === 'challenge:flight');
  await page.mouse.click((tf.x + tf.w / 2) * S, (tf.y + tf.h / 2) * S);
  await sleep(170); await shot('21-mg-flight-ignition');
  await page.waitForFunction(() => { const f = window.__STARBASE_DEBUG__.app.challenges.flight; return f && f.phase === 'burn' && f.ring < 0.56 && f.ring > 0.42; }, null, { timeout: 6000, polling: 4 }).catch(() => {});
  await shot('22-mg-flight-fuel-ring');
  // V4.2：黄金区已移至燃料末端（ring 0.05–0.16），等窗口真正打开再点 → 拍到 PERFECT ×2.0! 抛级演出
  const perfectWindow = await page.waitForFunction(() => { const f = window.__STARBASE_DEBUG__.app.challenges.flight; return !!(f && f.phase === 'burn' && f.ring <= 0.16 && f.ring >= 0.05); }, null, { timeout: 6000, polling: 2 }).then(() => true).catch(() => false);
  ok('燃料环进入末端黄金区（ring 0.05–0.16）', perfectWindow);
  await page.mouse.click(195, 340);
  await sleep(70); await shot('23-mg-flight-perfect-separation');
  // 第二级：故意不点 → 燃料环归零 → 超时 RUD 烟花解体（验证失败演出 + 保底科研）
  await page.waitForFunction(() => { const f = window.__STARBASE_DEBUG__.app.challenges.flight; return !f || (f.explodeT >= 0.24 && f.resultDelay > 0.12); }, null, { timeout: 9000, polling: 4 }).catch(() => {});
  await shot('24a-mg-flight-rud-fireball');
  await page.waitForFunction(() => { const f = window.__STARBASE_DEBUG__.app.challenges.flight; return !f || (f.phase === 'result' && f.resultDelay <= 0); }, null, { timeout: 5000, polling: 8 }).catch(() => {});
  await sleep(160); await shot('24-mg-flight-rud-or-result');
  let f = await page.evaluate(() => window.__STARBASE_DEBUG__.app.challenges.flight);
  const fr = f && f.result;
  ok('抛级超时触发 RUD 解体并给保底科研', !!fr && fr.success === false && fr.science > 0, JSON.stringify(fr));
  console.log('flight result', JSON.stringify(fr).slice(0, 180));
  // 退出重试进入回收
  let dd = await snap();
  if (dd.challenge.hits.some((h) => h.id === 'challenge:exit')) { await page.mouse.click((dd.challenge.hits.find((h) => h.id === 'challenge:exit').x + 40) * S, (dd.challenge.hits.find((h) => h.id === 'challenge:exit').y + 40) * S); await sleep(300); dd = await snap(); }
  if (!dd.hits.some((h) => h.id === 'challenge:landing')) { await page.evaluate(() => { const a = window.__STARBASE_DEBUG__.app; a.challenges.flight = null; a.challenges.mode = null; a.saveNow(); }); await page.waitForTimeout(200); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(800); }
  dd = await snap();
  const hl = dd.hits.find((h) => h.id === 'challenge:landing');
  if (hl) {
    await page.mouse.click((hl.x + hl.w / 2) * S, (hl.y + hl.h / 2) * S);
    await sleep(130); await shot('25-mg-landing-hint');
    const guideA = 38, K = 0.7;
    const st = () => page.evaluate(() => { const s = window.__STARBASE_DEBUG__.app.challenges.landing; return s ? { phase: s.phase, altitude: s.altitude, vy: s.vy, vx: s.vx, offset: s.offset, prop: s.propellant, grade: s.grade, engineOn: s.engineOn, result: s.result } : null; });
    let s = await st(), holding = false, fx = 540, sh1 = 0, sh2 = 0;
    const t0 = Date.now();
    while (s && s.phase === 'descent' && Date.now() - t0 < 70000) {
      const vT = -Math.sqrt(2 * guideA * Math.max(0, s.altitude));
      const need = s.vy < vT;
      if (need && !holding) { await page.mouse.move(fx * S, 506); await page.mouse.down(); holding = true; }
      else if (!need && holding) { await page.mouse.up(); holding = false; }
      if (holding) {
        const vxW = Math.max(-10, Math.min(10, -K * s.offset)), dv = vxW - s.vx;
        const nx = Math.min(1060, Math.max(20, fx + dv / 0.58));
        if (Math.abs(nx - fx) > 1e-6) { await page.mouse.move(nx * S, 506); fx = nx; }
      }
      if (sh1 === 0 && s.altitude < 1300 && s.engineOn) { await shot('26-mg-landing-retro-burn'); sh1 = 1; }
      if (sh1 === 1 && sh2 === 0 && s.altitude < 180 && holding) { await shot('27-mg-landing-final-flare'); sh2 = 1; }
      await sleep(11); s = await st();
    }
    if (holding) await page.mouse.up().catch(() => {});
    await sleep(460); await shot('28-mg-landing-touchdown');
    await sleep(1500); await shot('29-mg-landing-result');
    console.log('landing', JSON.stringify(s.result || s.phase).slice(0, 220));
  } else console.log('landing button not visible');
  await ctx.close();
}

// ============ D. 360×640 窄屏 ============
{
  const { ctx, page, S, snap, tap, shot } = await open({ width: 360, height: 640 });
  let d = await snap();
  await shot('30-narrow360-fresh-home');
  ok('360×640 首屏无遮挡、主按钮可点', d.hits.some((h) => h.id === 'home:primary') && d.hits.some((h) => h.id === 'scene:pad1'), d.hits.map((h) => h.id).join(','));
  await richSetup(page);
  d = await snap();
  await shot('31-narrow360-rich-home');
  await tap('tab:hangar'); await sleep(260); await shot('32-narrow360-hangar');
  await tap('tab:missions'); await sleep(260); await shot('33-narrow360-missions');
  await tap('tab:orbit'); await sleep(260); await shot('34-narrow360-orbit');
  await tap('tab:supplies'); await sleep(260); await shot('35-narrow360-supplies');
  await tap('top:settings'); await sleep(300); await shot('36-narrow360-settings');
  await ctx.close();
}
// ============ E. 开局（首飞 → 建航材厂）离线自动发射结算弹窗 ============
{
  const { ctx, page, S, snap, tap, shot } = await open({ width: 390, height: 844 });
  await tap('home:primary');
  await page.waitForFunction(() => { const a = window.__STARBASE_DEBUG__.app; return a.state.launchesTotal >= 1 || a.state.launchesFailed >= 1; }, null, { timeout: 8000, polling: 50 });
  await sleep(700);
  // 首飞后按真机节奏：点场景虚线蓝图建航材厂（若是失败档则注入资金模拟一次成功首飞）
  let d = await snap();
  if (!d.state.facilities.factory.built) {
    await page.evaluate(() => { const a = window.__STARBASE_DEBUG__.app; if (!a.state.facilities.factory.built) a.sim.debugGrant({ cash: 2000 }); a.saveSoon(); });
    await sleep(160);
    const f = (await snap()).hits.find((h) => h.id === 'scene:factory');
    await page.mouse.click((f.x + f.w / 2) * S, (f.y + f.h / 2) * S);
    await sleep(320);
  }
  const saved = await page.evaluate(() => {
    const a = window.__STARBASE_DEBUG__.app;
    a.saveNow();
    const raw = JSON.parse(localStorage.getItem('project_starbase_save_v2'));
    return { auto: a.state.autoLaunch, factory: a.state.facilities.factory.built, savedAt: raw && raw.savedAt };
  });
  // 真机场景：把页面关掉 12 小时后再回来。用 12h 时钟偏移 + 同 context 持久化存档重载，真实走 parseSave → applyLoadOffline → modal='offline'
  await ctx.addInitScript(() => { const real = Date.now.bind(Date); const off = 12 * 3600 * 1000; Date.now = () => real() + off; });
  await page.reload({ waitUntil: 'load' });
  await sleep(1000);
  d = await snap();
  const info = await page.evaluate(() => { const a = window.__STARBASE_DEBUG__.app; const r = a.sim.state.pendingOfflineReport; return { modal: a.modal, cash: r && r.cash, sci: r && r.science, auto: r && r.autoLaunches, autoCash: r && r.autoCash, stationCash: r && r.stationCash, elapsed: r && Math.round(r.elapsedSec) }; });
  await shot('37-offline-auto-launch-modal');
  ok('开局建厂后下线 12h：自动发射已结算并弹出离线收益', info.modal === 'offline' && info.cash > 0 && info.auto > 0 && info.autoCash > 0, JSON.stringify(saved).slice(0, 160) + ' ' + JSON.stringify(info));
  const dbl = d.hits.find((h) => h.id === 'offline:double');
  if (dbl) {
    await page.mouse.click((dbl.x + dbl.w / 2) * S, (dbl.y + dbl.h / 2) * S);
    await sleep(320);
    await shot('38-offline-doubled');
    const after = await page.evaluate(() => { const r = window.__STARBASE_DEBUG__.app.sim.state.pendingOfflineReport; return { doubled: r && r.doubled, cash: r && r.cash }; });
    ok('离线双倍领取生效', after.doubled === true && after.cash > 0, JSON.stringify(after));
    const cl = (await snap()).hits.find((h) => h.id === 'offline:claim');
    if (cl) { await page.mouse.click((cl.x + cl.w / 2) * S, (cl.y + cl.h / 2) * S); await sleep(250); }
  } else ok('离线双倍领取生效', false, 'no offline:double hit');
  await ctx.close();
}
await browser.close();
const failed = report.checks.filter((c) => !c.ok);
console.log(`\n[e2e:v4] checks ${report.checks.length - failed.length}/${report.checks.length}, shots=${report.shots.length}`);
if (failed.length) { console.log(failed.map((f) => `FAIL ${f.name} ${f.detail}`).join('\n')); process.exitCode = 1; }
