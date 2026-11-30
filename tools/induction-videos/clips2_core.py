"""Version 2 clips 02-06 (everyone). Usage: python3 clips2_core.py <name> frames|video"""
import math, sys
import lib2
from lib2 import *
from clips_core import wet_sign, shoe, sandal, canvas_shoe, box, bottle, cloud, phone, glove, goggles, glass, pill, pan, no_sign, WATER, YELLOW

F = FLOOR


def puddle(st, x, r, a=1.0):
    if r <= 2: return
    st.ellipse(x, F + 40, r, r * .2, mix(WOOD, WATER, a))
    st.ellipse(x + r * .7, F + 46, r * .45, r * .12, mix(WOOD, WATER, a))


def card(st, x0, y0, x1, y1):
    st.rect(x0 + 8, y0 + 10, x1 + 8, y1 + 10, fill=mix(WALL, SHADOW, .35), r=30)
    st.rect(x0, y0, x1, y1, fill=WHITE, r=30)


# ================= 02 slips =================
def sl_spill(t, d):
    mop = seg(t, .22, .6)
    def draw(st):
        puddle(st, 600, 200 * (1 - mop) + .1)
        sw = math.sin(t * 36) * 70 * (1 - mop) if .22 < t < .62 else 0
        hand = (500 + sw * .4, 720)
        shadow(st, 330, 110)
        person(st, 'sam', 330, lean=14, hand=hand, hand2=(hand[0] - 30, hand[1] + 70))
        mx = 600 + sw
        st.line([hand, (mx, F + 30)], (150, 110, 70), 14)
        st.rect(mx - 70, F + 22, mx + 70, F + 46, fill=(214, 214, 222), r=10)
        a = seg(t, .55, .7)
        if a > 0: shadow(st, 860, 90); wet_sign(st, 860, F + 30, 1.0, a)
        if t < .3: st.tag(600, 860, 'Spill', t - .04, RED)
        st.tag(860, 640, 'Sign out', t - .68, GREEN)
    return stage_frame('cafe', draw, (lerp(1.12, 1.0, seg(t, 0, .5)), 600, 800), 'SLIPS', 1, 3, 'Spill? Clean it straight away', 'Then put out the wet floor sign until it is dry.', (t - .3) / .6, (t - .76) / .12)


def sl_shoes(t, d):
    a = seg(t, .05, .25); b = seg(t, .3, .5)
    def draw(st):
        card(st, 120, 160, 960, 980)
        if a > 0: shoe(st, 540, 520 + (1 - a) * 30, 1.5)
        st.tag(540, 620, 'Non-slip · enclosed', t - .18, GREEN, 44)
        if b > 0:
            sandal(st, 330, 850 + (1 - b) * 30, .85); canvas_shoe(st, 760, 850 + (1 - b) * 30, .85)
            st.text(330, 920, 'SANDALS · THONGS', 34, MUTED, b, bg=WHITE); st.text(760, 920, 'CANVAS · OPEN-TOE', 34, MUTED, b, bg=WHITE)
        for x, tt in ((330, .48), (760, .52)):
            k = seg(t, tt, tt + .1)
            if k > 0:
                st.circle(x, 690, 46 * k, fill=RED)
                if k > .6: st.line([(x - 16, 674), (x + 16, 706)], WHITE, 9); st.line([(x - 16, 706), (x + 16, 674)], WHITE, 9)
    return stage_frame('cafe', draw, (lerp(1.06, 1.0, seg(t, 0, .6)), 540, 580), 'SLIPS', 2, 3, 'Non-slip, enclosed shoes. Every shift.', 'No sandals, thongs, open-toe or canvas shoes. Wrong shoes, no shift.', (t - .35) / .55, (t - .25) / .12)


def sl_walk(t, d):
    m = seg(t, .25, .55); w = seg(t, .55, .92)
    def draw(st):
        st.rect(800, 520, 1040, 540, fill=WOOD_D); st.rect(800, 760, 1040, 780, fill=WOOD_D)
        st.rect(810, 520, 826, F, fill=WOOD_D); st.rect(1014, 520, 1030, F, fill=WOOD_D)
        shadow(st, lerp(320, 920, m), 80 * (1 - m)); shadow(st, lerp(520, 920, m), 70 * (1 - m))
        box(st, lerp(320, 920, m), lerp(F + 10, 760, m))
        box(st, lerp(520, 920, m), lerp(F + 10, 520, m), 140, 110, (170, 125, 80))
        if m < .99:
            c = mix(WOOD, (40, 40, 40), 1 - m)
            st.line([(80, F + 30), (260, F + 10), (420, F + 34), (620, F + 12), (760, F + 30)], c, 8)
        if t < .25: st.tag(420, 820, 'Trip hazard', t - .04, RED)
        x = lerp(-120, 520, w)
        shadow(st, x, 100)
        person(st, 'jo', x, step=(t * 22 if 0 < w < 1 else 0), lean=4)
    return stage_frame('cafe', draw, (1.0, 540, 587), 'SLIPS', 3, 3, 'Keep walkways clear', 'Boxes, cords and bags off the floor. The cool room too.', (t - .3) / .6, (t - .86) / .1)


