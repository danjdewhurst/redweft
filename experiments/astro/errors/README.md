# Mooring book on Astro: errors and missing pages

A record is missing, a page fails, a layout fails, and a region fails after the page has started. This runs the [mooring book](../../next/errors/README.md) on Astro 7.3.3 and 7.5.5, with the same visits and the same checks as on Redweft and Next.js. All data is synthetic. It belongs to [#266](https://github.com/danjdewhurst/redweft/issues/266).

**Partial parity.** Redweft can keep the layout around an error and can replace a region that fails in a stream. Astro has one page for each status, and it cuts a stream that fails.

## Run it

Use a disposable checkout without credentials or private data. The [Astro pins](../README.md) include packages with open advisories. Keep them out of deployments. Use Node 26.15.1 and Chrome, and start at the repository root.

```sh
npm ci --ignore-scripts --prefix experiments/astro/baseline
npm ci --ignore-scripts --prefix experiments/astro/upgrade
node experiments/next/errors/compare.mjs baseline
node experiments/next/errors/compare.mjs upgrade
```

After `npm ci`, the two comparisons work offline. Each one builds a copy, starts the standalone Node server on loopback, drives Chrome and prints a JSON report. It fails if one case differs from the [expected results](expected.mjs). The pins differ in one case, a [saved 404](#saved-pages). See [the other servers](../../next/errors/README.md#run-it) for Redweft and Next.js.

The recorded runs used Ubuntu 26.04 x86-64, Chrome 159, `output: 'server'`, `ClientRouter` and `memoryCache()`. The [source](src) keeps the header and the filter with `transition:persist`. A file in the server's folder makes a page fail, so that the driver can break and repair it.

## Results

### Which page answers

| Case | Redweft | Both Astro pins |
| --- | --- | --- |
| Missing record | `berths/not-found.html` inside the berth layout, 404 | `404.astro`, 404. The berth list is gone |
| Failed page | `berths/error.html` inside the berth layout, 500 | `500.astro`, 500. The berth list is gone |
| Failed parent layout | The root `error.html`, 500 | `500.astro`, 500 |
| Unknown address | The root `not-found.html`, 404 | `404.astro`, 404 |
| Failed root layout | 500 with the text `Internal Server Error` | 500 without content, because `500.astro` uses the same layout. Chrome shows its own error page |
| Scripts are off | The same page as with scripts | Same |

We did not test an Astro error page that does not use the shared layout.

### During a visit

| Case | Redweft | Both Astro pins |
| --- | --- | --- |
| Status of a soft visit | The status of the page | Same |
| Text in the header after a failed visit | Kept | Kept |
| Text in the filter of the berth layout | Lost. A visit replaces the whole `main` outlet | Lost, because the error page has no filter |
| Focus | `main` | `body` |
| Try again while the page still fails | The same error, and no new history entry | Same, with a plain link to the address |
| Try again after the repair | The page replaces the error. The header text stays | Same |
| Back to a failed page after the repair | A new request shows the page | Same |
| Failed root layout on a soft visit | A document load, and the notes are lost | Same |

### After a stream starts

The status is already 200 on both sides.

| Case | Redweft | Both Astro pins |
| --- | --- | --- |
| The region fails | Its alert replaces the loading message, also without scripts. The rest of the page stays | The server sends the text `Internal server error` and cuts the connection. The heading stays. No error page shows |
| The same, on a soft visit | The alert, and the notes stay | The router asks again with a document load. The reader gets only the text `Internal server error`, and the notes are lost |
| The record is missing | The handler checks it before the stream starts, so the status is 404 | `new Response(null, { status: 404 })` in a component is too late. The server cuts the page in the same way |

A cut page depends on time in one point. Chrome sometimes shows the text of the server under the heading and sometimes drops it, so the driver does not check it.

**The status can be 200 although nothing useful was sent.** When the region failed at once, but after an `await`, both pins answered 200 with only the 21 bytes `Internal server error`. A layout component that failed without an `await` gave a correct 500. To get an error page in Astro, do the work that can fail in the frontmatter of the page, before it returns its template.

### Saved pages

| Case | Redweft `PageCache` | Astro 7.3.3, `maxAge: 3600` | Astro 7.5.5, `maxAge: 3600` |
| --- | --- | --- | --- |
| The first render fails | 500, and nothing is saved. The first render after the repair is saved | Same | Same |
| The page is saved, and then it fails | The saved page | Same | Same |
| A missing record is added later | The next request shows it | The 404 was saved. The second request already got an empty 404, and the new record did not show | The next request shows it |

The page on 7.3.3 called `Astro.cache.set` before it looked for the record. We moved the call after the check in a separate run. Then 7.3.3 saved no 404 and showed the new record. That order is also right for 7.5.5.

The [route cache comparison](../cache/README.md) covers a failed refresh and concurrent reads.

The text of the error did not appear in a page or in a reply on either side. Astro writes it to the log of the server.

## Limits

This is partial parity. It does not cover `astro dev`, prerendered pages, server islands, client islands that fail, middleware that fails, the `error` prop of `500.astro`, other adapters, other browsers or screen readers.
