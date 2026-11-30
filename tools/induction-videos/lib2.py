"""Bainz safety clips, version 2: illustrated people in Bainz aprons, cafe backdrop,
camera moves, branded wipes, word-by-word headlines and sound.
1080x1920, 30 fps. Kilimanjaro caps for headings/labels, Eighties Comeback for paragraphs."""
import math, os, subprocess, sys, wave
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import lib
from lib import font, clamp, ease, seg, lerp, mix, W, H, S, FPS, BG, INK, BLUSH, MUTED, GREEN, RED, LINE, STEEL, WHITE

STAGE_Y, STAGE_H = 175, 1175          # illustration area on the frame
FLOOR = 1040                          # floor line inside the stage
WALL = (246, 236, 223); TILE = (238, 226, 212); TILE_LINE = (226, 211, 195)
WOOD = (186, 150, 112); WOOD_D = (160, 124, 88); WOOD_L = (204, 172, 136)
SHADOW = (150, 118, 86)
DARK = (52, 46, 46)

# people: skin, hair, shirt, pants, shoes
PEOPLE = {
    'mia': dict(skin=(232, 190, 160), hair=(92, 58, 38), hair_style='bun', shirt=(250, 247, 242), pants=(58, 54, 56), shoes=(40, 38, 40)),
    'sam': dict(skin=(160, 112, 82), hair=(34, 28, 28), hair_style='short', shirt=(250, 247, 242), pants=(70, 74, 86), shoes=(40, 38, 40)),
    'jo': dict(skin=(210, 160, 125), hair=(200, 150, 90), hair_style='pony', shirt=(250, 247, 242), pants=(58, 54, 56), shoes=(40, 38, 40)),
    'cust': dict(skin=(226, 186, 156), hair=(120, 110, 104), hair_style='short', shirt=(92, 128, 168), pants=(70, 66, 60), shoes=(90, 60, 40), apron=False),
    'cust2': dict(skin=(196, 146, 112), hair=(40, 32, 30), hair_style='short', shirt=(150, 96, 112), pants=(52, 52, 60), shoes=(40, 38, 40), apron=False),
}
APRON = INK


class Stage:
    """2x canvas for the illustration (camera applies to it)."""
    def __init__(self, base=None):
        self.im = base.copy() if base is not None else Image.new('RGB', (W * S, STAGE_H * S), WALL)
        self.d = ImageDraw.Draw(self.im)

    def p(self, x, y): return (x * S, y * S)

    def line(self, pts, col, w, caps=True):
        sp = [self.p(*q) for q in pts]
        self.d.line(sp, fill=col, width=max(1, int(w * S)), joint='curve')
        if caps:
            r = w * S / 2
            for (x, y) in (sp[0], sp[-1]): self.d.ellipse((x - r, y - r, x + r, y + r), fill=col)

    def circle(self, x, y, r, fill=None, outline=None, w=0):
        self.d.ellipse((S * (x - r), S * (y - r), S * (x + r), S * (y + r)), fill=fill, outline=outline, width=int(w * S))

    def ellipse(self, x, y, rx, ry, fill):
        self.d.ellipse((S * (x - rx), S * (y - ry), S * (x + rx), S * (y + ry)), fill=fill)

    def rect(self, x0, y0, x1, y1, fill=None, outline=None, w=0, r=0):
        self.d.rounded_rectangle((S * x0, S * y0, S * x1, S * y1), radius=int(r * S), fill=fill, outline=outline, width=int(w * S))

    def poly(self, pts, fill):
        self.d.polygon([self.p(*q) for q in pts], fill=fill)

    def text(self, x, y, s, size, col=INK, alpha=1.0, kili=True, anchor='mm', bg=WALL):
        if alpha <= 0: return
        self.d.text(self.p(x, y), s.upper() if kili else s, font=font(size, 700, 100, kili), fill=mix(bg, col, alpha), anchor=anchor)

    def tag(self, x, y, s, t, col=INK, size=40):
        """label in a cream pill that pops in"""
        a = seg(t, 0, .25)
        if a <= 0: return
        f = font(size, kili=True); w = f.getlength(s.upper()) / S + 44; h = size * 1.5
        k = lerp(.7, 1, a); w2, h2 = w * k, h * k
        self.rect(x - w2 / 2, y - h2 / 2, x + w2 / 2, y + h2 / 2, fill=mix(WALL, WHITE, a), outline=mix(WALL, col, a), w=4, r=h2 / 2)
        if a > .5: self.text(x, y + 2, s, size * k, col, (a - .5) * 2, bg=WHITE)


