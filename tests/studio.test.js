// v0.2 スタジオの純粋モジュール（zip / 共有 / 診断 / プロジェクト / png2gba）とマルチファイルビルドの検証
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createZip, readZip, crc32 } from '../web/js/studio/zip.js';
import { encodeProject, decodeProject, encodeRomFragment, decodeRomFragment, MAX_FRAGMENT } from '../web/js/studio/share.js';
import { parseDiagnostics } from '../web/js/studio/diagnostics.js';
import { Project, normalizePath, buildTree, romTitle, isTextPath } from '../web/js/studio/project.js';
import { convert, buildMap, renderTiles, toC, toBGR555, fromBGR555 } from '../web/js/studio/png2gba.js';
import { encodePng } from '../tools/lib/png-encode.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'webgba-studio-'));
const PY = process.env.PYTHON || 'python';
const py = (args) => spawnSync(PY, ['-I', '-X', 'utf8', ...args], { encoding: 'utf8' });
const hasPython = !py(['-c', 'print(1)']).error;

test('crc32 既知値', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('zip: 書き出し→読み込みの往復（テキスト・バイナリ・UTF-8名・空ファイル）', async () => {
  const entries = [
    { path: 'src/main.c', data: new TextEncoder().encode('int main(void){return 0;}\n'.repeat(50)) },
    { path: 'assets/ball.png', data: Uint8Array.from({ length: 3000 }, (_, i) => (i * 7919) & 255) },
    { path: 'メモ.txt', data: new TextEncoder().encode('日本語') },
    { path: 'empty.h', data: new Uint8Array(0) },
  ];
  const zip = await createZip(entries);
  const back = await readZip(zip);
  assert.deepEqual(back.map((e) => e.path), entries.map((e) => e.path));
  back.forEach((e, i) => assert.deepEqual(e.data, entries[i].data));
});

test('zip: Python zipfile との相互運用', async (t) => {
  if (!hasPython) return t.skip('python なし');
  const zip = await createZip([{ path: 'a/b.c', data: new TextEncoder().encode('x'.repeat(1000)) }, { path: 'ü.txt', data: new TextEncoder().encode('hi') }]);
  const f1 = path.join(tmp, 'js.zip');
  fs.writeFileSync(f1, zip);
  const r1 = py(['-c', 'import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print("|".join(z.namelist()));print(len(z.read("a/b.c")))', f1]);
  assert.equal(r1.status, 0, r1.stderr);
  assert.equal(r1.stdout.trim().replace(/\r/g, ''), 'a/b.c|ü.txt\n1000');
  const f2 = path.join(tmp, 'py.zip');
  const r2 = py(['-c', 'import zipfile,sys;z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_DEFLATED);z.writestr("dir/","");z.writestr("dir/x.c","int x;"*100);z.writestr("y.bin",bytes(range(256)));z.close()', f2]);
  assert.equal(r2.status, 0, r2.stderr);
  const back = await readZip(new Uint8Array(fs.readFileSync(f2)));
  assert.deepEqual(back.map((e) => e.path), ['dir/x.c', 'y.bin']);
  assert.equal(new TextDecoder().decode(back[0].data), 'int x;'.repeat(100));
  assert.deepEqual(back[1].data, Uint8Array.from({ length: 256 }, (_, i) => i));
});

test('共有フラグメント: プロジェクトとROMの往復、上限判定', async () => {
  const p = { name: 'demo', files: [{ path: 'main.c', kind: 'text', data: 'int main(){}' }, { path: 'a.png', kind: 'binary', data: Uint8Array.of(1, 2, 250) }] };
  const enc = await encodeProject(p);
  assert.ok(enc.ok && enc.length < 200);
  const dec = await decodeProject('#' + enc.fragment);
  assert.deepEqual(dec, p);
  assert.equal(await decodeProject('#nothing'), null);
  const big = { name: 'big', files: [{ path: 'r.bin', kind: 'binary', data: Uint8Array.from({ length: 80000 }, () => Math.random() * 256) }] };
  assert.equal((await encodeProject(big)).ok, false);
  const rom = Uint8Array.from({ length: 1000 }, (_, i) => i & 255);
  const rf = encodeRomFragment(rom);
  assert.deepEqual(decodeRomFragment('#autoplay=1&' + rf.fragment), rom);
  assert.ok(MAX_FRAGMENT >= 32768);
});

test('診断: gcc / ld のログ解析', () => {
  const log = [
    '$ cc1 src/main.c (exit 1, 300ms)',
    "/work/src/main.c: In function 'main':",
    "/work/src/main.c:12:5: error: 'foo' undeclared (first use in this function)",
    'src/sprite.c:3:1: warning: unused variable [-Wunused-variable]',
    'include/gba.h:10: note: something',
    "ld: /work/__obj/src/main.c.o: in function `main':",
    "src/main.c:(.text.startup+0x1c): undefined reference to `bar'",
  ].join('\n');
  const d = parseDiagnostics(log);
  assert.deepEqual(d[0], { file: 'src/main.c', line: 12, column: 5, severity: 'error', message: "'foo' undeclared (first use in this function)" });
  assert.equal(d[1].severity, 'warning');
  assert.equal(d[2].line, 10);
  assert.equal(d[3].message, "undefined reference to `bar'");
  assert.equal(d.length, 4);
});

test('プロジェクト: 作成・改名（ファイル/フォルダ）・削除・ツリー', () => {
  const p = new Project({ name: 'x' });
  let changes = 0;
  p.addEventListener('change', () => changes++);
  p.create('src/main.c', 'a');
  p.create('src/util.c', 'b');
  p.create('assets/a.png', Uint8Array.of(1));
  assert.throws(() => p.create('src/main.c', ''), /既に存在/);
  assert.throws(() => normalizePath('../x'), /使えない/);
  assert.equal(normalizePath('\\src//x.c/'), 'src/x.c');
  p.rename('src', 'code');
  assert.deepEqual(p.paths(), ['assets/a.png', 'code/main.c', 'code/util.c']);
  p.rename('code/util.c', 'code/u2.c');
  assert.throws(() => p.rename('code/u2.c', 'code/main.c'), /既に存在/);
  p.delete('assets');
  assert.deepEqual(p.paths(), ['code/main.c', 'code/u2.c']);
  assert.equal(changes, 6);
  const tree = buildTree(['b.c', 'src/z.c', 'src/a/b.h', 'a.txt']);
  assert.deepEqual(tree.map((n) => n.name), ['src', 'a.txt', 'b.c']);
  assert.deepEqual(tree[0].children.map((n) => n.name), ['a', 'z.c']);
  assert.equal(romTitle('sprite-demo!'), 'SPRITE DEMO');
  assert.ok(isTextPath('x/Makefile') && isTextPath('a.H') && !isTextPath('a.png'));
  const j = new Project(p.toJSON());
  assert.deepEqual(j.toJSON(), p.toJSON());
});

function sampleImage(w, h, colors, alphaHole = true) {
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = colors[(Math.floor(x / 3) + Math.floor(y / 5) * 2) % colors.length];
    const hole = alphaHole && (x + y) % 11 === 0;
    rgba.set([...c, hole ? 0 : 255], (y * w + x) * 4);
  }
  return rgba;
}

