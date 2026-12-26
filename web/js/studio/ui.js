// スタジオのUI小物: パネル分割のドラッグ、モーダル（入力/確認/表示）
import { storage } from '../storage.js';

const SIZE_KEY = 'webgba:studio:layout';

/** .splitter[data-split] をドラッグして CSS 変数 --w-side / --w-right / --h-preview を変える */
export function attachSplitters(root, onResize) {
  const saved = JSON.parse(storage.getItem(SIZE_KEY) || '{}');
  const vars = { side: '--w-side', right: '--w-right', preview: '--h-preview' };
  const limits = { side: [120, 600], right: [260, 1200], preview: [120, 1200] };
  for (const [k, v] of Object.entries(saved)) if (vars[k]) root.style.setProperty(vars[k], `${v}px`);
  root.querySelectorAll('.splitter[data-split]').forEach((sp) => {
    sp.addEventListener('pointerdown', (e) => {
      const key = sp.dataset.split;
      const prop = vars[key];
      const start = { x: e.clientX, y: e.clientY, v: parseFloat(getComputedStyle(root).getPropertyValue(prop)) };
      sp.setPointerCapture(e.pointerId);
      sp.classList.add('dragging');
      const move = (ev) => {
        let d = key === 'preview' ? ev.clientY - start.y : ev.clientX - start.x;
        if (key === 'right') d = -d;
        const [lo, hi] = limits[key];
        const val = Math.round(Math.min(hi, Math.max(lo, start.v + d)));
        root.style.setProperty(prop, `${val}px`);
        saved[key] = val;
        onResize?.();
      };
      const up = () => {
        sp.classList.remove('dragging');
        sp.removeEventListener('pointermove', move);
        sp.removeEventListener('pointerup', up);
        storage.setItem(SIZE_KEY, JSON.stringify(saved));
      };
      sp.addEventListener('pointermove', move);
      sp.addEventListener('pointerup', up);
    });
  });
}

const $ = (id) => document.getElementById(id);

/**
 * モーダル。mode: 'input' | 'confirm' | 'show'（読み取り専用テキスト+コピー）
 * @returns {Promise<string|boolean|null>}
 */
export function dialog({ title, text = '', mode = 'confirm', value = '', okLabel = 'OK' }) {
  return new Promise((resolve) => {
    const modal = $('modal');
    $('dlgTitle').textContent = title;
    $('dlgText').textContent = text;
    $('dlgInput').hidden = mode !== 'input';
    $('dlgArea').hidden = mode !== 'show';
    $('dlgCopy').hidden = mode !== 'show';
    $('dlgCancel').hidden = mode === 'show';
    $('dlgOk').textContent = mode === 'show' ? '閉じる' : okLabel;
    $('dlgInput').value = value;
    $('dlgArea').value = value;
    modal.hidden = false;
    const focusEl = mode === 'input' ? $('dlgInput') : $('dlgOk');
    setTimeout(() => {
      focusEl.focus();
      if (mode === 'input') {
        const dot = value.lastIndexOf('.');
        const slash = value.lastIndexOf('/') + 1;
        $('dlgInput').setSelectionRange(slash, dot > slash ? dot : value.length);
      }
    });
    const done = (result) => {
      modal.hidden = true;
      $('dialog').onsubmit = null;
      $('dlgCancel').onclick = null;
      $('dlgCopy').onclick = null;
      modal.onkeydown = null;
      resolve(result);
    };
    $('dialog').onsubmit = (e) => {
      e.preventDefault();
      done(mode === 'input' ? $('dlgInput').value : true);
    };
    $('dlgCancel').onclick = () => done(mode === 'input' ? null : false);
    $('dlgCopy').onclick = async () => {
      $('dlgArea').select();
      try {
        await navigator.clipboard.writeText(value);
        $('dlgCopy').textContent = 'コピーしました';
      } catch {
        document.execCommand?.('copy');
      }
      setTimeout(() => ($('dlgCopy').textContent = 'コピー'), 1500);
    };
    modal.onkeydown = (e) => {
      if (e.key === 'Escape') done(mode === 'input' ? null : false);
    };
  });
}
