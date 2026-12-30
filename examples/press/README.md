# Tidemark Press

Build a small print catalogue in Blood. The home page leads to an exhibition, two print details and a studio journal. All five pages work without JavaScript. A sixth page, a winter proof, stays local.

Use the [workspace prerequisites](../../README.md#quick-start) from a checkout containing this example. Page discovery was added after beta.1. Run these commands at the repository root. The first package fetch needs a network connection.

```sh
blood pkg fetch
export BLOOD_OFFLINE=1
blood build press.main --dev --frozen -o ./build/press
./build/press pages
./build/press page /editions/low-water/ --json
./build/press export ./build/prints
```

The lookup prints one line to stdout and exits 0.

```json
{"version":1,"result":{"source":"editions/low-water.md","path":"/editions/low-water/"}}
```

Use the exact URL, including its last slash. Source paths start in `examples/press/pages`. For example, [the home page](pages/index.md) appears as `index.md`. Run `./build/press page /missing/ --json` for an `unknown_page` error and exit 1. Invalid arguments give `usage` and exit 2. With `--json` last, stdout contains one versioned result or error and stderr stays empty.

## What goes public

[Discovery](../../docs/static-sites.md#find-pages-by-filename) lists Markdown and MDX filenames without reading page bodies. It needs no listener, database or Git checkout. Run `./build/press page /editions/winter/` to find the proof. Then check that `build/prints/editions/winter/` is absent.

[The publication list](public.json) names each source to render. It also supplies the print details and selects the matching SVG by edition ID. The [static export](../../docs/static-sites.md) contains the selected pages, their artwork, the frontispiece and one stylesheet. This example renders only `.md` files. Selecting an MDX file reports `unsupported_page` before the writer creates a directory.

Use a trusted, stable source tree. The [builder](src/book.blood) renders selected Markdown with raw HTML escaped. It copies the chosen artwork as supplied. Review SVG files and links before including them. The [layout](src/layout.blood) gets URLs from the discovered pages. It never needs the filesystem.

The output uses root-relative links. Use the directory as a static site root with directory indexes. Opening a single HTML file directly from disk will not resolve those links. The command refuses an existing output directory. Choose a fresh name for each build.

## Move an edition

In a disposable copy, move [the Low Water essay](pages/editions/low-water.md) from `pages/editions/low-water.md` to `pages/ebb.md` inside this example. Keep the same executable.

1. Run `./build/press page /ebb/ --json`. The source is now `ebb.md`. The old URL returns `unknown_page`.
2. Run `./build/press export ./build/second --json`. It reports `missing_source`. The old selection is stale. The new directory must not exist.
3. Change the source in [public.json](public.json) to `ebb.md`. Keep the edition ID and artwork. Repeat the export. The catalogue now links to `/ebb/`. The original output is unchanged.

Run `blood test --frozen press` and `make cli-press` from the repository root to check the selection and repeat the move in a temporary workspace. The [CLI test](../../tests/src/cli/press.blood) adds a conflicting index, an unlisted graphic and a draft with invalid text. It also retires the prints and checks that the new export drops their pages, links and artwork.
