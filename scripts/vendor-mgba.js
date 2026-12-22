// node_modules の @thenick775/mgba-wasm から、配信に必要なファイルだけを web/vendor/mgba/ へ無改変でコピーする。
// コアは改変しない（BRIEF）。コピー後に SHA-256 を記録し、改変していないことを後から確認できるようにする。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = path.join(root, 'node_modules', '@thenick775', 'mgba-wasm');
const outDir = path.join(root, 'web', 'vendor', 'mgba');
const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
const files = ['mgba.js', 'mgba.wasm'];

fs.mkdirSync(outDir, { recursive: true });
const lines = [];
for (const f of files) {
  const src = path.join(pkgDir, 'dist', f);
  const data = fs.readFileSync(src);
  fs.writeFileSync(path.join(outDir, f), data);
  const sha = crypto.createHash('sha256').update(data).digest('hex');
  lines.push(`${sha}  ${f}`);
  console.log(`copied ${f} (${data.length} bytes) sha256=${sha}`);
}
fs.writeFileSync(
  path.join(outDir, 'SHA256SUMS.txt'),
  `# ${pkg.name}@${pkg.version} (${pkg.license}) の dist/ から無改変コピー\n${lines.join('\n')}\n`,
);