def _bubble(self, x, y, s, t, col=INK, size=44, tail=(-1, 1), w=None):
    a = seg(t, 0, .25)
    if a <= 0: return
    f = font(size, kili=True); ww = (w or f.getlength(s.upper()) / S + 70) * lerp(.7, 1, a); hh = size * 2.1 * lerp(.7, 1, a)
    self.rect(x - ww / 2, y - hh / 2, x + ww / 2, y + hh / 2, fill=WHITE, outline=col, w=5, r=28)
    tx, ty = x + tail[0] * ww * .22, y + tail[1] * hh / 2
    self.poly([(tx - 20, ty - 4 * tail[1]), (tx + 20, ty - 4 * tail[1]), (tx + tail[0] * 26, ty + 42 * tail[1])], col)
    self.poly([(tx - 13, ty - 8 * tail[1]), (tx + 13, ty - 8 * tail[1]), (tx + tail[0] * 18, ty + 30 * tail[1])], WHITE)
    if a > .55: self.text(x, y + 2, s, size * lerp(.7, 1, a), col, (a - .55) / .45, bg=WHITE)


def _arrow(self, x0, y0, x1, y1, col=INK, w=12, t=1.0):
    t = clamp(t)
    if t <= 0: return
    x1, y1 = lerp(x0, x1, t), lerp(y0, y1, t)
    self.line([(x0, y0), (x1, y1)], col, w)
    ang = math.atan2(y1 - y0, x1 - x0); k = w * 3.2
    self.poly([(x1 + math.cos(ang) * k * .6, y1 + math.sin(ang) * k * .6), (x1 + math.cos(ang + 2.5) * k, y1 + math.sin(ang + 2.5) * k), (x1 + math.cos(ang - 2.5) * k, y1 + math.sin(ang - 2.5) * k)], col)


Stage.bubble = _bubble
Stage.arrow = _arrow


def stage_frame(kind, draw, cam, label, step, total, title, sub, t, badge_t=None, ok=True, col=INK):
    st = Stage(backdrop(kind))
    draw(st)
    o = Overlay()
    chrome(o, step, total, label)
    caption(o, title, sub, t, col)
    img = compose(st.im, cam, o)
    if badge_t is not None:
        o2 = Overlay(); o2.im = img; o2.d = ImageDraw.Draw(img); badge(o2, ok, badge_t)
    return img


def run(name, scenes, picks=None):
    """scenes: [(fn, seconds, [(t, sound)...])] - sounds at scene-relative t"""
    sc = [(f, d) for (f, d, _) in scenes]
    ev = [(i, t, k) for i, (_, _, es) in enumerate(scenes) for (t, k) in es]
    build(name, sc, ev, picks)


# ---------- backdrop ----------
_bg_cache = {}


