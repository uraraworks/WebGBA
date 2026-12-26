// バーチャルパッド（v0.3）: 十字キー / A・B / L・R / START・SELECT の画面上ボタン。
// - Pointer Events でマルチタッチ（指ごとに pointerId を追跡）。十字キーは 8 方向のスライド入力、
//   ボタン間も指を滑らせると押し替わる。
// - 押下は input.js の ButtonState に `vpad:<pointerId>` という入力元で渡すので、キーボード・ゲームパッドと
//   同じボタンを同時に押しても、全部離すまで押下が保たれる（競合しない）。
// - 設定（表示: 自動/常時/非表示、十字キーの左右、配置: 画面に重ねる/画面の下、サイズ、不透明度）は localStorage に保存。
import { storage as defaultStorage } from './storage.js';

export const VPAD_KEY = 'webgba:vpad';
export const VPAD_DEFAULTS = Object.freeze({ mode: 'auto', side: 'left', place: 'auto', size: 100, opacity: 55 });
const LIMITS = { size: [60, 160], opacity: [15, 100] };
const ENUMS = { mode: ['auto', 'on', 'off'], side: ['left', 'right'], place: ['auto', 'overlay', 'below'] };

/** place=auto の実際の配置: 縦長の画面では「画面の下」、横長では「画面に重ねる」 */
export const resolvePlace = (place, w = globalThis.innerWidth, h = globalThis.innerHeight) => (place === 'auto' ? (h > w ? 'below' : 'overlay') : place);

