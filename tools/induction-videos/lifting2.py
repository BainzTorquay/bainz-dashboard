"""Lifting safely, version 2 (illustrated)."""
import math, sys
import lib2
from lib2 import *


def stage_frame(kind, draw, cam, label, step, title, sub, t, badge_at=None, ok=True, col=INK, total=5):
    st = Stage(backdrop(kind))
    draw(st)
    o = Overlay()
    chrome(o, step, total, label)
    caption(o, title, sub, t, col)
    img = compose(st.im, cam, o)
    o2 = Overlay(); o2.im = img; o2.d = ImageDraw.Draw(img)
    if badge_at is not None: badge(o2, ok, badge_at)
    return img


def s_wrong(t, d):
    k = seg(t, .08, .45)
    def draw(st):
        shadow(st, 300, 110); shadow(st, 600, 140)
        crate(st, 600, FLOOR)
        person(st, 'mia', 300, knee=.03, lean=lerp(2, 80, k), curl=k, hand=(lerp(400, 560, k), lerp(820, 880, k)), hand2=(lerp(380, 530, k), lerp(820, 885, k)), glow=mix(WALL, RED, seg(t, .3, .5)))
        st.tag(300, 300, 'Back takes the load', t - .5, RED)
    z = lerp(1, 1.22, seg(t, .3, .7))
    return stage_frame('cafe', draw, (z, 420, 640), 'LIFTING', 1, "Don't bend from your back", 'Straight legs and a rounded back put all the weight on your spine.', (t - .4) / .6, (t - .55) / .15, False, RED)


def s_right(t, d):
    down = seg(t, .05, .32); up = seg(t, .48, .78)
    knee = lerp(0, 1, down) * (1 - up)
    lean = lerp(2, 22, down) * (1 - up) + 4 * up
    def draw(st):
        shadow(st, 330, 110)
        if t < .48:
            shadow(st, 620, 140); crate(st, 620, FLOOR)
            person(st, 'sam', 330, knee=knee, lean=lean, hand=(lerp(430, 520, down), lerp(820, 885, down)), hand2=(lerp(410, 505, down), lerp(820, 890, down)), glow=mix(WALL, GREEN, seg(t, .25, .4)))
        else:
            hy = lerp(885, 690, up); cx = lerp(620, 520, up)
            f = person(st, 'sam', 330, knee=knee, lean=lean, hand=(cx - 95, hy + 10), hand2=(cx - 110, hy + 14), glow=GREEN)
            crate(st, cx, hy + 80)
        st.tag(700, 360, 'Bend your knees', t - .25, GREEN)
        st.tag(700, 450, 'Keep it close', t - .62, GREEN)
    z = lerp(1, 1.18, seg(t, .1, .35)) * (1 - up) + 1.0 * up if t < .48 else lerp(1.18, 1.0, up)
    return stage_frame('cafe', draw, (z, 480, 760), 'LIFTING', 2, 'Bend your knees. Keep it close.', "Back straight, load against your body. Don't twist: turn with your feet.", (t - .3) / .6, (t - .8) / .12, True, GREEN)


def s_split(t, d):
    m = seg(t, .25, .62)
    def draw(st):
        shadow(st, 360, 150); shadow(st, 760, 150 * m)
        crate(st, 360, FLOOR); crate(st, 360, FLOOR - 160)
        lift = math.sin(m * math.pi) * 90
        x = lerp(360, 760, m)
        crate(st, x, lerp(FLOOR - 320, FLOOR, m) - lift); crate(st, x, lerp(FLOOR - 480, FLOOR - 160, m) - lift)
        person(st, 'jo', 150, lean=2, look=.3)
        if t < .25: st.tag(360, 300, 'Full stack: too heavy', t - .04, RED)
        st.tag(360, 700, '2 at a time', t - .62, GREEN); st.tag(760, 700, '2 at a time', t - .66, GREEN)
    return stage_frame('cafe', draw, (lerp(1.1, 1.0, seg(t, 0, .6)), 520, 700), 'LIFTING', 3, 'Split heavy loads', 'Never lift a full stack of milk crates. Two trips beat one injury.', (t - .45) / .55, (t - .74) / .12, True)


