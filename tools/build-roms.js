// 同梱サンプルROMを再生成する: node tools/build-roms.js
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildDemo } from './samples/demo.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'web', 'roms');
fs.mkdirSync(outDir, { recursive: true });

const rom = buildDemo();
const out = path.join(outDir, 'webgba-demo.gba');
fs.writeFileSync(out, rom);
console.log(`${path.relative(root, out)}: ${rom.length} bytes sha256=${crypto.createHash('sha256').update(rom).digest('hex')}`);
