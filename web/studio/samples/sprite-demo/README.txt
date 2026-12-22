sprite-demo（WebGBA スタジオ同梱サンプル, MIT）

  src/main.c        メインループ（十字キーで移動、Aでパレット切替）
  src/sprite.c      OAM ヘルパ
  include/gba.h     レジスタ定義（最小）
  include/sprite.h
  assets/ball.png   16x16 のスプライト画像（透明部分あり）
  assets/ball.c/.h  ball.png を png2gba（4bpp, スプライト16x16）で変換した C 配列

ビルド: 上部の「▶ ビルド＆実行」または Ctrl+B。すべての .c をコンパイルしてリンクします。
crt0.s とリンカスクリプト（*.ld）はプロジェクトに無ければ WebGBA 標準のものを使います。
自分で用意する場合は crt0.s と gba.ld をプロジェクトに追加してください。
