# WebGBA v0.1

ブラウザで動く GBA 実行環境と、ホームブリュー開発の入口をまとめた試作です。
エミュレーションには **mGBA（MPL-2.0）の WebAssembly 版**を無改変で使い、WebGBA はその周りのフロントエンド・埋め込み・開発用ツールを提供します。
目的は「作って、すぐブラウザで公開できる環境」の土台です。**商用ROM・BIOS は同梱していません**（mGBA 内蔵の HLE BIOS で動作）。

- 動作確認の範囲と実測値は [STATUS.md](STATUS.md)、証跡（スクリーンショット・report.json）は [docs/evidence/](docs/evidence/) にあります。
- 確認したのは「同梱の自作サンプルROM」と「ブラウザ内ビルドした C の ROM」をヘッドレス Chromium で動かした範囲だけです。市販ソフトやその他のホームブリューとの互換性は検証していません（mGBA 自体の互換性に依存します）。

## 起動方法

必要なもの: Node.js 24 以上（開発時は v26.13.1 で確認）。Windows では `npm` の代わりに `npm.cmd` を使ってください。

```sh
npm.cmd install            # devDependencies（mgba-wasm, playwright-core, romdev-platform-gba）
npm.cmd run serve          # http://127.0.0.1:8080/ で web/ を配信
```

`web/` は静的ファイルだけで完結しています。`npm install` しなくても、`web/` を任意の静的サーバ（GitHub Pages など）に置けばプレイヤーと埋め込みは動きます（ブラウザ内ビルドを除く）。

| ページ | 内容 |
|---|---|
| `index.html` | プレイヤー本体 |
| `embed.html` | 埋め込み用の最小プレイヤー（iframe 用） |
| `embed-sample.html` | 埋め込みのサンプル（iframe / script / JS API） |
| `build.html` | ブラウザ内 C ビルド（試作、要 `npm run fetch:toolchain`） |
| `licenses.html` | ライセンス表示 |

## 使い方（プレイヤー）

- **ROM を読み込む**: 画面に .gba をドラッグ＆ドロップ、または「ROMを開く」。「サンプルを実行」で同梱サンプルが起動します。
- **URL で起動**: `index.html?rom=roms/webgba-demo.gba`（別オリジンの ROM は CORS 許可が必要）。`&debug=1` で FPS 表示。
- **キー操作**

  | GBA | キーボード |
  |---|---|
  | 十字キー | 矢印キー |
  | A / B | X / Z |
  | L / R | A / S |
  | START | Enter |
  | SELECT | Shift / Backspace |

- **タッチボタン**: 「タッチボタン」をオン（タッチ端末では初期値オン）。十字キーは斜め入力・スライド対応、マルチタッチ可。
- **表示**: 倍率は「自動(整数倍)」または 1x〜6x 固定。ドット補間なし。「フルスクリーン」でも整数倍を維持します。
- **音量・ミュート**: スライダーとミュートボタン。ブラウザの自動再生制限のため、音は最初のクリック/キー入力後に鳴ります。
- **セーブデータ**: SRAM 等はゲームが書き込むと自動でこのブラウザの **localStorage** に保存されます（キーは ROM ヘッダのタイトル+ゲームコード。ROM を作り直しても引き継がれます）。
  「書き出し」で `.sav` をダウンロード、「読み込み」（または .sav のドロップ）で取り込み・再起動します。
- **セーブステート**: 1 スロット。「保存」「読込」。localStorage にも保存され、リロード後も読み込めます（容量超過時はそのタブ内のみ保持）。
- **デバッグ表示**: FPS（直近1秒のフレーム数）と、フレーム間隔の平均・最大（直近120フレーム）。

## 埋め込み方法

### iframe

```html
<iframe src="https://YOUR-HOST/embed.html?rom=roms/webgba-demo.gba"
        width="480" height="350" allow="autoplay; fullscreen; gamepad" style="border:0"></iframe>
```

