"""Front of house + kitchen clips. Usage: python3 clips_more.py <name> frames|video"""
import math, sys
import lib
from lib import *
from clips_core import phone, cloud, steam, pan, glove, WATER, WOOD, YELLOW

METAL = (150, 146, 142); DARK = (60, 56, 54); FLAME = (240, 140, 40); FLAME2 = (250, 200, 60)


def call000(c, x, y, t, s=1.0):
    a = seg(t, 0, .3); yy = y + (1 - a) * 60
    if a <= 0: return
    c.rect(x - 150 * s, yy - 260 * s, x + 150 * s, yy + 260 * s, fill=INK, r=36 * s)
    c.rect(x - 130 * s, yy - 230 * s, x + 130 * s, yy + 230 * s, fill=WHITE, r=20 * s)
    c.text(x, yy - 140 * s, 'CALL', 46 * s, MUTED)
    c.text(x, yy - 10 * s, '000', 130 * s, RED)
    c.circle(x, yy + 140 * s, 50 * s, fill=GREEN)
    c.line([(x - 20 * s, yy + 125 * s), (x + 20 * s, yy + 155 * s)], WHITE, 12 * s)


# ---------- front of house drawings ----------
def machine(c, x, y):
    """espresso machine, bench top at y, centre x"""
    c.rect(x - 300, y - 420, x + 300, y, fill=(200, 196, 190), r=24)
    c.rect(x - 300, y - 420, x + 300, y - 360, fill=METAL, r=24)
    c.rect(x - 140, y - 330, x - 60, y - 260, fill=DARK, r=10)  # group head
    c.rect(x + 60, y - 330, x + 140, y - 260, fill=DARK, r=10)
    c.rect(x - 280, y - 60, x + 280, y - 20, fill=DARK, r=8)  # drip tray


def flames(c, x, y, w, h, t):
    if h <= 2: return
    for i in range(5):
        fx = x - w / 2 + (i + .5) * w / 5
        hh = h * (0.7 + 0.3 * math.sin(t * 40 + i * 1.7))
        c.poly([(fx - w / 10, y), (fx, y - hh), (fx + w / 10, y)], FLAME)
        c.poly([(fx - w / 18, y), (fx, y - hh * .55), (fx + w / 18, y)], FLAME2)


def co_purge(c, t, d):
    chrome(c, 1, 3)
    machine(c, 540, 1240)
    # steam wand on the right, cloth on its tip
    c.line([(820, 900), (900, 1080)], METAL, 18)
    c.rect(870, 1060, 940, 1130, fill=WHITE, outline=LINE, w=3, r=12)
    p = seg(t, .15, .5)
    if p > 0:
        for i in range(4):
            ph = (t * 2.2 + i / 4) % 1
            c.circle(905 + math.sin(ph * 6) * 15, 1140 + ph * 70, 18 + ph * 26, fill=mix(BG, (215, 212, 210), math.sin(ph * math.pi) * p))
    label(c, 760, 1300, 'INTO A CLOTH', t - .2, GREEN, 44)
    tick(c, 900, 360, 70, (t - .6) / .12)
    caption(c, 'Purge the wand into a cloth', 'Away from you and others. Wipe it straight after use.', (t - .3) / .6)


def co_hot(c, t, d):
    chrome(c, 2, 3)
    machine(c, 540, 1240)
    c.line([(820, 900), (900, 1080)], METAL, 18)
    c.rect(200, 890, 240, 960, fill=METAL, r=8)  # hot water tap
    a = seg(t, .1, .3)
    if a > 0:
        c.rect(212, 960, 228, 960 + 180 * a, fill=WATER, r=6)
        c.rect(175, 1140, 265, 1220, fill=WHITE, outline=LINE, w=4, r=10)
    for i, (x, y) in enumerate([(440, 860), (640, 860), (900, 1010), (220, 860)]):
        b = seg(t, .25 + i * .08, .35 + i * .08)
        if b > 0:
            for k in range(3):
                c.line([(x - 30 + k * 30, y - 20), (x - 20 + k * 30, y - 60 - 10 * math.sin(t * 20 + k)), (x - 30 + k * 30, y - 100)], mix(BG, RED, b), 6)
    label(c, 540, 700, 'ALL EXTREMELY HOT', t - .5, RED, 50)
    tick(c, 900, 360, 70, (t - .7) / .12)
    caption(c, 'Hands clear of the hot parts', 'Group heads, steam wand and hot water tap. Don’t overfill milk jugs.', (t - .3) / .6)


