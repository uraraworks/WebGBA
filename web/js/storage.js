// localStorage の安全な取得。
// サードパーティ保存の遮断などでアクセス自体が例外になる環境では、メモリ上の代替を返す
// （そのページを閉じるまでは保持され、プレイヤーは動き続ける）。
export function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(String(k)) ? map.get(String(k)) : null),
    setItem: (k, v) => { map.set(String(k), String(v)); },
    removeItem: (k) => { map.delete(String(k)); },
  };
}

/** @param {object} scope 通常は globalThis（テストで差し替える） */
export function resolveStorage(scope = globalThis) {
  try {
    if (scope.localStorage) return scope.localStorage;
  } catch {
    /* アクセス拒否（SecurityError）。下の代替を使う */
  }
  return createMemoryStorage();
}

/** ページ内で共有する保存先 */
export const storage = resolveStorage();
