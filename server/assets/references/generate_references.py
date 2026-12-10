# 生成 SketchCoach 结构参考图（原创 SVG）
# 运行：python generate_references.py
# 输出：12 张 SVG + references.json
import json
import math
import os

OUT = os.path.dirname(os.path.abspath(__file__))
W, H = 1000, 1250
INK = "#2b2822"
ACCENT = "#c95f3a"
BLUE = "#3f7288"
GREEN = "#4f7d4a"
SOFT = "#ece6d8"
GRAY = "#8e877a"
PAPER = "#faf6ec"
WHITE = "#fffdf8"
LINE = "#d9d1c1"
FONT = "Microsoft YaHei, Noto Sans CJK SC, sans-serif"

MARKERS = "".join(
    f'<marker id="ar-{key}" markerWidth="10" markerHeight="10" refX="8" refY="3" '
    f'orient="auto" markerUnits="strokeWidth"><path d="M0,0 L0,6 L9,3 z" fill="{color}"/></marker>'
    for key, color in {"acc": ACCENT, "blu": BLUE, "grn": GREEN, "ink": INK, "gry": GRAY}.items()
)


def esc(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def txt(x, y, s, size=18, fill=INK, weight=400, anchor="start", spacing=0):
    return (
        f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" fill="{fill}" '
        f'text-anchor="{anchor}" font-family="{FONT}" letter-spacing="{spacing}">{esc(s)}</text>'
    )


def line(x1, y1, x2, y2, w=3, color=INK, dash=None, marker=None):
    d = f' stroke-dasharray="{dash}"' if dash else ""
    m = f' marker-end="url(#ar-{marker})"' if marker else ""
    return (
        f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{color}" '
        f'stroke-width="{w}" stroke-linecap="round"{d}{m}/>'
    )


def poly(pts, fill="none", stroke=INK, w=3, dash=None):
    p = " ".join(f"{x},{y}" for x, y in pts)
    d = f' stroke-dasharray="{dash}"' if dash else ""
    return (
        f'<polygon points="{p}" fill="{fill}" stroke="{stroke}" stroke-width="{w}" '
        f'stroke-linejoin="round"{d}/>'
    )


def rect(x, y, w, h, fill="none", stroke=INK, sw=3, rx=0, dash=None):
    d = f' stroke-dasharray="{dash}"' if dash else ""
    return (
        f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" '
        f'stroke="{stroke}" stroke-width="{sw}"{d}/>'
    )


def circ(cx, cy, r, fill="none", stroke=INK, w=3, dash=None):
    d = f' stroke-dasharray="{dash}"' if dash else ""
    return (
        f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{fill}" stroke="{stroke}" '
        f'stroke-width="{w}"{d}/>'
    )


def ell(cx, cy, rx, ry, fill="none", stroke=INK, w=3, dash=None):
    d = f' stroke-dasharray="{dash}"' if dash else ""
    return (
        f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="{fill}" stroke="{stroke}" '
        f'stroke-width="{w}"{d}/>'
    )


def path(d, fill="none", stroke=INK, w=3, dash=None, marker=None):
    dd = f' stroke-dasharray="{dash}"' if dash else ""
    mm = f' marker-end="url(#ar-{marker})"' if marker else ""
    return (
        f'<path d="{d}" fill="{fill}" stroke="{stroke}" stroke-width="{w}" '
        f'stroke-linecap="round" stroke-linejoin="round"{dd}{mm}/>'
    )


def arrow(x1, y1, x2, y2, color=ACCENT, w=3, dash=None):
    key = {ACCENT: "acc", BLUE: "blu", GREEN: "grn", INK: "ink", GRAY: "gry"}[color]
    return line(x1, y1, x2, y2, w, color, dash, key)


def tag(x, y, s, color=INK, bg=WHITE, size=14):
    w = len(s) * size * 0.98 + 16
    return (
        rect(x, y - size + 2, w, size + 8, fill=bg, stroke=color, sw=1.2, rx=5)
        + txt(x + 8, y - 1, s, size, color, 600)
    )


def taper(p1, p2, w1, w2, fill=SOFT, stroke=INK, sw=3):
    (x1, y1), (x2, y2) = p1, p2
    dx, dy = x2 - x1, y2 - y1
    length = math.hypot(dx, dy) or 1
    nx, ny = -dy / length * 0.5, dx / length * 0.5
    pts = [
        (x1 + nx * w1, y1 + ny * w1),
        (x2 + nx * w2, y2 + ny * w2),
        (x2 - nx * w2, y2 - ny * w2),
        (x1 - nx * w1, y1 - ny * w1),
    ]
    return poly(pts, fill, stroke, sw)


def head(cx, cy, r, fill=SOFT):
    s = ell(cx, cy, r * 0.8, r, fill=fill)
    s += path(f"M {cx - r * 0.55} {cy + r * 0.45} Q {cx} {cy + r * 1.25} {cx + r * 0.55} {cy + r * 0.45}")
    s += line(cx, cy - r, cx, cy + r * 0.9, 1.2, GRAY, "3 5")
    s += line(cx - r * 0.75, cy - r * 0.05, cx + r * 0.75, cy - r * 0.05, 1.2, GRAY, "3 5")
    s += path(
        f"M {cx - r * 0.95} {cy - r * 0.02} Q {cx - r * 1.0} {cy - r * 1.15} {cx} {cy - r * 1.12} "
        f"Q {cx + r * 1.0} {cy - r * 1.15} {cx + r * 0.95} {cy - r * 0.02}"
    )
    s += path(f"M {cx - r * 0.95} {cy - r * 0.02} Q {cx - r * 1.2} {cy + r * 0.45} {cx - r * 0.8} {cy + r * 0.75}", w=2.5)
    s += path(f"M {cx + r * 0.95} {cy - r * 0.02} Q {cx + r * 1.2} {cy + r * 0.4} {cx + r * 0.8} {cy + r * 0.7}", w=2.5)
    return s


def figure(cx, top, u=100, units=6, pose="stand", fill=SOFT):
    r = u * 0.42
    hcy = top + r
    sh_y = top + u * 1.18
    waist_y = top + u * 2.45
    hip_y = top + u * 3.05
    knee_y = top + u * (units - 2.0)
    ankle_y = top + u * (units - 0.08)
    sh = u * 0.62
    hip = u * 0.4
    if pose == "contrapposto":
        hip_x = u * 0.13
        sh_l, sh_r = cx - sh - 4, cx + sh - 4
        hip_l, hip_r = cx - hip + hip_x, cx + hip + hip_x
        knee_l, knee_r = cx - u * 0.24 + hip_x, cx + u * 0.3 + hip_x
        ankle_l, ankle_r = cx - u * 0.18 + hip_x, cx + u * 0.34 + hip_x
        elbow_l, elbow_r = cx - u * 0.82, cx + u * 0.9
        wrist_l, wrist_r = cx - u * 0.86, cx + u * 0.94
    else:
        sh_l, sh_r = cx - sh, cx + sh
        hip_l, hip_r = cx - hip, cx + hip
        knee_l, knee_r = cx - u * 0.25, cx + u * 0.25
        ankle_l, ankle_r = cx - u * 0.22, cx + u * 0.22
        elbow_l, elbow_r = cx - u * 0.86, cx + u * 0.86
        wrist_l, wrist_r = cx - u * 0.9, cx + u * 0.9
    parts = []
    # back arm / leg
    parts.append(taper((sh_r, sh_y), (elbow_r, sh_y + u * 1.1), u * 0.14, u * 0.1, "#e3ddce"))
    parts.append(taper((elbow_r, sh_y + u * 1.1), (wrist_r, sh_y + u * 2.05), u * 0.1, u * 0.07, "#e3ddce"))
    parts.append(taper((hip_r, hip_y), (knee_r, knee_y), u * 0.17, u * 0.12, "#e3ddce"))
    parts.append(taper((knee_r, knee_y), (ankle_r, ankle_y), u * 0.12, u * 0.08, "#e3ddce"))
    # torso + pelvis
    parts.append(poly([(sh_l, sh_y), (sh_r, sh_y), (hip_r, hip_y), (hip_l, hip_y)], fill))
    parts.append(poly([(hip_l, hip_y), (hip_r, hip_y), (hip_r + 6, hip_y + u * 0.42), (hip_l - 6, hip_y + u * 0.42)], fill))
    # front arm / leg
    parts.append(taper((sh_l, sh_y), (elbow_l, sh_y + u * 1.1), u * 0.14, u * 0.1))
    parts.append(taper((elbow_l, sh_y + u * 1.1), (wrist_l, sh_y + u * 2.05), u * 0.1, u * 0.07))
    parts.append(taper((hip_l, hip_y), (knee_l, knee_y), u * 0.17, u * 0.12))
    parts.append(taper((knee_l, knee_y), (ankle_l, ankle_y), u * 0.12, u * 0.08))
    # joints
    for x, y in [(elbow_l, sh_y + u * 1.1), (elbow_r, sh_y + u * 1.1), (knee_l, knee_y), (knee_r, knee_y)]:
        parts.append(circ(x, y, u * 0.055, PAPER, INK, 2))
    # feet
    parts.append(ell(ankle_l, ankle_y + u * 0.02, u * 0.14, u * 0.06, SOFT))
    parts.append(ell(ankle_r, ankle_y + u * 0.02, u * 0.14, u * 0.06, SOFT))
    # neck + head
    parts.append(line(cx - u * 0.12, top + u * 0.92, cx - u * 0.14, sh_y + 4, 2.5))
    parts.append(line(cx + u * 0.12, top + u * 0.92, cx + u * 0.14, sh_y + 4, 2.5))
    parts.append(head(cx, hcy, r))
    return "".join(parts)


def base(code, title, subtitle, body, tips):
    header = (
        rect(0, 0, W, H, fill=PAPER)
        + txt(60, 56, "SKETCHCOACH · STRUCTURE REFERENCE", 13, GRAY, 700, spacing=2)
        + txt(60, 112, title, 38, INK, 700)
        + txt(60, 150, subtitle, 17, "#6f685c")
        + line(60, 174, 940, 174, 1.5, LINE)
        + rect(60, 200, 880, 810, WHITE, LINE, 2, 14)
    )
    footer = rect(60, 1045, 880, 145, "#f1eadb", "#ddd3c1", 2, 14)
    footer += txt(86, 1082, "练习提示", 16, ACCENT, 700)
    for i, tip in enumerate(tips):
        footer += txt(86, 1112 + i * 26, tip, 16, "#4a443a")
    footer += txt(940, 1218, f"SketchCoach · 结构参考 {code}/12 · 原创示意", 12, GRAY, 400, "end")
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">'
        f"<defs>{MARKERS}</defs>{header}{body}{footer}</svg>"
    )