def co_grind(c, t, d):
    chrome(c, 3, 3)
    # grinder: hopper + body
    c.poly([(300, 600), (520, 600), (460, 760), (360, 760)], (180, 140, 100))
    c.rect(320, 760, 500, 1100, fill=DARK, r=20)
    c.rect(280, 1100, 540, 1140, fill=DARK, r=10)
    c.rect(380, 960, 440, 1000, fill=METAL, r=6)
    # wall socket and plug
    c.rect(820, 900, 960, 1040, fill=WHITE, outline=LINE, w=4, r=14)
    u = seg(t, .15, .4)
    px = lerp(890, 760, u); py = lerp(970, 1060, u)
    c.line([(500, 1050), (620, 1120), (px - 40, py + 20), (px - 20, py)], (40, 40, 40), 10)
    c.rect(px - 30, py - 30, px + 30, py + 30, fill=(40, 40, 40), r=8)
    if u > .1: arrow(c, 900, 1150, 760, 1150, GREEN, 10, u)
    label(c, 860, 840, 'PLUG OUT', t - .35, GREEN, 44)
    br = seg(t, .5, .7)
    if br > 0:
        bx = lerp(700, 470, br)
        c.rect(bx, 820, bx + 160, 845, fill=WOOD, r=8); c.rect(bx - 40, 805, bx, 860, fill=(90, 70, 50), r=6)
    tick(c, 900, 360, 70, (t - .72) / .12)
    caption(c, 'Unplug the grinder before cleaning', 'Switch it off and pull the plug out. Never put your fingers near the burrs while it’s plugged in.', (t - .3) / .6)


COFFEE = [(title_card(['COFFEE', 'MACHINE'], 'Steam wand · hot water · grinders'), 2.6), (co_purge, 5.0), (co_hot, 5.4), (co_grind, 6.0),
          (recap_card(['Purge into a cloth', 'Hands clear', 'Unplug the grinder']), 3.2)]


def cup(c, x, y, s=1.0):
    col = (236, 224, 210); edge = (190, 160, 140)
    c.d.arc((S * (x + 22 * s), S * (y - 66 * s), S * (x + 70 * s), S * (y - 22 * s)), 270, 90, fill=edge, width=int(10 * s * S))
    c.poly([(x - 42 * s, y - 84 * s), (x + 42 * s, y - 84 * s), (x + 33 * s, y), (x - 33 * s, y)], edge)
    c.poly([(x - 36 * s, y - 80 * s), (x + 36 * s, y - 80 * s), (x + 29 * s, y - 4 * s), (x - 29 * s, y - 4 * s)], col)
    c.rect(x - 36 * s, y - 84 * s, x + 36 * s, y - 70 * s, fill=(120, 80, 50), r=4)


def ca_tray(c, t, d):
    chrome(c, 1, 3); floor(c)
    f = figure(c, 330, 1240, .05, 2, hand=(560, 980))
    c.rect(470, 965, 800, 985, fill=(150, 110, 80), r=8)
    n = 1 + int(clamp((t - .05) / .3) * 3)
    for i in range(min(3, n)): cup(c, 530 + i * 110, 965, 1.0)
    steam(c, 640, 860, t, n=3, h=160)
    label(c, 640, 600, '3 DRINKS = TRAY', t - .4, GREEN, 54)
    tick(c, 900, 360, 70, (t - .6) / .12)
    caption(c, 'More than two hot drinks? Tray.', 'Too many plates? Take two trips, not one risky one.', (t - .3) / .6)


