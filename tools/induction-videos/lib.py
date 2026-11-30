"""Shared drawing kit for the Bainz safety clips (1080x1920 vertical, 30 fps).
Headings and labels: Kilimanjaro, all caps. Paragraph text: Eighties Comeback."""
import math, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont

W, H, S, FPS = 1080, 1920, 2, 30
BG = (253, 247, 238); INK = (107, 26, 26); BLUSH = (240, 218, 203); MUTED = (140, 74, 68)
GREEN = (62, 107, 53); RED = (179, 38, 30); LINE = (227, 201, 186); STEEL = (176, 168, 160); WHITE = (255, 251, 245)
FONT = os.path.join(os.path.dirname(__file__), 'eighties.ttf')
_fc = {}


KILI = os.path.join(os.path.dirname(__file__), 'kili.otf')


def font(size, weight=700, width=100, kili=False):
    """kili=True: Kilimanjaro (headings, labels, all caps). Otherwise Eighties Comeback (paragraphs)."""
    k = (size, weight, width, kili)
    if k not in _fc:
        if kili:
            _fc[k] = ImageFont.truetype(KILI, int(size * S))
        else:
            f = ImageFont.truetype(FONT, int(size * S))
            f.set_variation_by_axes([weight, width])
            _fc[k] = f
    return _fc[k]


def clamp(x, a=0.0, b=1.0): return max(a, min(b, x))
def ease(t): t = clamp(t); return t * t * (3 - 2 * t)
def seg(t, a, b): return ease((t - a) / (b - a)) if b > a else float(t >= b)
def lerp(a, b, t): return a + (b - a) * t
def mix(c1, c2, t): return tuple(int(lerp(a, b, t)) for a, b in zip(c1, c2))


class Canvas:
    def __init__(self):
        self.im = Image.new('RGB', (W * S, H * S), BG)
        self.d = ImageDraw.Draw(self.im)

    def p(self, x, y): return (x * S, y * S)

    def line(self, pts, col, w):
        sp = [self.p(*q) for q in pts]
        self.d.line(sp, fill=col, width=int(w * S), joint='curve')
        r = w * S / 2
        for (x, y) in (sp[0], sp[-1]):
            self.d.ellipse((x - r, y - r, x + r, y + r), fill=col)

    def circle(self, x, y, r, fill=None, outline=None, w=0):
        self.d.ellipse((S * (x - r), S * (y - r), S * (x + r), S * (y + r)), fill=fill, outline=outline, width=int(w * S))

    def rect(self, x0, y0, x1, y1, fill=None, outline=None, w=0, r=0):
        self.d.rounded_rectangle((S * x0, S * y0, S * x1, S * y1), radius=int(r * S), fill=fill, outline=outline, width=int(w * S))

    def poly(self, pts, fill):
        self.d.polygon([self.p(*q) for q in pts], fill=fill)

    def text(self, x, y, s, size, col=INK, weight=700, width=100, anchor='mm', alpha=1.0, kili=True, caps=True):
        if alpha <= 0: return
        if kili and caps: s = s.upper()
        f = font(size, weight, width, kili)
        c = mix(BG, col, alpha)
        self.d.text(self.p(x, y), s, font=f, fill=c, anchor=anchor)

    def wrap(self, x, y, s, size, maxw, col=INK, weight=700, width=100, lh=1.15, alpha=1.0, anchor='ma', kili=True):
        if kili: s = s.upper()
        f = font(size, weight, width, kili)
        words, lines, cur = s.split(), [], ''
        for wd in words:
            t = (cur + ' ' + wd).strip()
            if f.getlength(t) / S <= maxw: cur = t
            else: lines.append(cur); cur = wd
        lines.append(cur)
        for i, ln in enumerate(lines):
            self.text(x, y + i * size * lh, ln, size, col, weight, width, anchor=anchor, alpha=alpha, kili=kili)
        return len(lines) * size * lh

    def frame(self):
        return self.im.resize((W, H), Image.LANCZOS)


# ---------- shared pieces ----------
LABEL = ['SAFETY']


