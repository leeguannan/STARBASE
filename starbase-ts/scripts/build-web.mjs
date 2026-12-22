import { build } from 'esbuild';
import { cp, mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'dist-web');
const minify = process.argv.includes('--minify');

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

const result = await build({
  entryPoints: [path.join(root, 'src/main-web.ts')],
  bundle: true,
  outfile: path.join(outDir, 'app.js'),
  format: 'esm',
  platform: 'browser',
  target: ['es2020', 'safari14'],
  minify,
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'info',
  metafile: true,
});

await cp(path.join(root, 'web/index.html'), path.join(outDir, 'index.html'));
const audioSrc = path.join(root, 'src/assets/audio');
try {
  const info = await stat(audioSrc);
  if (info.isDirectory()) await cp(audioSrc, path.join(outDir, 'audio'), { recursive: true });
} catch {
  // 音频尚未生成时 Web 预览仍可启动。
}

const bytes = Object.values(result.metafile.outputs).reduce((sum, o) => sum + o.bytes, 0);
console.log(`[build:web] dist-web/app.js = ${bytes} bytes (minify=${minify})`);