def ca_behind(c, t, d):
    chrome(c, 2, 3); floor(c)
    w = seg(t, .05, .7)
    x = lerp(100, 400, w)
    figure(c, 820, 1240, .05, 2, face=-1, col=MUTED)
    figure(c, x, 1240, .05, 4, hand=(x + 200, 980))
    c.rect(x + 120, 965, x + 330, 985, fill=(150, 110, 80), r=8)
    cup(c, x + 180, 965); cup(c, x + 270, 965)
    bubble(c, x + 60, 340, 300, 110, 'BEHIND!', t - .2, INK, tail=(-1, 1), size=56)
    # dog / bag at floor level as a reminder
    c.rect(680, 1180, 760, 1240, fill=(90, 120, 160), r=10); c.d.arc((S * 690, S * 1150, S * 750, S * 1210), 180, 360, fill=(90, 120, 160), width=int(8 * S))
    label(c, 720, 1130, 'BAGS', t - .4, MUTED, 34)
    tick(c, 900, 360, 70, (t - .72) / .12)
    caption(c, 'Say "behind" or "hot"', 'Watch for kids, prams, bags and dogs, inside and outside.', (t - .3) / .6)


def shards(c, pts, col=(200, 225, 235)):
    for (x, y, s) in pts:
        c.poly([(x, y), (x + 30 * s, y - 40 * s), (x + 55 * s, y + 5 * s)], col)


def ca_glass(c, t, d):
    chrome(c, 3, 3); floor(c)
    sw = seg(t, .4, .7)
    base = [(330, 1238, 2), (440, 1232, 1.6), (540, 1238, 2.2), (640, 1234, 1.7)]
    pts = [(lerp(x, 760 + i * 8, sw), y, s) for i, (x, y, s) in enumerate(base)]
    shards(c, pts)
    # hand reaching (cross)
    if t < .38:
        hy = lerp(820, 1110, seg(t, .03, .2))
        c.line([(470, 560), (500, hy)], (196, 140, 110), 50); c.circle(505, hy + 20, 40, fill=(196, 140, 110))
        cross(c, 700, 860, 70, (t - .18) / .1)
    # dustpan + brush
    dp = seg(t, .3, .45)
    if dp > 0:
        c.poly([(760, 1240), (940, 1240), (960, 1190), (760, 1190)], (70, 110, 160))
        c.rect(940, 1180, 1010, 1200, fill=(70, 110, 160), r=6)
        bx = lerp(300, 700, sw)
        c.rect(bx, 1180, bx + 50, 1240, fill=WOOD, r=6); c.line([(bx + 25, 1180), (bx - 40, 1010)], (90, 70, 50), 14)
    label(c, 540, 1000, 'WRAP IN PAPER, THEN THE BIN', t - .72, GREEN, 40)
    tick(c, 900, 360, 70, (t - .75) / .12)
    caption(c, 'Never pick up broken glass by hand', 'Dustpan and brush. Chipped or cracked cups and plates come out of service.', (t - .3) / .6)


CARRY = [(title_card(['CARRYING'], 'Hot drinks · plates · breakages'), 2.6), (ca_tray, 4.8), (ca_behind, 5.2), (ca_glass, 6.0),
         (recap_card(['Use a tray', 'Say behind', 'Dustpan, not hands', 'Chipped? Remove it']), 3.4)]


def scribble_bubble(c, x, y, t):
    a = seg(t, 0, .3)
    if a <= 0: return
    c.rect(x - 160, y - 80, x + 160, y + 80, fill=WHITE, outline=RED, w=5, r=30)
    pts = [(x + math.cos(k / 3) * 110 * (0.5 + 0.5 * math.sin(k * 1.7)), y + math.sin(k / 2.2) * 45) for k in range(int(60 * a) + 2)]
    c.line(pts, RED, 8)


def cu_calm(c, t, d):
    chrome(c, 1, 3); floor(c)
    figure(c, 260, 1240, .05, 10, col=MUTED)
    scribble_bubble(c, 300, 260, t - .02)
    b = seg(t, .25, .45)
    figure(c, lerp(640, 800, b), 1240, .05, lerp(0, -8, b), face=-1)
    bubble(c, 720, 600, 420, 110, 'I’LL GET THE MANAGER', t - .45, INK, tail=(1, 1), size=34)
    tick(c, 900, 360, 70, (t - .72) / .12)
    caption(c, 'Stay calm. Step back. Get help.', 'Don’t argue. Get Tyler or the person in charge straight away.', (t - .3) / .6)


def cu_unsafe(c, t, d):
    chrome(c, 2, 3)
    call000(c, 540, 900, t - .15, 1.4)
    caption(c, 'Feel unsafe? Move away. Call 000.', 'Never try to physically remove anyone. Report it in Connecteam afterwards.', (t - .3) / .6)


