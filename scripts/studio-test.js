// スタジオ（studio.html）のヘッドレスChromium総合テスト。
// サンプルを開く→編集→ビルド→実行→画素確認、エラー行ジャンプ、IndexedDB保存/復元、zip往復、PNG変換の往復、
// 共有リンク、プレイヤー/埋め込みへの受け渡し、コンソールエラー0 を確認し、docs/evidence/ に保存する。
// usage: node scripts/studio-test.js   （事前に npm run install:browser と npm run fetch:toolchain）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from './serve.js';
import { encodePng } from '../tools/lib/png-encode.js';

process.env.PLAYWRIGHT_BROWSERS_PATH = '0';
const { chromium } = await import('playwright-core');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'docs', 'evidence');
fs.mkdirSync(outDir, { recursive: true });
if (!fs.existsSync(path.join(root, 'web', 'vendor', 'toolchain', 'cc1-arm.wasm'))) {
  console.error('web/vendor/toolchain がありません。npm.cmd run fetch:toolchain を先に実行してください。');
  process.exit(2);
}

const results = [];
const consoleLog = [];
const metrics = { builds: [] };
let current = '';
function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✔' : '✖'} ${name}${detail ? ' — ' + detail : ''}`);
}
async function check(name, fn) {
  current = name;
  try {
    record(name, true, (await fn()) || '');
  } catch (e) {
    record(name, false, String(e && e.message ? e.message : e).split('\n')[0]);
  }
}
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

// ---- 色 ----
const to8 = (c5) => (c5 << 3) | (c5 >> 2);
const rgb15 = (r, g, b) => [to8(r), to8(g), to8(b)];
const q8 = ([r, g, b]) => rgb15(r >> 3, g >> 3, b >> 3); // PNGの色→GBA(5bit)→表示色
const near = (a, b, tol = 12) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
const ORIG_BG = rgb15(4, 6, 14);
const NEW_BG = rgb15(31, 0, 0);
const BODY = q8([248, 200, 32]); // ball.png 本体色
const TINT = rgb15((31 + 0) >> 1, (25 + 12) >> 1, (4 + 31) >> 1); // A押下時（palbank1 = 本体色とRGB15(0,12,31)の平均）
const GREEN = [32, 224, 64];
const BALL_BODY_PT = [112 + 4, 72 + 8]; // 初期位置(112,72)のボール内、本体色の点

async function screenPixels(page, points) {
  const buf = await page.locator('#screen').screenshot();
  return page.evaluate(async ({ b64, points }) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const n = img.width / 240;
    return points.map(([x, y]) => Array.from(g.getImageData(Math.floor(x * n + n / 2), Math.floor(y * n + n / 2), 1, 1).data.slice(0, 3)));
  }, { b64: buf.toString('base64'), points });
}
async function waitFrames(page, n, player = 'window.studio.player') {
  const start = await page.evaluate(`${player}.frames`);
  await page.waitForFunction(`${player}.frames >= ${start + n}`, null, { timeout: 30000 });
}
/** ボール（背景と違う画素）の左端x。行 y=80 を走査 */
async function ballX(page, bg) {
  const row = await screenPixels(page, Array.from({ length: 240 }, (_, x) => [x, 80]));
  return row.findIndex((p) => !near(p, bg));
}

