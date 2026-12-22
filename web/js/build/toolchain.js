// ブラウザ内Cビルドの最小経路（試作）。
// arm-none-eabi-gcc 14.2 / binutils 2.42 の Wasm ビルド（npm: romdev-platform-gba 0.14.3, GPL-3.0-or-later）の
// cc1 → as → ld → objcopy を1本ずつ callMain で実行する。libc は使わず、自作 crt0 とリンカスクリプトで .gba を作る。
// 同パッケージのグルーは Node 専用ビルド（ENVIRONMENT_IS_NODE=true 固定）なので、ブラウザでは読み込み時に
// その1箇所だけを false に置換して Blob URL から import する（配布ファイル自体は改変しない）。
import { fixHeader } from '../gba-header.js';

export const TOOL_FILES = {
  cc1: 'cc1-arm',
  as: 'arm-none-eabi-as',
  ld: 'arm-none-eabi-ld',
  objcopy: 'arm-none-eabi-objcopy',
};
const CPU = ['-mcpu=arm7tdmi', '-mthumb-interwork'];
const NODE_FLAG = 'var ENVIRONMENT_IS_NODE=true';

/** ブラウザ用ローダ: baseUrl から <tool>.mjs / <tool>.wasm を取得し、コンパイル済みモジュールをキャッシュ */
export function makeBrowserLoader(baseUrl, { onProgress } = {}) {
  const cache = new Map();
  return (tool) => {
    if (!cache.has(tool)) {
      cache.set(tool, (async () => {
        const name = TOOL_FILES[tool];
        onProgress?.(`${name} を取得中…`);
        const [glueRes, wasmRes] = await Promise.all([fetch(`${baseUrl}${name}.mjs`), fetch(`${baseUrl}${name}.wasm`)]);
        if (!glueRes.ok || !wasmRes.ok) throw new Error(`ツールチェーンが見つかりません: ${baseUrl}${name}.(mjs|wasm) — README の「ブラウザ内ビルド」を参照`);
        const glue = await glueRes.text();
        if (!glue.includes(NODE_FLAG)) throw new Error(`想定外のグルー形式です: ${name}.mjs`);
        const patched = glue.replace(NODE_FLAG, 'var ENVIRONMENT_IS_NODE=false');
        const url = URL.createObjectURL(new Blob([patched], { type: 'text/javascript' }));
        const factory = (await import(/* @vite-ignore */ url)).default;
        URL.revokeObjectURL(url);
        onProgress?.(`${name} をコンパイル中…`);
        const module = await WebAssembly.compile(await wasmRes.arrayBuffer());
        return { factory, module };
      })());
    }
    return cache.get(tool);
  };
}

/** 1ツールを新しいインスタンスで実行。files: {パス: 文字列|Uint8Array}, outputs: 読み出すパス */
export async function runTool(loader, tool, argv, files = {}, outputs = []) {
  const { factory, module } = await loader(tool);
  let log = '';
  let exitCode = null;
  const mod = await factory({
    noInitialRun: true,
    print: (s) => { log += s + '\n'; },
    printErr: (s) => { log += s + '\n'; },
    quit: (status, toThrow) => { exitCode = status; throw toThrow; },
    onExit: (status) => { exitCode = status; },
    instantiateWasm(imports, done) {
      WebAssembly.instantiate(module, imports).then((inst) => done(inst, module));
      return {};
    },
  });
  const FS = mod.FS;
  for (const [p, data] of Object.entries(files)) {
    mkdirp(FS, p.slice(0, p.lastIndexOf('/')));
    FS.writeFile(p, data);
  }
  for (const p of outputs) mkdirp(FS, p.slice(0, p.lastIndexOf('/')));
  // Node版グルーはツールの終了コードを process.exitCode に書くため、ホスト側に漏れないよう復元する
  const hostExit = globalThis.process ? globalThis.process.exitCode : undefined;
  try {
    const r = mod.callMain(argv);
    if (exitCode === null) exitCode = typeof r === 'number' ? r : 0;
  } catch (e) {
    if (e && typeof e.status === 'number') exitCode = e.status;
    else {
      log += `\n[${tool}] ${e && e.message ? e.message : e}\n`;
      if (exitCode === null) exitCode = 1;
    }
  } finally {
    if (globalThis.process) globalThis.process.exitCode = hostExit;
  }
  const out = {};
  for (const p of outputs) {
    try {
      out[p] = FS.readFile(p);
    } catch {
      out[p] = null;
    }
  }
  return { exitCode, log, out };
}

function mkdirp(FS, dir) {
  let cur = '';
  for (const part of dir.split('/').filter(Boolean)) {
    cur += '/' + part;
    try { FS.mkdir(cur); } catch { /* exists */ }
  }
}

