"""Version 2 clips 07-12 (front of house + kitchen). Usage: python3 clips2_more.py <name> frames|video"""
import math, sys
import lib2
from lib2 import *
from clips_core import pan, glove, phone, WATER, YELLOW
from clips_more import machine, flames, cup, shards, knife, stove, thermo, tub, note, call000, METAL

F = FLOOR
BENCH = (196, 196, 200); BENCH_D = (168, 168, 174)


def counter(st, x0=0, x1=W, top=720):
    """front counter, drawn after people so it hides their legs"""
    st.rect(x0, top, x1, top + 26, fill=WOOD_L, r=6)
    st.rect(x0, top + 26, x1, F + 8, fill=WOOD)
    for i in range(int((x1 - x0) / 60)):
        st.line([(x0 + 30 + i * 60, top + 40), (x0 + 30 + i * 60, F - 10)], WOOD_D, 3, caps=False)


def kbench(st, x0, x1, top=700):
    st.rect(x0, top, x1, top + 28, fill=BENCH, r=6)
    st.rect(x0 + 20, top + 28, x0 + 44, F, fill=BENCH_D); st.rect(x1 - 44, top + 28, x1 - 20, F, fill=BENCH_D)
    st.rect(x0 + 20, 900, x1 - 20, 916, fill=BENCH_D)


def steam_puffs(st, x, y, t, n=4, h=200, spread=50, bg=WALL):
    for i in range(n):
        ph = (t * 2 + i / n) % 1
        st.circle(x + (i - n / 2) * spread * .5 + math.sin(ph * 6) * 16, y - ph * h, 20 + ph * 28, fill=mix(bg, (228, 226, 226), math.sin(ph * math.pi)))


# ================= 07 coffee =================
def co_purge(t, d):
    p = seg(t, .15, .5)
    def draw(st):
        person(st, 'mia', 880, lean=10, face=-1, hand=(790, 600), hand2=(770, 640))
        machine(st, 500, 720)
        st.line([(780, 400), (840, 560)], METAL, 18)
        st.rect(810, 540, 880, 610, fill=WHITE, outline=LINE, w=3, r=12)
        if p > 0: steam_puffs(st, 845, 640, t, n=4, h=-90, spread=30)
        counter(st)
        st.tag(845, 820, 'Into a cloth', t - .2, GREEN)
    return stage_frame('cafe', draw, (lerp(1.0, 1.1, seg(t, .1, .5)), 740, 520), 'COFFEE MACHINE', 1, 3, 'Purge the wand into a cloth', 'Away from you and others. Wipe it straight after use.', (t - .3) / .6, (t - .62) / .12)


def co_hot(t, d):
    def draw(st):
        person(st, 'jo', 880, lean=4, face=-1, hand=(800, 720))
        machine(st, 500, 720)
        st.line([(780, 400), (840, 560)], METAL, 18)
        st.rect(200, 390, 240, 460, fill=METAL, r=8)
        a = seg(t, .1, .3)
        if a > 0: st.rect(212, 460, 228, 460 + 180 * a, fill=WATER, r=6); cup(st, 220, 715, 1.0)
        for i, (x, y) in enumerate([(220, 360), (440, 360), (580, 360), (840, 520)]):
            b = seg(t, .25 + i * .08, .35 + i * .08)
            if b > 0:
                for k in range(3):
                    st.line([(x - 30 + k * 30, y - 10), (x - 20 + k * 30, y - 50 - 10 * math.sin(t * 20 + k)), (x - 30 + k * 30, y - 90)], mix(WALL, RED, b), 6)
        counter(st)
        st.tag(500, 140, 'All extremely hot', t - .5, RED, 46)
    return stage_frame('cafe', draw, (lerp(1.12, 1.0, seg(t, 0, .5)), 520, 520), 'COFFEE MACHINE', 2, 3, 'Hands clear of the hot parts', 'Group heads, steam wand and hot water tap. Don’t overfill milk jugs.', (t - .3) / .6, (t - .72) / .12)


