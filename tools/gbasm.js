// gbasm: GBAサンプルROM生成用のミニARM(ARMv4)アセンブラ。JSのDSLとして命令を並べ、2パスでラベルを解決する。
// 対応: データ処理命令(即値/レジスタ+即値シフト)、MUL、LDR/STR(B)、LDRH/STRH、LDM/STM、B/BL/BX、
//       リテラルプール(ldr rd,=値)、データ(byte/half/word/ascii/align)。Thumbは非対応。
// 目的は「依存ゼロで同梱サンプルを再生成できること」であり、汎用アセンブラではない。

const COND = { eq: 0, ne: 1, cs: 2, hs: 2, cc: 3, lo: 3, mi: 4, pl: 5, vs: 6, vc: 7, hi: 8, ls: 9, ge: 10, lt: 11, gt: 12, le: 13, al: 14 };
const DP = { and: 0, eor: 1, sub: 2, rsb: 3, add: 4, adc: 5, sbc: 6, rsc: 7, tst: 8, teq: 9, cmp: 10, cmn: 11, orr: 12, mov: 13, bic: 14, mvn: 15 };
const SHIFT = { lsl: 0, lsr: 1, asr: 2, ror: 3 };

export function reg(r) {
  if (typeof r === 'number') return r;
  const n = { sp: 13, lr: 14, pc: 15 }[r] ?? (/^r(\d+)$/.test(r) ? Number(r.slice(1)) : NaN);
  if (!(n >= 0 && n <= 15)) throw new Error(`bad register: ${r}`);
  return n;
}

/** 32bit値をARMの「8bit値を偶数ビット右回転」形式に符号化。不可能ならnull */
export function encodeImm(v) {
  v >>>= 0;
  for (let rot = 0; rot < 16; rot++) {
    const x = ((v << (2 * rot)) | (v >>> (32 - 2 * rot))) >>> 0;
    if (x <= 0xff) return (rot << 8) | x;
  }
  return null;
}

/** オペランド2: 数値=即値、'rN'=レジスタ、['rN','lsl',n]=即値シフト付きレジスタ */
function op2(o) {
  if (typeof o === 'number') {
    const e = encodeImm(o);
    if (e === null) throw new Error(`immediate not encodable: 0x${(o >>> 0).toString(16)}`);
    return { i: 1, bits: e };
  }
  if (typeof o === 'string') return { i: 0, bits: reg(o) };
  const [rm, sh, amt] = o;
  if (!(amt >= 0 && amt < 32)) throw new Error(`bad shift amount ${amt}`);
  return { i: 0, bits: (amt << 7) | (SHIFT[sh] << 5) | reg(rm) };
}

export class Asm {
  constructor(base = 0x08000000) {
    this.base = base;
    this.items = []; // {size, emit(addr)->Uint8Array|number}
    this.labels = new Map();
    this.pendingLits = [];
    this.pc = base;
  }

  _push(size, emit) {
    this.items.push({ addr: this.pc, size, emit });
    this.pc += size;
  }
  _word(fn) {
    this._push(4, fn);
  }

  label(name) {
    if (this.labels.has(name)) throw new Error(`duplicate label ${name}`);
    this.labels.set(name, this.pc);
    return this;
  }
  addr(name) {
    if (!this.labels.has(name)) throw new Error(`undefined label ${name}`);
    return this.labels.get(name);
  }

  // ---- データ処理 ----
  dp(op, rd, rn, o, { cond = 'al', s = false } = {}) {
    const opc = DP[op];
    const sBit = s || (opc >= 8 && opc <= 11) ? 1 : 0;
    const { i, bits } = op2(o);
    const word = (COND[cond] << 28) | (i << 25) | (opc << 21) | (sBit << 20) | (reg(rn) << 16) | (reg(rd) << 12) | bits;
    this._word(() => word >>> 0);
    return this;
  }
  mov(rd, o, opt) { return this.dp('mov', rd, 0, o, opt); }
  mvn(rd, o, opt) { return this.dp('mvn', rd, 0, o, opt); }
  add(rd, rn, o, opt) { return this.dp('add', rd, rn, o, opt); }
  sub(rd, rn, o, opt) { return this.dp('sub', rd, rn, o, opt); }
  rsb(rd, rn, o, opt) { return this.dp('rsb', rd, rn, o, opt); }
  and(rd, rn, o, opt) { return this.dp('and', rd, rn, o, opt); }
  orr(rd, rn, o, opt) { return this.dp('orr', rd, rn, o, opt); }
  eor(rd, rn, o, opt) { return this.dp('eor', rd, rn, o, opt); }
  bic(rd, rn, o, opt) { return this.dp('bic', rd, rn, o, opt); }
  cmp(rn, o, opt) { return this.dp('cmp', 0, rn, o, opt); }
  tst(rn, o, opt) { return this.dp('tst', 0, rn, o, opt); }

  /** rd = rm * rs */
  mul(rd, rm, rs, { cond = 'al' } = {}) {
    const w = (COND[cond] << 28) | (reg(rd) << 16) | (reg(rs) << 8) | 0x90 | reg(rm);
    this._word(() => w >>> 0);
    return this;
  }

  // ---- ロード/ストア ----
  _ls(load, byte, rd, rn, off, cond) {
    let w = (COND[cond] << 28) | (1 << 26) | (1 << 24) | (byte << 22) | (load << 20) | (reg(rn) << 16) | (reg(rd) << 12);
    if (typeof off === 'number') {
      if (Math.abs(off) > 0xfff) throw new Error(`offset out of range ${off}`);
      w |= (off >= 0 ? 1 << 23 : 0) | Math.abs(off);
    } else {
      w |= (1 << 25) | (1 << 23) | reg(off);
    }
    this._word(() => w >>> 0);
    return this;
  }
  ldr(rd, rn, off = 0, { cond = 'al' } = {}) { return this._ls(1, 0, rd, rn, off, cond); }
  str(rd, rn, off = 0, { cond = 'al' } = {}) { return this._ls(0, 0, rd, rn, off, cond); }
  ldrb(rd, rn, off = 0, { cond = 'al' } = {}) { return this._ls(1, 1, rd, rn, off, cond); }
  strb(rd, rn, off = 0, { cond = 'al' } = {}) { return this._ls(0, 1, rd, rn, off, cond); }

