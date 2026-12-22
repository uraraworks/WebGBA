// サンプルROM「WebGBA Demo」のソース（gbasm DSL）。本プロジェクトで自作、MITライセンス。
// 機能: モード3描画 / 十字キーで16x16の四角が移動 / Aで色変更+矩形波ch1のビープ /
//       起動回数をSRAMに保存し、画面上部に黄色ブロックの数で表示（セーブ往復テスト用） /
//       画面下部にカラーバー、y=138に毎フレーム進むティッカー（動作確認用）。
import { Asm, fixHeader } from '../gbasm.js';

const rgb = (r, g, b) => (b << 10) | (g << 5) | r; // BGR555, 各0-31
export const BG = rgb(2, 4, 10);
export const YELLOW = rgb(31, 31, 0);
export const WHITE = rgb(31, 31, 31);
export const COLORS = [
  rgb(31, 0, 0), rgb(31, 16, 0), rgb(31, 31, 0), rgb(0, 31, 0),
  rgb(0, 31, 31), rgb(0, 0, 31), rgb(31, 0, 31), rgb(31, 31, 31),
];
// 矩形波の周波数レジスタ値 n (f = 131072 / (2048 - n)) : C5 D5 E5 F5 G5 A5 B5 C6
const FREQS = [1797, 1825, 1849, 1860, 1881, 1899, 1915, 1923];

// テストが参照するレイアウト定数
export const LAYOUT = {
  start: { x: 112, y: 72 }, size: 16, step: 2,
  counter: { x0: 4, y: 4, pitch: 10, size: 8, max: 20 },
  bars: { y: 144, w: 30, h: 16 },
  ticker: { y: 138 },
  sram: { magic: [0x57, 0x47], countOffset: 2 },
};

