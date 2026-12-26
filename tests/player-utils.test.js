// フロントエンドの純粋関数（DOM/コア不要な部分）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { integerScale } from '../web/js/screen.js';
import { bytesToBase64, base64ToBytes } from '../web/js/b64.js';
import { romKeyFor, safeFileBase } from '../web/js/player.js';
import { resolveStorage } from '../web/js/storage.js';
import { fixHeader, headerChecksum } from '../web/js/gba-header.js';

test('整数倍スケール', () => {
  assert.equal(integerScale(240, 160), 1);
  assert.equal(integerScale(100, 100), 1);
  assert.equal(integerScale(959, 2000), 3);
  assert.equal(integerScale(2000, 480), 3);
  assert.equal(integerScale(1920, 1080), 6);
});

test('base64 往復（大きめのバイト列）', () => {
  const b = new Uint8Array(200000).map((_, i) => (i * 31) & 0xff);
  assert.deepEqual(base64ToBytes(bytesToBase64(b)), b);
});

test('セーブキー: GBAはヘッダのタイトル+コード、他はファイル名', () => {
  const rom = fixHeader(new Uint8Array(0x200), { title: 'MY GAME', code: 'ABCD' });
  assert.equal(romKeyFor('x.gba', rom), 'gba:MY GAMEABCD');
  assert.equal(romKeyFor('y.gb', rom), 'file:y.gb');
  assert.equal(romKeyFor('z.gba', new Uint8Array(0x200)), 'file:z.gba');
  assert.equal(safeFileBase('gba:MY GAMEABCD'), 'gba_MY_GAMEABCD');
  assert.equal(rom[0xbd], headerChecksum(rom));
});

test('保存先: 使えればそのまま、アクセス拒否ならメモリ上の代替', () => {
  const real = { getItem() {}, setItem() {}, removeItem() {} };
  assert.equal(resolveStorage({ localStorage: real }), real);
  const denied = { get localStorage() { throw new Error('Access is denied'); } };
  const mem = resolveStorage(denied);
  assert.equal(mem.getItem('k'), null);
  mem.setItem('k', 1);
  assert.equal(mem.getItem('k'), '1');
  mem.removeItem('k');
  assert.equal(mem.getItem('k'), null);
});
