// スタジオ同梱サンプル（web/studio/samples/sprite-demo/）の PNG とその C 変換結果、manifest.json を生成する。
// usage: node tools/build-studio-sample.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from './lib/png-encode.js';
import { convert, toC } from '../web/js/studio/png2gba.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'web', 'studio', 'samples', 'sprite-demo');

// 16x16 のボール（外側は透明）。輪郭・本体・影・ハイライトの4色
export const BALL_COLORS = { outline: [40, 24, 8], body: [248, 200, 32], shade: [216, 120, 16], light: [255, 255, 255] };
export function ballRGBA() {
  const w = 16;
  const rgba = new Uint8Array(w * w * 4);
  for (let y = 0; y < w; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - 7.5;
      const dy = y - 7.5;
      const d = Math.hypot(dx, dy);
      let c = null;
      if (d <= 7.6) c = d > 6.4 ? BALL_COLORS.outline : dx + dy > 4 ? BALL_COLORS.shade : BALL_COLORS.body;
      if (Math.hypot(x - 5, y - 5) < 1.6) c = BALL_COLORS.light;
      if (c) rgba.set([...c, 255], (y * w + x) * 4);
    }
  }
  return rgba;
}

const rgba = ballRGBA();
fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
fs.writeFileSync(path.join(dir, 'assets', 'ball.png'), encodePng(16, 16, rgba));
const r = convert(16, 16, rgba, { bpp: 4, sprite: [16, 16] });
const out = toC({ base: 'ball', pngName: 'ball.png', w: 16, h: 16, bpp: 4, tiles: r.tiles, palette: r.palette });
fs.writeFileSync(path.join(dir, 'assets', 'ball.h'), out.h);
fs.writeFileSync(path.join(dir, 'assets', 'ball.c'), out.c);

// manifest: ディレクトリ内の全ファイル（manifest自身を除く）
const files = [];
(function walk(d) {
  for (const n of fs.readdirSync(d).sort()) {
    const f = path.join(d, n);
    if (fs.statSync(f).isDirectory()) walk(f);
    else if (n !== 'manifest.json') files.push(path.relative(dir, f).replace(/\\/g, '/'));
  }
})(dir);
fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ name: 'sprite-demo', open: ['src/main.c'], files }, null, 2) + '\n');
console.log(`sprite-demo: ${files.length} files, palette=${r.palette.length} colors, tiles=${r.tiles.length}`);