def third_lines():
    s = ""
    for i in (1, 2):
        s += line(60 + 880 * i / 3, 200, 60 + 880 * i / 3, 1010, 1.5, LINE, "8 8")
        s += line(60, 200 + 810 * i / 3, 940, 200 + 810 * i / 3, 1.5, LINE, "8 8")
    return s


def c1():
    b = third_lines()
    b += figure(353, 405, u=82, units=6)
    b += arrow(410, 500, 720, 500, BLUE)
    b += tag(724, 494, "视线方向", BLUE)
    b += path("M 710 706 Q 752 662 800 690 Q 758 726 710 706", SOFT, GREEN, 2.5)
    b += tag(676, 752, "对侧呼应", GREEN)
    b += line(260, 566, 330, 530, 1.5, ACCENT, "4 5")
    b += tag(176, 572, "主体重心", ACCENT)
    b += tag(742, 862, "留白", GRAY)
    b += txt(366, 236, "三分线交点", 13, GRAY)
    return base(
        "01",
        "三分法：主体与留白",
        "把脸或胸腔的重量放在三分线交点，让视线方向留出更大空间。",
        b,
        ["先缩成手机缩略图，看主体重量落在哪一侧。", "对侧留白要么有呼应，要么让视线有去处；不要平均分割。"],
    )


