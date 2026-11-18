#!/usr/bin/env python3
"""生成扩展图标 PNG（16 / 48 / 128），只用 Python 标准库，无第三方依赖。

图案：蓝紫渐变圆角方块 + 三条白色文本线 + 右下角"清除格式"橡皮标记。
运行：python tools/make_icons.py
"""
import os
import struct
import zlib

OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "icons")
BLUE = (79, 107, 255)
PURPLE = (124, 77, 255)
WHITE = (255, 255, 255)


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def inside_round_rect(x, y, w, h, r):
    """像素中心是否落在圆角矩形内"""
    px, py = x + 0.5, y + 0.5
    if px < r and py < r:
        return (px - r) ** 2 + (py - r) ** 2 <= r * r
    if px > w - r and py < r:
        return (px - (w - r)) ** 2 + (py - r) ** 2 <= r * r
    if px < r and py > h - r:
        return (px - r) ** 2 + (py - (h - r)) ** 2 <= r * r
    if px > w - r and py > h - r:
        return (px - (w - r)) ** 2 + (py - (h - r)) ** 2 <= r * r
    return 0 <= px <= w and 0 <= py <= h


def set_px(pixels, w, h, x, y, color, alpha=255):
    if 0 <= x < w and 0 <= y < h:
        pixels[y][x] = (color[0], color[1], color[2], alpha)


def fill_rect(pixels, w, h, x0, y0, x1, y1, color, radius=0):
    for y in range(int(y0), int(y1) + 1):
        for x in range(int(x0), int(x1) + 1):
            if radius:
                dx = max(x0 + radius - x - 0.5, x + 0.5 - (x1 - radius), 0)
                dy = max(y0 + radius - y - 0.5, y + 0.5 - (y1 - radius), 0)
                if dx * dx + dy * dy > radius * radius:
                    continue
            set_px(pixels, w, h, x, y, color)


def draw_line(pixels, w, h, x0, y0, x1, y1, color, thickness):
    steps = int(max(abs(x1 - x0), abs(y1 - y0)) * 4) + 1
    half = max(0.5, thickness / 2.0)
    for i in range(steps + 1):
        t = i / steps
        cx, cy = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
        for yy in range(int(cy - half - 1), int(cy + half + 2)):
            for xx in range(int(cx - half - 1), int(cx + half + 2)):
                if (xx + 0.5 - cx) ** 2 + (yy + 0.5 - cy) ** 2 <= half * half:
                    set_px(pixels, w, h, xx, yy, color)


def make_icon(size):
    w = h = size
    pixels = [[(0, 0, 0, 0) for _ in range(w)] for _ in range(h)]
    radius = size * 0.22

    # 背景：对角渐变
    for y in range(h):
        for x in range(w):
            if inside_round_rect(x, y, w, h, radius):
                t = (x + y) / max(1, (w + h - 2))
                set_px(pixels, w, h, x, y, lerp(BLUE, PURPLE, t))

    s = size / 48.0  # 以 48px 为设计基准等比缩放
    lw = max(1.0, 3.2 * s)          # 线宽
    left = 10 * s
    top = 15 * s

    # 三条"文本线"，长度递减
    for idx, length in enumerate((27, 22, 16)):
        y0 = top + idx * 7.5 * s
        fill_rect(pixels, w, h, left, y0, left + length * s, y0 + lw, WHITE, lw / 2)

    # 前两条左端的小方块：代表被剥离的格式标记
    for idx in (0, 1):
        y0 = top + idx * 7.5 * s + 5.2 * s
        fill_rect(pixels, w, h, left + 30 * s, y0, left + 33 * s, y0 + 2.2 * s, WHITE, 0.6 * s)

    # 右下角：白色圆角"橡皮"，中间一条斜线表示清除
    ex0, ey0 = size * 0.60, size * 0.60
    ex1, ey1 = size * 0.90, size * 0.90
    er = size * 0.09
    for y in range(int(ey0), int(ey1) + 1):
        for x in range(int(ex0), int(ex1) + 1):
            px, py = x + 0.5, y + 0.5
            cx = min(max(px, ex0 + er), ex1 - er)
            cy = min(max(py, ey0 + er), ey1 - er)
            if (px - cx) ** 2 + (py - cy) ** 2 <= er * er:
                if inside_round_rect(x, y, w, h, radius):
                    set_px(pixels, w, h, x, y, WHITE)
    draw_line(pixels, w, h,
              ex0 + 0.20 * (ex1 - ex0), ey0 + 0.72 * (ey1 - ey0),
              ex0 + 0.72 * (ex1 - ex0), ey0 + 0.20 * (ey1 - ey0),
              BLUE, max(1.0, 2.0 * s))

    return w, h, pixels


def write_png(path, w, h, pixels):
    raw = bytearray()
    for row in pixels:
        raw.append(0)  # filter type: None
        for r, g, b, a in row:
            raw += bytes((r, g, b, a))

    def chunk(tag, data):
        return (struct.pack(">I", len(data)) + tag + data +
                struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF))

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)  # RGBA, 8-bit
    blob = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) +
            chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))
    with open(path, "wb") as f:
        f.write(blob)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    for size in (16, 48, 128):
        w, h, pixels = make_icon(size)
        path = os.path.join(OUT_DIR, "icon%d.png" % size)
        write_png(path, w, h, pixels)
        print("wrote %s (%dx%d, %d bytes)" % (path, w, h, os.path.getsize(path)))


if __name__ == "__main__":
    main()
