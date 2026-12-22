// キーボード / ゲームパッド入力（画面上のバーチャルパッドは vpad.js）。コア(SDL)側のキーボード処理は使わず、ここで押下状態を管理して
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
export class ButtonState {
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
 * ゲームパッド（Gamepad API, standard マッピング）。押下は `pad:<index>:<button>` という入力元で ButtonState に渡す。
 * 配置は任天堂式（右=A、下=B）。左スティックも十字キーとして扱う（しきい値 0.5）。
 * 接続イベント（gamepadconnected）が来てから requestAnimationFrame でポーリングし、全て外れたら止める。
 */
export const GAMEPAD_MAP = { 1: 'a', 0: 'b', 4: 'l', 5: 'r', 6: 'l', 7: 'r', 8: 'select', 9: 'start', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
export function gamepadButtons(gp, threshold = 0.5) {
  const out = new Set();
  if (!gp || !gp.connected) return out;
  gp.buttons.forEach((b, i) => {
    const name = GAMEPAD_MAP[i];
    if (name && (b.pressed || b.value > threshold)) out.add(name);
  });
  const [x = 0, y = 0] = gp.axes || [];
  if (x > threshold) out.add('right');
  if (x < -threshold) out.add('left');
  if (y > threshold) out.add('down');
  if (y < -threshold) out.add('up');
  return out;
}
export function attachGamepad(player, state, { getGamepads = () => navigator.getGamepads?.() || [] } = {}) {
  const held = new Map(); // index -> Set(button)
  let raf = 0;
  const poll = () => {
    raf = 0;
    const pads = [...getGamepads()].filter(Boolean);
    const seen = new Set();
    for (const gp of pads) {
      seen.add(gp.index);
      const now = gamepadButtons(gp);
      const prev = held.get(gp.index) || new Set();
      for (const b of prev) if (!now.has(b)) state.up(b, `pad:${gp.index}:${b}`);
      for (const b of now) if (!prev.has(b)) {
        player.resumeAudio?.();
        state.down(b, `pad:${gp.index}:${b}`);
      }
      held.set(gp.index, now);
    }
    for (const [i, prev] of held) {
      if (seen.has(i)) continue;
      for (const b of prev) state.up(b, `pad:${i}:${b}`);
      held.delete(i);
    }
    if (pads.length) raf = requestAnimationFrame(poll);
  };
  const start = () => raf || (raf = requestAnimationFrame(poll));
  window.addEventListener('gamepadconnected', start);
  window.addEventListener('gamepaddisconnected', start);
  if ([...getGamepads()].some(Boolean)) start();
  return { poll, held, connected: () => held.size };
}
