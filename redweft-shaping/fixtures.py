"""Regenerate the original test fonts with python3 and FontTools 4.61.1."""

from io import BytesIO
import struct
import zlib

from fontTools.ttLib import newTable
from fontTools.ttLib.tables.sbixStrike import Strike
from fontTools.ttLib.tables.sbixGlyph import Glyph
from pathlib import Path

from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.fontBuilder import FontBuilder
from fontTools.misc.psCharStrings import T2CharString
from fontTools.pens.ttGlyphPen import TTGlyphPen


def base(name, order, cmap, advances, ttf):
    fb = FontBuilder(1000, isTTF=ttf)
    fb.font.recalcTimestamp = False
    fb.font["head"].created = fb.font["head"].modified = 3600000000
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    fb.setupHorizontalMetrics({
        glyph: (width, 0 if glyph in (".notdef", "space") else 50)
        for glyph, width in zip(order, advances, strict=True)
    })
    fb.setupHorizontalHeader(ascent=800, descent=-200)
    fb.setupNameTable({"familyName": name, "styleName": "Regular"})
    fb.setupOS2(sTypoAscender=800, sTypoDescender=-200, usWinAscent=800, usWinDescent=200)
    fb.setupPost(keepGlyphNames=False)
    return fb


def cff_sample():
    # The rounded bar grows to the right while its advance stays fixed.
    fb = base("Bar", [".notdef", "A"], {65: "A"}, [500, 600], False)
    fb.setupFvar([("wght", 400, 400, 900, "Weight")], [])
    fb.setupCFF2({
        ".notdef": T2CharString(program=[]),
        "A": T2CharString(program=[
            50, 0, "rmoveto", 600, "vlineto",
            0, 55, 45, 45, 55, 0, "rrcurveto",
            0, 200, 1, "blend", "hlineto",
            55, 0, 45, -45, 0, -55, "rrcurveto",
            -600, "vlineto",
        ]),
    }, regions=[{"wght": (0, 1, 1)}])
    return fb


def layout_sample():
    order = [".notdef", "f", "i", "fi", "A", "V", "beh", "initial", "middle", "final", "space"]
    cmap = {45: "i", 32: "space", 65: "A", 86: "V", 102: "f", 105: "i", 0x628: "beh", 0x301: "i", 0x2764: "V"}
    cmap.update({ord(c): "A" for c in "日本語春空。「」ぁ、한국"})
    fb = base("Blocks", order, cmap, [500, 350, 250, 550, 600, 600, 500, 500, 500, 500, 250], True)
    shapes = {}
    for i, glyph in enumerate(order):
        pen = TTGlyphPen(None)
        if glyph not in (".notdef", "space"):
            pen.moveTo((50, 0))
            pen.lineTo((50, 200 + 40 * i))
            pen.lineTo((150, 200 + 40 * i))
            pen.lineTo((150, 0))
            pen.closePath()
        shapes[glyph] = pen.glyph()
    fb.setupGlyf(shapes)
    fb.setupVerticalMetrics({g: (1100, 100) for g in order})
    fb.setupVerticalHeader(ascent=500, descent=-500)
    addOpenTypeFeaturesFromString(fb.font, """
        languagesystem latn dflt;
        languagesystem arab dflt;
        feature vert { script latn; sub V by A; } vert;
        feature liga { script latn; sub f i by fi; } liga;
        feature kern { script latn; pos A V -80; } kern;
        feature init { script arab; sub beh by initial; } init;
        feature medi { script arab; sub beh by middle; } medi;
        feature fina { script arab; sub beh by final; } fina;
    """)
    return fb


def colour_sample():
    fb = layout_sample()
    fb.setupCPAL([[(1.0, 0.0, 0.0, 1.0), (0.0, 0.0, 1.0, 1.0)]])
    fb.setupCOLR({"V": [("A", 0), ("i", 1)]}, version=0)

    def chunk(tag, data):
        return (struct.pack(">I", len(data)) + tag + data
                + struct.pack(">I", zlib.crc32(tag + data)))

    # Original 2 x 2 cyan strike, encoded without an image build dependency.
    png = (bytes.fromhex("89504e470d0a1a0a")
           + chunk(b"IHDR", struct.pack(">IIBBBBB", 2, 2, 8, 6, 0, 0, 0))
           + chunk(b"IDAT", zlib.compress((bytes([0]) + bytes([0, 255, 255, 255])*2)*2))
           + chunk(b"IEND", b""))
    strike = Strike(ppem=4)
    strike.glyphs["A"] = Glyph(glyphName="A", graphicType="png ", imageData=png)
    table = fb.font["sbix"] = newTable("sbix")
    table.strikes[4] = strike
    return fb