SLIPS = [(title_scene(['SLIPS', '& TRIPS'], 'Spills · walkways · shoes', '25 seconds'), 2.8, []),
         (sl_spill, 6.0, [(.04, 'pop'), (.68, 'pop'), (.77, 'ding')]),
         (sl_shoes, 5.6, [(.18, 'pop'), (.26, 'ding'), (.48, 'buzz')]),
         (sl_walk, 5.6, [(.04, 'pop'), (.87, 'ding')]),
         (recap_scene(['Clean spills now', 'Sign out', 'Non-slip shoes', 'Clear walkways']), 3.8, [(.08, 'pop'), (.21, 'pop'), (.34, 'pop'), (.47, 'pop')])]


# ================= 03 burns =================
def steam_puffs(st, x, y, t, n=4, h=220, spread=50):
    for i in range(n):
        ph = (t * 2 + i / n) % 1
        a = math.sin(ph * math.pi)
        st.circle(x + (i - n / 2) * spread * .5 + math.sin(ph * 6) * 18, y - ph * h, 22 + ph * 32, fill=mix(WALL, (228, 226, 226), a))


def bu_cloth(t, d):
    w = seg(t, .08, .5)
    def draw(st):
        x = lerp(220, 400, w)
        shadow(st, x, 110)
        person(st, 'sam', x, lean=6, hand=(x + 150, 690), hand2=(x + 130, 700), step=(t * 20 if 0 < w < 1 else 0))
        px = x + 260
        pan(st, px, 720, 240)
        st.rect(px + 110, 676, px + 170, 712, fill=WHITE, outline=LINE, w=3, r=8)
        steam_puffs(st, px, 650, t)
        st.tag(px + 140, 780, 'Dry cloth', t - .22, GREEN, 38)
        st.bubble(x + 40, 120, 'HOT!', t - .35, RED, 56)
    return stage_frame('kitchen', draw, (lerp(1.0, 1.1, seg(t, .3, .8)), 560, 620), 'BURNS', 1, 3, 'Dry cloth or gloves. Say "hot".', 'A wet cloth lets the heat straight through. Warn people when you carry anything hot.', (t - .3) / .6, (t - .72) / .12)


def bu_steam(t, d):
    o = seg(t, .1, .35)
    def draw(st):
        shadow(st, 680, 250)
        st.rect(440, 560, 920, F, fill=(206, 206, 210), r=18)
        st.rect(470, 600, 890, 940, fill=(64, 58, 56), r=10)
        if o < .98: st.rect(470, 600 + 340 * o, 890, 940, fill=(186, 186, 190), r=10)
        if o > .3: steam_puffs(st, 680, 620, t, n=6, h=300, spread=90)
        lean = lerp(2, -14, seg(t, .35, .55))
        shadow(st, 250, 110)
        person(st, 'mia', 250, lean=lean, hand=(420, 900), face=1)
        st.arrow(420, 320, 200, 320, GREEN, 12, seg(t, .45, .6))
        st.tag(310, 240, 'Face away', t - .5, GREEN)
    return stage_frame('kitchen', draw, (lerp(1.0, 1.08, seg(t, .2, .6)), 520, 560), 'BURNS', 2, 3, 'Open doors and lids away from your face', 'Steam from the dishwasher, ovens and pots burns.', (t - .3) / .6, (t - .72) / .12)