def note(c, x, y, a=1.0):
    c.rect(x - 70, y - 35, x + 70, y + 35, fill=mix(BG, (150, 190, 150), a), outline=mix(BG, GREEN, a), w=4, r=6)
    c.circle(x, y, 18, outline=mix(BG, GREEN, a), w=4)


def cu_cash(c, t, d):
    chrome(c, 3, 3); floor(c)
    # counter + till
    c.rect(380, 1000, 700, 1240, fill=WOOD, r=10)
    c.rect(440, 860, 640, 1000, fill=DARK, r=14); c.rect(470, 880, 610, 940, fill=(120, 170, 160), r=6)
    figure(c, 850, 1240, .05, 6, face=-1, col=MUTED)
    bubble(c, 760, 280, 380, 110, 'HAND IT OVER', t - .05, RED, tail=(1, 1), size=40)
    figure(c, 230, 1240, .05, 0)
    m = seg(t, .3, .6)
    note(c, lerp(540, 760, m), lerp(1060, 1000, m) - math.sin(m * math.pi) * 60)
    tick(c, 540, 700, 60, (t - .62) / .12)
    caption(c, 'Your safety comes before money', 'Don’t resist. Hand it over, stay calm, and call 000 once it’s safe.', (t - .3) / .6)


CUST = [(title_card(['DIFFICULT', 'CUSTOMERS'], 'Stay calm · step back · get help'), 2.6), (cu_calm, 5.4), (cu_unsafe, 4.2), (cu_cash, 5.4),
        (recap_card(['Stay calm', 'Step back', 'Get help', 'Safety over money']), 3.4)]


# ---------- kitchen ----------
def knife(c, x, y, ang=0, s=1.0):
    """knife with handle at x,y, pointing in direction ang (deg, 0 = right)"""
    a = math.radians(ang); ux, uy = math.cos(a), math.sin(a); nx, ny = -uy, ux
    h0 = (x, y); h1 = (x + ux * 110 * s, y + uy * 110 * s)
    c.line([h0, h1], (60, 40, 30), 30 * s)
    tip = (h1[0] + ux * 230 * s, h1[1] + uy * 230 * s)
    c.poly([(h1[0] + nx * 22 * s, h1[1] + ny * 22 * s), (h1[0] - nx * 16 * s, h1[1] - ny * 16 * s), tip], (205, 208, 212))


def kn_board(c, t, d):
    chrome(c, 1, 4)
    c.rect(160, 1080, 920, 1110, fill=(130, 170, 200), r=10)  # damp cloth
    c.rect(180, 980, 900, 1085, fill=WOOD, r=16)              # board
    c.rect(360, 930, 520, 985, fill=(200, 80, 60), r=20)      # tomato-ish
    k = math.sin(t * 18) * 30 * (1 - seg(t, .7, .8))
    knife(c, 760, 900 + k, 180, 1.1)
    label(c, 540, 1180, 'DAMP CLOTH UNDER THE BOARD', t - .3, GREEN, 40)
    tick(c, 900, 360, 70, (t - .7) / .12)
    caption(c, 'Cut on a board, away from you', 'Damp cloth underneath so it can’t slide. Fingers tucked in.', (t - .3) / .6)


def kn_fall(c, t, d):
    chrome(c, 2, 4); floor(c)
    c.rect(500, 900, 1000, 930, fill=STEEL); c.rect(960, 930, 990, 1240, fill=STEEL)
    f = seg(t, .1, .45)
    kx = lerp(620, 700, f); ky = lerp(880, 1222, f * f)
    knife(c, kx, ky, lerp(0, 180, f), .9)
    b = seg(t, .1, .3)
    figure(c, lerp(380, 250, b), 1240, .05, lerp(10, -6, b))
    cross(c, 700, 640, 50, (t - .1) / .1) if t < .3 else None
    label(c, 330, 280, 'STEP BACK', t - .3, GREEN, 54)
    tick(c, 900, 360, 70, (t - .55) / .12)
    caption(c, 'Never catch a falling knife', 'Step back and let it fall.', (t - .3) / .6)