def chrome(c, step, total):
    c.text(70, 112, 'Bainz.', 64, INK, anchor='ls', caps=False)
    c.text(W - 70, 108, 'SAFETY · ' + LABEL[0], 32, MUTED, 700, 100, anchor='rs')
    if step:
        for i in range(total):
            x0 = 70 + i * ((W - 140) / total)
            c.rect(x0 + 4, 150, x0 + (W - 140) / total - 4, 158, fill=INK if i < step else LINE, r=4)


def caption(c, title, sub, t, col=INK):
    a = seg(t, 0.0, 0.25)
    dy = (1 - a) * 30
    c.wrap(W / 2, 1450 + dy, title, 84, 940, col, 900, 88, lh=1.08, alpha=a)
    if sub:
        b = seg(t, 0.15, 0.4)
        c.wrap(W / 2, 1690 + dy, sub, 42, 900, MUTED, 500, 100, lh=1.25, alpha=b, kili=False)


def floor(c, y=1240):
    c.line([(90, y), (W - 90, y)], LINE, 8)


def crate(c, cx, cy, w=250, h=160, col=(41, 98, 160)):
    """milk crate centred at cx, cy (blue plastic with slots)"""
    c.rect(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, fill=col, r=14)
    for i in range(4):
        x = cx - w / 2 + 28 + i * (w - 56) / 3
        c.rect(x - 14, cy - h / 2 + 40, x + 14, cy + h / 2 - 22, fill=mix(col, (0, 0, 0), 0.35), r=6)
    c.rect(cx - 46, cy - h / 2 + 12, cx + 46, cy - h / 2 + 30, fill=mix(col, (0, 0, 0), 0.45), r=8)


def tick(c, x, y, r, t):
    a = seg(t, 0, 1)
    if a <= 0: return
    c.circle(x, y, r * a, fill=GREEN)
    if a > 0.5:
        k = (a - 0.5) * 2
        p0, p1, p2 = (x - r * .45, y), (x - r * .1, y + r * .35), (x + r * .5, y - r * .38)
        pts = [p0, (lerp(p0[0], p1[0], min(1, k * 2)), lerp(p0[1], p1[1], min(1, k * 2)))]
        if k > .5: pts = [p0, p1, (lerp(p1[0], p2[0], (k - .5) * 2), lerp(p1[1], p2[1], (k - .5) * 2))]
        c.line(pts, WHITE, r * 0.2)


def cross(c, x, y, r, t):
    a = seg(t, 0, 1)
    if a <= 0: return
    c.circle(x, y, r * a, fill=RED)
    if a > 0.6:
        k = r * 0.38
        c.line([(x - k, y - k), (x + k, y + k)], WHITE, r * 0.2)
        c.line([(x - k, y + k), (x + k, y - k)], WHITE, r * 0.2)


# ---------- figure ----------
def ik(sx, sy, tx, ty, l1, l2, bend=1):
    dx, dy = tx - sx, ty - sy
    d = min(math.hypot(dx, dy), l1 + l2 - 0.01)
    a = math.atan2(dy, dx)
    cosb = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)
    b = math.acos(cosb)
    ex, ey = sx + l1 * math.cos(a + bend * b), sy + l1 * math.sin(a + bend * b)
    hx, hy = sx + d * math.cos(a), sy + d * math.sin(a)
    return (ex, ey), (hx, hy)


