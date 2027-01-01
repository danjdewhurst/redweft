# Static sites

Use `redweft.StaticSite` to build a directory that a static host can serve.
Only the build machine needs Blood. Choose each public page and asset explicitly.
The writer does not crawl links, enumerate routes or start a listener.

In [Tidemark Press](../examples/press/README.md), look up a print by URL,
move its Markdown file and export a catalogue. The winter proof stays out
of the public directory. For a smaller example you can open from disk,
[export a greeting card](../starter/README.md#export-a-card). The starter
uses the same handlers for its live requests and static files.

## Reuse a site integration

[Add opening hours to a museum and a garden](../experiments/astro/hooks/README.md).
Use `redweft.site_steps` to inspect the plan. Run `StaticSite.integrate` on a
fresh site to contribute pages, assets and generated files. Keep the prior site
until the whole build succeeds. The example also covers a development refresh.

## Build a publication

These additions are available in the development workspace. The beta.3 release does not contain them. Use trusted local sources. Decide which pages are public before you generate HTML, search data, feeds or sitemaps. Each output can reveal a draft.

| Task | Package and entry points |
| --- | --- |
| Load typed records, resolve references and exclude drafts | [redweft.content](../redweft-content/README.md) · `Loader`, `load`, `Collection.query` and `paginate` |
| Validate shared HTML against your own element and attribute rules | [redweft.content](../redweft-content/src/fragment.blood) · `check_fragment` |
| Render a body after reading its frontmatter | [redweft.markdown](../redweft-markdown/src/markdown.blood) · `render` returns HTML and headings |
| Combine text assets in order and register a URL that changes with the bytes | [redweft](../redweft/src/static.blood) · `read_text_assets` and `StaticSite.fingerprinted_asset` |
| Index published articles or main elements | [redweft.search](../redweft-search/src/search.blood) · `index_json` for inspection and `build` for gzip output |
| Resolve titles, links and social previews | [redweft.publication](../redweft-publication/README.md#page-metadata) · `Metadata.child` and `Metadata.head` |
| Write feeds and sitemaps | [redweft.publication](../redweft-publication/src) · `rss`, `sitemap` and `sitemap_index` |
| Render artwork and icons | [redweft.images](../redweft-images/src/images.blood) · `social_card`, `place_crop`, `icon` and `favicon` |
| Resize local PNGs and JPEGs for articles and components | [redweft.images](../redweft-images/README.md#render-a-responsive-image) · `responsive` and [redweft.markdown](../redweft-markdown/README.md#bind-local-images) · `render_images` |

Pass `true` as the second argument to `render` for the [literal MDX subset](../redweft-markdown/src/markdown_tests.blood). Use [`compose`](../redweft-markdown/README.md#compose-block-components) to bind named block components to typed Blood functions. Keep executable JSX, imports and expressions out of the input. Tidemark Press still accepts Markdown only.

[Cape Finch](../experiments/astro/images/README.md) uses a cropped WebP picture with a JPEG fallback and a separate Markdown illustration. Its [generator](../tests/src/astro_images.blood) maps known sources to local files. It caches encoded variants outside each export. The image and Markdown packages need no filesystem or network access.

For interactive search, publish the [browser script](../redweft-search/src/browser.blood) returned by `browser_script()` alongside the compressed index. After the script loads, use `new RedweftSearch({ element: '#search', indexUrl: '/finder.bin' })` with an existing container. The optional Pagefind adapters implement a subset of its API.

### Import selected files from a trusted build

Use [`StaticSite.from_export("dist", ["/notes/", "/notes.css"])`](../redweft/src/static_import.blood) to start a plan with an existing index page and its stylesheet. Each root-relative URL selects one regular file. A trailing slash selects `index.html`. The importer preserves all bytes, including active content. Review every selected output. Keep the build directory and its parents under your control and unchanged during import. The importer rejects symlinks at the root and inside it. It does not scan for extra files, rewrite links or run a compiler.

Add native files to the returned plan before writing a fresh destination. Imports use the [same conflict checks](../redweft/src/static_import_tests.blood) as other assets. The [Astro example](../experiments/astro/static/README.md) exercises this with two independent projects.

### Complex scripts and WOFF2 fonts

The [Redweft fonts](https://github.com/danjdewhurst/redweft-fonts) repository holds two optional packages with native libraries. `redweft.shaping` lays out Arabic, Indic, emoji and vertical text. `redweft.woff2` decodes compressed fonts. Redweft does not depend on them.

## Find pages by filename

In beta.2 and later, `redweft.discover_pages("pages")` returns a list of
`PageRoute` values sorted by URL. Every `source` is relative to `pages`.

| Source | Path |
| --- | --- |
| `index.md` | `/` |
| `prints/index.mdx` | `/prints/` |
| `prints/ebb.md` | `/prints/ebb/` |

Use a trusted directory with UTF-8 filenames. Keep it unchanged while you
build. The scan skips hidden entries, names starting with `_`, symlinks and
files without a lowercase `.md` or `.mdx` extension. Name the root directory
directly. A symlink or a final `/.` or `/..` at the root is an error.

Discovery reads filenames only. Your application chooses the public pages,
checks drafts and renders the content. For example, create `pages/index.md`
and `pages/prints/ebb.mdx`. This program exports just the home page.

```blood
namespace sitegen

pub fn main() -> u8 fails { redweft.Diagnostic, std.sys.IoError } {
    provide { std.sys.Host } {
        let site = redweft.StaticSite.new()
        let pages = try { redweft.discover_pages("pages")? } catch {
            redweft.PageDiagnostic { code, message, .. } => {
                std.sys.Stdio.eprintln("$code  $message")
                return 1
            },
        }
        for page in pages {
            if page.source != "index.md" { continue }
            let home = html"<!doctype html><title>Prints</title><h1>Prints</h1>"
            site.page(page.path, http.Response.html(200, move home))?
        }
        site.write("dist")?
        0
    }
}
```

A `duplicate_page` error names both sources and their shared URL. For
example, keep either `prints.md` or `prints/index.mdx`. Check `source` on
`invalid_page_path` for the file to rename. For `page_root`, check
that the directory exists and meets the root requirements. For
`page_directory`, check read access and UTF-8 filenames under `source`.

## Generate pages from route parameters

In this checkout, use [Tidal studies](../examples/app-pages/README.md) when one source represents several pages. The [app router](../redweft/src/app_pages.blood) is opt-in. Existing `discover_pages` sites keep their filename conventions.

| File under the app root | Example URL | Parameters |
| --- | --- | --- |
| `page.md` | `/` | None |
| `(public)/prints/new/page.md` | `/prints/new/` | None |
| `(public)/prints/[slug]/page.md` | `/prints/ebb/` | `slug = ebb` |
| `archive/[...parts]/page.mdx` | `/archive/2026/july/` | `parts = 2026/july` |
| `help/[[...topic]]/page.md` | `/help/` | Omitted |
| `help/[[...topic]]/page.md` | `/help/inks/paper/` | `topic = inks/paper` |

Call `redweft.discover_app(root)` once on a trusted, stable tree. It records `page.md`, `page.mdx`, ancestor `layout.html` files and optional [boundaries and named slots](app-pages.md). It skips private and hidden entries and symlinks. Route groups in parentheses contribute layouts but no URL segments. Inspect `app.pages` for the relative source, URL pattern and outermost-first layouts. Discovery reads no page text.

The [exporter](../examples/app-pages/src/main.blood) selects the public slugs. Its generation step is equivalent to the following fragment inside a function with filesystem access that propagates `redweft.PageDiagnostic`.

```blood
let app = redweft.discover_app("examples/app-pages/app")?
let params = Map.new<str,str>()
params.insert("slug","ebb")
let hit = app.generate("(public)/prints/[slug]/page.md",params)?
```

Use `app.resolve("/prints/ebb/")` to find the same source and parameters without filesystem access. Supply canonical ASCII paths with leading and trailing slashes and no query or fragment. Literal segments take precedence over single parameters, then catch-alls. A match alone does not establish that a record exists or can be published. Check those decisions before rendering.

Parameter names start with an ASCII letter or underscore and continue with letters, digits or underscores. A catch-all must be last in the URL. Supply its value as slash-separated segments. Omit the optional parameter for an empty tail. Missing, extra, repeated and unsafe values fail. A generated URL reserved by a more specific page fails with `shadowed_page` and both source names. Equivalent patterns fail with `duplicate_page` even across groups.

Render the selected source using the application's own content rules. Call `hit.wrap(root, move body)` with typed HTML and the same root. Each [trusted layout](../redweft/src/app_layout.blood) must contain one literal `<!--children-->` marker in HTML content. Layouts are raw markup. Keep untrusted text in escaped Blood HTML expressions. Pass the result to `StaticSite.page` at `hit.path`. No browser runtime is required.

## Check page metadata

Use the optional [redweft.content package](../redweft-content/package.blood)
to read YAML frontmatter. It needs no capabilities. A project that uses only
`redweft` does not pull in the YAML parser.

For a standalone project, add this entry to `deps` in `package.blood`.
Use the [same tag](versions.md#supported-source) for any other Redweft packages.

```blood
Dep {
    name: "redweft.content"
    source: .Git { url: "https://github.com/danjdewhurst/redweft.git", tag: "v0.1.0-beta.3", path: "redweft-content" }
    caps: []
}
```

Run `blood pkg lock` online. Check the tag and commit with
`blood pkg info redweft.content --frozen --json`. A reader that only parses
strings can use this package alone. The next example also uses `redweft`
to find files.

Start in a fresh directory with one file, `pages/prints/ebb.mdx`.
Give it this text.

```markdown
---
title: Low tide
tags: [ink, paper]
draft: true
---
A print in two colours.
```

In a workspace package that depends on `redweft` and `redweft.content`,
this program lists the titles selected for publication. Change `draft`
to `false` and run it again to see `/prints/ebb/  Low tide`.

```blood
namespace titles

pub fn main() -> u8 fails { std.sys.IoError } {
    provide { std.sys.Host } {
        let output = ""
        try {
            for route in redweft.discover_pages("pages")? {
                let text = std.sys.Fs.read_text("pages/${route.source}") ?? {
                    std.sys.Stdio.eprintln("page_read  Check access and UTF-8 in ${route.source}.")
                    return 1
                }
                let page = redweft.content.frontmatter(route.source, text)?
                let title = page.text("title")?
                if page.optional_bool("draft")? ?? false { continue }
                output.push("${route.path}  $title\n")
            }
        } catch {
            redweft.PageDiagnostic { code, message, .. } => {
                std.sys.Stdio.eprintln("$code  $message")
                return 1
            },
            redweft.content.Diagnostic { code, message, .. } => {
                std.sys.Stdio.eprintln("$code  $message")
                return 1
            },
        }
        std.sys.Stdio.write_out(output)?
        0
    }
}
```

The reader accepts one mapping between `---` lines. Keep the header within
256 KiB, 8,192 YAML nodes and 32 levels of nesting. Use text keys and literal
values. Duplicate keys, aliases, anchors and explicit YAML tags are errors.
`page.body` preserves everything after the closing line, including line
endings. The reader does not render Markdown or evaluate MDX.

Use `text` and `strings` for required text and lists of text. Use
`optional_text`, `optional_bool` and `optional_integer` for optional fields.
Only a missing field returns `.None`. For example, `draft: "false"` fails
with `frontmatter_type` on `draft`. Use the boolean `draft: false` instead.
Each error includes the relative source name. A missing required field
returns `frontmatter_required`.

## Render and publish a collection

These additions require the current workspace. The beta.3 release predates them.
Add only the packages you use to your application's dependencies. Each accepts
`caps: []` and works on data supplied by the application.

| Workspace package | Input | Output |
| --- | --- | --- |
| [redweft.markdown](../redweft-markdown/README.md) | Trusted Markdown body after front matter removal | HTML and a heading outline |
| [redweft.search](../redweft-search/README.md) | Public page paths, titles and rendered HTML | Filterable, sortable JSON or gzip index and optional browser controls |
| [redweft.images](../redweft-images/README.md) | PNG, JPEG, trusted SVG, static or variable TrueType fonts and RGBA images | Responsive images, social cards, PNG icons and ICO favicons |
| [redweft.publication](../redweft-publication/README.md) | Page metadata, ordered feed items or public URLs | HTML head elements, RSS, a sitemap or a sitemap index |

Select published records before building any of these outputs. Use the same
path for the page, search entry, feed item and sitemap. The
[guide move test](../tests/src/static_content.blood) checks that the previous
URL disappears and links inside the feed still resolve.

### Check shared HTML fragments

For trusted HTML kept alongside your content, pass the file name, source text
and a `redweft.content.FragmentRules` value to `redweft.content.check_fragment`.
The element callback chooses the permitted names and whether each requires
a self-closing tag. The attribute callback receives the element name, key,
literal value and a flag for an explicit value. It decides which attributes,
links and boolean flags the application accepts.

The [fragment test](../redweft-content/src/fragment_tests.blood) shows a small
vocabulary. The checker requires balanced elements and rejects duplicate
attributes, unquoted values, braces, comments and text outside the roots.
A failure reports `fragment_invalid`, the file and a byte offset.
Use this to catch editing errors in reviewed files. It does not decode
entities or sanitise untrusted HTML.

### Publish browser assets

To give a stylesheet a new URL when its bytes change, register it before
rendering the page. Use the returned path in the stylesheet link.

```blood
let site = redweft.StaticSite.new()
let css = redweft.read_text_assets(["styles/base.css", "styles/print.css"])?
let path = site.fingerprinted_asset("/assets/site", "css", move css)?
```

Read files with an explicit filesystem provider. The reader joins UTF-8
files in the supplied order with a newline. A single file keeps its exact
bytes. Empty lists and blank files fail with `empty_asset_list` and
`empty_asset`. Supply ready-to-serve CSS with paths valid at the output URL.
Use one self-contained module for JavaScript. The reader does not resolve
imports or rewrite paths.

Supply a root-relative stem and an alphanumeric extension without the dot.
The filename includes the first 16 hexadecimal digits of the SHA-256 digest.
The usual asset collision checks apply. This method takes finished bytes.
The application chooses how to compile or bundle assets.

## Build a page

The page examples use the workspace versions of `redweft`, `http` and `html`.
See the [site package](../site/package.blood) for the dependencies.
Run the executable from a directory where `dist` does not exist.

```blood
namespace sitegen

pub fn main() fails { redweft.Diagnostic, std.sys.IoError } {
    provide { std.sys.Host } {
        let site = redweft.StaticSite.new()
        let home = html"<!doctype html><title>Garden</title><h1>Garden</h1>"
        site.page("/", http.Response.html(200, move home))?
        site.write("dist")?
    }
}
```

To reuse an application's offline GET handler, pass its response directly,
for example `site.page("/about/", fixture(.Get, "/about/"))?`. Use public
build data. Each visitor gets the same bytes. Forms that submit data still
need a live endpoint.

In this checkout, `StaticSite.page` rejects `Set-Cookie` and the
`Cache-Control` directives `private` and `no-store` with
`private_static_response`. Export a separate public render. Keep
[session data](app-pages.md#request-scoped-sessions) out of all public files.
Assets and imported bytes carry no response headers to check.

Add files before calling `write`. For example,
`site.asset("/style.css", std.sys.Fs.read("style.css")?)?` copies a stylesheet.
The generator holds all pages and assets in memory until you write them.

| Call | Output under the chosen directory |
| --- | --- |
| `page("/", …)` | `index.html` |
| `page("/about", …)` or `page("/about/", …)` | `about/index.html` |
| `page("/404.html", …)` | `404.html` |
| `asset("/images/logo.png", …)` | `images/logo.png` |

## Inspect a build in memory

With Redweft beta.3 or later, use `site.lookup("/about/")` to
borrow the bytes for `/about/index.html` before writing any files. Pass a
root-relative path without the query string. A trailing slash selects
`index.html`. Other paths must match exactly. A miss returns `.None`.
Lookup never decodes a URL or opens a file.

Use `previous.same_files(next)` to compare all output paths and bytes.
The order in which you added them makes no difference. [Tidemark Press](../examples/press/README.md#refresh-while-editing)
keeps the last successful build when the next one fails. Its local server
adds a refresh script when sending HTML. The exported files stay unchanged.

## Link a page's styles and modules

Use a shared `redweft.AssetBundle` for explicitly registered source bytes.
Collect the entry stylesheets, scripts and scoped class names in a fresh
`redweft.PageAssets` for each document. The [field guide](../experiments/page-assets/README.md)
shows how to resolve local dependencies, preserve styles in layout order
and remove unused assets on a fresh build. These helpers are available in
this checkout. Precompile syntax outside the documented subset.

## Load web fonts by page

[Tide FM](../experiments/fonts/README.md) shares a text font across two
pages. Only the schedule loads the clock numerals. In this checkout, register
trusted WOFF2 files with `AssetBundle.add`. Call `page.font_class` with a
`redweft.WebFont` and apply the returned class to your HTML. Set `preload`
on the faces needed immediately. Call `assets.head(page)` after rendering
the components so the preload links and CSS use the same fingerprinted URLs.

Supply prebuilt subsets and local fallback metrics explicitly. The planner
reads no files and contacts no provider. Include the font licences in your
export.

[Client-side navigation](#enable-client-side-navigation) keeps the first page's
stylesheets. Pages with different fonts have two choices. Call
`page.font_class` for every family on each page, and set `preload` only where
the page needs the font. Without a preload, a browser downloads a font only
when text uses it. Or give the pages different `data-redweft-navigation`
values, so a visit between them loads the document. Tide FM [measures
both](../experiments/fonts/README.md#live-routes-and-soft-navigation).

## Load a script on one page

[Compare inks in Tidemark Press](../examples/press/README.md#compare-inks) with the beta.3 example.
The [builder](../examples/press/src/book.blood) checks the publication setting
and counts the prints after it removes drafts. That one decision controls both
the files it adds with `site.asset` and the [catalogue markup](../examples/press/src/layout.blood).
The HTML includes the ink names. The deferred script enables a compact view
only when the comparison styles are available.

Keep ordinary links between pages that have different startup scripts.

## Schedule scripts across visits

For pages with a [shared layout](app-navigation.md), this checkout provides
an optional [`redweft.ScriptPlan`](../redweft/src/scripts.blood). The
[Harbour lights builder](../tests/src/page_scripts.blood) registers local
classic scripts and named functions once for the shell. Each page selects
the entries it needs. The navigation script alone never activates them.

For example, these lines belong inside a Blood build with a `StaticSite`
called `site`. Publish the two local files and your entry module alongside
the generated loader.

```blood
let plan = redweft.ScriptPlan.new()
plan.add("base", .Early, .Local { path: "/signals/base.js" })?
plan.add("notes", .Interactive, .Local { path: "/signals/notes.js" }, "base")?
plan.add("seal", .Idle, .Inline)?
site.asset("/loader.js", std.bytes.of_str(plan.loader()))?
let notes = plan.marker("notes")?
let seal = plan.marker("seal")?
```

Place `$notes` in a persistent layout and `$seal` in the outlet that needs it.
Each marker is an inert `template` with one ID. Use ASCII letters, digits,
hyphens or underscores. Register each ID and each root-relative `.js` path
only once. Keep the plan, scripts and callbacks under application control.
A marker can select any registered page entry. Never grant permissions
through a marker or copy code or URLs from a fetched document.

Load the same [entry module](../experiments/next/scripts/init.js) in every
compatible document. Import `watchScripts` from the generated loader and
call it once with a `Map` of IDs to callbacks. An inline entry requires an
`inline()` function in that map. No inline source text goes into the HTML.

- `.Early` runs in registration order without a marker. Await `watchScripts`
  before starting application code that needs this phase to finish.
- `.Interactive` starts for a mounted marker after the early phase. An
  optional fourth argument names an earlier registration, either early
  or interactive. The loader runs that prerequisite even without its own
  marker. Other scripts can run concurrently.
- `.Idle` waits for window load and a browser idle callback. It uses a timer
  if the browser lacks `requestIdleCallback`. Removing the marker during
  navigation cancels pending idle work.

For a local file, `onLoad()` runs once when the browser reports a successful
load. Check that the script installed its feature before enabling a control.
A runtime exception in a classic script can still produce a load event.
`onReady(marker, signal)` runs on each live mount after a successful load or
inline function. Use `{ signal }` when attaching listeners. The loader aborts
the signal when a swap removes the marker. A retained marker keeps its
listeners. A started download can finish after the page has gone away. If
a page leaves while a prerequisite is loading, its own script does not start.
The loader looks for markers after a visit and when a dialog opens or closes.
A marker in a [streamed region](streaming.md) waits for the next of those
events, so keep markers outside those regions.

A failed early script calls `onError()` and blocks the remaining early scripts.
A failed file, rejected inline function or blocked prerequisite calls
`onError(marker, signal)` on each affected page mount. Independent scripts
can still run. The document remembers failures until reload. A missing
inline function and an error in a callback go to `window.onerror`. Keep the
original links and text usable without these enhancements. See the
[browser checks and limits](../experiments/next/scripts/README.md).

## Load a widget independently

In this checkout, [Ink room](../experiments/astro/islands/README.md)
enhances individual forms when the page loads, the browser is idle, a form
enters the viewport or a media query matches. A client-only widget can
replace a fallback link. Give `redweft.island` typed HTML and a dedicated
public props value. Anyone can read or change the serialised data.

Serve `redweft.island_script()` as a module. Its [entry
point](../experiments/astro/islands/widgets/room.js) maps names to imports.
The [print guide](../tests/src/astro_islands.blood) needs no scripts. The
order page still leads to the guide if scripts fail. Run
`node experiments/astro/islands/check.mjs` after the [offline
setup](../experiments/astro/islands/README.md#reproduce) to check both pins.

## Personalise a region of a static page

Give `redweft.server_island` a local GET URL and a fallback link. Only put
public information in the URL and the shell. Publish
`redweft.server_island_script()` as a module. The endpoint must authorise
each request before it returns `redweft.fragment_response`. Give it trusted
HTML with escaped values. A failed request leaves the fallback in place.

[Bay Ferry](../experiments/astro/server-islands/README.md) uses two typed
handlers. The pass and locker can arrive in either order. The static site
alone provides the fallback links. The private responses need a runtime.

## Enable client-side navigation

Static exports use ordinary links by default. To swap pages in the browser,
publish `redweft.navigation_script()` as an asset and load it with `defer`.
Mark the pages that share styles and startup scripts with the same
`data-redweft-navigation` value. Change the value when those assets change.
The script requires Redweft beta.2 or later.

```blood
namespace sitegen

priv fn garden(title: str, next: str, label: str) -> http.Response {
    let page = html"""
    <!doctype html>
    <html lang="en" data-redweft-navigation="garden-1">
    <head>
      <title>$title</title>
      <script src="/navigation.js" defer></script>
    </head>
    <body>
      <main><h1>$title</h1><a href="$next">$label</a></main>
    </body>
    </html>
    """
    http.Response.html(200, move page)
}

pub fn main() fails { redweft.Diagnostic, std.sys.IoError } {
    provide { std.sys.Host } {
        let site = redweft.StaticSite.new()
        site.page("/", garden("Garden", "/seeds/", "Choose seeds"))?
        site.page("/seeds/", garden("Seeds", "/", "Back to the garden"))?
        site.asset("/navigation.js", std.bytes.of_str(redweft.navigation_script()))?
        site.write("dist")?
    }
}
```

Serve `dist` over HTTP or HTTPS. Follow **Choose seeds**, then go Back.
The browser keeps the document, updates the title and restores the garden's
scroll position. With JavaScript off or without the required Navigation and
AbortSignal APIs, the same links load complete pages.

Use speculative navigation only for public static pages that are safe to
fetch before a click. Pointer intent or keyboard focus can start a same-origin
GET. Use `data-redweft-no-prefetch` to wait for activation. Set
`data-redweft-reload` on a link or its container to skip both prefetch and
swapping. Downloads, external links and modified clicks keep their usual
behaviour. Failed fetches and incompatible pages use native navigation. An
[error page of the same shell](app-navigation.md#show-an-error-during-a-visit)
replaces the page.
See [public outlet reuse](app-navigation.md#reuse-a-public-outlet) for
an opt-in response policy and invalidation after writes.

Back and Forward can change the address before the next page arrives.
Redweft disables the old controls while their links and forms would use
the wrong address. A document retry that returns 204 or a download can
leave this state in place. To offer a way back, give the root element
a localised button label, for example
`<html data-redweft-navigation="garden-1" data-redweft-return="Return to the garden">`.
If a traversal fetch fails, the button appears in a modal during the retry.
Press the button or Escape to return to the mounted entry. This requires
a valid entry in the same document. See [Motion notes](../experiments/astro/navigation/README.md#failure-and-recovery).

The router replaces the body, HTML attributes and page metadata. It keeps
stylesheets and startup scripts. It does not rerun page scripts. Run setup
once on initial load, then listen on `document` for these events.

- Use `redweft:before-swap` to clean up listeners and apply preferences to
  `event.newDocument`. The `event.navigationType` is `push`, `traverse` or
  `refresh`.
- Use `redweft:after-swap` to initialise the new body before focus and scroll
  restoration. The router focuses the fragment target or `main` and skips
  the view transition when the reader prefers reduced motion.

To check the exported script with Chrome, install Playwright for your test
runner. From the repository root, run
`node tests/navigation.cjs /absolute/path/to/dist/navigation.js`.
The [browser tests](../tests/navigation.cjs) use local fixtures and open no port.

## Stage a rebuild

For a site you can regenerate, `site.write_staged("stage/output")?` writes
directly to a new directory under an existing private staging directory.
It skips the disk syncs that `write` performs for every file. The staging
parent keeps the unfinished build private. Files use mode `0644` subject
to your umask. Check that your web server can read the finished tree before
swapping it into place. After a power loss, rebuild from source.

Keep two complete exports for a rollback. On Linux, point a temporary
symlink at the checked directory. Rename that link over the active link
in the same parent directory. To roll back, repeat with the previous
directory. Each switch replaces one link. A browser loading several
files across a switch can still see both versions.

The [Press rehearsal](workspace.md#check-a-clean-installation-and-rollback)
compares filenames and bytes before switching. It checks the restored
site against the original, including the removal of newer images.
Keep the [standalone application](../examples/press/README.md#install-a-standalone-copy)
and all source files outside the public directory.

## Combine public files and request-time routes

[Build the Bramble Line timetable](../experiments/astro/platform/README.md) to
serve a static station guide beside a live train and two API methods. In this
checkout, `redweft.Deployment.new` combines a `StaticSite` and an
`http.ApiContract`. Inspect `manifest()` before writing a release. Keep the
executable and manifest outside `public`. Use `Deployment.open` with the same
runtime declarations before serving an immutable release. This example runs
on loopback. Public hosting still depends on
[production verification](https://github.com/danjdewhurst/redweft/issues/262).

An exported file has no method or header rules. Give a separate host [an explicit list of URLs and headers](../experiments/endpoints/README.md#serve-a-prerendered-file), and refuse every method except GET and HEAD.

## Check a build

- `invalid_static_response` means a page needs an HTTP 200 `text/html`
  response with the full body. Use GET. A HEAD response can declare a
  length without supplying the bytes. Set headers, redirects and the 404
  status on the host.
- `invalid_static_path` means the URL must start with a slash and use ASCII
  letters, digits, dots, hyphens, underscores or tildes in each segment.
  Empty segments, `.`, `..`, queries, fragments and percent escapes are rejected.
- `static_conflict` means two outputs need the same file, or a file blocks
  a directory. Check the final paths, including generated `index.html` names.
- `static_output_exists` protects an existing directory. Write to a fresh
  directory under an existing parent. Publish only after `write` succeeds.

See the [release site build](../site/README.md) for a working example with
versioned guides, binary assets and an offline build command.