def bu_cool(t, d):
    def draw(st):
        st.rect(120, 840, 960, 1000, fill=(206, 206, 210), r=16)
        st.rect(300, 330, 640, 370, fill=STEEL, r=16); st.rect(600, 330, 640, 470, fill=STEEL, r=12)
        flow = seg(t, .05, .2)
        if flow > 0: st.rect(608, 470, 632, 470 + 300 * flow, fill=WATER, r=10)
        st.line([(160, 730), (600, 690)], (210, 160, 125), 72)
        st.circle(640, 685, 52, fill=(210, 160, 125))
        st.circle(600, 690, 26, fill=mix((210, 160, 125), RED, .45))
        k = seg(t, .25, .85); cx, cy, r = 830, 380, 120
        st.circle(cx, cy, r + 14, fill=WHITE)
        st.circle(cx, cy, r, outline=LINE, w=20)
        if k > 0: st.d.arc((S * (cx - r), S * (cy - r), S * (cx + r), S * (cy + r)), -90, -90 + 360 * k, fill=GREEN, width=int(20 * S))
        st.text(cx, cy - 10, '%02d' % int(round(20 * k)), 84, INK, bg=WHITE); st.text(cx, cy + 52, 'MIN', 30, MUTED, bg=WHITE)
    return stage_frame('kitchen', draw, (lerp(1.12, 1.0, seg(t, 0, .4)), 540, 560), 'BURNS', 3, 3, 'Cool a burn for 20 minutes', 'Under cool running water. Then tell the person in charge and report it.', (t - .3) / .6, (t - .86) / .1)


BURNS = [(title_scene(['BURNS'], 'Hot water · steam · pans · the dishwasher', '25 seconds'), 2.8, []),
         (bu_cloth, 5.6, [(.22, 'pop'), (.36, 'pop'), (.73, 'ding')]),
         (bu_steam, 5.4, [(.5, 'pop'), (.73, 'ding')]),
         (bu_cool, 6.2, [(.87, 'ding')]),
         (recap_scene(['Dry cloth', 'Say hot', 'Steam: face away', '20 min cool water']), 3.8, [(.08, 'pop'), (.21, 'pop'), (.34, 'pop'), (.47, 'pop')])]


# ================= 04 chemicals =================
ACID = (232, 232, 236); DET = (230, 236, 222)


def ch_mix(t, d):
    p = seg(t, .1, .35); g = seg(t, .35, .6)
    def draw(st):
        shadow(st, 540, 130); shadow(st, 250, 100); shadow(st, 830, 100)
        st.poly([(420, 860), (660, 860), (630, F + 10), (450, F + 10)], (90, 120, 160))
        bottle(st, 250, F + 10, 'ACID\nDESCALER', ACID, s=.8, labcol=(255, 225, 225))
        bottle(st, 830, F + 10, 'DISHWASHER\nDETERGENT', DET, s=.8, labcol=(225, 240, 225))
        if p > 0:
            pts = lambda x0, x1: [(lerp(x0, x1, u), 730 - math.sin(u * math.pi) * 140 + u * 120) for u in [i / 20 * p for i in range(21)]]
            st.line(pts(300, 500), RED, 12); st.line(pts(780, 580), RED, 12)
        cloud(st, 540, 640, 190 * g, (196, 214, 90), g)
        if g > .5: st.text(540, 640, 'TOXIC GAS', 50, INK, (g - .5) * 2, bg=(196, 214, 90))
    return stage_frame('cafe', draw, (lerp(1.0, 1.12, seg(t, .3, .7)), 540, 640), 'CHEMICALS', 1, 4, 'Never mix chemicals', 'The acid descalers + the chlorine dishwasher detergent = toxic chlorine gas.', (t - .4) / .55, (t - .58) / .12, False, RED)


def ch_ppe(t, d):
    def draw(st):
        shadow(st, 360, 110); shadow(st, 820, 100)
        f = person(st, 'mia', 360, lean=8, hand=(500, 720), hand2=(480, 740))
        bottle(st, 820, F + 10, 'READ\nTHE LABEL', (240, 240, 240), s=.95)
        a = seg(t, .2, .4); b = seg(t, .35, .55)
        if a > 0:
            st.circle(f['hand'][0], f['hand'][1], 30 * a, fill=YELLOW); st.circle(480, 740, 28 * a, fill=mix(YELLOW, (0, 0, 0), .15))
            st.tag(560, 860, 'Gloves', t - .3, GREEN, 38)
        if b > 0:
            hx, hy = f['head']
            st.rect(hx + 4, hy - 30, hx + 70, hy + 6, fill=mix(WALL, (170, 210, 230), b), outline=mix(WALL, DARK, b), w=6, r=14)
            st.line([(hx - 56, hy - 18), (hx + 6, hy - 14)], mix(WALL, DARK, b), 8)
            st.tag(hx + 40, hy - 120, 'Goggles', t - .45, GREEN, 38)
        st.arrow(760, 520, 620, 420, INK, 10, seg(t, .06, .2))
    return stage_frame('cafe', draw, (lerp(1.0, 1.1, seg(t, .2, .6)), 520, 560), 'CHEMICALS', 2, 4, 'Gloves and eye protection', 'Read the label first and wear what it says, every time.', (t - .3) / .6, (t - .65) / .12)


