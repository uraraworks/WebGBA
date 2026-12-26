// WebGBA Studio（v0.2）: ファイルツリー / タブ付きエディタ / プレビュー / コンソール
import { Project, buildTree, isTextPath, normalizePath, romTitle } from './project.js';
import { saveProject, loadProject, listProjects, deleteProject } from './store.js';
import { createZip, readZip } from './zip.js';
import { encodeProject, decodeProject, encodeRomFragment, MAX_FRAGMENT } from './share.js';
import { parseDiagnostics } from './diagnostics.js';
import { createEditor } from './editor.js';
import { showAsset } from './assets.js';
import { attachSplitters, dialog } from './ui.js';
import { WebGBAPlayer } from '../player.js';
import { attachInput } from '../input.js';
import { attachScaler } from '../screen.js';
import { storage } from '../storage.js';

const $ = (id) => document.getElementById(id);
const LAST_KEY = 'webgba:studio:last';
const SAMPLE = 'studio/samples/sprite-demo/';
const enc = new TextEncoder();
const dec = new TextDecoder();

// ---------------- 状態 ----------------
let project = null;
let tabs = [];
let active = null;
let selected = null;
const collapsed = new Set();
const dirty = new Set(); // IndexedDB 未保存のファイル
let saveTimer = null;
let saving = null;
let lastSavedAt = null;
let lastRom = null;
let diagnostics = [];
const results = { builds: [] }; // テスト・計測用

// ---------------- 初期化 ----------------
const editor = await createEditor($('editorHost'), { onBuild: () => build(), onSave: () => saveNow() });
$('editorKind').textContent = editor.kind;
editor.onChange((path, text) => {
  if (project?.has(path)) project.setText(path, text);
});
editor.onCursor((ln, col) => ($('cursorPos').textContent = `行 ${ln}, 列 ${col}`));

const player = new WebGBAPlayer({ canvas: $('screen') });
attachScaler($('screen'), $('screenBox'), () => 'auto');
attachInput($('preview'), player); // プレビューにフォーカスがある時だけキーを受ける
$('preview').addEventListener('pointerdown', () => {
  player.resumeAudio();
  $('screen').focus({ preventScroll: true });
});
attachSplitters(document.documentElement, () => editor.layout());
setInterval(() => {
  if (player.romKey) $('fpsStatus').textContent = `${player.stats().fps} fps`;
}, 500);

const worker = new Worker(new URL('../build/worker.js', import.meta.url), { type: 'module' });
let seq = 0;
const pending = new Map();
worker.onmessage = (e) => {
  const p = pending.get(e.data.id);
  if (!p) return;
  if (e.data.type === 'progress') $('buildStatus').textContent = e.data.message;
  else {
    pending.delete(e.data.id);
    if (e.data.type === 'done') p.resolve(e.data.result);
    else p.reject(new Error(e.data.error));
  }
};
const callWorker = (msg) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  worker.postMessage({ id, ...msg });
});

// ---------------- プロジェクト ----------------
function setProject(p, openPaths = []) {
  for (const t of [...tabs]) editor.close(t);
  tabs = [];
  active = null;
  selected = null;
  dirty.clear();
  diagnostics = [];
  editor.clearMarkers();
  renderProblems();
  project = p;
  project.addEventListener('change', onProjectChange);
  storage.setItem(LAST_KEY, p.id);
  $('projectName').textContent = p.name;
  document.title = `${p.name} - WebGBA Studio`;
  renderTree();
  renderTabs();
  showView();
  for (const path of openPaths) if (project.has(path)) openFile(path);
  refreshProjectList();
}

function onProjectChange(e) {
  const d = e.detail;
  if (d.type === 'rename') {
    for (const [o, n] of d.moves) {
      editor.rename(o, n);
      tabs = tabs.map((t) => (t === o ? n : t));
      if (active === o) active = n;
      if (selected === o) selected = n;
      if (dirty.delete(o)) dirty.add(n);
    }
  } else if (d.type === 'delete') {
    for (const p of d.paths) closeTab(p, true);
  } else if (d.path) {
    const wasDirty = dirty.has(d.path);
    dirty.add(d.path);
    const f = project.get(d.path);
    if (f.kind === 'text' && editor.hasModel(d.path)) editor.setText(d.path, f.data); // 外部からの更新（取り込み等）を反映
    if (d.type === 'update' && wasDirty) {
      scheduleSave();
      return; // 入力のたびにツリー/タブを作り直さない
    }
  }
  renderTree();
  renderTabs();
  scheduleSave();
}

