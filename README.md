# WebGBA v0.3

ブラウザで動く GBA 実行環境と、ホームブリュー開発の入口をまとめた試作です。v0.2 で、ブラウザだけで C のゲームを書いて・ビルドして・動かして・共有できる VSCode 風の**スタジオ画面**（`studio.html`）を追加しました。v0.3 で、プレイヤーと埋め込みプレイヤーに画面上の**バーチャルパッド**（マルチタッチ）と**ゲームパッド**対応を追加しました。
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
| `studio.html` | スタジオ（作る側。ビルドには要 `npm run fetch:toolchain`） |
| `embed.html` | 埋め込み用の最小プレイヤー（iframe 用） |
| `embed-sample.html` | 埋め込みのサンプル（iframe / script / JS API） |
| `build.html` | ブラウザ内 C ビルド（試作、要 `npm run fetch:toolchain`） |
| `licenses.html` | ライセンス表示 |

## 使い方（プレイヤー）

- **ROM を読み込む**: 画面に .gba をドラッグ＆ドロップ、または「ROMを開く」。「サンプルを実行」で同梱サンプルが起動します。
- **URL で起動**: `index.html?rom=roms/webgba-demo.gba`（別オリジンの ROM は CORS 許可が必要）。`&debug=1` で FPS 表示。
  ROM そのものを URL に入れる `index.html#rom=<base64url>`（スタジオの「プレイヤーで開く」が使う形式）も受け付けます。`embed.html` も同様です。
- **キー操作**

  | GBA | キーボード |
  |---|---|
  | 十字キー | 矢印キー |
  | A / B | X / Z |
  | L / R | A / S |
  | START | Enter |
  | SELECT | Shift / Backspace |

- **バーチャルパッド**（v0.3）: 十字キー / A・B / L・R / START・SELECT の画面上ボタン。
  - マルチタッチ（十字キーと A の同時押し、4 本同時など）。十字キーは指を滑らせて方向を変えられ、8 方向（各 45°、斜めを含む）。指が十字キーの外へ出ても離すまで追跡します。A→B のようにボタン間を滑らせると押し替わります。
  - 押している間はボタンが青くなり少し縮みます（十字キーは押している方向の腕が光る）。ボタンは半透明で、不透明度を変えられます。
  - 設定（パネルの「パッド表示」「十字キー」「配置」「サイズ」「不透明度」、ブラウザの localStorage に保存）:
    | 項目 | 選択肢 |
    |---|---|
    | パッド表示 | 自動（主ポインタがタッチの端末で表示。マウス主体の端末でもタッチ操作を検出したら表示）/ 常時表示 / 非表示 |
    | 十字キー | 左 / 右（A・B は反対側） |
    | 配置 | 自動（縦長の画面は画面の下、横長は画面に重ねる）/ 画面に重ねる / 画面の下 |
    | サイズ | 60〜160% |
    | 不透明度 | 15〜100%（押下中は +40%） |
  - キーボード・ゲームパッドと同時に使えます。同じボタンを複数の入力で押しても、全部離すまで押下が続きます。パッドを触ってもキーボードのフォーカスは移りません。
- **ゲームパッド**（v0.3、Gamepad API の standard マッピング）: 右ボタン=A / 下ボタン=B / LB・RB（LT・RT）=L・R / Back=SELECT / Start=START / 十字キーと左スティック=十字キー。接続するとパネルに名前が出ます。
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

クエリ: `rom`（必須）/ `autoplay=1`（既定はクリックで開始）/ `controls=0` / `debug=1` / `volume=0-100` / `muted=1`。
`rom` は embed.html から見た相対 URL か絶対 URL です。

