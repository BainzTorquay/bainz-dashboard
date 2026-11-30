"""Bainz safety sample clip: Lifting safely. 1080x1920 vertical, 30 fps.
Usage: python3 render.py frames  -> key frames as PNG for checking
       python3 render.py video   -> scenes encoded + joined into lifting.mp4"""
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
def chrome(c, step, total):
    c.text(70, 112, 'Bainz.', 64, INK, anchor='ls', caps=False)
    c.text(W - 70, 108, 'SAFETY · LIFTING', 32, MUTED, 700, 100, anchor='rs')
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


# ---------- scenes ----------
def s_title(c, t, d):
    a = seg(t, 0, .25)
    c.rect(0, 0, W, H, fill=INK)
    c.text(W / 2, 640, 'Bainz.', 140, BG, caps=False)
    c.d.text(c.p(W / 2, 640), '', font=font(10))
    col = mix(INK, BG, a)
    c.text(W / 2, 900, 'LIFTING', 190, BG if a > .99 else col, 900, 70)
    c.text(W / 2, 1080, 'SAFELY', 190, BG if a > .99 else col, 900, 70)
    b = seg(t, .3, .6)
    c.text(W / 2, 1290, 'Milk crates · oil drums · flour bags · dishwasher trays', 36, mix(INK, BLUSH, b), 500, kili=False)
    c.text(W / 2, 1720, 'Bainz safety induction · 30 seconds', 32, mix(INK, BLUSH, b), 600, kili=False)


def s_wrong(c, t, d):
    chrome(c, 1, 5); floor(c)
    k = seg(t, .05, .45)
    lean = lerp(2, 78, k)
    crate(c, 700, 1240 - 80)
    figure(c, 400, 1240, 0.05, lean, hand=(lerp(520, 640, k), lerp(1010, 1110, k)), back_col=mix(INK, RED, seg(t, .35, .55)))
    cross(c, 900, 360, 70, (t - .5) / .15)
    if t > .55:
        a = seg(t, .55, .7)
        c.text(500, 560, 'Back takes the load', 42, mix(BG, RED, a), 700)
    caption(c, "Don't bend from your back", 'Straight legs + rounded back = injured back.', (t - .45) / .55, RED)


def s_right(c, t, d):
    chrome(c, 2, 5); floor(c)
    down = seg(t, .05, .32); up = seg(t, .45, .78)
    knee = lerp(0.05, 1.0, down) * (1 - up) + 0.05 * up
    lean = lerp(2, 24, down) * (1 - up) + 6 * up
    cy_floor = 1240 - 80
    hold_y = lerp(cy_floor, 930, up)
    hold_x = lerp(590, 545, up)
    if t < .45:
        crate(c, 660, cy_floor)
        hand = (lerp(520, 560, down), lerp(1010, cy_floor - 50, down))
        figure(c, 400, 1240, knee, lean, hand=hand, back_col=mix(INK, GREEN, seg(t, .25, .4)))
    else:
        f = figure(c, 400, 1240, knee, lean, hand=(hold_x - 95, hold_y - 50), back_col=GREEN)
        crate(c, hold_x, hold_y)
    tick(c, 900, 360, 70, (t - .78) / .12)
    caption(c, 'Bend your knees. Keep it close.', "Back straight, load against your body. Don't twist: turn with your feet.", (t - .3) / .6, GREEN)


def s_split(c, t, d):
    chrome(c, 3, 5); floor(c)
    m = seg(t, .25, .6)
    base = 1240
    # bottom two stay
    crate(c, 340, base - 80); crate(c, 340, base - 240)
    # top two move to new stack
    x = lerp(340, 740, m)
    lift = math.sin(m * math.pi) * 120
    crate(c, x, lerp(base - 400, base - 80, m) - lift * 0.3, col=(41, 98, 160))
    crate(c, x, lerp(base - 560, base - 240, m) - lift * 0.3, col=(41, 98, 160))
    if t < .25:
        c.text(340, 520, 'Full stack: too heavy', 42, mix(BG, RED, seg(t, 0, .15)), 700)
    if t > .6:
        a = seg(t, .6, .75)
        c.text(340, 870, '2 at a time', 42, mix(BG, GREEN, a), 700)
        c.text(740, 870, '2 at a time', 42, mix(BG, GREEN, a), 700)
    tick(c, 900, 360, 70, (t - .7) / .12)
    caption(c, 'Split heavy loads', 'Never lift a full stack of milk crates. Take two trips.', (t - .5) / .5, INK)


def plates_on_tray(c, x0, y0, n, w):
    for i in range(n):
        px = x0 + 30 + i * (w - 60) / max(1, 7)
        c.rect(px - 9, y0 - 120, px + 9, y0 - 6, fill=WHITE, outline=STEEL, w=3, r=8)