function scheduleSave() {
  $('saveStatus').textContent = '● 未保存の変更';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 500);
}
async function saveNow() {
  clearTimeout(saveTimer);
  if (!project) return;
  const version = project.version;
  const snapshot = new Set(dirty);
  saving = saveProject(project.toJSON());
  try {
    await saving;
    if (project.version === version) dirty.clear();
    else for (const p of snapshot) dirty.delete(p);
    lastSavedAt = new Date();
    $('saveStatus').textContent = dirty.size ? '● 未保存の変更' : `✓ 保存済み（IndexedDB）${lastSavedAt.toLocaleTimeString()}`;
    renderTabs();
    renderTree();
  } catch (e) {
    $('saveStatus').textContent = `保存失敗: ${e.message || e}`;
    $('saveStatus').classList.add('bad');
  } finally {
    saving = null;
  }
  if (project.version !== version) scheduleSave();
}

async function refreshProjectList() {
  const list = await listProjects();
  if (project && !list.some((p) => p.id === project.id)) list.unshift({ id: project.id, name: project.name });
  $('projectSelect').innerHTML = list.map((p) => `<option value="${p.id}"${p.id === project?.id ? ' selected' : ''}>${escapeHtml(p.name)}</option>`).join('');
}

async function fetchSample() {
  const manifest = await (await fetch(SAMPLE + 'manifest.json')).json();
  const files = await Promise.all(manifest.files.map(async (path) => {
    const res = await fetch(SAMPLE + path);
    if (!res.ok) throw new Error(`サンプルの取得に失敗: ${path}`);
    return isTextPath(path) ? { path, kind: 'text', data: await res.text() } : { path, kind: 'binary', data: new Uint8Array(await res.arrayBuffer()) };
  }));
  return { name: manifest.name, files, open: manifest.open };
}
async function openSample() {
  const s = await fetchSample();
  const p = new Project({ name: s.name, files: s.files });
  setProject(p, s.open);
  await saveNow();
  log(`サンプル「${s.name}」を開きました。▶ ビルド＆実行 (Ctrl+B) で動かせます。`, 'ok');
}
async function newProject() {
  const name = await dialog({ title: '新規プロジェクト', text: 'プロジェクト名', mode: 'input', value: 'my-game' });
  if (!name) return;
  const [mainC, gbaH] = await Promise.all(['devkit/c-min/main.c', 'devkit/c-min/gba.h'].map(async (u) => (await fetch(u)).text()));
  setProject(new Project({ name, files: [{ path: 'src/main.c', kind: 'text', data: mainC }, { path: 'include/gba.h', kind: 'text', data: gbaH }] }), ['src/main.c']);
  await saveNow();
}

// ---------------- ファイルツリー ----------------
function renderTree() {
  const ul = $('tree');
  ul.innerHTML = '';
  const make = (nodes, depth, parent) => {
    for (const n of nodes) {
      const li = document.createElement('li');
      const row = document.createElement('div');
      row.className = 'row' + (selected === n.path ? ' selected' : '');
      row.style.paddingLeft = `${4 + depth * 12}px`;
      row.dataset.path = n.path;
      row.setAttribute('role', 'treeitem');
      const isOpen = !collapsed.has(n.path);
      const icon = n.folder ? (isOpen ? '▾' : '▸') : /\.png$/i.test(n.name) ? '🖼' : /\.[ch]$/i.test(n.name) ? 'C' : '·';
      const isDirty = !n.folder && dirty.has(n.path);
      row.innerHTML = `<span class="ico">${icon}</span><span class="name${isDirty ? ' dirty' : ''}">${escapeHtml(n.name)}</span><span class="ops"><button type="button" data-op="rename" title="名前を変更">✎</button><button type="button" data-op="delete" title="削除">✕</button></span>`;
      row.addEventListener('click', (e) => {
        const op = e.target.dataset.op;
        if (op === 'rename') return renameEntry(n.path);
        if (op === 'delete') return deleteEntry(n.path);
        selected = n.path;
        if (n.folder) {
          if (collapsed.has(n.path)) collapsed.delete(n.path);
          else collapsed.add(n.path);
          renderTree();
        } else openFile(n.path);
      });
      row.addEventListener('dblclick', () => renameEntry(n.path));
      li.appendChild(row);
      if (n.folder && isOpen) {
        const sub = document.createElement('ul');
        make(n.children, depth + 1, sub);
        li.appendChild(sub);
      }
      parent.appendChild(li);
    }
  };
  make(buildTree(project.paths()), 0, ul);
}