def co_grind(t, d):
    u = seg(t, .15, .4)
    def draw(st):
        st.rect(820, 420, 960, 560, fill=WHITE, outline=LINE, w=4, r=14)
        st.rect(860, 470, 875, 500, fill=DARK); st.rect(905, 470, 920, 500, fill=DARK)
        px = lerp(890, 760, u); py = lerp(490, 600, u)
        person(st, 'sam', 600, lean=6, hand=(px + 20, py), hand2=(560, 640))
        st.poly([(240, 220), (460, 220), (400, 380), (300, 380)], (180, 140, 100))
        st.rect(260, 380, 440, 690, fill=DARK, r=20); st.rect(220, 690, 480, 720, fill=DARK, r=10)
        st.rect(320, 560, 380, 600, fill=METAL, r=6)
        st.line([(440, 640), (560, 700), (px - 40, py + 20), (px - 20, py)], (40, 40, 40), 10)
        st.rect(px - 30, py - 30, px + 30, py + 30, fill=(40, 40, 40), r=8)
        counter(st)
        st.tag(880, 360, 'Plug out first', t - .35, GREEN)
        br = seg(t, .55, .72)
        if br > 0:
            bx = lerp(620, 420, br)
            st.rect(bx, 450, bx + 150, 474, fill=WOOD_L, r=8); st.rect(bx - 40, 436, bx, 488, fill=(90, 70, 50), r=6)
    return stage_frame('cafe', draw, (lerp(1.0, 1.12, seg(t, .1, .4)), 640, 500), 'COFFEE MACHINE', 3, 3, 'Unplug the grinder before cleaning', 'Switch it off and pull the plug out. Never put your fingers near the burrs while it’s plugged in.', (t - .3) / .6, (t - .74) / .12)


COFFEE = [(title_scene(['COFFEE', 'MACHINE'], 'Steam wand · hot water · grinders', '20 seconds'), 2.8, []),
          (co_purge, 5.2, [(.2, 'pop'), (.63, 'ding')]),
          (co_hot, 5.6, [(.5, 'pop'), (.73, 'ding')]),
          (co_grind, 6.2, [(.35, 'pop'), (.75, 'ding')]),
          (recap_scene(['Purge into a cloth', 'Hands clear', 'Unplug the grinder']), 3.4, [(.08, 'pop'), (.21, 'pop'), (.34, 'pop')])]


# ================= 08 carrying =================
def tray(st, x, y, n):
    st.rect(x - 160, y, x + 160, y + 18, fill=(150, 110, 80), r=8)
    for i in range(n): cup(st, x - 100 + i * 100, y)


def ca_tray(t, d):
    w = seg(t, .05, .6); n = 1 + int(clamp((t - .05) / .3) * 3)
    def draw(st):
        x = lerp(120, 360, w)
        shadow(st, x, 110)
        person(st, 'mia', x, lean=3, hand=(x + 150, 690), hand2=(x + 130, 700), step=(t * 20 if 0 < w < 1 else 0))
        tray(st, x + 250, 680, min(3, n))
        steam_puffs(st, x + 250, 580, t, n=3, h=120)
        st.tag(x + 250, 330, '3 drinks = tray', t - .4, GREEN, 46)
    return stage_frame('cafe', draw, (lerp(1.0, 1.08, seg(t, .3, .8)), 560, 560), 'CARRYING', 1, 3, 'More than two hot drinks? Tray.', 'Too many plates? Take two trips, not one risky one.', (t - .3) / .6, (t - .66) / .12)


