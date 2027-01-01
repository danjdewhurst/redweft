# Hive report: a slow region in client navigation

The hive report has a region that waits for a count. The same pages run with Astro's `<ClientRouter />` on 7.3.3 and 7.5.5, and in Blood with Redweft's router. The driver holds the region, releases it or makes it fail, and records what the reader sees at each point. All data is synthetic. See [issue #383](https://github.com/danjdewhurst/redweft/issues/383).

**Result.** Both servers send the start of the page at once. On a direct visit, both browsers show it. On a link, Astro's router reads the whole reply before it changes the page, so the reader stays on the old page until the slowest region is ready. Redweft shows the new page with a loading text, then replaces that text.

| Astro 7.5.5, 0.7 s after the click | Redweft, 0.7 s after the click |
| --- | --- |
| ![The start page is still there](../../../tests/astro/hives-After-upgrade-320.png) | ![The hive report shows its heading, the loading text and the last line](../../../tests/astro/hives-After-redweft-320.png) |

## Run it

Start at the repository root with [Blood 0.0.25 and the workspace prerequisites](../../../README.md#quick-start), Node 26.15.1, npm 11.21.3 and Chrome.

```sh
mkdir -p build
blood build integration.hives.main --release --frozen -o ./build/hives
npm ci --prefix experiments/astro/baseline
npm ci --prefix experiments/astro/upgrade
node experiments/astro/streams/compare.mjs baseline
node experiments/astro/streams/compare.mjs upgrade
node experiments/astro/streams/compare.mjs redweft ./build/hives
```

After `npm ci`, all three commands work offline. All servers listen on loopback. Each command uses a new folder, prints a JSON report and compares it with the [expected results](expected.mjs). The recorded runs used Ubuntu 26.04 x86-64, Chrome 159, `@astrojs/node` 11.1.15 in standalone mode and a release build of the [Blood fixture](../../../tests/src/hives.blood).

The server holds the region until the file `release` is in its folder. Thus "held" means that the region cannot be ready. It is not a guess from a delay.

## Results

Both Astro versions gave the same results.

| Case | Astro | Redweft |
| --- | --- | --- |
| First bytes while the region is held | The heading | The heading and the loading text. A soft visit also gets the line after the region |
| Direct visit, held | The heading. There is no loading text, and the line after the region is missing | The heading and the loading text. The line after the region is missing |
| Direct visit without scripts | Same as with scripts | Same as with scripts |
| Link, held | **The old page**, its address, its title and the focus on the link | **The new page** with the loading text and the line after the region. The focus is on `main` |
| Link, released | The complete page. The focus is on `body` | The region replaces the loading text. The focus stays on `main` |
| Forward, held | The new address with the old page | The new page with the loading text |
| Notes in the header | Kept, with `transition:persist` | Kept |
| Another link before the release | The held request stops. The late region shows nowhere | Same |
| Back after that | The start page. The report never got a history entry | The report, which is asked for again |
| The region fails, direct visit | The heading, and sometimes the text "Internal server error". The reply breaks off with status 200 | The heading, "No frame count" and the line after the region. The reply is complete |
| The region fails, link | The router loads the document again. **The notes are lost**, and the server runs the region twice | "No frame count" in the region. The notes stay |

The private text of the error was in no reply on either side.

## What this means for a port

- **A slow region on Astro.** Streaming helps the first visit only. Give the reader a sign that the link works, for example with the `astro:before-preparation` event. Or move the region to a [server island](../server-islands/README.md), which has a fallback and its own request.
- **A region that can fail on Astro.** Catch the error in the component and return a message. An error that leaves the component ends the page.
- **Redweft.** Keep the region, its loading text and its error text in the outlet that the visit replaces. See [how to stream a soft visit](../../../docs/streaming.md#stream-a-soft-visit).

## Limits

This is partial parity. Redweft's behaviour is a port, not unchanged Astro source. The comparison has one region. Several regions and a connection that breaks are in [Tidal studies](../../next/streaming.md). It does not cover `astro dev`, view transition animations, prefetch, a proxy that buffers, other adapters, other browsers or screen readers. Redweft's page renderer gives no title for each page, so all its pages here have the title of the layout.
