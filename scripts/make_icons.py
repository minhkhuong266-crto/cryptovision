"""Sinh bộ biểu tượng và màn hình khởi động (splash) cho bản cài trên điện thoại (PWA).

Chạy lại khi muốn đổi nhận diện:  python scripts/make_icons.py   (cần Pillow: pip install pillow)
Kết quả ghi vào public/icons, public/splash và src/app (icon.png, apple-icon.png, favicon.ico).
"""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
APP = ROOT / "src" / "app"

BG_TOP, BG_BOTTOM = (30, 24, 72), (9, 12, 24)
SPLASH_BG = (9, 12, 24)  # #090C18 – trùng background_color của manifest
RING = (157, 140, 255)
CANDLES = [  # (tâm x, thân trên, thân dưới, râu trên, râu dưới, màu) theo tỉ lệ của khung nội dung
    (0.30, 0.52, 0.70, 0.46, 0.76, (124, 108, 240)),
    (0.50, 0.40, 0.62, 0.33, 0.69, (157, 140, 255)),
    (0.70, 0.26, 0.52, 0.19, 0.60, (0, 200, 120)),
]

# Màn hình khởi động iOS: (rộng, cao) điểm CSS và tỉ lệ điểm ảnh. iOS chỉ dùng ảnh khớp đúng kích thước máy.
SPLASH = [
    (440, 956, 3), (430, 932, 3), (428, 926, 3), (420, 912, 3), (414, 896, 3), (414, 896, 2),
    (402, 874, 3), (393, 852, 3), (390, 844, 3), (375, 812, 3), (375, 667, 2),
]


def gradient(size: int) -> Image.Image:
    col = Image.new("RGB", (1, size))
    px = col.load()
    for y in range(size):
        t = y / max(1, size - 1)
        px[0, y] = tuple(round(a + (b - a) * t) for a, b in zip(BG_TOP, BG_BOTTOM))
    return col.resize((size, size))


def draw_mark(img: Image.Image, box: tuple[float, float, float]) -> None:
    """Vẽ đồng xu (vòng tròn) chứa 3 cây nến tăng dần trong khung vuông (x0, y0, cạnh)."""
    x0, y0, s = box
    d = ImageDraw.Draw(img)
    d.ellipse([x0, y0, x0 + s, y0 + s], outline=RING, width=max(2, round(0.07 * s)))
    bw, ww = 0.13 * s, 0.035 * s
    for cx, bt, bb, wt, wb, color in CANDLES:
        x = x0 + cx * s
        d.rounded_rectangle([x - ww / 2, y0 + wt * s, x + ww / 2, y0 + wb * s], radius=ww / 2, fill=color)
        d.rounded_rectangle([x - bw / 2, y0 + bt * s, x + bw / 2, y0 + bb * s], radius=0.025 * s, fill=color)


def icon(size: int, pad: float, transparent_corners: bool = False) -> Image.Image:
    """`pad` = lề mỗi bên theo tỉ lệ cạnh. Vẽ lớn gấp 4 rồi thu nhỏ để nét mịn."""
    big = size * 4
    img = gradient(big)
    draw_mark(img, (big * pad, big * pad, big * (1 - 2 * pad)))
    img = img.resize((size, size), Image.LANCZOS)
    if transparent_corners:  # biểu tượng trình duyệt (favicon): bo góc
        mask = Image.new("L", (big, big), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, big - 1, big - 1], radius=big * 0.22, fill=255)
        img = img.convert("RGBA")
        img.putalpha(mask.resize((size, size), Image.LANCZOS))
    return img


def font(px: int, bold: bool = True):
    for name in (("segoeuib.ttf" if bold else "segoeui.ttf"), "arialbd.ttf" if bold else "arial.ttf", "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(name, px)
        except OSError:
            continue
    return None


def splash(w: int, h: int) -> Image.Image:
    img = Image.new("RGB", (w, h), SPLASH_BG)
    side = round(w * 0.30)
    tile = icon(side, 0.16)
    mask = Image.new("L", (side * 4, side * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, side * 4 - 1, side * 4 - 1], radius=side * 4 * 0.225, fill=255)
    top = round(h * 0.40 - side / 2)
    img.paste(tile, ((w - side) // 2, top), mask.resize((side, side), Image.LANCZOS))
    d = ImageDraw.Draw(img)
    title, sub = font(round(w * 0.062)), font(round(w * 0.030), bold=False)
    if title:
        d.text((w / 2, top + side + w * 0.07), "CryptoVision", font=title, fill=(241, 245, 249), anchor="mm")
    if sub:
        d.text((w / 2, top + side + w * 0.135), "Dữ liệu công khai · Tính trên máy bạn", font=sub, fill=(148, 163, 184), anchor="mm")
    return img


def main() -> None:
    icons, sp = PUBLIC / "icons", PUBLIC / "splash"
    icons.mkdir(parents=True, exist_ok=True)
    sp.mkdir(parents=True, exist_ok=True)

    icon(192, 0.16).save(icons / "icon-192.png", optimize=True)
    icon(512, 0.16).save(icons / "icon-512.png", optimize=True)
    icon(512, 0.24).save(icons / "icon-maskable-512.png", optimize=True)  # nội dung nằm trong vùng an toàn 80% của Android
    icon(180, 0.15).save(icons / "apple-touch-icon.png", optimize=True)   # iOS tự bo góc, ảnh phải kín nền
    icon(180, 0.15).save(APP / "apple-icon.png", optimize=True)
    icon(96, 0.13, transparent_corners=True).save(APP / "icon.png", optimize=True)
    icon(64, 0.12, transparent_corners=True).save(APP / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])

    for w, h, dpr in SPLASH:
        splash(w * dpr, h * dpr).save(sp / f"splash-{w * dpr}x{h * dpr}.png", optimize=True)

    total = sum(f.stat().st_size for d in (icons, sp) for f in d.glob("*.png"))
    print(f"Da tao {len(list(icons.glob('*.png')))} bieu tuong, {len(list(sp.glob('*.png')))} man hinh khoi dong ({total / 1024:.0f} KB)")


if __name__ == "__main__":
    main()