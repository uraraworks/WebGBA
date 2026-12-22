// 同梱サンプルROMの構造検証と、コミット済みROMがソースから再生成したものと一致することの確認
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDemo } from '../tools/samples/demo.js';
import { headerChecksum } from '../tools/gbasm.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('サンプルROMはソースから再現できる', () => {
  const built = buildDemo();
  const committed = fs.readFileSync(path.join(root, 'web', 'roms', 'webgba-demo.gba'));
  assert.deepEqual(Buffer.from(built), committed, 'npm run build:roms で再生成してください');
});

test('ヘッダ: 先頭分岐・タイトル・固定値・チェックサム', () => {
  const rom = buildDemo();
  const w0 = new DataView(rom.buffer).getUint32(0, true);
  assert.equal(w0 >>> 24, 0xea, '0x00 は無条件分岐');
  assert.equal(((w0 & 0xffffff) << 2) + 8, 0xc0, 'エントリは0xC0');
  assert.equal(Buffer.from(rom.subarray(0xa0, 0xac)).toString('latin1').replace(/\0+$/, ''), 'WEBGBA DEMO');
  assert.equal(rom[0xb2], 0x96);
  assert.equal(rom[0xbd], headerChecksum(rom));
  assert.ok(Buffer.from(rom).includes(Buffer.from('SRAM_V113')), 'セーブ種別の目印');
  assert.equal(Buffer.from(rom).indexOf('SRAM_V113') % 4, 0, '4バイト境界');
});

test('入力確認ROMはソースから再現でき、ヘッダが正しい', async () => {
  const { buildInputTest } = await import('../tools/samples/input-test.js');
  const built = buildInputTest();
  const committed = fs.readFileSync(path.join(root, 'web', 'roms', 'input-test.gba'));
  assert.deepEqual(Buffer.from(built), committed, 'npm run build:roms で再生成してください');
  assert.equal(Buffer.from(built.subarray(0xa0, 0xac)).toString('latin1').replace(/\0+$/, ''), 'WEBGBA INPUT');
  assert.equal(built[0xbd], headerChecksum(built));
});
