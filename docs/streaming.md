# Stream a page while data loads

Use Blood's `http.Exchange` for an HTTP/1.1 page with one or more deferred regions.
The [tested exchange](../redweft/src/app_stream_tests.blood) serves a loading
paragraph followed by either the finished page or a public error message.
The ordinary `http.App` handler and static exports still buffer a complete page.
For a running example, [open the print series](../examples/app-pages/README.md#stream-the-print-series-over-http).

## Prepare the shell

Resolve the URL and check access before sending any markup. Return an ordinary
`http.Outcome.Reply` for redirects, missing pages, permission failures or invalid
layouts. A streamed page commits status 200. A later failure can only change
the HTML.

For a match from `discover_app(root)`, use
`hit.stream(root, html"<p>Loading prints…</p>")?` in a function with
`std.sys.Fs` and `PageDiagnostic` failure handling. This reads and validates
all layouts before sending the first byte. Put each `<!--children-->` slot
where a pair of sibling divs is valid. An application with its own layouts
can call `AppStream.new(move prefix, move loading, move suffix)` with three
`html.Html` values. Only use trusted markup for the shell. Use typed HTML
interpolation for data.

For a single region created at request time, include this rule in the stylesheet loaded by the shell. The browser hides
the loading message as soon as the next element arrives. This requires CSS
`:has()`. Without the rule or browser support both messages remain visible.

```css
[data-redweft-loading]:has(+ [data-redweft-ready], + [data-redweft-error]) {
  display: none;
}
```

## Complete regions independently

An [AppShell](../redweft/src/app_shell.blood) created by `prerender()`
always groups its placeholders, even for one region. Use the grouped CSS
below for these shells. The single-region rule above targets different
markup. See the [catalogue example](../experiments/next/prerender/README.md)
for both a stock-only shell and a shell with two regions.

Create the first region as above. Before the first pull, call
`stream.add_region(html"<p>Loading reviews…</p>")` for each extra region.
It returns `.Some(index)` starting at 1, or `.None` once streaming starts.
The original region uses `AppBoundary.render(meta)`. Implement
`AppBoundary.render_region(meta, index)` for the others. Its default returns
a public error. Keep the results of each request separate and use the index
to select its data.

A pull skips pending regions and emits the first available result. The stream
waits if all remaining regions are pending. A failed region gets its own
alert. Other regions keep loading. For a document request, only the last
completion closes the shell.
The [three-region test](../redweft/src/app_stream_tests.blood) completes
the third region, fails the second, then completes the first.

For a document with multiple regions, serve `redweft.stream_script()` as
JavaScript and load it in the shell head,
for example with `<script async src="/stream.js"></script>`. Each result
ends with a `redweft-swap` marker. The script moves the completed element
into its original position within the group and removes the marker.
Loading the script late also works. Reserve these elements and data attributes
for the framework.

Add the following CSS for visitors without JavaScript. They see results in
completion order. The loading messages disappear together when the last
region arrives in browsers with `:has()` support.

```css
[data-redweft-stream]:has(> [data-redweft-end]) > [data-redweft-slot] {
  display: none;
}
```

## Connect the HTTP callbacks

1. Give each `http.Exchange` session a fresh `let streams: AppStreams = AppStreams.new()`
   with `defer AppStreams.close(move streams)`. Request IDs belong to one
   session. Never share this layer across independent sessions.
2. In `handle`, arrange the data fetch for this request and return
   `streams.start(meta, move stream)` for HTML only or
   `streams.respond(meta, req, move stream)` for [soft visits](#stream-a-soft-visit)
   as well. Keep request-specific state in the
   application, keyed by `meta.request_id`. The response asks intermediaries
   to disable buffering and caching. Some proxies and browsers still buffer.
3. In `pull`, return `streams.pull(meta, flight, mut out)`. The first pull
   emits the prefix and loading regions. Blood handles chunk framing and
   backpressure. Further pulls poll the application's pending regions.
   Return `.Pending` while waiting for data. Do not block the reactor.
   Arrange a reactor wake on completion, for example with
   `http.ServerHandle.wake()`, or supply a ticker. Bound the wait in your
   application. A result available immediately can share the first write.
4. Return `.Ready(markup)` on success or `.Failed(publicFallback)` on failure.
   Redweft emits each result once.
   Keep private errors out of the fallback.
5. In `on_close`, call `streams.on_close(meta)` and cancel or release any
   application work for that request. This includes disconnects and HEAD
   requests. A cancelled pull aborts without appending bytes.

## Stream a soft visit

Publish `redweft.navigation_script()` as a deferred script on both pages.
Follow [the shared layout rules](app-navigation.md). Keep controls such as
Notes outside the named outlets. Put the loading regions inside the outlet
that the visit replaces. Enable navigation only where a speculative GET is safe.

After the same routing and permission checks as a document load, call
`streams.respond(meta, req, move stream)`. See the
[live exchange](../examples/app-pages/src/streaming.blood). A direct visit,
an old client or a browser without the stream decoder still gets HTML.
An intercepted preview or a request to recover a retained outlet uses the
complete HTML representation. No extra dependency is required.

For a soft visit, the client sends `Redweft-Stream: 1`. The exchange returns
`application/x-redweft-stream-v1` with `Vary: Redweft-Stream` and
`Cache-Control: private, no-store`. The first newline-delimited JSON value
is a complete HTML string with the loading slots and the layout suffix.
Each later line contains an `index` and the region's `html`. HTTP chunk
boundaries have no meaning to this format. A UTF-8 character can span reads.
Blood prepares one record at a time and emits at most 65,536 bytes per pull.
The application must still bound the size of each record in memory.

The [client](../redweft/src/navigation.blood) validates the shell and runs
the usual swap events once. It adds one history entry on a push. Each result
replaces only its original placeholder. The client keeps input and selection
in mounted controls. It retries a missing fragment or a saved scroll offset
as content arrives, unless the reader has moved focus or scrolled.

Before the shell arrives, a failed request or incompatible page uses a full
document load. An [HTML error page of the same shell](app-navigation.md#show-an-error-during-a-visit)
replaces the page instead. After the swap, a broken connection, invalid record or short
response turns outstanding placeholders into **Content unavailable** alerts.
Completed regions stay in place. The existing ten-second fetch timeout also
applies to streamed visits. A new visit cancels an uncommitted fetch. A
mounted shell keeps receiving results until a replacement page commits,
a traversal leaves it or the browser hides the document. A download, a
204 response or a dialog leaves that shell mounted. Returning to an
interrupted shell after a traversal fetches it again. Use `on_close` to stop
application work as well.

Astro's `<ClientRouter />` waits for the complete reply before it changes the
page. See [the comparison](../experiments/astro/streams/README.md).

## Verify offline

With Blood 0.0.25 and locked dependencies available, run from the workspace root.

```sh
BLOOD_OFFLINE=1 blood test -k stream --frozen
```

The tests inspect individual pull buffers, including the wait between chunks.
Blood's in-memory `http.TestServer` also checks HTTP headers, chunk decoding,
the final HTML and a missing route. It runs a single turn, so a pending source
requires the separate pull tests. These checks do not measure live network
latency or browser paint times.

[Run the browser fixtures](../examples/app-pages/README.md#check-navigation-and-streaming-in-chrome) to replay the actual response chunks in Chrome. The test enters notes after the first chunk, checks each completion and verifies the final reading order.

The [adversarial browser test](../tests/stream_navigation.cjs) uses a loopback
HTTP peer. It splits a four-byte character over two writes and feeds the
decoder one byte at a time. It also combines records, drops the connection,
finishes a cancelled fetch late and reverses a traversal while Back is
waiting. It checks malformed input, prefetch, modal dismissal, fragment
focus and scroll restoration.

See the [comparison with the pinned App Router](../experiments/next/streaming.md)
for the measured order, the JavaScript-disabled result and reproduction commands.