def ca_behind(t, d):
    w = seg(t, .05, .7)
    def draw(st):
        shadow(st, 840, 110)
        person(st, 'cust2', 840, face=-1, lean=2)
        x = lerp(60, 380, w)
        shadow(st, x, 110)
        person(st, 'sam', x, lean=3, hand=(x + 150, 690), hand2=(x + 130, 700), step=(t * 20 if 0 < w < 1 else 0))
        tray(st, x + 240, 680, 2)
        st.bubble(x + 60, 100, 'BEHIND!', t - .2, INK, 54)
        shadow(st, 660, 50)
        st.rect(620, F - 60, 700, F + 10, fill=(90, 120, 160), r=10)
        st.d.arc((S * 632, S * (F - 90), S * 688, S * (F - 34)), 180, 360, fill=(90, 120, 160), width=int(8 * S))
        st.tag(660, F - 120, 'Bags', t - .4, MUTED, 34)
    return stage_frame('cafe', draw, (1.0, 540, 587), 'CARRYING', 2, 3, 'Say "behind" or "hot"', 'Watch for kids, prams, bags and dogs, inside and outside.', (t - .3) / .6, (t - .74) / .12)


def ca_glass(t, d):
    sw = seg(t, .42, .72)
    def draw(st):
        base = [(330, F + 30, 2), (440, F + 24, 1.6), (540, F + 30, 2.2), (640, F + 26, 1.7)]
        pts = [(lerp(x, 650 + i * 12, sw), y, s * lerp(1, .7, sw)) for i, (x, y, s) in enumerate(base)]
        if t < .38:
            shadow(st, 220, 110)
            k = seg(t, .03, .2)
            person(st, 'jo', 220, lean=lerp(4, 60, k), curl=.3 * k, hand=(lerp(320, 470, k), lerp(700, F, k)))
            if t > .2:
                st.circle(560, 400, 60, fill=RED); st.line([(536, 376), (584, 424)], WHITE, 12); st.line([(536, 424), (584, 376)], WHITE, 12)
        else:
            shadow(st, 240, 110)
            bx = lerp(330, 560, sw)
            f = person(st, 'jo', 240, knee=.85, lean=38, hand=(bx + 30, F - 60), hand2=(640, F - 10))
            st.poly([(620, F + 40), (800, F + 40), (820, F - 10), (620, F - 10)], (70, 110, 160))
            st.rect(bx, F - 20, bx + 50, F + 40, fill=WOOD_L, r=6)
            st.line([(bx + 25, F - 20), f['hand']], (90, 70, 50), 12)
        shards(st, pts)
        st.tag(560, 240, 'Wrap in paper, then the bin', t - .74, GREEN, 38)
    return stage_frame('cafe', draw, (lerp(1.0, 1.14, seg(t, .3, .7)), 560, 820), 'CARRYING', 3, 3, 'Never pick up broken glass by hand', 'Dustpan and brush. Chipped or cracked cups and plates come out of service.', (t - .3) / .6, (t - .78) / .12)


CARRY = [(title_scene(['CARRYING'], 'Hot drinks · plates · breakages', '20 seconds'), 2.8, []),
         (ca_tray, 5.0, [(.4, 'pop'), (.67, 'ding')]),
         (ca_behind, 5.4, [(.2, 'pop'), (.4, 'pop'), (.75, 'ding')]),
         (ca_glass, 6.2, [(.2, 'buzz'), (.74, 'pop'), (.79, 'ding')]),
         (recap_scene(['Use a tray', 'Say behind', 'Dustpan, not hands', 'Chipped? Remove it']), 3.8, [(.08, 'pop'), (.21, 'pop'), (.34, 'pop'), (.47, 'pop')])]


# ================= 09 customers =================
def scribble_b(st, x, y, t):
    a = seg(t, 0, .3)
    if a <= 0: return
    st.rect(x - 170, y - 80, x + 170, y + 80, fill=WHITE, outline=RED, w=5, r=30)
    st.poly([(x - 60, y + 76), (x - 20, y + 76), (x - 80, y + 120)], RED)
    pts = [(x + math.cos(k / 3) * 115 * (0.5 + 0.5 * math.sin(k * 1.7)), y + math.sin(k / 2.2) * 46) for k in range(int(60 * a) + 2)]
    st.line(pts, RED, 8)