def spray2(st, x, y, a, k=1.5):
    st.rect(x - 70 * k, y - 260 * k, x + 70 * k, y, fill=(250, 250, 250), outline=LINE, w=4, r=20 * k)
    st.rect(x - 40 * k, y - 330 * k, x + 40 * k, y - 260 * k, fill=(90, 90, 100), r=8 * k)
    st.rect(x - 120 * k, y - 330 * k, x + 40 * k, y - 300 * k, fill=(90, 90, 100), r=8 * k)
    if a > 0:
        yy = y - 200 * k - (1 - a) * 80
        st.rect(x - 60 * k, yy, x + 60 * k, yy + 110 * k, fill=mix(WALL, (255, 240, 200), a), outline=mix(WALL, INK, a), w=4, r=8)
        st.text(x, yy + 38 * k, 'SPRAY', 30, INK, a, bg=(255, 240, 200)); st.text(x, yy + 78 * k, '& WIPE', 30, INK, a, bg=(255, 240, 200))


def ch_label(t, d):
    def draw(st):
        st.rect(380, 760, 1080, 790, fill=WOOD_L, r=6); st.rect(400, 790, 420, F, fill=WOOD_D); st.rect(1040, 790, 1060, F, fill=WOOD_D)
        a = seg(t, .3, .45)
        spray2(st, 720, 760, a)
        shadow(st, 220, 110)
        person(st, 'jo', 220, lean=6, hand=(lerp(330, 620, a), lerp(700, 540, a)) if t < .5 else (330, 700), look=.4)
        if t < .3: st.tag(720, 230, 'What is this?', t - .05, RED)
    return stage_frame('cafe', draw, (lerp(1.0, 1.08, seg(t, .2, .6)), 600, 600), 'CHEMICALS', 3, 4, 'Label every bottle', 'Never use an unlabelled bottle. Keep chemicals away from food, acids on their own shelf.', (t - .25) / .6, (t - .5) / .12)


def ch_sds(t, d):
    def draw(st):
        shadow(st, 330, 110)
        person(st, 'sam', 330, lean=8, hand=(560, 520), hand2=(540, 540), look=.6)
        phone(st, 640, 470, ['FILES', 'SAFETY DATA', 'SHEETS (SDS)'], t - .05, 1.1)
    return stage_frame('cafe', draw, (lerp(1.0, 1.14, seg(t, .1, .5)), 560, 520), 'CHEMICALS', 4, 4, 'Safety Data Sheets: Connecteam > Files', 'First aid, spills and safe use for every chemical we have.', (t - .25) / .6, (t - .45) / .12)


CHEM = [(title_scene(['CHEMICALS'], 'Read the label · never mix · gloves on', '25 seconds'), 2.8, []),
        (ch_mix, 6.2, [(.58, 'buzz')]),
        (ch_ppe, 5.2, [(.3, 'pop'), (.45, 'pop'), (.66, 'ding')]),
        (ch_label, 5.0, [(.05, 'pop'), (.5, 'ding')]),
        (ch_sds, 4.6, [(.46, 'ding')]),
        (recap_scene(['Never mix', 'Read the label', 'Gloves + goggles', 'Label every bottle']), 3.8, [(.08, 'pop'), (.21, 'pop'), (.34, 'pop'), (.47, 'pop')])]


