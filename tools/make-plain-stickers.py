"""
기록하기 기본 스티커 — 민무늬 하트·화살표를 색마다 만든다(assets/stickers/heart-plain-*.png, arrow-plain-*.png).

천 하트(heart-linen-rose.png)와 같은 느낌으로: 천 결 + 가장자리 안쪽 박음질 + 살짝 도톰한 가장자리 + 옅은 그림자.
무늬만 없다. 색을 늘리려면 COLORS에 한 줄 추가하고 js/diary-stickers.js 의 PLAIN_COLORS에도 같은 키를 넣는다.

    python3 tools/make-plain-stickers.py
"""
import math
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'assets', 'stickers')
SS = 2  # 두 배로 그려서 줄인다(가장자리 매끈하게)

# 키: (천 색, 박음질 실 색)
COLORS = {
    'white': ((247, 244, 238), (176, 168, 156)),
    'pink':  ((233, 160, 166), (252, 236, 232)),
    'black': ((46, 44, 47),    (190, 186, 180)),
    'brown': ((139, 94, 60),   (240, 222, 196)),
}


def heart_points(cx, cy, s, n=720):
    pts = []
    for i in range(n):
        t = 2 * math.pi * i / n
        x = 16 * math.sin(t) ** 3
        y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((cx + x * s, cy - y * s))
    return pts


def arrow_points(w, h, pad):
    """오른쪽을 가리키는 굵은 화살표(꼬리는 약간 둥글게 보이도록 나중에 흐림으로 다듬는다)"""
    x0, x1 = pad, w - pad
    cy = h / 2
    shaft = (h - 2 * pad) * 0.19     # 몸통 절반 두께
    head = (h - 2 * pad) * 0.5       # 머리 절반 높이
    hl = (x1 - x0) * 0.36            # 머리 길이
    return [(x0, cy - shaft), (x1 - hl, cy - shaft), (x1 - hl, cy - head), (x1, cy),
            (x1 - hl, cy + head), (x1 - hl, cy + shaft), (x0, cy + shaft)]


def offset_polygon(pts, d):
    """다각형을 안쪽으로 d만큼 — 각 변을 법선 방향으로 옮기고 이웃 변과의 교점을 잇는다"""
    n = len(pts)
    area = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
    sign = 1 if area > 0 else -1
    lines = []
    for i in range(n):
        (ax, ay), (bx, by) = pts[i], pts[(i + 1) % n]
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy) or 1
        nx, ny = -dy / L * sign, dx / L * sign   # 안쪽 법선
        lines.append(((ax + nx * d, ay + ny * d), (dx, dy)))
    out = []
    for i in range(n):
        (p, r), (q, s) = lines[i - 1], lines[i]
        cross = r[0] * s[1] - r[1] * s[0]
        if abs(cross) < 1e-9:
            out.append(q)
            continue
        t = ((q[0] - p[0]) * s[1] - (q[1] - p[1]) * s[0]) / cross
        out.append((p[0] + r[0] * t, p[1] + r[1] * t))
    return out


def dashes(draw, pts, dash, gap, width, color):
    """닫힌 선을 따라 일정한 길이로 끊어 그린다(박음질)"""
    path = pts + [pts[0]]
    acc, on = 0.0, True
    seg = [path[0]]
    for a, b in zip(path, path[1:]):
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        pos = 0.0
        while pos < L:
            left = (dash if on else gap) - acc
            step = min(left, L - pos)
            pos += step
            acc += step
            pt = (a[0] + (b[0] - a[0]) * pos / L, a[1] + (b[1] - a[1]) * pos / L)
            if on:
                seg.append(pt)
            if acc >= (dash if on else gap) - 1e-6:
                if on and len(seg) > 1:
                    draw.line(seg, fill=color, width=width, joint='curve')
                on, acc, seg = not on, 0.0, [pt]
    if on and len(seg) > 1:
        draw.line(seg, fill=color, width=width, joint='curve')


