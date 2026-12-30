# Typed content collections

Use the current checkout with Blood 0.0.25. The beta.3 release has the
[frontmatter reader](../docs/static-sites.md#check-page-metadata) only.
The collection API needs no system capabilities.

The application supplies a [Loader](src/collections.blood) layer. Its
`read(name)` method returns all the UTF-8 sources for that collection, or a
`redweft.content.Diagnostic` if data is unavailable. Return an empty vector
only for a successful read of an empty collection. Use relative source names.
There is no default provider, host access or implicit clock.

## Define a schema

This example loads two different record types. The closure passed to
`load` is the schema. Use normal Blood types for its result.

```blood
namespace harbour

priv struct Post { title: str, by: str, day: std.time.Date, topic: str }

priv fn posts() -> redweft.content.Collection<Post>
    needs { redweft.content.Loader } fails { redweft.content.Diagnostic } {
    let authors = redweft.content.load("authors") { page =>
        page.nonempty_text("name")?
    }?
    redweft.content.load("posts") { page =>
        let author = page.reference("author", authors)?
        Post {
            title: page.nonempty_text("title")?, by: author.data.clone(),
            day: page.date("published")?, topic: page.nonempty_text("topic", .Some("tides"))?,
        }
    }?
}
```

- Use `.md` or `.mdx` for YAML headers and bodies. The loader preserves the body.
  Use `.yaml` or `.yml` for a mapping or sequence of mappings with empty bodies.
  The [same parser and limits](src/frontmatter.blood) apply to each header or
  entire structured file. A sequence uses zero-based sources such as `authors.yaml[1]`.
- Give each record an explicit text `id` without surrounding whitespace.
  The key must be unique across all inputs in one load. Choose public URLs
  separately. An ID is not validated as a URL.
- A missing `draft` defaults to false. A present value must be a boolean.
  All rows must pass the schema, including drafts. Only published rows enter
  the result. A reference must resolve to a published ID in the supplied
  collection. Load the target first.
- `nonempty_text` trims text and rejects blank values. A default applies only
  to a missing field. `date` validates a calendar date in `YYYY-MM-DD` format.
  Errors identify the source, field, code and constraint. Document-level
  errors leave the field empty.

## Select public entries

Use `collection.get_view(id)` for one entry. Use
`collection.query { entry => entry.data.topic == "tides" }` to get a vector
of borrowed entries in input order. Keep the collection alive. Sort the
vector with `sort_by`, then call `redweft.content.paginate(rows, 1, 2)?` for
the first two rows. A page beyond the end is empty. Zero is invalid for
both the page number and size.

Each `load` reads a new snapshot. A failed reload returns no partial result.
For request-time content call `load` inside the handler. For example,
`page.fresh("sampled", now, 10)?` accepts an integer sample time from zero
to `now` inclusive, at most ten units old. The caller supplies `now` in the
same units and decides how to handle stale or unavailable inputs.

See the [Harbour publication](../experiments/astro/collections/README.md)
for a complete [build loader](../experiments/astro/collections/native/src/main.blood),
[request fixture](../experiments/astro/collections/native/src/live.blood)
and offline checks. The [package tests](src/collections_tests.blood) use
only in-memory providers.