// ---- 起動 ----
const server = createServer(path.join(root, 'web'));
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
function watch(page, label) {
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') consoleLog.push({ page: label, test: current, type: m.type(), text: m.text() });
  });
  page.on('pageerror', (e) => consoleLog.push({ page: label, test: current, type: 'pageerror', text: e.message }));
  return page;
}
const page = watch(await context.newPage(), 'studio');
const st = (fn, arg) => page.evaluate(fn, arg);
const waitReady = () => page.waitForFunction(() => window.studio?.ready, null, { timeout: 60000 });
const fileText = (p) => st((p) => window.studio.project.get(p)?.data, p);
async function buildAndWait() {
  const n = await st(() => window.studio.results.builds.length);
  await page.click('#btnBuild');
  await page.waitForFunction((n) => window.studio.results.builds.length > n, n, { timeout: 300000 });
  const r = await st(() => window.studio.results.builds.at(-1));
  metrics.builds.push({ test: current, ...r });
  return r;
}
async function focusEditorLine(line) {
  await page.locator('#editorHost .view-lines').click();
  await page.keyboard.press('Control+Home');
  for (let i = 1; i < line; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Home');
}
async function readDialog() {
  await page.waitForSelector('#modal:not([hidden])');
  const v = { title: await page.textContent('#dlgTitle'), text: await page.textContent('#dlgText'), value: await page.inputValue('#dlgArea') };
  await page.click('#dlgOk');
  await page.waitForSelector('#modal', { state: 'hidden' });
  return v;
}

// 1. サンプルを開く
await check('スタジオ: 初回起動でサンプルが開き、Monaco・ツリー・タブ・IndexedDB保存が揃う', async () => {
  const t0 = Date.now();
  await page.goto(base + 'studio.html');
  await waitReady();
  metrics.studioReadyMs = Date.now() - t0;
  const kind = await page.textContent('#editorKind');
  assert(kind === 'Monaco Editor', `エディタ ${kind}`);
  const files = await st(() => window.studio.project.paths());
  assert(files.length === 8 && files.includes('src/main.c') && files.includes('assets/ball.png'), `ファイル ${files}`);
  const treeRows = await page.locator('#tree .row').count();
  const tab = await page.textContent('#tabs .tab.active');
  assert(/main\.c/.test(tab), `タブ ${tab}`);
  await page.waitForFunction(() => /保存済み/.test(document.getElementById('saveStatus').textContent));
  const tokens = await page.locator('#editorHost .view-lines span[class*="mtk"]').count();
  await page.screenshot({ path: path.join(outDir, '10-studio-open.png') });
  return `ready ${metrics.studioReadyMs}ms, ${files.length}ファイル, ツリー${treeRows}行, Monacoトークンspan ${tokens}`;
});

// 2. 編集（キーボード入力）→未保存表示→自動保存
await check('スタジオ: Monacoでキー入力→タブに未保存マーク→自動保存で消える', async () => {
  await focusEditorLine(8);
  await page.keyboard.press('Shift+End');
  await page.keyboard.type('#define BG_COLOR RGB15(31, 0, 0)');
  await page.keyboard.press('Escape');
  const line = await st(() => window.studio.project.get('src/main.c').data.split('\n')[7]);
  assert(line === '#define BG_COLOR RGB15(31, 0, 0)', `8行目 "${line}"`);
  const dirtyNow = await st(() => ({ tab: document.querySelector('#tabs .tab.active').classList.contains('dirty'), status: document.getElementById('saveStatus').textContent }));
  assert(dirtyNow.tab && /未保存/.test(dirtyNow.status), `未保存表示 ${JSON.stringify(dirtyNow)}`);
  await page.waitForFunction(() => /保存済み/.test(document.getElementById('saveStatus').textContent) && !document.querySelector('#tabs .tab.dirty'), null, { timeout: 5000 });
  return `入力直後: タブ●・"${dirtyNow.status}" → 500ms後に保存済み`;
});

await check('スタジオ: Ctrl+F の検索ウィジェットで一致件数が出る', async () => {
  await page.locator('#editorHost .view-lines').click();
  await page.keyboard.press('Control+F');
  await page.waitForSelector('#editorHost .find-widget.visible', { timeout: 5000 });
  await page.keyboard.type('sprite_');
  await page.waitForFunction(() => /\d+\s*\/\s*\d+|of/.test(document.querySelector('#editorHost .find-widget .matchesCount')?.textContent || ''), null, { timeout: 5000 });
  const count = await page.textContent('#editorHost .find-widget .matchesCount');
  await page.keyboard.press('Escape');
  const expected = (await fileText('src/main.c')).split('sprite_').length - 1;
  assert(new RegExp(`(/|of)\\s*${expected}\\b`).test(count), `一致件数 "${count}" / 期待 ${expected}`);
  return `"sprite_" → ${count}`;
});

// 3. ビルド→実行→画素確認
await check('スタジオ: ビルド＆実行→プレビューの画素（背景=編集後の赤、ボール本体色）', async () => {
  const r = await buildAndWait();
  assert(r.ok, `ビルド失敗 ${JSON.stringify(r)}`);
  await page.waitForFunction(() => window.studio.player.frames > 30, null, { timeout: 30000 });
  const [bg, ball] = await screenPixels(page, [[10, 10], BALL_BODY_PT]);
  assert(near(bg, NEW_BG), `背景 ${bg} / 期待 ${NEW_BG}`);
  assert(near(ball, BODY), `ボール ${ball} / 期待 ${BODY}`);
  await page.screenshot({ path: path.join(outDir, '11-studio-build-run.png') });
  return `${r.size}B, ${r.wall}ms (cc1 ${r.timings.cc1}ms, as ${r.timings.as}ms, ld ${r.timings.ld}ms), 背景${bg} ボール${ball}`;
});

await check('スタジオ: プレビューでキー操作（→で移動、X=Aでパレット切替）', async () => {
  await page.click('#screen');
  const x0 = await ballX(page, NEW_BG);
  await page.keyboard.down('ArrowRight');
  await waitFrames(page, 20);
  await page.keyboard.up('ArrowRight');
  await waitFrames(page, 3);
  const x1 = await ballX(page, NEW_BG);
  assert(x1 - x0 >= 30, `移動量 ${x0}→${x1}`);
  await page.keyboard.down('KeyX');
  await waitFrames(page, 4);
  const [tint] = await screenPixels(page, [[BALL_BODY_PT[0] + (x1 - x0), BALL_BODY_PT[1]]]);
  await page.keyboard.up('KeyX');
  assert(near(tint, TINT), `A押下中の色 ${tint} / 期待 ${TINT}`);
  return `x ${x0}→${x1}, A押下で ${tint}`;
});

await check('計測: スタジオのプレビューで5秒間のfps（Monaco表示中）', async () => {
  const f0 = await st(() => ({ f: window.studio.player.frames, t: performance.now() }));
  await page.waitForTimeout(5000);
  const f1 = await st(() => ({ f: window.studio.player.frames, t: performance.now() }));
  const fps = ((f1.f - f0.f) * 1000) / (f1.t - f0.t);
  metrics.previewFps = Number(fps.toFixed(2));
  assert(fps > 55, `fps ${fps}`);
  return `平均 ${fps.toFixed(2)}fps`;
});

// 4. エラー→問題パネル→ジャンプ
await check('スタジオ: コンパイルエラー→問題パネル→クリックで該当行へジャンプ→修正して再ビルド', async () => {
  await page.click('#tabs .tab[data-path="src/main.c"]');
  await focusEditorLine(20);
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('oops_undefined = 1;');
  await page.keyboard.press('Escape');
  const r = await buildAndWait();
  assert(!r.ok && r.problems > 0, `失敗するはず ${JSON.stringify(r)}`);
  const probs = await st(() => window.studio.diagnostics.map((d) => `${d.file}:${d.line}:${d.severity}`));
  const target = page.locator('#problems li.sev-error', { hasText: 'main.c:21' }).first();
  assert(await target.count(), `main.c:21 の問題が無い ${probs}`);
  const markers = await st(() => window.studio.editor.monaco.editor.getModelMarkers({ owner: 'gcc' }).length);
  await page.screenshot({ path: path.join(outDir, '12-studio-error.png') });
  // 別ファイルを開いてからジャンプ
  await page.click('#tree .row[data-path="src/sprite.c"]');
  await target.click();
  const pos = await st(() => ({ active: document.querySelector('#tabs .tab.active').dataset.path, line: window.studio.editor.position().lineNumber }));
  assert(pos.active === 'src/main.c' && pos.line === 21, `ジャンプ先 ${JSON.stringify(pos)}`);
  await page.keyboard.press('Control+Shift+K'); // 行削除
  const fixed = await buildAndWait();
  assert(fixed.ok, `修正後のビルド ${JSON.stringify(fixed)}`);
  return `問題 [${probs.join(', ')}], Monacoマーカー ${markers}件, ジャンプ→${pos.active}:${pos.line}, 行削除後に再ビルド成功`;
});

// 5. IndexedDB 保存/復元
await check('スタジオ: リロード後に IndexedDB から編集内容が復元される', async () => {
  await page.waitForFunction(() => /保存済み/.test(document.getElementById('saveStatus').textContent), null, { timeout: 5000 });
  const before = await st(() => window.studio.project.toJSON());
  await page.reload();
  await waitReady();
  const after = await st(() => window.studio.project.toJSON());
  const status = await page.textContent('#saveStatus');
  assert(after.id === before.id && /復元/.test(status), `id ${before.id}/${after.id} status ${status}`);
  const main = after.files.find((f) => f.path === 'src/main.c').data;
  assert(main.includes('RGB15(31, 0, 0)') && !main.includes('oops_undefined'), 'main.c の内容が違う');
  assert(JSON.stringify(after.files) === JSON.stringify(before.files), 'ファイル内容が一致しない');
  return `id=${after.id}, ${after.files.length}ファイル一致, status="${status}"`;
});

// 6. zip 往復
let zipPath = null;
await check('スタジオ: zip書き出し→zip読み込み（新プロジェクト）で全ファイル一致し、そのままビルドできる', async () => {
  const orig = await st(() => window.studio.project.toJSON());
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btnZipExport')]);
  zipPath = path.join(outDir, 'studio-export.zip');
  await dl.saveAs(zipPath);
  const size = fs.statSync(zipPath).size;
  await page.setInputFiles('#zipFile', zipPath);
  await page.waitForFunction((id) => window.studio.project.id !== id, orig.id, { timeout: 10000 });
  const imp = await st(() => window.studio.project.toJSON());
  const norm = (j) => JSON.stringify(j.files.map((f) => [f.path, f.kind, f.kind === 'text' ? f.data : Array.from(Object.values(f.data))]).sort());
  assert(norm(imp) === norm(orig), 'zip往復でファイルが一致しない');
  const r = await buildAndWait();
  assert(r.ok, 'zip読み込み後のビルド失敗');
  const n = await page.locator('#projectSelect option').count();
  return `${dl.suggestedFilename()} ${size}B, ${imp.files.length}ファイル一致, 新プロジェクト「${imp.name}」(一覧${n}件), ビルド ${r.size}B`;
});

// 7. PNG 変換の往復（アップロード→プレビュー→C配列取り込み→再ビルド→画面）
await check('スタジオ: PNGアップロード→変換プレビュー→C配列取り込み→再ビルドで画面に反映', async () => {
  // 緑のボール（形は同梱サンプルと同じ: 本体色だけ変える）
  const w = 16;
  const rgba = new Uint8Array(w * w * 4);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const dx = x - 7.5, dy = y - 7.5, d = Math.hypot(dx, dy);
    let c = null;
    if (d <= 7.6) c = d > 6.4 ? [40, 24, 8] : dx + dy > 4 ? [16, 120, 40] : GREEN;
    if (Math.hypot(x - 5, y - 5) < 1.6) c = [255, 255, 255];
    if (c) rgba.set([...c, 255], (y * w + x) * 4);
  }
  const pngPath = path.join(outDir, 'studio-green-ball.png');
  fs.writeFileSync(pngPath, encodePng(w, w, rgba));
  const oldC = await fileText('assets/ball.c');
  await page.click('#tree .row[data-path="assets/ball.c"]'); // アップロード先 = assets/
  await page.setInputFiles('#uploadFile', { name: 'ball.png', mimeType: 'image/png', buffer: fs.readFileSync(pngPath) });
  await page.waitForFunction(() => document.getElementById('assetView').dataset.ok === '1' && !document.getElementById('assetView').hidden, null, { timeout: 10000 });
  const info = await page.textContent('#assetView [data-id="info"]');
  const mode = await page.inputValue('#assetView [data-id="mode"]');
  // 変換結果（タイル順に復元）が元画像と一致すること（5bit量子化後）
  const roundTrip = await page.evaluate(() => {
    const get = (id) => {
      const c = document.querySelector(`#assetView [data-id="${id}"]`);
      return Array.from(c.getContext('2d').getImageData(0, 0, c.width, c.height).data);
    };
    const a = get('src'), b = get('back');
    let diff = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (a[i + 3] === 0 && b[i + 3] === 0) continue;
      const q = (v) => ((v >> 3) << 3) | (v >> 5);
      if (a[i + 3] !== b[i + 3] || [0, 1, 2].some((k) => Math.abs(q(a[i + k]) - b[i + k]) > 1)) diff++;
    }
    return { pixels: a.length / 4, diff };
  });
  assert(roundTrip.diff === 0, `往復の差分画素 ${roundTrip.diff}`);
  await page.screenshot({ path: path.join(outDir, '13-studio-png.png') });
  await page.click('#assetView [data-id="import"]');
  const newC = await fileText('assets/ball.c');
  assert(newC !== oldC && /ball_tiles/.test(newC), 'ball.c が更新されない');
  const r = await buildAndWait();
  assert(r.ok, 'PNG取り込み後のビルド失敗');
  await page.waitForFunction(() => window.studio.player.frames > 30, null, { timeout: 30000 });
  const [ball] = await screenPixels(page, [BALL_BODY_PT]);
  assert(near(ball, q8(GREEN)), `ボールの色 ${ball} / 期待 ${q8(GREEN)}`);
  await page.screenshot({ path: path.join(outDir, '14-studio-png-rebuild.png') });
  return `並び=${mode}, ${info}, 往復差分 ${roundTrip.diff}/${roundTrip.pixels}画素, 再ビルド後のボール ${ball}`;
});

