# /// script
# requires-python = ">=3.10"
# dependencies = ["fonttools==4.69.1", "playwright==1.66.1", "pillow==13.0.0"]
# ///
"""Compile trusted SVG glyphs with Chrome's cascade into a local card font."""
import argparse
import base64
import gzip
import io
import os
import re
import tempfile
from pathlib import Path

from fontTools.ttLib import TTFont, TTLibError, newTable
from PIL import Image

EM = 192
FONT_LIMIT = 32 * 1024 * 1024
TOO_LARGE = "output exceeds 32 MiB, select fewer glyphs or frames"
URL = "https://redweft.invalid/glyph.svg"
CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'"

# Retain the SVG document, ancestors and siblings for matching selectors.
# Hide the other glyphs without removing them or changing sibling indices.
PREPARE = """async ({id, em, palette, foreground}) => {
    const root = document.documentElement;
    if (root.localName !== 'svg' || !document.getElementById(id))
        throw Error('Missing SVG layer #' + id);
    root.pauseAnimations();
    // Only the painted document has this root. Unlike inline display:none,
    // the rule does not hide copies in another glyph's <use> shadow tree.
    const isolation = new CSSStyleSheet();
    const rules = [];
    for (const el of root.querySelectorAll('[id^="glyph"]')) {
        if (/^glyph[0-9]+$/.test(el.id) && el.id !== id) {
            // Keep the display value for <use>, but let the isolation rule
            // override a competing inline declaration on the original.
            if (el.style.getPropertyPriority('display') === 'important')
                el.style.setProperty('display', el.style.display);
            rules.push(':root #' + el.id + ' {display:none!important}');
        }
    }
    isolation.replaceSync(rules.join(''));
    document.adoptedStyleSheets = [isolation];
    const style = root.style;
    for (const [key,value] of Object.entries({
        width: em+'px', height: em+'px', overflow:'visible'
    })) style.setProperty(key,value,'important');
    // A standalone SVG viewport clips ink above its origin. Expand the
    // viewBox around the original em, retaining the document's scale.
    const m = root.getScreenCTM();
    root.setAttribute('viewBox', [(-em-m.e)/m.a,(-2*em-m.f)/m.d,
                                   3*em/m.a,3*em/m.d].join(' '));
    root.setAttribute('preserveAspectRatio','none');
    style.setProperty('width',3*em+'px','important');
    style.setProperty('height',3*em+'px','important');
    if (!style.color) style.color = foreground;
    palette.forEach((value,i) => style.setProperty('--color'+i,value));
    await document.fonts.ready;
    for (const a of document.getAnimations()) { a.pause(); a.currentTime = 0; }
}"""

SEEK = """async ms => {
    document.documentElement.setCurrentTime(ms / 1000);
    for (const a of document.getAnimations()) a.currentTime = ms;
    await new Promise(resolve => requestAnimationFrame(resolve));
}"""


def snapshot(page, ms, em):
    page.evaluate(SEEK, ms)
    rgba = Image.open(io.BytesIO(page.screenshot(omit_background=True))).convert("RGBA")
    box = rgba.getbbox()
    if not box:
        return ""
    png = io.BytesIO()
    rgba.crop(box).save(png, format="PNG")
    left, top, right, bottom = box
    scale = em / EM
    return (f'<image x="{(left-EM)*scale:g}" y="{(top-2*EM)*scale:g}" '
            f'width="{(right-left)*scale:g}" height="{(bottom-top)*scale:g}" '
            f'xlink:href="data:image/png;base64,{base64.b64encode(png.getvalue()).decode()}"/>')