クエリ: `rom`（必須）/ `autoplay=1`（既定はクリックで開始）/ `controls=0` / `touch=auto|1|0` / `debug=1` / `volume=0-100` / `muted=1`。
`rom` は embed.html から見た相対 URL か絶対 URL です。

### script タグ

```html
<script src="https://YOUR-HOST/webgba-embed.js"></script>
<div data-webgba-rom="roms/game.gba" data-webgba-scale="2" data-webgba-autoplay="1"></div>
```

`data-webgba-rom` はホストページ基準で解決されます。属性: `data-webgba-scale` / `data-webgba-autoplay` / `data-webgba-controls="0"`。

### JavaScript API

```js
const p = WebGBA.embed('#target', { rom: 'roms/game.gba', scale: 2, autoplay: true });
p.on('romloaded', (d) => console.log(d));       // ready / romloaded / error / pausechange / '*'
await p.call('pause');                            // resume / reset / setVolume(0.5) / setMuted(true)
await p.call('saveState'); await p.call('loadState');
await p.call('press', 'a'); await p.call('release', 'a');
const s = await p.call('getStatus');              // { fps, frames, frameMsAvg, frameMsMax, paused, rom, version }
```

実体は `embed.html` を iframe で読み込み、`postMessage`（`{webgba:'cmd', id, cmd, args}` → `{webgba:'reply', id, ok, result|error}`）で操作します。
ページごとにコアを iframe で分離しているため、1 ページに複数置けます。

### 公開時の制約

- **特別な HTTP ヘッダは不要**です。採用したコア（`@thenick775/mgba-wasm` **1.1.1**）は非スレッド版で、SharedArrayBuffer / cross-origin isolation を要求しません（通常 HTTP・`crossOriginIsolated=false` で起動を確認）。
- 同パッケージの 2.x（最新 2.7.1）は pthread 版で、`Cross-Origin-Opener-Policy: same-origin` と `Cross-Origin-Embedder-Policy: require-corp` が必須です。iframe 埋め込みでは親ページ側にも隔離が必要になるため、v0.1 では採用していません。
- HTTP(S) で配信してください（`file://` で直接開いた場合は、ブラウザが Wasm/ROM の fetch を拒否するのが一般的です。WebGBA では未検証）。

## 開発の入口

### 1. 同梱サンプル ROM（ワンクリック実行）

`web/roms/webgba-demo.gba`（956 バイト）。本プロジェクトで自作し、JS 製ミニアセンブラ `tools/gbasm.js` で生成しています（ソース: `tools/samples/demo.js`、MIT）。
内容: モード3描画、十字キーで四角が移動、A で色変更＋矩形波 ch1 のビープ、起動回数を SRAM に保存して画面上部に黄色ブロックで表示（セーブ往復の確認用）。

```sh
npm.cmd run build:roms     # 再生成（テストで「コミット済みROM＝ソースからの再生成結果」を検証）
```

ヘッダのロゴ領域は空です（任天堂ロゴデータは同梱しない）。mGBA の HLE BIOS では起動しますが、実機や本物の BIOS では起動しません。実機で動かす場合は devkitPro の `gbafix` で処理してください。

### 2. ブラウザ内ビルド（試作）

`build.html` で C ソースを編集 →「ビルドして実行」で、ブラウザ内（Web Worker）で **cc1 → as → ld → objcopy** を実行し、できた ROM をその場で mGBA で動かします。

```sh
npm.cmd install
npm.cmd run fetch:toolchain   # node_modules/romdev-platform-gba から web/vendor/toolchain/ へ約32MiBをコピー（git管理外）
npm.cmd run serve             # → http://127.0.0.1:8080/build.html
```

- ツールチェーン: npm の `romdev-platform-gba@0.14.3` に含まれる arm-none-eabi **gcc 14.2.0 / binutils 2.42** の Wasm ビルド。
  同パッケージのグルーは Node 専用ビルドのため、ブラウザでは読み込み時に `ENVIRONMENT_IS_NODE=true` の 1 箇所だけを `false` に置換して実行しています（ファイル自体は改変しない）。同パッケージ同梱の Node 用ビルドパイプラインは Windows パスの扱いで失敗したため使わず、各ツールを直接呼ぶ最小パイプライン（`web/js/build/toolchain.js`）を自作しました。