def bust(cx, top, s=1.0, reach=1.7):
    r = 62 * s
    b = head(cx, top + r, r)
    sh_y = top + r * 2.25
    b += line(cx - r * 0.28, top + r * 1.85, cx - r * 0.42, sh_y + 6, 2.5)
    b += line(cx + r * 0.28, top + r * 1.85, cx + r * 0.42, sh_y + 6, 2.5)
    b += poly(
        [
            (cx - r * 1.25, sh_y),
            (cx + r * 1.25, sh_y),
            (cx + r * 1.45, sh_y + r * 2.6),
            (cx - r * 1.45, sh_y + r * 2.6),
        ],
        SOFT,
    )
    for side in (-1, 1):
        sx = cx + side * r * 1.15
        ex = cx + side * r * 1.55
        wx = cx + side * r * reach
        wy = sh_y + r * 2.45
        b += taper((sx, sh_y + 10), (ex, sh_y + r * 1.35), r * 0.32, r * 0.24)
        b += taper((ex, sh_y + r * 1.35), (wx, wy), r * 0.24, r * 0.17)
        b += ell(wx + side * r * 0.05, wy + r * 0.1, r * 0.16, r * 0.2, SOFT)
    return b


def c2():
    b = (
        '<defs><clipPath id="c2l"><rect x="85" y="250" width="380" height="680"/></clipPath>'
        '<clipPath id="c2r"><rect x="535" y="250" width="380" height="680"/></clipPath></defs>'
    )
    # left frame
    b += rect(85, 250, 380, 680, WHITE, LINE, 2, 8)
    b += f'<g clip-path="url(#c2l)">{bust(275, 430, 1.85, 1.55)}</g>'
    b += line(85, 925, 465, 925, 3, ACCENT, "8 6")
    b += line(140, 885, 200, 945, 4, ACCENT)
    b += line(200, 885, 140, 945, 4, ACCENT)
    b += tag(100, 262, "过紧：切到手腕", ACCENT, WHITE, 13)
    # right frame
    b += rect(535, 250, 380, 680, WHITE, LINE, 2, 8)
    b += f'<g clip-path="url(#c2r)">{bust(725, 400, 1.25, 1.55)}</g>'
    b += line(535, 352, 915, 352, 1.5, GREEN, "6 6")
    b += arrow(800, 448, 890, 448, GREEN)
    b += tag(742, 338, "头顶留白", GREEN, WHITE, 13)
    b += tag(760, 470, "视线空间", GREEN, WHITE, 13)
    b += tag(560, 262, "合适：动作完整", GREEN, WHITE, 13)
    b += txt(275, 975, "裁切打断手势", 15, ACCENT, 600, "middle")
    b += txt(725, 975, "留出呼吸空间", 15, GREEN, 600, "middle")
    return base(
        "02",
        "取景与裁切：别切在关节上",
        "头顶留出约 1/8 画幅，视线方向多留一点，避免在手腕、脚踝处切边。",
        b,
        ["比较两版缩略图：哪一版能一眼读出动作方向？", "漫画大特写、出框动作可以有意裁切，但手势和视线要完整。"],
    )


