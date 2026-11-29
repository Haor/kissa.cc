"""Give a source font the family, style and weight the folio's @font-face rules expect.

The supplied FF Magda Clean Mono files carry scrambled family names, and both
of them declare weight 400, so the bold one would not be told from the regular
one. This writes a copy with a plain name table and matching OS/2 and head
flags; the copyright notice of the source is kept.

Usage: python3 normalize-font.py <source.ttf> <output.ttf> <family> <style> <weight>
"""

import sys

from fontTools.ttLib import TTFont

BOLD, REGULAR = 1 << 5, 1 << 6


def normalize(source: str, output: str, family: str, style: str, weight: int) -> None:
    # Keep the source's own timestamp, so the same source gives the same file on every build.
    font = TTFont(source, recalcTimestamp=False)
    bold = weight >= 600

    os2 = font["OS/2"]
    os2.usWeightClass = weight
    os2.fsSelection = (os2.fsSelection & ~(BOLD | REGULAR | 1)) | (BOLD if bold else REGULAR)
    font["head"].macStyle = 1 if bold else 0

    name = font["name"]
    notice = name.getDebugName(0)
    name.names = []
    full = family if style == "Regular" else f"{family} {style}"
    postscript = f"{family}-{style}".replace(" ", "")
    records = {1: family, 2: style, 3: f"{postscript};kissa.cc", 4: full, 6: postscript}
    if notice:
        records[0] = notice
    for name_id, value in sorted(records.items()):
        name.setName(value, name_id, 3, 1, 0x409)

    font.save(output)


if __name__ == "__main__":
    normalize(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], int(sys.argv[5]))
