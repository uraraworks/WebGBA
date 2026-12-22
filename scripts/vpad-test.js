// バーチャルパッド（v0.3）のヘッドレスChromiumテスト。
// CDP の Input.dispatchTouchEvent で複数の指（touchPoints）を送り、入力確認ROM（web/roms/input-test.gba）の
// 画面上のブロック（押下中=緑）で、同時押し・斜め・スライドが ROM 側へ届くことを画素で確認する。
// usage: node scripts/vpad-test.js   （事前に npm run install:browser）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from './serve.js';
import { BUTTONS, POS, BLOCK, ON, OFF } from '../tools/samples/input-test.js';

process.env.PLAYWRIGHT_BROWSERS_PATH = '0';
const { chromium } = await import('playwright-core');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'docs', 'evidence');
fs.mkdirSync(outDir, { recursive: true });

const results = [];
const consoleLog = [];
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
const eq = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

// ---- 画素 → ROM が見ている押下ボタン ----
const to8 = (c) => [(c & 31), (c >> 5) & 31, (c >> 10) & 31].map((v) => (v << 3) | (v >> 2));
const near = (a, b, tol = 24) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
async function romButtons(target, frameLocatorRoot) {
  const loc = (frameLocatorRoot || target).locator('#screen');
  const buf = await loc.screenshot();
  const px = await target.evaluate(async ({ b64, pts }) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const n = img.width / 240;
    return pts.map(([x, y]) => Array.from(g.getImageData(Math.floor(x * n), Math.floor(y * n), 1, 1).data.slice(0, 3)));
  }, { b64: buf.toString('base64'), pts: BUTTONS.map((b) => [POS[b][0] + BLOCK / 2, POS[b][1] + BLOCK / 2]) });
  const on = [];
  BUTTONS.forEach((b, i) => {
    if (near(px[i], to8(ON))) on.push(b);
    else if (!near(px[i], to8(OFF))) throw new Error(`${b} のブロックが判定できない色 ${px[i]}（パッドが重なっている？）`);
  });
  return on;
}
/** ROM 側の押下が expected になるまで待つ（最大 ~1 秒） */
async function expectRom(target, expected, frameRoot, label = '') {
  let got = null;
  for (let i = 0; i < 20; i++) {
    got = await romButtons(target, frameRoot);
    if (eq(got, expected)) return got;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`${label} ROM側の押下 [${got}] / 期待 [${expected}]`);
}

// ---- 複数指タッチ（CDP） ----
function touchDevice(page) {
  let cdp = null;
  const active = new Map(); // id -> {x, y}
  const pt = ([id, p]) => ({ id, x: p.x, y: p.y, radiusX: 4, radiusY: 4, force: 1 });
  // touchStart / touchMove は「今触れている全部の指」、touchEnd は「離す指」を渡す（Chromium の CDP 実装の挙動を実測して確認）
  const send = async (type, points = [...active]) => {
    cdp ||= await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(pt) });
  };
  return {
    async down(id, x, y) {
      active.set(id, { x, y });
      await send('touchStart');
    },
    async move(id, x, y, steps = 4) {
      const from = active.get(id);
      for (let i = 1; i <= steps; i++) {
        active.set(id, { x: from.x + ((x - from.x) * i) / steps, y: from.y + ((y - from.y) * i) / steps });
        await send('touchMove');
      }
    },
    async up(id) {
      const p = active.get(id);
      active.delete(id);
      await send('touchEnd', [[id, p]]);
    },
    async upAll() {
      for (const id of [...active.keys()]) await this.up(id);
    },
  };
}
const center = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
async function boxes(target) {
  const get = async (sel) => target.locator(sel).boundingBox();
  return {
    dpad: await get('.vpad .vp-dpad'), a: await get('.vpad [data-btn="a"]'), b: await get('.vpad [data-btn="b"]'),
    l: await get('.vpad [data-btn="l"]'), r: await get('.vpad [data-btn="r"]'),
    start: await get('.vpad [data-btn="start"]'), select: await get('.vpad [data-btn="select"]'),
  };
}
/** 十字キー中心から (fx, fy)×半径 の位置 */
const dpadPoint = (d, fx, fy) => ({ x: d.x + d.width / 2 + (fx * d.width) / 2, y: d.y + d.height / 2 + (fy * d.height) / 2 });

