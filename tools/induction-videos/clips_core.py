"""Core safety clips (everyone). Usage: python3 clips_core.py <name> frames|video"""
import math, sys
import lib
from lib import *

YELLOW = (240, 190, 40); WATER = (150, 196, 230); BLUE = (41, 98, 160); SHOE = (60, 50, 48); WOOD = (196, 170, 140)


# ---------- little drawings ----------
def wet_sign(c, x, y, s=1.0, a=1.0):
    if a <= 0: return
    h = 300 * s * a; w = 190 * s
    c.poly([(x - w / 2, y), (x - w / 3, y - h), (x + w / 3, y - h), (x + w / 2, y)], YELLOW)
    c.poly([(x - w / 2 + 8, y), (x - w / 3 + 8, y - h + 8), (x - w / 3 + 30, y - h + 8), (x - w / 2 + 30, y)], mix(YELLOW, (0, 0, 0), .15))
    if a > .7:
        c.text(x, y - h * .62, '!', 120 * s, INK)
        c.text(x, y - h * .22, 'WET FLOOR', 30 * s, INK)


def puddle(c, x, y, r, a=1.0):
    if r <= 2: return
    col = mix(BG, WATER, a)
    c.d.ellipse((S * (x - r), S * (y - r * .22), S * (x + r), S * (y + r * .22)), fill=col)
    c.d.ellipse((S * (x - r * .6 + r * .9), S * (y - r * .14), S * (x + r * .3 + r * .9), S * (y + r * .14)), fill=col)


def shoe(c, x, y, s=1.0, upper=SHOE, sole=(70, 70, 70), laces=WHITE, sole_h=26):
    """side view, toe to the right"""
    k = s
    c.rect(x - 160 * k, y - sole_h * k, x + 170 * k, y, fill=sole, r=12 * k)
    pts = [(x - 160 * k, y - sole_h * k), (x - 165 * k, y - 140 * k), (x - 110 * k, y - 150 * k), (x - 40 * k, y - 120 * k),
           (x + 60 * k, y - 95 * k), (x + 140 * k, y - 70 * k), (x + 172 * k, y - 40 * k), (x + 170 * k, y - sole_h * k)]
    c.poly(pts, upper)
    for i in range(3):
        c.line([(x - 30 * k + i * 40 * k, y - 120 * k + i * 9 * k), (x - 5 * k + i * 40 * k, y - 95 * k + i * 9 * k)], laces, 7 * k)


def sneaker(c, x, y, s=1.0):
    shoe(c, x, y, s)


def canvas_shoe(c, x, y, s=1.0):
    shoe(c, x, y, s, upper=(214, 206, 190), sole=(245, 240, 230), laces=(150, 140, 130), sole_h=16)


def sandal(c, x, y, s=1.0):
    k = s; col = (150, 110, 80)
    c.rect(x - 160 * k, y - 22 * k, x + 170 * k, y, fill=col, r=12 * k)
    c.d.arc((S * (x - 40 * k), S * (y - 120 * k), S * (x + 110 * k), S * (y + 60 * k)), 200, 340, fill=col, width=int(20 * k * S))
    c.d.arc((S * (x - 160 * k), S * (y - 110 * k), S * (x - 40 * k), S * (y + 60 * k)), 200, 340, fill=col, width=int(20 * k * S))


def box(c, x, y, w=150, h=120, col=WOOD):
    c.rect(x - w / 2, y - h, x + w / 2, y, fill=col, r=8)
    c.rect(x - w / 2, y - h * .55, x + w / 2, y - h * .45, fill=mix(col, (0, 0, 0), .15))