def s1():
    b = ""
    # horizon + vp
    b += line(90, 560, 930, 560, 2, GRAY, "8 6")
    b += txt(96, 548, "地平线", 14, GRAY)
    b += circ(800, 560, 6, ACCENT)
    b += tag(812, 548, "主灭点", ACCENT, WHITE, 13)
    # room
    b += poly([(110, 320), (520, 320), (520, 900), (110, 900)], "none", INK, 3)
    for p in [(110, 320), (520, 320), (520, 900), (110, 900)]:
        b += line(p[0], p[1], 800, 560, 1.5, BLUE, "6 6")
    b += line(110, 900, 800, 560, 1.5, BLUE, "6 6")
    b += line(520, 900, 800, 560, 1.5, BLUE, "6 6")
    # figures
    b += figure(250, 700, u=44, units=6)
    b += figure(650, 690, u=29, units=6)
    b += line(220, 958, 300, 958, 2, GRAY)
    b += line(625, 862, 690, 862, 2, GRAY)
    b += tag(160, 640, "近大", BLUE)
    b += tag(690, 650, "远小", BLUE)
    # wrong vp
    b += line(110, 900, 930, 470, 4, ACCENT, "8 6")
    b += line(880, 460, 930, 490, 4, ACCENT)
    b += line(930, 460, 880, 490, 4, ACCENT)
    b += tag(810, 430, "第二个灭点 ✕", ACCENT, WHITE, 13)
    return base(
        "03",
        "一点透视：同向边只交一个灭点",
        "先画地平线，定一个主灭点，再把地板、墙面、桌沿的同向边对齐过去。",
        b,
        ["同一朝向的平行线共享灭点；不同朝向的家具可以各自有灭点。", "人物脚底落在同一透视地线上，近处大、远处小。"],
    )


def s2():
    b = figure(470, 300, u=94, units=6)
    # overlays
    b += circ(470, 339, 48, "none", BLUE, 2.5, "6 6")
    b += ell(470, 470, 82, 105, "none", BLUE, 2.5, "6 6")
    b += rect(400, 590, 140, 95, "none", BLUE, 2.5, 4, "6 6")
    b += tag(300, 300, "球：头部", BLUE, WHITE, 13)
    b += tag(600, 440, "蛋 / 盒：胸腔", BLUE, WHITE, 13)
    b += tag(590, 640, "盒：骨盆", BLUE, WHITE, 13)
    b += tag(650, 760, "柱：四肢", BLUE, WHITE, 13)
    b += arrow(560, 360, 500, 350, BLUE)
    b += arrow(690, 470, 560, 470, BLUE)
    b += arrow(680, 630, 550, 630, BLUE)
    b += arrow(730, 745, 600, 720, BLUE)
    b += line(355, 405, 420, 420, 1.5, ACCENT, "4 5")
    b += tag(220, 412, "肩线", ACCENT, WHITE, 13)
    b += line(330, 590, 400, 610, 1.5, ACCENT, "4 5")
    b += tag(210, 600, "胯线", ACCENT, WHITE, 13)
    b += tag(680, 900, "先体块，后轮廓", GRAY, WHITE, 13)
    return base(
        "04",
        "球 · 蛋 · 盒 · 柱：体块概括",
        "先用最简单的体积概括头、胸、胯和四肢，再切外轮廓。",
        b,
        ["肩线、腰线、胯线要能说明前后和扭转，不要只是三条水平线。", "Q 版、平面剪影可以省略转折线，按画风自身判断。"],
    )