def figure(c, ax, fy, knee, lean, hand=None, col=INK, back_col=None, scale=1.0, face=1):
    """ax: ankle x, fy: floor y, knee: 0 straight .. 1 deep squat, lean: torso degrees forward.
    hand: (x, y) target for hands or None (hands at sides). face: 1 faces right, -1 left."""
    L = 215 * scale; T = 300 * scale; HR = 56 * scale; LW = 30 * scale
    a = math.radians(lerp(4, 68, knee))
    ankle = (ax, fy - 20 * scale)
    kx = ankle[0] + face * math.sin(a) * L; ky = ankle[1] - math.cos(a) * L
    hx = kx - face * math.sin(a) * L * 1.25; hy = ky - math.cos(a) * L * 0.95
    t = math.radians(lean)
    sx = hx + face * math.sin(t) * T; sy = hy - math.cos(t) * T
    headx = hx + face * math.sin(t) * (T + HR + 16 * scale); heady = hy - math.cos(t) * (T + HR + 16 * scale)
    # legs (back leg slightly offset, lighter)
    c.line([(ankle[0] - face * 18 * scale, ankle[1]), (kx - face * 22 * scale, ky + 6 * scale), (hx, hy)], mix(col, BG, 0.35), LW)
    c.line([(ankle[0] + face * 34 * scale, fy - 8 * scale), ankle], col, LW * 0.9)
    c.line([ankle, (kx, ky), (hx, hy)], col, LW)
    # torso (spine) - colour can flag a bad back
    if back_col and abs(lean) > 30:
        # curved spine: bow it upward
        mx, my = (hx + sx) / 2, (hy + sy) / 2
        bow = 46 * scale * clamp((lean - 30) / 50)
        nx, ny = -(sy - hy), (sx - hx); n = math.hypot(nx, ny) or 1
        bx, by = mx + face * nx / n * bow * -1, my + ny / n * bow * -1
        if by > my: bx, by = mx - (bx - mx), my - (by - my)
        pts = [(hx, hy)] + [(((1 - u) ** 2) * hx + 2 * (1 - u) * u * bx + u * u * sx, ((1 - u) ** 2) * hy + 2 * (1 - u) * u * by + u * u * sy) for u in [i / 10 for i in range(1, 11)]]
        c.line(pts, back_col, LW * 1.15)
    else:
        c.line([(hx, hy), (sx, sy)], back_col or col, LW * 1.15)
    c.circle(headx, heady, HR, fill=col)
    # arms
    if hand is None:
        hand = (sx + face * math.sin(t) * 40 * scale + face * 30 * scale, sy + 290 * scale)
    e, hp = ik(sx, sy, hand[0], hand[1], 165 * scale, 165 * scale, bend=-face)
    c.line([(sx, sy), e, hp], col, LW * 0.85)
    return {'hip': (hx, hy), 'shoulder': (sx, sy), 'hand': hp, 'head': (headx, heady)}



# ---------- standard cards ----------
def title_card(lines, sub, foot='Bainz safety induction · 30 seconds'):
    def fn(c, t, d):
        a = seg(t, 0, .25)
        c.rect(0, 0, W, H, fill=INK)
        c.text(W / 2, 640, 'Bainz.', 140, BG, caps=False)
        col = BG if a > .99 else mix(INK, BG, a)
        y0 = 960 - (len(lines) - 1) * 90
        for i, ln in enumerate(lines):
            c.text(W / 2, y0 + i * 180, ln, 190 if len(ln) <= 9 else 150, col)
        b = seg(t, .3, .6)
        c.text(W / 2, y0 + (len(lines) - 1) * 180 + 200, sub, 36, mix(INK, BLUSH, b), 500, kili=False)
        c.text(W / 2, 1720, foot, 32, mix(INK, BLUSH, b), 600, kili=False)
    fn.dark = True
    return fn


def recap_card(items):
    def fn(c, t, d):
        c.rect(0, 0, W, H, fill=INK)
        c.text(W / 2, 430, 'REMEMBER', 60, BLUSH)
        step = 0.6 / max(1, len(items))
        y0 = 640 if len(items) <= 4 else 600
        gap = 190 if len(items) <= 4 else 160
        for i, s in enumerate(items):
            a = seg(t, .08 + i * step, .2 + i * step)
            c.text(W / 2, y0 + i * gap, s, 96 if len(s) <= 16 else 80, mix(INK, BG, a), 900, 80)
        b = seg(t, .7, .88)
        c.text(W / 2, 1560, 'Tick "I have read and understood"', 38, mix(INK, BLUSH, b), 600, kili=False)
        c.text(W / 2, 1620, 'when you are ready.', 38, mix(INK, BLUSH, b), 600, kili=False)
        c.text(W / 2, 1790, 'Bainz.', 80, mix(INK, BG, b), caps=False)
    fn.dark = True
    return fn


def label(c, x, y, s, t, col=INK, size=42):
    """small Kilimanjaro label that fades in once t passes 0"""
    a = clamp(t * 4)
    if a > 0: c.text(x, y, s, size, mix(BG, col, a))


