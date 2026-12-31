# Page metadata, RSS and sitemaps

Add `Dep { name: "redweft.publication", caps: [] }` to an application in this workspace. The package uses Blood's HTML library. It returns typed HTML or XML strings and requires no filesystem or network access.

Select public pages before calling these functions. The application controls draft exclusion, ordering, feed size, file names and output paths. Pass the returned XML to `StaticSite.asset` as UTF-8 bytes.

## Page metadata

Start with [Metadata](src/metadata.blood) for the site. Apply `child` once per segment. Render `head` once inside the document head. This fragment needs the `html` package and a function that propagates `std.Malformed`.

```blood
let studio = redweft.publication.Metadata {
    title: .Some(redweft.publication.Title { text: "Studio", template: "%s · Studio" }),
    description: .Some("Hand-printed cards"),
}
let print = studio.child(redweft.publication.Metadata {
    title: .Some(redweft.publication.Title { text: "Sun & sea" }),
    alternates: .Some(redweft.publication.Alternates { canonical: "/sun/" }),
})
let head = print.head("https://studio.test")?
let page = html"<html><head>$head</head><body><h1>Sun &amp; sea</h1></body></html>"
```

The title is **Sun & sea · Studio**. A title's own template affects descendants. Set `absolute: true` to bypass the inherited template. An omitted field keeps its parent value. Supplying `alternates` or `open_graph` replaces that whole group. Copy any parent fields you still need. An Open Graph group without a title or description uses the final page values.

Pass optional `MetadataFiles` to `child` for an icon and a social image. A selected file replaces the inherited value. An explicit icon or Open Graph image at that step wins over the file. Use the URLs returned by `StaticSite.fingerprinted_asset`. The application selects and publishes the files.

Use a fixed public HTTP(S) origin and the [sitemap path rules](#sitemaps). Give each alternate language one path. Duplicate language keys fail even if the case differs. Supply text directly. Blood escapes it in the correct HTML context. See the [regression tests](src/metadata_tests.blood) and the [Light Index example](../experiments/next/metadata/README.md).

## RSS

Call `redweft.publication.rss(origin, name, description, items)` with an HTTP(S) site origin. Each [Item](src/rss.blood) supplies a path, title, description, RFC 3339 publication timestamp, tags and a trusted, balanced HTML fragment. Relative links in the fragment resolve against the item URL. The feed contains full text, categories and a UTC publication date.

The [fragment converter](src/fragment.blood) removes scripts, styles and buttons. It reduces highlighted code in `pre[data-language]` to text. Supply an optional fifth argument of type `redweft.publication.FeedOptions` to omit additional elements by class or identify wrappers around code samples. The converter expects generated HTML. It does not sanitise untrusted input.

See the [RSS tests](src/rss_tests.blood) for example fragments, links and malformed input.

## Sitemaps

Use `redweft.publication.sitemap(origin, pages)` for the URL set. Use `redweft.publication.sitemap_index(origin, maps)` for a list of sitemap files. Both take [Entry](src/sitemap.blood) records in publication order.

Supply a canonical HTTP(S) origin with an ASCII host and optional numeric port. Omit the trailing slash. Supply each path once as a root-relative, URL-encoded ASCII path without a fragment. The writer escapes XML characters. Supply an RFC 3339 timestamp in `date` or leave it empty to omit `lastmod`. The application splits large collections into separate files.

See the [sitemap tests](src/sitemap_tests.blood) for examples of both documents and rejected inputs.