- 構成: libc なし（`-ffreestanding`）。`web/devkit/c-min/` の自作 `gba.h` / `crt0.s` / `gba.ld` と libgcc のみ。ヘッダのチェックサムは JS で設定。
- 実測（ヘッドレス Chromium、ローカル配信、サンプル `main.c`）: 初回 約1.0〜1.1秒（約32MiBの取得と Wasm コンパイルを含む）、2回目以降 約0.3秒。詳細は STATUS.md。
- 本格的な開発（libtonc / Butano / 画像・音声）はローカルの devkitPro を使ってください → [templates/README.md](templates/README.md)。

### 3. ホームブリュー用テンプレート

`templates/devkitpro-tonc/`（C + libtonc）と `templates/butano/`（C++ + Butano）。手順は [templates/README.md](templates/README.md)（日本語）。**作成環境に devkitPro が無いためビルド未検証**です。

### 4. アセット変換（PNG → タイル/パレット）

`tools/png2gba.py`（Python 3 標準ライブラリのみ）。4bpp/8bpp タイル、BGR555 パレット、スプライト用 1D 並べ替え、背景用タイルマップ（重複除去）、C 配列 / バイナリ出力。

```sh
python tools/png2gba.py hero.png -o source/hero --sprite 16x16
```

## テスト

```sh
npm.cmd test                   # 単体テスト（アセンブラ符号化、ROM再現性・ヘッダ、フロント純粋関数、png2gba[Python]）
npm.cmd run install:browser    # 初回のみ: テスト用 Chromium を node_modules 内に取得
npm.cmd run test:browser       # ヘッドレス総合テスト → docs/evidence/ にスクショと report.json
```

## ファイル構成

```
web/                    静的公開ディレクトリ（そのままホスティング可能）
  index.html            プレイヤー
  embed.html            埋め込み用プレイヤー / webgba-embed.js: script埋め込みローダ
  embed-sample.html     埋め込みサンプル
  build.html            ブラウザ内ビルド（試作）
  licenses.html         ライセンス表示
  js/player.js          mGBAラッパ（ROM読込・セーブ・ステート・音量・統計）
  js/input.js           キーボード/タッチ入力    js/screen.js  整数倍スケール/フルスクリーン
  js/app.js, embed-app.js, build-app.js        各ページのUI
  js/build/             ブラウザ内ビルド（toolchain.js: パイプライン, worker.js: Web Worker）
  devkit/c-min/         ブラウザ内ビルド用の gba.h / crt0.s / gba.ld / main.c
  roms/webgba-demo.gba  自作サンプルROM
  vendor/mgba/          mGBA Wasm（無改変）+ MPL-2.0本文 + SHA256SUMS
  vendor/toolchain/     （git管理外）fetch:toolchain で生成
tools/                  gbasm.js（ミニARMアセンブラ）, samples/demo.js, build-roms.js, png2gba.py
templates/              devkitPro+libtonc / Butano の雛形と日本語README
scripts/                serve.js, vendor-mgba.js, fetch-toolchain.js, install-browser.js, headless-test.js
tests/                  node --test の単体テスト
docs/evidence/          ヘッドレステストのスクリーンショットと report.json
```

## ライセンス表示

- **mGBA**（エミュレーションコア）: Mozilla Public License 2.0。© Jeffrey Pfau ほか。
  - 同梱物: `web/vendor/mgba/mgba.js`, `mgba.wasm` — npm `@thenick775/mgba-wasm@1.1.1`（Nicholas VanCise によるビルド）の `dist/` を**無改変**でコピー（`npm run vendor` で再取得、SHA-256 は `web/vendor/mgba/SHA256SUMS.txt`。git では改行変換対象外に設定）。
  - 実行時の版表示: `mGBA 0.11-feature/wasm-8585-67036729f`
  - **ソースの入手方法**: <https://github.com/thenick775/mgba/tree/feature/wasm>（上記版表示はコミット `67036729f`）。上流は <https://github.com/mgba-emu/mgba>。
  - ライセンス本文: `web/vendor/mgba/LICENSE-MPL-2.0.txt`。Web 上では `licenses.html` に表示し、プレイヤー下部と埋め込みプレイヤーのバーからリンクしています。
  - コアのバイナリには libpng と 7-Zip/LZMA SDK 由来と見られる文字列があり、グルーは Emscripten と SDL2 を使っています。完全な同梱物一覧はコアのソースのビルド設定を参照してください（WebGBA 側では一覧を検証していません）。
