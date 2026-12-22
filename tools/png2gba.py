#!/usr/bin/env python3
"""png2gba: PNG を GBA のタイル(4bpp/8bpp)・パレット(BGR555)・タイルマップに変換する。

依存なし（Python 3.8+ 標準ライブラリの zlib / struct のみ）。WebGBA プロジェクト自作、MIT ライセンス。

対応PNG: 非インターレース、ビット深度8のRGB/RGBA/グレースケール(+α)、ビット深度1/2/4/8のインデックスカラー。
幅・高さは8の倍数であること。

例:
  python tools/png2gba.py sprite.png -o out/sprite --bpp 4
  python tools/png2gba.py bg.png -o out/bg --bpp 4 --map --format bin
  python tools/png2gba.py obj.png -o out/obj --sprite 16x16 --transparent ff00ff

出力（--format c, 既定）: <out>.h / <out>.c  に  <name>_tiles[], <name>_pal[], (<name>_map[])
出力（--format bin）     : <out>.img.bin / <out>.pal.bin / (<out>.map.bin)  リトルエンディアン
"""
import argparse
import os
import re
import struct
import sys
import zlib

PNG_SIG = b"\x89PNG\r\n\x1a\n"


class PngError(Exception):
    pass


def read_png(path):
    """PNGを読み、(width, height, rows) を返す。rows[y][x] = (r, g, b, a) 各0-255"""
    with open(path, "rb") as f:
        data = f.read()
    if data[:8] != PNG_SIG:
        raise PngError("PNGではありません: %s" % path)
    pos = 8
    ihdr = None
    plte = None
    trns = None
    idat = []
    while pos < len(data):
        (length,) = struct.unpack(">I", data[pos:pos + 4])
        ctype = data[pos + 4:pos + 8]
        body = data[pos + 8:pos + 8 + length]
        pos += 12 + length
        if ctype == b"IHDR":
            ihdr = struct.unpack(">IIBBBBB", body)
        elif ctype == b"PLTE":
            plte = [tuple(body[i:i + 3]) for i in range(0, len(body), 3)]
        elif ctype == b"tRNS":
            trns = body
        elif ctype == b"IDAT":
            idat.append(body)
        elif ctype == b"IEND":
            break
    if ihdr is None:
        raise PngError("IHDRがありません")
    w, h, depth, ctype, _comp, _filt, interlace = ihdr
    if interlace:
        raise PngError("インターレースPNGは未対応です")
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}.get(ctype)
    if channels is None:
        raise PngError("未対応のカラータイプ: %d" % ctype)
    if ctype == 3:
        if depth not in (1, 2, 4, 8):
            raise PngError("未対応のビット深度: %d" % depth)
        if plte is None:
            raise PngError("インデックスPNGにPLTEがありません")
    elif depth != 8:
        raise PngError("ビット深度8以外のRGB/グレースケールは未対応です（%d）" % depth)

    raw = zlib.decompress(b"".join(idat))
    bpp = max(1, channels * depth // 8)  # フィルタ用のバイト単位ピクセル幅
    stride = (w * channels * depth + 7) // 8
    rows = []
    prev = bytearray(stride)
    i = 0
    for _ in range(h):
        ftype = raw[i]
        line = bytearray(raw[i + 1:i + 1 + stride])
        i += 1 + stride
        unfilter(ftype, line, prev, bpp)
        rows.append(line)
        prev = line

    out = []
    for line in rows:
        px = []
        if ctype == 3:
            per = 8 // depth
            mask = (1 << depth) - 1
            for x in range(w):
                b = line[x // per]
                idx = (b >> ((per - 1 - x % per) * depth)) & mask
                r, g, bl = plte[idx]
                a = trns[idx] if trns is not None and idx < len(trns) else 255
                px.append((r, g, bl, a))
        else:
            for x in range(w):
                o = x * channels
                if ctype == 0:
                    v = line[o]
                    px.append((v, v, v, 255))
                elif ctype == 4:
                    v = line[o]
                    px.append((v, v, v, line[o + 1]))
                elif ctype == 2:
                    px.append((line[o], line[o + 1], line[o + 2], 255))
                else:
                    px.append((line[o], line[o + 1], line[o + 2], line[o + 3]))
        out.append(px)
    return w, h, out


def unfilter(ftype, line, prev, bpp):
    n = len(line)
    if ftype == 0:
        return
    for x in range(n):
        a = line[x - bpp] if x >= bpp else 0
        b = prev[x]
        c = prev[x - bpp] if x >= bpp else 0
        if ftype == 1:
            p = a
        elif ftype == 2:
            p = b
        elif ftype == 3:
            p = (a + b) >> 1
        elif ftype == 4:
            pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
            p = a if pa <= pb and pa <= pc else (b if pb <= pc else c)
        else:
            raise PngError("不正なフィルタ種別: %d" % ftype)
        line[x] = (line[x] + p) & 0xFF


def to_bgr555(r, g, b):
    return (r >> 3) | ((g >> 3) << 5) | ((b >> 3) << 10)


def convert(w, h, px, bpp=4, transparent=None, sprite=None):
    """タイル列・パレット・(タイル順の)タイルインデックス画像を返す。
    transparent: (r,g,b) または None。Noneなら α<128 のピクセル、無ければ左上ピクセルの色を透明色(パレット0)とする。
    sprite: (sw, sh) を指定すると、その大きさのスプライト単位でタイルを並べる（1Dマッピング用）。"""
    if w % 8 or h % 8:
        raise ValueError("幅と高さは8の倍数にしてください（%dx%d）" % (w, h))
    maxc = 16 if bpp == 4 else 256
    has_alpha = any(p[3] < 128 for row in px for p in row)
    if transparent is not None:
        tcol = to_bgr555(*transparent)
    elif has_alpha:
        tcol = None
    else:
        tcol = to_bgr555(*px[0][0][:3])

    palette = [tcol if tcol is not None else 0]
    index = {}
    if tcol is not None:
        index[tcol] = 0
    img = []
    for row in px:
        out = []
        for (r, g, b, a) in row:
            if a < 128:
                out.append(0)
                continue
            c = to_bgr555(r, g, b)
            if c not in index:
                index[c] = len(palette)
                palette.append(c)
                if len(palette) > maxc:
                    raise ValueError("色数が%dを超えました（%dbpp）。減色してください" % (maxc, bpp))
            out.append(index[c])
        img.append(out)

    # タイル順序
    order = []
    if sprite:
        sw, sh = sprite
        if sw % 8 or sh % 8 or w % sw or h % sh:
            raise ValueError("--sprite の大きさは8の倍数で、画像サイズを割り切る必要があります")
        for oy in range(0, h, sh):
            for ox in range(0, w, sw):
                for ty in range(oy, oy + sh, 8):
                    for tx in range(ox, ox + sw, 8):
                        order.append((tx, ty))
    else:
        for ty in range(0, h, 8):
            for tx in range(0, w, 8):
                order.append((tx, ty))

    tiles = []
    for (tx, ty) in order:
        t = bytearray()
        for y in range(ty, ty + 8):
            row = img[y][tx:tx + 8]
            if bpp == 4:
                for x in range(0, 8, 2):
                    t.append((row[x] & 0xF) | ((row[x + 1] & 0xF) << 4))
            else:
                t.extend(row)
        tiles.append(bytes(t))
    return tiles, palette


def build_map(tiles, w, h, base=0):
    """重複タイルを除いたタイル列と、(w/8)x(h/8) のスクリーンエントリ配列を返す（反転検出なし）"""
    uniq = []
    seen = {}
    entries = []
    for t in tiles:
        if t not in seen:
            seen[t] = len(uniq)
            uniq.append(t)
        entries.append((seen[t] + base) & 0x3FF)
    return uniq, entries


def c_ident(s):
    s = re.sub(r"[^0-9A-Za-z_]", "_", s)
    return ("_" + s) if s[:1].isdigit() else s


def c_array(ctype, name, values, per_line=8, fmt="0x%04X"):
    lines = []
    for i in range(0, len(values), per_line):
        lines.append("  " + ", ".join(fmt % v for v in values[i:i + per_line]) + ",")
    return "const %s %s[%d] __attribute__((aligned(4))) = {\n%s\n};\n" % (ctype, name, len(values), "\n".join(lines))


def main(argv=None):
    ap = argparse.ArgumentParser(description="PNG → GBAタイル/パレット/マップ変換")
    ap.add_argument("png")
    ap.add_argument("-o", "--out", help="出力パス（拡張子なし）。既定は入力と同名")
    ap.add_argument("--bpp", type=int, choices=(4, 8), default=4)
    ap.add_argument("--name", help="C配列名の接頭辞（既定はファイル名）")
    ap.add_argument("--format", choices=("c", "bin"), default="c")
    ap.add_argument("--map", action="store_true", help="重複タイルを除去してタイルマップも出力（背景用）")
    ap.add_argument("--sprite", help="スプライトサイズ WxH（例 16x16）。1Dマッピング順に並べる")
    ap.add_argument("--transparent", help="透明色 RRGGBB（パレット0になる）")
    a = ap.parse_args(argv)

    out = a.out or os.path.splitext(a.png)[0]
    name = c_ident(a.name or os.path.basename(out))
    transparent = None
    if a.transparent:
        h = a.transparent.lstrip("#")
        transparent = (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))
    sprite = None
    if a.sprite:
        sw, sh = a.sprite.lower().split("x")
        sprite = (int(sw), int(sh))
    if a.map and sprite:
        ap.error("--map と --sprite は同時に使えません")

    w, h, px = read_png(a.png)
    tiles, pal = convert(w, h, px, bpp=a.bpp, transparent=transparent, sprite=sprite)
    entries = None
    if a.map:
        tiles, entries = build_map(tiles, w, h)
    img = b"".join(tiles)

    d = os.path.dirname(out)
    if d:
        os.makedirs(d, exist_ok=True)
    if a.format == "bin":
        with open(out + ".img.bin", "wb") as f:
            f.write(img)
        with open(out + ".pal.bin", "wb") as f:
            f.write(struct.pack("<%dH" % len(pal), *pal))
        if entries is not None:
            with open(out + ".map.bin", "wb") as f:
                f.write(struct.pack("<%dH" % len(entries), *entries))
    else:
        words = list(struct.unpack("<%dI" % (len(img) // 4), img))
        guard = name.upper() + "_H"
        hdr = ["#ifndef %s" % guard, "#define %s" % guard, "",
               "/* png2gba: %s %dx%d %dbpp, tiles=%d, colors=%d */" % (os.path.basename(a.png), w, h, a.bpp, len(tiles), len(pal)),
               "#define %s_TILES_LEN %d" % (name.upper(), len(img)),
               "#define %s_PAL_LEN %d" % (name.upper(), len(pal) * 2),
               "extern const unsigned int %s_tiles[%d];" % (name, len(words)),
               "extern const unsigned short %s_pal[%d];" % (name, len(pal))]
        src = ['#include "%s.h"' % os.path.basename(out), "", c_array("unsigned int", name + "_tiles", words, 6, "0x%08X"),
               c_array("unsigned short", name + "_pal", pal)]
        if entries is not None:
            hdr.append("#define %s_MAP_W %d" % (name.upper(), w // 8))
            hdr.append("#define %s_MAP_H %d" % (name.upper(), h // 8))
            hdr.append("extern const unsigned short %s_map[%d];" % (name, len(entries)))
            src.append(c_array("unsigned short", name + "_map", entries))
        hdr += ["", "#endif", ""]
        with open(out + ".h", "w", encoding="utf-8", newline="\n") as f:
            f.write("\n".join(hdr))
        with open(out + ".c", "w", encoding="utf-8", newline="\n") as f:
            f.write("\n".join(src))
    print("%s: %dx%d -> tiles=%d (%d bytes), colors=%d%s" % (
        a.png, w, h, len(tiles), len(img), len(pal), ", map=%d" % len(entries) if entries is not None else ""))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (PngError, ValueError) as e:
        print("エラー: %s" % e, file=sys.stderr)
        sys.exit(1)