# ================= 05 speak up =================
def sp_hazard(t, d):
    def draw(st):
        st.rect(500, 760, 1080, 790, fill=WOOD_L, r=6); st.rect(520, 790, 540, F, fill=WOOD_D)
        st.rect(700, 560, 960, 760, fill=(200, 196, 190), r=20); st.rect(730, 590, 930, 640, fill=(150, 146, 142), r=8)
        st.line([(700, 740), (600, 800), (580, F + 20)], (40, 40, 40), 10)
        if math.sin(t * 50) > 0 and t < .5:
            for ang in range(0, 360, 60):
                r = math.radians(ang); st.line([(600, 800), (600 + math.cos(r) * 40, 800 + math.sin(r) * 40)], YELLOW, 6)
        tg = seg(t, .4, .55)
        if tg > 0:
            st.rect(760, 470 - (1 - tg) * 40, 940, 540 - (1 - tg) * 40, fill=mix(WALL, (255, 225, 120), tg), outline=mix(WALL, INK, tg), w=3, r=8)
            st.text(850, 505 - (1 - tg) * 40, 'DO NOT USE', 28, INK, tg, bg=(255, 225, 120))
        shadow(st, 250, 110)
        person(st, 'jo', 250, lean=4, hand=(440, 520))
        st.bubble(330, 110, 'BROKEN CORD!', t - .15, INK, 46)
    return stage_frame('cafe', draw, (lerp(1.0, 1.1, seg(t, .3, .7)), 620, 600), 'SPEAK UP', 1, 4, 'See it? Tag it and report it', 'Broken equipment, damaged cords, spills, blocked exits. Tell the person in charge.', (t - .3) / .6, (t - .66) / .12)


def sp_injury(t, d):
    def draw(st):
        shadow(st, 270, 110)
        f = person(st, 'sam', 270, lean=6, hand=(450, 560), hand2=(420, 600), look=.6)
        st.circle(f['hand'][0], f['hand'][1], 30, fill=WHITE)
        phone(st, 700, 560, ['INCIDENT FORM', 'WHAT HAPPENED', 'WHEN · WHERE'], t - .2, 1.05)
        s = seg(t, .5, .62)
        if s > 0:
            st.rect(860, 200, 1040, 360, fill=mix(WALL, WHITE, s), outline=mix(WALL, RED, s), w=6, r=16)
            st.rect(860, 200, 1040, 250, fill=mix(WALL, RED, s), r=16)
            st.text(950, 226, 'TODAY', 30, WHITE, s, bg=RED); st.text(950, 310, 'SAME DAY', 34, INK, s, bg=WHITE)
    return stage_frame('cafe', draw, (lerp(1.0, 1.06, seg(t, .1, .6)), 560, 560), 'SPEAK UP', 2, 4, 'Hurt? Tell us the same day.', 'Tell Tyler or the person in charge, then fill in the Connecteam incident form.', (t - .2) / .6, (t - .72) / .12)


def sp_near(t, d):
    x = lerp(800, 640, seg(t, .1, .35)); wob = math.sin(t * 34) * 7 * (seg(t, .3, .4) - seg(t, .45, .55))
    def draw(st):
        st.rect(520, 620, 1080, 645, fill=WOOD_D); st.rect(1040, 645, 1060, F, fill=WOOD_D)
        crate(st, x + wob, 620)
        jump = seg(t, .3, .4) - seg(t, .5, .65)
        shadow(st, 300, 110)
        person(st, 'mia', 300, lean=lerp(2, -12, jump), look=-.3)
        st.tag(560, 200, 'Phew!', t - .45, MUTED, 56)
        st.tag(560, 300, 'Report it anyway', t - .6, GREEN)
    return stage_frame('cafe', draw, (1.0, 540, 587), 'SPEAK UP', 3, 4, 'Near misses count too', 'Nobody got hurt this time? Report it anyway so it doesn’t happen next time.', (t - .45) / .5, (t - .72) / .12)


def sp_ask(t, d):
    r = seg(t, .1, .3)
    def draw(st):
        shadow(st, 300, 110); shadow(st, 780, 110)
        person(st, 'jo', 300, lean=2, hand=(lerp(380, 470, r), lerp(800, 170, r)))
        person(st, 'sam', 780, lean=2, face=-1)
        st.bubble(380, 80, 'IS THIS SAFE?', t - .25, INK, 44)
        st.bubble(760, 120, 'GOOD CALL', t - .45, GREEN, 42, tail=(1, 1))
    return stage_frame('cafe', draw, (1.0, 540, 587), 'SPEAK UP', 4, 4, 'Unsure? Stop and ask.', 'You will never get in trouble for raising a safety concern.', (t - .3) / .6, (t - .66) / .12)


SPEAK = [(title_scene(['SPEAK UP'], 'Hazards · injuries · near misses', '25 seconds'), 2.8, []),
         (sp_hazard, 5.6, [(.15, 'pop'), (.42, 'pop'), (.67, 'ding')]),
         (sp_injury, 5.4, [(.5, 'pop'), (.73, 'ding')]),
         (sp_near, 5.0, [(.45, 'pop'), (.6, 'pop'), (.73, 'ding')]),
         (sp_ask, 4.8, [(.25, 'pop'), (.45, 'pop'), (.67, 'ding')]),
         (recap_scene(['Tag it, report it', 'Same day', 'Near misses too', 'Stop and ask']), 3.8, [(.08, 'pop'), (.21, 'pop'), (.34, 'pop'), (.47, 'pop')])]


