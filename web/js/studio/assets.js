// アセットビュー: PNG のプレビュー、タイル/パレット変換プレビュー、C配列としての取り込み。その他のバイナリは16進表示。
import { convert, buildMap, renderTiles, toC, decodePng, fromBGR555, tileOrder } from './png2gba.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function drawRGBA(canvas, w, h, rgba, scale) {
  canvas.width = w;
  canvas.height = h;
  canvas.style.width = `${w * scale}px`;
  canvas.style.height = `${h * scale}px`;
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);
}

/** 変換結果のタイルを 1 行 16 タイルで並べた画像 */
function tileSheet(tiles, palette, bpp) {
  const per = Math.min(16, tiles.length);
  const rows = Math.ceil(tiles.length / per);
  const w = per * 8;
  const h = rows * 8;
  const order = tiles.map((_, i) => [(i % per) * 8, Math.floor(i / per) * 8]);
  return { w, h, rgba: renderTiles(tiles, palette, bpp, w, h, order) };
}

/**
 * @param {HTMLElement} el
 * @param {{path:string, data:Uint8Array}} file
 * @param {(files:Array<{path,text}>) => void} onImport
 */
export async function showAsset(el, file, onImport) {
  const { path, data } = file;
  el.innerHTML = '';
  if (!/\.png$/i.test(path)) {
    const head = [...data.subarray(0, 256)].map((b) => b.toString(16).padStart(2, '0')).join(' ');
    el.innerHTML = `<h3>${esc(path)}</h3><p class="stats">バイナリ ${data.length} bytes（先頭256バイト）</p><pre>${head}</pre>`;
    return;
  }
  let img;
  try {
    img = await decodePng(data);
  } catch (e) {
    el.innerHTML = `<h3>${esc(path)}</h3><p class="err">PNGを読み込めません: ${esc(e.message || e)}</p>`;
    return;
  }
  const base = path.slice(path.lastIndexOf('/') + 1).replace(/\.png$/i, '');
  const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
  const guessSprite = img.w <= 64 && img.h <= 64 && img.w === img.h ? `${img.w}x${img.h}` : '';
  el.innerHTML = `
    <h3>${esc(path)} <span class="stats">${img.w}×${img.h}</span></h3>
    <div class="row">
      <div><div class="stats">元画像</div><canvas data-id="src"></canvas></div>
      <div><div class="stats">変換結果（タイル順に復元）</div><canvas data-id="back"></canvas></div>
      <div><div class="stats">タイル一覧</div><canvas data-id="sheet"></canvas></div>
    </div>
    <div class="row">
      <label>色深度 <select data-id="bpp"><option value="4">4bpp (16色)</option><option value="8">8bpp (256色)</option></select></label>
      <label>並び <select data-id="mode"><option value="tiles">タイル（左上から）</option><option value="sprite"${guessSprite ? ' selected' : ''}>スプライト</option><option value="map">背景（重複除去+マップ）</option></select></label>
      <label>スプライト <input type="text" data-id="sprite" value="${guessSprite || '16x16'}"></label>
      <label>透明色 <input type="text" data-id="transparent" placeholder="自動 / ff00ff"></label>
    </div>
    <div class="row"><div><div class="stats">パレット</div><div class="swatches" data-id="pal"></div></div><div class="stats" data-id="info"></div></div>
    <div class="row"><button type="button" class="run" data-id="import">C配列として取り込む → ${esc(dir + base)}.c / .h</button></div>
    <pre data-id="preview"></pre>`;
  const q = (id) => el.querySelector(`[data-id="${id}"]`);
  const scale = Math.max(1, Math.min(8, Math.floor(256 / Math.max(img.w, img.h))));
  drawRGBA(q('src'), img.w, img.h, img.rgba, scale);

  let result = null;
  const run = () => {
    const bpp = Number(q('bpp').value);
    const mode = q('mode').value;
    const t = q('transparent').value.trim().replace(/^#/, '');
    const opt = { bpp, transparent: /^[0-9a-f]{6}$/i.test(t) ? [0, 2, 4].map((i) => parseInt(t.slice(i, i + 2), 16)) : null, sprite: null };
    try {
      if (mode === 'sprite') {
        const m = /^(\d+)x(\d+)$/i.exec(q('sprite').value.trim());
        if (!m) throw new Error('スプライトサイズは 16x16 のように指定してください');
        opt.sprite = [Number(m[1]), Number(m[2])];
      }
      const r = convert(img.w, img.h, img.rgba, opt);
      const order = tileOrder(img.w, img.h, opt.sprite);
      drawRGBA(q('back'), img.w, img.h, renderTiles(r.tiles, r.palette, bpp, img.w, img.h, order), scale);
      let tiles = r.tiles;
      let entries = null;
      if (mode === 'map') ({ tiles, entries } = buildMap(r.tiles));
      const sheet = tileSheet(tiles, r.palette, bpp);
      drawRGBA(q('sheet'), sheet.w, sheet.h, sheet.rgba, Math.max(1, Math.min(4, Math.floor(256 / sheet.w))));
      q('pal').innerHTML = r.palette.map((c, i) => `<span title="${i}: 0x${c.toString(16).padStart(4, '0')}" style="background:rgb(${fromBGR555(c).join(',')})"></span>`).join('');
      const out = toC({ base, pngName: path.slice(path.lastIndexOf('/') + 1), w: img.w, h: img.h, bpp, tiles, palette: r.palette, entries });
      q('info').textContent = `タイル ${tiles.length} 枚 / ${out.bytes} バイト、パレット ${r.palette.length} 色${entries ? `、マップ ${entries.length} 要素` : ''}`;
      q('preview').textContent = out.h;
      q('import').disabled = false;
      result = out;
      el.dataset.ok = '1';
    } catch (e) {
      q('info').innerHTML = `<span class="err">${esc(e.message || e)}</span>`;
      q('import').disabled = true;
      result = null;
      el.dataset.ok = '0';
    }
  };
  for (const id of ['bpp', 'mode', 'sprite', 'transparent']) q(id).addEventListener('input', run);
  q('import').addEventListener('click', () => {
    if (result) onImport([{ path: `${dir}${base}.c`, text: result.c }, { path: `${dir}${base}.h`, text: result.h }]);
  });
  run();
}
