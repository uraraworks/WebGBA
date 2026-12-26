// ヘッドレスChromiumによる総合テスト。結果は test-results/ にスクリーンショットと report.json として保存する。
// usage: node scripts/headless-test.js   （事前に npm run install:browser。ビルド検証は npm run fetch:toolchain 済みの場合のみ）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from './serve.js';
import { COLORS, BG, YELLOW, WHITE, LAYOUT } from '../tools/samples/demo.js';

process.env.PLAYWRIGHT_BROWSERS_PATH = '0';
const { chromium } = await import('playwright-core');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'test-results');
fs.mkdirSync(outDir, { recursive: true });

const results = [];
const consoleLog = []; // {page, type, text}
const metrics = {};
let current = '';

function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✔' : '✖'} ${name}${detail ? ' — ' + detail : ''}`);
}
async function check(name, fn) {
  current = name;
  try {
    const d = await fn();
    record(name, true, d || '');
  } catch (e) {
    record(name, false, String(e && e.message ? e.message : e).split('\n')[0]);
  }
}
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

// ---- 色・画素 ----
const to8 = (c5) => (c5 << 3) | (c5 >> 2);
const rgbOf = (c) => [to8(c & 31), to8((c >> 5) & 31), to8((c >> 10) & 31)];
const near = (a, b, tol = 12) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
const SQ_Y = LAYOUT.start.y + 8;

async function screenPixels(page, locator, points) {
  const buf = await locator.screenshot();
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
/** 行 y を走査して背景以外の連続領域（四角）の左端xと色を返す */
async function findSquare(page, locator) {
  const row = await screenPixels(page, locator, Array.from({ length: 240 }, (_, x) => [x, SQ_Y]));
  const bg = rgbOf(BG);
  const x = row.findIndex((p) => !near(p, bg));
  return { x, color: x >= 0 ? row[x + 4] : null };
}
const colorIndex = (rgb) => COLORS.findIndex((c) => near(rgbOf(c), rgb));

async function waitFrames(page, n, target = page) {
  const start = await target.evaluate(() => window.webgba.player.frames);
  await target.waitForFunction((s) => window.webgba.player.frames >= s, start + n, { timeout: 30000 });
}

// ---- 起動 ----
const server = createServer(path.join(root, 'web'));
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });

function watch(page, label) {
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') consoleLog.push({ page: label, test: current, type: m.type(), text: m.text() });
  });
  page.on('pageerror', (e) => consoleLog.push({ page: label, test: current, type: 'pageerror', text: e.message }));
  page.on('frameattached', () => {});
  return page;
}

const page = watch(await context.newPage(), 'index');
const screen = page.locator('#screen');
const pl = (fn, arg) => page.evaluate(fn, arg);

// 1. ROM URL指定で起動
await check('メイン: ?rom= で同梱サンプルROMが起動し描画される', async () => {
  await page.goto(base + 'index.html?rom=roms/webgba-demo.gba');
  await page.waitForFunction(() => window.webgba?.player?.frames > 60, null, { timeout: 30000 });
  await page.screenshot({ path: path.join(outDir, '01-main.png') });
  const [bg, sq, bar0, bar7, cnt1, cnt2] = await screenPixels(page, screen, [
    [60, 60], [LAYOUT.start.x + 8, SQ_Y], [15, 150], [225, 150], [8, 8], [18, 8],
  ]);
  assert(near(bg, rgbOf(BG)), `背景色が違う ${bg}`);
  assert(near(sq, rgbOf(COLORS[0])), `四角(赤)が無い ${sq}`);
  assert(near(bar0, rgbOf(COLORS[0])) && near(bar7, rgbOf(WHITE)), `カラーバー ${bar0} ${bar7}`);
  assert(near(cnt1, rgbOf(YELLOW)) && near(cnt2, rgbOf(BG)), `起動回数表示(1回) ${cnt1} ${cnt2}`);
  const st = await page.locator('#status').textContent();
  return `status="${st}" core=${await pl(() => window.webgba.player.version)} crossOriginIsolated=${await pl(() => self.crossOriginIsolated)}`;
});

