// ブラウザ内ビルド用ツールチェーンを node_modules/romdev-platform-gba から web/vendor/toolchain/ へコピーする。
// gcc/binutils は GPL-3.0-or-later のため git には含めない（.gitignore 済み）。公開サイト（GitHub Pages）には .github/workflows/deploy.yml がこのスクリプトで取得して載せる。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = path.join(root, 'node_modules', 'romdev-platform-gba');
if (!fs.existsSync(pkgDir)) {
  console.error('romdev-platform-gba が見つかりません。先に npm install を実行してください。');
  process.exit(1);
}
const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
const outDir = path.join(root, 'web', 'vendor', 'toolchain');
fs.mkdirSync(outDir, { recursive: true });

const files = [
  ...['cc1-arm', 'arm-none-eabi-as', 'arm-none-eabi-ld', 'arm-none-eabi-objcopy'].flatMap((t) => [`wasm/${t}.mjs`, `wasm/${t}.wasm`]),
  'share/gba/lib/arm-archives/libgcc.a',
  'README.md',
];
const sums = [];
let total = 0;
for (const rel of files) {
  const data = fs.readFileSync(path.join(pkgDir, rel));
  const name = rel === 'README.md' ? 'README-romdev-platform-gba.md' : path.basename(rel);
  fs.writeFileSync(path.join(outDir, name), data);
  total += data.length;
  sums.push(`${crypto.createHash('sha256').update(data).digest('hex')}  ${name}`);
}
fs.writeFileSync(path.join(outDir, 'SOURCE.txt'), [
  `${pkg.name}@${pkg.version} から無改変コピー（${new Date().toISOString().slice(0, 10)}）`,
  'arm-none-eabi gcc 14.2.0 / binutils 2.42 (GPL-3.0-or-later), libgcc (GPL-3.0 + GCC Runtime Library Exception)',
  `ソース/ビルド手順: ${pkg.homepage}  (packages/romdevtools/scripts/BUILD_MAP.md, versions.json)`,
  'romdev のソース（この版のコミット）: https://github.com/monteslu/romdev/tree/4ad88514879c9528ea8554b943a560b72b04f88e',
  'GCC 14.2.0: https://ftp.gnu.org/gnu/gcc/gcc-14.2.0/  binutils 2.42: https://ftp.gnu.org/gnu/binutils/',
  '',
  ...sums,
  '',
].join('\n'));
console.log(`copied ${files.length} files (${(total / 1048576).toFixed(1)} MiB) -> ${path.relative(root, outDir)}`);