def paint_sample():
    from fontTools.ttLib.tables.otTables import PaintFormat

    fb = layout_sample()
    fb.setupCPAL([[(0.0, 0.7, 0.55, 1.0), (0.15, 0.2, 0.8, 1.0)]])
    pen = TTGlyphPen(None)
    for x, y in [(0, 300), (300, 600), (600, 300), (300, 0)]:
        if x == 0:
            pen.moveTo((x, y))
        else:
            pen.lineTo((x, y))
    pen.closePath()
    fb.font["glyf"]["middle"] = pen.glyph()
    fb.font["hmtx"]["middle"] = (600, 0)
    gradient = dict(Format=PaintFormat.PaintLinearGradient,
                    ColorLine=dict(ColorStop=[(0.0, 0), (1.0, 1)]),
                    x0=0, y0=0, x1=600, y1=0, x2=0, y2=600)
    fb.setupCOLR({"A": dict(Format=PaintFormat.PaintGlyph, Glyph="middle", Paint=gradient)},
                 version=1, clipBoxes={"A": (0, 0, 600, 600)})
    table = fb.font["SVG "] = newTable("SVG ")
    table.docList = [('<svg xmlns="http://www.w3.org/2000/svg"><circle id="glyph5" cx="300" cy="-300" r="280" fill="#ed6532"/><path id="glyph6" fill="#00776f" d="M0 0H500L250 -560Z"/></svg>', 5, 6, True)]
    return fb


def motion_sample():
    fb = layout_sample()
    fb.setupCPAL([[(0.0, 0.45, 0.42, 1.0)], [(0.8, 0.25, 0.0, 1.0)]])
    svg = """<svg xmlns="http://www.w3.org/2000/svg">
      <g id="glyph4">
        <rect width="600" height="600" y="-600" rx="130" fill="var(--color0, #999999)"/>
        <circle cx="300" cy="-300" r="192" fill="none" stroke="currentColor" stroke-width="16"/>
        <g><animateTransform attributeName="transform" type="rotate"
             from="0 300 -300" to="360 300 -300" dur="1s" repeatCount="indefinite"/>
          <circle cx="300" cy="-492" r="68" fill="var(--color1, #ffffff)"/>
        </g>
        <circle cx="300" cy="-300" r="50" fill="currentColor">
          <animate attributeName="r" values="50;104;50" dur="1s" repeatCount="indefinite"/>
        </circle>
      </g>
      <circle id="glyph5" cx="120" cy="-300" r="90" fill="var(--color0)">
        <animate attributeName="cx" from="120" to="480" dur="1s" fill="freeze"/>
      </circle>
    </svg>"""
    table = fb.font["SVG "] = newTable("SVG ")
    table.docList = [(svg, 4, 5, True)]
    return fb


def flight_sample():
    fb = layout_sample()
    svg = """<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
      <style>
        @keyframes glow { from { fill:#ffbe52 } 50% { fill:#f16b54 } to { fill:#ffbe52 } }
        .sun { animation:glow 2s linear infinite }
      </style>
      <defs><path id="route" d="M-190 104 Q0 -352 190 104"/></defs>
      <g id="glyph4" transform="translate(300 -300)">
        <rect x="-300" y="-300" width="600" height="600" rx="110" fill="#123b48"/>
        <circle class="sun" r="76" cy="48" fill="#ffbe52"/>
        <path d="M-190 104 Q0 -352 190 104" fill="none" stroke="#74c2be" stroke-width="9" stroke-dasharray="15 18"/>
        <g><animateMotion begin="launch.click" dur="2s" rotate="auto" fill="freeze">
          <mpath xlink:href="#route"/></animateMotion>
          <path d="M68 0L-56 -48L-30 0L-56 48Z" fill="#ffffff"/>
          <path d="M68 0L-30 0L-56 48Z" fill="#9cded9"/>
        </g>
      </g>
      <circle id="glyph5" cx="75" cy="-300" r="48" fill="#115577">
        <animateMotion path="M0 0 L450 0" begin="click+100ms" end="stop" dur="1s" fill="freeze"/>
      </circle>
    </svg>"""
    table = fb.font["SVG "] = newTable("SVG ")
    css = """<svg xmlns="http://www.w3.org/2000/svg">
      <style>@keyframes slide { from { transform:translateX(0px) }
          to { transform:translateX(400px) } }</style>
      <circle id="glyph6" cx="80" cy="-300" r="50" style="animation:slide 1s linear alternate infinite"/>
    </svg>"""
    arc = """<svg xmlns="http://www.w3.org/2000/svg">
      <circle id="glyph1" r="40">
        <animateMotion path="M100 -300 a200 200 0 0 1 400 0" dur="1s" begin="go;2s" fill="freeze"/>
      </circle>
    </svg>"""
    table.docList = [(arc, 1, 1, False), (svg, 4, 5, True), (css, 6, 6, False)]
    return fb


