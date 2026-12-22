// GBAカートリッジヘッダ(0xA0-0xBD)の設定とチェックサム計算（ブラウザ/Node共用、依存なし）。
// ロゴ領域(0x04-0x9F)は触らない。

export function headerChecksum(rom) {
  let chk = 0;
  for (let i = 0xa0; i <= 0xbc; i++) chk = (chk - rom[i]) & 0xff;
  return (chk - 0x19) & 0xff;
}

export function fixHeader(rom, { title = 'WEBGBA', code = 'ZWGJ', maker = '00' } = {}) {
  if (rom.length < 0xc0) throw new Error('ROMがヘッダ長(0xC0)より短い');
  const put = (off, s, len) => {
    for (let i = 0; i < len; i++) rom[off + i] = i < s.length ? s.charCodeAt(i) & 0x7f : 0;
  };
  put(0xa0, title.toUpperCase(), 12);
  put(0xac, code, 4);
  put(0xb0, maker, 2);
  rom[0xb2] = 0x96;
  rom[0xbd] = headerChecksum(rom);
  return rom;
}
