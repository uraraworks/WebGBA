/* ブラウザ内ビルドのサンプル（自作, MIT）。グラデーション背景の上で四角を十字キーで動かす。 */
#include "gba.h"

int main(void) {
  REG_DISPCNT = MODE3 | BG2_ON;

  for (int y = 0; y < SCREEN_H; y++)
    for (int x = 0; x < SCREEN_W; x++)
      plot(x, y, RGB15(x >> 3, y >> 3, 12));

  int px = 112, py = 72;
  u16 color = RGB15(31, 31, 31);

  for (;;) {
    vsync();
    /* 旧位置を背景で塗り直す */
    for (int j = 0; j < 16; j++)
      for (int i = 0; i < 16; i++)
        plot(px + i, py + j, RGB15((px + i) >> 3, (py + j) >> 3, 12));

    u16 k = keys_down();
    if ((k & KEY_RIGHT) && px < SCREEN_W - 16) px += 2;
    if ((k & KEY_LEFT) && px > 0) px -= 2;
    if ((k & KEY_DOWN) && py < SCREEN_H - 16) py += 2;
    if ((k & KEY_UP) && py > 0) py -= 2;
    color = (k & KEY_A) ? RGB15(31, 8, 8) : RGB15(31, 31, 31);

    fill_rect(px, py, 16, 16, color);
  }
}