def backdrop(kind='cafe'):
    if kind in _bg_cache: return _bg_cache[kind]
    st = Stage()
    # tiles
    th, tw = 46, 92
    st.rect(0, 430, W, FLOOR, fill=TILE)
    for r in range(int((FLOOR - 430) / th) + 1):
        y = 430 + r * th
        st.line([(0, y), (W, y)], TILE_LINE, 3, caps=False)
        off = (tw / 2) * (r % 2)
        for c in range(-1, int(W / tw) + 2):
            x = c * tw + off
            st.line([(x, y), (x, y + th)], TILE_LINE, 3, caps=False)
    # skirting + floor boards
    st.rect(0, FLOOR - 14, W, FLOOR + 4, fill=WOOD_D)
    st.rect(0, FLOOR + 4, W, STAGE_H, fill=WOOD)
    for i in range(1, 6):
        y = FLOOR + 4 + i * 26 + i * i * 2
        st.line([(0, y), (W, y)], WOOD_D, 3, caps=False)
    for i in range(9):
        x = 60 + i * 130 + (i % 2) * 40
        st.line([(x, FLOOR + 6), (x - 30, STAGE_H)], WOOD_D, 3, caps=False)
    if kind == 'cafe':
        # shelf with cups, jar and a plant
        st.rect(560, 300, 1010, 322, fill=WOOD_D, r=4)
        st.rect(590, 322, 606, 360, fill=WOOD_D); st.rect(964, 322, 980, 360, fill=WOOD_D)
        for i in range(4):
            x = 610 + i * 52
            st.rect(x, 262, x + 40, 300, fill=(236, 228, 216), outline=(214, 200, 184), w=2, r=6)
        st.rect(830, 210, 890, 300, fill=(214, 228, 226), outline=(190, 206, 204), w=3, r=12)
        st.rect(834, 200, 886, 214, fill=WOOD_D, r=4)
        st.rect(920, 240, 990, 300, fill=(196, 120, 90), r=10)
        for a in (-60, -30, 0, 25, 55):
            r = math.radians(a - 90)
            st.line([(955, 240), (955 + math.cos(r) * 80, 240 + math.sin(r) * 80)], (96, 140, 92), 14)
        # pendant lamp
        st.line([(200, 0), (200, 170)], DARK, 4, caps=False)
        st.poly([(150, 230), (250, 230), (220, 170), (180, 170)], DARK)
        st.circle(200, 236, 18, fill=(255, 230, 170))
    else:  # kitchen: steel bench at the back
        st.rect(0, 610, W, 640, fill=(196, 196, 198))
        st.rect(0, 640, W, 660, fill=(170, 170, 174))
    st.im = st.im.filter(ImageFilter.GaussianBlur(1.2 * S))  # soft, keeps focus on the people
    _bg_cache[kind] = st.im
    return st.im


# ---------- person ----------
def ik(sx, sy, tx, ty, l1, l2, bend=1):
    dx, dy = tx - sx, ty - sy
    d = min(math.hypot(dx, dy), l1 + l2 - 0.01)
    a = math.atan2(dy, dx)
    b = math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1))
    return (sx + l1 * math.cos(a + bend * b), sy + l1 * math.sin(a + bend * b)), (sx + d * math.cos(a), sy + d * math.sin(a))


def bez(p0, p1, p2, n=12):
    return [((1 - u) ** 2 * p0[0] + 2 * (1 - u) * u * p1[0] + u * u * p2[0], (1 - u) ** 2 * p0[1] + 2 * (1 - u) * u * p1[1] + u * u * p2[1]) for u in [i / n for i in range(n + 1)]]


def shadow(st, x, w, a=1.0):
    st.ellipse(x, FLOOR + 22, w, 16, mix(WOOD, SHADOW, a))