// ---- 起動 ----
const server = createServer(path.join(root, 'web'));
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
function watch(page, label) {
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') consoleLog.push({ page: label, test: current, type: m.type(), text: m.text() });
  });
  page.on('pageerror', (e) => consoleLog.push({ page: label, test: current, type: 'pageerror', text: e.message }));
  return page;
}
const ROM = 'index.html?rom=roms/input-test.gba';
const waitRom = (p) => p.waitForFunction(() => window.webgba?.player?.frames > 20, null, { timeout: 30000 });

// マウス主体（pointer: fine）のデスクトップ。hasTouch を付けると Chromium は pointer: coarse になるため付けない
// （CDP のタッチ入力は hasTouch 無しでも pointerType=touch の Pointer Events として届くことを確認済み）
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = watch(await ctx.newPage(), 'index');
const touch = touchDevice(page);
const vp = (fn, arg) => page.evaluate(fn, arg);

await check('自動表示: マウス主体の端末では非表示、タッチ操作を検出すると表示', async () => {
  await page.goto(base + ROM);
  await waitRom(page);
  const coarse = await vp(() => matchMedia('(pointer: coarse)').matches);
  const before = await vp(() => ({ mode: window.webgba.vpad.settings.mode, visible: window.webgba.vpad.visible(), hidden: document.querySelector('.vpad').hidden }));
  assert(before.mode === 'auto' && !before.visible && before.hidden, `初期 ${JSON.stringify(before)} coarse=${coarse}`);
  const c = center(await page.locator('#screen').boundingBox());
  await touch.down(1, c.x, c.y);
  await touch.up(1);
  await page.waitForFunction(() => window.webgba.vpad.visible() && !document.querySelector('.vpad').hidden);
  const place = await vp(() => window.webgba.vpad.placement());
  assert(place === 'overlay', `横長画面の自動配置 ${place}`);
  await expectRom(page, [], null, '表示直後');
  await page.screenshot({ path: path.join(outDir, '20-vpad-overlay.png') });
  return `pointer:coarse=${coarse} → 非表示、画面をタップ → 表示（配置=自動 → 横長なので ${place}）`;
});

await check('マルチタッチ: 十字キー右 + A を別の指で同時押し → ROM に right と a が同時に届く', async () => {
  const bx = await boxes(page);
  const p = dpadPoint(bx.dpad, 0.7, 0);
  await touch.down(1, p.x, p.y);
  await touch.down(2, center(bx.a).x, center(bx.a).y);
  const rom = await expectRom(page, ['right', 'a'], null);
  const ui = await vp(() => ({ pressed: window.webgba.vpad.pressed(), aCls: document.querySelector('.vpad [data-btn="a"]').classList.contains('pressed'), arm: document.querySelector('.vpad .arm.r').classList.contains('on'), aria: document.querySelector('.vpad [data-btn="a"]').getAttribute('aria-pressed') }));
  assert(eq(ui.pressed, ['right', 'a']) && ui.aCls && ui.arm && ui.aria === 'true', `見た目 ${JSON.stringify(ui)}`);
  await page.screenshot({ path: path.join(outDir, '21-vpad-multitouch.png') });
  await touch.up(2);
  await expectRom(page, ['right'], null, 'A だけ離す');
  await touch.up(1);
  await expectRom(page, [], null, '全部離す');
  return `ROM [${rom}]、A の見た目 pressed/aria-pressed=true、十字キー右の腕が点灯 → A だけ離すと [right] → 全部離すと []`;
});

await check('スライド入力: 十字キーを押したまま指を滑らせて 8 方向（斜め含む）を切替、B は別の指で押しっぱなし', async () => {
  const bx = await boxes(page);
  await touch.down(2, center(bx.b).x, center(bx.b).y);
  const seq = [
    [[0.7, 0], ['right']], [[0.55, -0.55], ['right', 'up']], [[0, -0.7], ['up']], [[-0.55, -0.55], ['left', 'up']],
    [[-0.7, 0], ['left']], [[-0.55, 0.55], ['left', 'down']], [[0, 0.7], ['down']], [[0.55, 0.55], ['right', 'down']],
    [[1.6, 1.6], ['right', 'down']], // 十字キーの外まで指が出ても追跡を続ける
    [[0.05, 0.05], []], // 中心付近は不感帯
  ];
  const first = dpadPoint(bx.dpad, ...seq[0][0]);
  await touch.down(1, first.x, first.y);
  const log = [];
  for (const [[fx, fy], dirs] of seq) {
    const p = dpadPoint(bx.dpad, fx, fy);
    await touch.move(1, p.x, p.y);
    const got = await expectRom(page, [...dirs, 'b'], null, `(${fx},${fy})`);
    log.push(got.filter((b) => b !== 'b').join('+') || '中立');
  }
  await page.screenshot({ path: path.join(outDir, '22-vpad-diagonal.png') });
  await touch.upAll();
  await expectRom(page, [], null, '離す');
  return log.join(' → ') + '（その間 B 押下を維持）';
});