- **ブラウザ内ビルドのツールチェーン**（任意）: GCC / binutils は GPL-3.0-or-later、libgcc は GCC Runtime Library Exception 付き。リポジトリには含めません。`web/vendor/toolchain/` を公開サーバに置く場合は、GPL に従ってソースの入手方法（<https://github.com/monteslu/romdev> のビルドスクリプトと GCC/binutils の配布元。`vendor/toolchain/SOURCE.txt` に記載）を併記してください。ビルドした ROM には GPL は及びません。
- **WebGBA 本体**（フロントエンド、ツール、テンプレート、サンプル ROM）: MIT（[LICENSE](LICENSE)）。

## 既知の制限

- 互換性: 確認したのは自作の小さな ROM 2 本のみ。mGBA の互換性に依存し、WebGBA としては未検証です。
- コアは 1.1.1（2.x より古い）。2.x にある新しい API（コア設定、巻き戻し、オートセーブステート等）は使えません。音声出力は非推奨の ScriptProcessorNode（コンソールに警告が出ます）。
- 実測 fps はヘッドレス Chromium（Windows 11、ローカル配信）での値です。実ブラウザ・モバイル端末・低性能 PC では未計測。
- 音声は「API 経由で音量が設定されること」までしか自動検証していません（実際の音の出力・音質は未確認）。
- localStorage は 1 オリジン約 5MB。セーブ（例 32KB）とステートは base64 で保存されます。大きいステートは保存できない場合があります（そのタブ内では保持）。
- 同じオリジンで同じ ROM（同じヘッダ）を複数のプレイヤー/タブで同時に動かすと、セーブを共有し後勝ちで上書きされます。
- `?rom=` で別オリジンの ROM を読む場合、配信元の CORS 許可が必要です。
- コアの SDL キーボード処理は無効化し、WebGBA 側でキー入力を扱います。キー割り当ての変更 UI とゲームパッド対応は未実装です。
- タッチ操作はマウスの pointer イベントで自動テストしたのみで、実機のタッチ端末では未確認です。
- ブラウザ内ビルドは libc なしの最小構成のみ。`#include <stdio.h>` 等や libtonc は使えません。グルーの Node 判定を実行時に置換する方式は、ツールチェーンの版が変わると動かなくなる可能性があります。
- devkitPro / Butano テンプレートはビルド未検証。
- サンプル ROM はロゴ領域が空のため実機では起動しません。

## 次の段階

1. 実ブラウザ（Chrome / Firefox / Safari、モバイル）での動作と fps 計測、タッチ操作の実機確認。
2. ゲームパッド（Gamepad API）対応とキー割り当て UI。
3. セーブ/ステートの保存先を IndexedDB に移し、複数スロット・容量の余裕を確保。
4. コア 2.x（スレッド版）をオプションで選べるようにし、COOP/COEP 付き配信（または coi-serviceworker）の手順を用意。
5. ブラウザ内ビルドの拡張: 複数ファイル、libtonc（パッケージ同梱のアーカイブ）リンク、png2gba の Wasm/JS 版でアセットもブラウザ内変換、ビルド結果の共有 URL。
6. devkitPro / Butano テンプレートを CI（devkitPro の Docker イメージ）でビルド検証し、その ROM を WebGBA でヘッドレス実行するテストを追加。
7. 公開用ビルド手順（GitHub Pages へのデプロイ例）と、埋め込み API のバージョニング。
