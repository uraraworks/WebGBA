// WebGBAPlayer: mGBA(Wasm, @thenick775/mgba-wasm 1.1.1 非スレッド版)の薄いラッパ。
// - ROMの読み込み（バイト列/File/URL）
// - SRAM等のセーブデータを localStorage に保存・復元、書き出し/読み込み
// - セーブステート1スロット（localStorageにも保存）
// - 音量/ミュート、一時停止、リセット、フレーム統計（FPS/フレーム時間）
// コア自体は改変せず、公開APIと Module.FS だけを使う。
import mGBA from '../vendor/mgba/mgba.js';
import { bytesToBase64, base64ToBytes } from './b64.js';
import { storage as defaultStorage } from './storage.js';

export const BUTTONS = ['a', 'b', 'select', 'start', 'right', 'left', 'up', 'down', 'r', 'l'];
const STATE_SLOT = 0;

export class WebGBAPlayer extends EventTarget {
  constructor({ canvas, storage = defaultStorage, prefix = 'webgba:' }) {
    super();
    this.canvas = canvas;
    this.storage = storage;
    this.prefix = prefix;
    this.core = null;
    this.romKey = null;
    this.romName = null;
    this.paused = false;
    this.volume = 1;
    this.muted = false;
    this.frames = 0;
    this._frameTimes = [];
    this._lastFrameAt = 0;
    this._fpsWindow = [];
    this._saveTimer = null;
  }

  async init() {
    if (this.core) return this;
    // mGBA(SDL2)はcanvasのidを参照する場合があるためidを保証しておく
    if (!this.canvas.id) this.canvas.id = 'canvas';
    this.core = await mGBA({ canvas: this.canvas });
    // コアの FSInit() は使わない。/data を IndexedDB と同期するため、保存が拒否される埋め込み先で起動が止まる。
    // WebGBA はセーブ/ステートを localStorage で管理しているので、メモリ上のフォルダだけで足りる。
    for (const dir of ['', '/games', '/saves', '/states', '/cheats', '/screenshots', '/patches']) this.core.FS.mkdir(`/data${dir}`);
    // ROM読み込み前でも SDL がページ全体の keypress を preventDefault するため、起動直後に止める
    // （止めないとスタジオのエディタ等で文字入力ができない）
    this.core.toggleInput(false);
    this.version = `${this.core.version.projectName} ${this.core.version.projectVersion}`;
    this.dispatchEvent(new CustomEvent('ready', { detail: { version: this.version } }));
    return this;
  }

  // ---------- ROM ----------
  async loadRomFile(file) {
    return this.loadRomBytes(file.name, new Uint8Array(await file.arrayBuffer()));
  }

