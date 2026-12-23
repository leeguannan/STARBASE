import { build } from 'esbuild';
import { cp, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'dist-wechat');
const exportDir = '/tmp/starbase-wechat-export/minigame';
const minify = !process.argv.includes('--no-minify');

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
console.log(`[build:wechat] synced -> ${exportDir}`);
