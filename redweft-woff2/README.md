# WOFF2 card fonts

Use this optional package with [redweft.images](../redweft-images/README.md) to render a local TrueType font stored in WOFF2. Ordinary TTF input goes directly to `redweft.images.truetype`.

The verified target is Linux x86-64 with Blood 0.0.25, a C compiler and FreeType 2 with Brotli support (`libfreetype.so.6`). The [native bridge](src/unpack.c) loads the system library only during decoding. Blood's image and SVG packages do not reconstruct transformed WOFF2 tables. FreeType handles decompression in memory. The published site needs no native library.

Add these dependencies in the workspace.

```blood
Dep { name: "redweft.images", caps: [] }
Dep { name: "redweft.woff2", caps: [], allow_ffi: true }
```

Provide `redweft.woff2.FreeType` in the entry point or test. Pass through that service in the functions that decode fonts.

```blood
priv fn card_face(bytes: [u8]) -> redweft.images.TrueType
    needs { redweft.woff2.FreeType } fails { std.Malformed, redweft.woff2.Unavailable } {
    let sfnt = redweft.woff2.decode(bytes)?
    redweft.images.truetype(sfnt)?
}
```

Decode once per face. Use the resulting font with `redweft.images.text_font`. The reconstructed bytes are an intermediate input for the renderer. Keep the original WOFF2 for web delivery.

Use trusted, single-face WOFF2 assets. The decoder limits the input and declared output to 32 MiB each and requires the reconstructed size to match the header. It rejects collections and WOFF1. Pass decoded CFF2 bytes to [redweft.shaping](../redweft-shaping/README.md). To select TrueType [variable font axes](../redweft-images/README.md#select-a-variable-font-instance), pass the decoded bytes to `redweft.images.variable_truetype`.

`Unavailable` means the bridge could not load or initialise FreeType. For `std.Malformed`, check the file, declared size and FreeType's WOFF2 support. The [fixture test](src/woff2_tests.blood) exercises a synthetic triangular glyph, truncation and damaged data. Run `blood test --frozen` from the workspace root with the library installed.