test('png2gba(JS): 変換→復元の往復で元画像（BGR555量子化後）と一致', () => {
  const colors = [[255, 0, 0], [0, 200, 10], [10, 20, 250], [250, 250, 250], [123, 45, 67]];
  for (const opt of [{ bpp: 4 }, { bpp: 8 }, { bpp: 4, sprite: [16, 8] }]) {
    const w = 32, h = 16;
    const rgba = sampleImage(w, h, colors);
    const r = convert(w, h, rgba, opt);
    const back = renderTiles(r.tiles, r.palette, opt.bpp, w, h, r.order);
    for (let p = 0; p < w * h; p++) {
      const o = p * 4;
      if (rgba[o + 3] < 128) assert.equal(back[o + 3], 0);
      else assert.deepEqual([...back.slice(o, o + 3)], fromBGR555(toBGR555(rgba[o], rgba[o + 1], rgba[o + 2])));
    }
  }
  const { tiles, entries } = buildMap(convert(24, 8, sampleImage(24, 8, [[0, 0, 0]], false), { bpp: 4, transparent: [255, 0, 255] }).tiles);
  assert.equal(tiles.length, 1);
  assert.deepEqual(entries, [0, 0, 0]);
  const many = new Uint8Array(8 * 8 * 4);
  for (let p = 0; p < 64; p++) many.set([p * 4, 0, 0, 255], p * 4); // 32段階の赤 → 16色超
  assert.throws(() => convert(8, 8, many, { bpp: 4 }), /16/);
  assert.doesNotThrow(() => convert(8, 8, many, { bpp: 8 }));
});