def bottle(c, x, y, lab, col, tilt=0, s=1.0, labcol=WHITE):
    """5 L jerry can, bottom centre x,y, tilt in degrees (rotates around base)"""
    im = Image.new('RGBA', (int(260 * s * S), int(380 * s * S)), (0, 0, 0, 0))
    d = ImageDraw.Draw(im); k = S * s
    d.rounded_rectangle((20 * k, 90 * k, 240 * k, 370 * k), radius=int(26 * k), fill=col)
    d.rounded_rectangle((150 * k, 40 * k, 200 * k, 100 * k), radius=int(8 * k), fill=mix(col, (0, 0, 0), .3))
    d.rounded_rectangle((40 * k, 40 * k, 130 * k, 120 * k), radius=int(20 * k), outline=col, width=int(22 * k))
    d.rounded_rectangle((40 * k, 170 * k, 220 * k, 320 * k), radius=int(10 * k), fill=labcol)
    f = font(36 * s, kili=True)
    for i, ln in enumerate(lab.split('\n')):
        d.text((130 * k, (215 + i * 50) * k), ln, font=f, fill=INK, anchor='mm')
    im = im.rotate(-tilt, resample=Image.BICUBIC, expand=True, center=(130 * k, 370 * k))
    c.im.paste(im, (int(x * S - im.width / 2), int(y * S - im.height + (0 if not tilt else im.height * 0.25 * abs(math.sin(math.radians(tilt)))))), im)


def cloud(c, x, y, r, col, a=1.0):
    if a <= 0: return
    col = mix(BG, col, a)
    for dx, dy, rr in [(-.6, .1, .55), (0, -.2, .7), (.6, .1, .55), (-.25, .3, .5), (.3, .3, .5)]:
        c.circle(x + dx * r, y + dy * r, rr * r * a, fill=col)


def phone(c, x, y, lines, t, s=1.0, head='CONNECTEAM'):
    a = seg(t, 0, .3); yy = y + (1 - a) * 60
    if a <= 0: return
    c.rect(x - 150 * s, yy - 260 * s, x + 150 * s, yy + 260 * s, fill=INK, r=36 * s)
    c.rect(x - 130 * s, yy - 230 * s, x + 130 * s, yy + 230 * s, fill=WHITE, r=20 * s)
    c.rect(x - 130 * s, yy - 230 * s, x + 130 * s, yy - 160 * s, fill=BLUSH, r=20 * s)
    c.text(x, yy - 195 * s, head, 30 * s, INK)
    for i, ln in enumerate(lines):
        c.text(x, yy - 110 * s + i * 70 * s, ln, 34 * s, INK if i == 0 else MUTED)


def no_sign(c, x, y, r, t):
    a = seg(t, 0, .4)
    if a <= 0: return
    c.circle(x, y, r * a, outline=RED, w=24)
    if a > .5:
        k = r * .7 * a
        c.line([(x - k, y - k), (x + k, y + k)], RED, 24)


def ground(c): floor(c)


# ================= 2. Slips, trips and shoes =================
def sl_spill(c, t, d):
    chrome(c, 1, 3); ground(c)
    mop = seg(t, .25, .6)
    puddle(c, 540, 1225, 220 * (1 - mop) + 0.1)
    if .25 < t < .62:  # mop sweeping
        mx = 540 + math.sin(t * 40) * 140 * (1 - mop)
        c.line([(mx + 120, 760), (mx, 1200)], WOOD, 16)
        c.rect(mx - 70, 1195, mx + 70, 1230, fill=(200, 200, 210), r=10)
    wet_sign(c, 820, 1240, 1.0, seg(t, .55, .7))
    if t < .25: label(c, 540, 1110, 'SPILL', (t - .05), RED)
    tick(c, 900, 360, 70, (t - .72) / .12)
    caption(c, 'Spill? Clean it straight away', 'Then put out the wet floor sign until it is dry.', (t - .3) / .6)


def sl_shoes(c, t, d):
    chrome(c, 2, 3)
    a = seg(t, .05, .25); b = seg(t, .25, .45)
    if a > 0: sneaker(c, 540, 720 + (1 - a) * 40, 1.4)
    label(c, 540, 800, 'NON-SLIP · ENCLOSED', t - .2, GREEN, 46)
    tick(c, 860, 470, 60, (t - .2) / .12)
    if b > 0:
        sandal(c, 290, 1130 + (1 - b) * 40, .85)
        canvas_shoe(c, 790, 1130 + (1 - b) * 40, .85)
        c.text(290, 1200, 'SANDALS · THONGS', 34, mix(BG, MUTED, b))
        c.text(790, 1200, 'CANVAS', 34, mix(BG, MUTED, b))
    cross(c, 290, 940, 50, (t - .42) / .1); cross(c, 790, 940, 50, (t - .46) / .1)
    caption(c, 'Non-slip, enclosed shoes. Every shift.', 'No sandals, thongs, open-toe or canvas shoes. Wrong shoes, no shift.', (t - .35) / .55)


