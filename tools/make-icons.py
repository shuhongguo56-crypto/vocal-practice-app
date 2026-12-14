"""生成 PWA / iOS 主屏幕所需的 PNG 图标（确定性、无外部依赖，仅需 Pillow）。

用法：python tools/make-icons.py
产物：icon-192.png / icon-512.png / apple-touch-icon.png

iOS 的 apple-touch-icon 必须是「不透明、方形、无圆角」——圆角由 iOS 自己加，
若给它带透明圆角的图，主屏图标会出现黑底。因此单独生成一版方形满底。
"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SS = 4  # 超采样倍数，保证缩小后边缘平滑
BG = (23, 105, 170, 255)   # #1769aa
FG = (255, 255, 255, 255)

# 与 icon.svg 完全一致的声波线条（192 坐标系）
LINES = [
    ((40, 96), (54, 96)),    # M40 96h14
    ((62, 74), (62, 118)),   # M62 74v44
    ((82, 58), (82, 134)),   # M82 58v76
    ((102, 44), (102, 148)), # M102 44v104
    ((122, 62), (122, 130)), # M122 62v68
    ((142, 78), (142, 114)), # M142 78v36
    ((150, 96), (162, 96)),  # M162 96h-12
]
WIDTH = 11
RADIUS = 38


def render(size: int, rounded: bool) -> Image.Image:
    s = size * SS
    scale = s / 192
    img = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if rounded:
        d.rounded_rectangle((0, 0, s - 1, s - 1), radius=RADIUS * scale, fill=BG)
    else:
        d.rectangle((0, 0, s - 1, s - 1), fill=BG)
    w = WIDTH * scale
    for (x1, y1), (x2, y2) in LINES:
        a, b = (x1 * scale, y1 * scale), (x2 * scale, y2 * scale)
        d.line((a, b), fill=FG, width=int(w))
        r = w / 2
        for (x, y) in (a, b):
            d.ellipse((x - r, y - r, x + r, y + r), fill=FG)
    return img.resize((size, size), Image.LANCZOS)


def main():
    for name, size, rounded in (
        ('icon-192.png', 192, True),
        ('icon-512.png', 512, True),
        ('apple-touch-icon.png', 180, False),
    ):
        p = ROOT / name
        render(size, rounded).save(p, 'PNG', optimize=True)
        print(f'{name}: {size}x{size}, {p.stat().st_size} bytes')


if __name__ == '__main__':
    main()
