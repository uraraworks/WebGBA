// メインページのUI
import { WebGBAPlayer } from './player.js';
import { attachInput, attachGamepad } from './input.js';
import { createVirtualPad, renderVpadSettings } from './vpad.js';
import { attachScaler, toggleFullscreen } from './screen.js';
import { attachDebug } from './debug.js';
import { decodeRomFragment } from './studio/share.js';
import { storage } from './storage.js';

const $ = (id) => document.getElementById(id);
const SAMPLE_ROM = 'roms/webgba-demo.gba';
const PREFS_KEY = 'webgba:prefs';

const canvas = $('screen');
const status = (msg, isError = false) => {
  $('status').textContent = msg;
  $('status').classList.toggle('error', isError);
};

const prefs = Object.assign({ volume: 80, muted: false, scale: 'auto', debug: false },
  JSON.parse(storage.getItem(PREFS_KEY) || '{}'));
const savePrefs = () => storage.setItem(PREFS_KEY, JSON.stringify(prefs));

const player = new WebGBAPlayer({ canvas });
window.webgba = { player }; // デバッグ・テスト用

// ---- 表示 ----
$('scale').value = prefs.scale;
const scaler = attachScaler(canvas, $('screenBox'), () => prefs.scale);
$('scale').addEventListener('change', () => {
  prefs.scale = $('scale').value;
  savePrefs();
  scaler.apply();
});
$('btnFull').addEventListener('click', () => toggleFullscreen($('stage')));

const debug = attachDebug($('debug'), player);
const params = new URLSearchParams(location.search);
$('chkDebug').checked = params.has('debug') ? params.get('debug') !== '0' : prefs.debug;
debug.set($('chkDebug').checked);
$('chkDebug').addEventListener('change', () => {
  prefs.debug = $('chkDebug').checked;
  savePrefs();
  debug.set(prefs.debug);
});

// ---- 入力 ----
const input = attachInput(window, player);
const gamepad = attachGamepad(player, input.state);
// バーチャルパッド: 「画面に重ねる」はステージ全体に重ね、「画面の下」は画面の直下に置く
const vpad = createVirtualPad({ overlayHost: $('stage'), belowHost: $('vpadBelow'), state: input.state, player });
renderVpadSettings($('vpadSettings'), vpad);
vpad.onChange(() => scaler.apply());
addEventListener('gamepadconnected', (e) => ($('padStatus').textContent = `ゲームパッド接続: ${e.gamepad?.id ?? ''}`.slice(0, 60)));
addEventListener('gamepaddisconnected', () => ($('padStatus').textContent = ''));
Object.assign(window.webgba, { input, vpad, gamepad });
document.addEventListener('pointerdown', () => player.resumeAudio(), { capture: true });

// ---- 音量 ----
$('volume').value = prefs.volume;
player.setVolume(prefs.volume / 100);
player.setMuted(prefs.muted);
const renderMute = () => {
  $('btnMute').setAttribute('aria-pressed', String(player.muted));
  $('btnMute').textContent = player.muted ? 'ミュート中' : 'ミュート';
};
renderMute();
$('volume').addEventListener('input', () => {
  prefs.volume = Number($('volume').value);
  player.setVolume(prefs.volume / 100);
  savePrefs();
});
$('btnMute').addEventListener('click', () => {
  player.setMuted(!player.muted);
  prefs.muted = player.muted;
  savePrefs();
  renderMute();
});

// ---- ROM読み込み ----
const gameButtons = ['btnPause', 'btnReset', 'btnStateSave', 'btnStateLoad', 'btnSaveExport'];
function onLoaded({ name }) {
  $('screenMsg').hidden = true;
  for (const id of gameButtons) $(id).disabled = false;
  $('saveFile').disabled = false;
  $('lblSaveImport').removeAttribute('aria-disabled');
  $('btnPause').textContent = '一時停止';
  status(`実行中: ${name}`);
  canvas.focus({ preventScroll: true });
}
async function run(task, label) {
  status(`${label}…`);
  try {
    const r = await task();
    onLoaded(r);
  } catch (e) {
    console.error(e);
    status(String(e.message || e), true);
  }
}
const loadFile = (file) => run(() => player.loadRomFile(file), `${file.name} を読み込み中`);
const loadUrl = (url) => run(() => player.loadRomUrl(url), `${url} を取得中`);

$('romFile').addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (f) loadFile(f);
  e.target.value = '';
});
$('btnSample').addEventListener('click', () => {
  player.resumeAudio();
  loadUrl(SAMPLE_ROM);
});

// ドラッグ&ドロップ（ページ全体）
let dragDepth = 0;
document.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragDepth++;
  document.body.classList.add('dragging');
});
document.addEventListener('dragleave', () => {
  if (--dragDepth <= 0) document.body.classList.remove('dragging');
});
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove('dragging');
  const f = e.dataTransfer?.files?.[0];
  if (!f) return;
  if (/\.(sav|srm)$/i.test(f.name) && player.romKey) importSave(f);
  else loadFile(f);
});

// ---- 実行制御 ----
$('btnPause').addEventListener('click', () => {
  if (player.paused) player.resume();
  else player.pause();
});
player.addEventListener('pausechange', () => {
  $('btnPause').textContent = player.paused ? '再開' : '一時停止';
  status(player.paused ? '一時停止中' : `実行中: ${player.romName}`);
});
$('btnReset').addEventListener('click', () => {
  player.reset();
  status(`リセット: ${player.romName}`);
});

// ---- ステート ----
$('btnStateSave').addEventListener('click', () => {
  try {
    const r = player.saveState();
    status(r.persisted ? `ステートを保存しました (${(r.bytes / 1024).toFixed(0)}KB)` : 'ステートを保存しました（容量不足のためこのタブを閉じると消えます）');
  } catch (e) {
    status(e.message, true);
  }
});
$('btnStateLoad').addEventListener('click', () => {
  try {
    status(player.loadState() ? 'ステートを読み込みました' : '保存済みのステートがありません', !player.hasState());
  } catch (e) {
    status(e.message, true);
  }
});

// ---- セーブ書き出し/読み込み ----
$('btnSaveExport').addEventListener('click', () => {
  const data = player.exportSave();
  if (!data) {
    status('このROMにはまだセーブデータがありません', true);
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }));
  a.download = (player.romName || 'game').replace(/\.[^.]+$/, '') + '.sav';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  status(`セーブを書き出しました (${data.length} bytes)`);
});
async function importSave(file) {
  try {
    await player.importSave(new Uint8Array(await file.arrayBuffer()));
    status(`セーブを読み込み、再起動しました: ${file.name}`);
  } catch (e) {
    status(e.message, true);
  }
}
$('saveFile').addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (f) importSave(f);
  e.target.value = '';
});

// ページを離れる前にセーブを確定
addEventListener('pagehide', () => player.romKey && player._persistSaveNow());
document.addEventListener('visibilitychange', () => document.hidden && player.romKey && player._persistSaveNow());

// ---- 起動 ----
player.init().then(() => {
  $('coreVersion').textContent = `(${player.version})`;
  status('ROMを選択してください');
  const rom = params.get('rom');
  const hashRom = decodeRomFragment(location.hash); // スタジオの「プレイヤーで開く」: #rom=<base64url>
  if (hashRom) run(() => player.loadRomBytes('shared.gba', hashRom), 'URL内のROMを読み込み中');
  else if (rom) loadUrl(rom);
}).catch((e) => {
  console.error(e);
  status(`コアの初期化に失敗しました: ${e.message || e}`, true);
});