def cu_calm(t, d):
    b = seg(t, .25, .45)
    def draw(st):
        shadow(st, 260, 110)
        person(st, 'cust', 260, lean=12, hand=(440, 520))
        scribble_b(st, 330, 110, t - .02)
        x = lerp(640, 800, b)
        shadow(st, x, 110)
        person(st, 'jo', x, lean=lerp(0, -6, b), face=-1)
        st.bubble(740, 330, 'I’LL GET THE MANAGER', t - .45, INK, 36, tail=(1, 1))
    return stage_frame('cafe', draw, (1.0, 540, 587), 'CUSTOMERS', 1, 3, 'Stay calm. Step back. Get help.', 'Don’t argue. Get Tyler or the person in charge straight away.', (t - .3) / .6, (t - .72) / .12)


def cu_unsafe(t, d):
    w = seg(t, .05, .4)
    def draw(st):
        x = lerp(560, 260, w)
        shadow(st, x, 110)
        f = person(st, 'jo', x, face=-1 if w < 1 else 1, step=(t * 22 if 0 < w < 1 else 0), hand=(x + 140, 480) if w >= 1 else None)
        call000(st, 720, 520, t - .4, 1.0)
        st.tag(400, 180, 'Move away', t - .1, GREEN)
    return stage_frame('cafe', draw, (lerp(1.0, 1.08, seg(t, .4, .8)), 560, 540), 'CUSTOMERS', 2, 3, 'Feel unsafe? Move away. Call 000.', 'Never try to physically remove anyone. Report it in Connecteam afterwards.', (t - .3) / .6)


def cu_cash(t, d):
    m = seg(t, .3, .6)
    def draw(st):
        shadow(st, 850, 110)
        person(st, 'cust2', 850, face=-1, lean=8, hand=(700, 640))
        person(st, 'jo', 260, lean=4, hand=(lerp(420, 640, m), lerp(640, 600, m)))
        st.rect(360, 560, 560, 700, fill=DARK, r=14); st.rect(390, 580, 530, 640, fill=(120, 170, 160), r=6)
        note(st, lerp(470, 680, m), lerp(690, 610, m) - math.sin(m * math.pi) * 60)
        counter(st, 0, 640)
        st.bubble(680, 110, 'HAND IT OVER', t - .05, RED, 40, tail=(1, 1))
        st.tag(330, 240, 'Stay calm', t - .45, GREEN)
    return stage_frame('cafe', draw, (1.0, 540, 587), 'CUSTOMERS', 3, 3, 'Your safety comes before money', 'Don’t resist. Hand it over, stay calm, and call 000 once it’s safe.', (t - .3) / .6, (t - .66) / .12)


CUST = [(title_scene(['DIFFICULT', 'CUSTOMERS'], 'Stay calm · step back · get help', '20 seconds'), 2.8, []),
        (cu_calm, 5.6, [(.45, 'pop'), (.73, 'ding')]),
        (cu_unsafe, 4.6, [(.1, 'pop')]),
        (cu_cash, 5.6, [(.05, 'pop'), (.45, 'pop'), (.67, 'ding')]),
        (recap_scene(['Stay calm', 'Step back', 'Get help', 'Safety over money']), 3.8, [(.08, 'pop'), (.21, 'pop'), (.34, 'pop'), (.47, 'pop')])]


# ================= 10 knives =================
def kn_board(t, d):
    def draw(st):
        k = math.sin(t * 18) * 26 * (1 - seg(t, .7, .8))
        person(st, 'sam', 860, lean=14, face=-1, hand=(640, 610 + k), hand2=(450, 660))
        kbench(st, 100, 1000)
        st.rect(160, 690, 860, 712, fill=(130, 170, 200), r=8)
        st.rect(180, 600, 840, 694, fill=WOOD_L, r=14)
        st.rect(380, 556, 520, 604, fill=(200, 80, 60), r=20)
        knife(st, 640, 600 + k, 180, 1.0)
        st.tag(500, 800, 'Damp cloth under the board', t - .3, GREEN, 38)
    return stage_frame('kitchen', draw, (lerp(1.0, 1.14, seg(t, .1, .5)), 520, 640), 'KNIVES', 1, 4, 'Cut on a board, away from you', 'Damp cloth underneath so it can’t slide. Fingers tucked in.', (t - .3) / .6, (t - .7) / .12)