バーチャルパッド: `vpad=auto|on|off`（v0.1 の `touch=auto|1|0` も可）/ `vpadSide=left|right` / `vpadPlace=auto|overlay|below` / `vpadSize=60-160` / `vpadOpacity=15-100`。
クエリで指定した項目は、閲覧者が保存した設定より優先します。閲覧者はバーの 🎮 から設定を変えられ、変えた項目は保存されます（そのページ表示中はクエリ指定より閲覧者の変更が優先）。設定は embed.html のオリジンの localStorage に入るので、同じオリジンのプレイヤーと共有されます。
`controls=0` の場合は 🎮 が無いので、閲覧者は設定を変えられません。

### script タグ

```html
<script src="https://YOUR-HOST/webgba-embed.js"></script>
<div data-webgba-rom="roms/game.gba" data-webgba-scale="2" data-webgba-autoplay="1"></div>
```

`data-webgba-rom` はホストページ基準で解決されます。属性: `data-webgba-scale` / `data-webgba-autoplay` / `data-webgba-controls="0"` / `data-webgba-vpad="on"` / `data-webgba-vpad-side` / `data-webgba-vpad-place` / `data-webgba-vpad-size` / `data-webgba-vpad-opacity`。

### JavaScript API

```js
const p = WebGBA.embed('#target', { rom: 'roms/game.gba', scale: 2, autoplay: true });
p.on('romloaded', (d) => console.log(d));       // ready / romloaded / error / pausechange / '*'
await p.call('pause');                            // resume / reset / setVolume(0.5) / setMuted(true)
await p.call('saveState'); await p.call('loadState');
await p.call('press', 'a'); await p.call('release', 'a');
const s = await p.call('getStatus');              // { fps, frames, frameMsAvg, frameMsMax, paused, rom, version }
// WebGBA.embed のオプション: vpad: 'on', vpadSide, vpadPlace, vpadSize, vpadOpacity
await p.call('setVirtualPad', { side: 'right', size: 120 }); // 変更して保存。戻り値は現在の設定
await p.call('getVirtualPad');                    // { settings, visible, pressed: ['a', ...] }
```

実体は `embed.html` を iframe で読み込み、`postMessage`（`{webgba:'cmd', id, cmd, args}` → `{webgba:'reply', id, ok, result|error}`）で操作します。
ページごとにコアを iframe で分離しているため、1 ページに複数置けます。

### 公開時の制約

- **特別な HTTP ヘッダは不要**です。採用したコア（`@thenick775/mgba-wasm` **1.1.1**）は非スレッド版で、SharedArrayBuffer / cross-origin isolation を要求しません（通常 HTTP・`crossOriginIsolated=false` で起動を確認）。
- 同パッケージの 2.x（最新 2.7.1）は pthread 版で、`Cross-Origin-Opener-Policy: same-origin` と `Cross-Origin-Embedder-Policy: require-corp` が必須です。iframe 埋め込みでは親ページ側にも隔離が必要になるため、v0.1 では採用していません。
- HTTP(S) で配信してください（`file://` で直接開いた場合は、ブラウザが Wasm/ROM の fetch を拒否するのが一般的です。WebGBA では未検証）。

## スタジオ（studio.html, v0.2）

```sh
npm.cmd install
npm.cmd run fetch:toolchain   # ビルドに必要（約32MiB、git管理外）
npm.cmd run serve             # → http://127.0.0.1:8080/studio.html
```

画面構成: 左にファイルツリー、中央にタブ付きエディタ、右にプレビュー（エミュレータ）とコンソール（出力 / 問題）、下にステータスバー。パネルの境界はドラッグで幅・高さを変えられ、サイズはブラウザに保存されます。