def kn_carry(c, t, d):
    chrome(c, 3, 4); floor(c)
    w = seg(t, .05, .7); x = lerp(140, 520, w)
    figure(c, 840, 1240, .05, 2, face=-1, col=MUTED)
    f = figure(c, x, 1240, .05, 4, hand=(x + 70, 1020))
    knife(c, f['hand'][0] + 10, f['hand'][1] - 20, 90, 1.0)
    bubble(c, x + 60, 340, 300, 110, 'KNIFE!', t - .2, INK, tail=(-1, 1), size=56)
    label(c, x + 140, 1180, 'POINT DOWN', t - .35, GREEN, 36)
    tick(c, 900, 360, 70, (t - .72) / .12)
    caption(c, 'Carry it pointing down', 'By your side. Say "knife" or "sharp" as you pass people.', (t - .3) / .6)


def kn_sink(c, t, d):
    chrome(c, 4, 4)
    c.rect(180, 900, 900, 1200, fill=STEEL, r=20)
    c.rect(220, 940, 860, 1160, fill=(190, 210, 225), r=14)
    for i in range(14):
        c.circle(260 + (i * 47) % 580, 960 + (i * 31) % 60, 26, fill=WHITE)
    m = seg(t, .4, .65)
    if m > 0:
        knife(c, lerp(500, 420, m), lerp(1000, 760, m), lerp(20, 0, m), .9)
    else:
        c.line([(480, 990), (560, 1010)], (60, 40, 30), 26)  # handle peeking out
    cross(c, 540, 700, 60, (t - .1) / .12) if t < .4 else None
    label(c, 540, 640, 'WASH · DRY · PUT AWAY', t - .62, GREEN, 44)
    tick(c, 900, 360, 70, (t - .7) / .12)
    caption(c, 'Never leave knives in the sink', 'Nobody can see them under the water. Wash, dry and put them away straight after.', (t - .3) / .6)


KNIVES = [(title_card(['KNIVES'], 'Boards · falling knives · carrying · the sink'), 2.6), (kn_board, 4.8), (kn_fall, 4.6), (kn_carry, 5.0), (kn_sink, 5.2),
          (recap_card(['Board + damp cloth', 'Let it fall', 'Point it down', 'Not in the sink']), 3.4)]


def stove(c, x=540, y=1240):
    c.rect(x - 330, y - 300, x + 330, y, fill=(80, 76, 74), r=16)
    c.rect(x - 330, y - 320, x + 330, y - 290, fill=METAL, r=8)
    c.rect(x - 60, y - 220, x + 60, y - 120, fill=(60, 56, 54), r=12)


def ho_watch(c, t, d):
    chrome(c, 1, 4)
    stove(c)
    pan(c, 540, 920, 300)
    for i in range(5):
        c.line([(430 + i * 50, 885 + math.sin(t * 30 + i) * 4), (450 + i * 50, 885 - math.sin(t * 30 + i) * 4)], (230, 190, 80), 6)
    figure(c, 180, 1240, .05, 6)
    fd = seg(t, .3, .6)
    fx = lerp(330, 520, fd); fy = lerp(700, 880, fd)
    c.rect(fx - 30, fy - 20, fx + 30, fy + 20, fill=(220, 180, 120), r=10)
    label(c, 700, 640, 'DRY · GENTLY · AWAY FROM YOU', t - .35, GREEN, 38)
    tick(c, 900, 360, 70, (t - .7) / .12)
    caption(c, 'Never leave hot oil unattended', 'Dry food first. Lower it in gently, away from you.', (t - .3) / .6)


def ho_water(c, t, d):
    chrome(c, 2, 4)
    stove(c); pan(c, 540, 920, 300)
    fl = seg(t, .05, .3)
    flames(c, 540, 880, 280, 200 * fl, t)
    jx = lerp(900, 760, seg(t, .3, .5))
    c.rect(jx - 60, 620, jx + 60, 780, fill=(150, 196, 230), outline=(90, 140, 190), w=6, r=14)
    c.text(jx, 700, 'WATER', 30, INK)
    no = seg(t, .5, .7)
    if no > 0:
        c.circle(jx, 700, 120 * no, outline=RED, w=20)
        c.line([(jx - 85 * no, 615), (jx + 85 * no, 785)], RED, 20) if no > .5 else None
    caption(c, 'Never put water on an oil fire', 'It turns into a fireball. Never move the pan either.', (t - .4) / .55, RED)