def kn_fall(t, d):
    f = seg(t, .1, .42); b = seg(t, .08, .28)
    def draw(st):
        kbench(st, 520, 1080)
        kx = lerp(640, 760, f); ky = lerp(680, F + 20, f * f)
        x = lerp(400, 250, b)
        shadow(st, x, 110)
        person(st, 'mia', x, lean=lerp(10, -8, b), look=.6)
        knife(st, kx, ky, lerp(0, 180, f), .9)
        if t < .3:
            st.circle(640, 330, 54, fill=RED); st.line([(618, 308), (662, 352)], WHITE, 11); st.line([(618, 352), (662, 308)], WHITE, 11)
        st.tag(300, 150, 'Step back', t - .3, GREEN, 50)
    return stage_frame('kitchen', draw, (1.0, 540, 587), 'KNIVES', 2, 4, 'Never catch a falling knife', 'Step back and let it fall.', (t - .3) / .6, (t - .55) / .12)


def kn_carry(t, d):
    w = seg(t, .05, .7)
    def draw(st):
        shadow(st, 860, 110)
        person(st, 'jo', 860, face=-1, lean=2)
        x = lerp(60, 460, w)
        shadow(st, x, 110)
        f = person(st, 'sam', x, lean=4, hand=(x + 60, 820), step=(t * 20 if 0 < w < 1 else 0))
        knife(st, f['hand'][0] + 6, f['hand'][1] - 20, 90, 1.0)
        st.bubble(x + 60, 100, 'KNIFE!', t - .2, INK, 56)
        st.tag(x + 170, 960, 'Point down', t - .35, GREEN, 36)
    return stage_frame('kitchen', draw, (1.0, 540, 587), 'KNIVES', 3, 4, 'Carry it pointing down', 'By your side. Say "knife" or "sharp" as you pass people.', (t - .3) / .6, (t - .74) / .12)


def kn_sink(t, d):
    m = seg(t, .4, .65)
    def draw(st):
        st.rect(140, 600, 940, 900, fill=BENCH, r=20)
        st.rect(180, 640, 900, 860, fill=(190, 210, 225), r=14)
        for i in range(16): st.circle(220 + (i * 47) % 660, 660 + (i * 31) % 60, 26, fill=WHITE)
        st.rect(140, 900, 940, F, fill=BENCH_D)
        if m > 0: knife(st, lerp(460, 360, m), lerp(690, 420, m), lerp(20, 0, m), .9)
        else: st.line([(440, 690), (520, 710)], (60, 40, 30), 26)
        if t < .4:
            st.circle(540, 380, 56, fill=RED); st.line([(518, 358), (562, 402)], WHITE, 11); st.line([(518, 402), (562, 358)], WHITE, 11)
        st.tag(540, 300, 'Wash · dry · put away', t - .62, GREEN, 42)
    return stage_frame('kitchen', draw, (lerp(1.1, 1.0, seg(t, .3, .7)), 540, 600), 'KNIVES', 4, 4, 'Never leave knives in the sink', 'Nobody can see them under the water. Wash, dry and put them away straight after.', (t - .3) / .6, (t - .7) / .12)