// 8. 共有リンク
await check('スタジオ: 共有リンク（#project=）を別タブで開くとプロジェクトが全ファイル一致で複製される', async () => {
  const orig = await st(() => window.studio.project.toJSON());
  await page.click('#btnShare');
  const d = await readDialog();
  const url = d.value;
  assert(url.includes('#project='), `URL ${url.slice(0, 80)}`);
  const len = url.split('#')[1].length;
  const p2 = watch(await context.newPage(), 'studio-shared');
  await p2.goto(url);
  await p2.waitForFunction(() => window.studio?.ready, null, { timeout: 60000 });
  const got = await p2.evaluate(() => window.studio.project.toJSON());
  const norm = (j) => JSON.stringify(j.files.map((f) => [f.path, f.kind === 'text' ? f.data : Array.from(Object.values(f.data))]).sort());
  assert(norm(got) === norm(orig), '共有で内容が一致しない');
  assert(got.id !== orig.id && /共有/.test(got.name), `name ${got.name}`);
  assert(!(await p2.evaluate(() => location.hash)), 'ハッシュが残っている');
  await p2.close();
  metrics.shareFragmentChars = len;
  return `フラグメント ${len} 文字（上限 65536）, 「${got.name}」${got.files.length}ファイル一致`;
});

// 9. プレイヤー/埋め込みへの受け渡し
await check('スタジオ: 「プレイヤーで開く」→ index.html#rom= で同じROMが動く', async () => {
  const [popup] = await Promise.all([context.waitForEvent('page'), page.click('#btnOpenPlayer')]);
  watch(popup, 'player-from-studio');
  await popup.waitForFunction(() => window.webgba?.player?.frames > 30, null, { timeout: 30000 });
  const [bg, ball] = await screenPixels(popup, [[10, 10], BALL_BODY_PT]);
  assert(near(bg, NEW_BG) && near(ball, q8(GREEN)), `プレイヤーの画素 ${bg} ${ball}`);
  const romLen = await st(() => window.studio.lastRom.length);
  const urlLen = popup.url().length;
  await popup.screenshot({ path: path.join(outDir, '15-studio-to-player.png') });
  await popup.close();
  return `ROM ${romLen}B → URL ${urlLen} 文字, 背景${bg} ボール${ball}`;
});
await check('スタジオ: 埋め込みコードの iframe URL（embed.html?autoplay=1#rom=）で動く', async () => {
  await page.click('#btnEmbed');
  const d = await readDialog();
  const src = /src="([^"]+)"/.exec(d.value)?.[1];
  assert(src && src.includes('embed.html?autoplay=1#rom='), `コード ${d.value.slice(0, 100)}`);
  const host = watch(await context.newPage(), 'embed-host');
  await host.setContent(`<!doctype html><title>host</title>${d.value}`, { waitUntil: 'load' });
  const frame = await (await host.locator('iframe').elementHandle()).contentFrame();
  await frame.waitForFunction(() => window.webgba?.player?.frames > 30, null, { timeout: 30000 });
  const frames = await frame.evaluate(() => window.webgba.player.frames);
  await host.close();
  return `iframe 内で起動（frames=${frames}）`;
});

