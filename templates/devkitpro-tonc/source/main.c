// WebGBA テンプレート（devkitPro + libtonc, MIT）: 十字キーで四角を動かす最小例
#include <tonc.h>

int main(void) {
  REG_DISPCNT = DCNT_MODE3 | DCNT_BG2;
  m3_fill(RGB15(2, 4, 10));

  int x = 112, y = 72;
  while (1) {
    vid_vsync();
    key_poll();

    m3_rect(x, y, x + 16, y + 16, RGB15(2, 4, 10)); // 消去
    x = clamp(x + 2 * key_tri_horz(), 0, SCREEN_WIDTH - 16 + 1);
    y = clamp(y + 2 * key_tri_vert(), 0, SCREEN_HEIGHT - 16 + 1);
    m3_rect(x, y, x + 16, y + 16, key_is_down(KEY_A) ? CLR_YELLOW : CLR_RED);
  }
}
