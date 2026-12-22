/* OAM（スプライト）ヘルパの実装 */
#include "sprite.h"

void sprite_hide_all(void) {
  for (int i = 0; i < 128; i++) {
    OAM[i * 4 + 0] = 0x0200; /* attr0: 非表示 */
    OAM[i * 4 + 1] = 0;
    OAM[i * 4 + 2] = 0;
  }
}

void sprite_set(int id, int x, int y, int size, int tile, int palbank) {
  OAM[id * 4 + 0] = (u16)(y & 0xFF);                 /* 正方形・4bpp・通常 */
  OAM[id * 4 + 1] = (u16)((x & 0x1FF) | (size << 14));
  OAM[id * 4 + 2] = (u16)((tile & 0x3FF) | (palbank << 12));
}

/* パレットをコピーし、インデックス1以降を tint 色と半々に混ぜたものを bank に置く */
void sprite_make_tinted_palette(int bank, const u16 *src, int count, u16 tint) {
  volatile u16 *dst = OBJ_PALETTE + bank * 16;
  dst[0] = src[0];
  for (int i = 1; i < count; i++) {
    u16 c = src[i];
    int r = ((c & 31) + (tint & 31)) >> 1;
    int g = (((c >> 5) & 31) + ((tint >> 5) & 31)) >> 1;
    int b = (((c >> 10) & 31) + ((tint >> 10) & 31)) >> 1;
    dst[i] = RGB15(r, g, b);
  }
}
