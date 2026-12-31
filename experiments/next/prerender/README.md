# Serve a catalogue from a public shell

[Next.js matrix](../README.md) · [Partial prerendering #279](https://github.com/danjdewhurst/redweft/issues/279) · [Cache Components](https://nextjs.org/docs/app/getting-started/caching)

A visitor sees the print name and two loading messages. The availability comes from a tagged stock cache. The basket depends on the visitor. Only the opening, placeholders and closing markup belong in the build artifact.

## Try the Blood example

Start at the repository root with Blood 0.0.25 and the locked dependencies installed. Use a fresh directory for the generated files.

```sh
export BLOOD_OFFLINE=1
work=$(mktemp -d)
blood --version > "$work/blood-version"
git rev-parse HEAD > "$work/revision"
blood build apppages.prerender.main --release --frozen -o "$work/catalogue"
cp examples/app-pages/sheet.css "$work"
cd "$work"
./catalogue build > shell.json
cat shell.json
./catalogue serve
```

Open `/sheet` on the printed loopback origin. Stop the example with Ctrl+C. The [native example](../../../examples/app-pages/src/prerender.blood) reads the shell once before binding. The build has no request provider. A missing or damaged artifact prevents startup. The checksum detects accidental changes. Only load artifacts from your own trusted build because the file contains executable HTML.

To show stock alone, stop the listener, run `./catalogue build --stock-only > shell.json` and serve again. Every prerendered shell uses [grouped placeholders](../../../docs/streaming.md#complete-regions-independently). Include the [grouped CSS](../../../examples/app-pages/sheet.css) even for this single region. With scripts disabled the [stock-only page](../../../tests/next/sheet-stock-320.png) showed the final quantity and hid its loading message.

1. Construct an `AppStream` with public markup and fallbacks. Call [prerender](../../../redweft/src/app_shell.blood) before pulling any bytes. Save `artifact()` outside the public directory.
2. Load it with `AppShell.from_trusted_artifact`. Check access for each request. Call `shell.stream()` to create fresh pending regions. Keep any viewer data separate and release it in `on_close`, including after a disconnect.
3. Let [AppStreams](../../../redweft/src/app_stream.blood) deliver the document. The response is private and carries `no-store`. Only the public stock fragment goes into the process-local cache. The synthetic cookies and role header demonstrate selection and permission checks. They cannot authenticate users.

## Reproduce both runs

Use the [isolated comparison setup](../README.md#reproduce-the-comparison) through `npm ls --depth=0`. Return to the repository root and keep the absolute path to the executable from the first example. Disconnect external networking, keep IPv4 loopback and run without credentials. Set `STUDIES_CAPTURE_DIR` to an existing private directory for optional captures.

```sh
BLOOD_OFFLINE=1 blood test --frozen -k 'prerendered shell'
node experiments/next/prerender.mjs "$work/catalogue"
```

The [runner](../prerender.mjs) creates two temporary projects and removes them on exit. Next.js 16.5.3 used React and React DOM 19.3.1, Node 26.15.1, npm 11.21.3, Turbopack, the App Router and a production build with Cache Components and partial prefetching enabled. The [reference page](app/sheet/page.jsx) awaits a connection for stock and reads the visitor cookie inside a second Suspense boundary. Neither supplier completed during the build. The prerender manifest marked `/sheet` as `PARTIALLY_STATIC`.

On success, stdout contains one version 1 JSON report with both results, the tool versions, the recorded Blood revision and the executable digest. A failed comparison exits 1 without a partial report. Missing or extra arguments exit 2. Build output goes to stderr.

## Results

The first 676 bytes of each native response matched the public opening. Each Next.js response began with its 1,371-byte prerendered HTML. Neither artifact changed during the run. Both served overlapping visits with basket quantities 2 and 5. A guest and an unknown cookie each saw 0.

The runner times the read that first contains the complete opening and each HTML result. It excludes the inline React Flight records. The three markers had to arrive in separate ordered reads. The table gives milliseconds from the start of one direct request in a local release run. Each region waits 450 or 900 ms even on a stock cache hit. This measures delivery order and includes process warm-up on the first request.

| Request | Blood opening / stock / basket | Next.js opening / stock / basket |
| --- | --- | --- |
| First visit | 29 / 477 / 931 | 314 / 769 / 1192 |
| Second visitor | 24 / 471 / 915 | 32 / 487 / 930 |
| After invalidation | 2 / 452 / 902 | 14 / 482 / 928 |
| Stock failure | 7 / 455 / 915 | 31 / 496 / 935 |

- A supplier change from 11 prints to 8 left the cached result at 11. A reader and a mismatched origin received 403 on publication. An editor's same-origin POST expired the stock tag. The next visit showed 8. Both implementations rendered the public stock paragraph twice. Next.js cached the React result and Blood cached the typed HTML.
- A failed stock request showed an alert and its own basket. The next request recovered. Cancelling after the opening left zero active native visits and one cancellation. The Next.js fixture logged two basket completions bearing the cancelled request's marker in the next 1.2 seconds. This counts work after client cancellation. The exact count can vary. Neither fixture performs a basket write.
- Playwright 1.66.1 and Chrome 159.0.8154.112 checked Tab, Enter, focus, scrolling and overflow. With JavaScript, the [320 px](../../../tests/next/sheet-320.png) and [1080 px](../../../tests/next/sheet-1080.png) pairs matched byte for byte. With scripts disabled, both documents contained the results. The native CSS displayed them once both completed. Next.js kept the loading messages visible and its results hidden.

These measurements cover a direct document request. [Soft navigation](../streaming.md) uses a different transport and keeps mounted UI. [Native tests](../../../redweft/src/app_shell_tests.blood) also exercise a complete first record for a soft visit, a large UTF-8 shell, reverse completion, corruption and cancellation. Redweft requires explicit public markup and region providers. The example uses an in-memory stock cache and one trusted local worker. It makes no claim about shared proxy caching or automatic React component analysis.