// 2. キーボード入力
await check('メイン: キーボード（→で移動、Xで色変更=Aボタン）', async () => {
  const before = await findSquare(page, screen);
  await page.keyboard.down('ArrowRight');
  await waitFrames(page, 20);
  await page.keyboard.up('ArrowRight');
  await waitFrames(page, 3);
  const after = await findSquare(page, screen);
  assert(after.x - before.x >= 30, `移動量が小さい ${before.x}→${after.x}`);
  await page.keyboard.down('KeyX');
  await waitFrames(page, 4);
  await page.keyboard.up('KeyX');
  await waitFrames(page, 3);
  const c = await findSquare(page, screen);
  assert(colorIndex(c.color) === 1, `色が変わらない ${c.color}`);
  return `x ${before.x}→${after.x}, 色 index 0→1`;
});

// 3. バーチャルパッド（マウスのpointerイベントで代用。マルチタッチは scripts/vpad-test.js）
await check('メイン: バーチャルパッド（十字キー左・A、マウス操作）', async () => {
  await page.selectOption('#vpadSettings [data-k="mode"]', 'on');
  await page.selectOption('#vpadSettings [data-k="place"]', 'below'); // 画素判定のため画面に重ねない
  const before = await findSquare(page, screen);
  const dpad = await page.locator('.vpad .vp-dpad').boundingBox();
  await page.mouse.move(dpad.x + 8, dpad.y + dpad.height / 2);
  await page.mouse.down();
  await waitFrames(page, 10);
  await page.mouse.up();
  const a = await page.locator('.vpad [data-btn="a"]').boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await waitFrames(page, 4);
  await page.mouse.up();
  await waitFrames(page, 3);
  const after = await findSquare(page, screen);
  assert(after.x < before.x, `左に動かない ${before.x}→${after.x}`);
  assert(colorIndex(after.color) === 2, `色が変わらない ${after.color}`);
  await page.screenshot({ path: path.join(outDir, '02-touch.png') });
  await page.evaluate(() => window.webgba.vpad.set({ mode: 'off', place: 'auto' }));
  return `x ${before.x}→${after.x}, 色 index→2`;
});

// 4. 音量・ミュート
await check('メイン: 音量スライダーとミュートがコア音量に反映', async () => {
  await page.locator('#volume').fill('50');
  const v1 = await pl(() => window.webgba.player.core.getVolume());
  await page.click('#btnMute');
  const v2 = await pl(() => window.webgba.player.core.getVolume());
  await page.click('#btnMute');
  const v3 = await pl(() => window.webgba.player.core.getVolume());
  assert(Math.abs(v1 - 0.5) < 0.01 && v2 === 0 && Math.abs(v3 - 0.5) < 0.01, `volume ${v1} ${v2} ${v3}`);
  return `getVolume: ${v1} → mute ${v2} → ${v3}`;
});

