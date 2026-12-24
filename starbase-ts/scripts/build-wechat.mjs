import { build } from 'esbuild';
import { appendFile, cp, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'dist-wechat');
const exportDir = '/tmp/starbase-wechat-export/minigame';
const minify = !process.argv.includes('--no-minify');
// --release：提审构建。TESTING_ECONOMY.enabled 必须为 false，否则直接阻断（SB-REVIEW-01 §1.3）。
const release = process.argv.includes('--release');

const economySrc = await readFile(path.join(root, 'src/config/economy.ts'), 'utf8');
const ecoMatch = /TESTING_ECONOMY[\s\S]*?enabled:\s*(true|false)/.exec(economySrc);
const testingEconomyEnabled = ecoMatch ? ecoMatch[1] === 'true' : true;
if (release && testingEconomyEnabled) {
  console.error(
    '[build:wechat] 发布构建被阻断：src/config/economy.ts 中 TESTING_ECONOMY.enabled = true。\n' +
    '                 提审前必须改为 false（正式经济倍率见 NORMAL_ECONOMY），否则线上按 10 倍收入 / 0.1 倍成本运行。\n' +
    '                 确需调试请用不带 --release 的构建。',
  );
  process.exit(1);
}

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

const result = await build({
  entryPoints: [path.join(root, 'src/main-wechat.ts')],
  bundle: true,
  outfile: path.join(outDir, 'game.js'),
  format: 'cjs',
  platform: 'neutral',
  target: ['es2022'],
  mainFields: ['main'],
  conditions: ['default'],
  minify,
  treeShaking: true,
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'info',
  metafile: true,
});

await cp(path.join(root, 'project.config.json'), path.join(outDir, 'project.config.json'));
await cp(path.join(root, 'game.json'), path.join(outDir, 'game.json'));

const audioSrc = path.join(root, 'src/assets/audio');
try {
  const info = await stat(audioSrc);
  if (info.isDirectory()) await cp(audioSrc, path.join(outDir, 'audio'), { recursive: true });
} catch {
  // 音频由 generate-audio.py（numpy/scipy + ffmpeg）生成；缺失时不阻塞首次构建。
}

// 注入经济开关标记：审计脚本据此判定「测试经济是否真的关闭」（minify 后字面量不可靠）。
// 必须在同步到 export 目录之前写入，否则 export 与 dist-wechat 的 game.js 会差这几字节。
await appendFile(path.join(outDir, 'game.js'), `\n/*# SB_ECONOMY=${testingEconomyEnabled ? 1 : 0} */\n`, 'utf8');

// 覆盖同步到微信开发者工具导出目录，逐字节一致。
await rm(exportDir, { recursive: true, force: true });
await mkdir(path.dirname(exportDir), { recursive: true });
await cp(outDir, exportDir, { recursive: true });

async function listFiles(dir, prefix = '') {
  const entries = await readdir(dir, { withFileTypes: true });
  let files = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files = files.concat(await listFiles(path.join(dir, entry.name), rel));
    else files.push(rel);
  }
  return files.sort();
}

const files = await listFiles(outDir);
let total = 0;
for (const rel of files) {
  const a = await readFile(path.join(outDir, rel));
  const b = await readFile(path.join(exportDir, rel));
  if (!a.equals(b)) throw new Error(`dist-wechat 与 export 文件不一致：${rel}`);
  total += a.byteLength;
}
const jsBytes = Object.values(result.metafile.outputs).reduce((sum, o) => sum + o.bytes, 0);
console.log(`[build:wechat] files=${files.length} total=${total} bytes (${(total / 1024).toFixed(1)} KB), game.js=${jsBytes} bytes`);
console.log(`[build:wechat] economy=${testingEconomyEnabled ? 'TESTING(1)' : 'NORMAL(0)'}${release ? ' [release]' : ''}`);
console.log(`[build:wechat] synced -> ${exportDir}`);