def person(st, who, ax, knee=0.0, lean=0.0, hand=None, hand2=None, face=1, curl=0.0, glow=None, step=0.0, scale=1.0, look=0.0):
    """Side view, standing on the stage floor. ax = ankle x. knee 0..1 squat. lean = torso degrees forward.
    curl 0..1 rounds the back (bad lift). glow = colour outline on the back. step = walk phase (radians) or 0."""
    P = PEOPLE[who]; k = scale
    L1, L2, T, HR = 205 * k, 200 * k, 285 * k, 60 * k
    a = math.radians(lerp(4, 70, knee))
    fy = FLOOR - 4
    # walking: swing legs
    sw = math.sin(step) * 0.35 if step else 0
    ank_f = (ax + face * sw * 60 * k, fy - 22 * k)
    ank_b = (ax - face * sw * 60 * k - face * 14 * k, fy - 22 * k)
    kx = ank_f[0] + face * math.sin(a) * L2; ky = ank_f[1] - math.cos(a) * L2
    hx = kx - face * math.sin(a) * L1 * 1.2; hy = ky - math.cos(a) * L1 * .96
    if step: hy -= abs(math.cos(step)) * 8 * k
    kbx = (ank_b[0] + hx) / 2 + face * (math.sin(a) * L2 * .9 + 12 * k); kby = (ank_b[1] + hy) / 2 - 4 * k
    t = math.radians(lean)
    sx = hx + face * math.sin(t) * T; sy = hy - math.cos(t) * T
    # spine curve control point: bows towards the back (up / behind) when curled
    mx, my = (hx + sx) / 2, (hy + sy) / 2
    dx_, dy_ = sx - hx, sy - hy; n = math.hypot(dx_, dy_) or 1
    cands = [(-dy_ / n, dx_ / n), (dy_ / n, -dx_ / n)]
    nx, ny = min(cands, key=lambda v: v[1] + v[0] * face * .6)
    bow = curl * 70 * k
    cx, cy = mx + nx * bow, my + ny * bow
    spine = bez((hx, hy), (cx, cy), (sx, sy))
    # head along the end of the spine
    ex, ey = sx - spine[-3][0], sy - spine[-3][1]; en = math.hypot(ex, ey) or 1
    hdx, hdy = sx + ex / en * (HR + 18 * k), sy + ey / en * (HR + 18 * k)
    shoe = P['shoes']; pants = P['pants']; back_p = mix(pants, (0, 0, 0), .25)
    # back leg + shoe
    st.line([ank_b, (kbx, kby), (hx, hy)], back_p, 50 * k)
    st.rect(ank_b[0] - (24 if face > 0 else 40) * k, fy - 34 * k, ank_b[0] + (40 if face > 0 else 24) * k, fy, fill=shoe, r=14 * k)
    # back arm
    h2 = hand2 or hand or (sx + face * 30 * k, sy + 270 * k)
    e2, p2 = ik(sx, sy, h2[0] - face * 10 * k, h2[1], 150 * k, 150 * k, bend=-face)
    st.line([(sx, sy), e2], mix(P['shirt'], (0, 0, 0), .12), 36 * k)
    st.line([e2, p2], mix(P['skin'], (0, 0, 0), .15), 30 * k)
    st.circle(p2[0], p2[1], 20 * k, fill=mix(P['skin'], (0, 0, 0), .15))
    # torso
    if glow: st.line([(q[0] - face * 6 * k, q[1] + 4 * k) for q in spine], glow, 112 * k)
    st.line(spine, P['shirt'], 96 * k)
    # apron: front half of torso from chest down, then over the front thigh
    if P.get('apron', True):
        apron_pts = [(q[0] + face * 20 * k, q[1] + 6 * k) for q in spine[:8]]
        st.line(apron_pts, APRON, 60 * k)
        th_dir = ((kx - hx), (ky - hy)); tl = math.hypot(*th_dir) or 1
        st.line([(hx + face * 16 * k, hy), (hx + th_dir[0] / tl * L1 * .62 + face * 12 * k, hy + th_dir[1] / tl * L1 * .62)], APRON, 66 * k)
        st.line([(sx - face * 10 * k, sy - 6 * k), (spine[7][0] + face * 30 * k, spine[7][1])], APRON, 8 * k, caps=False)  # neck strap
    # front leg + shoe
    st.line([ank_f, (kx, ky), (hx, hy)], pants, 52 * k)
    st.rect(ank_f[0] - (24 if face > 0 else 44) * k, fy - 36 * k, ank_f[0] + (44 if face > 0 else 24) * k, fy, fill=shoe, r=14 * k)
    # neck + head
    st.line([(sx, sy), (hdx, hdy)], P['skin'], 34 * k)
    st.circle(hdx, hdy, HR, fill=P['skin'])
    hs = P['hair_style']; hc = P['hair']
    st.d.chord((S * (hdx - HR - 3 * k), S * (hdy - HR - 6 * k), S * (hdx + HR + 3 * k), S * (hdy + HR * .9)), 180 - (40 if face > 0 else 0), 360 + (0 if face > 0 else 40), fill=hc)
    if hs == 'bun': st.circle(hdx - face * HR * .75, hdy - HR * .75, 26 * k, fill=hc)
    if hs == 'pony': st.line([(hdx - face * HR * .9, hdy - HR * .2), (hdx - face * HR * 1.5, hdy + HR * .6)], hc, 28 * k)
    ex2 = hdx + face * HR * .45; ey2 = hdy - HR * .05 + look * 10 * k
    st.circle(ex2, ey2, 7 * k, fill=DARK)
    st.d.arc((S * (ex2 - 22 * k + face * 4 * k), S * (hdy + 8 * k), S * (ex2 + 16 * k + face * 4 * k), S * (hdy + 36 * k)), 20, 160, fill=DARK, width=int(4 * k * S))
    st.circle(hdx - face * 6 * k, hdy + 4 * k, 12 * k, fill=mix(P['skin'], (0, 0, 0), .12))  # ear
    # front arm (sleeve + forearm + hand)
    h1 = hand or (sx + face * 40 * k, sy + 270 * k)
    e1, p1 = ik(sx, sy, h1[0], h1[1], 150 * k, 150 * k, bend=-face)
    st.line([(sx, sy), e1], P['shirt'], 40 * k)
    st.line([e1, p1], P['skin'], 32 * k)
    st.circle(p1[0], p1[1], 22 * k, fill=P['skin'])
    return {'hip': (hx, hy), 'shoulder': (sx, sy), 'head': (hdx, hdy), 'hand': p1, 'knee': (kx, ky)}


