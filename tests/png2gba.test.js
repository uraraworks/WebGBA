// Pythonの png2gba 単体テストを node --test から実行する
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('png2gba (python unittest)', (t) => {
  const py = process.env.PYTHON || 'python';
  // テストファイル自身が tools/ を sys.path に追加する
  const r = spawnSync(py, ['-I', path.join(root, 'tools', 'test_png2gba.py'), '-v'], { encoding: 'utf8' });
  if (r.error && r.error.code === 'ENOENT') {
    t.skip('python が見つかりません');
    return;
  }
  process.stdout.write(r.stderr);
  assert.equal(r.status, 0, 'python unittest failed');
  assert.match(r.stderr, /OK/);
});