def ho_lid(c, t, d):
    chrome(c, 3, 4)
    stove(c); pan(c, 540, 920, 300)
    k = seg(t, .1, .3)
    # knob turning off
    cx, cy = 540, 1070
    c.circle(cx, cy, 40, fill=METAL)
    ang = math.radians(lerp(-60, -180, k)); c.line([(cx, cy), (cx + math.cos(ang) * 34, cy + math.sin(ang) * 34)], INK, 10)
    label(c, 540, 1300, 'HEAT OFF', t - .15, GREEN, 46)
    l = seg(t, .3, .5)
    flames(c, 540, 880, 280, 200 * (1 - seg(t, .45, .65)), t)
    lx = lerp(980, 540, l)
    c.d.chord((S * (lx - 160), S * (780), S * (lx + 160), S * 900), 180, 360, fill=METAL)
    c.rect(lx - 20, 760, lx + 20, 790, fill=DARK, r=6)
    label(c, 540, 690, 'LID OR FIRE BLANKET', t - .45, GREEN, 40)
    tick(c, 900, 360, 70, (t - .7) / .12)
    caption(c, 'Heat off. Lid or fire blanket on.', 'Don’t move the pan. Fire blanket: kitchen wall above the hand basin.', (t - .3) / .6)


def ho_out(c, t, d):
    chrome(c, 4, 4); floor(c)
    c.rect(700, 900, 1000, 1240, fill=(80, 76, 74), r=16)
    flames(c, 850, 900, 260, 230, t)
    r = seg(t, .05, .4)
    figure(c, lerp(560, 140, r), 1240, .05, lerp(0, 10, r), face=-1)
    arrow(c, 520, 760, 260, 760, INK, 12, r)
    label(c, 380, 690, 'GET OUT', t - .2, INK, 50)
    call000(c, 820, 500, t - .45, .8)
    caption(c, 'Not out straight away? Get out.', 'Everyone to the assembly point, then call 000.', (t - .3) / .6, RED)


OIL = [(title_card(['HOT OIL'], 'Pans · pan fires · what to do'), 2.6), (ho_watch, 5.0), (ho_water, 4.8), (ho_lid, 5.6), (ho_out, 4.6),
       (recap_card(['Never unattended', 'Never water', 'Heat off, lid on', 'Not out? 000']), 3.4)]


def thermo(c, x, y, frac, col, lab, a):
    if a <= 0: return
    c.rect(x - 30, y - 420, x + 30, y, fill=WHITE, outline=INK, w=5, r=30)
    c.circle(x, y + 10, 55, fill=col)
    c.rect(x - 16, y - 20 - 380 * frac * a, x + 16, y, fill=col, r=16)
    c.text(x, y + 120, lab, 54, INK)


def fs_wash(c, t, d):
    chrome(c, 1, 4)
    c.rect(300, 560, 640, 600, fill=STEEL, r=16); c.rect(600, 560, 640, 700, fill=STEEL, r=12)
    c.rect(608, 700, 632, 860, fill=WATER, r=10)
    rub = math.sin(t * 25) * 30
    c.circle(560 + rub, 940, 75, fill=(196, 140, 110)); c.circle(680 - rub, 950, 75, fill=(196, 140, 110))
    for i in range(10):
        ph = (t * 1.5 + i / 10) % 1
        c.circle(520 + (i * 37) % 220, 900 - ph * 160, 14 + (i % 3) * 6, fill=mix(BG, WHITE, 1 - ph * .6), outline=mix(BG, LINE, 1 - ph), w=2)
    c.rect(220, 1040, 900, 1240, fill=STEEL, r=20)
    tick(c, 900, 360, 70, (t - .7) / .12)
    caption(c, 'Wash your hands', 'Before you start, after raw food, rubbish, chemicals and breaks.', (t - .3) / .6)