def p1():
    b = ""
    b += figure(290, 300, u=100, units=6)
    b += figure(700, 450, u=100, units=4.5)
    # ruler
    for i in range(7):
        y = 300 + i * 100
        b += line(120, y, 200, y, 1.5, GRAY, "4 5" if i else None)
    for i in range(6):
        b += txt(105, 306 + i * 100 + 100, str(6 - i), 13, GRAY, 700, "middle")
    # bracket
    b += line(850, 450, 850, 900, 3, ACCENT)
    b += line(838, 450, 862, 450, 3, ACCENT)
    b += line(838, 900, 862, 900, 3, ACCENT)
    b += tag(720, 940, "画中约 4.5 头", ACCENT, WHITE, 13)
    b += tag(210, 260, "设定 6 头身", GREEN, WHITE, 13)
    b += tag(620, 410, "4.5 头身", ACCENT, WHITE, 13)
    b += line(470, 760, 620, 760, 2, ACCENT, "6 6")
    b += tag(430, 806, "腿短 / 躯干压扁", ACCENT, WHITE, 13)
    return base(
        "05",
        "头身比：用同一把头长量全身",
        "以头顶到下巴为一头长，先标头顶、下巴、脚底，再分肩、腰、胯、膝。",
        b,
        ["同角色、同视角的设定才是比较基准；Q 版按自身设定判断。", "强俯仰、腿部被裁切或头顶被遮挡时，跳过头身比判定。"],
    )


def p2():
    b = figure(480, 300, u=95, units=6, pose="contrapposto")
    b += path(
        "M 480 345 C 525 430, 440 520, 480 610 C 512 700, 450 800, 438 872",
        "none",
        ACCENT,
        4,
        "8 7",
    )
    b += line(502, 398, 438, 872, 2.5, BLUE, "7 6")
    b += ell(438, 878, 62, 14, "none", BLUE, 2.5, "5 5")
    b += tag(520, 360, "动态线", ACCENT, WHITE, 13)
    b += tag(590, 520, "重心垂线", BLUE, WHITE, 13)
    b += tag(320, 900, "支撑脚", BLUE, WHITE, 13)
    b += arrow(560, 690, 740, 860, ACCENT)
    b += tag(690, 900, "重心越出支撑 ✕", ACCENT, WHITE, 13)
    return base(
        "06",
        "动态线与重心：先定支撑脚",
        "从头经胸、胯到支撑脚画一条动态线，再挂体块；重心垂线要落在支撑范围内。",
        b,
        ["奔跑、起跳、失衡瞬间允许重心越出支撑区，不按站姿判错。", "脚被裁切或倚靠点被遮住时，跳过支撑判定。"],
    )


def l1():
    b = ""
    # segmented top
    pts = [(120 + i * 152, 380 + (0 if i in (0, 5) else 22)) for i in range(6)]
    for i in range(5):
        b += line(pts[i][0], pts[i][1], pts[i + 1][0] - 12, pts[i + 1][1] - 4, 4, ACCENT)
        b += circ(pts[i + 1][0], pts[i + 1][1], 5, ACCENT)
    b += tag(120, 320, "反复接笔：接头多、线发抖", ACCENT, WHITE, 14)
    # continuous bottom
    b += path("M 120 650 Q 500 470 880 610", "none", GREEN, 5)
    b += tag(120, 590, "一次拖完：肩带动", GREEN, WHITE, 14)
    # arm path
    b += circ(190, 780, 12, SOFT)
    b += line(190, 780, 155, 890, 3)
    b += circ(155, 890, 10, SOFT)
    b += line(155, 890, 210, 975, 3)
    b += circ(210, 975, 8, SOFT)
    b += path("M 250 780 Q 300 900 250 975", "none", BLUE, 2.5, "6 6", "blu")
    b += tag(250, 760, "肩 → 肘 → 腕", BLUE, WHITE, 13)
    b += tag(250, 940, "停笔处顺切线接", GRAY, WHITE, 13)
    return base(
        "07",
        "长线：肩带动，一次拖完",
        "长弧用肩或肘带动手臂一次画完；必须接笔时，在停笔处的切线方向接下一笔。",
        b,
        ["草稿搜索线、铅笔颗粒、刻意断线属于风格，不按抖动判错。", "低清缩放产生的锯齿不算线条证据。"],
    )


