#!/usr/bin/env node
/**
 * 在 Node 中模拟最小的小游戏宿主（wx / Canvas 2D / requestAnimationFrame），
 * 直接执行构建产物 dist/main.js，验证启动、首帧、多帧、窗口变化与前后台切换。
 *
 * 这是对打包产物与生命周期逻辑的冒烟测试；微信开发者工具与真机上的实际渲染验证仍需在导入后单独执行。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundlePath = path.join(root, 'dist/main.js');
const code = readFileSync(bundlePath, 'utf8');

const log = [];

function createRecordingContext() {
  const record =
    (op) =>
    (...args) => {
      log.push({ op, args });
    };
  return {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: record('save'),
    restore: record('restore'),
    setTransform: record('setTransform'),
    createLinearGradient: (...args) => {
      log.push({ op: 'createLinearGradient', args });
      return { addColorStop() {} };
    },
    createRadialGradient: (...args) => {
      log.push({ op: 'createRadialGradient', args });
      return { addColorStop() {} };
    },
    fillRect: record('fillRect'),
    beginPath: record('beginPath'),
    closePath: record('closePath'),
    moveTo: record('moveTo'),
    lineTo: record('lineTo'),
    arc: record('arc'),
    fill: record('fill'),
    stroke: record('stroke'),
    fillText: record('fillText'),
    measureText: (text) => ({ width: Array.from(text).length * 10 }),
  };
}

const context2d = createRecordingContext();
const canvas = {
  width: 0,
  height: 0,
  getContext(type) {
    assert.equal(type, '2d');
    return context2d;
  },
};

let windowInfo = { windowWidth: 390, windowHeight: 844, pixelRatio: 3 };
const listeners = { resize: new Set(), hide: new Set(), show: new Set() };
const subscribe = (bucket) => (listener) => {
  listeners[bucket].add(listener);
};
const unsubscribe = (bucket) => (listener) => {
  listeners[bucket].delete(listener);
};
const emit = (bucket) => {
  for (const listener of [...listeners[bucket]]) {
    listener({ windowWidth: windowInfo.windowWidth, windowHeight: windowInfo.windowHeight });
  }
};

const frames = new Map();
let nextFrameId = 1;

const sandbox = {
  console,
  wx: {
    createCanvas: () => canvas,
    getWindowInfo: () => ({ ...windowInfo }),
    onWindowResize: subscribe('resize'),
    offWindowResize: unsubscribe('resize'),
    onHide: subscribe('hide'),
    offHide: unsubscribe('hide'),
    onShow: subscribe('show'),
    offShow: unsubscribe('show'),
  },
  requestAnimationFrame: (callback) => {
    const id = nextFrameId++;
    frames.set(id, callback);
    return id;
  },
  cancelAnimationFrame: (id) => {
    frames.delete(id);
  },
};

function stepFrame(timestamp) {
  assert.equal(frames.size, 1, '应恰好有一个待执行的帧回调');
  const [id, callback] = [...frames.entries()][0];
  frames.delete(id);
  callback(timestamp);
  assert.equal(frames.size, 1, '执行一帧后应继续预约下一帧');
}

// 1. 启动：创建主画布、按 DPR 上限 2 设置物理尺寸、预约首帧
vm.runInNewContext(code, sandbox, { filename: bundlePath });
assert.equal(canvas.width, 780, '390 x 3x DPR 应被收敛为 2x 物理宽度');
assert.equal(canvas.height, 1688, '390 x 844 @2x 的物理高度应为 1688');
assert.equal(frames.size, 1, '启动后应预约首帧');
assert.deepEqual(log.at(-1).args, [2, 0, 0, 2, 0, 0], '逻辑坐标到物理像素的缩放应为 2x');

// 2. 首帧 + 后续帧：绘制占位画面，累计推进时间
log.length = 0;
stepFrame(1000);
const firstFrameText = log
  .filter((entry) => entry.op === 'fillText')
  .map((entry) => entry.args[0])
  .join('');
assert.ok(firstFrameText.includes('STARBASE'), '启动画面应绘制 STARBASE 标题');
assert.ok(firstFrameText.includes('工程骨架已就绪'), '启动画面应绘制中文副标题');
assert.ok(firstFrameText.includes('V0.1.0'), '启动画面应绘制版本号');
assert.ok(
  log.some((entry) => entry.op === 'createLinearGradient') &&
    log.some((entry) => entry.op === 'createRadialGradient') &&
    log.some((entry) => entry.op === 'arc'),
  '启动画面应包含渐变背景、光晕与星点/轨道绘制',
);
assert.ok(
  log.some((entry) => entry.op === 'save') && log.some((entry) => entry.op === 'restore'),
  '渲染应成对调用 save/restore',
);

log.length = 0;
stepFrame(1016);
const orbitArcStart = (entries) => {
  const orbitArc = entries.find((entry) => entry.op === 'arc' && entry.args[2] > 10);
  assert.ok(orbitArc, '应绘制半径大于星点的轨道弧线');
  return orbitArc.args[3];
};
const firstArcAfter16ms = orbitArcStart(log);
log.length = 0;
stepFrame(1070);
const firstArcAfter70ms = orbitArcStart(log);
assert.ok(firstArcAfter70ms > firstArcAfter16ms, '轨道应随累计时间推进而旋转');

// 3. 窗口变化：横屏后重新计算画布尺寸并立即重绘
windowInfo = { windowWidth: 844, windowHeight: 390, pixelRatio: 2 };
log.length = 0;
emit('resize');
assert.equal(canvas.width, 1688);
assert.equal(canvas.height, 780);
assert.deepEqual(log[0], { op: 'setTransform', args: [2, 0, 0, 2, 0, 0] });
assert.ok(
  log.some((entry) => entry.op === 'fillText'),
  '尺寸变化后应立即按新视口重绘',
);

// 4. 切后台：暂停主循环并取消待执行帧；重复 onHide 不产生副作用
emit('hide');
assert.equal(frames.size, 0, '进入后台后不应保留帧回调');
emit('hide');
assert.equal(frames.size, 0);

// 5. 回前台：恢复单帧调度，时间从零重新计时而不是补帧
emit('show');
assert.equal(frames.size, 1, '回到前台后应恢复帧调度');
log.length = 0;
stepFrame(9_999_999);
assert.ok(
  log.some((entry) => entry.op === 'fillText'),
  '恢复后的第一帧应正常渲染',
);
emit('show');
assert.equal(frames.size, 1, '重复 onShow 不应产生双帧循环');

console.log('[smoke] 通过：启动、占位渲染、DPR 适配、横竖屏切换、前后台切换（Node 模拟宿主）');