// 5. 整数倍スケール・フルスクリーン
await check('メイン: 整数倍スケール（ビューポート別）', async () => {
  const out = [];
  for (const [w, h] of [[1280, 800], [800, 700], [1920, 1080], [400, 700]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(150);
    const r = await screen.evaluate((c) => ({ w: c.getBoundingClientRect().width, h: c.getBoundingClientRect().height }));
    assert(r.w % 240 === 0 && r.h % 160 === 0 && r.w / 240 === r.h / 160, `非整数倍 ${r.w}x${r.h}`);
    out.push(`${w}x${h}→${r.w / 240}x`);
  }
  await page.selectOption('#scale', '2');
  const fixed = await screen.evaluate((c) => c.getBoundingClientRect().width);
  assert(fixed === 480, `固定2x ${fixed}`);
  await page.selectOption('#scale', 'auto');
  await page.setViewportSize({ width: 1280, height: 800 });
  return out.join(', ') + ', 固定2x→480px';
});
await check('メイン: フルスクリーン切替', async () => {
  await page.click('#btnFull');
  await page.waitForFunction(() => !!document.fullscreenElement, null, { timeout: 5000 });
  const s = await screen.evaluate((c) => c.dataset.scale);
  await page.evaluate(() => document.exitFullscreen());
  await page.waitForFunction(() => !document.fullscreenElement);
  return `fullscreen 中の倍率 ${s}x（ヘッドレスの画面サイズ基準）`;
});

// 6. ステート（1スロット）往復 + リロード後の復元
await check('メイン: セーブステート保存→移動→読込で位置が戻る', async () => {
  await page.click('#btnStateSave');
  const saved = await findSquare(page, screen);
  await page.keyboard.down('ArrowRight');
  await waitFrames(page, 15);
  await page.keyboard.up('ArrowRight');
  await waitFrames(page, 3);
  const moved = await findSquare(page, screen);
  assert(moved.x !== saved.x, '移動していない');
  await page.click('#btnStateLoad');
  await waitFrames(page, 3);
  const restored = await findSquare(page, screen);
  assert(restored.x === saved.x, `復元位置が違う ${saved.x} / ${restored.x}`);
  const size = await pl(() => Object.entries(localStorage).filter(([k]) => k.startsWith('webgba:state:')).map(([, v]) => v.length)[0]);
  assert(size > 0, 'localStorageにステートが無い');
  metrics.stateBase64Bytes = size;
  return `x ${saved.x}→${moved.x}→${restored.x}, localStorage上のステート ${size} 文字(base64)`;
});
await check('メイン: リロード後も localStorage のステートを読込できる', async () => {
  const saved = await findSquare(page, screen); // 現在位置=ステート位置
  await page.reload();
  await page.waitForFunction(() => window.webgba?.player?.frames > 30, null, { timeout: 30000 });
  await page.click('#btnStateLoad');
  await waitFrames(page, 3);
  const r = await findSquare(page, screen);
  assert(r.x === saved.x, `${saved.x} / ${r.x}`);
  return `x=${r.x}`;
});

// 7. SRAM セーブ往復
const saveBytes = () => pl(() => {
  const v = Object.entries(localStorage).find(([k]) => k.startsWith('webgba:save:'));
  if (!v) return null;
  const s = atob(v[1]);
  return { key: v[0], len: s.length, head: [0, 1, 2].map((i) => s.charCodeAt(i)) };
});
const countBlocks = async () => {
  const px = await screenPixels(page, screen, Array.from({ length: 20 }, (_, i) => [LAYOUT.counter.x0 + 4 + i * LAYOUT.counter.pitch, 8]));
  return px.filter((p) => near(p, rgbOf(YELLOW))).length;
};
let exportedPath = null;
/** プレイヤーを閉じてから（pagehide時の自動保存が終わってから）localStorageを消去し、開き直す */
async function clearStorageAndReopen() {
  await page.goto(base + 'licenses.html'); // 同一オリジンでプレイヤーを含まないページ
  await page.evaluate(() => localStorage.clear());
  await page.goto(base + 'index.html?rom=roms/webgba-demo.gba');
}
await check('セーブ: SRAMがlocalStorageに保存され、リロードで引き継がれる', async () => {
  await clearStorageAndReopen();
  await page.waitForFunction(() => window.webgba?.player?.frames > 30, null, { timeout: 30000 });
  await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('webgba:save:')), null, { timeout: 10000 });
  const s1 = await saveBytes();
  assert(s1.head[0] === 0x57 && s1.head[1] === 0x47 && s1.head[2] === 1, `初回 ${JSON.stringify(s1)}`);
  await page.reload();
  await page.waitForFunction(() => window.webgba?.player?.frames > 30, null, { timeout: 30000 });
  await page.waitForFunction(() => {
    const v = Object.entries(localStorage).find(([k]) => k.startsWith('webgba:save:'));
    return v && atob(v[1]).charCodeAt(2) === 2;
  }, null, { timeout: 10000 });
  const blocks = await countBlocks();
  assert(blocks === 2, `画面上の起動回数 ${blocks}`);
  await page.screenshot({ path: path.join(outDir, '03-save-reload.png') });
  return `key=${s1.key}, size=${s1.len}B, 起動回数 1→2（画面のブロック ${blocks}個）`;
});
await check('セーブ: 書き出し(.sav)→localStorage消去→読み込みで復元', async () => {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btnSaveExport')]);
  exportedPath = path.join(outDir, 'exported.sav');
  await dl.saveAs(exportedPath);
  const bytes = fs.readFileSync(exportedPath);
  assert(bytes[2] === 2, `書き出し内容 ${bytes.subarray(0, 3).toString('hex')}`);
  await clearStorageAndReopen();
  await page.waitForFunction(() => window.webgba?.player?.frames > 30, null, { timeout: 30000 });
  assert((await countBlocks()) === 1, '消去後は1回目のはず');
  await page.setInputFiles('#saveFile', exportedPath);
  await page.waitForFunction(() => {
    const v = Object.entries(localStorage).find(([k]) => k.startsWith('webgba:save:'));
    return v && atob(v[1]).charCodeAt(2) === 3;
  }, null, { timeout: 10000 });
  await waitFrames(page, 10);
  const blocks = await countBlocks();
  assert(blocks === 3, `読み込み後の起動回数 ${blocks}`);
  return `書き出し ${bytes.length}B (count=2) → 消去で count=1 → 読み込み・再起動で count=3`;
});