await check('ボタン間スライド: B を押した指を A へ滑らせると B→A に押し替わる', async () => {
  const bx = await boxes(page);
  await touch.down(1, center(bx.b).x, center(bx.b).y);
  await expectRom(page, ['b'], null, 'B');
  await touch.move(1, center(bx.a).x, center(bx.a).y, 8);
  await expectRom(page, ['a'], null, 'A へ');
  await touch.up(1);
  await expectRom(page, [], null, '離す');
  return 'B → A → なし';
});

await check('4本同時: L / R / SELECT / START を同時押し', async () => {
  const bx = await boxes(page);
  let id = 1;
  for (const k of ['l', 'r', 'select', 'start']) await touch.down(id++, center(bx[k]).x, center(bx[k]).y);
  const got = await expectRom(page, ['l', 'r', 'select', 'start'], null);
  await touch.upAll();
  await expectRom(page, [], null, '離す');
  return `ROM [${got}]`;
});

await check('キーボードと競合しない: →キー押下中にパッドの右を押して離しても right は維持、キーを離すと解除。フォーカスも奪わない', async () => {
  await page.locator('#screen').focus();
  const bx = await boxes(page);
  await page.keyboard.down('ArrowRight');
  await expectRom(page, ['right'], null, 'キー');
  const p = dpadPoint(bx.dpad, 0.7, 0);
  await touch.down(1, p.x, p.y);
  await touch.up(1);
  await expectRom(page, ['right'], null, 'パッドを離した後もキーで維持');
  await page.keyboard.up('ArrowRight');
  await expectRom(page, [], null, 'キーを離す');
  // パッドの右を押したまま →キーを押して離しても、パッドで維持
  await touch.down(1, p.x, p.y);
  await page.keyboard.press('ArrowRight');
  await expectRom(page, ['right'], null, 'キーを離した後もパッドで維持');
  await touch.up(1);
  await expectRom(page, [], null, '全部離す');
  const active = await vp(() => document.activeElement.id);
  await page.keyboard.down('KeyX');
  await expectRom(page, ['a'], null, 'タッチ後のキーボードX');
  await page.keyboard.up('KeyX');
  assert(active === 'screen', `フォーカス ${active}`);
  return `キー+パッド重複で解除されない、タッチ後もフォーカス=#${active}、X キーで a`;
});

await check('ゲームパッドと競合しない: パッドの A を押したまま（Gamepad APIの）A を離しても維持', async () => {
  // Gamepad API をスタブ（ヘッドレスに実機は無いため）
  await vp(() => {
    const pad = { index: 0, id: 'Test Gamepad (STANDARD)', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    window.__pad = pad;
    navigator.getGamepads = () => [pad, null, null, null];
    window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: pad }));
  });
  const setPad = (i, on) => vp(([i, on]) => (window.__pad.buttons[i] = { pressed: on, value: on ? 1 : 0 }), [i, on]);
  await setPad(1, true); // 右ボタン = A
  await expectRom(page, ['a'], null, 'ゲームパッドA');
  const bx = await boxes(page);
  await touch.down(1, center(bx.a).x, center(bx.a).y);
  await setPad(1, false);
  await expectRom(page, ['a'], null, 'ゲームパッドを離してもパッドで維持');
  await touch.up(1);
  await expectRom(page, [], null, '全部離す');
  // 左スティック斜め + パッドの B
  await vp(() => (window.__pad.axes = [-0.9, 0.9, 0, 0]));
  await touch.down(1, center(bx.b).x, center(bx.b).y);
  const got = await expectRom(page, ['left', 'down', 'b'], null, 'スティック+B');
  await touch.up(1);
  await vp(() => (window.__pad.axes = [0, 0, 0, 0]));
  await expectRom(page, [], null, 'スティック戻し');
  const status = await page.textContent('#padStatus');
  return `A 重複OK、左スティック斜め+パッドB → [${got}]、表示「${status}」`;
});