def cascade_sample():
    fb = layout_sample()
    svg = """<svg xmlns="http://www.w3.org/2000/svg">
      <style>
        @layer theme, overrides;
        @layer theme { #glyph4 .moon { fill: #994411 } }
        @layer overrides { g > .moon { fill: var(--sun) } }
        @keyframes rise { to { transform: translateY(-260px) } }
        @keyframes drift { to { transform: translateX(260px) } }
        g[data-sky]:has(> .moon) {
          --sun: var(--color0, #ffc357);
        }
        g[data-sky] > .moon:first-of-type {
          animation: rise 1s cubic-bezier(.2,.8,.3,1) both, drift 1s linear both;
          animation-composition: add, add;
        }
      </style>
      <g id="glyph4" data-sky="day">
        <rect width="600" height="600" y="-600" rx="100" fill="#163650"/>
        <circle class="moon" cx="170" cy="-156" r="98" fill="#bccad3"/>
        <path opacity="0" fill="var(--color1, currentColor)" d="M120 -535l16 42 42 16-42 16-16 42-16-42-42-16 42-16Z">
          <set attributeName="opacity" to="1" begin="launch.click" dur="400ms"/>
        </path>
        <path fill="#297e86" d="M0 -120 L180 -340 L420 -50 L540 -180 L600 -100 Q600 0 500 0 H100 Q0 0 0 -100Z"/>
        <path fill="#64c4b0" d="M0 -110 L130 -190 L240 -120 L450 -270 L600 -100 Q600 0 500 0 H100 Q0 0 0 -100Z"/>
      </g>
    </svg>"""
    timing = """<svg xmlns="http://www.w3.org/2000/svg">
      <style>
        @keyframes slide { from {transform:translateX(0px)} to {transform:translateX(400px)} }
        .dot {animation:slide 1s cubic-bezier(0.42,0,1,1) both}
        .step {animation:slide 1s steps(4, end) both}
        @keyframes grow {
          from {cx:0; animation-timing-function:linear(0, .75 50%, 1)}
          to {cx:400}
        }
        .grow {animation:grow 1s linear both; animation-composition:add}
      </style>
      <circle id="glyph5" class="dot" cx="80" cy="-300" r="40"/>
      <circle id="glyph3" class="grow" cx="80" cy="-300" r="40"/>
      <circle id="glyph6" class="step" cx="80" cy="-300" r="40"/>
    </svg>"""
    sums = """<svg xmlns="http://www.w3.org/2000/svg">
      <circle id="glyph1" cx="80" cy="-300" r="40">
        <animate attributeName="cx" from="0" to="200" additive="sum" accumulate="sum"
          dur="1s" repeatCount="2" fill="freeze"/>
      </circle>
      <circle id="glyph2" cx="80" cy="-300" r="40">
        <animate attributeName="cx" from="80" to="480" calcMode="spline"
          keySplines=".42 0 1 1" dur="1s" fill="freeze"/>
      </circle>
    </svg>"""
    table = fb.font["SVG "] = newTable("SVG ")
    table.docList = [(sums, 1, 2, False), (timing, 3, 3, False), (svg, 4, 4, True), (timing, 5, 6, False)]
    return fb