# ---------- props ----------
def crate(st, cx, by, w=250, h=160, col=(41, 98, 160)):
    """milk crate with bottom at by"""
    cy = by - h / 2
    st.rect(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, fill=col, r=14)
    st.rect(cx - w / 2, cy - h / 2, cx + w / 2, cy - h / 2 + 14, fill=mix(col, WHITE, .18), r=10)
    for i in range(4):
        x = cx - w / 2 + 28 + i * (w - 56) / 3
        st.rect(x - 14, cy - h / 2 + 40, x + 14, cy + h / 2 - 22, fill=mix(col, (0, 0, 0), .35), r=6)
    st.rect(cx - 46, cy - h / 2 + 18, cx + 46, cy - h / 2 + 34, fill=mix(col, (0, 0, 0), .45), r=8)


# ---------- overlay (fixed on screen, not moved by the camera) ----------
class Overlay:
    def __init__(self, dark=False):
        self.im = Image.new('RGB', (W * S, H * S), INK if dark else BG)
        self.d = ImageDraw.Draw(self.im)
        self.bg = INK if dark else BG

    def p(self, x, y): return (x * S, y * S)

    def text(self, x, y, s, size, col=INK, alpha=1.0, kili=True, anchor='mm', weight=500):
        if alpha <= 0: return
        self.d.text(self.p(x, y), s.upper() if kili else s, font=font(size, weight, 100, kili), fill=mix(self.bg, col, alpha), anchor=anchor)

    def rect(self, x0, y0, x1, y1, fill, r=0):
        self.d.rounded_rectangle((S * x0, S * y0, S * x1, S * y1), radius=int(r * S), fill=fill)

    def circle(self, x, y, r, fill):
        self.d.ellipse((S * (x - r), S * (y - r), S * (x + r), S * (y + r)), fill=fill)

    def line(self, pts, col, w):
        sp = [self.p(*q) for q in pts]
        self.d.line(sp, fill=col, width=int(w * S), joint='curve')
        r = w * S / 2
        for (x, y) in (sp[0], sp[-1]): self.d.ellipse((x - r, y - r, x + r, y + r), fill=col)


def words_in(o, x, y, s, size, t, col, maxw=960, lh=1.06):
    """Kilimanjaro headline, words rise in one after another"""
    f = font(size, kili=True); s = s.upper()
    words, lines, cur = s.split(), [], []
    for w in words:
        test = ' '.join(cur + [w])
        if f.getlength(test) / S <= maxw: cur.append(w)
        else: lines.append(cur); cur = [w]
    lines.append(cur)
    total = sum(len(l) for l in lines); i = 0
    for li, ln in enumerate(lines):
        widths = [f.getlength(w) / S for w in ln]; sp = f.getlength(' ') / S
        x0 = x - (sum(widths) + sp * (len(ln) - 1)) / 2
        for wi, w in enumerate(ln):
            a = seg(t, i / max(1, total) * .5, i / max(1, total) * .5 + .22)
            dy = (1 - a) * 26
            if a > 0:
                o.d.text(o.p(x0, y + li * size * lh + dy), w, font=f, fill=mix(o.bg, col, a), anchor='la')
            x0 += widths[wi] + sp; i += 1
    return len(lines) * size * lh


def para(o, x, y, s, size, t, col=MUTED, maxw=900):
    a = seg(t, 0, .3)
    if a <= 0: return
    f = font(size, 500, 100, False)
    words, lines, cur = s.split(), [], ''
    for w in words:
        test = (cur + ' ' + w).strip()
        if f.getlength(test) / S <= maxw: cur = test
        else: lines.append(cur); cur = w
    lines.append(cur)
    for i, ln in enumerate(lines):
        o.text(x, y + i * size * 1.3, ln, size, col, a, kili=False, anchor='ma')


