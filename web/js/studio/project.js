// スタジオのプロジェクトモデル（純粋JS、DOM不要）。ファイルはパス→{kind:'text'|'binary', data}。
// フォルダは独立した実体を持たず、パスの "/" から導く。

const TEXT_RE = /(\.(c|h|s|S|ld|inc|txt|md|json|cpp|hpp|mak|ini|csv|cfg|py|js))$|(^|\/)(Makefile|README|LICENSE)$/i;
export const isTextPath = (p) => TEXT_RE.test(p);

/** パスを正規化。不正なら Error */
export function normalizePath(p) {
  const s = String(p).trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/{2,}/g, '/').replace(/\/$/, '');
  if (!s) throw new Error('名前が空です');
  for (const seg of s.split('/')) {
    if (seg === '.' || seg === '..' || !seg) throw new Error(`使えないパスです: ${p}`);
    if (/[<>:"|?*\x00-\x1f]/.test(seg)) throw new Error(`使えない文字が含まれています: ${seg}`);
  }
  if (s.length > 200) throw new Error('パスが長すぎます');
  return s;
}

export class Project extends EventTarget {
  constructor({ id = null, name = 'untitled', files = [] } = {}) {
    super();
    this.id = id || `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    this.name = name;
    this.files = new Map();
    this.version = 0;
    for (const f of files) this.files.set(normalizePath(f.path), { kind: f.kind, data: f.data });
  }

  _emit(type, detail) {
    this.version++;
    this.dispatchEvent(new CustomEvent('change', { detail: { type, ...detail } }));
  }

  paths() {
    return [...this.files.keys()].sort((a, b) => a.localeCompare(b));
  }
  has(p) {
    return this.files.has(p);
  }
  get(p) {
    return this.files.get(p);
  }
  isFolder(p) {
    const pre = p + '/';
    return [...this.files.keys()].some((k) => k.startsWith(pre));
  }

  create(path, data = '', kind = null) {
    const p = normalizePath(path);
    if (this.files.has(p) || this.isFolder(p)) throw new Error(`既に存在します: ${p}`);
    kind = kind || (typeof data === 'string' ? 'text' : 'binary');
    this.files.set(p, { kind, data });
    this._emit('create', { path: p });
    return p;
  }
  /** 既存なら上書き、無ければ作成 */
  put(path, data, kind = null) {
    const p = normalizePath(path);
    kind = kind || (typeof data === 'string' ? 'text' : 'binary');
    const existed = this.files.has(p);
    this.files.set(p, { kind, data });
    this._emit(existed ? 'update' : 'create', { path: p });
    return p;
  }
  setText(path, text) {
    const f = this.files.get(path);
    if (!f) throw new Error(`ありません: ${path}`);
    if (f.data === text) return;
    f.data = text;
    this._emit('update', { path });
  }
  /** ファイルまたはフォルダ（配下全部）の改名。戻り値は [旧, 新] の組の配列 */
  rename(from, to) {
    const src = normalizePath(from);
    const dst = normalizePath(to);
    if (src === dst) return [];
    const moves = [];
    if (this.files.has(src)) {
      moves.push([src, dst]);
    } else if (this.isFolder(src)) {
      for (const k of this.files.keys()) if (k.startsWith(src + '/')) moves.push([k, dst + k.slice(src.length)]);
    } else {
      throw new Error(`ありません: ${src}`);
    }
    for (const [, n] of moves) if (this.files.has(n) || (this.isFolder(n) && !n.startsWith(src + '/'))) throw new Error(`既に存在します: ${n}`);
    for (const [o, n] of moves) {
      this.files.set(n, this.files.get(o));
      this.files.delete(o);
    }
    this._emit('rename', { moves });
    return moves;
  }
  /** ファイルまたはフォルダ配下を削除。削除したパスの配列 */
  delete(path) {
    const p = normalizePath(path);
    const gone = this.files.has(p) ? [p] : [...this.files.keys()].filter((k) => k.startsWith(p + '/'));
    if (!gone.length) throw new Error(`ありません: ${p}`);
    for (const k of gone) this.files.delete(k);
    this._emit('delete', { paths: gone });
    return gone;
  }

  toJSON() {
    return { id: this.id, name: this.name, files: this.paths().map((p) => ({ path: p, ...this.files.get(p) })) };
  }
  /** ビルド用 {path: string|Uint8Array} */
  buildInputs() {
    const o = {};
    for (const [p, f] of this.files) if (/\.(c|h|s|ld|inc)$/.test(p)) o[p] = f.data;
    return o;
  }
  totalBytes() {
    let n = 0;
    for (const f of this.files.values()) n += typeof f.data === 'string' ? new TextEncoder().encode(f.data).length : f.data.length;
    return n;
  }
}

/** パス一覧 → ツリー [{name, path, folder, children}] */
export function buildTree(paths) {
  const root = { children: new Map() };
  for (const p of paths) {
    const segs = p.split('/');
    let node = root;
    segs.forEach((s, i) => {
      const path = segs.slice(0, i + 1).join('/');
      if (!node.children.has(s)) node.children.set(s, { name: s, path, folder: i < segs.length - 1, children: new Map() });
      node = node.children.get(s);
    });
  }
  const toArr = (n) => [...n.children.values()]
    .sort((a, b) => (a.folder !== b.folder ? (a.folder ? -1 : 1) : a.name.localeCompare(b.name)))
    .map((c) => ({ ...c, children: toArr(c) }));
  return toArr(root);
}

/** ROMヘッダ用タイトル（ASCII英数・空白、12文字） */
export function romTitle(name) {
  return (name.toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').trim().slice(0, 12)) || 'WEBGBA';
}