# ================= 06 respect =================
def scribble_b(st, x, y, t):
    a = seg(t, 0, .3)
    if a <= 0: return
    st.rect(x - 170, y - 80, x + 170, y + 80, fill=WHITE, outline=RED, w=5, r=30)
    st.poly([(x - 60, y + 76), (x - 20, y + 76), (x - 80, y + 120)], RED)
    pts = [(x + math.cos(k / 3) * 115 * (0.5 + 0.5 * math.sin(k * 1.7)), y + math.sin(k / 2.2) * 46) for k in range(int(60 * a) + 2)]
    st.line(pts, RED, 8)


def re_bully(t, d):
    def draw(st):
        shadow(st, 300, 110); shadow(st, 780, 110)
        person(st, 'cust', 300, lean=12, hand=(480, 520))
        person(st, 'jo', 780, lean=-6, face=-1, look=.4)
        scribble_b(st, 420, 130, t - .03)
        no_sign(st, 420, 130, 140, (t - .35) / .5)
    return stage_frame('cafe', draw, (1.0, 540, 587), 'RESPECT', 1, 3, 'No bullying or harassment', 'From staff or customers. Tell Tyler, Linda or Dan. It is handled privately.', (t - .3) / .6, (t - .72) / .12)


def re_fit(t, d):
    a = seg(t, .05, .25)
    def draw(st):
        st.rect(120, 760, 960, 790, fill=WOOD_L, r=6); st.rect(140, 790, 160, F, fill=WOOD_D); st.rect(920, 790, 940, F, fill=WOOD_D)
        if a > 0: glass(st, 340, 760); pill(st, 740, 700)
        for x, tt in ((340, .25), (740, .32)):
            k = seg(t, tt, tt + .12)
            if k > 0:
                st.circle(x, 300, 56 * k, fill=RED)
                if k > .6: st.line([(x - 20, 280), (x + 20, 320)], WHITE, 11); st.line([(x - 20, 320), (x + 20, 280)], WHITE, 11)
    return stage_frame('cafe', draw, (lerp(1.1, 1.0, seg(t, 0, .5)), 540, 560), 'RESPECT', 2, 3, 'Come to work fit to work', 'No alcohol or drugs. On medication that could affect you? Tell the person in charge.', (t - .3) / .6)


def re_unwell(t, d):
    w = seg(t, .3, .55)
    def draw(st):
        shadow(st, 300, 110)
        person(st, 'mia', 300, lean=18, look=.8)
        st.bubble(360, 100, 'NOT FEELING OK', t - .1, INK, 42)
        x = lerp(1180, 760, w)
        shadow(st, x, 110)
        person(st, 'sam', x, face=-1, step=(t * 22 if 0 < w < 1 else 0))
        st.bubble(720, 330, 'THANKS FOR TELLING ME', t - .55, GREEN, 32, tail=(1, 1))
    return stage_frame('cafe', draw, (1.0, 540, 587), 'RESPECT', 3, 3, 'Unwell, tired or stressed? Tell us.', 'If it affects your work, tell the person in charge.', (t - .3) / .6, (t - .74) / .12)


RESPECT = [(title_scene(['RESPECT'], 'Bullying · harassment · fit for work', '20 seconds'), 2.8, []),
           (re_bully, 5.6, [(.35, 'buzz'), (.73, 'ding')]),
           (re_fit, 5.0, [(.25, 'buzz')]),
           (re_unwell, 5.4, [(.1, 'pop'), (.55, 'pop'), (.75, 'ding')]),
           (recap_scene(['Respect everyone', 'Fit for work', 'Tell us early']), 3.4, [(.08, 'pop'), (.21, 'pop'), (.34, 'pop')])]

CLIPS = {'02-slips': SLIPS, '03-burns': BURNS, '04-chemicals': CHEM, '05-speak-up': SPEAK, '06-respect': RESPECT}

if __name__ == '__main__':
    name = sys.argv[1]
    sys.argv = [sys.argv[0]] + sys.argv[2:]
    sc = CLIPS[name]
    run(name, sc, picks={i: ([.9] if i in (0, len(sc) - 1) else [.95]) for i in range(len(sc))})