def chrome(o, step, total, label):
    o.text(64, 112, 'Bainz.', 62, INK, anchor='ls', kili=True) if False else o.d.text(o.p(64, 112), 'Bainz.', font=font(62, kili=True), fill=INK, anchor='ls')
    o.text(W - 64, 108, 'SAFETY · ' + label, 30, MUTED, anchor='rs')
    for i in range(total):
        x0 = 64 + i * ((W - 128) / total)
        o.rect(x0 + 4, 140, x0 + (W - 128) / total - 4, 148, INK if i < step else LINE, r=4)


def caption(o, title, sub, t, col=INK):
    h = words_in(o, W / 2, 1410, title, 82, t, col)
    para(o, W / 2, 1420 + h + 24, sub, 40, (t - .35) / .65)


def badge(o, ok, t, x=W - 130, y=STAGE_Y + 110, r=66):
    a = clamp(t)
    if a <= 0: return
    bounce = 1 + math.sin(clamp(a * 1.6) * math.pi) * .18 if a < .62 else 1
    rr = r * min(1, a * 1.6) * bounce
    o.circle(x, y, rr + 8, BG)
    o.circle(x, y, rr, GREEN if ok else RED)
    if a > .5:
        k = (a - .5) * 2
        if ok:
            p0, p1, p2 = (x - r * .42, y), (x - r * .1, y + r * .32), (x + r * .45, y - r * .34)
            pts = [p0, (lerp(p0[0], p1[0], min(1, k * 2)), lerp(p0[1], p1[1], min(1, k * 2)))]
            if k > .5: pts = [p0, p1, (lerp(p1[0], p2[0], (k - .5) * 2), lerp(p1[1], p2[1], (k - .5) * 2))]
            o.line(pts, WHITE, r * .2)
        else:
            q = r * .36 * min(1, k * 1.5)
            o.line([(x - q, y - q), (x + q, y + q)], WHITE, r * .2); o.line([(x - q, y + q), (x + q, y - q)], WHITE, r * .2)


# ---------- frame assembly ----------
def compose(stage_im, cam, overlay, wipe=0.0, wipe_dir=1):
    """cam = (zoom, cx, cy) in stage coords. wipe 0..1 = how much of the frame the mahogany panel covers."""
    z, cx, cy = cam
    sw, sh = W * S, STAGE_H * S
    if z != 1 or cx != W / 2 or cy != STAGE_H / 2:
        cw, ch = sw / z, sh / z
        x0 = clamp(cx * S - cw / 2, 0, sw - cw); y0 = clamp(cy * S - ch / 2, 0, sh - ch)
        stage_im = stage_im.resize((sw, sh), Image.BICUBIC, box=(x0, y0, x0 + cw, y0 + ch))
    frame = overlay.im
    mask = Image.new('L', (sw, sh), 0)
    ImageDraw.Draw(mask).rounded_rectangle((40 * S, 0, sw - 40 * S, sh), radius=36 * S, fill=255)
    frame.paste(stage_im.crop((0, 0, sw, sh)), (0, STAGE_Y * S), mask)
    return frame


def draw_wipe(img, w, direction=1):
    """mahogany diagonal panel; w 0..1 coverage. direction 1 = enters from the right"""
    if w <= 0: return img
    d = ImageDraw.Draw(img); X, Y = W * S, H * S; slant = 500 * S
    if direction > 0:
        edge = X - w * (X + slant)
        d.polygon([(edge, 0), (X, 0), (X, Y), (edge + slant, Y)], fill=INK)
    else:
        edge = w * (X + slant)
        d.polygon([(0, 0), (edge, 0), (edge - slant, Y), (0, Y)], fill=INK)
    return img


def title_scene(lines, sub, label):
    def fn(t, d):
        o = Overlay(dark=True)
        o.d.text(o.p(W / 2, 560), 'Bainz.', font=font(130, kili=True), fill=BG, anchor='mm')
        y0 = 900 - (len(lines) - 1) * 95
        for i, ln in enumerate(lines):
            a = seg(t, .05 + i * .1, .3 + i * .1)
            o.d.text(o.p(W / 2, y0 + i * 190 + (1 - a) * 40), ln, font=font(200 if len(ln) <= 9 else 160, kili=True), fill=mix(INK, BG, a), anchor='mm')
        b = seg(t, .35, .6)
        o.text(W / 2, y0 + (len(lines) - 1) * 190 + 190, sub, 38, BLUSH, b, kili=False)
        o.rect(W / 2 - 60 * b, 1560, W / 2 + 60 * b, 1566, BLUSH)
        o.text(W / 2, 1630, 'Bainz safety induction · ' + label.lower(), 30, BLUSH, b, kili=False)
        return o.im
    fn.dark = True
    return fn


