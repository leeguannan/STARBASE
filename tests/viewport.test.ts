import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveViewport } from '../src/core/viewport.ts';

test('resolveViewport 将过高的设备像素比收敛到上限', () => {
  const viewport = resolveViewport(390, 844, 3);
  assert.equal(viewport.width, 390);
  assert.equal(viewport.height, 844);
  assert.equal(viewport.pixelRatio, 2);
  assert.equal(viewport.backingWidth, 780);
  assert.equal(viewport.backingHeight, 1688);
  assert.equal(viewport.scaleX, 2);
  assert.equal(viewport.scaleY, 2);
});

test('resolveViewport 保留 1 到上限之间的分数像素比', () => {
  const viewport = resolveViewport(393, 852, 1.5);
  assert.equal(viewport.pixelRatio, 1.5);
  assert.equal(viewport.backingWidth, 590);
  assert.equal(viewport.backingHeight, 1278);
  assert.equal(viewport.scaleX, 590 / 393);
  assert.equal(viewport.scaleY, 1278 / 852);
});

test('resolveViewport 支持自定义像素比上限', () => {
  const capped = resolveViewport(360, 640, 4, 3);
  assert.equal(capped.pixelRatio, 3);
  assert.equal(capped.backingWidth, 1080);
  assert.equal(capped.backingHeight, 1920);

  const low = resolveViewport(360, 640, 2.5, 1.25);
  assert.equal(low.pixelRatio, 1.25);
  assert.equal(low.backingWidth, 450);
  assert.equal(low.backingHeight, 800);
});

test('resolveViewport 对非法输入回退到安全值', () => {
  const invalid = resolveViewport(Number.NaN, -20, Number.NaN);
  assert.deepEqual(invalid, {
    width: 1,
    height: 1,
    pixelRatio: 1,
    backingWidth: 1,
    backingHeight: 1,
    scaleX: 1,
    scaleY: 1,
  });

  const lowRatio = resolveViewport(360, 640, 0.5);
  assert.equal(lowRatio.pixelRatio, 1);
  assert.equal(lowRatio.backingWidth, 360);
  assert.equal(lowRatio.backingHeight, 640);

  const invalidCap = resolveViewport(360, 640, 2.5, 0.5);
  assert.equal(invalidCap.pixelRatio, 1);
  assert.equal(invalidCap.backingWidth, 360);
  assert.equal(invalidCap.backingHeight, 640);
});

test('resolveViewport 对逻辑尺寸取整且不小于 1', () => {
  const rounded = resolveViewport(375.4, 667.6, 1);
  assert.equal(rounded.width, 375);
  assert.equal(rounded.height, 668);
  assert.equal(rounded.backingWidth, 375);
  assert.equal(rounded.backingHeight, 668);

  const tiny = resolveViewport(0.2, 0.1, 1);
  assert.equal(tiny.width, 1);
  assert.equal(tiny.height, 1);
  assert.equal(tiny.scaleX, 1);
  assert.equal(tiny.scaleY, 1);
});
