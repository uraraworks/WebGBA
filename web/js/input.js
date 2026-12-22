// キーボード / タッチ入力。コア(SDL)側のキーボード処理は使わず、ここで押下状態を管理して
// player.press/release に渡す（埋め込み時にフォーカス範囲を制御しやすくするため）。

export const DEFAULT_KEYMAP = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  KeyX: 'a',
  KeyZ: 'b',
  KeyA: 'l',
  KeyS: 'r',
  Enter: 'start',
  ShiftLeft: 'select',
  ShiftRight: 'select',
  Backspace: 'select',
};

/** 同じGBAボタンに複数キーが割り当たっていても、全て離されるまで押下を維持する */
class ButtonState {
  constructor(player) {
    this.player = player;
    this.sources = new Map(); // button -> Set(sourceId)
  }
  down(button, src) {
    let s = this.sources.get(button);
    if (!s) this.sources.set(button, (s = new Set()));
    if (s.size === 0) this.player.press(button);
    s.add(src);
  }
  up(button, src) {
    const s = this.sources.get(button);
    if (!s || !s.has(src)) return;
    s.delete(src);
    if (s.size === 0) this.player.release(button);
  }
  releaseAll(prefix = '') {
    for (const [button, s] of this.sources) {
      for (const src of [...s]) if (String(src).startsWith(prefix)) this.up(button, src);
    }
  }
}

/**
 * @param {EventTarget} target キーを受ける要素（window や埋め込み時は document）
 * @param {object} player WebGBAPlayer
 * @param {object} [opt]
 * @param {Record<string,string>} [opt.keymap]
 * @param {(e:KeyboardEvent)=>boolean} [opt.enabled] falseを返すとそのキーは無視
 */
export function attachInput(target, player, { keymap = DEFAULT_KEYMAP, enabled = () => true } = {}) {
  const state = new ButtonState(player);
  const isTyping = (e) => {
    const t = e.target;
    return t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) && t.type !== 'range' && t.type !== 'checkbox';
  };
  const onDown = (e) => {
    const b = keymap[e.code];
    if (!b || isTyping(e) || !enabled(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    player.resumeAudio?.();
    if (!e.repeat) state.down(b, `key:${e.code}`);
  };
  const onUp = (e) => {
    const b = keymap[e.code];
    if (!b) return;
    state.up(b, `key:${e.code}`);
  };
  const onBlur = () => state.releaseAll('key:');
  target.addEventListener('keydown', onDown);
  target.addEventListener('keyup', onUp);
  window.addEventListener('blur', onBlur);
  return {
    state,
    detach() {
      target.removeEventListener('keydown', onDown);
      target.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
      state.releaseAll();
    },
  };
}

/**
 * タッチボタン。root 内の [data-btn] 要素がボタン、[data-dpad] 要素は十字キー（中心からの方向で判定、斜め可）。
 * マルチタッチ対応。pointer capture で指が外れても離すまで維持する。
 */
export function attachTouch(root, player, state) {
  const pointers = new Map(); // pointerId -> {buttons:Set}
  const set = (id, buttons) => {
    const prev = pointers.get(id) || new Set();
    for (const b of prev) if (!buttons.has(b)) state.up(b, `touch:${id}`);
    for (const b of buttons) if (!prev.has(b)) state.down(b, `touch:${id}`);
    pointers.set(id, buttons);
    root.querySelectorAll('[data-btn]').forEach((el) => {
      const on = [...pointers.values()].some((s) => s.has(el.dataset.btn));
      el.classList.toggle('pressed', on);
    });
  };
  const resolve = (e) => {
    const el = e.target.closest('[data-btn],[data-dpad]');
    if (!el || !root.contains(el)) return new Set();
    if (el.dataset.btn) return new Set([el.dataset.btn]);
    const r = el.getBoundingClientRect();
    const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    const dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const s = new Set();
    const dead = 0.3;
    if (dx > dead) s.add('right');
    if (dx < -dead) s.add('left');
    if (dy > dead) s.add('down');
    if (dy < -dead) s.add('up');
    return s;
  };
  const dpadOf = new Map(); // pointerId -> 十字キー要素（スライド操作用）
  root.addEventListener('pointerdown', (e) => {
    const s = resolve(e);
    if (!s.size) return;
    e.preventDefault();
    player.resumeAudio?.();
    e.target.setPointerCapture?.(e.pointerId);
    const dpad = e.target.closest('[data-dpad]');
    if (dpad) dpadOf.set(e.pointerId, dpad);
    set(e.pointerId, s);
  });
  root.addEventListener('pointermove', (e) => {
    const dpad = dpadOf.get(e.pointerId);
    if (!dpad || !pointers.has(e.pointerId)) return;
    set(e.pointerId, resolve({ target: dpad, clientX: e.clientX, clientY: e.clientY }));
  });
  const end = (e) => {
    dpadOf.delete(e.pointerId);
    if (!pointers.has(e.pointerId)) return;
    set(e.pointerId, new Set());
    pointers.delete(e.pointerId);
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
  root.addEventListener('contextmenu', (e) => e.preventDefault());
}

/** タッチボタンのHTML（index/embed共用） */
export function touchControlsHTML() {
  return `
  <div class="tc-shoulder"><button type="button" data-btn="l">L</button><button type="button" data-btn="r">R</button></div>
  <div class="tc-main">
    <div class="tc-dpad" data-dpad aria-label="十字キー"><span class="u"></span><span class="d"></span><span class="l"></span><span class="r"></span></div>
    <div class="tc-ab"><button type="button" data-btn="b" class="b">B</button><button type="button" data-btn="a" class="a">A</button></div>
  </div>
  <div class="tc-sys"><button type="button" data-btn="select">SELECT</button><button type="button" data-btn="start">START</button></div>`;
}
