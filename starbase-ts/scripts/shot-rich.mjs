import { chromium } from 'playwright-core';
import path from 'node:path'; import os from 'node:os';
const [,, name='rich-home', tSec='400', tab='home', sub=''] = process.argv;
const EXE = process.env.CHROME_PATH || path.join(os.homedir(), 'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
const OUT = path.resolve('..', 'docs/evidence-ts-v4/wip');
const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await page.goto('http://127.0.0.1:5173/?wechatSim=1', { waitUntil: 'load' });
await page.waitForTimeout(500);
await page.evaluate(([tSec, tab, sub]) => {
  const a = window.__STARBASE_DEBUG__.app;
  const s = a.sim.state;
  s.cash = 5200000; s.science = 880; s.reputation = 420; s.totalReputation = 4200;
  s.launchesTotal = 88; s.launchesSucceeded = 70; s.launchesFailed = 12;
  for (const id of Object.keys(s.facilities)) {
    s.facilities[id].built = true;
    for (const k of Object.keys(s.facilities[id].tracks)) s.facilities[id].tracks[k] = 12;
  }
  s.pipeline.refurbStock = 3;
  for (const id of Object.keys(s.rockets)) { s.rockets[id].unlocked = true; for (const k of Object.keys(s.rockets[id].subsystems)) s.rockets[id].subsystems[k] = 8; }
  s.activeRocket = 'T5';
  s.tech = ['t1','t2','t3'];
  s.autoLaunch = false;
  s.gameTimeSec = +tSec; s.lastTickAt = Date.now();
  a.sim.invalidate(); a.stats = a.sim.stats(); a.state = a.sim.state;
  if (tab !== 'home') a.switchTab(tab, sub || undefined);
}, [tSec, tab, sub]);
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(OUT, name + '.png') });
const snap = await page.evaluate(() => { const d = window.__STARBASE_DEBUG__.app.debugSnapshot(); return { tab: d.tab, sub: d.sub, maxScroll: d.maxScroll, toast: d.toast, hits: d.hits.length }; });
console.log(JSON.stringify(snap), errs.join('\n'));
await browser.close();