function currentDir() {
  const base = selected || active || '';
  if (!base) return '';
  if (project.isFolder(base)) return base + '/';
  return base.includes('/') ? base.slice(0, base.lastIndexOf('/') + 1) : '';
}
async function newFile() {
  const name = await dialog({ title: '新しいファイル', text: 'パス（フォルダは / で区切る。例: src/player.c）', mode: 'input', value: currentDir() + 'new.c' });
  if (!name) return;
  try {
    const header = /\.h$/i.test(name) ? `#ifndef ${name.replace(/^.*\//, '').replace(/\W/g, '_').toUpperCase()}\n#define ${name.replace(/^.*\//, '').replace(/\W/g, '_').toUpperCase()}\n\n#endif\n` : '';
    const p = project.create(name, isTextPath(name) || !/\.\w+$/.test(name) ? header : new Uint8Array(0));
    openFile(p);
  } catch (e) {
    log(e.message, 'e');
  }
}
async function renameEntry(path) {
  const to = await dialog({ title: '名前を変更', text: project.isFolder(path) ? 'フォルダの新しいパス（配下のファイルも移動）' : '新しいパス', mode: 'input', value: path });
  if (!to || to === path) return;
  try {
    project.rename(path, to);
    selected = normalizePath(to);
    renderTree();
  } catch (e) {
    log(e.message, 'e');
  }
}
async function deleteEntry(path) {
  const folder = project.isFolder(path);
  const ok = await dialog({ title: '削除', text: folder ? `フォルダ「${path}」と配下のファイルを削除しますか？` : `「${path}」を削除しますか？`, okLabel: '削除' });
  if (!ok) return;
  try {
    project.delete(path);
    if (selected === path) selected = null;
    renderTree();
  } catch (e) {
    log(e.message, 'e');
  }
}
async function addFiles(fileList) {
  for (const f of fileList) {
    const path = currentDir() + f.name;
    const data = new Uint8Array(await f.arrayBuffer());
    try {
      const p = project.put(path, isTextPath(path) ? dec.decode(data) : data);
      log(`追加: ${p} (${data.length} bytes)`);
      openFile(p);
    } catch (e) {
      log(e.message, 'e');
    }
  }
}

// ---------------- タブ / エディタ ----------------
function openFile(path) {
  if (!project.has(path)) return;
  if (!tabs.includes(path)) tabs.push(path);
  active = path;
  selected = path;
  showView();
  renderTabs();
  renderTree();
}
function closeTab(path, removed = false) {
  const i = tabs.indexOf(path);
  if (i < 0) {
    editor.close(path);
    return;
  }
  tabs.splice(i, 1);
  if (removed) editor.close(path);
  if (active === path) active = tabs[Math.min(i, tabs.length - 1)] || null;
  showView();
  renderTabs();
}
function renderTabs() {
  const el = $('tabs');
  el.innerHTML = '';
  for (const t of tabs) {
    const tab = document.createElement('div');
    tab.className = 'tab' + (t === active ? ' active' : '') + (dirty.has(t) ? ' dirty' : '');
    tab.dataset.path = t;
    tab.setAttribute('role', 'tab');
    tab.title = t + (dirty.has(t) ? '（未保存）' : '');
    tab.innerHTML = `<span>${escapeHtml(t.split('/').pop())}</span><span class="dot">●</span><button type="button" class="close" title="閉じる">×</button>`;
    tab.addEventListener('click', (e) => {
      if (e.target.classList.contains('close')) closeTab(t);
      else openFile(t);
    });
    el.appendChild(tab);
  }
}
function showView() {
  const f = active && project.get(active);
  $('emptyView').hidden = !!f;
  $('editorHost').hidden = !f || f.kind !== 'text';
  $('assetView').hidden = !f || f.kind === 'text';
  if (!f) return;
  if (f.kind === 'text') {
    editor.open(active, f.data);
    const d = diagnostics.filter((x) => x.file === active && x.line > 0);
    editor.setMarkers(active, d);
  } else {
    showAsset($('assetView'), { path: active, data: f.data }, importGenerated);
  }
}
function importGenerated(files) {
  for (const f of files) project.put(f.path, f.text);
  log(`取り込み: ${files.map((f) => f.path).join(', ')}（次のビルドから使われます）`, 'ok');
  renderTree();
}
function revealProblem(d) {
  if (!project.has(d.file)) {
    log(`ファイルが見つかりません: ${d.file}`, 'w');
    return;
  }
  openFile(d.file);
  if (d.line > 0) editor.reveal(d.line, d.column);
}

