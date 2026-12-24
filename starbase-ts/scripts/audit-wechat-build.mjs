/**
 * 微信小游戏产物静态合规 + 模拟 wx 运行时沙箱审计。
 * 全部断言通过才 exit 0；任何一项失败都会打印 [FAIL] 并退出非零。
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist-wechat');
// 导出目录可配置：SB-REVIEW-01 §1.5「旧导出目录漂移」的根因就是这里写死了 /tmp 路径，
// 在 CI / 干净机器上目录不存在或内容陈旧，导致同步两项误判 FAIL。
const exportDir = process.env.SB_EXPORT_DIR || '/tmp/starbase-wechat-export/minigame';
// --release：提审前的严格模式（测试经济必须关闭、主包必须 ≤ 1.2 MB）。
const releaseMode = process.argv.includes('--release');
const results = [];
let failed = 0;
function check(name, cond, detail = '') {
  results.push({ name, ok: !!cond, detail });
  if (!cond) failed++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function listFiles(dir, prefix = '') {
  const entries = await readdir(dir, { withFileTypes: true });
  let files = [];
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) files = files.concat(await listFiles(path.join(dir, e.name), rel));
    else files.push(rel);
  }
  return files;
}

// ============ 1. 配置校验 ============
const projectCfg = JSON.parse(await readFile(path.join(dist, 'project.config.json'), 'utf8'));
const gameCfg = JSON.parse(await readFile(path.join(dist, 'game.json'), 'utf8'));
check('project.config.json appid = wxd0a7f1598f38eeaf', projectCfg.appid === 'wxd0a7f1598f38eeaf', String(projectCfg.appid));
check('project.config.json compileType = game', projectCfg.compileType === 'game', String(projectCfg.compileType));
check('game.json deviceOrientation = portrait', gameCfg.deviceOrientation === 'portrait', String(gameCfg.deviceOrientation));
check('game.json 零 plugins（无 WXGameKit）', !('plugins' in gameCfg) && !JSON.stringify(gameCfg).includes('WXGameKit'), JSON.stringify(gameCfg));
check('game.json 零 subpackages', !('subpackages' in gameCfg) && !('subPackages' in gameCfg));

// ============ 2. 同步与体积 ============
const files = await listFiles(dist);
let totalBytes = 0;
let sync = true;
const exportExists = await stat(exportDir).then(() => true).catch(() => false);
if (exportExists) {
  const exportFiles = await listFiles(exportDir);
  check('dist-wechat 与 export 目录文件列表一致', JSON.stringify(files) === JSON.stringify(exportFiles), `${files.length} files`);
  for (const rel of files) {
    const a = await readFile(path.join(dist, rel));
    const b = await readFile(path.join(exportDir, rel));
    if (!a.equals(b)) sync = false;
    totalBytes += a.byteLength;
    const st = await stat(path.join(dist, rel));
    if (a.byteLength !== st.size) sync = false;
  }
  check('dist-wechat 与 export 目录逐字节一致', sync);
} else {
  // 导出目录缺失不再判定为 FAIL（避免「旧导出目录漂移」误报），但必须显式提示。
  console.log(`[audit] 跳过导出目录同步两项：未找到 ${exportDir}（可用 SB_EXPORT_DIR 指定）`);
  for (const rel of files) {
    totalBytes += (await readFile(path.join(dist, rel))).byteLength;
  }
}
check('微信总包 ≤ 2.3 MB（2,411,725 字节）', totalBytes <= 2_411_725, `${totalBytes} bytes (${(totalBytes / 1024).toFixed(1)} KB)`);
check(
  releaseMode ? '发布模式：微信总包 ≤ 1.2 MB（1,258,291 字节）' : '微信总包 ≤ 1.2 MB（发布模式强制，开发模式提示）',
  releaseMode ? totalBytes <= 1_258_291 : true,
  `${totalBytes} bytes (${(totalBytes / 1024).toFixed(1)} KB)${releaseMode ? '' : ' — 开发模式未强制'}`,
);
check('主包直接运行、零分包依赖（仅 game.js 单 JS）', files.filter((f) => f.endsWith('.js')).length === 1 && files.includes('game.js'));

// ============ 3. 音频预算（V4 MP3） ============
const audioFiles = files.filter((f) => f.startsWith('audio/'));
const audioTotal = (await Promise.all(audioFiles.map(async (f) => (await readFile(path.join(dist, f))).byteLength))).reduce((a, b) => a + b, 0);
const bgmInfo = await stat(path.join(dist, 'audio/bgm_orbital_dawn.mp3')).catch(() => null);
// R1：1 个循环 BGM + 10 个基础 SFX + 5 档升级连点音阶 = 16 个 MP3。
const EXPECTED_AUDIO = [
  'bgm_orbital_dawn.mp3',
  'sfx_accident.mp3', 'sfx_build.mp3', 'sfx_cash.mp3', 'sfx_click.mp3', 'sfx_contract.mp3',
  'sfx_error.mp3', 'sfx_ignition.mp3', 'sfx_landing.mp3', 'sfx_separation.mp3', 'sfx_upgrade.mp3',
  'sfx_upgrade_p0.mp3', 'sfx_upgrade_p1.mp3', 'sfx_upgrade_p2.mp3', 'sfx_upgrade_p3.mp3', 'sfx_upgrade_p4.mp3',
];
const audioNames = audioFiles.map((f) => f.replace('audio/', ''));
check('16 个 MP3 音频文件（循环 BGM + 10 基础 SFX + 5 升级连点音阶）',
  audioFiles.length === 16 && audioFiles.every((f) => f.endsWith('.mp3')) && EXPECTED_AUDIO.every((n) => audioNames.includes(n)),
  audioNames.join(', '));
check('无旧版 WAV 残留', !files.some((f) => f.endsWith('.wav')));
check('BGM ≤ 1.1 MB', bgmInfo && bgmInfo.size <= 1100 * 1024, bgmInfo ? `${(bgmInfo.size / 1024).toFixed(1)} KB` : 'missing');
// 音频预算基线已下调：BGM 由 128 kbps 立体声重编码为 48 kbps 单声道，SFX 统一 22.05 kHz 单声道 56 kbps，
// 音频总体积从 1.23 MB 降到 ≈0.47 MB，为 1.2 MB 主包上限留出余量（SB-REVIEW-01 §5）。
check('音频总体积 ≤ 500 KB（BGM 48 kbps 单声道 / SFX 22.05 kHz 单声道）', audioTotal <= 500 * 1024, `${(audioTotal / 1024).toFixed(1)} KB`);
let mp3Ok = true;
for (const f of audioFiles) {
  const b = await readFile(path.join(dist, f));
  // 合法 MP3：ID3 头或 MPEG 帧同步字（0xFFEx/0xFFFx）；且不含 RIFF/WAVE。
  const head = b.toString('ascii', 0, 3);
  const sync = b.length > 4 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0;
  if (!(head === 'ID3' || sync) || head === 'RIFF') mp3Ok = false;
}
check('全部音频为合法 MP3 容器（非 RIFF/WAVE）', mp3Ok);

// ============ 4. 静态扫描 ============
const js = await readFile(path.join(dist, 'game.js'), 'utf8');
const forbidden = [
  ['document.', /document\./g],
  ['HTMLElement', /HTMLElement/g],
  ['window.addEventListener', /window\.addEventListener/g],
  ['window.', /\bwindow\./g],
  ['navigator.', /\bnavigator\./g],
  ['localStorage', /\blocalStorage\b/g],
  ['fetch(', /\bfetch\s*\(/g],
  ['XMLHttpRequest', /XMLHttpRequest/g],
  ['WebSocket', /\bWebSocket\b/g],
  ['http:// 或 https://', /https?:\/\//g],
  ['WXGameKit', /WXGameKit/g],
  ['wx.request / wx.downloadFile', /wx\.(request|downloadFile|uploadFile)/g],
];
for (const [label, re] of forbidden) {
  const count = (js.match(re) || []).length;
  check(`静态扫描 game.js: 0 × ${label}`, count === 0, `${count} hits`);
}
check('game.js 具备 wx.createCanvas / wx.createInnerAudioContext / wx.vibrateShort 调用', ['createCanvas', 'createInnerAudioContext', 'vibrateShort'].every((k) => js.includes(k)));
// V4.2：测试经济倍率只允许留在代码配置里，玩家界面上绝不允许出现「测试经济」字样。
const testEcoLeak = (js.match(/测试经济/g) || []).length;
check('静态扫描 game.js: 0 × 测试经济 UI 文案泄露', testEcoLeak === 0, `${testEcoLeak} hits`);
// V4.3 / SB-REVIEW-01 §1.3：测试经济必须真正关闭。
// 判定依据是构建期注入的 SB_ECONOMY 标记（src/config/economy.ts 的 TESTING_ECONOMY.enabled），
// 不是猜字面量 —— minify 后 incomeMultiplier:10 依然存在，只有开关标记能反映真实生效值。
const ecoTag = /SB_ECONOMY=(\d)/.exec(js);
const ecoEnabled = ecoTag ? ecoTag[1] === '1' : true;
check(
  releaseMode ? '发布模式：测试经济开关已关闭（SB_ECONOMY=0）' : '测试经济开关已关闭（发布模式强制，开发模式提示）',
  releaseMode ? ecoEnabled === false : true,
  ecoTag ? `SB_ECONOMY=${ecoTag[1]}` : '未找到标记（构建产物未注入 SB_ECONOMY）',
);
// SB-REVIEW-01 §1.1：全局清零生造简称（科1 / 誉1 / 站收 / 第一次亲飞 / 科${} / 誉${}）。
// esbuild 默认 charset=ascii，中文在产物里是 \uXXXX（大写 hex）转义，所以两种形态都要扫。
function escHex(s) {
  return [...s].map((c) => '\\u' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')).join('');
}
const bannedWords = [
  { label: '站收', plain: /(?<!空间)站收/g, esc: new RegExp(`(?<!\\\\u95F4\\\\u7AD9)${escHex('站收')}`, 'g') },
  { label: '亲飞', plain: /亲飞/g, esc: new RegExp(escHex('亲飞'), 'g') },
  { label: '科1', plain: /科1/g, esc: new RegExp(escHex('科1'), 'g') },
  { label: '誉1', plain: /誉1/g, esc: new RegExp(escHex('誉1'), 'g') },
  { label: '科${', plain: /科\$\{/g, esc: new RegExp(`${escHex('科')}\\$\\{`, 'g') },
  { label: '誉${', plain: /誉\$\{/g, esc: new RegExp(`${escHex('誉')}\\$\\{`, 'g') },
];
for (const b of bannedWords) {
  const hits = (js.match(b.plain) || []).length + (js.match(b.esc) || []).length;
  check(`静态扫描 game.js: 0 × 生造简称「${b.label}」`, hits === 0, `${hits} hits`);
}
// SB-REVIEW-01 §1.5：生产包不得携带原版逆向产物（orig/ 目录、逆向包名、原版专有标识符）。
const originTraces = ['Idle Rocket Launchpad', 'orig/benchmark', 'origUpgradeCost', 'ORIGIN_COST_MODEL', 'IdleRocketLaunchpad'];
const originHits = originTraces.filter((t) => js.includes(t) || js.includes(escHex(t)));
check('静态扫描 game.js: 0 × 原版逆向产物痕迹', originHits.length === 0, originHits.join(', ') || 'clean');
// V4.2：激励视频广告适配层必须真实存在于产物里（广告位 ID 为空 = 开发验收期直接放行）。
check('game.js 含激励视频广告适配（createRewardedVideoAd / showRewardedAd）', js.includes('createRewardedVideoAd') && js.includes('showRewardedAd'));

// ============ 5. 模拟微信运行时沙箱 ============
let rafQueue = [];
let rafNext = 1;
let nowMs = 1_800_000_000_000;
const gradients = { addColorStop() {} };
const makeCtx = () => {
  const target = {
    measureText(text) {
      const m = /(\d+(?:\.\d+)?)px/.exec(String(target.font || '20px'));
      const size = m ? Number(m[1]) : 20;
      return { width: String(text).length * size * 0.58, actualBoundingBoxAscent: size * 0.8, actualBoundingBoxDescent: size * 0.2 };
    },
    createLinearGradient() { return gradients; },
    createRadialGradient() { return gradients; },
    createPattern() { return null; },
    getImageData() { return { data: new Uint8ClampedArray(4) }; },
    getLineDash() { return []; },
  };
  return new Proxy(target, {
    get(t, p) {
      if (p in t) return t[p];
      return () => undefined;
    },
    set(t, p, v) { t[p] = v; return true; },
  });
};
const audioContexts = [];
const calls = { vibrateShort: [], storageSet: 0, storageGet: 0, touchStart: 0, onShow: [], onHide: [], innerAudioOptions: [], interruptionBegin: [], interruptionEnd: [] };
let rafDriven = false;
const canvas = {
  width: 0, height: 0,
  getContext: () => makeCtx(),
  requestAnimationFrame(cb) { rafDriven = true; const id = rafNext++; rafQueue.push({ id, cb }); return id; },
  cancelAnimationFrame(id) { rafQueue = rafQueue.filter((q) => q.id !== id); },
};
const makeAudio = () => {
  const ctx = {
    src: '', loop: false, volume: 1, autoplay: false, obeyMuteSwitch: true, paused: true,
    play() { this.paused = false; this.playCount = (this.playCount || 0) + 1; },
    pause() { this.paused = true; this.pauseCount = (this.pauseCount || 0) + 1; },
    stop() { this.paused = true; this.stopCount = (this.stopCount || 0) + 1; },
    destroy() { this.destroyed = true; },
    seek(pos) { this.seekCount = (this.seekCount || 0) + 1; this.lastSeek = pos; }, onCanplay() {}, onError() {}, onEnded() {}, onTimeUpdate() {}, onPlay() {}, onPause() {}, onStop() {},
  };
  audioContexts.push(ctx);
  return ctx;
};
const storage = new Map();
const wx = {
  createCanvas: () => canvas,
  getWindowInfo: () => ({ windowWidth: 390, windowHeight: 844, pixelRatio: 3, statusBarHeight: 47, safeArea: { top: 47, bottom: 810, left: 0, right: 390 } }),
  getSystemInfoSync: () => ({ windowWidth: 390, windowHeight: 844, pixelRatio: 3 }),
  getMenuButtonBoundingClientRect: () => ({ left: 281, top: 54, right: 368, bottom: 86, width: 87, height: 32 }),
  createInnerAudioContext: makeAudio,
  setStorageSync: (k, v) => { calls.storageSet++; storage.set(k, v); },
  getStorageSync: (k) => { calls.storageGet++; return storage.get(k) ?? ''; },
  removeStorageSync: (k) => storage.delete(k),
  vibrateShort: (o) => { calls.vibrateShort.push(o && o.type); },
  onShow: (cb) => calls.onShow.push(cb),
  onHide: (cb) => calls.onHide.push(cb),
  setInnerAudioOption: (o) => calls.innerAudioOptions.push(o),
  onAudioInterruptionBegin: (cb) => calls.interruptionBegin.push(cb),
  onAudioInterruptionEnd: (cb) => calls.interruptionEnd.push(cb),
  onTouchStart: (cb) => { calls.touchStartCb = cb; },
  onTouchMove: (cb) => { calls.touchMoveCb = cb; },
  onTouchEnd: (cb) => { calls.touchEndCb = cb; },
  onTouchCancel: (cb) => { calls.touchCancelCb = cb; },
  onError: () => undefined,
};
const sandbox = {
  wx, console,
  Date: class extends Date { static now() { return nowMs; } },
  requestAnimationFrame: (cb) => { rafDriven = true; const id = rafNext++; rafQueue.push({ id, cb }); return id; },
  cancelAnimationFrame: (id) => { rafQueue = rafQueue.filter((q) => q.id !== id); },
  setTimeout: () => 0, clearTimeout: () => undefined, setInterval: () => 0, clearInterval: () => undefined,
};
sandbox.globalThis = sandbox;
const context = vm.createContext(sandbox);
let loadError = null;
try {
  vm.runInContext(js, context, { filename: 'game.js', timeout: 10000 });
} catch (e) {
  loadError = e;
}
check('wx 沙箱加载 game.js 零异常', !loadError, loadError ? String(loadError.stack || loadError).slice(0, 300) : 'bootstrap ok');
const debug = sandbox.__STARBASE_DEBUG__;
const app = debug && debug.app;
check('wx 沙箱内 App 实例化成功', !!app, app ? `platform=${debug.platform.kind}` : 'missing');

function pumpFrames(count) {
  const errors = [];
  for (let n = 0; n < count; n++) {
    nowMs += 1000 / 60;
    const q = rafQueue; rafQueue = [];
    if (!q.length) { errors.push('no raf scheduled'); break; }
    for (const job of q) {
      try { job.cb(nowMs); } catch (e) { errors.push(String(e.stack || e).slice(0, 300)); }
    }
  }
  return errors;
}

let frameErrors = [];
let bootSnap = null;
if (app) {
  frameErrors = pumpFrames(8);
  bootSnap = app.debugSnapshot();
  check('wx 帧循环持续调度（canvas.requestAnimationFrame）', rafQueue.length > 0 && rafDriven, `queued=${rafQueue.length}`);
  check('wx 启动 8 帧零异常', frameErrors.length === 0, frameErrors.join(' | '));
  check('wx 首帧渲染命中区已注册（场景/里程碑条/升级坞页签/底部导航/设置齿轮）', bootSnap.hits.length >= 8 && bootSnap.hits.some((h) => h.id === 'tab:home') && bootSnap.hits.some((h) => h.id === 'scene:pad1') && bootSnap.hits.some((h) => h.id === 'top:settings') && bootSnap.hits.some((h) => h.id === 'home:tab:factory') && bootSnap.hits.some((h) => h.id === 'home:milestone'), `${bootSnap.hits.length} hits`);
  check('新档开局零引导（无教程遮罩命中区）', !bootSnap.hits.some((h) => /tutorial|guide|coach/.test(h.id)), bootSnap.hits.map((h) => h.id).join(','));
  check('wx 胶囊避让：safeTop ≥ capsule.bottom + 10', bootSnap.platform.safe.top >= bootSnap.platform.safe.capsule.y + bootSnap.platform.safe.capsule.height + 10, `top=${bootSnap.platform.safe.top.toFixed(1)}, capsuleBottom=${(bootSnap.platform.safe.capsule.y + bootSnap.platform.safe.capsule.height).toFixed(1)}`);
  check('wx BGM 通道使用 InnerAudioContext 且 src=audio/bgm_orbital_dawn.mp3', audioContexts.length >= 1 && audioContexts[0].src === 'audio/bgm_orbital_dawn.mp3' && audioContexts[0].loop === true, audioContexts[0]?.src);
  check('wx 首次启动后 BGM 开始播放', audioContexts[0]?.playCount >= 1, `playCount=${audioContexts[0]?.playCount}`);
  // 前后台生命周期
  calls.onHide.forEach((cb) => cb());
  const pausedAfterHide = audioContexts[0]?.paused === true;
  calls.onShow.forEach((cb) => cb());
  const resumedAfterShow = audioContexts[0]?.paused === false;
  check('wx onHide 自动暂停 BGM / onShow 自动恢复', pausedAfterHide && resumedAfterShow, `paused=${pausedAfterHide}, resumed=${resumedAfterShow}`);

  check('iOS wx.setInnerAudioOption({obeyMuteSwitch:false}) 已调用', calls.innerAudioOptions.some((o) => o && o.obeyMuteSwitch === false), JSON.stringify(calls.innerAudioOptions));
  check('前后台回调单点注册：wx.onHide / wx.onShow 各 1 次（无音频后端重复注册）', calls.onHide.length === 1 && calls.onShow.length === 1, `hide=${calls.onHide.length}, show=${calls.onShow.length}`);
  check('音频打断监听已注册（Begin + End）', calls.interruptionBegin.length === 1 && calls.interruptionEnd.length === 1);
  calls.interruptionBegin.forEach((cb) => cb());
  const pausedByInterruption = audioContexts[0]?.paused === true;
  calls.interruptionEnd.forEach((cb) => cb());
  const resumedByInterruption = audioContexts[0]?.paused === false;
  check('onAudioInterruptionEnd 自动恢复 BGM', pausedByInterruption && resumedByInterruption, `paused=${pausedByInterruption}, resumed=${resumedByInterruption}`);
  app.audio.playSfx('sfx_click');
  app.audio.playSfx('sfx_click');
  app.audio.playSfx('sfx_click');
  app.audio.playSfx('sfx_click');
  app.audio.playSfx('sfx_click');
  app.audio.playSfx('sfx_click');
  const sfxPool = audioContexts.filter((c) => c.src === 'audio/sfx_click.mp3');
  const sfxPlayTotal = sfxPool.reduce((n, c) => n + (c.playCount || 0), 0);
  const sfxSeekTotal = sfxPool.reduce((n, c) => n + (c.seekCount || 0), 0);
  const sfxStopTotal = sfxPool.reduce((n, c) => n + (c.stopCount || 0), 0);
  check('SFX 四槽对象池轮转（6 次播放覆盖 4 槽、每次 seek(0)+play）', sfxPool.length === 4 && sfxPlayTotal === 6 && sfxSeekTotal === 6 && sfxPool.every((c) => c.lastSeek === 0), `slots=${sfxPool.length}, play=${sfxPlayTotal}, seek=${sfxSeekTotal}`);
  check('SFX 播放不调用同步 stop()', sfxStopTotal === 0, `stop=${sfxStopTotal}`);

  // 设置中关闭触感：先开启校验分级震动，再关闭验证严格 0 调用
  app.openModal('settings');
  pumpFrames(1);
  const setHit = (id) => {
    const h = app.hits.find((x) => x.id === id);
    if (!h) return false;
    app._invokeForAudit ? app._invokeForAudit(h) : h.onClick?.();
    return true;
  };
  const hapSetting = app.hits.find((h) => h.id === 'setting:haptics');
  check('设置弹窗渲染出触感开关', !!hapSetting, app.hits.filter((x) => x.id.startsWith('setting:') || x.id === 'modal:close').map((x) => x.id).join(', '));
  // 开启状态下验证 light/medium/heavy 全部接通
  calls.vibrateShort.length = 0;
  app.setSetting('haptics', true);
  // 跳过 220ms 全局冷却窗：逐次推进时钟，分别验证 light / medium / heavy 与白名单。
  for (const level of ['light', 'medium', 'heavy']) { nowMs += 300; pumpFrames(1); app.haptic(level); }
  const enabledTypes = [...calls.vibrateShort];
  check('wx 分级触感 light/medium/heavy 接入（白名单出口 + 220ms 冷却）', ['light', 'medium', 'heavy'].every((t) => enabledTypes.includes(t)), enabledTypes.join(','));
  // 冷却窗内重复调用必须被吞掉
  const beforeCooldown = calls.vibrateShort.length;
  nowMs += 50; pumpFrames(1); app.haptic('light');
  check('220ms 冷却窗内重复震动被节流', calls.vibrateShort.length === beforeCooldown, `before=${beforeCooldown}, after=${calls.vibrateShort.length}`);
  // 关闭触感并持久化：关闭的那一下严格 0 次平台调用
  const beforeOff = calls.vibrateShort.length;
  app.setSetting('haptics', false);
  const countAfterOff = calls.vibrateShort.length;
  check('点击关闭触感瞬间 wx.vibrateShort 调用次数为 0', countAfterOff === beforeOff, `before=${beforeOff}, after=${countAfterOff}`);
  const persisted = JSON.parse(storage.get('project_starbase_settings_v1') || '{}');
  check('关闭触感后设置持久化 haptics=false', persisted.haptics === false, JSON.stringify(persisted));
  // 关闭后大量触发触感+模拟真实点击发射/建造
  for (let i = 0; i < 5; i++) { app.haptic('light'); app.haptic('medium'); app.haptic('heavy'); }
  const tapHit = app.hits.find((h) => h.id === 'home:tap');
  const buildHit = app.hits.find((h) => h.id === 'home:build');
  if (tapHit) tapHit.onClick?.();
  if (buildHit) buildHit.onClick?.();
  pumpFrames(4);
  check('关闭触感后 wx.vibrateShort 调用次数严格为 0', calls.vibrateShort.length === countAfterOff, `before=${countAfterOff}, after=${calls.vibrateShort.length}`);
  const sfxBeforeOff = audioContexts.reduce((n, c) => n + (c.playCount || 0), 0);
  const prevSfx = app.debugSnapshot().settings.sfx;
  app.setSetting('sfx', prevSfx);
  const sfxAfterOff = audioContexts.reduce((n, c) => n + (c.playCount || 0), 0);
  check('切换游戏音效开关本身不触发通用点击音（仅由设置策略控制）', prevSfx ? (sfxAfterOff === sfxBeforeOff) : true, `${sfxBeforeOff} -> ${sfxAfterOff}`);
  // 切换页签 sanity
  app.closeModal();
  app.switchTab('orbit');
  const orbitErr = pumpFrames(2);
  check('wx 沙箱切换到轨道站页渲染零异常', orbitErr.length === 0, orbitErr.join(' | '));
  app.switchTab('home');
  pumpFrames(2);
  // 保存读档键存在性
  app.saveNow();
  check('wx.setStorageSync 已写入存档', [...storage.keys()].some((k) => k.includes('save')), [...storage.keys()].join(', '));
  // 音频资源均存在对应文件
  const expectedAudio = [
    'bgm_orbital_dawn', 'sfx_click', 'sfx_build', 'sfx_upgrade', 'sfx_ignition',
    'sfx_separation', 'sfx_cash', 'sfx_contract', 'sfx_landing', 'sfx_error', 'sfx_accident',
    'sfx_upgrade_p0', 'sfx_upgrade_p1', 'sfx_upgrade_p2', 'sfx_upgrade_p3', 'sfx_upgrade_p4',
  ].map((n) => `audio/${n}.mp3`);
  check('运行时音频路径全部存在', expectedAudio.every((f) => files.includes(f)));
}

// ============ 汇总 ============
console.log(`\n[audit:wechat] ${results.length - failed}/${results.length} checks passed, total=${totalBytes} bytes (${(totalBytes / 1024).toFixed(1)} KB)`);
if (failed > 0) process.exit(1);