def s_dish(c, t, d):
    chrome(c, 4, 5); floor(c)
    # dishwasher body
    c.rect(130, 700, 560, 1240, fill=(214, 208, 200), r=18)
    c.rect(150, 720, 540, 760, fill=STEEL, r=8)
    c.rect(160, 790, 530, 1180, fill=(60, 52, 50), r=10)
    # bench to the right
    c.rect(640, 1000, 980, 1030, fill=(196, 170, 140), r=6)
    c.rect(660, 1030, 680, 1240, fill=(196, 170, 140)); c.rect(940, 1030, 960, 1240, fill=(196, 170, 140))
    slide = seg(t, .05, .3)
    tray_x = lerp(170, 520, slide)
    ty = 1150
    # tray on rails
    if slide > 0: c.rect(530, ty + 8, tray_x + 360, ty + 18, fill=STEEL)
    c.rect(tray_x, ty - 10, tray_x + 340, ty + 10, fill=STEEL, r=6)
    # plates move to bench one by one
    n = 8
    moved = int(clamp((t - .35) / .45) * n * 1.0001)
    plates_on_tray(c, tray_x, ty - 10, n - moved, 340)
    for i in range(moved):
        sx = 700 + i * 30
        c.rect(sx - 9, 1000 - 114, sx + 9, 1000, fill=WHITE, outline=STEEL, w=3, r=8)
    if t > .35 and moved < n:
        k = ((t - .35) / .45 * n) % 1
        fx = lerp(tray_x + 30 + (n - moved - 1) * (280 / 7), 700 + moved * 30, ease(k))
        fy = lerp(ty - 70, 940, ease(k)) - math.sin(k * math.pi) * 140
        c.rect(fx - 9, fy - 57, fx + 9, fy + 57, fill=WHITE, outline=STEEL, w=3, r=8)
    c.text(345, 640, 'Slide the tray out', 42, mix(BG, INK, seg(t, .05, .2)), 700)
    c.text(810, 820, 'A few plates at a time', 38, mix(BG, GREEN, seg(t, .4, .55)), 700)
    tick(c, 900, 360, 70, (t - .82) / .1)
    caption(c, 'Never lift a full dishwasher tray', 'Open the dishwasher, slide the tray out and unload the plates a few at a time.', (t - .25) / .6, INK)


def s_help(c, t, d):
    chrome(c, 5, 5); floor(c)
    k = seg(t, .1, .5)
    y = lerp(1160, 830, k)
    figure(c, 330, 1240, lerp(.7, .05, k), lerp(20, 4, k), hand=(450, y - 10))
    figure(c, 750, 1240, lerp(.7, .05, k), lerp(20, 4, k), hand=(630, y - 10), face=-1, col=MUTED)
    c.rect(440, y - 70, 640, y + 70, fill=(196, 150, 100), r=10)
    c.rect(440, y - 8, 640, y + 8, fill=(170, 125, 80))
    tick(c, 900, 360, 70, (t - .55) / .15)
    caption(c, 'Heavy or awkward? Ask for help.', 'Oil drums and flour bags are up to 20 kg. Two people, one lift.', (t - .3) / .55, INK)


def s_end(c, t, d):
    c.rect(0, 0, W, H, fill=INK)
    c.text(W / 2, 430, 'REMEMBER', 60, BLUSH, 800, 100)
    items = ['Bend your knees', 'Keep it close', 'Split the load', 'Ask for help']
    for i, s in enumerate(items):
        a = seg(t, .08 + i * .12, .2 + i * .12)
        c.text(W / 2, 640 + i * 190, s, 96, mix(INK, BG, a), 900, 80)
    b = seg(t, .65, .85)
    c.text(W / 2, 1560, 'Tick "I have read and understood"', 38, mix(INK, BLUSH, b), 600, kili=False)
    c.text(W / 2, 1620, 'when you are ready.', 38, mix(INK, BLUSH, b), 600, kili=False)
    c.text(W / 2, 1790, 'Bainz.', 80, mix(INK, BG, b), caps=False)


SCENES = [(s_title, 2.6), (s_wrong, 4.6), (s_right, 6.6), (s_split, 4.8), (s_dish, 7.0), (s_help, 4.0), (s_end, 3.4)]
FADE = 8  # frames fade-in from cream at the start of each scene


def render_frame(fn, t, d, fade=1.0):
    c = Canvas(); fn(c, t, d)
    im = c.frame()
    if fade < 1:
        bg = Image.new('RGB', (W, H), BG if fn not in (s_title, s_end) else INK)
        im = Image.blend(bg, im, fade)
    return im


if __name__ == '__main__':
    mode = sys.argv[1] if len(sys.argv) > 1 else 'frames'
    os.makedirs('out', exist_ok=True)
    if mode == 'frames':
        picks = {'s_title': [.9], 's_wrong': [.85], 's_right': [.36, .95], 's_split': [.4, .95], 's_dish': [.6], 's_help': [.9], 's_end': [.95]}
        only = sys.argv[2:] or list(picks)
        for fn, d in SCENES:
            if fn.__name__ not in only: continue
            for t in picks[fn.__name__]:
                render_frame(fn, t, d).save('out/%s_%02d.png' % (fn.__name__, int(t * 100)))
        print('frames done')
    else:
        names = []
        for i, (fn, d) in enumerate(SCENES):
            n = int(round(d * FPS)); tmp = 'out/sc%d.tmp.mp4' % i; dst = 'out/sc%d.mp4' % i
            p = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '%dx%d' % (W, H), '-r', str(FPS), '-i', '-',
                                  '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', tmp], stdin=subprocess.PIPE)
            for f in range(n):
                t = f / (n - 1)
                p.stdin.write(render_frame(fn, t, d, fade=clamp(f / FADE) if i else 1.0).tobytes())
            p.stdin.close()
            if p.wait() == 0: os.replace(tmp, dst); names.append(dst)
            print('scene', i, 'done', flush=True)
        with open('out/list.txt', 'w') as fh:
            fh.write(''.join("file '%s'\n" % os.path.basename(x) for x in names))
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', 'out/list.txt', '-c', 'copy', '-movflags', '+faststart', 'lifting.tmp.mp4'], check=True)
        os.replace('lifting.tmp.mp4', 'lifting.mp4')
        print('video done')
