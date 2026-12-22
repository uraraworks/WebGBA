/* WebGBA 最小ヘッダ（自作, MIT）。ブラウザ内ビルド用。標準ライブラリは使えない（-ffreestanding）。 */
#ifndef WEBGBA_GBA_H
#define WEBGBA_GBA_H

typedef unsigned char u8;
typedef unsigned short u16;
typedef unsigned int u32;
typedef signed char s8;
typedef signed short s16;
typedef signed int s32;

#define REG_DISPCNT   (*(volatile u16 *)0x04000000)
#define REG_VCOUNT    (*(volatile u16 *)0x04000006)
#define REG_KEYINPUT  (*(volatile u16 *)0x04000130)
#define REG_SOUNDCNT_L (*(volatile u16 *)0x04000080)
#define REG_SOUNDCNT_H (*(volatile u16 *)0x04000082)
#define REG_SOUNDCNT_X (*(volatile u16 *)0x04000084)
#define REG_SOUND1CNT_L (*(volatile u16 *)0x04000060)
#define REG_SOUND1CNT_H (*(volatile u16 *)0x04000062)
#define REG_SOUND1CNT_X (*(volatile u16 *)0x04000064)

#define VRAM   ((volatile u16 *)0x06000000)
#define SRAM   ((volatile u8 *)0x0E000000)

#define MODE3  0x0003
#define BG2_ON 0x0400

#define SCREEN_W 240
#define SCREEN_H 160
#define RGB15(r, g, b) ((u16)((r) | ((g) << 5) | ((b) << 10)))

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

static inline void plot(int x, int y, u16 c) { VRAM[y * SCREEN_W + x] = c; }

static inline void fill_rect(int x, int y, int w, int h, u16 c) {
  for (int j = 0; j < h; j++)
    for (int i = 0; i < w; i++) VRAM[(y + j) * SCREEN_W + x + i] = c;
}

#endif