// 10. ファイル操作（作成→改名→削除）とビルド対象
await check('スタジオ: 新規ファイル作成→ビルド対象に入る→改名→削除', async () => {
  await page.click('#btnNewFile');
  await page.waitForSelector('#modal:not([hidden])');
  await page.fill('#dlgInput', 'src/extra.c');
  await page.click('#dlgOk');
  await page.waitForFunction(() => window.studio.project.has('src/extra.c'));
  await page.keyboard.type('int extra_value(void) { return 42; }');
  await page.keyboard.press('Escape');
  const r1 = await buildAndWait();
  const log1 = await page.textContent('#output');
  assert(r1.ok && /cc1 src\/extra\.c/.test(log1), 'extra.c がビルドされない');
  await page.locator('#tree .row[data-path="src/extra.c"] [data-op="rename"]').click();
  await page.fill('#dlgInput', 'src/util/extra2.c');
  await page.click('#dlgOk');
  await page.waitForFunction(() => window.studio.project.has('src/util/extra2.c') && !window.studio.project.has('src/extra.c'));
  const tabOk = await page.locator('#tabs .tab[data-path="src/util/extra2.c"]').count();
  await page.locator('#tree .row[data-path="src/util/extra2.c"] [data-op="delete"]').click();
  await page.click('#dlgOk');
  await page.waitForFunction(() => !window.studio.project.has('src/util/extra2.c'));
  const r2 = await buildAndWait();
  assert(r2.ok && tabOk === 1, `改名後タブ ${tabOk}, 削除後ビルド ${r2.ok}`);
  return `extra.c を含め ${r1.size}B でビルド → src/util/extra2.c に改名（タブ追従）→ 削除後も成功`;
});

