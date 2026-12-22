// ブラウザ内ビルド用 Web Worker（UIを止めないため）
// cmd: 'warm' | 'build'（v0.1 build.html: 単一 main.c） | 'buildProject'（v0.2 スタジオ: 複数ファイル）
import { buildC, buildProject, makeBrowserLoader, TOOL_FILES } from './toolchain.js';

const TOOLCHAIN = new URL('../../vendor/toolchain/', import.meta.url).href;
const DEVKIT = new URL('../../devkit/c-min/', import.meta.url).href;
let loader = null;
let devkit = null;

async function loadDevkit() {
  const text = async (u) => {
    const r = await fetch(u);
    if (!r.ok) throw new Error(`取得失敗: ${u}`);
    return r.text();
  };
  const [gbaH, crt0, ldScript] = await Promise.all([text(DEVKIT + 'gba.h'), text(DEVKIT + 'crt0.s'), text(DEVKIT + 'gba.ld')]);
  const lib = await fetch(TOOLCHAIN + 'libgcc.a');
  return { headers: { 'gba.h': gbaH }, crt0, ldScript, libgcc: lib.ok ? new Uint8Array(await lib.arrayBuffer()) : null };
}

self.onmessage = async (e) => {
  const { id, cmd } = e.data;
  const progress = (message) => self.postMessage({ id, type: 'progress', message });
  try {
    loader ??= makeBrowserLoader(TOOLCHAIN, { onProgress: progress });
    if (cmd === 'warm') {
      const t0 = performance.now();
      for (const t of Object.keys(TOOL_FILES)) await loader(t);
      devkit ??= await loadDevkit();
      self.postMessage({ id, type: 'done', result: { ms: Math.round(performance.now() - t0) } });
      return;
    }
    devkit ??= await loadDevkit();
    const onStage = (s) => progress(`${s} 実行中…`);
    const r = cmd === 'buildProject'
      ? await buildProject({ loader, files: e.data.files, defaults: devkit, libgcc: devkit.libgcc, opt: e.data.opt || '-O2', title: e.data.title, onStage })
      : await buildC({ loader, source: e.data.source, opt: e.data.opt || '-O2', ...devkit, onStage });
    self.postMessage({ id, type: 'done', result: r }, r.rom ? [r.rom.buffer] : []);
  } catch (err) {
    self.postMessage({ id, type: 'error', error: String(err && err.message ? err.message : err) });
  }
};
