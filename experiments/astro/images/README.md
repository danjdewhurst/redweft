# Cape Finch responsive images

[Comparison #271](https://github.com/danjdewhurst/redweft/issues/271) · [Astro image guide](https://docs.astro.build/en/guides/images/) · [Parity matrix](../README.md#capability-matrix)

Cape Finch is a second publication alongside [Tidemark Press](../../../examples/press/README.md#choose-studio-image-sizes). Both the [Astro page](src/pages/index.astro) and the [Blood generator](../../../tests/src/astro_images.blood) read the same [Markdown note](src/watch.md), [stylesheet](public/watch.css) and two original PNG illustrations. The templates and image encoders are independent.

## Run Blood alone

Use Blood 0.0.25 in a Linux x86-64 checkout with the locked dependencies installed. Run from the repository root. The example writes a private cache and a fresh directory for each export.

```sh
export BLOOD_OFFLINE=1
blood check --frozen redweft.images redweft.markdown integration
blood lint --frozen redweft.images redweft.markdown integration
blood test --frozen redweft.images redweft.markdown integration press
sample=$(mktemp -d)
blood build integration.watch.main --dev --frozen -o "$sample/watch"
cp -R experiments/astro/images/src experiments/astro/images/public "$sample/"
(cd "$sample" && ./watch first && ./watch second && diff -r first second)
```

The first run reports 10 generated and 0 reused. The second reports 0 generated and 10 reused. The directory comparison prints nothing. Only publish a complete export. Never publish `.cache/watch` or the source directory.

The application supplies a table of permitted remote fixtures and reads bounded regular files. [`render_images`](../../../redweft-markdown/README.md#bind-local-images) passes parsed references to the application. [`responsive`](../../../redweft-images/README.md#render-a-responsive-image) returns typed HTML and the files to register with `StaticSite.asset`. The image package needs only the official Blood `html`, `image` and `svg` packages. No Node process, external codec, browser script or network provider is needed for the Blood build.

## Compare offline

Use the [journal setup and isolation precautions](../README.md#reproduce-the-journal). Run each historical lock in a disposable environment without credentials or external network access. The recorded runs used Ubuntu 26.04, Node 26.15.1, npm 11.21.3, Playwright 1.66.1 and sandboxed headless Chrome 159.0.8154.112. The starting Redweft revision was `b75155221ca66ad9cad2fbb14d2e5b9ae35b7081` plus the changes in this checkout. Both pins used Astro's built-in Markdown handling, `astro:assets`, [constrained layout and breakpoints](astro.config.mjs) and Sharp 0.35.6. The comparison also uses that locked Sharp to change source pixels and generate a large test input.

```sh
node experiments/astro/images/check.mjs
```

Append `baseline` for 7.3.3 or `upgrade` for 7.5.5. For a separate isolated runner, copy the executable from the Blood step and set `WATCH_BINARY` to its absolute path. Point `CAPTURE_DIR` at an existing directory to save `After-watch-320.png` and `After-watch-1024.png` from the native baseline run. The browser intercepts requests to `https://finch.invalid`. No listener is required.

## Observed results

See the new publication at [320 px](../../../tests/astro/watch-320.png) and [1024 px](../../../tests/astro/watch-1024.png).

The [browser checks](visit.mjs) verified each requested URL against its descriptor, decoded the selected resource with Chrome and checked its pixel dimensions and colour. They also checked the rendered box, titles, alternative text, sizes, loading attributes, scrolling, keyboard navigation and horizontal fit. The normal and fallback runs disabled page JavaScript.

| Viewport | DPR | Picture in both builds | Markdown image in both builds |
| --- | --- | --- | --- |
| 320 px | 1 | 320 × 160 | 320 × 200 |
| 320 px | 2 | 640 × 320 | 640 × 400 |
| 1024 px | 1 | 800 × 400 | 640 × 400 |
| 1024 px | 2 | 1600 × 800 | 640 × 400 |

The 1600 × 1000 [coast](src/coast.png) loses 100 pixels at the top and bottom. Blood crops explicitly. Astro uses a centred cover resize. Both declare an 800 × 400 image with `sizes="(min-width: 800px) 800px, 100vw"`, eager loading, synchronous decoding and high fetch priority. The four widths appear on both the WebP source and JPEG fallback. Chrome selected the same widths for JPEG when the test changed the WebP source type to an unsupported MIME type before parsing. This simulates source selection only.

The uncropped [terns](src/terns.png) use a 640 × 400 WebP `img`, `sizes="(min-width: 640px) 640px, 100vw"`, 320w and 640w candidates, lazy loading and asynchronous decoding. In a separate script-enabled check the runner added a 20,000 px gap. Chrome requested only the eager picture before Tab and Enter followed the link. It then loaded and decoded the terns.

| [Build and recovery checks](check.mjs) | Astro 7.3.3 and 7.5.5 | Blood 0.0.25 |
| --- | --- | --- |
| Markdown alternative text | The DOM contained `&amp;` on 7.3.3 and `&` on 7.5.5. | `&` as authored. Both image forms also passed through the same [Markdown and typed component test](../../../tests/src/astro_images.blood). |
| Warm build and pixel edit | Logs reported 10 hits on the unchanged build and 8 after inverting the terns. | Same counts. Both replaced just the two affected image URLs and displayed the changed pixels. A damaged native cache record regenerated one file. |
| Missing file or unreadable metadata | Build exited 1 with `UNRESOLVED_IMPORT` or `NoImageMetadata`. The previous `dist/index.html` was gone. | Exited 1 with `image_missing` or `image_format`. The earlier export remained byte-identical. |
| First 64 bytes of the PNG | Build succeeded. Both `.webp` files contained the 64 original bytes. Chrome rejected both with `EncodingError`. | `image_data` before publication, even when given the previous destination. |
| Valid 2049 × 2048 PNG | Accepted. Chrome decoded all three widths. | `image_size` above 4,194,304 pixels. An additional 8 MiB plus one byte input failed with `image_file`. |
| Restore original source | Rebuilt the original tree with 10 cache hits. | Matched its original tree in a fresh directory. Refused to overwrite an existing export. |
| `https://plates.invalid/terns.png` in Markdown | Unconfigured remote URL passed through without responsive attributes. Playwright fulfilled that exact request from the local PNG. | The fixture map resolved the URL to the same local bytes and reused both variants. An unregistered URL failed before export. |
| Remove the Markdown image and file | Removed both image URLs and variants. | Matched. All eight cover files and the CSS stayed byte-identical in both builds. |

## Boundaries

This is a native port in the checkout. Press retains its own JPEG workflow. The application chooses the source catalogue, cache directory, widths, crop and publication destination. See the [native tests](../../../redweft-images/src/responsive_tests.blood) for additional PNG fallback, transparency, geometry and cache checks. Blood encodes lossless WebP and quality-82 JPEG. File names, bytes and compression ratios differ from Sharp. The comparison makes no speed or size claim.

The native API accepts still PNG and JPEG sources. It supports one optional preferred format and a fallback. It does not interpret Astro code, infer arbitrary remote dimensions, apply EXIF orientation or generate AVIF. Live remote requests, server-side image endpoints and browser engines other than Chrome remain untested.
