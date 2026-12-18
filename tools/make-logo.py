"""Draws the Cratewalk logo (a crate with a short trail of steps) as SVG and PNG set.
Run from the repo root: python tools/make-logo.py   (needs Pillow)"""
from PIL import Image, ImageDraw

TOP, BOT = (20, 184, 166), (14, 116, 144)
FACES = [
    ([(256, 110), (366, 173), (256, 236), (146, 173)], (255, 255, 255)),
    ([(146, 173), (256, 236), (256, 362), (146, 299)], (224, 245, 243)),
    ([(256, 236), (366, 173), (366, 299), (256, 362)], (160, 224, 217)),
]
DOTS = [(168, 416), (232, 436), (300, 424)]

def svg() -> str:
    faces = ''.join(f'<polygon points="{" ".join(f"{x},{y}" for x, y in p)}" fill="rgb{c}"/>' for p, c in FACES)
    dots = ''.join(f'<circle cx="{x}" cy="{y}" r="14" fill="#fff" opacity="{o}"/>' for (x, y), o in zip(DOTS, (0.55, 0.75, 0.95)))
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">'
            f'<stop offset="0" stop-color="rgb{TOP}"/><stop offset="1" stop-color="rgb{BOT}"/></linearGradient></defs>'
            f'<rect width="512" height="512" rx="116" fill="url(#g)"/>{faces}{dots}</svg>\n')

def png(size: int, round_corners: bool, scale: float = 1.0) -> Image.Image:
    k = 4
    s = size * k
    img = Image.new('RGB', (s, s))
    px = img.load()
    for y in range(s):
        t = y / (s - 1)
        row = tuple(round(TOP[i] + (BOT[i] - TOP[i]) * t) for i in range(3))
        for x in range(s):
            px[x, y] = row
    d = ImageDraw.Draw(img, 'RGBA')
    f = s / 512
    def tr(p):
        return ((256 + (p[0] - 256) * scale) * f, (256 + (p[1] - 256) * scale) * f)
    for pts, c in FACES:
        d.polygon([tr(p) for p in pts], fill=c + (255,))
    for (x, y), a in zip(DOTS, (140, 190, 245)):
        cx, cy = tr((x, y))
        r = 14 * scale * f
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 255, 255, a))
    img = img.resize((size, size), Image.LANCZOS).convert('RGBA')
    if round_corners:
        mask = Image.new('L', (s, s), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, s - 1, s - 1], radius=int(116 * f), fill=255)
        img.putalpha(mask.resize((size, size), Image.LANCZOS))
    return img

if __name__ == '__main__':
    out = 'public/icons/'
    open(out + 'icon.svg', 'w', encoding='utf8').write(svg())
    for name, size, rc, sc in [('icon-512', 512, True, 1), ('icon-192', 192, True, 1), ('maskable-512', 512, False, 0.78),
                               ('apple-touch-icon', 180, False, 0.9), ('favicon-32', 32, True, 1), ('favicon-16', 16, True, 1), ('og-icon', 512, True, 1)]:
        png(size, rc, sc).save(out + name + '.png')
    print('logo written')