// 8. 実測fps（10秒）
await check('計測: メインページで10秒間のfps', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.check('#chkDebug');
  const samples = [];
  const f0 = await pl(() => ({ f: window.webgba.player.frames, t: performance.now() }));
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(1000);
    samples.push(await pl(() => window.webgba.player.stats()));
  }
  const f1 = await pl(() => ({ f: window.webgba.player.frames, t: performance.now() }));
  const avg = ((f1.f - f0.f) * 1000) / (f1.t - f0.t);
  metrics.fps = {
    avg: Number(avg.toFixed(2)),
    perSecond: samples.map((s) => s.fps),
    frameMsAvg: Number((samples.reduce((a, s) => a + s.frameMsAvg, 0) / samples.length).toFixed(2)),
    frameMsMax: Number(Math.max(...samples.map((s) => s.frameMsMax)).toFixed(1)),
  };
  await page.screenshot({ path: path.join(outDir, '04-debug-overlay.png') });
  assert(avg > 55, `fpsが低い ${avg}`);
  return `平均 ${avg.toFixed(2)}fps, 毎秒 [${metrics.fps.perSecond.join(',')}], フレーム間隔 平均${metrics.fps.frameMsAvg}ms/最大${metrics.fps.frameMsMax}ms`;
});
await page.close();

// 9. 埋め込み
await check('埋め込み: embed.html?rom=…&autoplay=1 単体で起動', async () => {
  const p = watch(await context.newPage(), 'embed');
  await p.goto(base + 'embed.html?rom=roms/webgba-demo.gba&autoplay=1&debug=1');
  await p.waitForFunction(() => window.webgba?.player?.frames > 60, null, { timeout: 30000 });
  const [sq] = await screenPixels(p, p.locator('#screen'), [[LAYOUT.start.x + 8, SQ_Y]]);
  assert(near(sq, rgbOf(COLORS[0])), `描画 ${sq}`);
  await p.screenshot({ path: path.join(outDir, '05-embed-standalone.png') });
  await p.close();
});
await check('埋め込み: localStorage と IndexedDB を拒否されても起動する', async () => {
  const p = watch(await context.newPage(), 'embed-denied');
  await p.addInitScript(() => {
    for (const k of ['localStorage', 'indexedDB']) {
      Object.defineProperty(window, k, { get() { throw new DOMException('Access is denied for this document.', 'SecurityError'); } });
    }
  });
  await p.goto(base + 'embed.html?rom=roms/webgba-demo.gba&autoplay=1&vpad=on');
  await p.waitForFunction(() => window.webgba?.player?.frames > 60, null, { timeout: 30000 });
  await p.close();
});
await check('埋め込み: サンプルページ（iframe / data属性 / JS API）', async () => {
  const p = watch(await context.newPage(), 'embed-sample');
  await p.goto(base + 'embed-sample.html');
  // (3) JS API（postMessage経由で状態を取得できるまでポーリング）
  let s1 = null;
  for (let i = 0; i < 60; i++) {
    s1 = await p.evaluate(() => window.sampleApi.call('getStatus').catch(() => null));
    if (s1 && s1.frames > 60) break;
    await p.waitForTimeout(500);
  }
  assert(s1 && s1.frames > 60, `APIで起動確認できない ${JSON.stringify(s1)}`);
  await p.evaluate(() => window.sampleApi.call('pause'));
  const a = await p.evaluate(() => window.sampleApi.call('getStatus'));
  await p.waitForTimeout(500);
  const b = await p.evaluate(() => window.sampleApi.call('getStatus'));
  assert(a.paused && b.frames - a.frames <= 1, `pauseで止まらない ${a.frames}→${b.frames}`);
  await p.evaluate(() => window.sampleApi.call('resume'));
  await p.waitForTimeout(500);
  const c = await p.evaluate(() => window.sampleApi.call('getStatus'));
  assert(c.frames > b.frames + 10, 'resumeで再開しない');
  const st = await p.evaluate(() => window.sampleApi.call('saveState'));
  // (2) data属性（autoplay）
  const f2 = await (await p.locator('#auto1 iframe').elementHandle()).contentFrame();
  assert(f2, 'data属性のiframeが無い');
  await f2.waitForFunction(() => window.webgba?.player?.frames > 30, null, { timeout: 30000 });
  // (1) 素のiframe（クリックで開始）
  const f1 = await (await p.locator('#frame1').elementHandle()).contentFrame();
  assert(f1, 'iframeが無い');
  assert(await f1.evaluate(() => !document.getElementById('cover').hidden), 'カバーが出ていない');
  await f1.click('#cover');
  await f1.waitForFunction(() => window.webgba?.player?.frames > 30, null, { timeout: 30000 });
  await p.waitForTimeout(300);
  await p.screenshot({ path: path.join(outDir, '06-embed-sample.png'), fullPage: true });
  await p.close();
  return `API: frames ${s1.frames}, pause/resume OK, saveState ${st.bytes}B; data属性/iframe(クリック開始) 起動OK`;
});

