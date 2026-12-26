# WebGBA 設計メモ

「作って、すぐブラウザで公開できる環境」を目標にした GBA プレイヤーと開発環境です。ここでは、なぜこの作りにしたかと、確認できている範囲をまとめます。使い方は [README.ja.md](../README.ja.md) を参照してください。

## 全体構成

- `web/` は静的ファイルだけで完結します。サーバ側の処理も、特別な HTTP ヘッダも不要です。
- プレイヤー、埋め込み、スタジオのプレビューは、同じ `js/player.js`（mGBA のラッパ）を使います。
- 外部ライブラリは mGBA、Monaco Editor、GCC / binutils だけです。zip、URL 共有、PNG 変換は自前で実装し、圧縮はブラウザ標準の CompressionStream を使います。

## エミュレーションコア

mGBA の Wasm 版 `@thenick775/mgba-wasm` を無改変で同梱しています。

| 版 | スレッド | 条件 | 判断 |
|---|---|---|---|
| 2.0.0〜2.7.1 | あり（pthread） | COOP / COEP（cross-origin isolation）が必須 | 不採用。iframe で埋め込む親ページにも設定が必要になり、手軽に公開できない |
| **1.1.1** | なし | 通常の HTTP で動く | **採用** |

コアの SDL は、ROM の読込前からページ全体の keypress を止めてしまいます。エディタに文字を打てなくなるため、`player.init()` の直後に `toggleInput(false)` で無効にし、キー入力は WebGBA 側で扱います。

## ブラウザ内ビルド

npm の `romdev-platform-gba@0.14.3` に含まれる arm-none-eabi gcc 14.2.0 / binutils 2.42 の Wasm 版を、Web Worker で cc1 → as → ld → objcopy の順に直接呼びます。

- 配布物は Node 専用の設定で作られています。読み込み時に `ENVIRONMENT_IS_NODE=true` の 1 か所だけをメモリ上で `false` に置き換えます。配布ファイルは改変しません。ツールチェーンの版を変えるときは、この置換が効くか確認してください。
- libc なし（`-ffreestanding`）の最小構成です。`web/devkit/c-min/` の自作ヘッダ、スタートアップ、リンカスクリプトと libgcc だけを使います。
- GPL のため git には含めません。公開時に GitHub Actions が `npm run fetch:toolchain` で取得し、サイトに載せます。

## 入力

キーボード、ゲームパッド、バーチャルパッドの押下は、入力元ごとに `ButtonState` で数えます。同じボタンを複数の入力で押しても、全部離すまで押下が続きます。

## 保存

- セーブデータ、ステート、設定は localStorage、スタジオのプロジェクトは IndexedDB に保存します。
- localStorage へのアクセスが拒否される環境では、`js/storage.js` がメモリ上の代替に切り替えます。
- コアの `FSInit()` は `/data` を IndexedDB と同期します。保存を拒否される埋め込み先では起動が止まるため、呼ばずにメモリ上のフォルダだけを作ります。

## 確認できている範囲

ヘッドレス Chromium で、同梱の自作 ROM とブラウザ内でビルドした ROM を動かして確認しています。

| 項目 | 実測（Windows 11、ローカル配信） |
|---|---|
| サンプル ROM の fps（10 秒平均） | 60.03 |
| スタジオのプレビューの fps（5 秒平均） | 60.12〜60.17 |
| サンプルのビルド（3 ファイル、初回） | 1.09〜1.14 秒（取得とコンパイルを含む） |
| 1 ファイルのビルド（2 回目以降） | 約 0.3 秒 |

次のものは**未確認**です。

- 他のホームブリューとの互換性、実際の音の出力
- Firefox / Safari、スマートフォンの実機、実物のゲームパッド、日本語 IME での入力
- `templates/` の devkitPro / Butano 用ひな形のビルド

## テストを書くときの注意

- Playwright の `hasTouch: true` を付けると、Chromium は `pointer: coarse` を返します。マウス主体の端末のテストでは付けないでください。
- CDP の `Input.dispatchTouchEvent` の `touchEnd` には、「離す指」を渡します。
- Emscripten のコードは `process.exitCode` を書き換えます。Node 上で使うときは退避して戻します。