/** 値を検証して正規化（不正な値は既定値） */
export function normalizeVpadSettings(s = {}) {
  const out = { ...VPAD_DEFAULTS };
  for (const [k, list] of Object.entries(ENUMS)) if (list.includes(s[k])) out[k] = s[k];
  for (const [k, [lo, hi]] of Object.entries(LIMITS)) {
    const v = s[k];
    const n = Number(v);
    if ((typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(n)) out[k] = Math.round(Math.min(hi, Math.max(lo, n)));
  }
  return out;
}

export function loadVpadSettings(storage = defaultStorage) {
  try {
    return normalizeVpadSettings(JSON.parse(storage?.getItem(VPAD_KEY) || '{}'));
  } catch {
    return { ...VPAD_DEFAULTS };
  }
}
export function saveVpadSettings(s, storage = defaultStorage) {
  try {
    storage?.setItem(VPAD_KEY, JSON.stringify(normalizeVpadSettings(s)));
  } catch {
    /* 容量超過・無効化時は保存しない */
  }
}

/**
 * URL クエリからの上書き（埋め込み用）。旧 v0.1 の touch=auto|1|0 も受け付ける。
 * vpad=auto|on|off|1|0, vpadSide=left|right, vpadPlace=auto|overlay|below, vpadSize=60-160, vpadOpacity=15-100
 */
export function vpadOverridesFromQuery(q) {
  const o = {};
  const m = q.get('vpad') ?? q.get('touch');
  if (m !== null) o.mode = m === 'auto' ? 'auto' : ['0', 'off', 'false', 'no'].includes(m) ? 'off' : 'on';
  if (q.has('vpadSide')) o.side = q.get('vpadSide');
  if (q.has('vpadPlace')) o.place = q.get('vpadPlace');
  if (q.has('vpadSize')) o.size = q.get('vpadSize');
  if (q.has('vpadOpacity')) o.opacity = q.get('vpadOpacity');
  const n = normalizeVpadSettings(o);
  return Object.fromEntries(Object.keys(o).map((k) => [k, n[k]]));
}

/**
 * 十字キー中心からの相対位置 → 押す方向の集合（8方向、各45°。中心付近は不感帯）
 * @param {number} dx -1..1（右が正） @param {number} dy -1..1（下が正）
 */
export function dpadDirections(dx, dy, dead = 0.22) {
  if (Math.hypot(dx, dy) < dead) return [];
  const sector = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8; // 0=右,1=右下,2=下,...
  return [['right'], ['right', 'down'], ['down'], ['left', 'down'], ['left'], ['left', 'up'], ['up'], ['right', 'up']][sector];
}

/** 自動表示の判定: 主ポインタが粗い（タッチ）端末 */
export const isCoarsePointer = () => !!globalThis.matchMedia?.('(pointer: coarse)').matches;

const HTML = `
  <div class="vp-ctl vp-btn vp-l" data-btn="l" role="button" aria-label="L">L</div>
  <div class="vp-ctl vp-btn vp-r" data-btn="r" role="button" aria-label="R">R</div>
  <div class="vp-ctl vp-dpad" data-dpad role="group" aria-label="十字キー">
    <span class="arm u" data-dir="up"></span><span class="arm d" data-dir="down"></span>
    <span class="arm l" data-dir="left"></span><span class="arm r" data-dir="right"></span><span class="hub"></span>
  </div>
  <div class="vp-ab">
    <div class="vp-ctl vp-btn vp-b" data-btn="b" role="button" aria-label="B">B</div>
    <div class="vp-ctl vp-btn vp-a" data-btn="a" role="button" aria-label="A">A</div>
  </div>
  <div class="vp-sys">
    <div class="vp-ctl vp-btn vp-select" data-btn="select" role="button" aria-label="SELECT">SELECT</div>
    <div class="vp-ctl vp-btn vp-start" data-btn="start" role="button" aria-label="START">START</div>
  </div>`;

/**
 * @param {object} o
 * @param {HTMLElement} o.overlayHost 「画面に重ねる」時に重ねる要素（position: relative にする）
 * @param {HTMLElement} o.belowHost 「画面の下」時に入れる要素
 * @param {{down(b,src):void, up(b,src):void, releaseAll(prefix?):void}} o.state input.js の ButtonState
 * @param {object} [o.player] resumeAudio 用
 * @param {object} [o.settings] 初期設定（省略時は localStorage）
 * @param {object} [o.overrides] 保存値より優先する設定（埋め込みのクエリ等。ユーザーが変えると解除）
 * @param {boolean} [o.persist=true]
 */
export function createVirtualPad({ overlayHost, belowHost, state, player = null, settings = null, overrides = {}, persist = true }) {
  let saved = normalizeVpadSettings(settings || loadVpadSettings());
  let forced = { ...overrides };
  let cur = normalizeVpadSettings({ ...saved, ...forced });
  let touchSeen = false;
  const el = document.createElement('div');
  el.className = 'vpad';
  el.innerHTML = HTML;
  el.setAttribute('aria-label', 'バーチャルパッド');
  const dpad = el.querySelector('[data-dpad]');
  const ptrs = new Map(); // pointerId -> { kind: 'dpad'|'btn', buttons: string[] }
  const listeners = new Set();
  overlayHost.classList.add('vpad-host');

  // ---- 押下状態 ----
  const src = (id) => `vpad:${id}`;
  function setPointer(id, kind, buttons) {
    const prev = ptrs.get(id)?.buttons || [];
    for (const b of prev) if (!buttons.includes(b)) state.up(b, src(id));
    for (const b of buttons) if (!prev.includes(b)) state.down(b, src(id));
    if (kind) ptrs.set(id, { kind, buttons });
    else ptrs.delete(id);
    render();
  }
  function pressed() {
    const s = new Set();
    for (const p of ptrs.values()) for (const b of p.buttons) s.add(b);
    return s;
  }
  function render() {
    const s = pressed();
    el.querySelectorAll('[data-btn]').forEach((b) => {
      const on = s.has(b.dataset.btn);
      b.classList.toggle('pressed', on);
      b.setAttribute('aria-pressed', String(on));
    });
    dpad.querySelectorAll('[data-dir]').forEach((a) => a.classList.toggle('on', s.has(a.dataset.dir)));
    dpad.classList.toggle('pressed', ['up', 'down', 'left', 'right'].some((d) => s.has(d)));
  }
  function releaseAll() {
    for (const id of [...ptrs.keys()]) setPointer(id, null, []);
    state.releaseAll('vpad:');
  }

  // ---- 当たり判定 ----
  function dpadAt(x, y) {
    const r = dpad.getBoundingClientRect();
    return dpadDirections((x - (r.left + r.width / 2)) / (r.width / 2), (y - (r.top + r.height / 2)) / (r.height / 2));
  }
  function buttonAt(x, y) {
    const hit = document.elementFromPoint(x, y)?.closest?.('[data-btn]');
    return hit && el.contains(hit) ? [hit.dataset.btn] : [];
  }

  el.addEventListener('pointerdown', (e) => {
    const ctl = e.target.closest('[data-btn],[data-dpad]');
    if (!ctl || !el.contains(ctl)) return;
    e.preventDefault(); // フォーカス移動・テキスト選択・ダブルタップズームを防ぐ
    player?.resumeAudio?.();
    try {
      el.setPointerCapture(e.pointerId); // 指がボタン外へ出ても追跡（スライド入力）
    } catch {
      /* 合成イベント等で capture できない場合も動作は継続 */
    }
    if (ctl.hasAttribute('data-dpad')) setPointer(e.pointerId, 'dpad', dpadAt(e.clientX, e.clientY));
    else setPointer(e.pointerId, 'btn', [ctl.dataset.btn]);
  });
  el.addEventListener('pointermove', (e) => {
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    const next = p.kind === 'dpad' ? dpadAt(e.clientX, e.clientY) : buttonAt(e.clientX, e.clientY);
    if (next.join() !== p.buttons.join()) setPointer(e.pointerId, p.kind, next);
  });
  const end = (e) => ptrs.has(e.pointerId) && setPointer(e.pointerId, null, []);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('lostpointercapture', end);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  const onBlur = () => releaseAll();
  window.addEventListener('blur', onBlur);
  const onVis = () => document.hidden && releaseAll();
  document.addEventListener('visibilitychange', onVis);
  // 自動モード: タッチ操作を一度でも検出したら表示（タッチ対応ノートPC等）
  const onAnyPointer = (e) => {
    if (e.pointerType === 'touch' && !touchSeen) {
      touchSeen = true;
      apply();
    }
  };
  document.addEventListener('pointerdown', onAnyPointer, { capture: true });
  // 配置「自動」は画面の向きで変わる
  let lastPlace = null;
  const onResize = () => {
    const p = resolvePlace(cur.place);
    if (p !== lastPlace) apply();
  };
  window.addEventListener('resize', onResize);

  // ---- 表示・配置 ----
  function visible() {
    return cur.mode === 'on' || (cur.mode === 'auto' && (isCoarsePointer() || touchSeen));
  }
  function apply() {
    const vis = visible();
    const place = resolvePlace(cur.place);
    const host = place === 'below' ? belowHost : overlayHost;
    if (el.parentElement !== host) {
      releaseAll(); // 要素を付け替えると pointer capture が切れるため
      host.appendChild(el);
    }
    el.hidden = !vis;
    el.dataset.place = place;
    lastPlace = place;
    el.classList.toggle('vp-overlay', place === 'overlay');
    el.classList.toggle('vp-below', place === 'below');
    el.classList.toggle('vp-swap', cur.side === 'right');
    el.style.setProperty('--vp-scale', String(cur.size / 100));
    el.style.setProperty('--vp-alpha', String(cur.opacity / 100));
    belowHost.hidden = !(vis && place === 'below');
    if (!vis) releaseAll();
    for (const fn of listeners) fn(api);
  }

  const api = {
    el,
    get settings() {
      return { ...cur };
    },
    get forced() {
      return { ...forced };
    },
    /** 設定変更（保存する）。変更したキーはクエリ由来の上書きを解除する */
    set(partial) {
      saved = normalizeVpadSettings({ ...saved, ...cur, ...partial });
      for (const k of Object.keys(partial)) delete forced[k];
      cur = normalizeVpadSettings({ ...saved, ...forced });
      if (persist) saveVpadSettings(saved);
      apply();
    },
    visible,
    /** 実際の配置（place=auto を解決したもの） */
    placement: () => resolvePlace(cur.place),
    pressed: () => [...pressed()],
    releaseAll,
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    destroy() {
      releaseAll();
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('pointerdown', onAnyPointer, { capture: true });
      window.removeEventListener('resize', onResize);
      el.remove();
    },
  };
  apply();
  return api;
}

/**
 * 設定フォーム（index のパネル / embed の ⚙ ポップアップ共用）
 * @param {HTMLElement} container
 * @param {ReturnType<typeof createVirtualPad>} pad
 */
export function renderVpadSettings(container, pad) {
  container.classList.add('vpad-settings');
  container.innerHTML = `
    <label>パッド表示 <select data-k="mode"><option value="auto">自動（タッチ端末）</option><option value="on">常時表示</option><option value="off">非表示</option></select></label>
    <label>十字キー <select data-k="side"><option value="left">左</option><option value="right">右</option></select></label>
    <label>配置 <select data-k="place"><option value="auto">自動（縦長は画面の下）</option><option value="overlay">画面に重ねる</option><option value="below">画面の下</option></select></label>
    <label>サイズ <input type="range" data-k="size" min="${LIMITS.size[0]}" max="${LIMITS.size[1]}" step="5"><output data-o="size"></output></label>
    <label>不透明度 <input type="range" data-k="opacity" min="${LIMITS.opacity[0]}" max="${LIMITS.opacity[1]}" step="5"><output data-o="opacity"></output></label>`;
  const sync = () => {
    const s = pad.settings;
    container.querySelectorAll('[data-k]').forEach((c) => (c.value = String(s[c.dataset.k])));
    container.querySelector('[data-o="size"]').textContent = `${s.size}%`;
    container.querySelector('[data-o="opacity"]').textContent = `${s.opacity}%`;
  };
  container.querySelectorAll('[data-k]').forEach((c) => {
    c.addEventListener(c.type === 'range' ? 'input' : 'change', () => pad.set({ [c.dataset.k]: c.type === 'range' ? Number(c.value) : c.value }));
  });
  pad.onChange(sync);
  sync();
}
