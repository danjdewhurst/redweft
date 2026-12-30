# Static sites

Use `redweft.StaticSite` to build a directory that a static host can serve.
Only the build machine needs Blood. Choose each public page and asset explicitly.
The writer does not crawl links, enumerate routes or start a listener.

For a complete example, [export a greeting card](../starter/README.md#export-a-card).
The starter uses the same handlers for its text, JSON and logo files as it
does for live requests. You can open the result from disk.

## Find pages by filename

In this checkout, `redweft.discover_pages("pages")` returns a list of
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
`redweft` does not pull in the YAML parser. Both page discovery and the
frontmatter reader are available in this checkout after beta.1.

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

Both examples use the workspace versions of `redweft`, `http` and `html`.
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

## Stage a rebuild

For a site you can regenerate, `site.write_staged("stage/output")?` writes
directly to a new directory under an existing private staging directory.
It skips the disk syncs that `write` performs for every file. The staging
parent keeps the unfinished build private. Files use mode `0644` subject
to your umask. Check that your web server can read the finished tree before
swapping it into place. After a power loss, rebuild from source.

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