  async loadRomUrl(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`ROMの取得に失敗しました (${res.status}): ${url}`);
    const name = decodeURIComponent(new URL(url, location.href).pathname.split('/').pop() || 'rom.gba');
    return this.loadRomBytes(name, new Uint8Array(await res.arrayBuffer()));
  }

  async loadRomBytes(name, bytes) {
    await this.init();
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (!['gba', 'gb', 'gbc'].includes(ext)) throw new Error(`未対応の拡張子です: ${name}（.gba/.gb/.gbc）`);
    if (this.romKey) this._persistSaveNow();
    const FS = this.core.FS;
    const key = romKeyFor(name, bytes);
    const base = safeFileBase(key);
    const romPath = `/data/games/${base}.${ext}`;
    const savePath = `/data/saves/${base}.sav`;
    const statePath = `/data/states/${base}.ss${STATE_SLOT}`;

    // localStorage を正としてFS上のセーブ/ステートを揃える
    writeOrRemove(FS, savePath, this._read('save', key));
    writeOrRemove(FS, statePath, this._read('state', key));
    FS.writeFile(romPath, bytes);

    const prev = { romKey: this.romKey, romName: this.romName, paths: this.paths };
    this.romKey = key;
    this.romName = name;
    this.paths = { romPath, savePath, statePath };
    if (!this._startGame(romPath)) {
      Object.assign(this, prev);
      throw new Error(`mGBAがROMを読み込めませんでした: ${name}`);
    }
    this.dispatchEvent(new CustomEvent('romloaded', { detail: { name, key, size: bytes.length } }));
    return { name, key };
  }

  /** コールバックはloadGameで作られるコアに紐づくため、ゲーム起動のたびに登録し直す */
  _startGame(romPath) {
    if (!this.core.loadGame(romPath)) return false;
    // コア(SDL)のキーボード処理を止め、入力は input.js から press/release で渡す
    this.core.toggleInput(false);
    this.core.addCoreCallbacks({
      videoFrameEndedCallback: () => this._onFrame(),
      saveDataUpdatedCallback: () => this._scheduleSavePersist(),
    });
    this.paused = false;
    this._resetStats();
    this._applyVolume();
    return true;
  }

  // ---------- 入力 ----------
  press(button) {
    if (this.core && BUTTONS.includes(button)) this.core.buttonPress(button);
  }
  release(button) {
    if (this.core && BUTTONS.includes(button)) this.core.buttonUnpress(button);
  }

  // ---------- 実行制御 ----------
  pause() {
    if (!this.romKey || this.paused) return;
    this.core.pauseGame();
    this.paused = true;
    this.dispatchEvent(new Event('pausechange'));
  }
  resume() {
    if (!this.romKey || !this.paused) return;
    this.core.resumeGame();
    this.paused = false;
    this._lastFrameAt = 0;
    this.dispatchEvent(new Event('pausechange'));
  }
  reset() {
    if (!this.romKey) return;
    this._persistSaveNow();
    this.core.quickReload();
    this._resetStats();
  }

  // ---------- 音量 ----------
  /** v: 0..1 */
  setVolume(v) {
    this.volume = Math.min(1, Math.max(0, Number(v)));
    this._applyVolume();
  }
  setMuted(m) {
    this.muted = !!m;
    this._applyVolume();
  }
  _applyVolume() {
    if (this.core && this.romKey) this.core.setVolume(this.muted ? 0 : this.volume);
  }
  /** ブラウザの自動再生制限のため、ユーザー操作時に呼ぶ */
  resumeAudio() {
    const ctx = this.core?.SDL2?.audioContext;
    if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
  }

  // ---------- セーブデータ ----------
  getSaveBytes() {
    if (!this.romKey) return null;
    try {
      return this.core.FS.readFile(this.paths.savePath);
    } catch {
      return null;
    }
  }
  _scheduleSavePersist() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this._persistSaveNow(), 100);
  }
  _persistSaveNow() {
    clearTimeout(this._saveTimer);
    const data = this.getSaveBytes();
    if (data && data.length) {
      this._write('save', this.romKey, data);
      this.dispatchEvent(new CustomEvent('saved', { detail: { bytes: data.length } }));
    }
    return data;
  }
  /** 現在のセーブデータ（.sav）を返す。無ければnull */
  exportSave() {
    return this._persistSaveNow() || this._read('save', this.romKey);
  }
  /** .savを取り込み、ゲームを再起動して反映する */
  async importSave(bytes) {
    if (!this.romKey) throw new Error('先にROMを読み込んでください');
    this._write('save', this.romKey, bytes);
    this.core.quitGame();
    this.core.FS.writeFile(this.paths.savePath, bytes);
    if (!this._startGame(this.paths.romPath)) throw new Error('セーブ取り込み後の再起動に失敗しました');
  }
  clearSave() {
    if (!this.romKey) return;
    this.storage.removeItem(this._k('save', this.romKey));
  }

  // ---------- セーブステート（1スロット） ----------
  saveState() {
    if (!this.romKey) throw new Error('ROMが読み込まれていません');
    if (!this.core.saveState(STATE_SLOT)) throw new Error('ステート保存に失敗しました');
    const data = this.core.FS.readFile(this.paths.statePath);
    let persisted = true;
    try {
      this._write('state', this.romKey, data);
    } catch (e) {
      persisted = false; // localStorage容量超過など。メモリ上(FS)には残る
      console.warn('ステートをlocalStorageに保存できませんでした:', e);
    }
    return { bytes: data.length, persisted };
  }
  loadState() {
    if (!this.romKey) throw new Error('ROMが読み込まれていません');
    const stored = this._read('state', this.romKey);
    if (stored) this.core.FS.writeFile(this.paths.statePath, stored);
    else if (!exists(this.core.FS, this.paths.statePath)) return false;
    return this.core.loadState(STATE_SLOT);
  }
  hasState() {
    return !!(this.romKey && (this.storage.getItem(this._k('state', this.romKey)) || exists(this.core.FS, this.paths.statePath)));
  }

  // ---------- 統計 ----------
  _resetStats() {
    this.frames = 0;
    this._frameTimes = [];
    this._fpsWindow = [];
    this._lastFrameAt = 0;
  }
  _onFrame() {
    const now = performance.now();
    this.frames++;
    if (this._lastFrameAt) {
      this._frameTimes.push(now - this._lastFrameAt);
      if (this._frameTimes.length > 120) this._frameTimes.shift();
    }
    this._lastFrameAt = now;
    this._fpsWindow.push(now);
    while (this._fpsWindow.length && now - this._fpsWindow[0] > 1000) this._fpsWindow.shift();
  }
  /** fps: 直近1秒のフレーム数 / frameMs: 直近120フレームの平均と最大の間隔 */
  stats() {
    const t = this._frameTimes;
    const avg = t.length ? t.reduce((a, b) => a + b, 0) / t.length : 0;
    const max = t.length ? Math.max(...t) : 0;
    return { frames: this.frames, fps: this._fpsWindow.length, frameMsAvg: avg, frameMsMax: max, paused: this.paused, rom: this.romName };
  }

  // ---------- storage helpers ----------
  _k(kind, key) {
    return `${this.prefix}${kind}:${key}`;
  }
  _read(kind, key) {
    const v = this.storage.getItem(this._k(kind, key));
    return v ? base64ToBytes(v) : null;
  }
  _write(kind, key, bytes) {
    this.storage.setItem(this._k(kind, key), bytesToBase64(bytes));
  }
}

/** セーブの紐付けキー: GBAはヘッダのタイトル+ゲームコード、それ以外はファイル名。
 *  ROMを作り直してもセーブが引き継がれるよう、内容ハッシュは使わない。 */
export function romKeyFor(name, bytes) {
  if (name.toLowerCase().endsWith('.gba') && bytes.length >= 0xc0) {
    const s = String.fromCharCode(...bytes.subarray(0xa0, 0xb0)).replace(/[^\x20-\x7e]/g, '').trim();
    if (s) return `gba:${s}`;
  }
  return `file:${name}`;
}

export function safeFileBase(key) {
  return key.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 64) || 'rom';
}

function exists(FS, p) {
  try {
    FS.stat(p);
    return true;
  } catch {
    return false;
  }
}
function writeOrRemove(FS, p, data) {
  if (data) FS.writeFile(p, data);
  else if (exists(FS, p)) FS.unlink(p);
}
