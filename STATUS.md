# STATUS (WebGBA v0.1 / mGBAコア利用版)

最終更新: 2026-12-22

## 方針変更
- 自作コア（src/core/*.js: CPU/メモリ/BIOS/DMA/IO の途中実装）は破棄。フロントエンドとして再利用できるコードは無かった。
- コアは mGBA の Wasm 版 `@thenick775/mgba-wasm` を使用。

## コアの選定
| 版 | スレッド | 要件 | 判断 |
|---|---|---|---|
| 2.0.0〜2.7.1 (latest) | pthread版 | COOP/COEP（cross-origin isolation）必須 | 不採用（iframe埋め込み時は親ページにも隔離が必要になり、公開・埋め込みの手軽さを損なう） |
| **1.1.1** | 非スレッド（mgba.js に SharedArrayBuffer/pthread の痕跡なし） | 通常のHTTPで可 | **採用** |

- 1.1.1 の `dist/mgba.js` と `dist/mgba.wasm` を `web/vendor/mgba/` に無改変コピー（SHA256SUMS.txt に記録）。
- 確認済み: ヘッドレスChromium・通常HTTP（crossOriginIsolated=false）でコア起動、サンプルROM描画、入力、SRAM生成。

## 進捗
- [x] コア取得・無改変ベンダリング・MPL-2.0本文同梱
- [x] サンプルROM（自作ミニアセンブラ gbasm で生成、956バイト）
- [x] プレイヤーラッパ（ROM読込/セーブ/ステート/音量/統計）
- [ ] メインUI（D&D、ファイル選択、キー、タッチ、整数倍、フルスクリーン、音量、デバッグ表示）
- [ ] 埋め込み（iframe / script）とサンプルページ、ROM URL起動
- [ ] ブラウザ内ビルド検証
- [ ] devkitPro/Butano テンプレート、PNG→タイル変換
- [ ] テスト（単体 / ヘッドレス）
- [ ] README・ライセンス表示

## 実測（暫定）
- ヘッドレスChromium（playwright-core 1.66.1 同梱版、Windows 11）: サンプルROMで 61fps、平均フレーム間隔 16.65ms（約3秒間）。