/**
 * C → .gba。
 * @param {object} a
 * @param {Function} a.loader makeBrowserLoader() 等
 * @param {string} a.source main.c
 * @param {Record<string,string>} a.headers 例 {'gba.h': ...}
 * @param {string} a.crt0 crt0.s
 * @param {string} a.ldScript gba.ld
 * @param {Uint8Array} [a.libgcc] 除算等のランタイム（任意）
 * @param {string} [a.opt] 最適化 (-O2 等)
 * @param {string} [a.title] ROMタイトル
 */
export async function buildC({ loader, source, headers = {}, crt0, ldScript, libgcc = null, opt = '-O2', title = 'WEBGBA C', onStage }) {
  const timings = {};
  let log = '';
  const t0 = now();
  const step = async (name, fn) => {
    onStage?.(name);
    const s = now();
    const r = await fn();
    timings[name] = Math.round(now() - s);
    log += `$ ${name} (exit ${r.exitCode}, ${timings[name]}ms)\n${r.log}`;
    return r;
  };
  const hdrFiles = Object.fromEntries(Object.entries(headers).map(([k, v]) => [`/work/${k}`, v]));

  const cc1 = await step('cc1', () => runTool(loader, 'cc1',
    ['-quiet', ...CPU, opt, '-std=gnu11', '-ffreestanding', '-Wall', '-I', '/work', '/work/main.c', '-o', '/work/main.s'],
    { '/work/main.c': source, ...hdrFiles }, ['/work/main.s']));
  if (cc1.exitCode !== 0 || !cc1.out['/work/main.s']) return fail('cc1');

  const as1 = await step('as(main)', () => runTool(loader, 'as', [...CPU, '-o', '/work/main.o', '/work/main.s'],
    { '/work/main.s': cc1.out['/work/main.s'] }, ['/work/main.o']));
  if (as1.exitCode !== 0) return fail('as');
  const as2 = await step('as(crt0)', () => runTool(loader, 'as', [...CPU, '-o', '/work/crt0.o', '/work/crt0.s'],
    { '/work/crt0.s': crt0 }, ['/work/crt0.o']));
  if (as2.exitCode !== 0) return fail('as');

  const ldFiles = { '/work/gba.ld': ldScript, '/work/crt0.o': as2.out['/work/crt0.o'], '/work/main.o': as1.out['/work/main.o'] };
  const ldArgs = ['-T', '/work/gba.ld', '-o', '/work/main.elf', '/work/crt0.o', '/work/main.o'];
  if (libgcc) {
    ldFiles['/work/libgcc.a'] = libgcc;
    ldArgs.push('/work/libgcc.a');
  }
  const ld = await step('ld', () => runTool(loader, 'ld', ldArgs, ldFiles, ['/work/main.elf']));
  if (ld.exitCode !== 0 || !ld.out['/work/main.elf']) return fail('ld');

  const oc = await step('objcopy', () => runTool(loader, 'objcopy', ['-O', 'binary', '/work/main.elf', '/work/main.gba'],
    { '/work/main.elf': ld.out['/work/main.elf'] }, ['/work/main.gba']));
  const rom = oc.out['/work/main.gba'];
  if (oc.exitCode !== 0 || !rom) return fail('objcopy');

  fixHeader(rom, { title, code: 'ZWCJ' });
  timings.total = Math.round(now() - t0);
  return { ok: true, rom, log, timings };

  function fail(stage) {
    timings.total = Math.round(now() - t0);
    return { ok: false, stage, log, timings };
  }
}

const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const baseOf = (p) => p.slice(p.lastIndexOf('/') + 1);

/**
 * 複数ファイルのプロジェクト → .gba（v0.2 スタジオ用）
 * - 全 .c を cc1 → as、全 .s を as、ld でリンク、objcopy、ヘッダ修正。
 * - crt0.s / *.ld がプロジェクトに無ければ defaults を使う。defaults.headers（gba.h 等）は最後の -I で参照できる。
 * - コンパイルエラーがあっても他の .c は続けてコンパイルし、全エラーをログに出す。
 * @param {object} a
 * @param {Record<string, string|Uint8Array>} a.files プロジェクト相対パス → 内容（.png 等は無視）
 * @param {{crt0:string, ldScript:string, headers?:Record<string,string>}} a.defaults
 */