def sl_walk(c, t, d):
    chrome(c, 3, 3); ground(c)
    m = seg(t, .3, .6)
    # shelf on the right
    c.rect(780, 700, 1000, 720, fill=WOOD); c.rect(780, 950, 1000, 970, fill=WOOD); c.rect(790, 700, 805, 1240, fill=WOOD); c.rect(975, 700, 990, 1240, fill=WOOD)
    box(c, lerp(300, 890, m), lerp(1240, 950, m))
    box(c, lerp(480, 890, m), lerp(1240, 700, m), 140, 110, (170, 125, 80))
    # cord across the walkway
    if m < .99:
        a = 1 - m
        c.line([(120, 1236), (300, 1200), (450, 1236), (640, 1205), (760, 1236)], mix(BG, (40, 40, 40), a), 8)
    if t < .3: label(c, 400, 1000, 'TRIP HAZARD', t - .05, RED)
    figure(c, lerp(-100, 300, seg(t, .6, .9)), 1240, .05, 4, col=INK)
    tick(c, 900, 360, 70, (t - .8) / .12)
    caption(c, 'Keep walkways clear', 'Boxes, cords and bags off the floor. The cool room too.', (t - .3) / .6)


SLIPS = [(title_card(['SLIPS', '& TRIPS'], 'Spills · walkways · shoes'), 2.6), (sl_spill, 5.4), (sl_shoes, 5.4), (sl_walk, 5.0),
         (recap_card(['Clean spills now', 'Sign out', 'Non-slip shoes', 'Clear walkways']), 3.4)]


# ================= 3. Burns =================
def pan(c, x, y, w=260, col=(70, 70, 75)):
    c.rect(x - w / 2, y - 60, x + w / 2, y, fill=col, r=16)
    c.rect(x + w / 2 - 10, y - 50, x + w / 2 + 200, y - 30, fill=col, r=8)


def steam(c, x, y, t, n=3, h=220, col=(200, 196, 196)):
    for i in range(n):
        ph = (t * 2 + i / n) % 1
        a = math.sin(ph * math.pi)
        c.circle(x + (i - 1) * 50 + math.sin(ph * 6) * 20, y - ph * h, 26 + ph * 30, fill=mix(BG, col, a * .9))


def bu_cloth(c, t, d):
    chrome(c, 1, 3); ground(c)
    w = seg(t, .1, .5)
    x = lerp(260, 420, w)
    f = figure(c, x - 120, 1240, .05, 6, hand=(x + 140, 990))
    pan(c, x + 30, 1000)
    steam(c, x + 30, 940, t)
    c.rect(x + 120, 965, x + 175, 1010, fill=WHITE, outline=LINE, w=3, r=8)  # dry cloth on handle
    label(c, x + 150, 1060, 'DRY CLOTH', t - .2, GREEN, 36)
    bubble(c, x + 330, 760, 230, 110, 'HOT!', (t - .35), RED, tail=(-1, 1), size=60)
    tick(c, 900, 360, 70, (t - .7) / .12)
    caption(c, 'Dry cloth or gloves. Say "hot".', 'A wet cloth lets the heat straight through. Warn people when you carry anything hot.', (t - .3) / .6)


def bu_steam(c, t, d):
    chrome(c, 2, 3); ground(c)
    o = seg(t, .1, .4)
    # oven / dishwasher with door opening downwards
    c.rect(420, 760, 900, 1240, fill=(214, 208, 200), r=18)
    c.rect(450, 800, 870, 1140, fill=(60, 52, 50), r=10)
    door_h = 340 * (1 - o)
    c.rect(450, 1140 - door_h - 0, 870, 1140, fill=(190, 184, 176), r=10) if door_h > 4 else None
    c.rect(450, 1140, 870, 1140 + 30 * o, fill=(190, 184, 176)) if o > 0 else None
    if o > .3:
        for i in range(5):
            ph = (t * 1.6 + i / 5) % 1
            c.circle(560 + i * 60 + math.sin(ph * 5) * 30, 800 - ph * 260, 30 + ph * 40, fill=mix(BG, (210, 206, 206), math.sin(ph * math.pi) * .9))
    lean = lerp(0, -16, seg(t, .35, .55))
    figure(c, 230, 1240, .1, lean, hand=(400, 1120), face=1)
    arrow(c, 400, 560, 230, 560, GREEN, 12, seg(t, .45, .6))
    label(c, 330, 490, 'FACE AWAY', t - .5, GREEN, 40)
    tick(c, 900, 360, 70, (t - .7) / .12)
    caption(c, 'Open doors and lids away from your face', 'Steam from the dishwasher, ovens and pots burns.', (t - .3) / .6)