// ---------------- コンソール ----------------
function log(text, cls = '') {
  const out = $('output');
  for (const line of String(text).split('\n')) {
    const div = document.createElement('div');
    if (cls) div.className = cls;
    const d = parseDiagnostics(line)[0];
    if (d && project?.has(d.file)) {
      div.className = d.severity === 'error' ? 'e' : d.severity === 'warning' ? 'w' : cls;
      const a = document.createElement('a');
      a.textContent = line;
      a.title = 'クリックでジャンプ';
      a.addEventListener('click', () => revealProblem(d));
      div.appendChild(a);
    } else div.textContent = line;
    out.appendChild(div);
  }
  out.scrollTop = out.scrollHeight;
}
function renderProblems() {
  const ul = $('problems');
  ul.innerHTML = '';
  for (const d of diagnostics) {
    const li = document.createElement('li');
    li.className = `sev-${d.severity}`;
    li.innerHTML = `${escapeHtml(d.message)}<span class="loc">${escapeHtml(d.file)}${d.line ? `:${d.line}:${d.column}` : ''}</span>`;
    li.addEventListener('click', () => revealProblem(d));
    ul.appendChild(li);
  }
  $('problemCount').textContent = String(diagnostics.filter((d) => d.severity !== 'note').length);
}
function showConsoleTab(name) {
  document.querySelectorAll('.ctab').forEach((b) => b.classList.toggle('active', b.dataset.ctab === name));
  $('output').hidden = name !== 'output';
  $('problems').hidden = name !== 'problems';
}
document.querySelectorAll('.ctab').forEach((b) => b.addEventListener('click', () => showConsoleTab(b.dataset.ctab)));
$('btnClearConsole').addEventListener('click', () => ($('output').innerHTML = ''));

// ---------------- ビルド＆実行 ----------------
let building = false;
async function build() {
  if (building || !project) return;
  building = true;
  $('btnBuild').disabled = true;
  const t0 = performance.now();
  log(`\n▶ ビルド開始: ${project.name}（${Object.keys(project.buildInputs()).filter((p) => p.endsWith('.c')).length} 個の .c）`, 'cmd');
  try {
    const r = await callWorker({ cmd: 'buildProject', files: project.buildInputs(), title: romTitle(project.name) });
    const wall = Math.round(performance.now() - t0);
    log(r.log.trimEnd(), 'cmd');
    diagnostics = parseDiagnostics(r.log);
    editor.clearMarkers();
    for (const file of new Set(diagnostics.map((d) => d.file))) editor.setMarkers(file, diagnostics.filter((d) => d.file === file && d.line > 0));
    renderProblems();
    results.builds.push({ ok: r.ok, wall, timings: r.timings, size: r.rom?.length ?? 0, problems: diagnostics.length });
    if (!r.ok) {
      log(`✖ ビルド失敗（${r.stage}）: エラー ${diagnostics.filter((d) => d.severity === 'error').length} 件。行をクリックでジャンプ`, 'e');
      $('buildStatus').textContent = `✖ ビルド失敗（${r.stage}）`;
      if (diagnostics.length) showConsoleTab('problems');
      return;
    }
    lastRom = r.rom;
    for (const id of ['btnOpenPlayer', 'btnEmbed', 'btnRomDownload']) $(id).disabled = false;
    await player.loadRomBytes(`${project.name}.gba`, r.rom);
    $('btnPause').disabled = false;
    $('btnReset').disabled = false;
    log(`✔ ビルド成功: ${r.rom.length} bytes, ${wall}ms（cc1 合計 ${r.timings.cc1}ms）→ プレビューで実行中`, 'ok');
    $('buildStatus').textContent = `✔ ${r.rom.length} bytes / ${wall}ms`;
    showConsoleTab('output');
    $('screen').focus({ preventScroll: true });
  } catch (e) {
    log(`✖ ${e.message || e}`, 'e');
    results.builds.push({ ok: false, error: String(e.message || e) });
    $('buildStatus').textContent = '✖ ビルドエラー';
  } finally {
    building = false;
    $('btnBuild').disabled = false;
  }
}