def runtime_sample():
    # Mimic a compiled font without requiring Chrome to run the Blood tests.
    fb = layout_sample()
    source = newTable("SVG ")
    svg = """<svg xmlns="http://www.w3.org/2000/svg">
      <style>
        @layer first, last;
        @layer first { :where(circle) { r:var(--size) !important } }
        @layer last { #glyph4 { r:120 !important } }
        :root { --radius:40; --size:var(--radius); --base:var(--missing, 180) }
        g { fill:#225599 }
        g[fill="#008800"] > circle:not(.off) { --radius:10; cx:var(--base); fill:var(--color0, currentColor) }
        g > :is(circle, .off) { cx:220 }
        :where(#glyph4) { cx:300 }
        @keyframes move { from { cy:-300; r:80 } to { cy:var(--end); r:180 } }
        circle { animation:move 1s linear both; --end:-500 }
      </style>
      <g fill="#008800"><circle id="glyph4" cx="20" cy="-100" r="60" style="r:90;cy:-200">
        <set attributeName="cx" begin="go.click" to="420" dur="400ms"/>
      </circle></g>
    </svg>"""
    source.docList = [(svg, 4, 4, True)]
    fb.font["RWsv"] = newTable("RWsv")
    fb.font["RWsv"].data = source.compile(fb.font)
    baked = '<svg xmlns="http://www.w3.org/2000/svg"><circle id="glyph4" cx="80" cy="-300" r="40"/></svg>'
    table = fb.font["SVG "] = newTable("SVG ")
    table.docList = [(baked, 4, 4, False)]
    return fb


def media_sample():
    fb = layout_sample()
    svg = """<svg xmlns="http://www.w3.org/2000/svg">
      <style>
        @media screen and (min-width: 800px) {
          .bars > rect:nth-child(odd) { fill:#5adbc2 }
          .bars > rect:nth-child(2n) { fill:#ffb96d }
          .bars:hover { --lift:140px }
          .bars:hover rect:nth-child(odd) { height:calc(80px + var(--lift)) }
          .bars:hover rect:nth-child(even) { height:clamp(50px, calc(3 * var(--lift)), 350px) }
          .bars:active rect:nth-last-child(3) { height:max(420px, 2px); fill:#ff776c }
        }
        @media (prefers-color-scheme: dark) { .back { fill:#0c1026 } }
        @media print, (prefers-reduced-motion: reduce) { .bars rect { fill:#eeeeee } }
      </style>
      <g id="glyph4">
        <rect class="back" width="600" height="600" y="-600" rx="100" fill="#163650"/>
        <g class="bars" id="meter" fill="#8ba2b3" transform="translate(0 -90) scale(1 -1)">
          <rect x="85" width="62" height="80" rx="28"/>
          <rect x="177" width="62" height="80" rx="28"/>
          <rect x="269" width="62" height="80" rx="28"/>
          <rect x="361" width="62" height="80" rx="28"/>
          <rect x="453" width="62" height="80" rx="28"/>
        </g>
      </g>
    </svg>"""
    probe = """<svg xmlns="http://www.w3.org/2000/svg">
      <style>
        @media (orientation: landscape) {
          @media (600px &lt; width &lt;= 1200px) { #probe { cx:calc(10vw + 20px) } }
        }
        @media (prefers-color-scheme: dark) { #probe { cx:200px } }
        @media (prefers-reduced-motion: reduce) { #probe { cx:250px } }
        @media print { #probe { cx:300px } }
        @media (pointer: coarse) { #probe { cx:350px } }
        #glyph5:focus-within > :nth-child(2 of .dot) { cx:400px }
        #probe:active { cx:450px }
        #probe:target { cx:500px }
        @keyframes hoverIn { from { cx:80px } to { cx:calc(80px + 20vw) } }
        #probe:hover { animation:hoverIn calc(0.5s + 500ms) linear both }
        @media (width: calc(700px + 55px)) { #probe { cx:calc(100px * sqrt(4) + 10px) } }
      </style>
      <g id="glyph5"><g class="dot"/><g/><circle class="dot" id="probe" cx="80" cy="-300" r="40"/></g>
    </svg>"""
    table = fb.font["SVG "] = newTable("SVG ")
    table.docList = [(svg, 4, 4, False), (probe, 5, 5, False)]
    return fb


def generate(build):
    stream = BytesIO()
    build().save(stream)
    data = stream.getvalue()
    yield f"priv fn {build.__name__}() -> Vec<u8> {{"
    yield "    ["
    for start in range(0, len(data), 24):
        yield "        " + ",".join(map(str, data[start:start + 24])) + ","
    yield "    ]"
    yield "}"


if __name__ == "__main__":
    lines = ["namespace redweft.shaping", "", "// Generated by python3 redweft-shaping/fixtures.py"]
    for build in (cff_sample, layout_sample, colour_sample, paint_sample, motion_sample, flight_sample, cascade_sample, runtime_sample, media_sample):
        lines.extend(["", *generate(build)])
    Path(__file__).with_name("src").joinpath("fixtures.blood").write_text("\n".join(lines) + "\n")
