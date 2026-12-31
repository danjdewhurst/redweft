# Tidemark Press

Build a small print catalogue in Blood. The home page leads to an exhibition, two print details and a studio journal. All five pages work without JavaScript. A sixth page, a winter proof, stays local.

Use the [workspace prerequisites](../../README.md#quick-start) and the beta.3 example. Run these commands at the repository root. The first package fetch needs a network connection. If you have an older copy, [move your beta.2 catalogue](#move-a-beta2-catalogue) first.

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

## Refresh while editing

With the current checkout and the binary above, run `./build/press dev`. Open the printed loopback URL in two tabs. Keep the home page in one tab and follow **Low Water** in the other. Only this command starts a server. It accepts no options. Stop it with Ctrl+C.

1. In a disposable copy, change `title: Low Water` to `title: Ebb Tide` in [the essay](pages/editions/low-water.md). Save it. Both tabs should show **Ebb Tide**.
2. Change `run: 35` to `run: -1`. The terminal names the field and the file. Reload either tab. The previous edition stays available.
3. Set `run: 36` and save. The print run updates on both pages. Restore the original values when you finish.

The [local server](src/dev.blood) builds the public selection in memory before it prints a URL. If that first build fails, correct the error and start it again. A browser with JavaScript checks for changes about once a second. With JavaScript off, reload the page yourself. A successful [move](#move-an-edition) leaves a 404 at the old address. Keep that tab open to see it recover if you move the page back.

Each check scans page names and compares the selected files, including the PNG, with the bytes used for the last build. Unchanged inputs skip rendering and image encoding. Change the colour of `.detail h1` in [press.css](assets/press.css). The browser replaces this stylesheet in place. A changed or removed HTML page reloads its own tab. Images, scripts, removed stylesheets and missed updates can reload all open pages. See the [shared development server and mixed example](../../experiments/astro/development/README.md) for the exact limits.

Restart after recompiling Blood code. Other programs on this machine can read the local site. Keep private material out of the public selection, including the last successful build.

## What goes public

[Discovery](../../docs/static-sites.md#find-pages-by-filename) lists Markdown and MDX filenames without reading page bodies. It needs no listener, database or Git checkout. Run `./build/press page /editions/winter/` to find the proof. Then check that `build/prints/editions/winter/` is absent.

[The publication list](public.json) names the home page, catalogue and studio journal. Give these three pages plain Markdown. Reserve a first line of `---` for edition headers. The `editions` array lists Markdown paths in display order. The first published print appears on the home page. By default the [static export](../../docs/static-sites.md) contains the selected pages, their artwork, the frontispiece and one stylesheet. Selecting an MDX file reports `unsupported_page` before the writer creates a directory.

Use a trusted, stable source tree. The [builder](src/book.blood) renders selected Markdown with raw HTML escaped. It copies the frontispiece and edition SVGs as supplied. Review SVG files and links before including them. The [layout](src/layout.blood) gets page URLs from discovery and studio image URLs from the [image builder](src/artwork.blood). It never needs the filesystem.

The output uses root-relative links. Use the directory as a static site root with directory indexes. Opening a single HTML file directly from disk will not resolve those links. The command refuses an existing output directory. Choose a fresh name for each build.

## Install a standalone copy

To build a copy, use the [workspace tools](../../docs/workspace.md#tests), GNU tar, gzip and Coreutils. Keep the license and notice files beside the Blood 0.0.25 compiler. After fetching the locked packages, run `make press-bundle` at the root of a complete Git checkout. This builds the **committed** example at `HEAD` offline. Local edits stay out. Move any previous `build/press-bundle` aside first.

To run the copy, use Linux x86-64 with the same CPU and glibc support as the build host. We tested Ubuntu 26.04 on AMD Ryzen 7 3800X with glibc 2.43. That executable needs the Linux loader and `libc.so.6` with symbols through `GLIBC_2.42`. A different build host can change this requirement. The install uses GNU tar, gzip, Coreutils and `cmp`. It needs neither Git nor Blood.

Create a private directory with an empty `first/` inside. Put the archive from `build/press-bundle` in `first/`. Get `VERSION` and the `.sha256` file from the trusted builder and put them alongside it. The checksum detects damage. It cannot protect you if someone replaces both the archive and the checksum.

From the private directory, check the archive and the build identity before running the CLI.

```sh
(
  set -eu
  cd first
  unset TAR_OPTIONS GZIP
  archive=tidemark-press-linux-x86_64.tar.gz
  sha256sum -c "$archive.sha256"
  cat VERSION
  mkdir studio
  tar -xzf "$archive" -C studio
  cmp VERSION studio/VERSION
  cd studio
  ./press page /editions/low-water/ --json
  ./press export ../prints
)
```

Two commits can have the same Redweft version. `VERSION` records the full source commit as well. The `1` in the lookup identifies the JSON format.

### Switch builds and roll back

Check the five pages under `first/prints/`. The winter proof must be absent. Keep the archive, draft and working files private. Use only `current/prints/` as the static root.

```sh
(
  set -eu
  ln -sT first next
  mv -T next current
  readlink current
  cd current/studio
  ./press pages
)
```

To update, repeat the install and checks in a fresh `second/` with its own three files. If a check fails, leave `current` alone. On success, run `ln -sT second next && mv -T next current`. To roll back, run the block above again. A single rename [switches both directories](../../docs/static-sites.md#stage-a-rebuild). If interrupted, check `readlink current` and move any leftover `next` link aside before retrying. The [offline rehearsal](../../docs/workspace.md#check-a-clean-installation-and-rollback) tests both directions from a source checkout.

## Compare inks

Which ink do both prints use? In a disposable copy, add `"compare_inks": true,` just below the opening brace in [public.json](public.json). Keep both sample editions. Run `./build/press dev` and open **Editions**.

1. Tab to **Compare inks** and press Enter. The large prints become compact rows. Both list vermilion.
2. Press Space to return to the gallery. Follow either print to read its essay.
3. Return to **Editions**. Disable JavaScript and reload. Both cards list their inks. All links still work.

Stop the server. Run `./build/press export ./build/compare`. Only the catalogue loads the [script](assets/compare-inks.js) and [stylesheet](assets/compare-inks.css). The ink names come from the [same cards](src/layout.blood) in both views. If either asset fails to load, the names stay visible and the button stays hidden.

With the [browser test setup](../../docs/workspace.md#check-the-browser-scripts), run `node tests/press.cjs ./build/compare --compare` to check the export offline. The test follows every link without JavaScript, checks which pages request the assets and blocks each asset in turn.

Remove the setting before continuing. If it is absent or `false`, or fewer than two published prints remain, the builder skips both files. With comparison active, a missing source file gives `site_io` before any output is written.

## Choose studio image sizes

Open `build/prints/studio/index.html` in a text editor. The `srcset` lists four JPEGs made from [one workbench illustration](assets/bench.png). The browser uses `sizes` and the screen density to pick a file. Keep `sizes` in step with the [studio column](assets/press.css) when you change the layout. The source PNG stays local.

In a disposable copy, set `studio_widths` in [public.json](public.json) to `[300, 450]`. Run `./build/press export ./build/small --json`. Look for just two JPEGs, `bench-300.jpg` and `bench-450.jpg`. The studio page uses the 450-pixel image for `src`. Restore the list before following the rest of this guide.

- Choose one to six increasing whole numbers from 1 to the width of the original. The fallback is the first width of at least 640 pixels, or the largest available. Omitting the field or using `null` requests only 640 pixels.
- To replace the illustration, use a square PNG up to 1280 pixels wide, 6 MiB and 128 chunks. Omit the alpha channel and transparency. Press checks chunk checksums and uses Blood’s PNG decoder, which displays missing palette entries as black. Adjust the widths, alternative text and caption to match.
- Try `[300, 300]` with a fresh destination. Expect exit 1 and `image_widths` with the field and file name. A truncated PNG can give `image_data`. In either case the writer leaves previous exports intact and creates no new directory. You can still run `./build/press page /studio/`.

## Edit the collection

Open [Low Water](pages/editions/low-water.md). The [frontmatter reader](../../docs/static-sites.md#check-page-metadata) reads the YAML between the two `---` lines. Only the essay below them goes to the Markdown renderer.

```yaml
---
id: low-water
title: Low Water
alt: A curlew beside a blue channel under an orange sun
run: 35
inks: Yellow ochre, vermilion and indigo
---
```

| Field | What to enter |
| --- | --- |
| `id` | A name unique among published prints. Use lowercase ASCII letters and hyphens. It selects `assets/<id>.svg`. The frontispiece reserves `estuary` and the CLI reserves `--json`. |
| `title`, `alt`, `inks` | A nonempty line of text for each field. Omit ASCII control characters. Describe the artwork in `alt`. |
| `run` | A positive integer that fits in a signed 64-bit value. |
| `draft` | Optional. Set it to `true` to omit the print, its links and its artwork, even when listed. Use unquoted `false` or omit the field to publish a listed print. |

In a disposable copy, put `"editions/winter.md"` first and `"editions/night-ferry.md"` second in `editions`. Keep `"editions/low-water.md"` last. Export to a fresh directory. [Winter](pages/editions/winter.md) is a draft, so Night Ferry now leads both the home page and the catalogue. A draft needs no other fields or SVG.

Now change `run: 24` to `run: -1` in [Night Ferry](pages/editions/night-ferry.md). Run `./build/press export ./build/check --json`. Expect exit 1, no new directory and an `edition_run` error with `source`, `field` and a suggested fix. Restore the original files before the preview.

### Move a beta.2 catalogue

Keep a copy of your [beta.2 catalogue](https://github.com/danjdewhurst/redweft/tree/v0.1.0-beta.2/examples/press). Bring the content into a fresh beta.3 checkout. Keep the new [studio image](assets/bench.png) and [stylesheet](assets/press.css).

1. For each print in the old `public.json`, open the Markdown file named by `source`. Add a [YAML header](#edit-the-collection) above the essay. Keep the JSON double quotes around the values of `id`, `title`, `alt` and `inks`. Write `run` as an unquoted positive integer within the range above.
2. In `editions`, replace each object with just its source string, such as `"editions/low-water.md"`. Preserve the order and filenames. Copy the matching SVGs. If you used `--json` as an ID, rename it and its SVG.
3. If the home page, catalogue or journal starts with a `---` horizontal rule, change that line to `***`.
4. Run the build commands at the top of this guide. Export to a fresh directory. Follow the catalogue links and compare each print’s title, artwork, run and inks with the original. Check the [draft exclusion](#what-goes-public).

For example, write `inks: "Red #2, indigo & gold"`. Without the quotes, YAML treats the rest of the line after `Red` as a comment. The export succeeds but lists only one ink.

An old list of objects gives `invalid_publication`. A missing `assets/bench.png` gives `site_io`. Without `studio_widths`, the export includes just the 640-pixel JPEG. [Choose more sizes](#choose-studio-image-sizes) for different screens.

## Preview an edition

The home page and catalogue use the same [Blood component](src/layout.blood). With no published prints, the home page keeps the frontispiece and drops the feature.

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

Edit the title in `ink.json`. All three strings must be nonempty single lines without ASCII control characters. Use a positive integer for `run`. The four fields are required. Extra fields fail with `preview_input`. The ID selects a published print. Its source, link and artwork stay fixed. Preview ignores drafts. If no published print has that ID, it reports `unknown_edition`.

Write the edited preview to a fresh directory. Every preview page says **Local preview**. Keep the directory private. Check that a fresh public export matches the first one, even with the edited JSON beside it.

```sh
preview="$sample/second"
./build/press preview low-water "$sample/ink.json" "$preview"
./build/press export "$sample/public"
diff -r ./build/prints "$sample/public"
```

### Check the layout offline

With the [browser test setup](../../docs/workspace.md#check-the-browser-scripts), run `make browser-press` to [check](../../tests/press.cjs) a fresh export of the original selection. It reads the exported files directly and opens no port. To check the latest preview, pass the edited file as the second argument. The check then expects that Low Water title on both cards and the detail page.

```sh
node tests/press.cjs "$preview" "$sample/ink.json"
```

The check uses the keyboard with JavaScript disabled at 320, 768 and 1440 pixels. It follows the featured print, checks focus and activates both scroll links. It injects four CSS mistakes in memory. Each must report the page, viewport and affected element for overflow, a clipped title, a hidden title or overlapping links.

With the original widths, the check also opens the studio at single and double density. It checks that Chrome requests one JPEG and decodes it at the expected dimensions. A separate pass removes `srcset` to exercise the 640-pixel fallback.

## Move an edition

In a disposable copy, move [the Low Water essay](pages/editions/low-water.md) from `pages/editions/low-water.md` to `pages/ebb.md` inside this example. Keep the same executable.

1. Run `./build/press page /ebb/ --json`. The source is now `ebb.md`. The old URL returns `unknown_page`.
2. Run `./build/press export ./build/second --json`. It reports `missing_source`. The old selection is stale. The new directory must not exist.
3. Change the source in [public.json](public.json) to `ebb.md`. Keep the edition ID and artwork. Repeat the export. The home page and catalogue now link to `/ebb/`. The original output is unchanged.

Run `blood test --frozen examples/press` and `make cli-press` from the repository root to check the selection and repeat the move in a temporary workspace. The [CLI test](../../tests/src/cli/press.blood) adds a conflicting index, an unlisted graphic and a draft with invalid text. It also retires the prints and checks that the new export drops their pages, links and artwork. The [server test](../../tests/src/cli/press_dev.blood) needs IPv4 loopback.

With the [browser test setup](../../docs/workspace.md#check-the-browser-scripts), run `make browser-press-dev` to repeat the edits in Chrome. The [test](../../tests/press-dev.cjs) copies the example into a temporary directory and starts its own loopback server. It checks manual refresh, a renamed page, a stylesheet swap, a script reload and recovery from broken inputs.
