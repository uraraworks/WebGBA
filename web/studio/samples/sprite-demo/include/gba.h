/* GBA 最小ヘッダ（WebGBA スタジオ サンプル, MIT）。標準ライブラリは使えない（-ffreestanding）。 */
#ifndef GBA_H
#define GBA_H

typedef unsigned char u8;
typedef unsigned short u16;
typedef unsigned int u32;
typedef signed short s16;
typedef signed int s32;

/* I/O レジスタ */
#define REG_DISPCNT  (*(volatile u16 *)0x04000000)
#define REG_VCOUNT   (*(volatile u16 *)0x04000006)
#define REG_KEYINPUT (*(volatile u16 *)0x04000130)

#define DCNT_MODE0  0x0000
#define DCNT_MODE3  0x0003
#define DCNT_OBJ_1D 0x0040
#define DCNT_BG2    0x0400
#define DCNT_OBJ    0x1000

/* メモリ */
#define BG_PALETTE  ((volatile u16 *)0x05000000)
#define OBJ_PALETTE ((volatile u16 *)0x05000200)
#define VRAM        ((volatile u16 *)0x06000000)
#define OBJ_TILES   ((volatile u32 *)0x06010000)
#define OAM         ((volatile u16 *)0x07000000)

#define SCREEN_W 240
#define SCREEN_H 160
#define RGB15(r, g, b) ((u16)((r) | ((g) << 5) | ((b) << 10)))

/* キー */
#define KEY_A      0x0001
#define KEY_B      0x0002
#define KEY_SELECT 0x0004
#define KEY_START  0x0008
#define KEY_RIGHT  0x0010
#define KEY_LEFT   0x0020
#define KEY_UP     0x0040
#define KEY_DOWN   0x0080
#define KEY_R      0x0100
#define KEY_L      0x0200

static inline u16 keys_down(void) { return (u16)(~REG_KEYINPUT & 0x03FF); }

static inline void vsync(void) {
  while (REG_VCOUNT >= 160) {}
  while (REG_VCOUNT < 160) {}
}

static inline void copy32(volatile u32 *dst, const u32 *src, int words) {
  for (int i = 0; i < words; i++) dst[i] = src[i];
}
static inline void copy16(volatile u16 *dst, const u16 *src, int halves) {
  for (int i = 0; i < halves; i++) dst[i] = src[i];
}

#endif
