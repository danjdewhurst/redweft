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

## Preview an edition

The home page features the first selected print. The catalogue uses the same [Blood component](src/layout.blood) for every print. With no prints selected, the home page keeps the frontispiece and drops the feature.

Use Blood to find the component and its callers. The same lookup finds an HTTP handler in [Desk](../desk/src/projects.blood).

```sh
blood map --frozen --json press.edition_card desk.ProjectsLive
blood show --frozen --callers press.edition_card
```

Expect `press.home` and `press.cover`. To try a longer title in both places, use the binary you built above. Give it a temporary file with sample data.

```sh
sample=$(mktemp -d) || exit 1
cat > "$sample/ink.json" <<'JSON'
{
  "title": "The Curlew & the Creek",
  "alt": "A curlew wading in a sunlit channel",
  "run": 18,
  "inks": "Indigo, ochre and burnt orange"
}
JSON
preview="$sample/first"
./build/press preview low-water "$sample/ink.json" "$preview" --json
grep -F 'The Curlew &amp; the Creek' "$preview/index.html"
```

Edit the title in `ink.json`. All three strings must be nonempty single lines without ASCII control characters. Use a positive integer for `run`. The four fields are required. Extra fields fail with `preview_input`. The ID selects an existing edition. Its source, link and artwork stay fixed.

Write the edited preview to a fresh directory. Every preview page says **Local preview**. Keep the directory private. Check that a fresh public export matches the first one, even with the edited JSON beside it.

```sh
preview="$sample/second"
./build/press preview low-water "$sample/ink.json" "$preview"
./build/press export "$sample/public"
diff -r ./build/prints "$sample/public"
```

### Check the layout offline

With Chrome, Node.js and `playwright-core` available to the test runner, run the [browser check](../../tests/press.cjs) on the original selection and the latest preview. It reads the exported files directly and opens no port. Pass the edited file as the second argument to check the Low Water title on both cards and the detail page.

```sh
node tests/press.cjs ./build/prints
node tests/press.cjs "$preview" "$sample/ink.json"
```

The check uses the keyboard with JavaScript disabled at 320, 768 and 1440 pixels. It follows the featured print, checks focus and activates both scroll links. It injects four CSS mistakes in memory. Each must report the page, viewport and affected element for overflow, a clipped title, a hidden title or overlapping links.

## Move an edition

In a disposable copy, move [the Low Water essay](pages/editions/low-water.md) from `pages/editions/low-water.md` to `pages/ebb.md` inside this example. Keep the same executable.

1. Run `./build/press page /ebb/ --json`. The source is now `ebb.md`. The old URL returns `unknown_page`.
2. Run `./build/press export ./build/second --json`. It reports `missing_source`. The old selection is stale. The new directory must not exist.
3. Change the source in [public.json](public.json) to `ebb.md`. Keep the edition ID and artwork. Repeat the export. The home page and catalogue now link to `/ebb/`. The original output is unchanged.

Run `blood test --frozen press` and `make cli-press` from the repository root to check the selection and repeat the move in a temporary workspace. The [CLI test](../../tests/src/cli/press.blood) adds a conflicting index, an unlisted graphic and a draft with invalid text. It also retires the prints and checks that the new export drops their pages, links and artwork.