def compile_glyph(page, glyph, em, args, palette):
    page.goto(URL, wait_until="load")
    page.evaluate(PREPARE, dict(id=f"glyph{glyph}", em=em, palette=palette,
                                foreground=args.foreground))
    parts = ['<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">',
             f'<g id="glyph{glyph}">']
    # Use the same integer sample clock as append_animated_svg, including
    # frame rates that don't divide the duration evenly.
    stamps = [i*args.duration_ms//args.frames for i in range(args.frames)]
    keys = ";".join(str(ms/args.duration_ms) for ms in stamps)
    size = 0
    for i, ms in enumerate(stamps):
        image = snapshot(page, args.time_ms + ms, em)
        if not image:
            continue
        if args.frames > 1:
            values = ";".join("1" if i == j else "0" for j in range(args.frames))
            image = (f'<g opacity="{int(i == 0)}"><animate attributeName="opacity" '
                     f'calcMode="discrete" keyTimes="{keys}" values="{values}" dur="{args.duration_ms}ms" '
                     f'repeatCount="indefinite"/>{image}</g>')
        size += len(image)
        if size > 16*1024*1024-256:
            raise ValueError(f"glyph {glyph} exceeds 16 MiB, reduce --frames")
        parts.append(image)
    return "".join(parts) + "</g></svg>"


class SvgDocuments:
    """Retain at most the encoded SVG bytes that fit in the output font."""
    def __init__(self, font):
        # SFNT header, table directory, other padded tables and SVG index header.
        tables = [tag for tag in font.keys() if tag != "GlyphOrder"]
        self.size = 12 + 16 * len(tables) + 12
        for tag in tables:
            if tag != "SVG ":
                self.size += (len(font.getTableData(tag)) + 3) & ~3
        self.entries = []
        self.unique = {}

    def add(self, data, first, last):
        raw = data.encode("utf-8")
        packed = gzip.compress(raw, compresslevel=9, mtime=0)
        encoded = packed if len(packed) < len(raw) else raw
        # FontTools stores shared documents only once, plus one index
        # entry per range. Give it pre-encoded bytes to avoid a second gzip.
        size = self.size + 12 + (0 if encoded in self.unique else len(encoded))
        if size > FONT_LIMIT:
            raise ValueError(TOO_LARGE)
        self.size = size
        self.entries.append((self.unique.setdefault(encoded, encoded), first, last, False))


def compile_font(args):
    from playwright.sync_api import sync_playwright

    if args.source.stat().st_size > FONT_LIMIT:
        raise ValueError("input exceeds 32 MiB")
    font = TTFont(args.source, recalcTimestamp=False)
    if "SVG " not in font or font.flavor is not None:
        raise ValueError("expected a decoded TTF or OTF with an SVG table")
    # Keep the original byte representation (including shared documents
    # and gzip). Recompiling a card font must not sample the previous PNGs.
    source = font.getTableData("RWsv" if "RWsv" in font else "SVG ")
    table = font["SVG "]
    originals = table
    if "RWsv" in font:
        del font["RWsv"]
        originals = newTable("SVG ")
        originals.decompile(source, font)
    if not args.strip_source:
        font["RWsv"] = newTable("RWsv")
        font["RWsv"].data = source
    em = font["head"].unitsPerEm
    palette = []
    if "CPAL" in font:
        colors = font["CPAL"].palettes
        if not 0 <= args.palette_index < len(colors):
            raise ValueError("palette index out of range")
        palette = [c.hex() for c in colors[args.palette_index]]
    elif args.palette_index:
        raise ValueError("font has no CPAL palettes")
    for i, value in enumerate(args.color):
        if i >= len(palette):
            palette.append(value)
        else:
            palette[i] = value
    docs = SvgDocuments(font)
    remaining = set(args.glyph)
    available = {gid: d.data for d in originals.docList for gid in range(d.startGlyphID, d.endGlyphID+1)}
    if remaining - available.keys():
        raise ValueError(f"no SVG for glyphs {sorted(remaining - available.keys())}")
    if not available or any(len(d.data.encode()) > 16*1024*1024 for d in originals.docList):
        raise ValueError("empty SVG table or document exceeds 16 MiB")
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True, chromium_sandbox=True)
        context = browser.new_context(viewport=dict(width=3*em, height=3*em),
                                      device_scale_factor=EM/em, service_workers="block",
                                      offline=True)
        # Only serve the current in-memory document. Never grant a base path
        # on the host or allow scripts, external fonts or resource requests.
        def serve(route):
            if route.request.url == URL and route.request.is_navigation_request():
                route.fulfill(body=available[gid], content_type="image/svg+xml",
                              headers={"Content-Security-Policy": CSP})
            else:
                route.abort()

        context.route("**/*", serve)
        page = context.new_page()
        for doc in table.docList:
            first = doc.startGlyphID
            for gid in range(first, doc.endGlyphID+1):
                if args.glyph and gid not in remaining:
                    continue
                if first < gid:
                    docs.add(doc.data, first, gid-1)
                if gid not in available:
                    raise ValueError(f"missing source SVG for glyph {gid}")
                data = compile_glyph(page, gid, em, args, palette)
                docs.add(data, gid, gid)
                remaining.discard(gid)
                first = gid+1
            if first <= doc.endGlyphID:
                docs.add(doc.data, first, doc.endGlyphID)
        browser.close()
    if remaining:
        raise ValueError(f"no SVG for glyphs {sorted(remaining)}")
    table.docList = docs.entries
    data = io.BytesIO()
    font.save(data)
    if data.tell() > FONT_LIMIT:
        raise ValueError(TOO_LARGE)
    # Publish a complete file without overwriting the source or racing
    # another invocation writing the same output.
    with tempfile.NamedTemporaryFile(dir=args.output.parent) as dest:
        dest.write(data.getbuffer())
        dest.flush()
        os.link(dest.name, args.output)


def color(value):
    if not re.fullmatch(r"#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?", value):
        raise argparse.ArgumentTypeError("expected #RRGGBB or #RRGGBBAA")
    return value


def main():
    from playwright.sync_api import Error

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--glyph", action="append", type=int, default=[])
    parser.add_argument("--time-ms", type=int, default=0)
    parser.add_argument("--frames", type=int, default=1)
    parser.add_argument("--duration-ms", type=int, default=1000)
    parser.add_argument("--palette-index", type=int, default=0)
    parser.add_argument("--color", type=color, action="append", default=[])
    parser.add_argument("--foreground", type=color, default="#000000")
    parser.add_argument("--strip-source", action="store_true",
                        help="omit the original SVG table and disable runtime overrides for baked glyphs")
    args = parser.parse_args()
    if args.output.exists():
        parser.error("choose a new output file")
    if not (1 <= args.frames <= 120 and args.frames <= args.duration_ms <= 86400000
            and 0 <= args.time_ms <= 86400000 - (args.duration_ms if args.frames > 1 else 0)):
        parser.error("invalid time or frame count")
    try:
        compile_font(args)
    except (Error, TTLibError, OSError, ValueError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