def l2():
    b = ""
    # sleeve
    b += poly([(230, 280), (560, 280), (620, 640), (180, 640)], WHITE, INK, 7)
    b += path("M 260 320 Q 340 430 310 620", "none", INK, 2)
    b += path("M 390 300 Q 430 450 420 630", "none", INK, 2)
    b += path("M 500 300 Q 530 440 540 620", "none", INK, 2)
    b += line(180, 640, 620, 640, 7, INK)
    b += tag(640, 320, "外轮廓：粗一档", ACCENT, WHITE, 13)
    b += arrow(700, 340, 610, 380, ACCENT)
    b += tag(640, 470, "内褶：细一档", BLUE, WHITE, 13)
    b += arrow(700, 480, 560, 500, BLUE)
    # skirt
    b += poly([(250, 700), (570, 700), (700, 940), (130, 940)], WHITE, INK, 7)
    b += path("M 300 720 Q 350 830 310 930", "none", INK, 2)
    b += path("M 430 720 Q 450 840 440 935", "none", INK, 2)
    b += path("M 530 720 Q 580 830 590 930", "none", INK, 2)
    b += tag(120, 980, "遮挡处断开", GREEN, WHITE, 13)
    # wrong inset
    b += line(760, 760, 900, 760, 5, INK)
    b += line(760, 790, 900, 790, 5, INK)
    b += line(800, 735, 860, 815, 4, ACCENT)
    b += line(860, 735, 800, 815, 4, ACCENT)
    b += tag(760, 720, "内外同粗 ✕", ACCENT, WHITE, 13)
    return base(
        "08",
        "外粗内细：线宽层次",
        "外轮廓和遮挡交界用粗线，内部褶线细一档；缩到手机大小还能先看到外形。",
        b,
        ["统一细线的动画清稿、等线宽极简漫画可以保留一致线宽。", "低分辨率预览无法分辨相邻笔画宽度时，跳过判定。"],
    )


def m1():
    b = ""
    # light
    b += arrow(170, 250, 300, 340, ACCENT, 4)
    b += tag(120, 230, "主光源", ACCENT)
    # head
    b += head(420, 430, 130, "#f7f1e5")
    # shadow side
    b += path("M 420 300 Q 550 310 545 460 Q 540 560 420 560 Z", "#cfc6b5", "none", 0)
    b += path("M 420 300 Q 500 320 500 430 Q 500 540 420 560", "none", ACCENT, 4)
    # cast shadow under chin
    b += path("M 330 560 Q 420 610 510 555 Q 470 640 330 560 Z", "#b9b0a0", "none", 0)
    # neck
    b += poly([(360, 545), (480, 545), (500, 700), (340, 700)], "#f0e9db", INK, 3)
    # arm
    b += taper((650, 620), (810, 860), 60, 42, "#f0e9db")
    b += path("M 700 670 Q 760 760 780 850", "none", ACCENT, 3)
    b += tag(300, 620, "投影", ACCENT, WHITE, 13)
    b += tag(520, 470, "明暗交界", ACCENT, WHITE, 13)
    b += arrow(620, 480, 500, 450, ACCENT)
    b += tag(250, 380, "受光面", GREEN, WHITE, 13)
    b += tag(760, 900, "反光", BLUE, WHITE, 13)
    return base(
        "09",
        "明暗交界：跟着体块转",
        "先定光源，再画交界线；交界线沿体块转折走，不是沿外轮廓勾一圈。",
        b,
        ["平涂、纯线稿、无阴影画法可以省略明暗交界。", "瞳孔填黑、发丝较深，单独不足以证明画面进入光影塑造。"],
    )


