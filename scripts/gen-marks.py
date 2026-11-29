"""Draw the five marks the text faces do not have: arrows and a tick.

Courier Prime, Cutive and Lora carry no arrows, so the folio sets them from
this small font ("Kissa Marks"), drawn to sit beside Courier Prime: the same
600-unit advance, the same 66-unit monoline stroke with round ends, centred
on the height of the Courier Prime hyphen.

Usage: python3 gen-marks.py <output.woff2>
"""

import math
import sys

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

UPM = 1000
ADVANCE = 600
STROKE = 66
AXIS = 284  # centre of the Courier Prime hyphen
ASCENT, DESCENT = 781, -342
OVERLAP_SIMPLE = 0x40

Point = tuple[float, float]


def clockwise(points: list[Point]) -> list[Point]:
    area = sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(points, points[1:] + points[:1]))
    return points if area < 0 else points[::-1]


def capsule(a: Point, b: Point, width: float = STROKE) -> list[Point]:
    """A straight stroke from a to b with round ends."""
    r = width / 2
    ang = math.atan2(b[1] - a[1], b[0] - a[0])
    steps = 10
    pts: list[Point] = []
    for i in range(steps + 1):
        t = ang - math.pi / 2 + math.pi * i / steps
        pts.append((b[0] + r * math.cos(t), b[1] + r * math.sin(t)))
    for i in range(steps + 1):
        t = ang + math.pi / 2 + math.pi * i / steps
        pts.append((a[0] + r * math.cos(t), a[1] + r * math.sin(t)))
    return clockwise(pts)


def arc(centre: Point, radius: float, start: float, end: float, width: float = STROKE) -> list[list[Point]]:
    """A stroked arc (degrees, counter-clockwise), as short overlapping strokes."""
    n = max(2, int(abs(end - start) / 9))
    pts = [
        (
            centre[0] + radius * math.cos(math.radians(start + (end - start) * i / n)),
            centre[1] + radius * math.sin(math.radians(start + (end - start) * i / n)),
        )
        for i in range(n + 1)
    ]
    return [capsule(p, q, width) for p, q in zip(pts, pts[1:])]


def arrow_right() -> list[list[Point]]:
    tip = (522, AXIS)
    return [
        capsule((78, AXIS), tip),
        capsule((372, AXIS + 150), tip),
        capsule((372, AXIS - 150), tip),
    ]


def mirror(contours: list[list[Point]]) -> list[list[Point]]:
    return [clockwise([(ADVANCE - x, y) for x, y in c]) for c in contours]


def arrow_up_right() -> list[list[Point]]:
    tip = (478, AXIS + 178)
    return [
        capsule((122, AXIS - 178), tip),
        capsule((tip[0] - 232, tip[1]), tip),
        capsule((tip[0], tip[1] - 232), tip),
    ]


def arrow_anticlockwise() -> list[list[Point]]:
    # As tall as a capital, so the open ring still reads at small sizes.
    centre = (300, 290)
    radius = 228
    head = 128.0
    gap = 78.0
    tip = (centre[0] + radius * math.cos(math.radians(head)), centre[1] + radius * math.sin(math.radians(head)))
    # Direction of travel at the tip, then two barbs swept back from it.
    travel = math.radians(head + 90)
    barbs = []
    for swing in (-50, 36):
        t = travel + math.pi + math.radians(swing)
        barbs.append(capsule((tip[0] + 178 * math.cos(t), tip[1] + 178 * math.sin(t)), tip))
    return arc(centre, radius, head + gap - 360, head) + barbs


def tick() -> list[list[Point]]:
    knee = (252, AXIS - 168)
    return [capsule((112, AXIS - 20), knee), capsule(knee, (498, AXIS + 226))]


GLYPHS = {
    "arrowleft": (0x2190, mirror(arrow_right())),
    "arrowright": (0x2192, arrow_right()),
    "arrowupright": (0x2197, arrow_up_right()),
    "arrowanticlockwise": (0x21BA, arrow_anticlockwise()),
    "checkmark": (0x2713, tick()),
}


def build(output: str) -> None:
    order = [".notdef", *GLYPHS]
    glyphs = {}
    pen = TTGlyphPen(None)
    glyphs[".notdef"] = pen.glyph()
    for name, (_, contours) in GLYPHS.items():
        pen = TTGlyphPen(None)
        for contour in contours:
            pen.moveTo(contour[0])
            for p in contour[1:]:
                pen.lineTo(p)
            pen.closePath()
        glyph = pen.glyph()
        glyph.flags[0] |= OVERLAP_SIMPLE
        glyphs[name] = glyph

    fb = FontBuilder(UPM, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap({cp: name for name, (cp, _) in GLYPHS.items()})
    fb.setupGlyf(glyphs)
    bearings = {name: round(min(x for c in contours for x, _ in c)) for name, (_, contours) in GLYPHS.items()}
    fb.setupHorizontalMetrics({name: (ADVANCE, bearings.get(name, 0)) for name in order})
    fb.setupHorizontalHeader(ascent=ASCENT, descent=DESCENT)
    fb.setupNameTable({"familyName": "Kissa Marks", "styleName": "Regular"})
    fb.setupOS2(sTypoAscender=ASCENT, sTypoDescender=DESCENT, sTypoLineGap=0, usWinAscent=ASCENT, usWinDescent=-DESCENT)
    fb.setupPost()
    fb.font.flavor = "woff2"
    fb.save(output)


if __name__ == "__main__":
    build(sys.argv[1])