export async function buildProject({ loader, files, defaults, libgcc = null, opt = '-O2', title = 'WEBGBA', onStage }) {
  const timings = { cc1: 0, as: 0 };
  let log = '';
  const t0 = now();
  const W = '/work/';
  const step = async (label, kind, fn) => {
    onStage?.(label);
    const s = now();
    const r = await fn();
    const ms = Math.round(now() - s);
    timings[kind] = (timings[kind] || 0) + ms;
    log += `$ ${label} (exit ${r.exitCode}, ${ms}ms)\n${r.log.split(W).join('')}`;
    return r;
  };
  const fail = (stage) => {
    timings.total = Math.round(now() - t0);
    return { ok: false, stage, log, timings };
  };

  const paths = Object.keys(files).sort();
  const cFiles = paths.filter((p) => /\.c$/.test(p));
  const sFiles = paths.filter((p) => /\.s$/.test(p));
  if (!cFiles.length) {
    log += 'エラー: .c ファイルがありません\n';
    return fail('setup');
  }
  const unsupported = paths.filter((p) => /\.(S|cpp|cc|cxx)$/.test(p));
  if (unsupported.length) log += `注意: 次のファイルはビルド対象外です（.S/.cpp は未対応）: ${unsupported.join(', ')}\n`;

  const sysHeaders = Object.fromEntries(Object.entries(defaults.headers || {}).map(([k, v]) => [`${W}__sys/${k}`, v]));
  const hdrPaths = paths.filter((p) => /\.(h|inc)$/.test(p));
  const hdrFiles = { ...sysHeaders, ...Object.fromEntries(hdrPaths.map((p) => [W + p, files[p]])) };
  const incDirs = [...new Set(['', ...hdrPaths.map(dirOf)])].map((d) => W + d).map((d) => d.replace(/\/$/, ''));
  const incArgs = [...incDirs, `${W}__sys`].flatMap((d) => ['-I', d]);

  const objects = {};
  let failed = false;
  for (const c of cFiles) {
    const sOut = `${W}__obj/${c}.s`;
    const r = await step(`cc1 ${c}`, 'cc1', () => runTool(loader, 'cc1',
      ['-quiet', ...CPU, opt, '-std=gnu11', '-ffreestanding', '-Wall', ...incArgs, W + c, '-o', sOut],
      { [W + c]: files[c], ...hdrFiles }, [sOut]));
    if (r.exitCode !== 0 || !r.out[sOut]) {
      failed = true;
      continue;
    }
    const oOut = `${W}__obj/${c}.o`;
    const a = await step(`as ${c}`, 'as', () => runTool(loader, 'as', [...CPU, '-o', oOut, sOut], { [sOut]: r.out[sOut] }, [oOut]));
    if (a.exitCode !== 0) failed = true;
    else objects[oOut] = a.out[oOut];
  }
  const asmList = sFiles.map((p) => [p, files[p]]);
  const hasCrt0 = sFiles.some((p) => baseOf(p) === 'crt0.s');
  if (!hasCrt0) asmList.unshift(['__sys/crt0.s', defaults.crt0]);
  const objOrder = [];
  for (const [p, text] of asmList) {
    const oOut = `${W}__obj/${p}.o`;
    const a = await step(`as ${p}`, 'as', () => runTool(loader, 'as', [...CPU, '-o', oOut, W + p], { [W + p]: text }, [oOut]));
    if (a.exitCode !== 0) failed = true;
    else {
      objects[oOut] = a.out[oOut];
      if (baseOf(p) === 'crt0.s') objOrder.unshift(oOut);
      else objOrder.push(oOut);
    }
  }
  if (failed) return fail('compile');
  for (const o of Object.keys(objects)) if (!objOrder.includes(o)) objOrder.push(o);

  const ldPath = paths.find((p) => /\.ld$/.test(p));
  const ldFiles = { ...objects, [`${W}__link.ld`]: ldPath ? files[ldPath] : defaults.ldScript };
  const ldArgs = ['-T', `${W}__link.ld`, '-o', `${W}out.elf`, ...objOrder];
  if (libgcc) {
    ldFiles[`${W}__sys/libgcc.a`] = libgcc;
    ldArgs.push(`${W}__sys/libgcc.a`);
  }
  const ld = await step('ld', 'ld', () => runTool(loader, 'ld', ldArgs, ldFiles, [`${W}out.elf`]));
  if (ld.exitCode !== 0 || !ld.out[`${W}out.elf`]) return fail('ld');
  const oc = await step('objcopy', 'objcopy', () => runTool(loader, 'objcopy', ['-O', 'binary', `${W}out.elf`, `${W}out.gba`],
    { [`${W}out.elf`]: ld.out[`${W}out.elf`] }, [`${W}out.gba`]));
  const rom = oc.out[`${W}out.gba`];
  if (oc.exitCode !== 0 || !rom) return fail('objcopy');
  if (rom.length < 0xc0) {
    log += 'エラー: 出力が GBA ヘッダ長(0xC0)未満です。crt0.s / リンカスクリプトを確認してください\n';
    return fail('objcopy');
  }
  fixHeader(rom, { title, code: 'ZWSJ' });
  timings.total = Math.round(now() - t0);
  return { ok: true, rom, log, timings, files: { c: cFiles.length, s: asmList.length } };
}

function now() {
  return globalThis.performance ? performance.now() : Date.now();
}
