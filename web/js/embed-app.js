// 埋め込み用プレイヤー (embed.html)
// クエリ: rom=URL(必須) autoplay=1 controls=0 debug=1 volume=0-100 muted=1
//   バーチャルパッド: vpad=auto|on|off（旧 touch=auto|1|0 も可） vpadSide=left|right vpadPlace=overlay|below vpadSize=60-160 vpadOpacity=15-100
// postMessage API: 親から {webgba:'cmd', id, cmd, args:[]} → {webgba:'reply', id, ok, result|error}
//   イベント通知: {webgba:'event', type:'ready'|'romloaded'|'error'|'pausechange', detail}
import { WebGBAPlayer } from './player.js';
import { attachInput, attachGamepad } from './input.js';
import { createVirtualPad, renderVpadSettings, vpadOverridesFromQuery } from './vpad.js';
import { attachScaler, toggleFullscreen } from './screen.js';
import { attachDebug } from './debug.js';
import { decodeRomFragment } from './studio/share.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const flag = (k, d) => (q.has(k) ? !['0', 'false', 'no'].includes(q.get(k)) : d);

const canvas = $('screen');
const player = new WebGBAPlayer({ canvas });
window.webgba = { player };

const emit = (type, detail = {}) => {
  if (parent !== window) parent.postMessage({ webgba: 'event', type, detail }, '*');
};

// 表示
attachScaler(canvas, $('screenBox'), () => 'auto');
$('bar').hidden = !flag('controls', true);
const debug = attachDebug($('debug'), player);
debug.set(flag('debug', false));

// 入力（iframe内にフォーカスがある時だけキーを受ける）
const input = attachInput(document, player);
const gamepad = attachGamepad(player, input.state);
// バーチャルパッド: クエリ（vpad / touch / vpadSide / vpadPlace / vpadSize / vpadOpacity）が保存値より優先。
// 🎮 の設定でユーザーが変えた項目は保存され、その項目のクエリ指定はこのページ表示中は解除される
const vpad = createVirtualPad({
  overlayHost: $('screenBox'), belowHost: $('vpadBelow'), state: input.state, player, overrides: vpadOverridesFromQuery(q),
});
renderVpadSettings($('vpadPanel'), vpad);
$('btnPad').addEventListener('click', () => {
  $('vpadPanel').hidden = !$('vpadPanel').hidden;
  $('btnPad').setAttribute('aria-expanded', String(!$('vpadPanel').hidden));
});
Object.assign(window.webgba, { input, vpad, gamepad });

// 音量
const vol = q.has('volume') ? Number(q.get('volume')) : 80;
$('volume').value = vol;
player.setVolume(vol / 100);
player.setMuted(flag('muted', false));
const renderMute = () => ($('btnMute').textContent = player.muted ? '🔇' : '🔊');
renderMute();
$('volume').addEventListener('input', () => player.setVolume($('volume').value / 100));
$('btnMute').addEventListener('click', () => {
  player.setMuted(!player.muted);
  renderMute();
});
$('btnPause').addEventListener('click', () => (player.paused ? player.resume() : player.pause()));
player.addEventListener('pausechange', () => {
  $('btnPause').textContent = player.paused ? '▶' : '⏸';
  emit('pausechange', { paused: player.paused });
});
$('btnFull').addEventListener('click', () => toggleFullscreen($('wrap')));
document.addEventListener('pointerdown', () => player.resumeAudio(), { capture: true });

// 起動
const cover = $('cover');
function showError(msg) {
  cover.hidden = false;
  cover.classList.add('error');
  cover.disabled = true;
  cover.innerHTML = '';
  cover.textContent = msg;
  emit('error', { message: msg });
}
async function start(url) {
  cover.hidden = true;
  try {
    const r = url instanceof Uint8Array ? await player.loadRomBytes('shared.gba', url) : await player.loadRomUrl(url);
    canvas.focus({ preventScroll: true });
    emit('romloaded', r);
    return r;
  } catch (e) {
    showError(String(e.message || e));
    throw e;
  }
}

// ROM は ?rom=URL か、スタジオが生成する #rom=<base64url>（URL内にROMを含む）
const romUrl = decodeRomFragment(location.hash) || q.get('rom');
const ready = player.init().then(() => emit('ready', { version: player.version }));
ready.catch((e) => showError(`コアの初期化に失敗しました: ${e.message || e}`));

if (!romUrl) {
  ready.then(() => {
    cover.hidden = false;
    cover.disabled = true;
    $('coverText').textContent = 'ROMが指定されていません（?rom=URL）';
  });
} else if (flag('autoplay', false)) {
  ready.then(() => start(romUrl)).catch(() => {});
} else {
  cover.hidden = false;
  cover.addEventListener('click', () => {
    player.resumeAudio();
    ready.then(() => start(romUrl)).catch(() => {});
  }, { once: true });
}

// postMessage API
const commands = {
  loadRom: (url) => start(url),
  pause: () => player.pause(),
  resume: () => player.resume(),
  reset: () => player.reset(),
  setVolume: (v) => player.setVolume(v),
  setMuted: (m) => {
    player.setMuted(m);
    renderMute();
  },
  saveState: () => player.saveState(),
  loadState: () => player.loadState(),
  press: (b) => player.press(b),
  release: (b) => player.release(b),
  getStatus: () => ({ ...player.stats(), version: player.version, romKey: player.romKey }),
  setVirtualPad: (settings) => {
    vpad.set(settings || {});
    return vpad.settings;
  },
  getVirtualPad: () => ({ settings: vpad.settings, visible: vpad.visible(), pressed: vpad.pressed() }),
};
addEventListener('message', async (e) => {
  const m = e.data;
  if (!m || m.webgba !== 'cmd' || !e.source) return;
  const reply = (body) => e.source.postMessage({ webgba: 'reply', id: m.id, ...body }, e.origin === 'null' ? '*' : e.origin);
  const fn = commands[m.cmd];
  if (!fn) return reply({ ok: false, error: `unknown command: ${m.cmd}` });
  try {
    await ready;
    reply({ ok: true, result: await fn(...(m.args || [])) });
  } catch (err) {
    reply({ ok: false, error: String(err.message || err) });
  }
});
addEventListener('pagehide', () => player.romKey && player._persistSaveNow());
