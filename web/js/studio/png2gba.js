// png2gba のブラウザ版（tools/png2gba.py と同じ変換規則・同じC出力形式。自作, MIT）。
// 入力は RGBA の画素配列（ブラウザでは createImageBitmap + canvas で取得）。依存なし、Nodeでも動く。

export const toBGR555 = (r, g, b) => (r >> 3) | ((g >> 3) << 5) | ((b >> 3) << 10);
export const fromBGR555 = (c) => {
  const e = (v) => (v << 3) | (v >> 2);
  return [e(c & 31), e((c >> 5) & 31), e((c >> 10) & 31)];
};

/** タイルの並び順（左上座標の配列） */
export function tileOrder(w, h, sprite = null) {
  const order = [];
  if (sprite) {
    const [sw, sh] = sprite;
    if (sw % 8 || sh % 8 || w % sw || h % sh) throw new Error('スプライトの大きさは8の倍数で、画像サイズを割り切る必要があります');
    for (let oy = 0; oy < h; oy += sh)
      for (let ox = 0; ox < w; ox += sw)
        for (let ty = oy; ty < oy + sh; ty += 8) for (let tx = ox; tx < ox + sw; tx += 8) order.push([tx, ty]);
  } else {
    for (let ty = 0; ty < h; ty += 8) for (let tx = 0; tx < w; tx += 8) order.push([tx, ty]);
  }
  return order;
}

/**
 * @param {number} w
 * @param {number} h
 * @param {Uint8ClampedArray|Uint8Array} rgba
 * @param {{bpp?:4|8, transparent?:[number,number,number]|null, sprite?:[number,number]|null}} opt
 * @returns {{tiles:Uint8Array[], palette:number[], indices:Uint8Array, order:number[][]}}
 */
export function convert(w, h, rgba, { bpp = 4, transparent = null, sprite = null } = {}) {
  if (w % 8 || h % 8) throw new Error(`幅と高さは8の倍数にしてください（${w}x${h}）`);
  const maxc = bpp === 4 ? 16 : 256;
  let hasAlpha = false;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 128) { hasAlpha = true; break; }
  let tcol;
  if (transparent) tcol = toBGR555(...transparent);
  else if (hasAlpha) tcol = null;
  else tcol = toBGR555(rgba[0], rgba[1], rgba[2]);

  const palette = [tcol ?? 0];
  const index = new Map();
  if (tcol !== null) index.set(tcol, 0);
  const indices = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) {
    const o = p * 4;
    if (rgba[o + 3] < 128) continue;
    const c = toBGR555(rgba[o], rgba[o + 1], rgba[o + 2]);
    if (!index.has(c)) {
      index.set(c, palette.length);
      palette.push(c);
      if (palette.length > maxc) throw new Error(`色数が${maxc}を超えました（${bpp}bpp）。減色してください`);
    }
    indices[p] = index.get(c);
  }
  const order = tileOrder(w, h, sprite);
  const tiles = order.map(([tx, ty]) => {
    const t = new Uint8Array(bpp === 4 ? 32 : 64);
    let k = 0;
    for (let y = ty; y < ty + 8; y++) {
      for (let x = tx; x < tx + 8; x += bpp === 4 ? 2 : 1) {
        const a = indices[y * w + x];
        t[k++] = bpp === 4 ? (a & 15) | ((indices[y * w + x + 1] & 15) << 4) : a;
      }
    }
    return t;
  });
  return { tiles, palette, indices, order };
}

/** 重複タイル除去 + スクリーンエントリ（反転検出なし。Python版と同じ） */
export function buildMap(tiles, base = 0) {
  const uniq = [];
  const seen = new Map();
  const entries = [];
  for (const t of tiles) {
    const key = t.join(',');
    if (!seen.has(key)) {
      seen.set(key, uniq.length);
      uniq.push(t);
    }
    entries.push((seen.get(key) + base) & 0x3ff);
  }
  return { tiles: uniq, entries };
}

/** タイル列とパレットから RGBA 画像を復元（インデックス0は透明） */
export function renderTiles(tiles, palette, bpp, w, h, order) {
  const out = new Uint8ClampedArray(w * h * 4);
  tiles.forEach((t, i) => {
    const [tx, ty] = order[i];
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const idx = bpp === 4 ? (t[y * 4 + (x >> 1)] >> ((x & 1) * 4)) & 15 : t[y * 8 + x];
        const o = ((ty + y) * w + tx + x) * 4;
        if (idx === 0) continue;
        const [r, g, b] = fromBGR555(palette[idx]);
        out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
      }
    }
  });
  return out;
}

export function cIdent(s) {
  s = s.replace(/[^0-9A-Za-z_]/g, '_');
  return /^[0-9]/.test(s) ? '_' + s : s;
}

const hex = (v, n) => '0x' + (v >>> 0).toString(16).toUpperCase().padStart(n, '0');
function cArray(ctype, name, values, perLine, width) {
  const lines = [];
  for (let i = 0; i < values.length; i += perLine) lines.push('  ' + values.slice(i, i + perLine).map((v) => hex(v, width)).join(', ') + ',');
  return `const ${ctype} ${name}[${values.length}] __attribute__((aligned(4))) = {\n${lines.join('\n')}\n};\n`;
}

/**
 * Python版 png2gba の --format c と同じ .h / .c テキストを作る
 * @param {string} base 出力ファイル名（拡張子なし、例 "ball"）
 * @param {string} pngName 元PNGのファイル名（コメント用）
 */
export function toC({ base, pngName, w, h, bpp, tiles, palette, entries = null, name = null }) {
  const id = cIdent(name || base);
  const img = new Uint8Array(tiles.length * tiles[0].length);
  tiles.forEach((t, i) => img.set(t, i * t.length));
  const dv = new DataView(img.buffer);
  const words = [];
  for (let i = 0; i < img.length; i += 4) words.push(dv.getUint32(i, true));
  const U = id.toUpperCase();
  const hdr = [`#ifndef ${U}_H`, `#define ${U}_H`, '',
    `/* png2gba: ${pngName} ${w}x${h} ${bpp}bpp, tiles=${tiles.length}, colors=${palette.length} */`,
    `#define ${U}_TILES_LEN ${img.length}`,
    `#define ${U}_PAL_LEN ${palette.length * 2}`,
    `extern const unsigned int ${id}_tiles[${words.length}];`,
    `extern const unsigned short ${id}_pal[${palette.length}];`];
  const src = [`#include "${base}.h"`, '', cArray('unsigned int', id + '_tiles', words, 6, 8), cArray('unsigned short', id + '_pal', palette, 8, 4)];
  if (entries) {
    hdr.push(`#define ${U}_MAP_W ${w / 8}`, `#define ${U}_MAP_H ${h / 8}`, `extern const unsigned short ${id}_map[${entries.length}];`);
    src.push(cArray('unsigned short', id + '_map', entries, 8, 4));
  }
  hdr.push('', '#endif', '');
  return { h: hdr.join('\n'), c: src.join('\n'), bytes: img.length };
}

/** ブラウザ: PNGのバイト列 → {w,h,rgba}（色空間変換なし） */
export async function decodePng(bytes) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0);
  return { w: bmp.width, h: bmp.height, rgba: g.getImageData(0, 0, bmp.width, bmp.height).data };
}
