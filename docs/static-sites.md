# Static sites

Use `redweft.StaticSite` to build a directory that a static host can serve.
Only the build machine needs Blood. Choose each public page and asset explicitly.
The generator does not crawl links, enumerate routes or start a listener.

For a complete example, [export a greeting card](../starter/README.md#export-a-card).
The starter uses the same handlers for its text, JSON and logo files as it
does for live requests. You can open the result from disk.

## Build a page

This example uses the workspace versions of `redweft`, `http` and `html`.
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