// 11. パネルのリサイズ
await check('スタジオ: スプリッタのドラッグでパネル幅が変わり、リロード後も保持', async () => {
  const sp = await page.locator('.splitter[data-split="side"]').boundingBox();
  const w0 = (await page.locator('#sidebar').boundingBox()).width;
  await page.mouse.move(sp.x + sp.width / 2, sp.y + 100);
  await page.mouse.down();
  await page.mouse.move(sp.x + 80, sp.y + 100, { steps: 5 });
  await page.mouse.up();
  const w1 = (await page.locator('#sidebar').boundingBox()).width;
  assert(w1 - w0 > 60, `幅 ${w0}→${w1}`);
  await page.reload();
  await waitReady();
  const w2 = (await page.locator('#sidebar').boundingBox()).width;
  assert(Math.abs(w2 - w1) < 2, `リロード後 ${w2}`);
  return `サイドバー ${w0}px → ${w1}px（リロード後 ${w2}px）`;
});

await browser.close();
server.close();

const errors = consoleLog.filter((c) => c.type === 'error' || c.type === 'pageerror');
const warnings = consoleLog.filter((c) => c.type === 'warning');
const warnKinds = {};
for (const w of warnings) {
  const k = w.text.replace(/0x[0-9a-f]+/gi, '0x…').slice(0, 90);
  warnKinds[k] = (warnKinds[k] || 0) + 1;
}
record('スタジオ: コンソールエラー 0件', errors.length === 0, `error/pageerror=${errors.length}, warning=${warnings.length}`);
fs.writeFileSync(path.join(outDir, 'studio-report.json'), JSON.stringify({
  date: new Date().toISOString(),
  env: { browser: `chromium ${browser.version?.() ?? ''}`.trim(), headless: true, platform: process.platform, node: process.version },
  results, metrics, console: { errors, warningKinds: warnKinds },
}, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? `, ${failed.length} failed` : ''}`);
console.log('warning 種別:', warnKinds);
if (errors.length) console.log('errors:', errors);
process.exit(failed.length ? 1 : 0);
