// Monaco Editor (MIT) の min/vs を web/vendor/monaco/vs/ へ無改変コピーする。
// スタジオで使わない重い言語ワーカー（TypeScript/CSS/HTML/JSON）と翻訳(nls/lang)は除外する。
// 除外したワーカーは .ts/.css/.html/.json を Monaco の該当言語で開いた時だけ必要になるため、
// スタジオではそれらを plaintext として開く（web/js/studio/editor.js）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = path.join(root, 'node_modules', 'monaco-editor');
const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
const src = path.join(pkgDir, 'min', 'vs');
const outRoot = path.join(root, 'web', 'vendor', 'monaco');
const out = path.join(outRoot, 'vs');
const EXCLUDE = [/^assets\/(ts|css|html|json)\.worker-[^/]+\.js$/, /^nls\/lang\//];

fs.rmSync(outRoot, { recursive: true, force: true });
let count = 0;
let bytes = 0;
const sums = [];
(function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const f = path.join(dir, name);
    const rel = path.relative(src, f).replace(/\\/g, '/');
    if (fs.statSync(f).isDirectory()) {
      if (!EXCLUDE.some((re) => re.test(rel + '/'))) walk(f);
      continue;
    }
    if (EXCLUDE.some((re) => re.test(rel))) continue;
    const data = fs.readFileSync(f);
    fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
    fs.writeFileSync(path.join(out, rel), data);
    sums.push(`${crypto.createHash('sha256').update(data).digest('hex')}  vs/${rel}`);
    count++;
    bytes += data.length;
  }
})(src);
for (const f of ['LICENSE', 'ThirdPartyNotices.txt']) fs.copyFileSync(path.join(pkgDir, f), path.join(outRoot, f));
fs.writeFileSync(path.join(outRoot, 'SOURCE.txt'),
  `${pkg.name}@${pkg.version} (${pkg.license}) の min/vs から無改変コピー。\n` +
  `除外: assets/{ts,css,html,json}.worker-*.js, nls/lang/\n${pkg.homepage}\n\n${sums.sort().join('\n')}\n`);
console.log(`monaco ${pkg.version}: ${count} files, ${(bytes / 1048576).toFixed(2)} MiB -> ${path.relative(root, out)}`);