def recap_scene(items):
    def fn(t, d):
        o = Overlay(dark=True)
        o.text(W / 2, 420, 'Remember', 58, BLUSH)
        o.rect(W / 2 - 50, 470, W / 2 + 50, 476, BLUSH)
        for i, s in enumerate(items):
            a = seg(t, .08 + i * .13, .22 + i * .13)
            y = 640 + i * 190
            o.circle(170, y, 34 * a, GREEN) if a > 0 else None
            if a > .5: o.line([(155, y), (166, y + 12), (188, y - 12)], WHITE, 7)
            o.d.text(o.p(240 + (1 - a) * 40, y), s.upper(), font=font(84, kili=True), fill=mix(INK, BG, a), anchor='lm')
        b = seg(t, .72, .9)
        o.text(W / 2, 1560, 'Tick "I have read and understood"', 38, BLUSH, b, kili=False)
        o.text(W / 2, 1615, 'when you are ready.', 38, BLUSH, b, kili=False)
        o.d.text(o.p(W / 2, 1790), 'Bainz.', font=font(80, kili=True), fill=mix(INK, BG, b), anchor='mm')
        return o.im
    fn.dark = True
    return fn


# ---------- audio ----------
SR = 44100


def _env(n, a=0.005, r=0.3):
    t = np.arange(n) / SR
    return np.minimum(1, t / a) * np.exp(-t / r)


def sfx(kind):
    if kind == 'ding':
        n = int(SR * 1.2); t = np.arange(n) / SR
        return (np.sin(2 * np.pi * 1318.5 * t) * .5 + np.sin(2 * np.pi * 1975.5 * t) * .25 + np.sin(2 * np.pi * 2637 * t) * .1) * _env(n, .004, .35) * .55
    if kind == 'buzz':
        n = int(SR * .45); t = np.arange(n) / SR
        w = np.sign(np.sin(2 * np.pi * 116 * t)) * .5 + np.sin(2 * np.pi * 174 * t) * .3
        e = np.minimum(1, t / .01) * np.clip((0.45 - t) / .12, 0, 1)
        return w * e * .22
    if kind == 'whoosh':
        n = int(SR * .5); t = np.arange(n) / SR
        noise = np.random.default_rng(3).standard_normal(n)
        # sweeping band: simple one-pole low pass with moving cutoff
        out = np.zeros(n); y = 0; fc = 300 + 5000 * np.sin(np.pi * t / .5) ** 2
        alpha = 1 - np.exp(-2 * np.pi * fc / SR)
        for i in range(n): y += alpha[i] * (noise[i] - y); out[i] = y
        return out * np.sin(np.pi * t / .5) ** 2 * .35
    if kind == 'pop':
        n = int(SR * .12); t = np.arange(n) / SR
        f = 900 - 500 * t / .12
        return np.sin(2 * np.pi * np.cumsum(f) / SR) * _env(n, .002, .04) * .35
    raise ValueError(kind)


def music(dur):
    """soft warm bed: Fmaj7 - Am7 - Dm7 - C6, pads + gentle plucks, quiet"""
    n = int(SR * dur); t = np.arange(n) / SR; out = np.zeros(n)
    chords = [[174.6, 220.0, 261.6, 329.6], [220.0, 261.6, 329.6, 392.0], [146.8, 174.6, 220.0, 261.6], [130.8, 164.8, 196.0, 220.0]]
    bar = 2.4
    for b in range(int(dur / bar) + 1):
        c = chords[b % 4]; s0 = int(b * bar * SR); s1 = min(n, int((b + 1) * bar * SR) + int(.4 * SR))
        if s0 >= n: break
        tt = np.arange(s1 - s0) / SR
        env = np.minimum(1, tt / .6) * np.minimum(1, np.clip((bar + .4 - tt) / .6, 0, 1))
        pad = sum(np.sin(2 * np.pi * f * tt) + .3 * np.sin(2 * np.pi * f * 2.003 * tt) for f in c)
        out[s0:s1] += pad * env * .035
        for k in range(4):  # plucks
            p0 = s0 + int(k * bar / 4 * SR)
            if p0 >= n: break
            m = min(n - p0, int(SR * .8)); tp = np.arange(m) / SR
            f = c[(k * 2 + b) % 4] * 2
            out[p0:p0 + m] += np.sin(2 * np.pi * f * tp) * np.exp(-tp / .25) * .05
    fade = np.minimum(1, np.minimum(t / 1.0, (dur - t) / 1.5))
    return out * fade


