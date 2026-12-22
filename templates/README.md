# ホームブリュー用テンプレート

WebGBA で動かす GBA ソフトを作るための雛形です。どちらも本プロジェクトで作成した MIT ライセンスのファイルです。

> **検証状況**: この 2 つのテンプレートは、作成環境に devkitPro / Butano が無かったため **実際のビルドは未検証** です。
> ブラウザ内で確実にビルドできる最小構成は `web/devkit/c-min/`（[build.html](../web/build.html)）で、こちらはテスト済みです。

| フォルダ | 前提 | 向いている用途 |
|---|---|---|
| `devkitpro-tonc/` | devkitPro (devkitARM) + libtonc | C で直接ハードウェアを触る、学習向け |
| `butano/` | devkitPro (devkitARM) + Butano + Python | C++ で本格的にゲームを作る |

## 1. devkitPro のインストール（共通）

1. <https://devkitpro.org/wiki/Getting_Started> の手順で devkitPro をインストールします。
   - Windows: インストーラ（devkitProUpdater）で **GBA Development** を選択。
   - macOS / Linux: `dkp-pacman` を入れてから `sudo dkp-pacman -S gba-dev`。
2. 環境変数 `DEVKITPRO`（例: `/opt/devkitpro`）と `DEVKITARM`（例: `$DEVKITPRO/devkitARM`）が設定されていることを確認します。
3. Windows では devkitPro 付属の **MSYS2 シェル** から `make` を実行してください。

## 2. devkitpro-tonc（C + libtonc）

```sh
cp -r templates/devkitpro-tonc ~/mygame
cd ~/mygame
make            # mygame.gba ができる
```

- ソースは `source/*.c`、ヘッダは `include/` に置きます。
- ROM 名とゲームコードは `Makefile` の `TITLE` / `GAMECODE` で変更します（`gbafix` がヘッダとチェックサムを設定）。
- libtonc の解説: <https://gbadev.net/tonc/>

## 3. butano（C++ + Butano）

```sh
git clone https://github.com/GValiente/butano.git   # 例: ~/butano
cp -r templates/butano ~/mybutano
cd ~/mybutano
# Makefile の LIBBUTANO を clone した場所の butano/butano に合わせる（例: ../butano/butano）
make -j8         # フォルダ名.gba ができる
```

- 画像は `graphics/`（Butano 形式の .bmp + .json）、音声は `audio/` に置きます。
- Butano のドキュメント: <https://gvaliente.github.io/butano/>

## 4. WebGBA で動かす・公開する

- **手元で試す**: `npm.cmd run serve` で起動し、<http://127.0.0.1:8080/> に .gba をドラッグ＆ドロップ。
- **URL で起動**: ROM を `web/roms/` に置き、`index.html?rom=roms/mygame.gba` を開く。
- **公開**: `web/` フォルダをそのまま静的ホスティング（GitHub Pages 等）に置くだけで動きます。特別な HTTP ヘッダは不要です。
- **他サイトに埋め込む**: `embed.html?rom=...` を iframe で読むか、`webgba-embed.js` を使います（ルートの README 参照）。

## 5. 画像の変換（png2gba）

Butano を使わない構成では、`tools/png2gba.py`（Python 3 標準ライブラリのみ）で PNG をタイル・パレットに変換できます。

```sh
python tools/png2gba.py hero.png -o source/hero --sprite 16x16      # スプライト（4bpp、1D順）→ hero.c / hero.h
python tools/png2gba.py bg.png   -o source/bg --map                 # 背景（重複タイル除去 + タイルマップ）
python tools/png2gba.py font.png -o data/font --format bin --bpp 8  # バイナリ出力
```

- 透明色（パレット0）は `--transparent ff00ff` で指定。省略時は α<128 の画素、無ければ左上の画素の色。
- 4bpp は 16 色（透明色込み）、8bpp は 256 色まで。超えるとエラーになるので事前に減色してください。
- 制限: タイルマップの反転（H/V flip）検出は未対応、インターレース PNG と 16bit PNG は未対応。
