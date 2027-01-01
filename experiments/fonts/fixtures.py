"""Rebuild the checked WOFF2 inputs with FontTools 4.61.1 and Brotli 1.2.0."""

from pathlib import Path

from fontTools import subset
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables.TupleVariation import TupleVariation

root = Path(__file__).resolve().parents[2]
output = Path(__file__).parent / "assets"
output.mkdir(exist_ok=True)


def inter(name, points):
    source = root / "site/public"
    font = TTFont(source / "inter.woff2", recalcTimestamp=False)
    split = subset.Subsetter()
    split.populate(unicodes=points)
    split.subset(font)
    # Keep the licence in each copy even when an asset is served on its own.
    font["name"].setName((source / "inter-license.txt").read_text(), 13, 3, 1, 1033)
    font.save(output / f"{name}.woff2")


def dial(italic):
    # Original seven-segment numerals. The upright face contracts to 70%
    # along the width axis. The heavier, slanted cut is a separate file.
    codes = ["abcdef", "bc", "abged", "abgcd", "fgbc", "afgcd",
             "afgecd", "abc", "abcdefg", "abfgcd", ":"]
    cmap = {48 + i: f"mark{i}" for i in range(len(codes))}
    order = [".notdef", *cmap.values()]
    fb = FontBuilder(1000, isTTF=True)
    fb.font.recalcTimestamp = False
    fb.font["head"].created = fb.font["head"].modified = 3600000000
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    shapes, metrics, variations = {}, {}, {}
    for glyph, code in zip(order, ["", *codes], strict=True):
        pen = TTGlyphPen(None)

        def bar(x, y, vertical=False, dot=False):
            h = 46 if italic else 32
            w = h if dot else 166
            bevel = 0 if dot else h
            points = [(-w, 0), (-w + bevel, h), (w - bevel, h),
                      (w, 0), (w - bevel, -h), (-w + bevel, -h)]
            for index, (dx, dy) in enumerate(points):
                if vertical:
                    dx, dy = -dy, dx
                skew = round((y + dy - 400) * .15) if italic else 0
                (pen.lineTo if index else pen.moveTo)((x + dx + skew, y + dy))
            pen.closePath()

        for letter, y in zip("agd", (760, 400, 40), strict=True):
            if letter in code:
                bar(300, y)
        for letter, x, y in [("b", 480, 580), ("c", 480, 220),
                             ("e", 120, 220), ("f", 120, 580)]:
            if letter in code:
                bar(x, y, vertical=True)
        if code == ":":
            bar(150, 580, dot=True)
            bar(150, 220, dot=True)
        shapes[glyph] = pen.glyph()
        width = 300 if code == ":" else 600
        coords = getattr(shapes[glyph], "coordinates", [])
        metrics[glyph] = (width, min((x for x, _ in coords), default=0))
        # The four phantom points include the new advance width.
        deltas = [(round(-.3 * x), 0) for x, _ in coords]
        deltas.extend([(0, 0), (round(-.3 * width), 0), (0, 0), (0, 0)])
        variations[glyph] = [TupleVariation({"wdth": (-1, -1, 0)}, deltas)]

    fb.setupGlyf(shapes)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=850, descent=-150)
    style = "Bold Italic" if italic else "Regular"
    fb.setupNameTable({"familyName": "Tide Dial", "styleName": style,
                       "fullName": f"Tide Dial {style}", "psName": "TideDial-" + style.replace(" ", ""),
                       "licenseDescription": (root / "LICENSE").read_text()})
    fb.setupOS2(sTypoAscender=850, sTypoDescender=-150, usWinAscent=850, usWinDescent=150,
                usWeightClass=700 if italic else 400, fsSelection=33 if italic else 64)
    fb.font["head"].macStyle = 3 if italic else 0
    fb.setupPost(italicAngle=-8.5 if italic else 0)
    if not italic:
        fb.setupFvar([("wdth", 70, 100, 100, "Width")], [])
        fb.setupGvar(variations)
    fb.font.flavor = "woff2"
    fb.save(output / ("dial-italic.woff2" if italic else "dial.woff2"))


inter("latin", range(0x100))
inter("latin-ext", range(0x100, 0x180))
dial(False)
dial(True)