await check('設定: 十字キーを右へ・サイズ140%・不透明度30%・画面の下に配置 → 反映され、リロード後も保持', async () => {
  const w0 = (await boxes(page)).dpad.width;
  await page.selectOption('#vpadSettings [data-k="side"]', 'right');
  await page.locator('#vpadSettings [data-k="size"]').fill('140');
  await page.locator('#vpadSettings [data-k="opacity"]').fill('30');
  await page.selectOption('#vpadSettings [data-k="place"]', 'below');
  await page.waitForTimeout(200);
  const check1 = async () => {
    const bx = await boxes(page);
    const cv = await page.locator('#screen').boundingBox();
    const op = await vp(() => getComputedStyle(document.querySelector('.vpad [data-btn="a"]')).opacity);
    return { bx, cv, op: Number(op) };
  };
  const s1 = await check1();
  assert(s1.bx.dpad.x > s1.bx.a.x, `十字キーが右にない dpad.x=${s1.bx.dpad.x} a.x=${s1.bx.a.x}`);
  assert(Math.abs(s1.bx.dpad.width - w0 * 1.4) < 2, `サイズ ${w0}→${s1.bx.dpad.width}`);
  assert(Math.abs(s1.op - 0.3) < 0.01, `不透明度 ${s1.op}`);
  assert(s1.bx.l.y >= s1.cv.y + s1.cv.height - 1, `画面の下にない pad.top=${s1.bx.l.y} screen.bottom=${s1.cv.y + s1.cv.height}`);
  // 画面の下の配置でも同時押しが届く
  const p = dpadPoint(s1.bx.dpad, -0.55, -0.55);
  await touch.down(1, p.x, p.y);
  await touch.down(2, center(s1.bx.a).x, center(s1.bx.a).y);
  await expectRom(page, ['left', 'up', 'a'], null, '画面の下');
  await page.screenshot({ path: path.join(outDir, '23-vpad-below-right.png'), fullPage: true });
  await touch.upAll();
  await page.reload();
  await waitRom(page);
  const saved = await vp(() => ({ s: window.webgba.vpad.settings, ui: [...document.querySelectorAll('#vpadSettings [data-k]')].map((c) => c.value), ls: localStorage.getItem('webgba:vpad') }));
  assert(saved.s.side === 'right' && saved.s.size === 140 && saved.s.opacity === 30 && saved.s.place === 'below', `保存 ${JSON.stringify(saved)}`);
  return `十字キー右・幅 ${w0}→${s1.bx.dpad.width.toFixed(0)}px・opacity ${s1.op}・画面の下; リロード後 ${saved.ls}`;
});

await check('設定: 非表示にするとパッドが消え、押下中の入力も解除される', async () => {
  // 「常時表示」で押したまま「非表示」へ
  await page.selectOption('#vpadSettings [data-k="mode"]', 'on');
  const bx = await boxes(page);
  await touch.down(1, center(bx.a).x, center(bx.a).y);
  await expectRom(page, ['a'], null, '押下');
  await page.selectOption('#vpadSettings [data-k="mode"]', 'off');
  await expectRom(page, [], null, '非表示で解除');
  const hidden = await vp(() => document.querySelector('.vpad').hidden && document.getElementById('vpadBelow').hidden);
  await touch.upAll();
  assert(hidden, '非表示にならない');
  // 後片付け: 既定に戻す
  await vp(() => window.webgba.vpad.set({ mode: 'auto', side: 'left', place: 'auto', size: 100, opacity: 55 }));
  return '非表示 → パッドと下の枠が hidden、A の押下が解除';
});
await page.close();