def bu_cool(c, t, d):
    chrome(c, 3, 3)
    # tap
    c.rect(300, 560, 640, 600, fill=STEEL, r=16); c.rect(600, 560, 640, 700, fill=STEEL, r=12)
    flow = seg(t, .05, .2)
    if flow > 0:
        for i in range(6):
            yy = 700 + ((t * 3 + i / 6) % 1) * 380
            c.rect(608, 700, 632, 700 + 380 * flow, fill=WATER, r=10)
            c.circle(620 + math.sin(i) * 8, yy, 6, fill=WHITE)
    # forearm + hand under the water
    c.line([(200, 1010), (600, 960)], (196, 140, 110), 70)
    c.circle(640, 955, 50, fill=(196, 140, 110))
    c.circle(600, 960, 28, fill=mix((196, 140, 110), RED, .5))
    # timer ring 20:00
    k = seg(t, .25, .85)
    cx, cy, r = 820, 1180, 110
    c.circle(cx, cy, r, outline=LINE, w=20)
    if k > 0:
        c.d.arc((S * (cx - r), S * (cy - r), S * (cx + r), S * (cy + r)), -90, -90 + 360 * k, fill=GREEN, width=int(20 * S))
    c.text(cx, cy - 10, '%02d' % int(round(20 * k)), 80, INK)
    c.text(cx, cy + 50, 'MIN', 30, MUTED)
    tick(c, 900, 360, 70, (t - .86) / .1)
    caption(c, 'Cool a burn for 20 minutes', 'Under cool running water. Then tell the person in charge and report it.', (t - .3) / .6)


BURNS = [(title_card(['BURNS'], 'Hot water · steam · pans · the dishwasher'), 2.6), (bu_cloth, 5.4), (bu_steam, 5.0), (bu_cool, 6.0),
         (recap_card(['Dry cloth', 'Say hot', 'Steam away from face', '20 min cool water']), 3.4)]


# ================= 4. Chemicals =================
ACID = (232, 232, 236); DET = (230, 236, 222)


def ch_mix(c, t, d):
    chrome(c, 1, 4); ground(c)
    c.poly([(420, 1060), (660, 1060), (630, 1240), (450, 1240)], (90, 120, 160))
    bottle(c, 210, 1240, 'ACID\nDESCALER', ACID, s=.8, labcol=(255, 225, 225))
    bottle(c, 870, 1240, 'DISHWASHER\nDETERGENT', DET, s=.8, labcol=(225, 240, 225))
    p = seg(t, .1, .35)
    if p > 0:
        pts = lambda x0, x1: [(lerp(x0, x1, u), 930 - math.sin(u * math.pi) * 140 + u * 120) for u in [i / 20 * p for i in range(21)]]
        c.line(pts(260, 500), RED, 12); c.line(pts(820, 580), RED, 12)
    g = seg(t, .35, .6)
    cloud(c, 540, 860, 170 * g, (196, 214, 90), g)
    if g > .5: c.text(540, 860, 'TOXIC GAS', 46, mix(BG, INK, (g - .5) * 2))
    cross(c, 900, 360, 70, (t - .55) / .12)
    caption(c, 'Never mix chemicals', 'The acid descalers + the chlorine dishwasher detergent = toxic chlorine gas.', (t - .4) / .55, RED)


def goggles(c, x, y, s=1.0):
    c.line([(x - 150 * s, y), (x + 150 * s, y)], INK, 14 * s)
    for dx in (-70, 70):
        c.rect(x + dx * s - 60 * s, y - 45 * s, x + dx * s + 60 * s, y + 45 * s, fill=(190, 220, 235), outline=INK, w=8 * s, r=30 * s)