KNIVES = [(title_scene(['KNIVES'], 'Boards · falling knives · carrying · the sink', '25 seconds'), 2.8, []),
          (kn_board, 5.0, [(.3, 'pop'), (.71, 'ding')]),
          (kn_fall, 4.8, [(.1, 'buzz'), (.3, 'pop'), (.56, 'ding')]),
          (kn_carry, 5.2, [(.2, 'pop'), (.35, 'pop'), (.75, 'ding')]),
          (kn_sink, 5.4, [(.1, 'buzz'), (.62, 'pop'), (.71, 'ding')]),
          (recap_scene(['Board + damp cloth', 'Let it fall', 'Point it down', 'Not in the sink']), 3.8, [(.08, 'pop'), (.21, 'pop'), (.34, 'pop'), (.47, 'pop')])]


# ================= 11 hot oil =================
def stove2(st):
    stove(st, 640, F)


def ho_watch(t, d):
    fd = seg(t, .3, .6)
    def draw(st):
        stove2(st); pan(st, 640, 715, 300)
        for i in range(5):
            st.line([(530 + i * 50, 682 + math.sin(t * 30 + i) * 4), (550 + i * 50, 682 - math.sin(t * 30 + i) * 4)], (230, 190, 80), 6)
        fx = lerp(420, 620, fd); fy = lerp(480, 676, fd)
        shadow(st, 220, 110)
        person(st, 'sam', 220, lean=8, hand=(fx - 20, fy), look=.6)
        st.rect(fx - 30, fy - 20, fx + 30, fy + 20, fill=(220, 180, 120), r=10)
        st.tag(700, 230, 'Dry · gently · away from you', t - .35, GREEN, 36)
    return stage_frame('kitchen', draw, (lerp(1.0, 1.12, seg(t, .2, .6)), 560, 560), 'HOT OIL', 1, 4, 'Never leave hot oil unattended', 'Dry food first. Lower it in gently, away from you.', (t - .3) / .6, (t - .7) / .12)


def ho_water(t, d):
    fl = seg(t, .05, .3)
    def draw(st):
        stove2(st); pan(st, 640, 715, 300)
        flames(st, 640, 676, 280, 220 * fl, t)
        jx = lerp(1000, 860, seg(t, .3, .5))
        st.rect(jx - 60, 360, jx + 60, 520, fill=(150, 196, 230), outline=(90, 140, 190), w=6, r=14)
        st.text(jx, 440, 'WATER', 30, INK, bg=(150, 196, 230))
        no = seg(t, .5, .7)
        if no > 0:
            st.circle(jx, 440, 120 * no, outline=RED, w=20)
            if no > .5: st.line([(jx - 85, 355), (jx + 85, 525)], RED, 20)
    return stage_frame('kitchen', draw, (lerp(1.0, 1.1, seg(t, .1, .5)), 700, 560), 'HOT OIL', 2, 4, 'Never put water on an oil fire', 'It turns into a fireball. Never move the pan either.', (t - .4) / .55, None, False, RED)


def ho_lid(t, d):
    k = seg(t, .1, .3); l = seg(t, .32, .52)
    def draw(st):
        stove2(st); pan(st, 640, 715, 300)
        cx, cy = 640, 865
        st.circle(cx, cy, 40, fill=METAL)
        ang = math.radians(lerp(-60, -180, k)); st.line([(cx, cy), (cx + math.cos(ang) * 34, cy + math.sin(ang) * 34)], INK, 10)
        flames(st, 640, 676, 280, 220 * (1 - seg(t, .45, .65)), t)
        lx = lerp(1080, 640, l)
        shadow(st, 200, 110)
        person(st, 'mia', 200, lean=12, hand=(lerp(560, 480, l), lerp(860, 590, l)) if t < .32 else (lx - 140, 590), look=.6)
        st.d.chord((S * (lx - 160), S * 575, S * (lx + 160), S * 695), 180, 360, fill=METAL)
        st.rect(lx - 20, 555, lx + 20, 585, fill=DARK, r=6)
        st.tag(640, 960, 'Heat off', t - .15, GREEN, 46)
        st.tag(700, 420, 'Lid or fire blanket', t - .45, GREEN, 42)
    return stage_frame('kitchen', draw, (lerp(1.0, 1.08, seg(t, .1, .5)), 600, 620), 'HOT OIL', 3, 4, 'Heat off. Lid or fire blanket on.', 'Don’t move the pan. Fire blanket: kitchen wall above the hand basin.', (t - .3) / .6, (t - .72) / .12)


