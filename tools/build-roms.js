// 同梱サンプルROMを再生成する: node tools/build-roms.js
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildDemo } from './samples/demo.js';
import { buildInputTest } from './samples/input-test.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'web', 'roms');
fs.mkdirSync(outDir, { recursive: true });

for (const [name, build] of [['webgba-demo.gba', buildDemo], ['input-test.gba', buildInputTest]]) {
  const rom = build();
  const out = path.join(outDir, name);
  fs.writeFileSync(out, rom);
  console.log(`${path.relative(root, out)}: ${rom.length} bytes sha256=${crypto.createHash('sha256').update(rom).digest('hex')}`);
}
