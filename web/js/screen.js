// 整数倍スケール表示。canvasの内部解像度はコアに任せ、CSSサイズだけを 240x160 の整数倍にする。
export const GBA_W = 240;
export const GBA_H = 160;

/** 収まる最大の整数倍（最低1） */
export function integerScale(availW, availH) {
  return Math.max(1, Math.floor(Math.min(availW / GBA_W, availH / GBA_H)));
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {HTMLElement} box 収める領域
 * @param {() => (number|'auto')} getMode 'auto' か固定倍率
 */
export function attachScaler(canvas, box, getMode) {
  const apply = () => {
    const mode = getMode();
    const fs = document.fullscreenElement && document.fullscreenElement.contains(canvas);
    let n;
    if (mode === 'auto' || fs) {
      const r = box.getBoundingClientRect();
      n = integerScale(r.width, fs ? r.height : Math.max(r.height, window.innerHeight * 0.75));
    } else {
      n = Number(mode);
    }
    canvas.style.width = `${GBA_W * n}px`;
    canvas.style.height = `${GBA_H * n}px`;
    canvas.dataset.scale = String(n);
    return n;
  };
  const ro = new ResizeObserver(apply);
  ro.observe(box);
  document.addEventListener('fullscreenchange', apply);
  window.addEventListener('resize', apply);
  apply();
  return { apply };
}

export async function toggleFullscreen(el) {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await el.requestFullscreen?.({ navigationUI: 'hide' });
}
