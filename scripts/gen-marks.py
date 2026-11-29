"""Draw the marks the text face does not have: two arrows and a tick.

FF Magda Clean Mono carries → and ← but no ↗, ↺ or ✓, so the folio sets
those from this small font ("Kissa Marks"), drawn to sit beside Magda: the
same 550-unit advance, the same 70-unit monoline stroke with round ends, on
the axis of Magda's own arrows, with the same vertical metrics. → and ← are
drawn too, as a fallback; the text face comes first and sets its own.

Usage: python3 gen-marks.py <output.woff2>
"""

import math
import sys

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

UPM = 1000
ADVANCE = 550
STROKE = 70
AXIS = 281  # axis of the Magda arrows; its hyphen sits four units higher
ASCENT, DESCENT = 815, -185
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
    tip = (512, AXIS)
    return [
        capsule((34, AXIS), tip),
        capsule((296, AXIS + 192), tip),
        capsule((296, AXIS - 192), tip),
    ]


def mirror(contours: list[list[Point]]) -> list[list[Point]]:
    return [clockwise([(ADVANCE - x, y) for x, y in c]) for c in contours]


def arrow_up_right() -> list[list[Point]]:
    # Magda's → turned an eighth of a circle: the barbs lie along the cell.
    tip = (453, AXIS + 176)
    return [
        capsule((97, AXIS - 180), tip),
        capsule((tip[0] - 250, tip[1]), tip),
        capsule((tip[0], tip[1] - 250), tip),
    ]


def arrow_anticlockwise() -> list[list[Point]]:
    # As tall as a capital, so the open ring still reads at small sizes.
    centre = (275, 296)
    radius = 216
    head = 128.0
    gap = 78.0
    tip = (centre[0] + radius * math.cos(math.radians(head)), centre[1] + radius * math.sin(math.radians(head)))
    # Direction of travel at the tip, then two barbs swept back from it.
    travel = math.radians(head + 90)
    barbs = []
    for swing in (-50, 36):
        t = travel + math.pi + math.radians(swing)
        barbs.append(capsule((tip[0] + 176 * math.cos(t), tip[1] + 176 * math.sin(t)), tip))
    return arc(centre, radius, head + gap - 360, head) + barbs


def tick() -> list[list[Point]]:
    knee = (228, AXIS - 172)
    return [capsule((92, AXIS - 22), knee), capsule(knee, (462, AXIS + 232))]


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
    fb.setupOS2(sTypoAscender=ASCENT, sTypoDescender=DESCENT, sTypoLineGap=0, usWinAscent=872, usWinDescent=242)
    fb.setupPost()
    fb.font.flavor = "woff2"
    fb.save(output)


if __name__ == "__main__":
    build(sys.argv[1])
