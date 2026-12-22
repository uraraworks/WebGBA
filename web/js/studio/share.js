// URLフラグメントでの共有（小さいプロジェクト / ROM 前提）
// 形式: #project=<base64url(deflate-raw(JSON))>  JSON = {v:1, name, files:[[path, 't'|'b', text|base64]]}
//       #rom=<base64url(ROMバイト列)>（プレイヤー/埋め込み側で読む。圧縮なし）
import { deflateRaw, inflateRaw } from './zip.js';

/** フラグメント全体の上限（文字数）。多くのブラウザはこれより長いURLも扱えるが、
 *  チャット等で共有されたとき途中で切られにくい長さに抑える。 */
export const MAX_FRAGMENT = 64 * 1024;

export function b64urlEncode(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64urlDecode(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** @param {{name:string, files:Array<{path, kind:'text'|'binary', data}>}} project */
export async function encodeProject(project) {
  const files = project.files.map((f) => (f.kind === 'text' ? [f.path, 't', f.data] : [f.path, 'b', b64urlEncode(f.data)]));
  const json = new TextEncoder().encode(JSON.stringify({ v: 1, name: project.name, files }));
  const frag = 'project=' + b64urlEncode(await deflateRaw(json));
  return { fragment: frag, length: frag.length, rawBytes: json.length, ok: frag.length <= MAX_FRAGMENT };
}

export async function decodeProject(fragment) {
  const m = /(?:^|[#&])project=([A-Za-z0-9_-]+)/.exec(fragment);
  if (!m) return null;
  const json = JSON.parse(new TextDecoder().decode(await inflateRaw(b64urlDecode(m[1]))));
  if (json.v !== 1 || !Array.isArray(json.files)) throw new Error('未対応の共有データです');
  return {
    name: String(json.name || 'shared'),
    files: json.files.map(([path, k, d]) => (k === 't' ? { path, kind: 'text', data: d } : { path, kind: 'binary', data: b64urlDecode(d) })),
  };
}

export function encodeRomFragment(rom) {
  const frag = 'rom=' + b64urlEncode(rom);
  return { fragment: frag, length: frag.length, ok: frag.length <= MAX_FRAGMENT };
}
export function decodeRomFragment(hash) {
  const m = /(?:^|[#&])rom=([A-Za-z0-9_-]+)/.exec(hash);
  return m ? b64urlDecode(m[1]) : null;
}
