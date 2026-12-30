# Pages and typed HTML

## Find a page by URL or filename

Run `blood show redweft.discover_pages --sig --frozen`. `discover_pages` was added after beta.1. If absent, trace the generator’s explicit `StaticSite.page` calls or project mapping. Keep that mechanism unless a migration was requested.

Find the call to `discover_pages` and resolve its root from the generator's working directory. It returns URL-sorted `Vec<PageRoute>` with root-relative `source` and canonical `path`. Compare the URL path without query or fragment. Check where the app adds or strips a prefix such as `/guides/`. Check the app's selection and renderer before deciding a discovered page is public.

| Source | URL | Output if selected |
| --- | --- | --- |
| `index.md` | `/` | `index.html` |
| `prints/index.mdx` or `prints.md` | `/prints/` | `prints/index.html` |
| `prints/ebb.md` | `/prints/ebb/` | `prints/ebb/index.html` |

Use a stable, trusted directory. The scan skips hidden, dot and underscore entries, symlinks and extensions other than lowercase `.md` and `.mdx`. It reads filenames only. The app must read content, enforce draft rules and choose assets. An MDX suffix supplies no JSX execution. If the app uses the optional `redweft.content` package, trace `redweft.content.frontmatter` to see which YAML fields the app validates before publication.

To add `/prints/ebb/`, first rule out both index and leaf collisions. Create one source following a sibling's format. Update the project's public selection, navigation and asset references. Check the exact source/path pair, the rendered page and the absence of drafts. Before a move, find every generator reading the same file. Renaming it affects every edition that derives URLs from filenames. To change only one edition, leave shared content in place and change that edition’s public route mapping. Account for collisions after mapping.

For a move or deletion, check both the discovered inputs and the final URL list. A remapped input can legitimately keep its old filename. Check inbound links, feeds, social images, sitemaps, topic lists and search. Keep existing redirects unless the task changes them.

### Tidemark lookup

In a Redweft checkout with Tidemark Press and its packages installed, use a fresh output directory. In your own application, substitute its generator and content root.

```sh
blood build press.main --dev --frozen -o ./build/press
./build/press page /editions/winter/ --json
./build/press export ./build/prints
test -f ./build/prints/editions/index.html
test ! -e ./build/prints/editions/winter
```

Expect `result.source` to be `editions/winter.md` in the lookup. Compare `examples/press/public.json` with the output. The unselected winter proof must stay local.

## Component, layout and export

Trace a page's render call to functions returning `html.Html`. Use `blood show` with the qualified symbol and `--callers` to find other consumers. Interpolate text in typed templates. Keep child markup typed and avoid passing content through `raw_trusted`. Validate link destinations separately.

For Tidemark, run `blood map --frozen --json press.edition_card` and `blood show --frozen --callers press.edition_card`. Check the feature in `press.home` and the list in `press.cover`. To try a long title, follow **Preview an edition** in `examples/press/README.md` from the framework checkout. Use the preview command only with sample data and a fresh private directory. Verify the links, image descriptions and focus in both places. Repeat the export to prove it kept the original content.

### Print generator

This synthetic generator uses the Blood `html`, `http` and `redweft` dependencies. It shares a heading and layout across two pages. The titles are fixture data. In a disposable Redweft checkout with packages installed, save the block in a new file at `site/src/skill_sample.blood`. The `sitegen` package already has the dependencies.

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
            let selected = page.source == "index.md" || page.source == "prints/ebb.md"
            let choice = if selected { "selected" } else { "local" }
            std.sys.Stdio.write_out("$choice ${page.path}  ${page.source}\n")?
            if !selected { continue }
            let title = if page.path == "/" { "Prints" } else { "Ebb & Flow" }
            let doc = print_layout(print_heading(title))
            site.page(page.path, http.Response.html(200, move doc))?
        }
        site.asset("/style.css", std.sys.Fs.read("style.css")?)?
        site.write("dist")?
    }
}
```

From the checkout root, build the generator and run it in a fresh directory.

```sh
sample=$(mktemp -d) || exit 1
mkdir -p "$sample/pages/prints"
touch "$sample/pages/index.md" "$sample/pages/prints/ebb.md" "$sample/pages/draft.md"
printf '%s\n' 'body { color: navy }' > "$sample/style.css"
blood build sitegen.sample.main --dev --frozen -o "$sample/prints"
(cd "$sample" && ./prints)
```

Expect a successful exit and three local inspection lines. Keep this output out of the export.

```text
selected /  index.md
local /draft/  draft.md
selected /prints/ebb/  prints/ebb.md
```

Check both pages under `$sample/dist`. Expect `<h1>Ebb &amp; Flow</h1>` inside `<main>` on the print page. The draft must be absent.

## Move a page

Use the [print generator](#print-generator) with a version that includes `discover_pages` (after beta.1). Keep the first output by moving `$sample/dist` to `$sample/before`. Rename `$sample/pages/prints/ebb.md` to `$sample/pages/prints/flow.mdx`. Change the selected source in the generator to `prints/flow.mdx`. Update inbound links in apps that have them.

Repeat the build and run commands using the same `$sample`. Require `selected /prints/flow/  prints/flow.mdx` and no `/prints/ebb/` in the new list. Set `before="$sample/before"` and `after="$sample/dist"` and [compare the full trees](export.md). For deletion remove the selection and check both discovery and output.

## PageDiagnostic

- `duplicate_page` gives `source`, `other_source` and `path`. Resolve the collision even if only one file would be published.
- `invalid_page_path` identifies a filename to rename. Use ASCII letters, digits and `-._~` within segments.
- `page_root` means check the directory, root symlink and trailing `/.` or `/..`.
- `page_directory` means check read access and UTF-8 names under `source`. A dot denotes the root.