await check('タッチ端末（isMobile）: 自動で最初から表示され、縦画面で操作できる', async () => {
  const mctx = await browser.newContext({ viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const p = watch(await mctx.newPage(), 'mobile');
  await p.goto(base + ROM);
  await waitRom(p);
  const st = await p.evaluate(() => ({ coarse: matchMedia('(pointer: coarse)').matches, visible: window.webgba.vpad.visible(), mode: window.webgba.vpad.settings.mode, place: window.webgba.vpad.placement() }));
  assert(st.coarse && st.visible && st.mode === 'auto' && st.place === 'below', JSON.stringify(st));
  const t = touchDevice(p);
  const bx = await boxes(p);
  // 縦画面の「画面の下」配置でボタン同士が重ならない
  const list = Object.entries(bx);
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const [na, a] = list[i];
    const [nb, b] = list[j];
    const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    assert(!overlap, `${na} と ${nb} が重なっている`);
  }
  const cv = await p.locator('#screen').boundingBox();
  assert(list.every(([, b]) => b.y >= cv.y + cv.height - 1), 'パッドが画面に重なっている');
  const d = dpadPoint(bx.dpad, 0.55, 0.55);
  await t.down(1, d.x, d.y);
  await t.down(2, center(bx.b).x, center(bx.b).y);
  await t.down(3, center(bx.a).x, center(bx.a).y);
  const got = await expectRom(p, ['right', 'down', 'a', 'b'], null, 'モバイル');
  await p.screenshot({ path: path.join(outDir, '24-vpad-mobile.png') });
  await t.upAll();
  await expectRom(p, [], null, '離す');
  await mctx.close();
  return `pointer:coarse=true で自動表示・縦長で自動的に画面の下（ボタン7個の重なりなし）、3本指（右下+B+A）→ [${got}]`;
});

await check('埋め込み（iframe内）: vpad=on でパッドが出て、マルチタッチ・斜めが ROM に届く。🎮 で設定を開ける', async () => {
  const ectx = await browser.newContext({ viewport: { width: 900, height: 700 }, hasTouch: true });
  const host = watch(await ectx.newPage(), 'embed-host');
  await host.goto(base + 'licenses.html'); // 同一オリジンのページに WebGBA.embed で埋め込む
  await host.evaluate(async () => {
    document.body.innerHTML = '<div id="t"></div>';
    await new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'webgba-embed.js';
      s.onload = res;
      s.onerror = rej;
      document.head.appendChild(s);
    });
    window.p = window.WebGBA.embed('#t', { rom: 'roms/input-test.gba', scale: 3, autoplay: true, vpad: 'on', vpadOpacity: 70 });
  });
  const frame = await (await host.locator('#t iframe').elementHandle()).contentFrame();
  await frame.waitForFunction(() => window.webgba?.player?.frames > 20, null, { timeout: 30000 });
  const fl = host.frameLocator('#t iframe');
  const st = await frame.evaluate(() => ({ visible: window.webgba.vpad.visible(), forced: window.webgba.vpad.forced, opacity: window.webgba.vpad.settings.opacity }));
  assert(st.visible && st.opacity === 70, `埋め込みの設定 ${JSON.stringify(st)}`);
  const t = touchDevice(host);
  const bx = await boxes(fl);
  const d = dpadPoint(bx.dpad, 0.55, -0.55);
  await t.down(1, d.x, d.y);
  await t.down(2, center(bx.a).x, center(bx.a).y);
  const got = await expectRom(frame, ['right', 'up', 'a'], fl, 'iframe');
  await host.screenshot({ path: path.join(outDir, '25-vpad-embed.png') });
  await t.upAll();
  await expectRom(frame, [], fl, '離す');
  // JS API からも取得・変更できる
  const api = await host.evaluate(() => window.p.call('setVirtualPad', { side: 'right' }));
  await fl.locator('#btnPad').click();
  const panelOpen = await frame.evaluate(() => !document.getElementById('vpadPanel').hidden && document.querySelector('#vpadPanel [data-k="side"]').value);
  await ectx.close();
  assert(api.side === 'right' && panelOpen === 'right', `API ${JSON.stringify(api)} panel ${panelOpen}`);
  return `iframe 内で [${got}]、setVirtualPad({side:'right'}) → ${api.side}、🎮 パネル表示`;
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
record('コンソールエラー 0件', errors.length === 0, `error/pageerror=${errors.length}, warning=${warnings.length}`);
fs.writeFileSync(path.join(outDir, 'vpad-report.json'), JSON.stringify({
  date: new Date().toISOString(),
  env: { browser: `chromium ${browser.version?.() ?? ''}`.trim(), headless: true, platform: process.platform, node: process.version, touch: 'CDP Input.dispatchTouchEvent' },
  results, console: { errors, warningKinds: warnKinds },
}, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? `, ${failed.length} failed` : ''}`);
console.log('warning 種別:', warnKinds);
if (errors.length) console.log('errors:', errors);
process.exit(failed.length ? 1 : 0);
