# STATUS (WebGBA v0.2 / スタジオ追加)

最終更新: 2026-12-22

# v0.2: スタジオ（BRIEF-STUDIO.md）

## 完了
- [x] `web/studio.html`: 左ファイルツリー / 中央タブ付きエディタ / 右プレビュー＋コンソール（出力・問題）/ ステータスバー。3 本のスプリッタでリサイズ（localStorage に保持）
- [x] エディタ: Monaco Editor 0.58.0（MIT）を同梱（`web/vendor/monaco/vs`、111 ファイル 5.59MiB。ts/css/html/json ワーカーと nls を除外）。C ハイライト、行番号、検索、未保存表示（タブ/ツリーの●、ステータスバー）、Ctrl+B/Ctrl+S。読込失敗時は textarea にフォールバック（未テスト）
- [x] プロジェクト: 複数ファイルの作成/改名/削除（フォルダ単位も）、IndexedDB 自動保存（500ms デバウンス）と起動時復元、複数プロジェクト切替、zip 書き出し/読み込み（自前実装）
- [x] 同梱サンプル `sprite-demo`（.c×3 / .h×3 / PNG）。初回起動で開き、そのままビルドして動く
- [x] ビルド: v0.1 の Wasm gcc で全 .c をコンパイル→リンク（`buildProject`）。ログ表示、gcc/ld の診断を解析して問題パネル・Monaco マーカー、クリックで行ジャンプ、成功時はプレビューで即実行
- [x] PNG: アップロード→元画像/復元画像/タイル一覧/パレットのプレビュー→「C配列として取り込む」（png2gba の JS 版。Python 版と出力がバイト一致）
- [x] 共有: `studio.html#project=`（上限 65,536 文字）、「プレイヤーで開く」（`index.html#rom=`）、「埋め込みコード」（`embed.html?autoplay=1#rom=`）。プレイヤー/埋め込み側に `#rom=` 対応を追加
- [x] `licenses.html` に Monaco を追記、README にスタジオの章・制限を追記

## 途中で見つけて直した不具合
- **ROM 読込前は mGBA(SDL) がページ全体の keypress を preventDefault していた**ため、スタジオのエディタに文字を打てなかった（矢印キーは効くので気付きにくい）。`player.init()` 直後に `toggleInput(false)` するよう修正。v0.1 の build.html の textarea も、初回ビルド前は同じ影響を受けていたはず。
- ビルド: cc1 の出力先フォルダが無いと失敗 → mkdirp。Emscripten グルーが `process.exitCode` を書き換えて node --test が失敗扱い → 退避・復元。

## テスト結果（2026-12-22 最終実行）
- `npm.cmd test`: **22 件中 22 合格**（v0.1 の 12 件 + スタジオ 10 件: zip/CRC と Python zipfile との相互運用、共有エンコードと上限、gcc 診断の解析、プロジェクト操作、png2gba JS の往復と Python 版との出力一致（4 ケース + サンプル）、Node 上でのマルチファイルビルド・複数ファイルのエラー・未定義参照）
- `npm.cmd run test:studio`（ヘッドレス Chromium）: **16 項目中 16 合格、コンソール error/pageerror 0 件**（warning 10 件はコア由来の ScriptProcessorNode 非推奨と WebGL の GPU stall）
  1. 初回起動でサンプル・Monaco・ツリー・タブ・IndexedDB 保存
  2. Monaco にキー入力で `BG_COLOR` を変更 → タブ●/「未保存」→ 自動保存で消える
  3. Ctrl+F 検索で一致件数（3 of 3）
  4. ビルド＆実行 → 画素確認（背景 = 編集後の赤 255,0,0、ボール本体 255,206,33）
  5. プレビューでキー操作（→で x 112→152、X=A で青パレット 123,148,140）
  6. プレビューの fps（5 秒）
  7. コンパイルエラー → 問題パネル（main.c:21）→ 別ファイルを開いた状態からクリックで main.c:21 へジャンプ → 行削除して再ビルド成功
  8. リロード後 IndexedDB から全ファイル一致で復元
  9. zip 書き出し → 読み込みで新プロジェクト、全ファイル一致、そのままビルド成功
  10. 緑のボール PNG をアップロード → 復元画像の差分 0/256 画素 → 取り込み → 再ビルドで画面のボールが緑（33,231,66）
  11. 共有リンクを別タブで開くと全ファイル一致で複製（フラグメント 3,607 文字）
  12. 「プレイヤーで開く」→ index.html#rom= で同じ画素
  13. 埋め込みコードの iframe が起動
  14. 新規ファイル作成 → ビルド対象に入る → フォルダ付きで改名（タブ追従）→ 削除
  15. スプリッタでサイドバー 240→318px、リロード後も保持
  16. コンソールエラー 0
- `npm.cmd run test:browser`（v0.1 の総合テスト）: **15 項目中 15 合格**（回帰なし、error 0）
- 証跡: `docs/evidence/10-studio-open.png` 〜 `15-studio-to-player.png`, `studio-report.json`, `studio-export.zip`, `studio-green-ball.png`

## 実測（ヘッドレス Chromium、Windows 11、ローカル配信）
- スタジオ起動（goto → ready）: 約 **0.39〜0.42 秒**（サンプル取得・Monaco 読込・IndexedDB 保存込み）
- サンプルのビルド（3 ファイル、-O2）: 1 回目 **1.09〜1.14 秒**（cc1 合計 0.96〜1.0 秒、ツールチェーンの取得と Wasm コンパイル込み）、ROM 1,076B
- プレビュー: 5 秒平均 **60.12〜60.17 fps**（Monaco 表示中）。v0.1 プレイヤーは 10 秒平均 60.04 fps
- 共有リンク: サンプル全体で 3,607 文字（上限 65,536）。ROM 1,076B → `#rom=` URL 1,473 文字
- zip: サンプル 8 ファイルで 4,208B
- ※ 実ブラウザ（GUI）・他ブラウザ・モバイルでは未計測

## 既知の制限（v0.2）
- ヘッドレス Chromium 以外（Firefox / Safari / GUI、日本語 IME 入力）は未確認
- ビルドは libc なしの最小構成。`.S`・C++・libtonc 不可。差分ビルドなし（毎回全ファイル）、キャンセル不可
- Monaco はハイライトのみ（言語サーバなし）。JSON/CSS/HTML/TS はプレーンテキスト扱い
- PNG の半透明画素はブラウザのデコード次第でずれる可能性（不透明/完全透明のみテスト）
- 共有はフラグメント 65,536 文字まで（ROM なら約 48KB まで）。IndexedDB はこのブラウザ・オリジン限定。同一プロジェクトの複数タブ同時編集は後勝ち

## 次にやること（v0.2 以降）
- libtonc / newlib のリンク、`.S` と C++、差分ビルド
- 実ブラウザ（Chrome / Firefox / Safari）と IME での手動確認
- URL 上限を超える共有（Gist 等）、音声アセット変換
- 補完（clangd Wasm 等）

---

# v0.1（mGBA コア利用版）の記録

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