def s_dish(t, d):
    slide = seg(t, .05, .28)
    n = 8
    prog = clamp((t - .32) / .46) * n
    moved = min(n, int(prog))
    def draw(st):
        # dishwasher
        shadow(st, 330, 210)
        st.rect(130, 520, 530, FLOOR, fill=(206, 206, 210), r=16)
        st.rect(150, 540, 510, 600, fill=(170, 170, 176), r=8)
        st.circle(470, 570, 14, fill=(90, 200, 120))
        st.rect(160, 620, 500, FLOOR - 20, fill=(70, 70, 76), r=10)
        tx = lerp(170, 470, slide); ty = 900
        st.rect(500, ty + 14, tx + 330, ty + 24, fill=STEEL)
        st.rect(tx, ty, tx + 320, ty + 18, fill=(150, 150, 156), r=6)
        for i in range(n - moved):
            px = tx + 28 + i * 38
            st.rect(px - 10, ty - 120, px + 10, ty, fill=WHITE, outline=(196, 196, 200), w=3, r=9)
        # person behind the bench, facing left, hand on the moving plate
        hand = (tx + 28 + (n - moved - 1) * 38, ty - 80)
        if moved < n and prog > 0:
            kk = prog - moved
            hand = (lerp(tx + 28 + (n - moved - 1) * 38, 720 + moved * 26, ease(kk)), lerp(ty - 70, 640, ease(kk)) - math.sin(kk * math.pi) * 90)
        elif moved >= n: hand = (900, 700)
        person(st, 'mia', 930, lean=10, face=-1, hand=hand, hand2=(860, 720))
        if moved < n and prog > 0:
            st.rect(hand[0] - 10, hand[1] - 60, hand[0] + 10, hand[1] + 60, fill=WHITE, outline=(196, 196, 200), w=3, r=9)
        # bench in front
        st.rect(640, 700, 1040, 730, fill=WOOD_L, r=6); st.rect(660, 730, 690, FLOOR, fill=WOOD_D); st.rect(990, 730, 1020, FLOOR, fill=WOOD_D)
        for i in range(moved):
            px = 720 + i * 26
            st.rect(px - 10, 580, px + 10, 700, fill=WHITE, outline=(196, 196, 200), w=3, r=9)
        st.tag(330, 450, 'Slide the tray out', t - .08, INK)
        st.tag(820, 470, 'A few plates at a time', t - .4, GREEN, 36)
    return stage_frame('kitchen', draw, (lerp(1.0, 1.1, seg(t, .1, .4)), 560, 700), 'LIFTING', 4, 'Never lift a full dishwasher tray', 'Open the dishwasher, slide the tray out and unload the plates a few at a time.', (t - .25) / .6, (t - .84) / .1, True)


def s_help(t, d):
    k = seg(t, .12, .5)
    def draw(st):
        shadow(st, 300, 110); shadow(st, 760, 110); shadow(st, 530, 120 * (1 - k * .6))
        y = lerp(FLOOR - 75, 720, k)
        person(st, 'sam', 300, knee=lerp(.8, 0, k), lean=lerp(18, 3, k), hand=(440, y), hand2=(425, y + 6))
        person(st, 'mia', 760, knee=lerp(.8, 0, k), lean=lerp(18, 3, k), face=-1, hand=(620, y), hand2=(635, y + 6))
        st.rect(420, y - 75, 640, y + 75, fill=(196, 150, 100), r=10)
        st.rect(420, y - 8, 640, y + 8, fill=(170, 125, 80))
        st.text(530, y + 45, '20 KG', 34, (120, 80, 50), bg=(196, 150, 100))
    return stage_frame('cafe', draw, (lerp(1.08, 1.0, k), 530, 700), 'LIFTING', 5, 'Heavy or awkward? Ask for help.', 'Oil drums and flour bags are up to 20 kg. Two people, one lift.', (t - .3) / .55, (t - .62) / .14, True)


SCENES = [(title_scene(['LIFTING', 'SAFELY'], 'Milk crates · oil drums · flour bags · dishwasher trays', '30 seconds'), 2.8),
          (s_wrong, 5.0), (s_right, 7.0), (s_split, 5.0), (s_dish, 7.6), (s_help, 4.6),
          (recap_scene(['Bend your knees', 'Keep it close', 'Split the load', 'Ask for help']), 3.8)]
EVENTS = [(1, .5, 'pop'), (1, .56, 'buzz'), (2, .25, 'pop'), (2, .62, 'pop'), (2, .81, 'ding'), (3, .04, 'pop'), (3, .62, 'pop'), (3, .75, 'ding'),
          (4, .08, 'pop'), (4, .4, 'pop'), (4, .85, 'ding'), (5, .63, 'ding'),
          (6, .08, 'pop'), (6, .21, 'pop'), (6, .34, 'pop'), (6, .47, 'pop')]

if __name__ == '__main__':
    build('01-lifting', SCENES, EVENTS, picks={0: [.9], 1: [.3, .95], 2: [.35, .95], 3: [.45], 4: [.6], 5: [.95], 6: [.95]})