def glove(c, x, y, s=1.0, col=(240, 200, 40)):
    c.rect(x - 70 * s, y - 40 * s, x + 70 * s, y + 160 * s, fill=col, r=40 * s)
    for i in range(4):
        c.rect(x - 70 * s + i * 37 * s, y - 130 * s, x - 40 * s + i * 37 * s, y, fill=col, r=15 * s)
    c.rect(x + 50 * s, y - 20 * s, x + 110 * s, y + 30 * s, fill=col, r=22 * s)
    c.rect(x - 80 * s, y + 160 * s, x + 80 * s, y + 220 * s, fill=mix(col, (0, 0, 0), .2), r=10 * s)


def ch_ppe(c, t, d):
    chrome(c, 2, 4)
    bottle(c, 300, 1220, 'READ\nTHE LABEL', (240, 240, 240), s=1.0)
    a = seg(t, .2, .4); b = seg(t, .35, .55)
    if a > 0: glove(c, 760, 760 + (1 - a) * 60, 1.1)
    if b > 0: goggles(c, 760, 1100 + (1 - b) * 60, 1.1)
    arrow(c, 440, 900, 600, 900, INK, 10, seg(t, .1, .25))
    tick(c, 900, 360, 70, (t - .6) / .12)
    caption(c, 'Gloves and eye protection', 'Read the label first and wear what it says, every time.', (t - .3) / .6)


def spray(c, x, y, lab, a=1.0, k=1.7):
    c.rect(x - 70 * k, y - 260 * k, x + 70 * k, y, fill=(250, 250, 250), outline=LINE, w=4, r=20 * k)
    c.rect(x - 40 * k, y - 330 * k, x + 40 * k, y - 260 * k, fill=(90, 90, 100), r=8 * k)
    c.rect(x - 120 * k, y - 330 * k, x + 40 * k, y - 300 * k, fill=(90, 90, 100), r=8 * k)
    if a > 0:
        yy = y - 200 * k - (1 - a) * 80
        c.rect(x - 60 * k, yy, x + 60 * k, yy + 110 * k, fill=mix(BG, (255, 240, 200), a), outline=mix(BG, INK, a), w=4, r=8)
        c.text(x, yy + 38 * k, 'SPRAY', 30 * k / 1.2, mix(BG, INK, a)); c.text(x, yy + 78 * k, '& WIPE', 30 * k / 1.2, mix(BG, INK, a))


def ch_label(c, t, d):
    chrome(c, 3, 4); ground(c)
    spray(c, 540, 1240, 'SPRAY\n&WIPE'.replace('\n', ' '), seg(t, .3, .45))
    if t < .3: label(c, 540, 560, 'WHAT IS THIS?', t - .05, RED, 50)
    tick(c, 900, 360, 70, (t - .5) / .12)
    caption(c, 'Label every bottle', 'Never use an unlabelled bottle. Keep chemicals away from food, acids on their own shelf.', (t - .25) / .6)


def ch_sds(c, t, d):
    chrome(c, 4, 4)
    phone(c, 540, 900, ['FILES', 'SAFETY DATA', 'SHEETS (SDS)'], t - .05, 1.3)
    tick(c, 900, 360, 70, (t - .45) / .12)
    caption(c, 'Safety Data Sheets: Connecteam > Files', 'First aid, spills and safe use for every chemical we have.', (t - .25) / .6)


CHEM = [(title_card(['CHEMICALS'], 'Read the label · never mix · gloves on'), 2.6), (ch_mix, 6.0), (ch_ppe, 4.6), (ch_label, 4.8), (ch_sds, 4.2),
        (recap_card(['Never mix', 'Read the label', 'Gloves + goggles', 'Label every bottle']), 3.4)]


