// ミニアセンブラの命令エンコード検証（期待値は ARM Architecture Reference Manual の符号化規則から手計算）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Asm, encodeImm, headerChecksum } from '../tools/gbasm.js';

const one = (fn) => {
  const a = new Asm(0x08000000);
  fn(a);
  a.pool();
  const b = a.assemble();
  return new DataView(b.buffer).getUint32(0, true);
};
const hex = (v) => '0x' + (v >>> 0).toString(16).padStart(8, '0');

test('即値の符号化', () => {
  const decode = (e) => (((e & 0xff) >>> (2 * (e >> 8))) | ((e & 0xff) << (32 - 2 * (e >> 8)))) >>> 0;
  assert.equal(encodeImm(0xff), 0x0ff);
  assert.equal(encodeImm(0x400), 0xb01); // 1 ror 22 → rot=11
  assert.equal(encodeImm(0x0e000000), 0x40e);
  assert.equal(encodeImm(0x1e0), 0xe1e); // 0x1E ror 28（最初に見つかる回転）
  assert.equal(encodeImm(0x101), null);
  for (const v of [0xff, 0x400, 0x0e000000, 0x1e0, 0x4b00, 0x10000, 0x8000, 0xf0000000]) assert.equal(decode(encodeImm(v)), v >>> 0);
});

test('データ処理命令', () => {
  assert.equal(hex(one((a) => a.mov('r0', 0x80))), '0xe3a00080'); // mov r0,#0x80
  assert.equal(hex(one((a) => a.add('r1', 'r2', 'r3'))), '0xe0821003'); // add r1,r2,r3
  assert.equal(hex(one((a) => a.add('r4', 'r9', ['r4', 'lsl', 1]))), '0xe0894084'); // add r4,r9,r4,lsl#1
  assert.equal(hex(one((a) => a.sub('r2', 'r2', 1, { s: true }))), '0xe2522001'); // subs r2,r2,#1
  assert.equal(hex(one((a) => a.cmp('r0', 160))), '0xe35000a0'); // cmp r0,#160
  assert.equal(hex(one((a) => a.mov('r3', 0, { cond: 'ne' }))), '0x13a03000'); // movne r3,#0
  assert.equal(hex(one((a) => a.mvn('r0', 'r0'))), '0xe1e00000'); // mvn r0,r0
  assert.equal(hex(one((a) => a.bic('r1', 'r0', 'r7'))), '0xe1c01007'); // bic r1,r0,r7
  assert.equal(hex(one((a) => a.mul('r4', 'r1', 'r12'))), '0xe0040c91'); // mul r4,r1,r12
});

test('ロード/ストア', () => {
  assert.equal(hex(one((a) => a.ldr('r0', 'r1', 4))), '0xe5910004');
  assert.equal(hex(one((a) => a.str('r1', 'r0', -4))), '0xe5001004');
  assert.equal(hex(one((a) => a.ldrb('r3', 'r0', 2))), '0xe5d03002');
  assert.equal(hex(one((a) => a.strh('r0', 'r8', 0x84))), '0xe1c808b4'); // strh r0,[r8,#0x84]
  assert.equal(hex(one((a) => a.ldrh('r0', 'r8', 6))), '0xe1d800b6');
  assert.equal(hex(one((a) => a.push(['r4', 'r5', 'lr']))), '0xe92d4030'); // stmfd sp!,{r4,r5,lr}
  assert.equal(hex(one((a) => a.pop(['r4', 'r5', 'pc']))), '0xe8bd8030');
  assert.equal(hex(one((a) => a.bx('lr'))), '0xe12fff1e');
});

test('分岐とリテラルプール', () => {
  const a = new Asm(0x08000000);
  a.label('top').b('top').bl('top').ldrLit('r8', 0x04000000).pool();
  const v = new DataView(a.assemble().buffer);
  assert.equal(hex(v.getUint32(0, true)), '0xeafffffe'); // b . (自身へ)
  assert.equal(hex(v.getUint32(4, true)), '0xebfffffd');
  assert.equal(hex(v.getUint32(8, true)), '0xe51f8004'); // ldr r8,[pc,#-4]（プールは12、pc=8+8）
  assert.equal(hex(v.getUint32(12, true)), '0x04000000');
});

test('pool() 忘れと範囲外即値はエラー', () => {
  const a = new Asm();
  a.ldrLit('r0', 1);
  assert.throws(() => a.assemble(), /pool/);
  assert.throws(() => new Asm().mov('r0', 0x12345), /not encodable/);
});

test('ヘッダチェックサム（0xA0-0xBCの和+0x19+chk ≡ 0 mod 256）', () => {
  const rom = new Uint8Array(0xc0);
  rom.set([...'WEBGBA DEMO'].map((c) => c.charCodeAt(0)), 0xa0);
  rom[0xb2] = 0x96;
  const chk = headerChecksum(rom);
  let sum = 0x19 + chk;
  for (let i = 0xa0; i <= 0xbc; i++) sum += rom[i];
  assert.equal(sum & 0xff, 0);
});