// ---------------- zip / 共有 / プレイヤー連携 ----------------
function download(name, bytes, type = 'application/octet-stream') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const safeName = () => project.name.replace(/[^\w.-]+/g, '_') || 'project';
async function exportZip() {
  const entries = project.paths().map((p) => {
    const f = project.get(p);
    return { path: p, data: f.kind === 'text' ? enc.encode(f.data) : f.data };
  });
  const zip = await createZip(entries);
  download(`${safeName()}.zip`, zip, 'application/zip');
  log(`zip書き出し: ${entries.length} ファイル, ${zip.length} bytes`);
  return zip;
}
async function importZip(file) {
  try {
    const entries = await readZip(new Uint8Array(await file.arrayBuffer()));
    // 単一のトップフォルダに包まれている zip は中身を直下に展開
    const tops = new Set(entries.map((e) => e.path.split('/')[0]));
    const strip = tops.size === 1 && entries.every((e) => e.path.includes('/')) ? [...tops][0].length + 1 : 0;
    const files = entries.map((e) => {
      const path = e.path.slice(strip);
      return isTextPath(path) ? { path, kind: 'text', data: dec.decode(e.data) } : { path, kind: 'binary', data: e.data };
    });
    const p = new Project({ name: file.name.replace(/\.zip$/i, ''), files });
    setProject(p, files.filter((f) => /\.c$/.test(f.path)).slice(0, 1).map((f) => f.path));
    await saveNow();
    log(`zip読み込み: ${files.length} ファイル → 新しいプロジェクト「${p.name}」`, 'ok');
  } catch (e) {
    log(`zip読み込み失敗: ${e.message || e}`, 'e');
  }
}
async function shareLink() {
  const r = await encodeProject(project.toJSON());
  if (!r.ok) {
    await dialog({ title: '共有リンク', text: `プロジェクトが大きすぎます（エンコード後 ${r.length} 文字 / 上限 ${MAX_FRAGMENT} 文字）。zip書き出しを使ってください。` });
    return null;
  }
  const url = `${location.origin}${location.pathname}#${r.fragment}`;
  await dialog({ title: '共有リンク', text: `このURLを開くとプロジェクトが複製されます（${r.length} 文字、元 ${r.rawBytes} バイト。上限 ${MAX_FRAGMENT} 文字）。`, mode: 'show', value: url });
  return url;
}
function romUrl(page, extra = '') {
  const r = encodeRomFragment(lastRom);
  if (!r.ok) return null;
  return new URL(`${page}${extra}#${r.fragment}`, location.href).href;
}
async function openInPlayer() {
  const url = romUrl('index.html');
  if (!url) {
    await dialog({ title: 'プレイヤーで開く', text: `ROMが大きすぎてURLに入りません（上限 ${MAX_FRAGMENT} 文字）。「ROM保存」でダウンロードしてプレイヤーにドロップしてください。` });
    return;
  }
  window.open(url, '_blank', 'noopener');
}
async function embedCode() {
  const url = romUrl('embed.html', '?autoplay=1');
  if (!url) {
    await dialog({ title: '埋め込みコード', text: 'ROMが大きすぎてURLに入りません。ROMを保存してサーバに置き、embed.html?rom=URL を使ってください。' });
    return;
  }
  const code = `<iframe src="${url}"\n  width="480" height="350" allow="autoplay; fullscreen; gamepad" style="border:0"></iframe>`;
  await dialog({ title: '埋め込みコード', text: 'ROMをURLに含めた iframe です（このサーバが公開されている必要があります）。ROMをサーバに置く場合は embed.html?rom=ROMのURL を使えます。', mode: 'show', value: code });
}

