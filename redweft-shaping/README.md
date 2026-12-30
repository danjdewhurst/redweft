# Shape text for static artwork

Use `redweft.shaping` for mixed-direction text, contextual glyphs, ligatures, mark positioning and variable CFF2 outlines. Supply trusted local TrueType or CFF2 OpenType fonts in preference order. For WOFF2 input, first [expand the file](../redweft-woff2/README.md).

## Setup

Add `Dep { name: "redweft.shaping", caps: [], allow_ffi: true }` to the application. Provide `redweft.shaping.HarfBuzz` from the entry point or test. Declare the service in functions that shape or wrap text. Applications that rasterise the SVG with [redweft.images](../redweft-images/README.md) also need that dependency.

The verified target is Linux x86-64 with Blood 0.0.25, a C compiler and zlib development files (Ubuntu `zlib1g-dev`). The adapter links zlib to decompress SVG glyphs before resolving colours. Animated glyphs and glyphs with embedded stylesheets also load libxml2 (`libxml2.so.16` or `libxml2.so.2`) to read and sample the SVG element tree. The [native adapter](src/shape.c) loads HarfBuzz (`libharfbuzz.so.0`, tested with 12.3.2) and [FriBidi](src/runs.h) (`libfribidi.so.0`) at build time when generating artwork. HarfBuzz must export `hb_font_draw_glyph_or_fail`. The existing Blood font reader handles simple horizontal TrueType layout. These libraries supply bidirectional ordering, OpenType shaping and cubic CFF2 drawing. Mixed columns and Japanese, Chinese and Korean wrapping also load [ICU](src/unicode.h) for grapheme boundaries, vertical orientation and locale-specific line breaks. These operations need Unicode data and locale rules beyond the Blood font reader. The adapter looks for versioned Linux `libicuuc.so` releases 63 through 99 with suffixed C symbols. Testing used ICU 78. The static site requires none of these libraries.

The optional [colour rasteriser](src/raster.h) loads Cairo 1.18 or later with its FreeType backend for COLR v1. [SVG glyphs](src/svg_font.h) use Cairo and librsvg 2.48 or later. The native Blood SVG package handles card layout. These libraries add OpenType paint graphs and isolated SVG glyph layers. Full tests require both backends. Verified with `libcairo.so.2` (1.18.4) and `librsvg-2.so.2` (2.61.3) on Linux x86-64.

## Draw a line

This fragment uses `bytes` from an Arabic-capable font. Propagate `std.Malformed`, `redweft.shaping.Unavailable` and the SVG renderer's error.

```blood
let font = redweft.shaping.face(bytes)?
let line = redweft.shaping.shape(font, "مرحبا بالعالم", "ar")?
let doc = r#"<svg viewBox="0 0 1200 630">"#
redweft.shaping.append_svg(mut doc, line, 72, 315, 64, "135657")?
doc.push("</svg>")
let card = redweft.images.social_card(doc)?
```

The x position is the visual left edge of the line's advance box. The y position is the baseline. For right alignment, subtract `line.advance * size / line.units` from the desired right edge. The colour is six hexadecimal digits. The returned glyphs are in visual order. Their cluster offsets refer to UTF-8 bytes in the logical input. Glyph ID zero indicates missing coverage.

