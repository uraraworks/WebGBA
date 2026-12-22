/* OAM（スプライト）ヘルパ */
#ifndef SPRITE_H
#define SPRITE_H
#include "gba.h"

#define SPR_SIZE_16 1 /* 正方形 16x16 */

void sprite_hide_all(void);
void sprite_set(int id, int x, int y, int size, int tile, int palbank);
void sprite_make_tinted_palette(int bank, const u16 *src, int count, u16 tint);

#endif