def m2():
    b = ""
    b += circ(330, 590, 180, "#ded6c6")
    b += path("M 330 410 A 180 180 0 0 1 470 700 Q 380 660 330 590 Q 280 660 190 700 A 180 180 0 0 1 330 410 Z", "#b7ae9d", "none", 0)
    b += path("M 330 410 A 180 180 0 0 1 470 700 Q 400 640 330 590 Q 260 640 190 700 A 180 180 0 0 1 330 410 Z", "#8f8779", "none", 0)
    b += ell(390, 690, 80, 38, "#d9d1c1", "none", 0)
    b += tag(240, 360, "受光面", GREEN, WHITE, 13)
    b += tag(440, 520, "中间调", GRAY, WHITE, 13)
    b += tag(180, 640, "核心阴影", ACCENT, WHITE, 13)
    b += tag(360, 745, "反光", BLUE, WHITE, 13)
    # swatches
    for i, fill in enumerate(["#f3eee2", "#b7ae9d", "#6f685c"]):
        b += rect(650, 350 + i * 120, 90, 90, fill, INK, 2, 6)
        b += txt(760, 405 + i * 120, ["亮", "中", "暗"][i], 18, GRAY, 700)
    # wrong inset
    b += circ(760, 820, 70, "#ded6c6")
    b += path("M 760 750 A 70 70 0 0 1 830 850 Q 790 800 760 820 Q 730 800 690 850 A 70 70 0 0 1 760 750 Z", "#f3eee2", "none", 0)
    b += line(720, 770, 800, 870, 4, ACCENT)
    b += line(800, 770, 720, 870, 4, ACCENT)
    b += tag(665, 930, "反光过亮 ✕", ACCENT, WHITE, 13)
    return base(
        "10",
        "三档灰阶：反光不能亮过受光",
        "把画面压成亮、中、暗三档；反光属于背光侧，永远暗于直接受光面。",
        b,
        ["玻璃、金属、发光材质、边缘光可以有很亮的背光边缘。", "赛璐璐两档明暗已能区分体积时，不因色阶少而判错。"],
    )


def q1():
    b = ""
    # left correct
    b += rect(85, 250, 390, 680, WHITE, LINE, 2, 8)
    b += rect(220, 340, 170, 300, "none", INK, 3, 4)
    b += line(220, 340, 220, 640, 3)
    b += line(390, 340, 390, 640, 3)
    b += line(220, 640, 220, 820, 3)
    b += line(390, 640, 390, 820, 3)
    b += taper((120, 560), (420, 500), 54, 44)
    b += line(220, 500, 300, 500, 6, INK)  # near contour
    b += line(300, 500, 390, 500, 3, GREEN)  # breaks
    b += tag(95, 265, "正确：后景线断开", GREEN, WHITE, 13)
    # right wrong
    b += rect(535, 250, 390, 680, WHITE, LINE, 2, 8)
    b += rect(670, 340, 170, 300, "none", INK, 3, 4)
    b += line(670, 340, 670, 640, 3)
    b += line(840, 340, 840, 640, 3)
    b += taper((570, 560), (870, 500), 54, 44)
    b += line(640, 500, 870, 500, 3, ACCENT, "8 6")
    b += tag(545, 265, "错误：线穿过前景", ACCENT, WHITE, 13)
    b += txt(280, 975, "前景粗、后景细", 15, GREEN, 600, "middle")
    b += txt(730, 975, "后景线继续穿过", 15, ACCENT, 600, "middle")
    return base(
        "11",
        "前后遮挡：后景线要断开",
        "前景线粗实、背景线细淡；被挡住的后景线在交接处断开，留一点空隙。",
        b,
        ["透视辅助线、透明材质、叙事性重影允许线穿过前景。", "等线宽画风只要遮挡清楚，也能表达纵深。"],
    )


def q2():
    b = ""
    # hair
    b += rect(85, 250, 260, 680, WHITE, LINE, 2, 8)
    b += head(215, 400, 62, "#f4eee2")
    for i in range(5):
        b += path(f"M {175 + i * 20} 450 Q {160 + i * 22} 580 {200 + i * 18} 760", "none", INK, 2.5)
    b += tag(105, 270, "头发：顺发束", BLUE, WHITE, 13)
    b += arrow(150, 700, 220, 620, BLUE)
    # cloth
    b += rect(375, 250, 260, 680, WHITE, LINE, 2, 8)
    b += path("M 410 320 Q 520 300 590 340 Q 560 560 600 840 Q 500 870 410 830 Q 450 560 410 320 Z", "#f1eadb", INK, 3)
    for i in range(4):
        b += path(f"M {430 + i * 40} 360 Q {450 + i * 35} 560 {430 + i * 42} 820", "none", INK, 2)
    b += tag(395, 270, "布料：顺受力", GREEN, WHITE, 13)
    b += arrow(460, 760, 520, 650, GREEN)
    # metal
    b += rect(665, 250, 260, 680, WHITE, LINE, 2, 8)
    b += poly([(710, 350), (860, 330), (880, 780), (730, 800)], "#e6dfd0", INK, 3)
    b += path("M 740 370 L 830 355 L 845 690 L 755 705 Z", "#fffdf8", "none", 0)
    b += line(760, 390, 820, 380, 4, INK)
    b += tag(685, 270, "金属：硬边高光", ACCENT, WHITE, 13)
    b += arrow(720, 860, 790, 760, ACCENT)
    return base(
        "12",
        "材质：发束、衣褶、金属",
        "头发顺发束生长，布料顺支撑和牵拉，金属留硬边高光；不要用同一种排线画所有材质。",
        b,
        ["极简漫画、统一排线、平涂设计可以用轮廓和色块区分材质。", "发束分组和衣褶受力已经清楚时，不因笔刷相同判错。"],
    )