def write_audio(path, dur, events):
    mix_ = music(dur)
    for (at, kind) in events:
        s = sfx(kind); i = int(at * SR)
        if i >= len(mix_): continue
        m = min(len(s), len(mix_) - i); mix_[i:i + m] += s[:m]
    mix_ = np.clip(mix_ / max(1.0, np.abs(mix_).max() / .9), -1, 1)
    data = (mix_ * 32767).astype(np.int16)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(data.tobytes())


# ---------- build ----------
WIPE_F = 9


def build(name, scenes, events_rel, picks=None):
    """scenes: [(fn(t, d) -> PIL RGB at 2x, seconds)]. events_rel: [(scene index, t 0..1, kind)]."""
    mode = sys.argv[1] if len(sys.argv) > 1 else 'frames'
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out', name)
    os.makedirs(out, exist_ok=True)

    def frame(i, f, n):
        fn, d = scenes[i]
        t = f / (n - 1)
        im = fn(t, d)
        if i > 0 and f < WIPE_F: im = draw_wipe(im, 1 - ease(f / WIPE_F), -1)          # previous wipe leaves to the left
        if i < len(scenes) - 1 and f >= n - WIPE_F: im = draw_wipe(im, ease((f - (n - WIPE_F)) / WIPE_F), 1)  # next wipe enters
        return im.resize((W, H), Image.LANCZOS)

    if mode == 'frames':
        only = [int(x) for x in sys.argv[2:]] or list(range(len(scenes)))
        files = []
        for i in only:
            fn, d = scenes[i]; n = int(round(d * FPS))
            for t in (picks or {}).get(i, [.5, .95]):
                p = os.path.join(out, 'f%d_%02d.png' % (i, int(t * 100))); frame(i, int(t * (n - 1)), n).save(p); files.append(p)
        ims = [Image.open(f).resize((360, 640)) for f in files]
        cols = min(5, len(ims)); rows = (len(ims) + cols - 1) // cols
        sheet = Image.new('RGB', (360 * cols, 640 * rows), 'white')
        for k, im in enumerate(ims): sheet.paste(im, ((k % cols) * 360, (k // cols) * 640))
        sheet.save(os.path.join(out, 'sheet.png')); print('sheet', os.path.join(out, 'sheet.png'))
        return
    names, starts, acc = [], [], 0.0
    for i, (fn, d) in enumerate(scenes):
        n = int(round(d * FPS)); starts.append(acc); acc += n / FPS
        tmp = os.path.join(out, 'sc%d.tmp.mp4' % i); dst = os.path.join(out, 'sc%d.mp4' % i)
        p = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '%dx%d' % (W, H), '-r', str(FPS), '-i', '-',
                              '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', tmp], stdin=subprocess.PIPE)
        for f in range(n): p.stdin.write(frame(i, f, n).tobytes())
        p.stdin.close()
        if p.wait() == 0: os.replace(tmp, dst); names.append(dst)
        print('scene', i, flush=True)
    lst = os.path.join(out, 'list.txt')
    with open(lst, 'w') as fh: fh.write(''.join("file '%s'\n" % os.path.basename(x) for x in names))
    silent = os.path.join(out, 'video.mp4')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', silent], check=True)
    ev = [(starts[i] + t * scenes[i][1], k) for (i, t, k) in events_rel]
    ev += [(starts[i] - 0.25, 'whoosh') for i in range(1, len(scenes))]
    wav = os.path.join(out, 'audio.wav'); write_audio(wav, acc, ev)
    final = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'clips2', name + '.mp4')
    os.makedirs(os.path.dirname(final), exist_ok=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', silent, '-i', wav, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k',
                    '-shortest', '-movflags', '+faststart', final + '.tmp.mp4'], check=True)
    os.replace(final + '.tmp.mp4', final); print('video', final)
