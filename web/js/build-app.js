// ブラウザ内ビルドページ
import { WebGBAPlayer } from './player.js';
import { attachInput } from './input.js';
import { attachScaler } from './screen.js';
import { attachDebug } from './debug.js';
import { storage } from './storage.js';

const $ = (id) => document.getElementById(id);
const SRC_KEY = 'webgba:build:src';
const status = (m, err = false) => {
  $('status').textContent = m;
  $('status').classList.toggle('error', err);
};

const player = new WebGBAPlayer({ canvas: $('screen') });
attachScaler($('screen'), $('screenBox'), () => 'auto');
attachInput(window, player);
const debug = attachDebug($('debug'), player);
debug.set(true);

const worker = new Worker(new URL('./build/worker.js', import.meta.url), { type: 'module' });
let seq = 0;
const pending = new Map();
worker.onmessage = (e) => {
  const { id, type } = e.data;
  const p = pending.get(id);
  if (!p) return;
  if (type === 'progress') status(e.data.message);
  else {
    pending.delete(id);
    if (type === 'done') p.resolve(e.data.result);
    else p.reject(new Error(e.data.error));
  }
};
const call = (msg) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  worker.postMessage({ id, ...msg });
});

let sample = '';
let lastRom = null;
const results = []; // テスト・計測用
window.webgbaBuild = { player, results, build: () => build() };

async function build() {
  $('btnBuild').disabled = true;
  storage.setItem(SRC_KEY, $('src').value);
  const t0 = performance.now();
  try {
    const r = await call({ cmd: 'build', source: $('src').value, opt: $('opt').value });
    const wall = Math.round(performance.now() - t0);
    $('log').textContent = r.log + `\n[timings ms] ${JSON.stringify(r.timings)} / 壁時計 ${wall}ms`;
    results.push({ ok: r.ok, wall, timings: r.timings, size: r.rom?.length ?? 0 });
    if (!r.ok) {
      status(`ビルド失敗（${r.stage}）。ログを確認してください`, true);
      return;
    }
    lastRom = r.rom;
    $('btnDownload').disabled = false;
    await player.loadRomBytes('webgba-c-build.gba', r.rom);
    $('screenMsg').hidden = true;
    $('screen').focus({ preventScroll: true });
    status(`ビルド成功: ${r.rom.length} bytes、${wall}ms（cc1 ${r.timings.cc1}ms）。実行中`);
  } catch (e) {
    $('log').textContent = String(e.message || e);
    results.push({ ok: false, error: String(e.message || e) });
    status(String(e.message || e), true);
  } finally {
    $('btnBuild').disabled = false;
  }
}

$('btnBuild').addEventListener('click', () => {
  player.resumeAudio();
  build();
});
$('btnDownload').addEventListener('click', () => {
  if (!lastRom) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lastRom]));
  a.download = 'webgba-c-build.gba';
  a.click();
});
$('btnResetSrc').addEventListener('click', () => {
  $('src').value = sample;
  storage.removeItem(SRC_KEY);
});
$('src').addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    const t = e.target;
    t.setRangeText('  ', t.selectionStart, t.selectionEnd, 'end');
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') build();
});

(async () => {
  sample = await (await fetch('devkit/c-min/main.c')).text();
  $('src').value = storage.getItem(SRC_KEY) || sample;
  await player.init();
  const probe = await fetch('vendor/toolchain/cc1-arm.mjs', { method: 'HEAD' });
  if (!probe.ok) {
    status('ツールチェーン未配置です。npm install の後 npm run fetch:toolchain を実行してください（README参照）', true);
    $('btnBuild').disabled = true;
    return;
  }
  status('準備完了。初回ビルドはツールチェーン（約33MB）の取得とコンパイルを含みます');
})();
