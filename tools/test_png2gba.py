"""png2gba の単体テスト（標準ライブラリのみ）: python -m unittest tools/test_png2gba.py"""
import os
import struct
import sys
import tempfile
import unittest
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import png2gba  # noqa: E402


def write_png(path, w, h, pixels, ctype=2, palette=None, depth=8, filt=0):
    """テスト用PNGライタ。pixels[y][x] は ctype 2:(r,g,b) 6:(r,g,b,a) 3:index"""
    def chunk(t, b):
        return struct.pack(">I", len(b)) + t + b + struct.pack(">I", zlib.crc32(t + b) & 0xFFFFFFFF)
    raw = bytearray()
    for row in pixels:
        raw.append(filt)
        if ctype == 3:
            per = 8 // depth
            line = bytearray((w * depth + 7) // 8)
            for x, idx in enumerate(row):
                line[x // per] |= idx << ((per - 1 - x % per) * depth)
            data = line
        else:
            data = bytearray(v for p in row for v in p)
        if filt == 1:  # Sub
            bpp = 3 if ctype == 2 else 4
            enc = bytearray(data)
            for i in range(len(data)):
                enc[i] = (data[i] - (data[i - bpp] if i >= bpp else 0)) & 0xFF
            data = enc
        raw += data
    out = png2gba.PNG_SIG + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, depth, ctype, 0, 0, 0))
    if palette:
        out += chunk(b"PLTE", bytes(v for c in palette for v in c))
    out += chunk(b"IDAT", zlib.compress(bytes(raw))) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(out)


class Png2GbaTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()

    def test_rgb_4bpp_tiles_and_palette(self):
        # 8x8: 左半分マゼンタ(透明=左上), 右半分 赤
        px = [[(255, 0, 255)] * 4 + [(255, 0, 0)] * 4 for _ in range(8)]
        p = os.path.join(self.tmp, "a.png")
        write_png(p, 8, 8, px, filt=1)
        w, h, rows = png2gba.read_png(p)
        self.assertEqual((w, h), (8, 8))
        self.assertEqual(rows[0][7], (255, 0, 0, 255))
        tiles, pal = png2gba.convert(w, h, rows, bpp=4)
        self.assertEqual(pal, [0x7C1F, 0x001F])
        self.assertEqual(len(tiles), 1)
        self.assertEqual(len(tiles[0]), 32)
        # 1行 = 4バイト: 画素 0,0,0,0,1,1,1,1 → 0x00,0x00,0x11,0x11（下位ニブルが左）
        self.assertEqual(tiles[0][:4], bytes([0x00, 0x00, 0x11, 0x11]))

    def test_indexed_2bit_and_8bpp(self):
        pal = [(0, 0, 0), (255, 255, 255), (0, 255, 0)]
        px = [[(x + y) % 3 for x in range(8)] for y in range(16)]
        p = os.path.join(self.tmp, "b.png")
        write_png(p, 8, 16, px, ctype=3, palette=pal, depth=2)
        w, h, rows = png2gba.read_png(p)
        tiles, palette = png2gba.convert(w, h, rows, bpp=8)
        self.assertEqual(len(tiles), 2)
        self.assertEqual(len(tiles[0]), 64)
        self.assertEqual(palette, [0x0000, 0x7FFF, 0x03E0])
        self.assertEqual(tiles[0][:3], bytes([0, 1, 2]))

    def test_alpha_is_transparent_and_map_dedupe(self):
        red = (255, 0, 0, 255)
        clear = (0, 0, 0, 0)
        px = [[red if x < 8 else clear for x in range(24)] for _ in range(8)]
        p = os.path.join(self.tmp, "c.png")
        write_png(p, 24, 8, px, ctype=6)
        w, h, rows = png2gba.read_png(p)
        tiles, pal = png2gba.convert(w, h, rows, bpp=4)
        self.assertEqual(pal[1], 0x001F)
        uniq, entries = png2gba.build_map(tiles, w, h)
        self.assertEqual(len(uniq), 2)
        self.assertEqual(entries, [0, 1, 1])

    def test_sprite_order(self):
        # 16x8 画像、8x8スプライトでも16x8スプライトでもタイル順は同じ、16x16→ 1D順
        px = [[((x // 8) * 100, (y // 8) * 100, 0) for x in range(16)] for y in range(16)]
        p = os.path.join(self.tmp, "d.png")
        write_png(p, 16, 16, px)
        w, h, rows = png2gba.read_png(p)
        t_row, _ = png2gba.convert(w, h, rows, bpp=8, transparent=(255, 255, 255))
        t_spr, _ = png2gba.convert(w, h, rows, bpp=8, transparent=(255, 255, 255), sprite=(16, 16))
        self.assertEqual(t_row, t_spr)  # 16x16画像1枚なら同順
        t_8x16, _ = png2gba.convert(w, h, rows, bpp=8, transparent=(255, 255, 255), sprite=(8, 16))
        self.assertEqual(t_8x16[1], t_row[2])  # 縦長スプライトでは左上→左下の順

    def test_too_many_colors(self):
        px = [[(x * 8, y * 8, 0) for x in range(8)] for y in range(8)]
        p = os.path.join(self.tmp, "e.png")
        write_png(p, 8, 8, px)
        w, h, rows = png2gba.read_png(p)
        with self.assertRaises(ValueError):
            png2gba.convert(w, h, rows, bpp=4)

    def test_cli_c_and_bin(self):
        px = [[(255, 0, 255)] * 8 for _ in range(8)]
        p = os.path.join(self.tmp, "f.png")
        write_png(p, 8, 8, px)
        out = os.path.join(self.tmp, "out", "f")
        self.assertEqual(png2gba.main([p, "-o", out]), 0)
        with open(out + ".h", encoding="utf-8") as f:
            self.assertIn("extern const unsigned int f_tiles[8];", f.read())
        self.assertEqual(png2gba.main([p, "-o", out, "--format", "bin", "--map"]), 0)
        self.assertEqual(os.path.getsize(out + ".img.bin"), 32)
        self.assertEqual(os.path.getsize(out + ".pal.bin"), 2)
        self.assertEqual(os.path.getsize(out + ".map.bin"), 2)


if __name__ == "__main__":
    unittest.main()