- **エディタ**: [Monaco Editor](https://github.com/microsoft/monaco-editor) 0.58.0（MIT、`web/vendor/monaco/` に同梱）。C のハイライト、行番号、検索/置換（Ctrl+F / Ctrl+H）、Ctrl+B でビルド＆実行、Ctrl+S で即時保存。タブと ツリーの「●」が IndexedDB 未保存の印で、ステータスバーに保存状態を表示します。Monaco を読めない場合は textarea の簡易エディタになります（このフォールバックは自動テストしていません）。
- **プロジェクト**: 複数ファイル（ツリーの「＋」で作成、✎で改名、✕で削除。`src/x.c` のように `/` でフォルダ。フォルダごとの改名・削除も可）。編集は 0.5 秒後に **IndexedDB** へ自動保存され、次回起動時に最後のプロジェクトを復元します。上部のセレクトで複数プロジェクトを切替、「新規」「サンプル」「名前変更」「削除」。
- **zip**: 「zip書き出し」でプロジェクト全体を zip に、「zip読み込み」で zip から新しいプロジェクトを作成（1 つのトップフォルダに包まれた zip は中身を直下に展開）。zip は自前実装（deflate はブラウザ標準の CompressionStream）で、Python の zipfile と相互に読めることを単体テストで確認しています。
- **同梱サンプル** `sprite-demo`（3 つの .c + 3 つの .h + PNG）: 十字キーで 16x16 のボールのスプライトが動き、A（キーボードの X）で青いパレットに切り替わります。初回起動で自動的に開き、そのまま「▶ ビルド＆実行」で動きます。
- **ビルド**: プロジェクト内の全 `.c` を cc1 → as でコンパイルし、`.s` も含めて ld でリンク（`crt0.s` / `*.ld` がプロジェクトに無ければ `devkit/c-min/` のものを使用。インクルードパスはプロジェクト直下と、.h があるすべてのフォルダ）。ログはコンソールに出ます。エラー・警告は「問題」タブとエディタの波線に出て、クリックで該当ファイルの該当行へジャンプします。成功すると右のプレビューで即実行（プレビューをクリックするとキー操作できます）。
- **アセット**: PNG をツリーにアップロード（⇪）して開くと、元画像 / 変換結果（タイル順に復元）/ タイル一覧 / パレットを表示。色深度（4bpp/8bpp）、並び（タイル / スプライト WxH / 背景マップ）、透明色を選び、「C配列として取り込む」で同じフォルダに `名前.c` / `名前.h` を生成します（`tools/png2gba.py` の JS 版で、出力は Python 版とバイト単位で一致することをテスト済み）。
- **共有**:
  - 「共有リンク」: プロジェクト全体を `studio.html#project=<base64url(deflate(JSON))>` にします。開くと「（共有）」付きの新しいプロジェクトとして複製されます。**上限はフラグメント 65,536 文字**（`web/js/studio/share.js` の `MAX_FRAGMENT`）。超える場合は zip を使ってください。サンプルは約 3,600 文字でした。
  - 「プレイヤーで開く」: 最後にビルドした ROM を `index.html#rom=<base64url>` で別タブに開きます。「埋め込みコード」: `embed.html?autoplay=1#rom=…` の iframe タグを表示します。どちらも同じ 65,536 文字上限（ROM 約 48KB まで）。大きい ROM は「ROM保存」でダウンロードしてサーバに置き、`embed.html?rom=URL` を使ってください。
  - URL のフラグメント（`#` 以降）はサーバに送られません。ただしブラウザ履歴や共有先には残ります。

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
npm.cmd run test:studio        # スタジオのヘッドレス総合テスト → docs/evidence/1x-studio-*.png と studio-report.json（要 fetch:toolchain）
npm.cmd run test:vpad          # バーチャルパッドのヘッドレステスト（CDP で複数指タッチ）→ docs/evidence/2x-vpad-*.png と vpad-report.json
```

## ファイル構成

```
web/                    静的公開ディレクトリ（そのままホスティング可能）
  index.html            プレイヤー
  embed.html            埋め込み用プレイヤー / webgba-embed.js: script埋め込みローダ
  embed-sample.html     埋め込みサンプル
  build.html            ブラウザ内ビルド（試作）
  studio.html           スタジオ（css/studio.css）
  licenses.html         ライセンス表示
  js/studio/            スタジオ: main.js(画面), editor.js(Monaco), project.js, store.js(IndexedDB), zip.js,
                        share.js(URL共有), diagnostics.js(gccログ解析), png2gba.js, assets.js, ui.js
  studio/samples/       スタジオ同梱サンプル（sprite-demo）
  vendor/monaco/        Monaco Editor（MIT、min/vs の一部）
  js/player.js          mGBAラッパ（ROM読込・セーブ・ステート・音量・統計）
  js/input.js           キーボード/ゲームパッド入力    js/screen.js  整数倍スケール/フルスクリーン
  js/vpad.js, css/vpad.css   バーチャルパッド（index / embed 共用）
  roms/input-test.gba   入力確認ROM（10ボタンの押下をブロック表示。テスト用、自作）
  js/app.js, embed-app.js, build-app.js        各ページのUI
  js/build/             ブラウザ内ビルド（toolchain.js: パイプライン, worker.js: Web Worker）
  devkit/c-min/         ブラウザ内ビルド用の gba.h / crt0.s / gba.ld / main.c
  roms/webgba-demo.gba  自作サンプルROM
  vendor/mgba/          mGBA Wasm（無改変）+ MPL-2.0本文 + SHA256SUMS
  vendor/toolchain/     （git管理外）fetch:toolchain で生成
tools/                  gbasm.js（ミニARMアセンブラ）, samples/demo.js, build-roms.js, png2gba.py,
                        build-studio-sample.js, lib/png-encode.js
templates/              devkitPro+libtonc / Butano の雛形と日本語README
scripts/                serve.js, vendor-mgba.js, vendor-monaco.js, fetch-toolchain.js, install-browser.js,
                        headless-test.js, studio-test.js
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
- **Monaco Editor**（スタジオのエディタ）: MIT。© Microsoft Corporation。`web/vendor/monaco/vs/` は npm `monaco-editor@0.58.0` の `min/vs` から TypeScript/CSS/HTML/JSON の言語ワーカーと多言語リソースを除いて無改変でコピー（`npm run vendor`。一覧と SHA-256 は `web/vendor/monaco/SOURCE.txt`、本文は `LICENSE`、第三者表示は `ThirdPartyNotices.txt`）。
- **WebGBA 本体**（フロントエンド、ツール、テンプレート、サンプル ROM、スタジオのサンプル）: MIT（[LICENSE](LICENSE)）。

## 既知の制限

- 互換性: 確認したのは自作の小さな ROM 2 本のみ。mGBA の互換性に依存し、WebGBA としては未検証です。
- コアは 1.1.1（2.x より古い）。2.x にある新しい API（コア設定、巻き戻し、オートセーブステート等）は使えません。音声出力は非推奨の ScriptProcessorNode（コンソールに警告が出ます）。
- 実測 fps はヘッドレス Chromium（Windows 11、ローカル配信）での値です。実ブラウザ・モバイル端末・低性能 PC では未計測。
- 音声は「API 経由で音量が設定されること」までしか自動検証していません（実際の音の出力・音質は未確認）。
- localStorage は 1 オリジン約 5MB。セーブ（例 32KB）とステートは base64 で保存されます。大きいステートは保存できない場合があります（そのタブ内では保持）。
- 同じオリジンで同じ ROM（同じヘッダ）を複数のプレイヤー/タブで同時に動かすと、セーブを共有し後勝ちで上書きされます。
- `?rom=` で別オリジンの ROM を読む場合、配信元の CORS 許可が必要です。
- コアの SDL キーボード処理は無効化し、WebGBA 側でキー入力を扱います。キー割り当ての変更 UI は未実装です。

### バーチャルパッド・ゲームパッド（v0.3）の制限
- マルチタッチは**ヘッドレス Chromium に CDP（`Input.dispatchTouchEvent`）で送った合成タッチ**で確認しただけです。実機のスマートフォン・タブレット（iOS Safari / Android Chrome）では試していません。指の太さ、OS のジェスチャ（端からのスワイプ、3 本指操作など）との干渉、反応の遅れは未確認です。
- ゲームパッドは `navigator.getGamepads` を差し替えた**スタブ**で確認しただけです。実物のコントローラでは未確認で、標準（standard）マッピング以外の配置は考慮していません。ボタン割り当ての変更、振動はありません。
- 自動表示の判定は CSS の `(pointer: coarse)` と、最初のタッチ操作の検出です。タッチとマウスの両方を持つ端末では、触るまで表示されないことがあります（「常時表示」にすると確実）。
- 縦長の画面では整数倍スケールのため画面が小さくなります（幅 412px の端末では 1 倍）。
- 「画面に重ねる」配置では、ボタンがゲーム画面の端（左下・右下・上の角・下中央）を半透明で覆います。
- 十字キーの不感帯（半径の 22%）と方向の区切り（45° ごと）は固定です。
- ブラウザ内ビルドは libc なしの最小構成のみ。`#include <stdio.h>` 等や libtonc は使えません。グルーの Node 判定を実行時に置換する方式は、ツールチェーンの版が変わると動かなくなる可能性があります。
- devkitPro / Butano テンプレートはビルド未検証。
- サンプル ROM はロゴ領域が空のため実機では起動しません。

### スタジオ（v0.2）の制限
- 動作確認はヘッドレス Chromium のみ（Firefox / Safari / 実ブラウザの GUI、日本語 IME での入力は未確認）。
- ビルドはブラウザ内ビルドと同じ libc なしの最小構成。`.S`（プリプロセス付きアセンブリ）と C++ は未対応（警告を出して無視）。libtonc 等のライブラリは使えません。
- Monaco は C/C++ などのシンタックスハイライトのみで、補完・定義ジャンプ等の言語機能はありません（Monaco の単語ベース補完のみ）。JSON/CSS/HTML/TS は軽量化のため言語ワーカーを外しており、プレーンテキストとして開きます。
- PNG の読み込みは `createImageBitmap`（色空間変換・乗算済みアルファなし）経由です。半透明画素はブラウザの実装によって値がずれる可能性があります（不透明・完全透明の画像のみテスト）。
- 共有リンク・`#rom=` はフラグメント 65,536 文字まで。プロジェクトは IndexedDB（このブラウザ・このオリジンのみ）に保存されるので、バックアップは zip で取ってください。
- 同じプロジェクトを複数タブで同時に編集すると、後に保存したタブの内容で上書きされます。
- ビルド中のキャンセル、ビルド時間の上限設定はありません。

## 次の段階

1. 実ブラウザ（Chrome / Firefox / Safari、モバイル）での動作と fps 計測、バーチャルパッドの実機確認（iOS Safari / Android Chrome）と実物のゲームパッドでの確認。
2. キー・ゲームパッドの割り当て変更 UI、連射ボタン、振動（Vibration API）、縦画面で整数倍以外の拡大を選べる表示。
3. セーブ/ステートの保存先を IndexedDB に移し、複数スロット・容量の余裕を確保。
4. コア 2.x（スレッド版）をオプションで選べるようにし、COOP/COEP 付き配信（または coi-serviceworker）の手順を用意。
5. スタジオの拡張: libtonc（パッケージ同梱のアーカイブ）と newlib のリンク、`.S`/C++ 対応、音声アセット変換、変更ファイルだけ再コンパイルする差分ビルド、Monaco に gcc 由来の補完（clangd の Wasm 等）、プロジェクトの GitHub Gist 連携など URL 上限を超える共有手段。
6. devkitPro / Butano テンプレートを CI（devkitPro の Docker イメージ）でビルド検証し、その ROM を WebGBA でヘッドレス実行するテストを追加。
7. 公開用ビルド手順（GitHub Pages へのデプロイ例）と、埋め込み API のバージョニング。