test('png2gba: JS版の .h/.c 出力が Python版 tools/png2gba.py と完全一致', (t) => {
  if (!hasPython) return t.skip('python なし');
  const colors = [[255, 0, 255], [255, 0, 0], [0, 200, 10], [10, 20, 250], [250, 250, 250]];
  const cases = [
    { name: 'opaque', alpha: false, args: [], opt: { bpp: 4 } },
    { name: 'alpha8', alpha: true, args: ['--bpp', '8'], opt: { bpp: 8 } },
    { name: 'spr', alpha: true, args: ['--sprite', '16x8'], opt: { bpp: 4, sprite: [16, 8] } },
    { name: 'map', alpha: false, args: ['--map', '--transparent', 'ff00ff'], opt: { bpp: 4, transparent: [255, 0, 255] }, map: true },
  ];
  for (const c of cases) {
    const w = 32, h = 16;
    const rgba = sampleImage(w, h, colors, c.alpha);
    const png = path.join(tmp, `${c.name}.png`);
    fs.writeFileSync(png, encodePng(w, h, rgba));
    const out = path.join(tmp, c.name);
    const r = py([path.join(root, 'tools', 'png2gba.py'), png, '-o', out, ...c.args]);
    assert.equal(r.status, 0, r.stderr);
    let conv = convert(w, h, rgba, c.opt);
    let entries = null;
    if (c.map) ({ tiles: conv.tiles, entries } = { ...buildMap(conv.tiles) });
    const js = toC({ base: c.name, pngName: `${c.name}.png`, w, h, bpp: c.opt.bpp, tiles: conv.tiles, palette: conv.palette, entries });
    assert.equal(js.h, fs.readFileSync(out + '.h', 'utf8'), `${c.name}.h`);
    assert.equal(js.c, fs.readFileSync(out + '.c', 'utf8'), `${c.name}.c`);
  }
});

test('同梱サンプル: manifest の全ファイルが存在し、ball.c/.h は ball.png を Python版で変換した結果と一致', (t) => {
  const dir = path.join(root, 'web', 'studio', 'samples', 'sprite-demo');
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  for (const f of manifest.files) assert.ok(fs.existsSync(path.join(dir, f)), f);
  if (!hasPython) return t.skip('python なし');
  const out = path.join(tmp, 'ball');
  const r = py([path.join(root, 'tools', 'png2gba.py'), path.join(dir, 'assets', 'ball.png'), '-o', out, '--sprite', '16x16']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(out + '.c', 'utf8'), fs.readFileSync(path.join(dir, 'assets', 'ball.c'), 'utf8'));
  assert.equal(fs.readFileSync(out + '.h', 'utf8'), fs.readFileSync(path.join(dir, 'assets', 'ball.h'), 'utf8'));
});

test('マルチファイルビルド（Node上でサンプルプロジェクトをビルド）', async (t) => {
  const W = path.join(root, 'node_modules', 'romdev-platform-gba', 'wasm');
  if (!fs.existsSync(W)) return t.skip('romdev-platform-gba 未インストール');
  const { buildProject, TOOL_FILES } = await import('../web/js/build/toolchain.js');
  const cache = new Map();
  const loader = (tool) => {
    if (!cache.has(tool)) cache.set(tool, (async () => ({
      factory: (await import('file:///' + path.join(W, TOOL_FILES[tool] + '.mjs').replace(/\\/g, '/'))).default,
      module: await WebAssembly.compile(fs.readFileSync(path.join(W, TOOL_FILES[tool] + '.wasm'))),
    }))());
    return cache.get(tool);
  };
  const dk = path.join(root, 'web', 'devkit', 'c-min');
  const defaults = { crt0: fs.readFileSync(path.join(dk, 'crt0.s'), 'utf8'), ldScript: fs.readFileSync(path.join(dk, 'gba.ld'), 'utf8'), headers: { 'gba.h': fs.readFileSync(path.join(dk, 'gba.h'), 'utf8') } };
  const libgcc = fs.readFileSync(path.join(root, 'node_modules', 'romdev-platform-gba', 'share', 'gba', 'lib', 'arm-archives', 'libgcc.a'));
  const dir = path.join(root, 'web', 'studio', 'samples', 'sprite-demo');
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const files = {};
  for (const f of manifest.files) if (/\.(c|h|s|ld)$/.test(f)) files[f] = fs.readFileSync(path.join(dir, f), 'utf8');
  const r = await buildProject({ loader, files, defaults, libgcc, title: 'SPRITE DEMO' });
  assert.ok(r.ok, r.log);
  assert.equal(r.files.c, 3);
  assert.equal(Buffer.from(r.rom.subarray(0xa0, 0xab)).toString('latin1'), 'SPRITE DEMO');
  // エラー時は他ファイルも続けてコンパイルし、全エラーを報告する
  const bad = { ...files, 'src/main.c': files['src/main.c'].replace('sprite_hide_all();', 'sprite_hide_all() /*x*/ oops;'), 'src/sprite.c': files['src/sprite.c'] + '\nint broken( {\n' };
  const r2 = await buildProject({ loader, files: bad, defaults, libgcc });
  assert.equal(r2.ok, false);
  const d = parseDiagnostics(r2.log).filter((x) => x.severity === 'error');
  assert.ok(d.some((x) => x.file === 'src/main.c') && d.some((x) => x.file === 'src/sprite.c'), JSON.stringify(d));
  // 未定義参照（リンクエラー）
  const r3 = await buildProject({ loader, files: { 'main.c': 'void f(void); int main(void){ f(); for(;;); }' }, defaults, libgcc });
  assert.equal(r3.ok, false);
  assert.equal(r3.stage, 'ld');
  assert.ok(parseDiagnostics(r3.log).some((x) => /undefined reference/.test(x.message)), r3.log);
});
