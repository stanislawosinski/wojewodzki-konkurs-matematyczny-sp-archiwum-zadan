#!/usr/bin/env python3
"""Measure a figure SVG: vertices, the labels next to them, lengths and angles.

Used by the exact-figure pass (data/figexact/README.md): judges measure what a figure *shows*
before comparing it with what the data *imply*, and check their exact redraws the same way.

    python3 dev/scripts/figmeasure.py fig.svg                       # vertex table, labels attached
    python3 dev/scripts/figmeasure.py fig.svg --angle A B C         # angle ABC (at B), degrees
    python3 dev/scripts/figmeasure.py fig.svg --len A B --len B C   # lengths in SVG units
    python3 dev/scripts/figmeasure.py fig.svg --angle 10,20 B C     # a point may be "x,y"

Vertices come from line/polyline/polygon/rect corners, circle/ellipse centres and the
absolute or relative M/L/H/V/Z segments of paths (curves contribute only their end points).
Each <text> label is attached to the nearest vertex within --radius units.
"""
import argparse
import math
import re
import xml.etree.ElementTree as ET

NUM = r"-?\d*\.?\d+(?:e-?\d+)?"


def strip(tag):
    return tag.rsplit("}", 1)[-1]


def path_points(d):
    pts, x, y, sx, sy = [], 0.0, 0.0, 0.0, 0.0
    for cmd, args in re.findall(r"([MLHVZCSQTAmlhvzcsqta])([^MLHVZCSQTAmlhvzcsqta]*)", d):
        v = [float(n) for n in re.findall(NUM, args)]
        rel = cmd.islower()
        c = cmd.upper()
        if c == "Z":
            x, y = sx, sy
            continue
        step = {"M": 2, "L": 2, "T": 2, "H": 1, "V": 1, "C": 6, "S": 4, "Q": 4, "A": 7}[c]
        for i in range(0, len(v) - step + 1, step):
            a = v[i:i + step]
            if c == "H":
                x = x + a[0] if rel else a[0]
            elif c == "V":
                y = y + a[0] if rel else a[0]
            else:
                nx, ny = a[-2], a[-1]
                x, y = (x + nx, y + ny) if rel else (nx, ny)
            if c == "M" and i == 0:
                sx, sy = x, y
            pts.append((x, y))
    return pts


def vertices(root):
    pts = []
    for el in root.iter():
        t, g = strip(el.tag), el.get
        f = lambda k: float(g(k) or 0)
        if t == "line":
            pts += [(f("x1"), f("y1")), (f("x2"), f("y2"))]
        elif t in ("polyline", "polygon"):
            v = [float(n) for n in re.findall(NUM, g("points") or "")]
            pts += list(zip(v[::2], v[1::2]))
        elif t == "path":
            pts += path_points(g("d") or "")
        elif t in ("circle", "ellipse"):
            pts.append((f("cx"), f("cy")))
        elif t == "rect" and g("x") is not None:
            x, y, w, h = f("x"), f("y"), f("width"), f("height")
            pts += [(x, y), (x + w, y), (x, y + h), (x + w, y + h)]
    uniq = []
    for p in pts:
        if all(math.dist(p, q) > 1.5 for q in uniq):
            uniq.append(p)
    return uniq


def labels(root):
    out = []
    for el in root.iter():
        if strip(el.tag) == "text":
            s = "".join(el.itertext()).strip()
            if s:
                out.append((s, float(el.get("x") or 0), float(el.get("y") or 0)))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("svg")
    ap.add_argument("--angle", nargs=3, action="append", default=[], metavar=("P", "VERTEX", "R"))
    ap.add_argument("--len", nargs=2, action="append", default=[], metavar=("P", "Q"))
    ap.add_argument("--radius", type=float, default=40, help="max label-to-vertex distance (default 40)")
    a = ap.parse_args()

    root = ET.parse(a.svg).getroot()
    vs = vertices(root)
    named = {}
    for s, lx, ly in labels(root):
        # a label's baseline sits below its glyph centre; aim at the visual centre
        c = (lx, ly - 8)
        best = min(vs, key=lambda p: math.dist(p, c), default=None)
        if best and math.dist(best, c) <= a.radius and len(s) <= 3:
            named.setdefault(s, best)

    def pt(s):
        if s in named:
            return named[s]
        if re.fullmatch(rf"{NUM},{NUM}", s):
            x, y = s.split(",")
            return float(x), float(y)
        raise SystemExit(f"unknown point {s!r}; labelled: {sorted(named)}")

    if not a.angle and not a.len:
        print(f"{len(vs)} vertices; labelled:")
        for s, p in sorted(named.items()):
            print(f"  {s:4s} ({p[0]:.1f}, {p[1]:.1f})")
        print("unlabelled:", " ".join(f"({x:.0f},{y:.0f})" for x, y in vs if (x, y) not in named.values()))
    for p, q in a.len:
        print(f"|{p}{q}| = {math.dist(pt(p), pt(q)):.1f}")
    for p, v, r in a.angle:
        P, V, R = pt(p), pt(v), pt(r)
        a1 = math.atan2(P[1] - V[1], P[0] - V[0])
        a2 = math.atan2(R[1] - V[1], R[0] - V[0])
        d = abs(math.degrees(a1 - a2)) % 360
        print(f"∠{p}{v}{r} = {min(d, 360 - d):.1f}°")


if __name__ == "__main__":
    main()