def linen(w, h, base, seed):
    """천 결 — 가로·세로 실 무늬 + 잔 얼룩"""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:h, 0:w]
    weave = 0.5 * np.sin(x * 1.9) * np.sin(y * 1.9) + 0.25 * np.sin(x * 0.95 + y * 0.07) + 0.25 * np.sin(y * 0.95)
    noise = rng.normal(0, 1, (h, w))
    blot = np.array(Image.fromarray((rng.normal(128, 40, (h // 16, w // 16))).clip(0, 255).astype('uint8')).resize((w, h), Image.BICUBIC), dtype=float) / 128 - 1
    dark = sum(base) / 3 < 90
    amp = 9 if dark else 6
    tex = weave * amp + noise * (4 if dark else 3) + blot * (5 if dark else 4)
    img = np.zeros((h, w, 3))
    for c in range(3):
        img[..., c] = base[c] + tex
    return img.clip(0, 255)


def render(shape_pts, stitch, w, h, base, thread, seed):
    """stitch — 숫자면 가장자리에서 그만큼 안쪽, 점 목록이면 그 선 그대로(하트는 가운데 오목한 곳에서 안쪽 선이 꼬여 따로 준다)"""
    W, H = w * SS, h * SS
    big = [(x * SS, y * SS) for x, y in shape_pts]
    mask = Image.new('L', (W, H), 0)
    ImageDraw.Draw(mask).polygon(big, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(SS * 1.6)).point(lambda v: 255 if v > 128 else 0)   # 모서리 살짝 둥글게

    fab = linen(W, H, base, seed)
    # 가장자리 도톰하게 — 안쪽 그늘 + 왼쪽 위 빛
    soft = np.array(mask.filter(ImageFilter.GaussianBlur(SS * 9)), dtype=float) / 255
    m = np.array(mask, dtype=float) / 255
    rim = (m - soft).clip(0, 1)
    shifted = np.array(mask.transform(mask.size, Image.AFFINE, (1, 0, SS * 4, 0, 1, SS * 4)).filter(ImageFilter.GaussianBlur(SS * 5)), dtype=float) / 255
    light = (m - shifted).clip(0, 1)
    fab = fab * (1 - 0.22 * rim[..., None]) + 255 * 0.18 * light[..., None]
    fab = fab.clip(0, 255)

    face = Image.fromarray(fab.astype('uint8'), 'RGB').convert('RGBA')
    st = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    inset = offset_polygon(big, stitch * SS) if isinstance(stitch, (int, float)) else [(x * SS, y * SS) for x, y in stitch]
    dashes(ImageDraw.Draw(st), inset, 9 * SS, 6 * SS, int(2.2 * SS), thread + (235,))
    face = Image.alpha_composite(face, st)
    face.putalpha(mask)

    # 그림자 — 오른쪽 아래로 살짝
    shadow = Image.new('RGBA', (W, H), (40, 30, 25, 0))
    sm = mask.filter(ImageFilter.GaussianBlur(SS * 6)).point(lambda v: int(v * 0.35))
    shadow.putalpha(sm.transform(sm.size, Image.AFFINE, (1, 0, -SS * 4, 0, 1, -SS * 6)))
    out = Image.alpha_composite(shadow, face)
    return out.resize((w, h), Image.LANCZOS)


def main():
    for i, (name, (base, thread)) in enumerate(COLORS.items()):
        heart = heart_points(256, 238, 14.2)
        render(heart, heart_points(256, 236, 12.9), 512, 512, base, thread, 10 + i).save(os.path.join(OUT, f'heart-plain-{name}.png'), optimize=True)
        arrow = arrow_points(560, 320, 24)
        render(arrow, 15, 560, 320, base, thread, 20 + i).save(os.path.join(OUT, f'arrow-plain-{name}.png'), optimize=True)
        print('made', name)


if __name__ == '__main__':
    main()
