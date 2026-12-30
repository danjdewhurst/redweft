# Reuse React, Vue and Svelte widgets

[Print workshop](src/pages/index.astro) uses the same three component files on both Astro versions and in a [Blood publication](../../../tests/src/astro_renderers.blood). Each file appears twice. The morning session starts with server HTML. The afternoon session starts with links to the paper guide. [Browser checks](check.mjs) hold the JavaScript requests, save the original controls and verify their identity after hydration.

## Run the comparison

Use the [journal setup](../README.md#reproduce-the-journal) in a disposable environment without credentials. Refresh both lockfile installs if they predate this example. Run from the repository root with networking disabled.

```sh
BLOOD_OFFLINE=1 blood test --frozen redweft -k island
node experiments/astro/renderers/check.mjs
```

Append `baseline` or `upgrade` for a single run. To separate Blood from the JavaScript tools, run `blood build integration.workshop.main --dev --frozen -o ./build/workshop` and set `WORKSHOP_BINARY` to its absolute path in the test environment. The runner copies the project into temporary directories and checks both builds there.

## Use one renderer

Rendering is optional application code. No widget package is linked into Blood. Pages with no widgets can omit the entry script, the renderer bundles and [the island runtime](../islands/README.md). In this example the client-only widgets share their modules with the hydrated ones.

| Component | Build on Node 26.15.1 | Browser |
| --- | --- | --- |
| [React quantity](src/Prints.jsx) | React and React DOM 19.3.1 with `renderToString`. Astro uses `@astrojs/react` 7.1.4. | [React adapter](adapters/react.js) uses `hydrateRoot` or `createRoot` and calls `unmount` on disposal. |
| [Vue seat](src/Seat.vue) | Vue 3.5.48 with `vue/server-renderer` and `@vitejs/plugin-vue` 6.1.2. Astro uses `@astrojs/vue` 7.1.2. | [Vue adapter](adapters/vue.js) mounts `createSSRApp` or `createApp` and unmounts the instance on disposal. |
| [Svelte label](src/Label.svelte) | Svelte 5.64.0 with `svelte/server` and `@sveltejs/vite-plugin-svelte` 7.3.1. Astro uses `@astrojs/svelte` 9.1.2. | [Svelte adapter](adapters/svelte.js) uses `hydrate` or `mount` and calls `unmount` on disposal. |

1. Select the [component entries](entries) and their matching [view functions](views) for the widgets you use. Pass public data and build the same children on the server and in the browser. Import only the selected renderer packages. The example selects all three.
2. Run the trusted [Vite 8.4.6 build](build.mjs) in a fresh project directory. It writes the server bundle and its private render plan under `.server`. The browser entries and their shared chunk go under `.client`. The entries retain their `mount` exports even though the final page is assembled separately.
3. Run the native generator in that same directory. It preserves the renderer's HTML and hydration markers and publishes the selected client files with `StaticSite.from_export`. Only give it trusted, completed build output. Never pass user HTML as a render plan. The native destination is `native/`. Do not expose the server bundle or the intermediate files.
4. Serve the new output at the site root. No Node process is required to serve static HTML. Publish each build as a unit. The example uses stable entry names, so revalidate scripts when deploying changes. A dynamic SSR service, React Server Components and cross-renderer nested islands are outside this comparison.

## Observed results

The checks used Astro 7.3.3 and 7.5.5, Blood 0.0.25, npm 11.21.3, Playwright 1.66.1 and sandboxed Chrome 159.0.8154.112. Both Astro builds and the Redweft port passed the same checks for props, children, keyboard input, state isolation, direct links, scrolling, navigation and cleanup. Each mount and disposal raised one event per instance. A return visit recreated the six initial states. Blocking the Vue module left its server title and fallback link intact. React and Svelte still handled input. The checks waited for both Astro failure events after the retry. On the next native visit, the trusted loader requested a fresh URL and both Vue widgets recovered. The normal runs reported no hydration warnings.

When the focused Open sea fallback was replaced, Chrome moved focus to the document body on both Astro pins. The React adapter uses a synchronous first commit for a focused client-only alternative. The island can then focus the new button. Compare the [previous behaviour](../../../tests/astro/workshop-before.png) with the [focused control](../../../tests/astro/workshop-after.png). A direct visit to the opening hours loads the navigation and entry scripts. The [shared loader](../../../tests/src/widget_entry.blood) waits until the workshop visit to import the island runtime and renderers. We blocked the first runtime request on a visit from the hours page. The original controls and links stayed usable. The next visit loaded all six widgets once through a fresh module URL.

The [narrow](../../../tests/astro/workshop-narrow.png) and [wide](../../../tests/astro/workshop.png) views show the edited state. The tests also checked a 768 px viewport and keyboard navigation with JavaScript disabled.

| Direct page load | External JS files | External bytes | Inline bytes | Total JS bytes |
| --- | ---: | ---: | ---: | ---: |
| Paper guide, all builds | 0 | 0 | 0 | 0 |
| Workshop, Astro 7.3.3 | 11 | 353135 | 4640 | 357775 |
| Workshop, Astro 7.5.5 | 11 | 354555 | 5187 | 359742 |
| Workshop, Redweft on both locks | 7 | 349324 | 0 | 349324 |

These are uncompressed bytes from distinct JavaScript URLs requested in a fresh browser context plus the UTF-8 text of executable inline scripts. The totals include navigation and hydration. They exclude HTML, data attributes, CSS, network overhead and compression. The figures describe these builds only.