CARDS = [
    ("c1-three-points.svg", "01", "三分法：主体与留白", "构图", ["主体重心偏移"], ["C1-subject-balance"], ["构图", "三分法", "全身"], "全身 / 构图", "初级", "把主体放在三分线交点，视线方向留出更大空间。", c1),
    ("c2-framing.svg", "02", "取景与裁切：别切在关节上", "构图", ["留白与裁切不当"], ["C2-framing"], ["构图", "取景", "留白"], "半身 / 构图", "初级", "头顶留白、视线留空间，避免切在关节上。", c2),
    ("s1-perspective.svg", "03", "一点透视：同向边只交一个灭点", "结构透视", ["透视消失点不统一"], ["S1-vanishing-points"], ["透视", "一点透视", "灭点"], "场景 / 透视", "中级", "同一朝向的平行线共享一个灭点，人物脚底落在同一地线。", s1),
    ("s2-blocks.svg", "04", "球·蛋·盒·柱：体块概括", "结构透视", ["体块结构不明确"], ["S2-volume-turn"], ["体块", "结构", "体积"], "全身 / 体块", "中级", "先球、蛋、盒、柱，再切轮廓；肩腰胯要有转折面。", s2),
    ("p1-head-units.svg", "05", "头身比：用同一把头长量全身", "比例动态", ["人体比例失调"], ["P1-head-body-ratio"], ["人体比例", "头身比"], "全身 / 比例", "初级", "用同一头长标头顶、下巴、肩、腰、胯、膝。", p1),
    ("p2-action-line.svg", "06", "动态线与重心：先定支撑脚", "比例动态", ["动态线不连贯"], ["P2-gesture-support"], ["动态线", "站姿", "重心"], "全身 / 站姿", "中级", "先画头—胯—支撑脚的动态线，再挂体块。", p2),
    ("l1-stroke.svg", "07", "长线：肩带动，一次拖完", "线条", ["线条抖动 / 断续"], ["L1-stroke-continuity"], ["线条", "长线练习", "接头"], "手部 / 运笔", "初级", "长弧一次拖完；接笔在切线方向接。", l1),
    ("l2-line-weight.svg", "08", "外粗内细：线宽层次", "线条", ["粗细层次单一"], ["L2-line-weight"], ["线条", "粗细", "外轮廓"], "衣褶 / 轮廓", "初级", "外轮廓粗一档，内部褶线细一档。", l2),
    ("m1-terminator.svg", "09", "明暗交界：跟着体块转", "明暗", ["明暗交界缺失"], ["M1-light-shadow-boundary"], ["明暗", "交界线", "投影"], "头颈 / 手臂", "中级", "先定光源，再画沿体块转折的交界线。", m1),
    ("m2-value-steps.svg", "10", "三档灰阶：反光不能亮过受光", "明暗", ["光影层次混乱"], ["M2-value-order"], ["明暗", "色阶", "反光"], "球体 / 材质", "中级", "压成亮中暗三档，反光永远暗于受光面。", m2),
    ("q1-overlap.svg", "11", "前后遮挡：后景线要断开", "空间质感", ["前后层次弱"], ["Q1-depth-overlap"], ["空间", "遮挡", "前后关系"], "人物 / 道具", "中级", "前景粗实、后景细淡，遮挡处后景线断开。", q1),
    ("q2-material.svg", "12", "材质：发束、衣褶、金属", "空间质感", ["材质表现单一"], ["Q2-material-cues"], ["材质", "头发", "布料"], "头发 / 衣物 / 金属", "进阶", "头发顺发束，布料顺受力，金属留硬边高光。", q2),
]

catalog = []
for file, code, title, dimension, problems, kb_ids, tags, part, difficulty, tip, fn in CARDS:
    svg = fn()
    with open(os.path.join(OUT, file), "w", encoding="utf-8") as f:
        f.write(svg)
    catalog.append(
        {
            "id": "ref-" + code,
            "file": file,
            "title": title,
            "dimension": dimension,
            "problem_types": problems,
            "kb_ids": kb_ids,
            "tags": tags,
            "part": part,
            "difficulty": difficulty,
            "tip": tip,
        }
    )

with open(os.path.join(OUT, "references.json"), "w", encoding="utf-8") as f:
    json.dump(catalog, f, ensure_ascii=False, indent=2)
print("generated", len(catalog), "references in", OUT)