// ---------------- ボタン ----------------
$('btnBuild').addEventListener('click', () => build());
$('btnNewFile').addEventListener('click', () => newFile());
$('uploadFile').addEventListener('change', (e) => {
  addFiles([...e.target.files]);
  e.target.value = '';
});
$('btnZipExport').addEventListener('click', () => exportZip());
$('zipFile').addEventListener('change', (e) => {
  if (e.target.files[0]) importZip(e.target.files[0]);
  e.target.value = '';
});
$('btnShare').addEventListener('click', () => shareLink());
$('btnOpenPlayer').addEventListener('click', () => openInPlayer());
$('btnEmbed').addEventListener('click', () => embedCode());
$('btnRomDownload').addEventListener('click', () => lastRom && download(`${safeName()}.gba`, lastRom));
$('btnSample').addEventListener('click', () => openSample());
$('btnNewProject').addEventListener('click', () => newProject());
$('btnRenameProject').addEventListener('click', async () => {
  const name = await dialog({ title: 'プロジェクト名を変更', mode: 'input', value: project.name });
  if (!name) return;
  project.name = name.trim() || project.name;
  $('projectName').textContent = project.name;
  scheduleSave();
  refreshProjectList();
});
$('btnDeleteProject').addEventListener('click', async () => {
  if (!(await dialog({ title: 'プロジェクトを削除', text: `「${project.name}」を IndexedDB から削除しますか？（元に戻せません。必要なら先に zip 書き出し）`, okLabel: '削除' }))) return;
  await deleteProject(project.id);
  const rest = await listProjects();
  if (rest.length) await switchProject(rest[0].id);
  else await openSample();
});
$('projectSelect').addEventListener('change', (e) => switchProject(e.target.value));
async function switchProject(id) {
  await saveNow();
  const json = await loadProject(id);
  if (json) setProject(new Project(json));
}
$('btnPause').addEventListener('click', () => {
  if (player.paused) player.resume();
  else player.pause();
  $('btnPause').textContent = player.paused ? '▶' : '⏸';
});
$('btnReset').addEventListener('click', () => player.reset());
$('btnMute').addEventListener('click', () => {
  player.setMuted(!player.muted);
  $('btnMute').textContent = player.muted ? '🔇' : '🔊';
});
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
    e.preventDefault();
    build();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    saveNow();
  }
});
addEventListener('beforeunload', () => saveNow());

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

// ---------------- 起動 ----------------
async function start() {
  await player.init();
  const shared = location.hash.includes('project=') ? await decodeProject(location.hash).catch((e) => {
    log(`共有リンクを読み込めません: ${e.message}`, 'e');
    return null;
  }) : null;
  if (shared) {
    history.replaceState(null, '', location.pathname + location.search);
    const p = new Project({ name: `${shared.name}（共有）`, files: shared.files });
    setProject(p, shared.files.filter((f) => /\.c$/.test(f.path)).slice(0, 1).map((f) => f.path));
    await saveNow();
    log(`共有リンクからプロジェクト「${p.name}」を作成しました（${shared.files.length} ファイル）`, 'ok');
  } else {
    const last = storage.getItem(LAST_KEY);
    const json = last && (await loadProject(last));
    if (json) {
      setProject(new Project(json), json.files.filter((f) => /main\.c$/.test(f.path)).slice(0, 1).map((f) => f.path));
      $('saveStatus').textContent = '✓ IndexedDB から復元';
    } else await openSample();
  }
  const probe = await fetch('vendor/toolchain/cc1-arm.mjs', { method: 'HEAD' }).catch(() => null);
  if (!probe || !probe.ok) {
    $('btnBuild').disabled = true;
    log('ツールチェーン未配置のためビルドできません。npm install → npm run fetch:toolchain を実行してください（README参照）。', 'e');
  }
  window.studio.ready = true;
}

window.studio = {
  get project() { return project; }, editor, player, results, build, openFile, saveNow, exportZip, importZip, shareLink,
  get dirty() { return [...dirty]; }, get diagnostics() { return diagnostics; }, get lastRom() { return lastRom; }, romUrl, ready: false,
};
start().catch((e) => {
  console.error(e);
  log(`起動に失敗しました: ${e.message || e}`, 'e');
});