  _lsh(load, rd, rn, off, cond) {
    if (!(Math.abs(off) <= 0xff)) throw new Error(`halfword offset out of range ${off}`);
    const a = Math.abs(off);
    const w = (COND[cond] << 28) | (1 << 24) | (off >= 0 ? 1 << 23 : 0) | (1 << 22) | (load << 20) |
      (reg(rn) << 16) | (reg(rd) << 12) | ((a >> 4) << 8) | 0xb0 | (a & 0xf);
    this._word(() => w >>> 0);
    return this;
  }
  ldrh(rd, rn, off = 0, { cond = 'al' } = {}) { return this._lsh(1, rd, rn, off, cond); }
  strh(rd, rn, off = 0, { cond = 'al' } = {}) { return this._lsh(0, rd, rn, off, cond); }

  /** ldr rd, =値 / =ラベル名。リテラルは次の pool() でまとめて配置 */
  ldrLit(rd, value, { cond = 'al' } = {}) {
    const lit = { value, addr: null };
    this.pendingLits.push(lit);
    const at = this.pc;
    this._word(() => {
      const off = lit.addr - (at + 8);
      if (lit.addr === null || Math.abs(off) > 0xfff) throw new Error('literal pool out of range (call pool())');
      return ((COND[cond] << 28) | (1 << 26) | (1 << 24) | (off >= 0 ? 1 << 23 : 0) | (1 << 20) | (15 << 16) | (reg(rd) << 12) | Math.abs(off)) >>> 0;
    });
    return this;
  }
  pool() {
    for (const lit of this.pendingLits) {
      lit.addr = this.pc;
      this._word(() => (typeof lit.value === 'string' ? this.addr(lit.value) : lit.value) >>> 0);
    }
    this.pendingLits = [];
    return this;
  }

  /** STMFD sp!,{regs} */
  push(regs) {
    const list = regs.reduce((m, r) => m | (1 << reg(r)), 0);
    this._word(() => ((14 << 28) | (0b100100 << 22) | (1 << 21) | (13 << 16) | list) >>> 0);
    return this;
  }
  /** LDMFD sp!,{regs} */
  pop(regs) {
    const list = regs.reduce((m, r) => m | (1 << reg(r)), 0);
    this._word(() => ((14 << 28) | (0b100010 << 22) | (1 << 21) | (1 << 20) | (13 << 16) | list) >>> 0);
    return this;
  }

  // ---- 分岐 ----
  _b(link, target, cond) {
    const at = this.pc;
    this._word(() => {
      const off = (this.addr(target) - (at + 8)) >> 2;
      return ((COND[cond] << 28) | (0b101 << 25) | (link << 24) | (off & 0xffffff)) >>> 0;
    });
    return this;
  }
  b(target, { cond = 'al' } = {}) { return this._b(0, target, cond); }
  bl(target, { cond = 'al' } = {}) { return this._b(1, target, cond); }
  bx(rm, { cond = 'al' } = {}) {
    const w = (COND[cond] << 28) | 0x012fff10 | reg(rm);
    this._word(() => w >>> 0);
    return this;
  }

  // ---- データ ----
  bytes(arr) {
    const data = Uint8Array.from(arr);
    this._push(data.length, () => data);
    return this;
  }
  ascii(str) { return this.bytes([...Buffer.from(str, 'latin1')]); }
  half(...vals) { return this.bytes(vals.flatMap((v) => [v & 0xff, (v >> 8) & 0xff])); }
  word(...vals) { return this.bytes(vals.flatMap((v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff])); }
  align(n = 4) {
    const pad = (n - ((this.pc - this.base) % n)) % n;
    if (pad) this.bytes(new Array(pad).fill(0));
    return this;
  }

  assemble() {
    if (this.pendingLits.length) throw new Error('unplaced literals: call pool() before assemble()');
    const out = new Uint8Array(this.pc - this.base);
    for (const it of this.items) {
      const v = it.emit(it.addr);
      const o = it.addr - this.base;
      if (typeof v === 'number') {
        out[o] = v & 0xff; out[o + 1] = (v >>> 8) & 0xff; out[o + 2] = (v >>> 16) & 0xff; out[o + 3] = (v >>> 24) & 0xff;
      } else {
        out.set(v, o);
      }
    }
    return out;
  }
}

/** GBAカートリッジヘッダ(0xA0-0xBD)のチェックサムを計算して埋める。ロゴ領域(0x04-0x9F)は触らない */
export function fixHeader(rom, { title = 'WEBGBA', code = 'ZWGJ', maker = '00' } = {}) {
  const put = (off, s, len) => {
    for (let i = 0; i < len; i++) rom[off + i] = i < s.length ? s.charCodeAt(i) : 0;
  };
  put(0xa0, title.toUpperCase(), 12);
  put(0xac, code, 4);
  put(0xb0, maker, 2);
  rom[0xb2] = 0x96;
  rom[0xbd] = headerChecksum(rom);
  return rom;
}

export function headerChecksum(rom) {
  let chk = 0;
  for (let i = 0xa0; i <= 0xbc; i++) chk = (chk - rom[i]) & 0xff;
  return (chk - 0x19) & 0xff;
}
