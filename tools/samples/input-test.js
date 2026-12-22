// 入力確認ROM「WebGBA Input Test」のソース（gbasm DSL）。本プロジェクトで自作、MITライセンス。
// 毎フレーム KEYINPUT を読み、10個のボタンそれぞれのブロックを「押下中=緑 / 離している=灰」で描く。
// バーチャルパッド等の入力が ROM 側に届いているかを画素で確認するためのもの。
import { Asm, fixHeader } from '../gbasm.js';

const rgb = (r, g, b) => (b << 10) | (g << 5) | r;
export const BG = rgb(2, 2, 6);
export const ON = rgb(0, 31, 0);
export const OFF = rgb(8, 8, 8);
export const BLOCK = 16;
// KEYINPUT のビット順: A B SELECT START RIGHT LEFT UP DOWN R L
export const BUTTONS = ['a', 'b', 'select', 'start', 'right', 'left', 'up', 'down', 'r', 'l'];
// 画面中央付近にパッドの形で並べる（ブロック左上座標）
export const POS = {
  a: [168, 64], b: [144, 80], select: [100, 112], start: [124, 112],
  right: [88, 72], left: [56, 72], up: [72, 56], down: [72, 88],
  r: [160, 32], l: [56, 32],
};

export function buildInputTest() {
  const a = new Asm(0x08000000);
  a.b('start');
  a.bytes(new Array(0xc0 - 4).fill(0));

  a.label('start');
  a.ldrLit('r8', 0x04000000);
  a.ldrLit('r9', 0x06000000);
  a.ldrLit('r0', 0x0403).strh('r0', 'r8', 0x00); // mode3 + BG2
  a.ldrLit('r1', (BG | (BG << 16)) >>> 0).mov('r0', 'r9').mov('r2', 0x4b00);
  a.label('fill').str('r1', 'r0', 0).add('r0', 'r0', 4).sub('r2', 'r2', 1, { s: true }).b('fill', { cond: 'ne' });

  a.label('loop');
  a.label('wv1').ldrh('r0', 'r8', 6).cmp('r0', 160).b('wv1', { cond: 'ge' });
  a.label('wv2').ldrh('r0', 'r8', 6).cmp('r0', 160).b('wv2', { cond: 'lt' });
  // r4 = 押下ビット（1=押下）
  a.add('r1', 'r8', 0x130).ldrh('r0', 'r1', 0).mvn('r0', 'r0').ldrLit('r1', 0x3ff).and('r4', 'r0', 'r1');
  a.mov('r6', 0).mov('r7', 1).ldrLit('r10', 'pos');
  a.label('btn');
  a.tst('r4', 'r7').ldrLit('r11', ON, { cond: 'ne' }).ldrLit('r11', OFF, { cond: 'eq' });
  a.add('r12', 'r10', ['r6', 'lsl', 2]).ldrh('r0', 'r12', 0).ldrh('r1', 'r12', 2);
  a.mov('r2', BLOCK).mov('r3', BLOCK).bl('draw_rect');
  a.add('r6', 'r6', 1).add('r7', 'r7', 'r7').cmp('r6', 10).b('btn', { cond: 'lt' });
  a.b('loop');

  // draw_rect(r0=x, r1=y, r2=w, r3=h, r11=色) r0-r3,r12を破壊
  a.label('draw_rect');
  a.push(['r4', 'r5', 'lr']);
  a.mov('r12', 240).mul('r4', 'r1', 'r12').add('r4', 'r4', 'r0').add('r4', 'r9', ['r4', 'lsl', 1]);
  a.label('dr_row').mov('r5', 'r2').mov('r12', 'r4');
  a.label('dr_col').strh('r11', 'r12', 0).add('r12', 'r12', 2).sub('r5', 'r5', 1, { s: true }).b('dr_col', { cond: 'ne' });
  a.add('r4', 'r4', 480).sub('r3', 'r3', 1, { s: true }).b('dr_row', { cond: 'ne' });
  a.pop(['r4', 'r5', 'pc']);

  a.pool();
  a.align(4).label('pos').half(...BUTTONS.flatMap((b) => POS[b]));
  a.align(4).ascii('WebGBA input test ROM - self-made, MIT License').align(4);
  return fixHeader(a.assemble(), { title: 'WEBGBA INPUT', code: 'ZWIJ', maker: '00' });
}
