# STATUS (WebGBA v0.1 / mGBAコア利用版)

最終更新: 2026-12-22

## 方針変更（このセッション）
- 自作コア（`src/core/*.js`: CPU/メモリ/BIOS/DMA/IO の途中実装、計1398行）は破棄。フロントエンドとして再利用できるコードは含まれていなかった。
- コアは mGBA の Wasm 版 `@thenick775/mgba-wasm` を使用。

## コアの選定
| 版 | スレッド | 要件 | 判断 |
|---|---|---|---|
| 2.0.0〜2.7.1 (latest) | pthread版（mgba.js に SharedArrayBuffer / em-pthread / new Worker あり） | COOP/COEP（cross-origin isolation）必須（パッケージREADMEに明記） | 不採用（iframe埋め込み時は親ページにも隔離が必要になり、公開・埋め込みの手軽さを損なう） |
| **1.1.1** | 非スレッド（同痕跡なし） | 通常のHTTPで可 | **採用** |

- 1.1.1 の `dist/mgba.js` / `dist/mgba.wasm` を `web/vendor/mgba/` に**無改変**コピー（`SHA256SUMS.txt`、git では `-text` 指定で改行変換なし）。
- 実行時の版表示: `mGBA 0.11-feature/wasm-8585-67036729f`。ソース: github.com/thenick775/mgba (feature/wasm)。
- コアの改変: なし。

## 完了（必須スコープ）
### Webフロントエンド
- [x] ROM ドラッグ＆ドロップ / ファイル選択 / `?rom=URL` 起動
- [x] キー入力（矢印、X/Z=A/B、A/S=L/R、Enter=START、Shift/Backspace=SELECT）。コアのSDLキー処理は無効化し自前で処理
- [x] タッチボタン（十字キーは斜め・スライド対応、マルチタッチ）
- [x] 整数倍スケール（自動/1x〜6x）、フルスクリーン、音量・ミュート
- [x] SRAM等セーブの localStorage 自動保存、.sav 書き出し/読み込み
- [x] セーブステート1スロット（localStorageにも保存）
- [x] 埋め込み: `embed.html`（iframe, クエリで設定）、`webgba-embed.js`（data属性 / `WebGBA.embed()` + postMessage API）、`embed-sample.html`
- [x] デバッグ表示: FPS、フレーム間隔（平均/最大）のオン/オフ
### 開発環境の入口
- [x] 自作サンプルROM（ミニアセンブラ gbasm で生成、956B、MIT）とワンクリック実行
- [x] ブラウザ内ビルド: arm-none-eabi-gcc 14.2 / binutils 2.42 の Wasm 版（npm `romdev-platform-gba@0.14.3`）で C → .gba → 実行まで動作
- [x] devkitPro+libtonc / Butano テンプレートと日本語README（**ビルド未検証**）
- [x] PNG→タイル/パレット/マップ変換 `tools/png2gba.py`（Python標準ライブラリのみ）
### ドキュメント
- [x] 日本語README（使い方・埋め込み・開発の入口・ライセンス表示・既知の制限・次の段階）、`licenses.html`

## テスト結果（最終実行は下の「実測」と同じ回）
- `npm.cmd test`: 12 件中 12 合格（うち1件は Python unittest 6件をまとめて実行し全合格）
  - アセンブラの命令符号化（ARM ARMの規則から手計算した期待値）、サンプルROMの再現性とヘッダ、整数倍・base64・セーブキー、png2gba
- `npm.cmd run test:browser`（ヘッドレスChromium）: 15 項目中 15 合格、コンソール error/pageerror 0件
  1. `?rom=` で起動し描画（背景・四角・カラーバー・起動回数を画素で検証）
  2. キーボード（→で移動、Xで色変更）
  3. タッチボタン（十字キー左・A、マウスのpointerイベントで代用）
  4. 音量スライダー/ミュート → `core.getVolume()` が 0.5 / 0 / 0.5
  5. 整数倍スケール（4種のビューポート + 固定2x）
  6. フルスクリーン切替
  7. ステート保存→移動→読込で位置が戻る
  8. リロード後に localStorage のステートを読込
  9. SRAM が localStorage に保存され、リロードで起動回数 1→2
  10. .sav 書き出し → localStorage 消去（count=1）→ 読み込みで count=3
  11. 10秒間の fps 計測
  12. `embed.html?rom=…&autoplay=1` 単体起動
  13. 埋め込みサンプル: JS API（getStatus / pause / resume / saveState）、data属性（autoplay）、素の iframe（クリックで開始）
  14. ブラウザ内ビルド 2回（C → .gba → 実行、画素検証）
  15. コンソールエラー 0件
- 警告（error ではない）: コア由来の `ScriptProcessorNode is deprecated` と WebGL `GPU stall due to ReadPixels`。件数は report.json。
- 証跡: `docs/evidence/01-main.png` 〜 `07-browser-build.png`, `report.json`

## 実測（ヘッドレス Chromium / playwright-core 1.66.1 同梱版、Windows 11、ローカル配信）
- サンプルROM、メインページ、10秒間: 平均 **60.03 fps**（毎秒 60〜61）、フレーム間隔 平均 16.67ms / 最大 20.8ms
- ブラウザ内ビルド（サンプル main.c、-O2、新規コンテキスト）: 1回目 **1091ms**（cc1 959ms。約32MiBのツールチェーン取得とWasmコンパイルを含む）、2回目 **330ms**（cc1 322ms）、ROM 844B
- 過去の実行でもほぼ同値（fps 60.02〜60.03、ビルド1回目 1041〜1091ms / 2回目 293〜330ms）
- 参考（Node v26.13.1 で同じパイプライン）: 合計 1832ms（cc1 1258ms、初回コンパイル込み）
- ※ 実ブラウザ（GUI）、モバイル、低速回線では未計測。ネットワーク越しの初回ビルドは 32MiB の転送時間が加わる。

## ブラウザ内ビルドの経緯
1. npm で Wasm 版 arm-none-eabi-gcc を探索 → `romdev-platform-gba`（cc1/as/ld/objcopy/objdump + libgcc/newlib/libtonc 等）を発見。`@xpack-dev-tools/arm-none-eabi-gcc` はネイティブバイナリなので対象外。
2. 同梱の `buildGbaC`（Node用）は Windows で `import('C:\…')` の URL スキーム エラーにより失敗。
3. グルーは `ENVIRONMENT_IS_NODE=true` 固定の Node 専用ビルドだが、MEMFS と `callMain` を公開しているため、各ツールを直接呼ぶ最小パイプラインを自作。ブラウザでは読込時にその1箇所を置換し Blob URL から import（配布ファイルは無改変）。
4. GPL のため `web/vendor/toolchain/` は git 管理外、`npm run fetch:toolchain` で生成。

## 既知の制限・未確認
- 互換性は自作ROM 2本（サンプル、ブラウザ内ビルドのC版）のみ確認。
- 実際の音の出力、実機タッチ、実ブラウザでの fps は未確認。
- devkitPro / Butano テンプレートはビルド未検証（環境に無し）。
- 同一オリジンで同じROMを同時に複数動かすとセーブを共有（後勝ち）。
- 詳細は README「既知の制限」。

## 次にやること
README「次の段階」を参照（実ブラウザ計測、ゲームパッド、IndexedDB 保存、2.x オプション、ビルド拡張、テンプレートのCI検証）。
