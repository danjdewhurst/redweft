# Responsive images, social cards and icons

Add `Dep { name: "redweft.images", caps: [] }` to an application in the Blood 0.0.25 workspace. The package works in memory. The application chooses which files to read and publish.

## Render a responsive image

Pass local PNG or JPEG bytes to [`responsive`](src/responsive.blood). This fragment uses an opaque image at least 1280 pixels wide. It creates three WebP files and three JPEGs. Add `Dep { name: "html", source: .Blood, caps: [] }` to use the typed markup.

```blood
let options = redweft.images.ResponsiveOptions {
    width: 640, widths: [320, 640, 1280],
    format: .Jpeg, preferred: .Some(.Webp), priority: true,
}
let art = redweft.images.responsive(bytes, options) { _ => .None }?
let picture = art.render("Two sails off Cape Finch")
for file in move art.files { site.asset(file.path, move file.bytes)? }
```

Insert `picture` in a typed HTML template. Omit `preferred` for an `img` alone. The default format is lossless WebP. PNG preserves transparency too. JPEG uses quality 82 and rejects an alpha channel. Supply the alternative text each time you call `render`, with an optional title as the second argument. Use empty text only for decoration.

Choose one to eight strictly increasing candidate widths. Include the fallback `width`. Set `crop` to `.Some(Rect { x, y, w, h })` in source pixels to crop before resizing. No width may exceed the crop. The renderer rounds the height to the nearest pixel with a minimum of one. The default `sizes` assumes a full-width column capped at the fallback width. Override it to match the layout. Set `priority` on the main image for eager loading, synchronous decoding and high fetch priority. Other images load lazily and decode asynchronously.

Limit reads to `MAX_SOURCE_BYTES` (8 MiB). The decoder accepts still images up to 4,194,304 pixels, 4096 pixels per side and 256 chunks. Use source pixel coordinates. The decoder does not apply EXIF orientation. An `ImageDiagnostic` gives a stable code and a correction. See the [codec and cache tests](src/responsive_tests.blood).

### Reuse encoded files

The callback receives a root-relative output path. Return `.None` for a miss. On a miss, save `file.cache_record()` under that key in a private cache. Return the record on later calls. Only publish `file.bytes`. A warm call still validates and decodes the source. It skips resizing when all formats for a width are present and skips encoding on each hit. A damaged or swapped record counts as a miss. Use a trusted cache directory.

The key includes the source bytes, crop, width, format and a recipe version. Changing alternative text, title, priority or sizes leaves the files reusable. Adding a new width leaves existing widths reusable. The application controls cache lifetime and should register each public file once.

## Serve variants on demand

Use [`ImagePolicy`](src/demand.blood) for a request-time application. This fragment uses the opaque source and `options` above. The application binds the public name `/coast.png` to that source on the server. The loader returns one URL per width. It does no I/O.

```blood
let policy = redweft.images.ImagePolicy {
    options, qualities: [50, 82], placeholder: true,
}
let picture = policy.render(bytes, "Two sails off Cape Finch", 82) { width, quality =>
    let url = html.Url.parse_local("/image") ?? return .None
    .Some(url.with_query([("url", "/coast.png"), ("w", "$width"), ("q", "$quality")]))
}?
```

The renderer checks and decodes the source to calculate the dimensions. It writes one `img` with width descriptors, sizes and the same loading options as `responsive`. The optional background is a PNG up to 8 × 8 pixels. It stays behind the image without JavaScript. Transparent images omit it. No full-size candidates are generated here.

Create one `ImageCache.new()` per application and call `ImageCache.close(move cache)` on shutdown. In a handler, authorise the source first. Resolve only registered names. This fragment uses a bounded provider that returns a `Vec<u8>`.

```blood
let result = cache.variant(policy, width, quality, accept) { read(plate)? }?
```

Use the same policy as the page. Only configured widths and qualities pass. Choose qualities from 1 through 100. The default list contains 82. The server selects the preferred format for an explicit match on equal weight. An empty `Accept` or a wildcard tie selects the fallback. The [negotiation tests](src/demand_tests.blood) cover media ranges, quality weights and exclusions. An unacceptable request fails with `image_accept` before reading the source.

Send `result.bytes` with `result.media_type`, `result.etag` and `Vary: Accept`. The [Cape Finch handler](../tests/src/image_server.blood) checks HTTP preconditions, sets a revalidation policy and keeps errors out of caches. See the [offline example and comparison](../experiments/next/images/README.md) for setup, static export and a custom loader.

Each accepted request reads and hashes the current source. The key includes its digest, crop, width, format and JPEG quality. PNG and WebP are lossless. A hit skips decoding, resizing and encoding. A failed read or transform never serves an older version. The process-local cache holds up to 32 entries and 32 MiB of encoded data by default. Set `max_bytes` and `capacity` on `ImageCache.new` to change those limits. Oversized results bypass storage. The oldest entries leave first. A mutex serializes lookups and transforms, including different keys. Providers run outside the lock.

## Render artwork

