#!/usr/bin/env node
/**
 * 将 src/main.ts 打包为微信小游戏可直接 require 的 CommonJS 单文件：
 *   dist/main.js  (+ dist/main.js.map)
 *
 * 用法：
 *   node scripts/build.mjs             一次性构建
 *   node scripts/build.mjs --watch     监听源码变更并增量构建
 *   node scripts/build.mjs --minify    压缩输出（发布前使用）
 */
import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, context } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outdir = path.join(root, 'dist');
const watch = process.argv.includes('--watch');
const minify = process.argv.includes('--minify');

/** @type {import('esbuild').BuildOptions} */
const options = {
  absWorkingDir: root,
  entryPoints: [path.join(root, 'src/main.ts')],
  outfile: path.join(outdir, 'main.js'),
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['es2018'],
  charset: 'utf8',
  sourcemap: true,
  minify,
  legalComments: 'none',
  logLevel: 'info',
};

if (watch) {
  const ctx = await context(options);
  await ctx.watch();
  console.log('[build] watching src/ -> dist/main.js (Ctrl+C to stop)');
} else {
  rmSync(outdir, { recursive: true, force: true });
  await build(options);
}