def ho_out(t, d):
    r = seg(t, .05, .4)
    def draw(st):
        st.rect(700, 700, 1040, F, fill=(80, 76, 74), r=16)
        flames(st, 870, 700, 280, 260, t)
        x = lerp(560, 140, r)
        shadow(st, x, 110)
        person(st, 'sam', x, face=-1, lean=8, step=(t * 24 if 0 < r < 1 else 0))
        st.arrow(560, 300, 300, 300, INK, 12, r)
        st.tag(430, 220, 'Get out', t - .2, INK, 50)
        call000(st, 600, 520, t - .45, .75)
    return stage_frame('kitchen', draw, (1.0, 540, 587), 'HOT OIL', 4, 4, 'Not out straight away? Get out.', 'Everyone to the assembly point, then call 000.', (t - .3) / .6, None, True, RED)


OIL = [(title_scene(['HOT OIL'], 'Pans · pan fires · what to do', '25 seconds'), 2.8, []),
       (ho_watch, 5.2, [(.35, 'pop'), (.71, 'ding')]),
       (ho_water, 5.0, [(.5, 'buzz')]),
       (ho_lid, 5.8, [(.15, 'pop'), (.45, 'pop'), (.73, 'ding')]),
       (ho_out, 4.8, [(.2, 'pop')]),
       (recap_scene(['Never unattended', 'Never water', 'Heat off, lid on', 'Not out? 000']), 3.8, [(.08, 'pop'), (.21, 'pop'), (.34, 'pop'), (.47, 'pop')])]


# ================= 12 food safety =================
def fs_wash(t, d):
    def draw(st):
        st.rect(200, 760, 880, F, fill=BENCH, r=20)
        st.rect(240, 700, 840, 790, fill=(206, 210, 216), r=20)
        st.rect(300, 300, 640, 340, fill=STEEL, r=16); st.rect(600, 300, 640, 440, fill=STEEL, r=12)
        st.rect(608, 440, 632, 640, fill=WATER, r=10)
        rub = math.sin(t * 25) * 30
        st.circle(560 + rub, 640, 80, fill=(210, 160, 125)); st.circle(690 - rub, 650, 80, fill=(196, 146, 112))
        for i in range(12):
            ph = (t * 1.5 + i / 12) % 1
            st.circle(500 + (i * 37) % 260, 600 - ph * 180, 14 + (i % 3) * 6, fill=mix(WALL, WHITE, 1 - ph * .6), outline=mix(WALL, LINE, 1 - ph), w=2)
    return stage_frame('kitchen', draw, (lerp(1.08, 1.0, seg(t, 0, .5)), 560, 560), 'FOOD SAFETY', 1, 4, 'Wash your hands', 'Before you start, after raw food, rubbish, chemicals and breaks.', (t - .3) / .6, (t - .72) / .12)


def fs_temp(t, d):
    a = seg(t, .05, .3); b = seg(t, .25, .5)
    def draw(st):
        st.rect(140, 120, 940, 1000, fill=WHITE, r=30)
        thermo(st, 340, 760, .15, (60, 120, 190), '5°C OR LESS', a)
        thermo(st, 740, 760, .85, RED, '60°C OR MORE', b)
        st.text(340, 200, 'COLD FOOD', 46, (60, 120, 190), a, bg=WHITE); st.text(740, 200, 'HOT FOOD', 46, RED, b, bg=WHITE)
    return stage_frame('kitchen', draw, (1.0, 540, 587), 'FOOD SAFETY', 2, 4, 'Cold 5°C or below. Hot 60°C or above.', 'Out of the fridge or bain-marie? Follow the 2-hour / 4-hour rule.', (t - .3) / .6, (t - .6) / .12)