def fs_temp(c, t, d):
    chrome(c, 2, 4)
    a = seg(t, .05, .3); b = seg(t, .25, .5)
    thermo(c, 330, 1100, .15, (60, 120, 190), '5°C OR LESS', a)
    thermo(c, 750, 1100, .85, RED, '60°C OR MORE', b)
    label(c, 330, 560, 'COLD FOOD', t - .1, (60, 120, 190), 46); label(c, 750, 560, 'HOT FOOD', t - .3, RED, 46)
    caption(c, 'Cold 5°C or below. Hot 60°C or above.', 'Food out of the fridge or bain-marie? Follow the 2-hour / 4-hour rule.', (t - .3) / .6)


def tub(c, x, y, lab, col=(230, 236, 240)):
    c.rect(x - 110, y - 160, x + 110, y, fill=col, outline=LINE, w=4, r=14)
    c.rect(x - 120, y - 180, x + 120, y - 150, fill=(200, 210, 220), r=8)
    c.rect(x - 80, y - 110, x + 80, y - 40, fill=(255, 240, 200), outline=INK, w=3, r=6)
    c.text(x, y - 75, lab, 30, INK)


def fs_label(c, t, d):
    chrome(c, 3, 4)
    c.rect(120, 1100, 960, 1130, fill=STEEL)
    m = seg(t, .35, .65)
    tub(c, lerp(780, 270, m), 1100 - math.sin(m * math.pi) * 120, 'MON 30')
    tub(c, lerp(270, 520, m), 1100, 'TUE 1')
    tub(c, lerp(520, 780, m), 1100, 'WED 2')
    arrow(c, 600, 820, 300, 820, GREEN, 10, seg(t, .35, .6))
    label(c, 450, 760, 'OLDEST FIRST', t - .4, GREEN, 46)
    tick(c, 900, 360, 70, (t - .7) / .12)
    caption(c, 'Label and date everything', 'Every prepped item gets a label and date. Use the oldest first.', (t - .3) / .6)


def fs_allergy(c, t, d):
    chrome(c, 4, 4)
    a = seg(t, .05, .25)
    if a > 0:
        y = 760 - (1 - a) * 60
        c.rect(200, y - 220, 480, y + 120, fill=WHITE, outline=LINE, w=4, r=8)
        c.rect(200, y - 220, 480, y - 150, fill=RED, r=8)
        c.text(340, y - 185, 'ALLERGY', 44, WHITE)
        c.text(340, y - 90, 'NUTS', 46, INK)
        c.text(340, y - 20, 'TABLE 6', 34, MUTED)
    b = seg(t, .3, .5)
    if b > 0:
        c.rect(580, 980 - (1 - b) * 40, 940, 1060 - (1 - b) * 40, fill=(214, 230, 214), outline=GREEN, w=5, r=12)
        c.text(760, 1020 - (1 - b) * 40, 'CLEAN BOARD', 34, GREEN)
        glove(c, 760, 720, .7, col=(120, 150, 200))
    bubble(c, 540, 1300 - 60, 560, 100, 'NOT SURE? ASK THE CHEF', t - .55, INK, tail=(-1, -1), size=38) if False else None
    label(c, 340, 1000, 'NOT SURE? ASK THE CHEF', t - .55, INK, 40)
    tick(c, 900, 360, 70, (t - .72) / .12)
    caption(c, 'Allergy order? Separate prep.', 'Clean board, utensils and gloves. Don’t guess. Severe reaction: call 000.', (t - .3) / .6)


FOOD = [(title_card(['FOOD', 'SAFETY'], 'Hands · temperatures · labels · allergens'), 2.6), (fs_wash, 4.6), (fs_temp, 5.0), (fs_label, 5.0), (fs_allergy, 5.4),
        (recap_card(['Wash hands', '5° cold · 60° hot', 'Label + date', 'Allergy? Ask']), 3.4)]

CLIPS = {'07-coffee': ('COFFEE MACHINE', COFFEE), '08-carrying': ('CARRYING', CARRY), '09-customers': ('CUSTOMERS', CUST),
         '10-knives': ('KNIVES', KNIVES), '11-hot-oil': ('HOT OIL', OIL), '12-food-safety': ('FOOD SAFETY', FOOD)}

if __name__ == '__main__':
    name = sys.argv[1]; lab, sc = CLIPS[name]
    lib.LABEL[0] = lab
    sys.argv = [sys.argv[0]] + sys.argv[2:]
    build(name, sc, picks={i: ([.95] if i in (0, len(sc) - 1) else [.45, .95]) for i in range(len(sc))})
