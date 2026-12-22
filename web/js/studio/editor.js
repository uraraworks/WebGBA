// エディタ層: Monaco Editor（web/vendor/monaco, MIT）を AMD ローダで読み込む。
// 読み込めない場合はハイライトなしの textarea にフォールバックする（機能は大幅に減る。STATUS参照）。

const MONACO_BASE = new URL('../../vendor/monaco/vs', import.meta.url).href;

/** 拡張子 → Monaco 言語ID。重いワーカーを除外しているため json/css/html/ts は plaintext で開く */
export function languageFor(path) {
  const ext = (path.split('.').pop() || '').toLowerCase();
  return ({ c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', cc: 'cpp', md: 'markdown', py: 'python', ini: 'ini', mak: 'plaintext' })[ext] || 'plaintext';
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`読み込み失敗: ${src}`));
    document.head.appendChild(s);
  });
}

export async function loadMonaco() {
  await loadScript(`${MONACO_BASE}/loader.js`);
  window.require.config({ paths: { vs: MONACO_BASE } });
  return new Promise((resolve, reject) => window.require(['vs/editor/editor.main'], () => resolve(window.monaco), reject));
}

/**
 * 共通インタフェース
 *  open(path, text)  / setText(path, text) / close(path) / rename(old, new) / getText(path)
 *  setMarkers(path, diags) / clearMarkers() / reveal(path, line, col) / onChange(fn(path, text)) / onCursor(fn(ln, col))
 *  addCommand(keys, fn) / layout() / kind
 */
export async function createEditor(host, { onBuild, onSave } = {}) {
  try {
    const monaco = await loadMonaco();
    return monacoEditor(monaco, host, { onBuild, onSave });
  } catch (e) {
    console.warn('Monaco を読み込めないため簡易エディタを使います:', e);
    return fallbackEditor(host);
  }
}

function monacoEditor(monaco, host, { onBuild, onSave }) {
  const editor = monaco.editor.create(host, {
    model: null,
    theme: 'vs-dark',
    automaticLayout: true,
    fontSize: 13,
    tabSize: 2,
    insertSpaces: true,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    renderWhitespace: 'selection',
  });
  const models = new Map();
  const listeners = [];
  let cursorFn = () => {};
  let silent = false;
  const uri = (p) => monaco.Uri.parse('file:///' + p.split('/').map(encodeURIComponent).join('/'));

  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyB, () => onBuild?.());
  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => onSave?.());
  editor.onDidChangeCursorPosition((e) => cursorFn(e.position.lineNumber, e.position.column));

  const model = (path, text) => {
    let m = models.get(path);
    if (!m) {
      m = monaco.editor.createModel(text, languageFor(path), uri(path));
      m.onDidChangeContent(() => {
        if (!silent) listeners.forEach((fn) => fn(path, m.getValue()));
      });
      models.set(path, m);
    }
    return m;
  };
  return {
    kind: 'Monaco Editor',
    monaco,
    editor,
    open(path, text) {
      const m = model(path, text);
      if (editor.getModel() !== m) editor.setModel(m);
      editor.focus();
    },
    setText(path, text) {
      const m = models.get(path);
      if (!m || m.getValue() === text) return;
      silent = true;
      m.pushEditOperations([], [{ range: m.getFullModelRange(), text }], () => null);
      silent = false;
    },
    getText: (path) => models.get(path)?.getValue(),
    close(path) {
      const m = models.get(path);
      if (!m) return;
      if (editor.getModel() === m) editor.setModel(null);
      m.dispose();
      models.delete(path);
    },
    rename(oldPath, newPath) {
      const m = models.get(oldPath);
      if (!m) return;
      const text = m.getValue();
      const wasActive = editor.getModel() === m;
      this.close(oldPath);
      const n = model(newPath, text);
      if (wasActive) editor.setModel(n);
    },
    setMarkers(path, diags) {
      const m = models.get(path);
      if (!m) return;
      monaco.editor.setModelMarkers(m, 'gcc', diags.map((d) => ({
        startLineNumber: Math.max(1, d.line), startColumn: d.column, endLineNumber: Math.max(1, d.line), endColumn: 1000,
        message: d.message,
        severity: d.severity === 'error' ? monaco.MarkerSeverity.Error : d.severity === 'warning' ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Info,
      })));
    },
    clearMarkers() {
      for (const m of models.values()) monaco.editor.setModelMarkers(m, 'gcc', []);
    },
    reveal(line, column = 1) {
      editor.revealLineInCenter(line);
      editor.setPosition({ lineNumber: line, column });
      editor.focus();
    },
    position: () => editor.getPosition(),
    onChange: (fn) => listeners.push(fn),
    onCursor: (fn) => { cursorFn = fn; },
    hasModel: (path) => models.has(path),
    layout: () => editor.layout(),
  };
}

/** Monaco が使えない場合の最小エディタ（シンタックスハイライト・検索UIなし） */
function fallbackEditor(host) {
  const ta = document.createElement('textarea');
  ta.className = 'fallback-editor';
  ta.spellcheck = false;
  host.appendChild(ta);
  const texts = new Map();
  const listeners = [];
  let current = null;
  let cursorFn = () => {};
  const cursor = () => {
    const before = ta.value.slice(0, ta.selectionStart).split('\n');
    cursorFn(before.length, before.at(-1).length + 1);
  };
  ta.addEventListener('input', () => {
    if (current === null) return;
    texts.set(current, ta.value);
    listeners.forEach((fn) => fn(current, ta.value));
  });
  ta.addEventListener('keyup', cursor);
  ta.addEventListener('click', cursor);
  return {
    kind: '簡易エディタ（Monaco読み込み失敗）',
    open(path, text) {
      if (!texts.has(path)) texts.set(path, text);
      current = path;
      ta.value = texts.get(path);
      ta.focus();
    },
    setText(path, text) {
      texts.set(path, text);
      if (current === path) ta.value = text;
    },
    getText: (path) => texts.get(path),
    close(path) {
      texts.delete(path);
      if (current === path) { current = null; ta.value = ''; }
    },
    rename(o, n) {
      if (!texts.has(o)) return;
      texts.set(n, texts.get(o));
      texts.delete(o);
      if (current === o) current = n;
    },
    setMarkers() {},
    clearMarkers() {},
    reveal(line) {
      const lines = ta.value.split('\n');
      const pos = lines.slice(0, line - 1).reduce((a, l) => a + l.length + 1, 0);
      ta.focus();
      ta.setSelectionRange(pos, pos + (lines[line - 1] || '').length);
      cursor();
    },
    position: () => null,
    onChange: (fn) => listeners.push(fn),
    onCursor: (fn) => { cursorFn = fn; },
    hasModel: (path) => texts.has(path),
    layout() {},
  };
}