def fs_label(t, d):
    m = seg(t, .35, .65)
    def draw(st):
        st.rect(100, 760, 980, 790, fill=BENCH, r=6); st.rect(120, 790, 144, F, fill=BENCH_D); st.rect(936, 790, 960, F, fill=BENCH_D)
        tub(st, lerp(780, 270, m), 760 - math.sin(m * math.pi) * 120, 'MON 30')
        tub(st, lerp(270, 520, m), 760, 'TUE 1')
        tub(st, lerp(520, 780, m), 760, 'WED 2')
        st.arrow(620, 460, 320, 460, GREEN, 10, seg(t, .35, .6))
        st.tag(470, 380, 'Oldest first', t - .4, GREEN, 46)
    return stage_frame('kitchen', draw, (lerp(1.0, 1.08, seg(t, .1, .5)), 520, 640), 'FOOD SAFETY', 3, 4, 'Label and date everything', 'Every prepped item gets a label and date. Use the oldest first.', (t - .3) / .6, (t - .7) / .12)


def fs_allergy(t, d):
    def draw(st):
        a = seg(t, .05, .25)
        person(st, 'sam', 860, face=-1, lean=10, hand=(720, 640), hand2=(700, 660))
        kbench(st, 80, 1000)
        if a > 0:
            y = 400 - (1 - a) * 40
            st.rect(180, y - 200, 440, y + 120, fill=WHITE, outline=LINE, w=4, r=8)
            st.rect(180, y - 200, 440, y - 130, fill=RED, r=8)
            st.text(310, y - 165, 'ALLERGY', 44, WHITE, bg=RED)
            st.text(310, y - 70, 'NUTS', 50, INK, bg=WHITE)
            st.text(310, y + 10, 'TABLE 6', 34, MUTED, bg=WHITE)
        b = seg(t, .3, .5)
        if b > 0:
            st.rect(540, 640 - (1 - b) * 30, 840, 700 - (1 - b) * 30, fill=(214, 230, 214), outline=GREEN, w=5, r=12)
            st.circle(720, 640, 30 * b, fill=(120, 150, 200))
            st.tag(690, 560, 'Clean board · gloves', t - .4, GREEN, 36)
        st.tag(540, 880, 'Not sure? Ask the chef', t - .55, INK, 40)
    return stage_frame('kitchen', draw, (lerp(1.0, 1.06, seg(t, .1, .5)), 540, 580), 'FOOD SAFETY', 4, 4, 'Allergy order? Separate prep.', 'Clean board, utensils and gloves. Don’t guess. Severe reaction: call 000.', (t - .3) / .6, (t - .72) / .12)


FOOD = [(title_scene(['FOOD', 'SAFETY'], 'Hands · temperatures · labels · allergens', '25 seconds'), 2.8, []),
        (fs_wash, 4.8, [(.73, 'ding')]),
        (fs_temp, 5.2, [(.61, 'ding')]),
        (fs_label, 5.2, [(.4, 'pop'), (.71, 'ding')]),
        (fs_allergy, 5.6, [(.05, 'pop'), (.4, 'pop'), (.55, 'pop'), (.73, 'ding')]),
        (recap_scene(['Wash hands', '5° cold · 60° hot', 'Label + date', 'Allergy? Ask']), 3.8, [(.08, 'pop'), (.21, 'pop'), (.34, 'pop'), (.47, 'pop')])]

CLIPS = {'07-coffee': COFFEE, '08-carrying': CARRY, '09-customers': CUST, '10-knives': KNIVES, '11-hot-oil': OIL, '12-food-safety': FOOD}

if __name__ == '__main__':
    name = sys.argv[1]
    sys.argv = [sys.argv[0]] + sys.argv[2:]
    sc = CLIPS[name]
    run(name, sc, picks={i: ([.9] if i in (0, len(sc) - 1) else [.95]) for i in range(len(sc))})