For [colour emoji](https://github.com/danjdewhurst/redweft-fonts/blob/main/redweft-shaping/README.md#paint-colour-emoji), rasterise the SVG first. Then call [`paint_bitmaps`](src/bitmap.blood) with the positioned PNGs and pixel offsets. It resizes each image, clips it to the card and composites its alpha over the destination. All images are decoded before the first write.

Use this fragment inside a function that propagates `svg.Error`, `image.Error` and `std.Malformed`. To encode the card, also add `Dep { name: "image", source: .Blood, caps: [] }`.

```blood
let mark = r#"<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="navy"/></svg>"#
let app = redweft.images.icon(mark, 512, true)?
let ico = redweft.images.favicon(mark)?
let canvas = redweft.images.social_card(r#"<svg viewBox="0 0 1200 630"><rect width="1200" height="630" fill="navy"/></svg>"#)?
let png = image.png_encode(canvas)?
```

- `icon` returns PNG bytes for a white square of 1 to 2048 pixels per side. Start the source with `<svg viewBox="…">` and omit root width and height. Set the third argument to `true` for maskable icon margins.
- `favicon` returns ICO bytes containing 16, 32 and 48 pixel PNGs. It preserves transparency.
- `social_card` returns a 1200 × 630 RGBA image. Before encoding, use `place_crop(mut canvas, dest, source, crop)?` to resize a source region into a destination rectangle. Both rectangles use `redweft.images.Rect { x, y, w, h }` in pixels. The function replaces pixels including alpha. Each image must have at most 16,777,216 pixels. Invalid rectangles fail before the canvas changes.

See the [pixel and container tests](src/images_tests.blood) for examples.

## Decode a TrueType font

Pass the bytes of a local TrueType file to [truetype](src/font.blood) once per typeface. The application reads the file and handles `std.Malformed`. Reuse the decoded face for every card.

```blood
let face = redweft.images.truetype(bytes)?
let font = redweft.images.text_font(face)
let rows = redweft.images.wrap_text(font, face, "A guide to paper", 64, 1040, 3)
let doc = r#"<svg viewBox="0 0 1200 630">"#
for i in 0u64..rows.len() {
    redweft.images.text_line(mut doc, font, face, rows[i], 80, 140+80*i.to_i64(), 64, 0, "202020", true)
}
doc.push("</svg>")
let card = redweft.images.social_card(doc)?
```

The reader supports standalone SFNT files with TrueType outlines, Unicode cmap formats 4 and 12, short and long loca tables, and shared horizontal advances. It renders simple outlines and nested components with XY offsets and affine transforms. It uses the first supported horizontal GPOS kern pair adjustment or legacy horizontal kern pairs when no supported GPOS table is available. The layout callbacks, `font_kern` and `vertical_bounds` use thousandths of an em. `glyph_id` returns zero for missing characters.

Use TTF files or first expand a TrueType WOFF2 file with [redweft.woff2](https://github.com/danjdewhurst/redweft-fonts/blob/main/redweft-woff2/README.md). The reader does not decode WOFF1, collections or CFF outlines. It does not apply hinting, complex shaping or automatic fallback. A point-attached component fails the whole decode. The reader limits input and total SVG path data to 32 MiB each. Per glyph it allows eight levels of nesting, 256 components including the root and 16,384 points.

## Select a variable font instance

Pass decoded TrueType bytes to [font_axes](src/axes.blood) to discover each axis's four-character tag, minimum, initial value and maximum. A static font returns an empty list. To select a weight of 700 on a font that supports it, use this in place of the `truetype` call above.

```blood
let axes = Map.new<str, f64>()
axes.insert("wght", 700.0)
let face = redweft.images.variable_truetype(bytes, axes)?
```

Set multiple tags in the same map to combine axes. Unspecified axes keep their initial values. Unknown tags and out-of-range values fail with `std.Malformed`. An empty map retains the ordinary TrueType path.

The reader applies `fvar` ranges, optional version 1 or 2 `avar` remapping and [gvar deltas](src/gvar.blood) to outlines and component positions. It interpolates unspecified contour points. Version 2 can adjust one axis based on the others. The reader evaluates all adjustments against the same intermediate location. `normalized_axes(bytes, axes)` returns coordinates in font axis order on the 2.14 grid. Use [redweft.shaping](https://github.com/danjdewhurst/redweft-fonts/blob/main/redweft-shaping/README.md) for CFF2 outlines or complex text layout.

### Read instance metrics

The selected coordinates also control spacing. The [variation store](src/variation_store.blood) combines region contributions before rounding. The layout functions use the resulting advance and kerning automatically.

- [HVAR](src/hvar.blood) supplies horizontal advance adjustments when present. Otherwise the reader uses the horizontal phantom points. Explicit left and right side-bearing maps override values derived from the varied outline.
- [GPOS](src/kerning.blood) uses GDEF variation indices for the first glyph's horizontal advance in explicit and class pairs. The reader uses the first supported match. It does not run a full shaping engine or apply pixel-specific device corrections.
- [MVAR](src/mvar.blood) adjusts global metrics by registered tag. Examples include typographic ascent (`hasc`), x-height (`xhgt`), cap height (`cpht`) and underline thickness (`unds`). A missing field returns `.None`. The caller chooses how to use these values for line spacing and decoration.

```blood
let id = redweft.images.glyph_id(face, 65)
let spacing = redweft.images.horizontal_metrics(face, id)
let underline = redweft.images.font_metric(face, "unds")
let units = redweft.images.units_per_em(face)
```

`spacing` contains an optional record with `advance`, `left` and `right`. These values and the underline thickness are in original font units. Multiply by the pixel size and divide by `units` to convert them to pixels.

## Supply custom font callbacks

Supply a [TextFont](src/text.blood) and the data its callbacks read. Use this interface for fonts decoded by the application. Return a glyph ID for each Unicode scalar, advances and pair kerning in thousandths of an em, and trusted SVG path data with positive Y pointing up. Set `path_units` to the outline units per em. It defaults to 1000.

Use `wrap_text` for a limited number of lines or `shorten_text` for a single line with an ellipsis. Append outlines to an open SVG with `text_line`. Supply a six-digit hexadecimal colour without a leading hash. Close the SVG before calling `social_card`. The [synthetic font tests](src/text_tests.blood) show the callback signatures and line breaks.
