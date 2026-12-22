// バーチャルパッド / ゲームパッド入力の純粋関数のテスト
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dpadDirections, normalizeVpadSettings, vpadOverridesFromQuery, resolvePlace, VPAD_DEFAULTS, loadVpadSettings, saveVpadSettings, VPAD_KEY } from '../web/js/vpad.js';
import { gamepadButtons, ButtonState } from '../web/js/input.js';

test('十字キー: 8方向（45°ごと）と不感帯', () => {
  const r = 0.8;
  const deg = (d) => dpadDirections(r * Math.cos((d * Math.PI) / 180), r * Math.sin((d * Math.PI) / 180)).sort().join('+');
  assert.equal(deg(0), 'right');
  assert.equal(deg(45), 'down+right');
  assert.equal(deg(90), 'down');
  assert.equal(deg(135), 'down+left');
  assert.equal(deg(180), 'left');
  assert.equal(deg(-135), 'left+up');
  assert.equal(deg(-90), 'up');
  assert.equal(deg(-45), 'right+up');
  // 境界: 22.5° 未満は単方向、超えると斜め
  assert.equal(deg(22), 'right');
  assert.equal(deg(23), 'down+right');
  assert.deepEqual(dpadDirections(0.1, 0.1), [], '中心付近は不感帯');
  assert.deepEqual(dpadDirections(3, 0), ['right'], '十字キーの外でも方向は出る（スライド追跡用）');
});

test('設定の正規化: 不正値は既定値、数値は範囲に丸める', () => {
  assert.deepEqual(normalizeVpadSettings({}), VPAD_DEFAULTS);
  assert.deepEqual(normalizeVpadSettings({ mode: 'x', side: 'up', place: 'top', size: 'abc', opacity: null }), VPAD_DEFAULTS);
  const n = normalizeVpadSettings({ mode: 'on', side: 'right', place: 'below', size: 999, opacity: 1 });
  assert.deepEqual(n, { mode: 'on', side: 'right', place: 'below', size: 160, opacity: 15 });
  assert.equal(normalizeVpadSettings({ size: '120' }).size, 120);
});

test('埋め込みクエリ: vpad / 旧touch / 各項目。指定した項目だけを返す', () => {
  const q = (s) => vpadOverridesFromQuery(new URLSearchParams(s));
  assert.deepEqual(q(''), {});
  assert.deepEqual(q('vpad=on'), { mode: 'on' });
  assert.deepEqual(q('vpad=0'), { mode: 'off' });
  assert.deepEqual(q('touch=1'), { mode: 'on' });
  assert.deepEqual(q('touch=auto'), { mode: 'auto' });
  assert.deepEqual(q('vpad=off&touch=1'), { mode: 'off' }, 'vpad が touch より優先');
  assert.deepEqual(q('vpadSide=right&vpadPlace=below&vpadSize=80&vpadOpacity=40'), { side: 'right', place: 'below', size: 80, opacity: 40 });
  assert.deepEqual(q('vpadSide=bogus'), { side: 'left' }, '不正値は既定値');
});

test('配置「自動」: 縦長=画面の下、横長=画面に重ねる', () => {
  assert.equal(resolvePlace('auto', 400, 800), 'below');
  assert.equal(resolvePlace('auto', 1280, 800), 'overlay');
  assert.equal(resolvePlace('overlay', 400, 800), 'overlay');
  assert.equal(resolvePlace('below', 1280, 800), 'below');
});

test('設定の保存/読込（Storage 互換オブジェクト）', () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  assert.deepEqual(loadVpadSettings(storage), VPAD_DEFAULTS);
  saveVpadSettings({ side: 'right', size: 130 }, storage);
  assert.deepEqual(loadVpadSettings(storage), { ...VPAD_DEFAULTS, side: 'right', size: 130 });
  mem.set(VPAD_KEY, '{壊れたJSON');
  assert.deepEqual(loadVpadSettings(storage), VPAD_DEFAULTS);
});

test('ゲームパッド: 標準マッピングと左スティック', () => {
  const pad = (pressed = [], axes = [0, 0]) => ({
    connected: true, axes,
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })),
  });
  assert.deepEqual([...gamepadButtons(pad([1, 0]))].sort(), ['a', 'b']);
  assert.deepEqual([...gamepadButtons(pad([4, 5, 8, 9]))].sort(), ['l', 'r', 'select', 'start']);
  assert.deepEqual([...gamepadButtons(pad([12, 15]))].sort(), ['right', 'up']);
  assert.deepEqual([...gamepadButtons(pad([], [-0.9, 0.7]))].sort(), ['down', 'left']);
  assert.deepEqual([...gamepadButtons(pad([], [0.3, -0.3]))], [], 'しきい値未満');
  assert.deepEqual([...gamepadButtons({ connected: false, buttons: [], axes: [] })], []);
});

test('ButtonState: 入力元（キー/パッド/タッチ）が重なっても全部離すまで押下を維持', () => {
  const log = [];
  const s = new ButtonState({ press: (b) => log.push(`+${b}`), release: (b) => log.push(`-${b}`) });
  s.down('right', 'key:ArrowRight');
  s.down('right', 'vpad:2');
  s.down('right', 'pad:0:right');
  s.up('right', 'vpad:2');
  s.up('right', 'key:ArrowRight');
  assert.deepEqual(log, ['+right']);
  s.up('right', 'pad:0:right');
  assert.deepEqual(log, ['+right', '-right']);
  s.down('a', 'vpad:3');
  s.down('b', 'key:KeyZ');
  s.releaseAll('vpad:');
  assert.deepEqual(log, ['+right', '-right', '+a', '+b', '-a'], 'releaseAll は指定した入力元だけ');
});
