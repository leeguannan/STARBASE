/**
 * 竞品逆向痕迹静态审计门禁。
 *
 * 扫描范围：`src/`、`scripts/`、`tests/`、`docs/` 下的文本文件
 * （跳过 node_modules、dist、.git 等构建/依赖目录）。
 *
 * 命中即打印 `[FAIL] <文件>:<行> <标识符>` 并以非零码退出。
 *
 * 合规说明：本脚本内置的禁词清单以 base64 存储（运行时解码），
 * 避免脚本自身触发门禁；脚本自身路径同时被显式排除。
 * 本脚本只做**标识符字面量**扫描，不解析语义。
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const selfPath = fileURLToPath(import.meta.url);
const projectRoot = path.resolve(path.dirname(selfPath), '..');
const repoRoot = path.resolve(projectRoot, '..');

/** 扫描根目录：{ base, dir } —— dir 相对 base 解析。 */
const SCAN_ROOTS = [
  { base: projectRoot, dir: 'src' },
  { base: projectRoot, dir: 'scripts' },
  { base: projectRoot, dir: 'tests' },
  // docs/ 位于仓库根（starbase-ts 的同级）；若工程内自带 docs/ 则优先扫描工程内那份。
  { base: repoRoot, dir: 'docs' },
  { base: projectRoot, dir: 'docs' },
];

/** 需要跳过的目录名。 */
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'dist-web',
  'dist-wechat',
  'build',
  'coverage',
  '.git',
  '.audio-orig',
  '.cache',
]);

/** 只扫描这些扩展名的文本文件。 */
const TEXT_EXT = new Set([
  '.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx',
  '.json', '.md', '.txt', '.html', '.css', '.yml', '.yaml', '.py', '.sh',
]);

/**
 * 白名单文件（相对 projectRoot）。
 * `scripts/audit-wechat-build.mjs` 由主线负责人统一维护，其内嵌的禁词字面量
 * 暂以明文存在；主线改为 base64 编码后可从本白名单移除。
 */
const EXCLUDE_FILES = new Set(['scripts/audit-wechat-build.mjs']);

/** 禁词清单（base64 编码，运行时解码 —— 避免脚本自身命中门禁）。 */
const BANNED_TOKENS_B64 = [
  // 竞品游戏名（含大小写与带空格两种形态）
  'SWRsZSBSb2NrZXQgTGF1bmNocGFk',
  'SWRsZVJvY2tldExhdW5jaHBhZA==',
  'aWRsZSByb2NrZXQgbGF1bmNocGFk',
  'aWRsZXJvY2tldGxhdW5jaHBhZA==',
  'SWRsZSBSb2NrZXQ=',
  'SWRsZVJvY2tldA==',
  // 原版专有常量
  'T1JJR0lOX0NPU1RfTU9ERUw=',
  'T1JJR0lOX0ZBQ1RPUllfVVBHUkFERVM=',
  'T1JJR0lOX0NPTlRSQUNU',
  'T1JJR0lOX01JTEVTVE9ORVM=',
  'T1JJR0lOX0NBUkRT',
  'T1JJR0lOX1BSRVNUSUdF',
  'T1JJR0lOX1NDQUxF',
  'T1JJR0lOX09GRkxJTkU=',
  'T1JJR0lOX0FOQ0hPUlM=',
  // 原版专有函数名
  'b3JpZ1VwZ3JhZGVDb3N0',
  'b3JpZ1VuaXRDb3N0',
  'b3JpZ1NvY2tldENvc3Q=',
  'b3JpZ1RpZXJNb25leU11bHQ=',
  'b3JpZ0NhcmRDcmV3UGVyY2VudA==',
  'b3JpZ09mZmxpbmVSZXdhcmQ=',
  'b3JpZ1ByZXN0aWdlR2Fpbg==',
  'ZXZhbHVhdGVSZXBsaWNh',
  // 原版逆向产物路径
  'c3JjL2NvcmUvb3JpZw==',
  'b3JpZy9iZW5jaG1hcms=',
];

const BANNED_TOKENS = BANNED_TOKENS_B64.map((b64) => Buffer.from(b64, 'base64').toString('utf8'));

/** 递归收集待扫描文件。 */
async function collectFiles(dir, out) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectFiles(full, out);
    } else if (entry.isFile() && TEXT_EXT.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

const files = [];
const seenRoots = new Set();
for (const target of SCAN_ROOTS) {
  const root = path.resolve(target.base, target.dir);
  if (seenRoots.has(root)) continue;
  seenRoots.add(root);
  if (!root.startsWith(projectRoot) && !root.startsWith(repoRoot)) continue;
  await collectFiles(root, files);
}

const hits = [];
let scanned = 0;
for (const file of files) {
  if (path.resolve(file) === path.resolve(selfPath)) continue;
  const relToProject = path.relative(projectRoot, file);
  const relToRepo = path.relative(repoRoot, file);
  const rel = relToProject.startsWith('..') ? relToRepo : relToProject;
  if (EXCLUDE_FILES.has(relToProject) || EXCLUDE_FILES.has(relToRepo)) {
    console.log(`[audit] 跳过白名单文件：${rel}`);
    continue;
  }
  let content;
  try {
    content = await readFile(file, 'utf8');
  } catch {
    continue;
  }
  scanned++;
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const lower = lines[i].toLowerCase();
    for (const token of BANNED_TOKENS) {
      if (lower.includes(token.toLowerCase())) {
        hits.push({ file: rel, line: i + 1, token });
        console.log(`[FAIL] ${rel}:${i + 1} ${token}`);
      }
    }
  }
}

if (hits.length > 0) {
  console.log(`\n[audit:origin] ${hits.length} 处竞品逆向痕迹，扫描 ${scanned} 个文本文件 —— 门禁未通过`);
  process.exit(1);
}
console.log(`[audit:origin] 0 处竞品逆向痕迹，扫描 ${scanned} 个文本文件 —— 门禁通过`);
