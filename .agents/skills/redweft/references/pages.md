# Pages and typed HTML

## Find a page by URL or filename

Run `blood show redweft.discover_pages --sig --frozen`. `discover_pages` was added after beta.1. If absent, trace the generator’s explicit `StaticSite.page` calls or project mapping. Keep that mechanism unless a migration was requested.

Find the call to `discover_pages` and resolve its root from the generator's working directory. It returns URL-sorted `Vec<PageRoute>` with root-relative `source` and canonical `path`. Compare the URL path without query or fragment. Check where the app adds or strips a prefix such as `/guides/`. Check the app's selection and renderer before deciding a discovered page is public.

| Source | URL | Output if selected |
| --- | --- | --- |
| `index.md` | `/` | `index.html` |
| `prints/index.mdx` or `prints.md` | `/prints/` | `prints/index.html` |
| `prints/ebb.md` | `/prints/ebb/` | `prints/ebb/index.html` |

Use a stable, trusted directory. The scan skips hidden, dot and underscore entries, symlinks and extensions other than lowercase `.md` and `.mdx`. It reads filenames only. The app must read content, enforce draft rules and choose assets. An MDX suffix supplies no JSX execution. Collection metadata, component previews and hot reload are roadmap features. Use only tools the project actually provides.

To add `/prints/ebb/`, first rule out both index and leaf collisions. Create one source following a sibling's format. Update the project's public selection, navigation and asset references. Check the exact source/path pair, the rendered page and the absence of drafts. Before a move, find every generator reading the same file. Renaming it affects every edition that derives URLs from filenames. To change only one edition, leave shared content in place and change that edition’s public route mapping. Account for collisions after mapping.

For a move or deletion, check both the discovered inputs and the final URL list. A remapped input can legitimately keep its old filename. Check inbound links, feeds, social images, sitemaps, topic lists and search. Keep existing redirects unless the task changes them.

## Component, layout and export

Trace a page's render call to functions returning `html.Html`. Use `blood show` with the qualified symbol and `--callers` to find other consumers. Interpolate text in typed templates. Keep child markup typed and avoid passing content through `raw_trusted`. Validate link destinations separately.

This synthetic generator uses the Blood `html`, `http` and `redweft` dependencies. It shares a heading and layout across two pages. The titles are fixture data. With `pages/index.md`, `pages/prints/ebb.md`, `pages/draft.md` and `style.css` in a disposable working directory, build `sitegen.sample.main` and run it there with `dist` absent.

```blood
namespace sitegen.sample

priv fn print_heading(title: str) -> html.Html {
    html"<h1>$title</h1>"
}

priv fn print_layout(body: html.Html) -> html.Html {
    html"<!doctype html><title>Prints</title><main>$body</main>"
}

pub fn main() fails { redweft.PageDiagnostic, redweft.Diagnostic, std.sys.IoError } {
    provide { std.sys.Host } {
        let site = redweft.StaticSite.new()
        for page in redweft.discover_pages("pages")? {
            if page.source != "index.md" && page.source != "prints/ebb.md" { continue }
            let title = if page.path == "/" { "Prints" } else { "Ebb & Flow" }
            let doc = print_layout(print_heading(title))
            site.page(page.path, http.Response.html(200, move doc))?
        }
        site.asset("/style.css", std.sys.Fs.read("style.css")?)?
        site.write("dist")?
    }
}
```

Expect `<h1>Ebb &amp; Flow</h1>` inside `<main>`. Check both pages after layout changes. To move the print, rename the source to `prints/flow.mdx`, update the explicit selection and inbound links, then repeat discovery and export. For deletion remove the selection and check both the discovered list and output. Compare the full trees using [Export parity](export.md).

## PageDiagnostic

- `duplicate_page` gives `source`, `other_source` and `path`. Resolve the collision even if only one file would be published.
- `invalid_page_path` identifies a filename to rename. Use ASCII letters, digits and `-._~` within segments.
- `page_root` means check the directory, root symlink and trailing `/.` or `/..`.
- `page_directory` means check read access and UTF-8 names under `source`. A dot denotes the root.