# ================= 5. Speak up and report =================
def sp_hazard(c, t, d):
    chrome(c, 1, 4); ground(c)
    # toaster/appliance with frayed cord
    c.rect(600, 1020, 860, 1240, fill=(200, 196, 190), r=20)
    c.line([(600, 1200), (480, 1220), (380, 1236)], (40, 40, 40), 10)
    if math.sin(t * 50) > 0 and t < .5:
        for ang in range(0, 360, 60):
            r = math.radians(ang); c.line([(470, 1210), (470 + math.cos(r) * 40, 1210 + math.sin(r) * 40)], YELLOW, 6)
    tg = seg(t, .4, .55)
    if tg > 0:
        c.rect(700, 960 - (1 - tg) * 40, 880, 1030 - (1 - tg) * 40, fill=mix(BG, (255, 225, 120), tg), outline=mix(BG, INK, tg), w=3, r=8)
        c.text(790, 995 - (1 - tg) * 40, 'DO NOT USE', 28, mix(BG, INK, tg))
    figure(c, 200, 1240, .05, 4, hand=(380, 900))
    bubble(c, 520, 300, 520, 130, 'BROKEN CORD!', (t - .15), INK, tail=(-1, 1), size=48)
    tick(c, 900, 360, 70, (t - .65) / .12)
    caption(c, 'See it? Tag it and report it', 'Broken equipment, damaged cords, spills, blocked exits. Tell the person in charge.', (t - .3) / .6)


def sp_injury(c, t, d):
    chrome(c, 2, 4)
    phone(c, 640, 900, ['INCIDENT FORM', 'WHAT HAPPENED', 'WHEN · WHERE'], t - .25, 1.2)
    # same day stamp
    s = seg(t, .5, .62)
    if s > 0:
        c.rect(240, 700, 470, 900, fill=mix(BG, WHITE, s), outline=mix(BG, RED, s), w=6, r=18)
        c.rect(240, 700, 470, 760, fill=mix(BG, RED, s), r=18)
        c.text(355, 730, 'TODAY', 34, mix(BG, WHITE, s)); c.text(355, 830, 'SAME DAY', 40, mix(BG, INK, s))
    tick(c, 900, 360, 70, (t - .7) / .12)
    caption(c, 'Hurt? Tell us the same day.', 'Tell Tyler or the person in charge, then fill in the Connecteam incident form.', (t - .2) / .6)


def sp_near(c, t, d):
    chrome(c, 3, 4); ground(c)
    c.rect(520, 820, 1000, 845, fill=WOOD); c.rect(980, 820, 1000, 1240, fill=WOOD)
    wob = math.sin(t * 30) * 8 * (1 - seg(t, .45, .55))
    x = lerp(760, 590, seg(t, .1, .35))
    im_crate = lambda: crate(c, x, 740 + wob * 0)
    crate(c, x + wob, 740)
    figure(c, 260, 1240, .05, 4)
    label(c, 560, 560, 'PHEW!', t - .45, MUTED, 64)
    bubble(c, 440, 1340 - 260, 520, 110, 'REPORT IT ANYWAY', (t - .55), GREEN, tail=(-1, 1), size=40) if False else None
    tick(c, 900, 360, 70, (t - .65) / .12)
    caption(c, 'Near misses count too', 'Nobody got hurt this time? Report it anyway so it doesn’t happen next time.', (t - .45) / .5)


def sp_ask(c, t, d):
    chrome(c, 4, 4); ground(c)
    raise_ = seg(t, .1, .3)
    figure(c, 300, 1240, .05, 4, hand=(lerp(370, 330, raise_), lerp(1000, 560, raise_)))
    figure(c, 780, 1240, .05, 4, face=-1, col=MUTED)
    bubble(c, 400, 290, 400, 110, 'IS THIS SAFE?', t - .25, INK, tail=(-1, 1), size=44)
    bubble(c, 760, 560, 320, 100, 'GOOD CALL', t - .45, GREEN, tail=(1, 1), size=42)
    tick(c, 900, 360, 70, (t - .62) / .12)
    caption(c, 'Unsure? Stop and ask.', 'You will never get in trouble for raising a safety concern.', (t - .3) / .6)


SPEAK = [(title_card(['SPEAK UP'], 'Hazards · injuries · near misses'), 2.6), (sp_hazard, 5.4), (sp_injury, 5.2), (sp_near, 4.8), (sp_ask, 4.6),
         (recap_card(['Tag it, report it', 'Same day', 'Near misses too', 'Stop and ask']), 3.4)]


