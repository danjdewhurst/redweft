# Choose when a widget becomes interactive

[Ink room](src/pages/index.astro) compares [Astro client directives](https://docs.astro.build/en/reference/directives-reference/#client-directives) with [independent Blood widgets](../../../tests/src/astro_islands.blood). This is a port of two widgets. Vue renders the reference. The native page uses ordinary HTML forms and small JavaScript modules.

## Reproduce

Use the [journal setup](../README.md#reproduce-the-journal). Install both locks again if they predate the Vue fixture. The comparison ran with Astro 7.3.3 and 7.5.5, `@astrojs/vue` 7.1.2, Vue 3.5.48, Node 26.15.1, npm 11.21.3, Playwright 1.66.1, Chrome 159.0.8154.112 and Blood 0.0.25. The Vite setting in [astro.config.mjs](astro.config.mjs) preserves each temporary project's dependency paths so the Astro router can load its styles.

From the repository root with frozen dependencies, external networking disabled and no credentials, run

```sh
BLOOD_OFFLINE=1 blood test --frozen redweft -k 'island'
node experiments/astro/islands/check.mjs
```

The [browser test](check.mjs) accepts `baseline` or `upgrade` to select a single run. To isolate the browser from the compiler, build `blood build integration.inkroom.main --dev --frozen -o ./build/room` first and set `INK_ROOM_BINARY` to the copied executable. To examine a native export, run that binary from a copy of this directory. The destination `native/` must be new. Use an HTTP origin that serves JavaScript modules with the correct MIME type. The test intercepts requests to `https://room.invalid` without opening a port.

## Wire an island

1. Render a useful form or link with `redweft.island`. Supply a widget name, a trigger, a public type that derives `std.Json` and typed fallback HTML. The page includes all the supplied fields in an escaped attribute. Never include private fields or credentials. Treat the data as public, editable input.
2. Serve [`redweft.island_script()`](../../../redweft/src/islands.blood) as an ES module. On a page with islands call `watchIslands` once with a Map of names to trusted import functions. The [entry module](widgets/room.js) uses the same [loader](../../../tests/src/widget_entry.blood) as the [renderer example](../renderers/README.md). A visit from a page without islands starts one runtime download. If it fails, the next visit retries with a fresh URL. A widget name never becomes an import URL.
3. Export a synchronous `mount(root, props, signal, mode)`. Attach [event listeners](widgets/ink.js) with the supplied signal. A mount can return a cleanup function. A client-only component [replaces its alternative](widgets/proof.js) after loading. An import failure keeps the original controls, keyboard focus and listeners. If a mount throws, the runtime aborts its signal, restores the original attributes, children and keyboard access, then reports `redweft:island-error` with the widget name. After a throwing mount, restored controls are copies. Bind application listeners outside the root or use forms and links. The adapter owns later asynchronous work and any application state outside the root.
4. A [Redweft navigation](../../../docs/app-navigation.md) cleans up disconnected instances after swaps and intercepted dialog changes. A retained root keeps its listeners and state. A widget that has yet to load cannot mount on a removed root. Calling the returned stop function cancels pending triggers and disposes the page. Use independent roots without nesting. This helper has no global observer for arbitrary DOM edits.
5. Each loader receives its number of prior failures. A subsequent visit can retry a failed import. The example selects a new URL for that trusted widget and its shared ink dependency because the browser can cache module evaluation failures. Astro can retry immediately on the same page. Blood keeps the fallback until a new instance requests the module. A shared pending import continues for other subscribers when one island leaves.

## Results

The [same checks](check.mjs) passed on both Astro pins and the Blood port.

| Trigger | First request and effect |
| --- | --- |
| `client:load` · `.Load` | The blue and saffron inputs shared one module request and each mounted once. Adding a sheet of blue left saffron unchanged. |
| `client:idle` · `.Idle` | No request for the rose entry until a controlled idle callback. Focus stayed on the original button, and Space added one sheet. |
| `client:media` · `.Media` | Moss loaded when the viewport passed 900 px. Returning to 320 px and widening again kept one instance. |
| `client:visible` · `.Visible` | Copper loaded on scrolling to the bottom of a 540 px high viewport. |
| `client:only` · `.Only` | A link to the print guide remained until the proof control loaded. Enter changed the selection and its accessible pressed state. |

All six instances disposed on the soft visit to proof notes. Returning mounted fresh controls with the original sheet counts and no second request for the shared ink module. With JavaScript off and again with every script request blocked, the fallback forms still opened the print guide by keyboard. The guide shipped no script. The [narrow](../../../tests/astro/ink.png) and [wide](../../../tests/astro/ink-wide.png) pages fit without horizontal scrolling.

Additional native checks cover Escape and Forward in an intercepted dialog, retry on a new visit, text and nested elements under `display: contents`, a throwing mount that hides its fallback, an import resolving after departure, cancellation of pending idle and media work, entering from the notes page without preloading the runtime, retained roots and synthetic page-cache events. A Chrome collection check confirmed that ten removed roots became unreachable while their shared import was still pending. The tests do not force a real browser back-forward cache restore, measure idle latency or cover nested islands. The reference alone runs Vue. See [#274](https://github.com/danjdewhurst/redweft/issues/274) for optional renderer integrations.
