import assert from 'node:assert/strict';
import test from 'node:test';
import { clampFrameDelta } from '../src/core/time.ts';

test('clampFrameDelta 保留正常帧间隔', () => {
  assert.equal(clampFrameDelta(16.667), 16.667);
  assert.equal(clampFrameDelta(0), 0);
  assert.equal(clampFrameDelta(100), 100);
});

test('clampFrameDelta 将过长帧间隔截断到上限', () => {
  assert.equal(clampFrameDelta(250), 100);
  assert.equal(clampFrameDelta(5000, 250), 250);
  assert.equal(clampFrameDelta(100.01, 100), 100);
});

test('clampFrameDelta 对负数与非有限值返回 0', () => {
  assert.equal(clampFrameDelta(-16), 0);
  assert.equal(clampFrameDelta(Number.NaN), 0);
  assert.equal(clampFrameDelta(Number.POSITIVE_INFINITY), 0);
  assert.equal(clampFrameDelta(Number.NEGATIVE_INFINITY), 0);
});

test('clampFrameDelta 对非法上限返回 0', () => {
  assert.equal(clampFrameDelta(50, 0), 0);
  assert.equal(clampFrameDelta(50, -5), 0);
  assert.equal(clampFrameDelta(50, Number.NaN), 0);
  assert.equal(clampFrameDelta(50, Number.POSITIVE_INFINITY), 0);
});