export function buildDemo() {
  const a = new Asm(0x08000000);
  // ---- ヘッダ (0x00-0xBF) ----
  a.b('start');
  a.bytes(new Array(0xc0 - 4).fill(0)); // ロゴ(0x04-0x9F)は空。実機/実BIOSでは起動しない（README参照）

  a.label('start');
  a.ldrLit('r8', 0x04000000);
  a.ldrLit('r9', 0x06000000);
  a.ldrLit('r0', 0x0403).strh('r0', 'r8', 0x00); // DISPCNT: mode3 + BG2

  // 背景塗りつぶし
  a.ldrLit('r1', (BG | (BG << 16)) >>> 0).mov('r0', 'r9').mov('r2', 0x4b00);
  a.label('fill').str('r1', 'r0', 0).add('r0', 'r0', 4).sub('r2', 'r2', 1, { s: true }).b('fill', { cond: 'ne' });

  // サウンド初期化
  a.mov('r0', 0x80).strh('r0', 'r8', 0x84); // SOUNDCNT_X: master enable
  a.ldrLit('r0', 0x1177).strh('r0', 'r8', 0x80); // SOUNDCNT_L: vol7, ch1 L/R
  a.mov('r0', 2).strh('r0', 'r8', 0x82); // SOUNDCNT_H: PSG 100%
  a.mov('r0', 0).strh('r0', 'r8', 0x60); // SOUND1CNT_L: sweep off

  // SRAM起動カウンタ: [0]='W' [1]='G' [2]=count
  a.mov('r0', 0x0e000000);
  a.ldrb('r1', 'r0', 0).ldrb('r2', 'r0', 1).ldrb('r3', 'r0', 2);
  a.cmp('r1', 0x57).mov('r3', 0, { cond: 'ne' });
  a.cmp('r2', 0x47).mov('r3', 0, { cond: 'ne' });
  a.add('r3', 'r3', 1).and('r3', 'r3', 0xff);
  a.mov('r1', 0x57).strb('r1', 'r0', 0);
  a.mov('r1', 0x47).strb('r1', 'r0', 1);
  a.strb('r3', 'r0', 2);

  // 起動回数ブロック表示（最大20個）
  a.mov('r6', 'r3').cmp('r6', 20).mov('r6', 20, { cond: 'gt' });
  a.mov('r4', 4);
  a.label('cnt_loop');
  a.cmp('r6', 0).b('cnt_done', { cond: 'eq' });
  a.mov('r0', 'r4').mov('r1', 4).mov('r2', 8).mov('r3', 8).ldrLit('r11', YELLOW).bl('draw_rect');
  a.add('r4', 'r4', 10).sub('r6', 'r6', 1).b('cnt_loop');
  a.label('cnt_done');

  // カラーバー
  a.ldrLit('r10', 'colors').mov('r4', 0);
  a.label('bar_loop');
  a.mov('r12', 30).mul('r0', 'r4', 'r12');
  a.mov('r1', 144).mov('r2', 30).mov('r3', 16);
  a.add('r12', 'r10', ['r4', 'lsl', 1]).ldrh('r11', 'r12', 0);
  a.bl('draw_rect');
  a.add('r4', 'r4', 1).cmp('r4', 8).b('bar_loop', { cond: 'lt' });

  // 状態初期化
  a.mov('r4', LAYOUT.start.x).mov('r5', LAYOUT.start.y).mov('r6', 0).mov('r7', 0).mov('r10', 0);

  // ---- メインループ ----
  a.label('loop');
  a.label('wv1').ldrh('r0', 'r8', 6).cmp('r0', 160).b('wv1', { cond: 'ge' });
  a.label('wv2').ldrh('r0', 'r8', 6).cmp('r0', 160).b('wv2', { cond: 'lt' });

  // 旧位置を消去
  a.mov('r0', 'r4').mov('r1', 'r5').mov('r2', 16).mov('r3', 16).ldrLit('r11', BG).bl('draw_rect');

  // キー入力 (KEYINPUTは押下で0)
  a.add('r1', 'r8', 0x130).ldrh('r0', 'r1', 0).mvn('r0', 'r0').ldrLit('r1', 0x3ff).and('r0', 'r0', 'r1');
  a.tst('r0', 0x10).add('r4', 'r4', 2, { cond: 'ne' }); // 右
  a.tst('r0', 0x20).sub('r4', 'r4', 2, { cond: 'ne' }); // 左
  a.tst('r0', 0x40).sub('r5', 'r5', 2, { cond: 'ne' }); // 上
  a.tst('r0', 0x80).add('r5', 'r5', 2, { cond: 'ne' }); // 下
  a.cmp('r4', 0).mov('r4', 0, { cond: 'lt' });
  a.cmp('r4', 224).mov('r4', 224, { cond: 'gt' });
  a.cmp('r5', 16).mov('r5', 16, { cond: 'lt' });
  a.cmp('r5', 120).mov('r5', 120, { cond: 'gt' });

  // Aの押した瞬間: 色を進めてビープ
  a.bic('r1', 'r0', 'r7').tst('r1', 1).b('noA', { cond: 'eq' });
  a.add('r6', 'r6', 1).cmp('r6', 8).mov('r6', 0, { cond: 'eq' });
  a.ldrLit('r2', 'freqs').add('r2', 'r2', ['r6', 'lsl', 1]).ldrh('r2', 'r2', 0);
  a.ldrLit('r3', 0xf780).strh('r3', 'r8', 0x62); // SOUND1CNT_H: 50%duty, 音量15, 減衰
  a.orr('r2', 'r2', 0x8000).strh('r2', 'r8', 0x64); // SOUND1CNT_X: 周波数+リスタート
  a.label('noA');
  a.mov('r7', 'r0');

  // 四角を描画
  a.mov('r0', 'r4').mov('r1', 'r5').mov('r2', 16).mov('r3', 16);
  a.ldrLit('r12', 'colors').add('r12', 'r12', ['r6', 'lsl', 1]).ldrh('r11', 'r12', 0);
  a.bl('draw_rect');

  // ティッカー: r10 下位16bit=x, bit16=色フェーズ
  a.ldrLit('r12', 0xffff).and('r0', 'r10', 'r12');
  a.tst('r10', 0x10000).ldrLit('r11', WHITE, { cond: 'eq' }).ldrLit('r11', BG, { cond: 'ne' });
  a.mov('r1', LAYOUT.ticker.y).mov('r2', 1).mov('r3', 2).bl('draw_rect');
  a.add('r10', 'r10', 1);
  a.ldrLit('r12', 0xffff).and('r0', 'r10', 'r12').cmp('r0', 240).b('tick_ok', { cond: 'ne' });
  a.bic('r10', 'r10', 'r12').eor('r10', 'r10', 0x10000);
  a.label('tick_ok');
  a.b('loop');

  // ---- draw_rect(r0=x, r1=y, r2=w, r3=h, r11=色) r0-r3,r12を破壊 ----
  a.label('draw_rect');
  a.push(['r4', 'r5', 'lr']);
  a.mov('r12', 240).mul('r4', 'r1', 'r12').add('r4', 'r4', 'r0').add('r4', 'r9', ['r4', 'lsl', 1]);
  a.label('dr_row').mov('r5', 'r2').mov('r12', 'r4');
  a.label('dr_col').strh('r11', 'r12', 0).add('r12', 'r12', 2).sub('r5', 'r5', 1, { s: true }).b('dr_col', { cond: 'ne' });
  a.add('r4', 'r4', 480).sub('r3', 'r3', 1, { s: true }).b('dr_row', { cond: 'ne' });
  a.pop(['r4', 'r5', 'pc']);

  a.pool();
  a.align(4).label('colors').half(...COLORS);
  a.align(4).label('freqs').half(...FREQS);
  // mGBAなどがセーブ種別をSRAMと判定するための目印
  a.align(4).ascii('SRAM_V113').align(4);
  a.ascii('WebGBA demo ROM - self-made, MIT License').align(4);

  return fixHeader(a.assemble(), { title: 'WEBGBA DEMO', code: 'ZWGJ', maker: '00' });
}