// 10. ブラウザ内ビルド
const hasToolchain = fs.existsSync(path.join(root, 'web', 'vendor', 'toolchain', 'cc1-arm.wasm'));
if (!hasToolchain) {
  record('ブラウザ内ビルド', false, 'SKIP: web/vendor/toolchain が無い（npm run fetch:toolchain）');
  results.at(-1).skipped = true;
} else {
  await check('ブラウザ内ビルド: Cソース→.gba→実行（2回）', async () => {
    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } }); // キャッシュ無しの状態から
    const p = watch(await ctx2.newPage(), 'build');
    await p.goto(base + 'build.html');
    await p.waitForFunction(() => /準備完了/.test(document.getElementById('status').textContent), null, { timeout: 30000 });
    const runs = [];
    for (let i = 0; i < 2; i++) {
      await p.click('#btnBuild');
      await p.waitForFunction((n) => window.webgbaBuild.results.length > n, i, { timeout: 300000 });
      runs.push(await p.evaluate(() => window.webgbaBuild.results.at(-1)));
    }
    assert(runs.every((r) => r.ok), JSON.stringify(runs));
    await p.waitForFunction(() => window.webgbaBuild.player.frames > 30, null, { timeout: 30000 });
    // 四角（白）が中央付近にあること
    const [sq] = await screenPixels(p, p.locator('#screen'), [[120, 80]]);
    assert(near(sq, [255, 255, 255]), `C版ROMの描画 ${sq}`);
    await p.screenshot({ path: path.join(outDir, '07-browser-build.png') });
    metrics.browserBuild = runs;
    await ctx2.close();
    return runs.map((r, i) => `${i + 1}回目 ${r.wall}ms (cc1 ${r.timings.cc1}ms, ${r.size}B)`).join(' / ');
  });
}

await browser.close();
server.close();

// ---- まとめ ----
const errors = consoleLog.filter((c) => c.type === 'error' || c.type === 'pageerror');
const warnings = consoleLog.filter((c) => c.type === 'warning');
const warnKinds = {};
for (const w of warnings) {
  const k = w.text.replace(/0x[0-9a-f]+/gi, '0x…').slice(0, 90);
  warnKinds[k] = (warnKinds[k] || 0) + 1;
}
record('コンソールエラー 0件', errors.length === 0, `error/pageerror=${errors.length}, warning=${warnings.length}`);
const report = {
  date: new Date().toISOString(),
  env: { browser: `chromium ${browser.version?.() ?? ''}`.trim(), headless: true, platform: process.platform, node: process.version },
  results,
  metrics,
  console: { errors, warningKinds: warnKinds },
};
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
const failed = results.filter((r) => !r.ok && !r.skipped);
console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? `, ${failed.length} failed` : ''}`);
console.log('warning 種別:', warnKinds);
if (errors.length) console.log('errors:', errors);
process.exit(failed.length ? 1 : 0);
