# Static sites

Use `redweft.StaticSite` to build a directory that a static host can serve.
Only the build machine needs Blood. Choose each public page and asset explicitly.
The writer does not crawl links, enumerate routes or start a listener.

In [Tidemark Press](../examples/press/README.md), look up a print by URL,
move its Markdown file and export a catalogue. The winter proof stays out
of the public directory. For a smaller example you can open from disk,
[export a greeting card](../starter/README.md#export-a-card). The starter
uses the same handlers for its live requests and static files.

## Build a publication

These additions are available in the development workspace. The beta.3 release does not contain them. Use trusted local sources. Decide which pages are public before you generate HTML, search data, feeds or sitemaps. Each output can reveal a draft.

| Task | Package and entry points |
| --- | --- |
| Validate shared HTML against your own element and attribute rules | [redweft.content](../redweft-content/src/fragment.blood) · `check_fragment` |
| Render a body after reading its frontmatter | [redweft.markdown](../redweft-markdown/src/markdown.blood) · `render` returns HTML and headings |
| Combine text assets in order and register a URL that changes with the bytes | [redweft](../redweft/src/static.blood) · `read_text_assets` and `StaticSite.fingerprinted_asset` |
| Index published articles or main elements | [redweft.search](../redweft-search/src/search.blood) · `index_json` for inspection and `build` for gzip output |
| Write feeds and sitemaps | [redweft.publication](../redweft-publication/src) · `rss`, `sitemap` and `sitemap_index` |
| Render artwork and icons | [redweft.images](../redweft-images/src/images.blood) · `social_card`, `place_crop`, `icon` and `favicon` |

Pass `true` as the second argument to `render` for the [literal MDX subset](../redweft-markdown/src/markdown_tests.blood). Keep executable JSX, imports and expressions out of the input. Tidemark Press still accepts Markdown only.

For interactive search, publish the [browser script](../redweft-search/src/browser.blood) returned by `browser_script()` alongside the compressed index. After the script loads, use `new RedweftSearch({ element: '#search', indexUrl: '/finder.bin' })` with an existing container. The optional Pagefind adapters implement a subset of its API.

### Font test dependencies

The two native packages are optional for applications. Set `allow_ffi: true` only on the dependencies you use. Supply trusted font files. [redweft.woff2](../redweft-woff2/src/woff2.blood) uses FreeType with Brotli to decode compressed fonts. [redweft.shaping](../redweft-shaping/src/shaping.blood) uses HarfBuzz 11.2 or later for glyph layout, FriBidi for bidirectional text and ICU for line breaks. Colour glyphs use Cairo 1.18 or later, librsvg, zlib and libxml2. These bridges cover font formats and layout operations outside the Blood image renderer.

The full workspace tests exercise both bridges with fixture fonts. On Ubuntu 26.04 x86-64, install the following packages before running the [contributor checks](../CONTRIBUTING.md#reproduce-the-change).

```sh
sudo apt-get install -y zlib1g-dev libfreetype6 libharfbuzz0b libfribidi0 libicu78 libcairo2 librsvg2-2 libxml2-16
```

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

## Load a script on one page

[Compare inks in Tidemark Press](../examples/press/README.md#compare-inks) with the beta.3 example.
The [builder](../examples/press/src/book.blood) checks the publication setting
and counts the prints after it removes drafts. That one decision controls both
the files it adds with `site.asset` and the [catalogue markup](../examples/press/src/layout.blood).
The HTML includes the ink names. The deferred script enables a compact view
only when the comparison styles are available.

Keep ordinary links between pages that have different startup scripts.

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

Use this only for public static pages that are safe to fetch before a click.
Pointer intent or keyboard focus can start a same-origin GET. Set
`data-redweft-reload` on a link or its container to skip both prefetch and
swapping. Downloads, external links and modified clicks keep their usual
behaviour. Failed fetches and incompatible pages use native navigation.

The router replaces the body, HTML attributes and page metadata. It keeps
stylesheets and startup scripts. It does not rerun page scripts. Run setup
once on initial load, then listen on `document` for these events.

- Use `redweft:before-swap` to clean up listeners and apply preferences to
  `event.newDocument`. The `event.navigationType` is `push` or `traverse`.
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