# ================= 6. Respect and fit for work =================
def scribble(c, x, y, r, col, t):
    pts = [(x + math.cos(a / 3) * r * (0.5 + 0.5 * math.sin(a * 1.7)), y + math.sin(a / 2.2) * r * .5) for a in range(0, int(60 * clamp(t)) + 2)]
    if len(pts) > 1: c.line(pts, col, 8)


def re_bully(c, t, d):
    chrome(c, 1, 3); ground(c)
    figure(c, 300, 1240, .05, 10, col=INK)
    figure(c, 780, 1240, .1, -6, face=-1, col=MUTED)
    a = seg(t, .05, .3)
    if a > 0:
        c.rect(400, 230, 700, 390, fill=WHITE, outline=INK, w=5, r=30)
        scribble(c, 550, 310, 110, RED, a)
    no_sign(c, 550, 310, 130, (t - .35) / .5)
    tick(c, 900, 360, 70, (t - .7) / .12)
    caption(c, 'No bullying or harassment', 'From staff or customers. Tell Tyler, Linda or Dan. It is handled privately.', (t - .3) / .6)


def glass(c, x, y, col=(230, 180, 70), k=1.6):
    c.poly([(x - 60 * k, y - 220 * k), (x + 60 * k, y - 220 * k), (x + 45 * k, y), (x - 45 * k, y)], (225, 235, 240))
    c.poly([(x - 52 * k, y - 150 * k), (x + 52 * k, y - 150 * k), (x + 45 * k, y - 6), (x - 45 * k, y - 6)], col)


def pill(c, x, y, k=1.6):
    c.rect(x - 90 * k, y - 35 * k, x + 90 * k, y + 35 * k, fill=WHITE, outline=INK, w=5, r=35 * k)
    c.rect(x - 90 * k, y - 35 * k, x, y + 35 * k, fill=(230, 120, 110), r=35 * k); c.rect(x - 20 * k, y - 35 * k, x, y + 35 * k, fill=(230, 120, 110))


def re_fit(c, t, d):
    chrome(c, 2, 3)
    a = seg(t, .05, .25)
    if a > 0: glass(c, 330, 1120 + (1 - a) * 40); pill(c, 760, 960 + (1 - a) * 40)
    cross(c, 330, 640, 60, (t - .25) / .12); cross(c, 760, 640, 60, (t - .32) / .12)
    caption(c, 'Come to work fit to work', 'No alcohol or drugs. On medication that could affect you? Tell the person in charge.', (t - .3) / .6)


def re_unwell(c, t, d):
    chrome(c, 3, 3); ground(c)
    figure(c, 300, 1240, .1, 18, col=INK)
    bubble(c, 400, 290, 460, 110, 'NOT FEELING OK', t - .1, INK, tail=(-1, 1), size=42)
    w = seg(t, .3, .55)
    figure(c, lerp(1150, 760, w), 1240, .05, 0, face=-1, col=MUTED)
    bubble(c, 700, 560, 440, 110, 'THANKS FOR TELLING ME', t - .55, GREEN, tail=(1, 1), size=34)
    tick(c, 900, 360, 70, (t - .72) / .12)
    caption(c, 'Unwell, tired or stressed? Tell us.', 'If it affects your work, tell the person in charge.', (t - .3) / .6)


RESPECT = [(title_card(['RESPECT'], 'Bullying · harassment · fit for work'), 2.6), (re_bully, 5.4), (re_fit, 4.8), (re_unwell, 5.0),
           (recap_card(['Respect everyone', 'Fit for work', 'Tell us early']), 3.2)]

CLIPS = {'02-slips': ('SLIPS', SLIPS), '03-burns': ('BURNS', BURNS), '04-chemicals': ('CHEMICALS', CHEM), '05-speak-up': ('SPEAK UP', SPEAK), '06-respect': ('RESPECT', RESPECT)}

if __name__ == '__main__':
    name = sys.argv[1]; lab, sc = CLIPS[name]
    lib.LABEL[0] = lab
    sys.argv = [sys.argv[0]] + sys.argv[2:]
    build(name, sc, picks={i: ([.95] if i in (0, len(sc) - 1) else [.45, .95]) for i in range(len(sc))})