Pass a `Map<str,f64>` of design coordinates as the second argument to `face` to select [variable axes](../redweft-images/README.md#select-a-variable-font-instance). Blood applies the segment maps and cross-axis adjustments before handing normalised coordinates to HarfBuzz. The same coordinates drive shaping and outlines.

Use `shape(font, text, "und", .Auto, false)` to measure without drawing. The direction can be `.Auto`, `.Left` or `.Right` for the paragraph base direction. The default language is `und`. The horizontal modes shape one line at a time.

## Choose fallback fonts

Build the stack once and reuse it with `shape` and `wrap`.

```blood
let primary = redweft.shaping.face(latin_bytes)?
let arabic = redweft.shaping.face(arabic_bytes)?
let devanagari = redweft.shaping.face(devanagari_bytes)?
let stack = redweft.shaping.with_fallback(primary, [arabic, devanagari])?
let mixed = redweft.shaping.shape(stack, "Hello नमस्ते مرحبا")?
```

Redweft probes a script run for missing glyphs. It selects the first fallback that covers an entire missing cluster at shared cluster boundaries. This keeps combining marks and ligatures together. It reshapes adjacent text in the same face as one span, using the surrounding text for context. Glyphs use the primary face's coordinate grid. Read `glyph.font_index` to identify the face, starting at zero for the primary. A glyph ID only has meaning within its own face.

The stack accepts up to nine faces and 128 MiB of decoded data in total. Each face can use independent variation axes. There is no system font discovery. Check for glyph ID zero to detect unresolved text.

## Paint colour emoji

Add a local emoji face to the fallback stack. [The painter](src/colour.h) reads embedded PNG strikes in CBDT/CBLC and sbix fonts and draws COLR v0 layers in palette order using CPAL palette zero. The foreground palette entry inherits the text colour. Font order still matters when a text face also covers an emoji. An explicit emoji presentation selector (U+FE0F) requests a colour fallback for a monochrome primary glyph.

For a standalone SVG, `append_svg` embeds PNGs as data URLs. For the Blood rasteriser, use `append_artwork` and paint the returned bitmaps after rasterising the vectors.

```blood
let stack = redweft.shaping.with_fallback(primary, [redweft.shaping.face(emoji_bytes)?])?
let line = redweft.shaping.shape(stack, "Hello 🚀")?
let doc = r#"<svg viewBox="0 0 1200 630">"#
let bitmaps = Vec.new<redweft.images.Bitmap>()
redweft.shaping.append_artwork(mut doc, mut bitmaps, line, 72, 315, 64, "135657")?
doc.push("</svg>")
let card = redweft.images.social_card(doc)?
redweft.images.paint_bitmaps(mut card, bitmaps, 0, 0)?
```

Use one SVG unit per pixel. Pass any extra group translation to `paint_bitmaps` as the last two arguments. PNGs are composited over the vector artwork in input order. The renderer limits each bitmap to 2048 pixels per output side and each layered glyph to 256 layers. Use trusted local fonts. Non-PNG bitmap formats are unsupported.

COLR v1 takes precedence over SVG when a glyph has both. Cairo paints the graph with the default palette and the selected font coordinates. SVG documents can be plain or gzip-compressed. The renderer selects `#glyphN` by glyph ID, preserving shared definitions and ancestor transforms. It supplies no external base URI.

Both paths rasterise at 192 pixels per em before placement. Ink outside the three-em canvas (one em left and two right of the origin, two above the baseline and one below) is clipped. Embedded images remain raster images in exported SVG. Foreground colours resolve during shaping and default to black.

## Sample SVG glyphs and override colours

Pass [`SvgStyle`](src/svg_style.blood) as the last argument to `shape` or `wrap`. Static card renderers use one sample. The default sample is time zero.

```blood
let style = redweft.shaping.SvgStyle {
    time_ms: 250,
    palette_index: 0,
    palette: ["135657", "", "ffbc4c80"],
    foreground: "ffffff",
}
let frame = redweft.shaping.shape(font, title, "und", .Auto, true, style)?
let rows = redweft.shaping.wrap(font, title, 56, 1056, 4, "und", .Auto, .None, style)?
```

[Palette resolution](src/svg_palette.h) handles `var(--colorN)` and simple fallback values. A supplied RGB or RGBA entry overrides the selected CPAL entry. An empty entry inherits the font palette. Missing entries use the fallback or `currentColor`. Set `foreground` to six hex digits for the root colour. Use up to 256 overrides without leading hashes and a palette index from 0 to 65535. The same settings apply to SVG glyphs in every face of the stack. They do not change COLR paint graphs.

## Export a looping SVG

```blood
let animation = r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630">"#
redweft.shaping.append_animated_svg(mut animation, font, title, 72, 315, 64, "135657", 1000, 24, style)?
animation.push("</svg>")
```

This samples 24 frames over one second, starting at `style.time_ms`. Each frame contains rendered artwork. The exported SVG switches frames using discrete SMIL and displays the first frame in viewers without animation. It does not embed the font or its original scripts. The PNG card API produces a still image.

The [sampler](src/smil.h) handles parent-targeted `animate`, `animateColor`, `animateTransform` and `set`. It supports numeric values, transform tuples, RGB hex colours, linear and discrete timing, key times, repeat counts and freeze. Use seconds or milliseconds. Use `calcMode="spline"` and one `keySplines` curve per interval. Motion paths take one curve for the whole path.

Use `additive="sum"` to add an effect to the presentation attribute and `accumulate="sum"` to add the end value of each completed repeat. The sampler supports `by` and `from` with `by`. It appends additive transforms in document order. Keep units and tuple lengths consistent. Use an explicit base value when the underlying style would otherwise be inherited.

Limit each SVG glyph document to 16 MiB before and after gzip expansion. Use 2 to 120 frames, at least one millisecond per frame, and a start plus duration of at most 86,400,000 milliseconds. Each generated animation is limited to 32 MiB.

## Resolve SVG styles natively

Use the original SVG font with `shape`, `wrap` or `append_animated_svg`. The [cascade](src/css_cascade.h) resolves SVG presentation attributes, author rules, inline declarations, specificity, source order and named layers. Important rules reverse layer order and override CSS animations. Custom properties inherit at their declaration scope. You can use a palette entry through an alias such as `--sun: var(--color0, #ffc357)`. Supply `SvgStyle.palette` and `SvgStyle.events` on the same call to recolour and replay a glyph.

The [selector matcher](src/css_selectors.h) handles lists, type, class, ID, attribute, descendant, child and sibling selectors. It supports `:root`, first, last and only child or of-type, `:is()`, `:not()`, `:where()` and relative `:has()`. The native sampler applies supported presentation properties and leaves drawing and ordinary SVG inheritance to librsvg. Use SMIL `begin` or `end` for interaction.

This is a bounded subset of browser CSS. Use flat layers and literal property names. Escaped identifiers, container queries and browser layout are outside this subset. Unsupported selectors can be ignored. The sampler allows 32 sheets totalling 256 KiB, 64 layers, 256 rules, 2,048 declarations and 1,024 keyframe stops per document.

## Select a viewport and replay interaction

The [media evaluator](src/css_media.h) uses explicit inputs. Each zero dimension defaults to the font’s units per em. Set dimensions in CSS pixels up to 1,000,000. These settings affect CSS evaluation only. They do not resize the glyph or card. The default environment is a light screen with a fine pointer, hover support, 1 dppx and no motion preference.

```blood
let style = redweft.shaping.SvgStyle {
    media: redweft.shaping.SvgMedia {
        width: 1200, height: 630, dark: true, reduced_motion: true,
    },
    time_ms: 500,
    events: [redweft.shaping.SvgEvent { name: "meter.mouseover", time_ms: 250 }],
}
let frame = redweft.shaping.shape(font, "A", "und", .Auto, true, style)?
```

Set `print` for print media or `coarse` for a coarse pointer without hover. Reduced motion selects matching CSS rules. Authors decide which animation to change. Use nested `@media` blocks with media types, comma lists, `not`, `and`, `or`, comparison ranges, orientation, aspect ratio, width, height and preference tests. Each query allows 4 KiB and 16 levels of nesting.

Use `:nth-child()`, `:nth-last-child()`, `:nth-of-type()` and `:nth-last-of-type()` with integers, `odd`, `even` or `An+B`. The child variants support filters such as `:nth-child(2 of .dot)`.

[Interaction state](src/css_state.h) follows the supplied event history at the sample time. Prefix each event with the SVG element ID and a dot. An event without an ID targets the root. Equal timestamps follow input order. A newly matching animation rule starts at the matching event.

| Selector | Set | Clear |
|---|---|---|
| `:hover` | `mouseover`, `mouseenter`, `pointerover`, `pointerenter` | Corresponding out or leave event |
| `:active` | `mousedown`, `pointerdown` | `mouseup`, `pointerup`, `pointercancel` |
| `:focus`, `:focus-within` | `focus`, `focusin` | `blur`, `focusout` |
| `:checked` | `check` | `uncheck` |
| `:target` | `target` | `untarget` |

Hover and active state include ancestors. Focus within includes the focused element and its ancestors. `:focus-visible` assumes keyboard input until a pointer or mouse down event. A `keydown` restores keyboard mode. The renderer does not infer a mouse down from a click.

## Calculate CSS values

The [math evaluator](src/css_math.h) resolves custom properties before evaluating nested arithmetic in declarations, SVG attributes, keyframes and timing values. Use spaces around binary `+` and `-`. For example, `height: clamp(50px, calc(3 * var(--lift)), 350px)` uses a length stored in `--lift`.

Supported functions include `calc`, `min`, `max`, `clamp`, `abs`, `sign`, `sin`, `cos`, `tan`, `sqrt`, `hypot`, `pow`, `mod` and `rem`. Lengths, angles, times, percentages and numbers retain their dimensions. Viewport units use the selected width and height. The evaluator assumes 16px for `em` and `rem`. Mixed percentage and length arithmetic uses viewport width, including on vertical properties. Pure percentages remain percentages. Incompatible units, division by zero and nonfinite results are invalid. The evaluator limits each value to 32 nesting levels and 512 operands.

## Sample CSS keyframes and motion paths

[CSS keyframes](src/css_frames.h) support `from`, `to` and percentage stops. Apply up to 16 [animations](src/css_animation.h) per element. Separate animations with commas. Shorter longhand lists repeat to match the animation names. Shorthand and longhand declarations support duration, delay, iteration count, direction, fill and [timing functions](src/timing.h). Use numeric values, hex RGB or RGBA colours or a single matching transform function per effect. Set `animation-composition: add` to compose with the underlying value. An omitted additive endpoint uses the neutral value.

Use `ease`, `ease-in`, `ease-out`, `ease-in-out`, `linear`, `step-start`, `step-end`, `cubic-bezier(.42,0,1,1)`, `steps(4, jump-end)` or `linear(0, .75 50%, 1)`. A timing function on a keyframe applies until the next stop for that property. Use literal numbers. Each function can contain up to 256 characters, 64 expanded linear stops or 1,000,000 steps.

[SMIL motion](src/motion.h) follows an SVG `animateMotion` path or a local `mpath` reference. Use `rotate="auto"` to follow the tangent, `auto-reverse` to face backwards or a fixed angle in degrees. [Path sampling](src/motion_path.h) supports relative and absolute line, Bézier, arc and close commands. Travel is paced by approximate path length. Use nonzero paths of up to 8192 bytes. The sampler limits each pass to 65,536 subdivisions.

## Resolve the full CSS cascade at build time

Use the optional [font compiler](cascade.py) for trusted local TTF or OTF files with SVG glyphs. Chrome resolves the cascade, including selector specificity, inheritance, layers, custom properties, `!important` and multiple composed animations. This step runs separately from Blood. It needs sandboxed Chrome, Python 3.10 or later and the script's pinned FontTools, Playwright and Pillow dependencies. With these cached in uv, run from the repository root.

```sh
uv run --offline redweft-shaping/cascade.py source.ttf still.ttf --time-ms 500
uv run --offline redweft-shaping/cascade.py source.ttf loop.ttf --glyph 4 --frames 24 --duration-ms 1000
```

Use a new output path. Omit `--glyph` to compile all SVG glyphs or repeat it for specific numeric glyph IDs. Set `--palette-index`, repeat `--color '#ffbc4c'` in palette order or set `--foreground '#135657'` before compiling. Use the resulting font with `face` as usual. A still always shows the selected instant. A loop plays from zero on the `SvgStyle.time_ms` clock and repeats after its duration. For export, use the same duration and frame count with `append_animated_svg`.

The compiler stores cropped PNG frames at the native 192 pixels per em. It expands the root viewBox to capture ink outside the em. Use font units for geometry since viewport percentages can change. It blocks scripts and external resources. By default the compiler also retains the original SVG table in the [private RWsv table](src/svg_source.h). This increases file size and keeps the original document in the local font. Use `--strip-source` to omit it. Inputs and outputs are limited to 32 MiB each, with up to 120 frames per glyph. Use a font you have permission to modify.

### Override a compiled font at runtime

With default settings, Redweft plays the compiled frames. An explicit viewport, a non-default media preference, a nonzero palette index, a nonempty colour override, a foreground other than black or an event at or before the sample time switches the face to its retained source. Future events alone leave the baked frame unchanged. The source uses the native CSS subset, original palette defaults and original clock. Compiler settings such as `--time-ms`, `--color` and the baked loop duration do not carry over. Use the uncompiled font throughout if you need a continuous native timeline.

Older compiled fonts and fonts built with `--strip-source` keep their baked frames. Recompile from the original font once to enable overrides. The exported card or standalone animation contains only the sampled artwork.

Run `python3 -B redweft-shaping/test_cascade.py` with FontTools, Pillow and the cached compiler dependencies to check a layered animation, shared glyph isolation, timing and output errors.

## Replay events or wait for a click

For a PNG or a reproducible timeline, supply [events](src/event_time.h) on the same clock as the frame. The following sample renders 750 ms after `launch.click`.

```blood
let timeline = redweft.shaping.SvgStyle {
    time_ms: 1000,
    events: [redweft.shaping.SvgEvent { name: "launch.click", time_ms: 250 }],
}
let frame = redweft.shaping.shape(font, title, "und", .Auto, true, timeline)?
```

Names match exactly. Use `click` for `begin="click+100ms"` and `launch.click` for `begin="launch.click"`. Supply at most 64 events with times from 0 through 86,400,000 ms. Names can contain up to 63 ASCII characters. Each identifier starts with a letter and can contain letters, digits, underscores and hyphens. A single dot can separate a target and event. Semicolon-separated begin and end lists accept clocks, event names and signed offsets. The latest eligible start restarts playback. The earliest subsequent end stops it. The sampler does not infer events from other animations.

To make the exported SVG interactive, give the last argument a unique target ID and an event. For example, use this call inside the SVG wrapper above with a glyph containing `begin="launch.click"`.

```blood
redweft.shaping.append_animated_svg(mut animation, font, title, 72, 315, 64,
    "135657", 2000, 48, redweft.shaping.SvgStyle {}, "und", .Auto, "launch.click")?
```

Open the SVG directly or inline it in HTML for interaction. The exporter creates the target group and samples the named event at the start of its timeline. It reserves one event slot. The resting image stays visible until the trigger fires. The animation plays once, holds its endpoint and can restart. Supported browser triggers are `click`, `mouseover` and `focusin`. An SVG loaded as an HTML image cannot receive these events.

## Draw vertical columns

```blood
let columns = redweft.shaping.wrap(stack, title, 48, 480, 6, "ja", .Vertical)?
let x = 1080i64
for column in columns {
    redweft.shaping.append_svg(mut doc, column, x, 72, 48, "135657")?
    x -= 64
}
```

`.Vertical` follows logical input order from top to bottom. HarfBuzz applies vertical substitutions, origins and advances, synthesising metrics if the font lacks them. The width argument now limits column height. The SVG coordinates specify the column centre and top. `line.vertical` is true and `line.advance` measures downward travel. The example places successive columns from right to left. All glyphs stay upright, including Latin letters.

For mixed text, change the direction to `.Mixed`.

```blood
let column = redweft.shaping.shape(font, "日本ABC語", "ja", .Mixed)?
redweft.shaping.append_svg(mut doc, column, 1080, 72, 48, "135657")?
```

Mixed mode uses [Unicode vertical orientation](https://www.unicode.org/reports/tr50/) for each grapheme. Latin runs use horizontal advances, ligatures and kerning. The renderer turns them clockwise by 90 degrees. East Asian characters generally stay upright. For punctuation classified as `Tr`, Redweft compares the vertical glyph with the nominal glyph and rotates the latter when the font supplies no alternate. Read `glyph.sideways` to inspect the result. Both vertical modes use the same SVG coordinates.

## Wrap a title

```blood
let rows = redweft.shaping.wrap(font, title, 56, 1056, 4, "und", .Auto)?
```

[Wrapping](src/wrap.blood) collapses whitespace and prefers spaces or hyphens. Long words can break at shaping cluster boundaries. Each row is reshaped separately. The final row uses an ellipsis if text was omitted. Supply a fixed direction when a continuation line might start in another script.

Set `language` to `ja`, `zh` or `ko` for strict [ICU line breaks](https://unicode-org.github.io/icu/userguide/boundaryanalysis/) in horizontal or vertical titles. Matching ignores case and accepts subtags such as `ja-JP` and `zh-Hant`. The base language selects the rules. Redweft only uses allowed breaks at shaping cluster boundaries. This keeps opening brackets off line ends and closing punctuation off line starts. A long ASCII word can split between letters or digits. If no legal fragment fits, increase the extent or reduce the font size. The last line can contain just the ellipsis.

## Enable automatic hyphenation

Supply a local UTF-8 [Liang pattern dictionary](src/hyphen.blood) for the language you are rendering. Parse it once and pass it as the final argument to `wrap`. Omitting it keeps the original wrapping.

```blood
let dictionary = redweft.shaping.hyphenator(pattern_text)?
let rows = redweft.shaping.wrap(font, title, 56, 1056, 4, "en-US", .Auto, .Some(dictionary))?
```

The first non-comment line must be `UTF-8`. The optional `LEFTHYPHENMIN` and `RIGHTHYPHENMIN` values default to two characters. Pattern weights apply to the whole word, including on continuation lines. Redweft measures each proposed break with the inserted ASCII hyphen and respects shaping clusters. Include a hyphen in the font stack. The final truncated row uses an ellipsis. Strict Japanese, Chinese and Korean rules take precedence over dictionary breaks.

Dictionaries can contain up to 4 MiB of data with patterns up to 256 bytes. No system dictionary lookup or download occurs.

### Split compound words

Use one `NEXTLEVEL` line to separate compound boundaries from component patterns. Both levels need patterns. The [dictionary reader](src/hyphen.blood) recursively splits at first-level boundaries up to 32 levels deep. It then applies the second level with fresh word anchors for each part. Spelling changes work at either level.

```text
UTF-8
LEFTHYPHENMIN 2
RIGHTHYPHENMIN 2
COMPOUNDLEFTHYPHENMIN 2
COMPOUNDRIGHTHYPHENMIN 2
NOHYPHEN -,–
t1b
NEXTLEVEL
.ba1s
```

This small example splits `footbasket` at `foot|basket` and then `ba|sket`. The outer minima constrain the whole word. The compound minima apply inside its components and default to zero. `NOHYPHEN` suppresses added hyphens immediately before and after listed sequences. Repeated pattern keys in two-level dictionaries use the last definition. Convert legacy dictionary encodings to UTF-8 and update the header before loading.

### Change spelling at a break

Use a rule such as `.schif3fahrt/ff=f,5,2` to display the historical German spelling `Schiffahrt` as `Schiff-` followed by `fahrt` when the break fits. An unbroken title keeps its original spelling.

The syntax is `pattern/left=right,start,cut`. Count Unicode scalars from one, excluding weights and boundary dots. Start and cut each accept 1 through 99. Omit both numbers to replace the full matched text. The replacement span must contain one odd weight. The winning rule supplies the text before the hyphen and the start of the next row. A rule may replace a complete ligature. Its outer edges must be shaping cluster boundaries.

## Limits and tests

Limit font files to 32 MiB and input text to 16 KiB. Each line has a 16 MiB native output budget. `Unavailable` indicates an unavailable library or required symbol. Check input bounds, the font, selected axes and line width for `std.Malformed`. CFF1 and collections are outside this package.

Run `blood test --frozen` from the workspace root. The [tests](src/shaping_tests.blood) use original synthetic fonts. Regenerate them with `python3 redweft-shaping/fixtures.py` and FontTools 4.61.1. Python is only needed for regeneration.
