# RSS and sitemaps

Add `Dep { name: "redweft.publication", caps: [] }` to an application in this workspace. The package uses Blood's HTML library. It returns XML strings and requires no filesystem or network access.

Select public pages before calling these functions. The application controls draft exclusion, ordering, feed size, file names and output paths. Pass the returned XML to `StaticSite.asset` as UTF-8 bytes.

## RSS

Call `redweft.publication.rss(origin, name, description, items)` with an HTTP(S) site origin. Each [Item](src/rss.blood) supplies a path, title, description, RFC 3339 publication timestamp, tags and a trusted, balanced HTML fragment. Relative links in the fragment resolve against the item URL. The feed contains full text, categories and a UTC publication date.

The [fragment converter](src/fragment.blood) removes scripts, styles and buttons. It reduces highlighted code in `pre[data-language]` to text. Supply an optional fifth argument of type `redweft.publication.FeedOptions` to omit additional elements by class or identify wrappers around code samples. The converter expects generated HTML. It does not sanitise untrusted input.

See the [RSS tests](src/rss_tests.blood) for example fragments, links and malformed input.

## Sitemaps

Use `redweft.publication.sitemap(origin, pages)` for the URL set. Use `redweft.publication.sitemap_index(origin, maps)` for a list of sitemap files. Both take [Entry](src/sitemap.blood) records in publication order.

Supply a canonical HTTP(S) origin with an ASCII host and optional numeric port. Omit the trailing slash. Supply each path once as a root-relative, URL-encoded ASCII path without a fragment. The writer escapes XML characters. Supply an RFC 3339 timestamp in `date` or leave it empty to omit `lastmod`. The application splits large collections into separate files.

See the [sitemap tests](src/sitemap_tests.blood) for examples of both documents and rejected inputs.
