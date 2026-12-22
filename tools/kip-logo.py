# The app's logo: Kip's head. A lilac robot head with an antenna and ears; its dark visor is the screen face the
# island and the sidebar show (KipFace in src/kip/Kip.tsx): two cyan eyes, and here a smile under them.
# python tools/kip-logo.py <an empty folder>   then copy: krypt.png to resources/, public/ (also as kip.png) and
# extension/icon.png; krypt-mac.png and krypt.ico to resources/. Needs Pillow.
import sys
from PIL import Image, ImageDraw, ImageFilter

OUT = sys.argv[1]
SS = 4  # supersample
HEAD_TOP, HEAD_BOT = (0xBC, 0xA6, 0xFF), (0x86, 0x58, 0xF0)
EAR = (0x6A, 0x47, 0xD0)
VISOR_TOP, VISOR_BOT = (0x2A, 0x1F, 0x45), (0x17, 0x11, 0x2A)
EYE = (0x7D, 0xF9, 0xE9)
TILE = (0x12, 0x0E, 0x1E)


def vgrad(n, y0, y1, top, bot):
    im = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for y in range(int(y0), int(y1) + 1):
        t = (y - y0) / max(1, y1 - y0)
        d.line([(0, y), (n, y)], fill=tuple(int(top[i] + (bot[i] - top[i]) * t) for i in range(3)) + (255,))
    return im


def head(size, pad=0.0, tile=False, small=False):
    """Kip's head in a square of `size` px, inset by `pad` (a fraction). `tile`: on a dark rounded tile (macOS).
    `small`: for 32 px and under, where the smile is dropped and the eyes and antenna are drawn heavier."""
    n = size * SS
    im = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    if tile:
        m = Image.new('L', (n, n), 0)
        a = int(n * 0.098)
        ImageDraw.Draw(m).rounded_rectangle([a, a, n - a - 1, n - a - 1], radius=int((n - 2 * a) * 0.225), fill=255)
        im.paste(Image.new('RGBA', (n, n), TILE + (255,)), (0, 0), m)
    o = n * pad
    w = n - 2 * o
    X = lambda f: o + w * f
    Y = lambda f: o + w * f
    d = ImageDraw.Draw(im)

    # Antenna: a stem and a cyan ball, with the ball's glow.
    stem = w * (0.05 if small else 0.036)
    d.rounded_rectangle([X(0.5) - stem / 2, Y(0.13), X(0.5) + stem / 2, Y(0.30)], radius=stem / 2, fill=HEAD_BOT + (255,))
    r = w * (0.075 if small else 0.058)
    ball = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    ImageDraw.Draw(ball).ellipse([X(0.5) - r, Y(0.10) - r, X(0.5) + r, Y(0.10) + r], fill=EYE + (255,))
    glow = ball.filter(ImageFilter.GaussianBlur(w * 0.03))
    glow.putalpha(glow.getchannel("A").point(lambda v: int(v * 0.28)))
    im = Image.alpha_composite(Image.alpha_composite(im, glow), ball)
    d = ImageDraw.Draw(im)

    # Ears, behind the head.
    for x0, x1 in ((0.045, 0.16), (0.84, 0.955)):
        d.rounded_rectangle([X(x0), Y(0.47), X(x1), Y(0.69)], radius=w * 0.045, fill=EAR + (255,))

    # The head.
    hb = [X(0.11), Y(0.25), X(0.89), Y(0.93)]
    hm = Image.new('L', (n, n), 0)
    ImageDraw.Draw(hm).rounded_rectangle(hb, radius=w * 0.2, fill=255)
    im.paste(vgrad(n, hb[1], hb[3], HEAD_TOP, HEAD_BOT), (0, 0), hm)

    # The visor: Kip's screen face.
    vb = [X(0.215), Y(0.385), X(0.785), Y(0.80)]
    vm = Image.new('L', (n, n), 0)
    ImageDraw.Draw(vm).rounded_rectangle(vb, radius=w * 0.115, fill=255)
    im.paste(vgrad(n, vb[1], vb[3], VISOR_TOP, VISOR_BOT), (0, 0), vm)

    # Eyes and smile, with their glow kept inside the visor.
    face = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    fd = ImageDraw.Draw(face)
    ew, eh = w * (0.10 if small else 0.085), w * (0.19 if small else 0.15)
    cy = Y(0.59 if small else 0.555)
    for cx in (X(0.385), X(0.615)):
        fd.rounded_rectangle([cx - ew / 2, cy - eh / 2, cx + ew / 2, cy + eh / 2], radius=ew / 2, fill=EYE + (255,))
    if not small:
        fd.arc([X(0.43), Y(0.60), X(0.57), Y(0.735)], start=25, end=155, fill=EYE + (255,), width=max(SS, int(w * 0.024)))
    glow = face.filter(ImageFilter.GaussianBlur(w * 0.035))
    glow.putalpha(glow.getchannel('A').point(lambda v: int(v * 0.7)))
    inside = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    inside.paste(glow, (0, 0), vm)
    im = Image.alpha_composite(Image.alpha_composite(im, inside), face)
    return im.resize((size, size), Image.LANCZOS)


head(512).save(f'{OUT}/krypt.png')
head(1024, pad=0.2, tile=True).save(f'{OUT}/krypt-mac.png')  # macOS icons sit on a tile inside a margin
# One drawing per size: the small ones are not the large one shrunk.
frames = [head(s, small=s <= 32) for s in (256, 128, 64, 48, 32, 24, 16)]
frames[0].save(f'{OUT}/krypt.ico', format='ICO', append_images=frames[1:], sizes=[(f.width, f.height) for f in frames])
for s in (128, 32, 16):
    head(s, small=s <= 32).save(f'{OUT}/preview-{s}.png')
print('ok')