def arrow(c, x0, y0, x1, y1, col=INK, w=10, t=1.0):
    t = clamp(t)
    if t <= 0: return
    x1, y1 = lerp(x0, x1, t), lerp(y0, y1, t)
    c.line([(x0, y0), (x1, y1)], col, w)
    ang = math.atan2(y1 - y0, x1 - x0); k = w * 3.2
    c.poly([(x1 + math.cos(ang) * k * .6, y1 + math.sin(ang) * k * .6),
            (x1 + math.cos(ang + 2.5) * k, y1 + math.sin(ang + 2.5) * k),
            (x1 + math.cos(ang - 2.5) * k, y1 + math.sin(ang - 2.5) * k)], col)


def bubble(c, x, y, w, h, s, t, col=INK, fill=WHITE, tail=(-1, 1), size=40):
    a = seg(t, 0, .3)
    if a <= 0: return
    sc = lerp(.6, 1, a)
    ww, hh = w * sc, h * sc
    c.rect(x - ww / 2, y - hh / 2, x + ww / 2, y + hh / 2, fill=fill, outline=col, w=5, r=30)
    tx, ty = x + tail[0] * ww * .25, y + tail[1] * hh / 2
    c.poly([(tx - 20, ty - 3), (tx + 20, ty - 3), (tx + tail[0] * 30, ty + 45)], col)
    c.poly([(tx - 13, ty - 6), (tx + 13, ty - 6), (tx + tail[0] * 22, ty + 32)], fill)
    if a > .6: c.text(x, y, s, size, mix(fill, col, (a - .6) / .4))


def build(name, scenes, picks=None):
    """scenes: [(fn, seconds)]. argv: frames [scene idx...] | video"""
    mode = sys.argv[1] if len(sys.argv) > 1 else 'frames'
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out', name)
    os.makedirs(out, exist_ok=True)
    def rf(fn, t, d, fade=1.0):
        c = Canvas(); fn(c, t, d)
        im = c.frame()
        if fade < 1:
            im = Image.blend(Image.new('RGB', (W, H), INK if getattr(fn, 'dark', False) else BG), im, fade)
        return im
    if mode == 'frames':
        only = [int(x) for x in sys.argv[2:]] or list(range(len(scenes)))
        files = []
        for i in only:
            fn, d = scenes[i]
            for t in (picks or {}).get(i, [.9]):
                p = os.path.join(out, 'f%d_%02d.png' % (i, int(t * 100))); rf(fn, t, d).save(p); files.append(p)
        ims = [Image.open(f).resize((360, 640)) for f in files]
        cols = min(5, len(ims)); rows = (len(ims) + cols - 1) // cols
        sheet = Image.new('RGB', (360 * cols, 640 * rows), 'white')
        for k, im in enumerate(ims): sheet.paste(im, ((k % cols) * 360, (k // cols) * 640))
        sheet.save(os.path.join(out, 'sheet.png')); print('sheet', os.path.join(out, 'sheet.png'))
        return
    names = []
    for i, (fn, d) in enumerate(scenes):
        n = int(round(d * FPS)); tmp = os.path.join(out, 'sc%d.tmp.mp4' % i); dst = os.path.join(out, 'sc%d.mp4' % i)
        p = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '%dx%d' % (W, H), '-r', str(FPS), '-i', '-',
                              '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', tmp], stdin=subprocess.PIPE)
        for f in range(n):
            p.stdin.write(rf(fn, f / (n - 1), d, fade=clamp(f / 8) if i else 1.0).tobytes())
        p.stdin.close()
        if p.wait() == 0: os.replace(tmp, dst); names.append(dst)
    lst = os.path.join(out, 'list.txt')
    with open(lst, 'w') as fh: fh.write(''.join("file '%s'\n" % os.path.basename(x) for x in names))
    final = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'clips', name + '.mp4')
    os.makedirs(os.path.dirname(final), exist_ok=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', '-movflags', '+faststart', final + '.tmp.mp4'], check=True)
    os.replace(final + '.tmp.mp4', final); print('video', final)
