/* WebGBA スタジオ サンプル: PNG から変換したボールのスプライトを十字キーで動かす。
 * A を押している間は青っぽいパレットに切り替わる。
 * assets/ball.png を変更したら、PNG を開いて「C配列として取り込む」を押すと ball.c / ball.h が更新される。 */
#include "gba.h"
#include "sprite.h"
#include "ball.h"

#define BG_COLOR RGB15(4, 6, 14)

int main(void) {
  REG_DISPCNT = DCNT_MODE0 | DCNT_OBJ | DCNT_OBJ_1D; /* BGなし: 背景はパレット0の色 */
  BG_PALETTE[0] = BG_COLOR;

  copy32(OBJ_TILES, ball_tiles, BALL_TILES_LEN / 4);
  copy16(OBJ_PALETTE, ball_pal, BALL_PAL_LEN / 2);
  sprite_make_tinted_palette(1, ball_pal, BALL_PAL_LEN / 2, RGB15(0, 12, 31));
  sprite_hide_all();

  int x = 112, y = 72;
  for (;;) {
    vsync();
    u16 k = keys_down();
    if ((k & KEY_RIGHT) && x < SCREEN_W - 16) x += 2;
    if ((k & KEY_LEFT) && x > 0) x -= 2;
    if ((k & KEY_DOWN) && y < SCREEN_H - 16) y += 2;
    if ((k & KEY_UP) && y > 0) y -= 2;
    sprite_set(0, x, y, SPR_SIZE_16, 0, (k & KEY_A) ? 1 : 0);
  }
}
