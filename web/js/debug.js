// FPS・フレーム時間の簡易オーバーレイ
export function attachDebug(el, player, { interval = 250 } = {}) {
  let timer = null;
  const render = () => {
    const s = player.stats();
    el.textContent = `FPS ${s.fps}  frame ${s.frameMsAvg.toFixed(2)}ms (max ${s.frameMsMax.toFixed(1)})  #${s.frames}${s.paused ? '  [PAUSED]' : ''}`;
  };
  return {
    set(on) {
      el.hidden = !on;
      clearInterval(timer);
      if (on) {
        render();
        timer = setInterval(render, interval);
      }
    },
    get on() {
      return !el.hidden;
    },
  };
}
