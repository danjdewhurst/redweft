# Build a print page and change stock at startup

[Astro matrix](../README.md#capability-matrix) · [Next.js matrix](../../next/README.md#developer-experience) · [Issue #305](https://github.com/danjdewhurst/redweft/issues/305)

Quay Press prints the edition title into a static page. Its browser code shows the paper and ink count. **Check stock** reads `GET /api/stock` from the running application. The response contains one Boolean. All settings and stock data are synthetic.

## Repeat offline

Use a disposable checkout without credentials or application configuration. Follow the [Astro setup](../README.md#reproduce-the-journal) and the [Next.js setup](../../next/README.md#reproduce-the-comparison) through dependency installation. Keep these historical pins out of deployments. Return to the repository root. Disconnect external networking and allow only IPv4 loopback.

```sh
export BLOOD_OFFLINE=1
blood --version
blood check --frozen
blood lint --frozen
blood test --frozen
mkdir -p build
blood build integration.environment.main --dev --frozen -o ./build/proof
node experiments/astro/environment/check.mjs native
node experiments/astro/environment/check.mjs baseline
node experiments/astro/environment/check.mjs upgrade
node experiments/astro/environment/check.mjs next
```

Each [comparison](check.mjs) exits 0 and reports the counts below. The native browser check uses Playwright from the baseline install. For a separate runner, copy the executable there and set `ENVIRONMENT_BINARY` to its absolute path. To save the two screenshots, set `CAPTURE_DIR` to an existing private directory. The runner copies named fixture files into fresh projects, gives each child an explicit environment and removes the projects on exit.

To inspect the [Blood service](../../../tests/src/environment.blood) alone, use the built executable from an empty directory. This needs no frontend packages.

```sh
bin="$PWD/build/proof"
work=$(mktemp -d)
(cd "$work" && env -i "$bin" inspect proof.stock --json)
rmdir "$work"
```

The command returned version 1, operation `proof.stock`, method `GET` and path `/api/stock`. The runner also passed invalid build settings and compared the output byte for byte. The missing operation exited 2 with `unknown_operation`. A request without a fixture exited 1 with `missing_fixture`. All three JSON commands kept stderr empty.

## Inputs and evidence

| Purpose | Astro 7.3.3 and 7.5.5 | Next.js 16.5.3 App Router | Blood 0.0.25 |
| --- | --- | --- | --- |
| Build a title | The [schema](astro.config.mjs) requires `PRESS_EDITION`. The [prerendered page](src/pages/index.astro) reads it from the build process. | The [build configuration](../../next/environment/next.config.mjs) checks the value. A [Server Component](../../next/environment/app/page.jsx) renders it. | The build command accepts `Ebb` or `Flood` and writes typed HTML through `StaticSite`. |
| Publish browser settings | `import.meta.env.PUBLIC_PAPER` uses the public prefix. `INK_COUNT` comes from `astro:env/client` without that prefix. The page converts it to a number. | The [Client Component](../../next/environment/app/stock.jsx) reads `NEXT_PUBLIC_PAPER` and `NEXT_PUBLIC_INK_COUNT` by name. | The build reads `PUBLIC_PAPER` and `INK_COUNT` explicitly. Only the typed `Paper` record goes into the [browser module](proof.js). |
| Check stock | The [endpoint](src/pages/api/stock.js) imports two secret fields from `astro:env/server` inside its handler. | The [dynamic Route Handler](../../next/environment/app/api/stock/route.js) checks both process settings on request. | Startup checks both settings before opening a listener. The handler receives only the result. With `serve --optional-stock`, a wrong setting leaves the result empty and the handler answers 503. |

1. A missing or unknown edition and a wrong ink count failed the build on all four runs. See [Check a whole number](#check-a-whole-number). A separate build without a feed or paper showed **Flood** and **Natural · 4 inks** in Chrome.
2. In Astro, a static page or a browser script that imported a server setting failed the build. In Next.js, a static page failed when it read one, and browser code failed when it imported the settings module. See [Keep server settings out of static pages](#keep-server-settings-out-of-static-pages).
3. The main build used **Ebb**, **Oyster**, the default three inks, a unique test feed and `PRESS_STOCK=true`. A fresh process with only a new feed returned `{"available":false}`. Restarting the same build with another feed and `PRESS_STOCK=true` returned `{"available":true}`. Both responses used `no-store`. Runtime overrides of **Flood**, **Slate** and seven inks left the page and browser label unchanged.
4. A missing, empty or wrongly prefixed `PRESS_FEED` and an invalid `PRESS_STOCK` failed separately. The field appeared in diagnostics. See [Decide what a missing setting stops](#decide-what-a-missing-setting-stops) for the two policies and the default of each framework.

The [output checks](inspect.mjs) search file names and bytes, decoded source maps, HTTP headers and bodies, browser responses, rendered HTML, console messages and command output for the random part of each private marker. The client probes reference the **name** `PRESS_FEED` and fail if its value is defined. The browser check reads all response headers, including cookies, and waits for requests from the final stock update to finish. A 200 during a configuration failure must still contain the built title and stock controls.

The scans found no marker. An unreferenced script, an escaped source map and a child diagnostic each triggered the guard after the previews stopped. A separate check rejects inline source maps, including Base64 maps added to a public module or server bundle.

| Main build | Files checked for changes across restarts | Browser maps | Flight files |
| --- | ---: | ---: | ---: |
| Astro 7.3.3 | 4 | 1 | 0 |
| Astro 7.5.5 | 4 | 1 | 0 |
| Next.js 16.5.3 | 35 | 7 | 9 |
| Native Blood | 3 | 0 | 0 |

The file counts include the map and Flight columns. Next.js includes public files, static chunks, prerendered responses, error pages, segment data and response metadata. These builds enable browser source maps explicitly. The checks also scan server maps and Next.js diagnostics separately. Blood ships the browser module directly and generates no source maps.

At 320 and 1080 px, Tab and Enter reached the button and read the stock. The narrow page scrolled to the control without horizontal overflow. With scripts disabled at 320 px, the **Stock data** link opened the same JSON. The After captures at [320 px](../../../tests/astro/After-quay-320.png) and [1080 px](../../../tests/astro/After-quay-1080.png) matched across all four runs.

## Check a whole number

Astro's `envField.number` reads the start of the text and ignores the rest. A build with `4inks` succeeds and prints 4. If you move such a schema to Blood or Next.js with a strict check, a build that worked can fail. Decide which rule you want before you move.

[counts.mjs](counts.mjs) builds the page with each value on all four runs. It checks the exit status, the number in the published script and the label in Chrome.

| `INK_COUNT` | Astro 7.3.3 and 7.5.5 with `envField.number` | Strict, on all four builds |
| --- | --- | --- |
| `1`, `4`, `9` | The same number | The same number |
| Missing or empty | The default, 3 | The default, 3 |
| `04`, `+4`, `4` with a space before or after it | 4 | Build fails |
| `4inks`, `4.0`, `4e0` | 4 | Build fails |
| `0`, `10`, `-1`, `4.5`, `1e1`, `0x4`, `Infinity` | Build fails | Build fails |
| `inks4`, two spaces, the Arabic digit `٤` | Build fails | Build fails |

`0x4` fails in the first column because Astro reads it as 0. It reads `1e1` as 10.

To refuse part of a number on both Astro pins, list the whole values:

```js
// astro.config.mjs
const inks = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
INK_COUNT: envField.enum({ context: 'client', access: 'public', values: inks, default: '3' }),
```

```js
// In the page
import { INK_COUNT } from 'astro:env/client';
const count = Number(INK_COUNT);
```

`INK_COUNT` is now a string, so change each place that uses it as a number. An error names the setting and lists the accepted values. Make the list with `Array.from` for a range such as 1 to 99. For a range that is too long to list, use `envField.string` and check the text in your own code.

The [Next.js configuration](../../next/environment/next.config.mjs) tests the text with `/^[1-9]$/`. In Blood, parse the text and then compare it with the number. This works for any range of unsigned 64-bit numbers:

```blood
let inks = std.num.parse_u64(digits) ?? 0
if "$inks" != digits || inks < 1 || inks > 9 {
    fail redweft.Diagnostic { code: "invalid_setting", message: "INK_COUNT must be 1 through 9." }
}
```

A diagnostic names the setting and not its value. To check this, the run puts a private marker in a wrong value for each schema. It then searches stdout, stderr and the output files.

## Decide what a missing setting stops

No build needs `PRESS_FEED`, so a build cannot tell you that the server lacks it. Choose one policy for each setting before you move an application.

| | Refuse to start | Serve without the feature |
| --- | --- | --- |
| Use it when | No visitor can do anything useful without the setting. | The rest of the site still works, for example an optional integration. |
| A missing or wrong setting | Exit 1 before anything listens. One line on stderr, nothing on stdout. | The process starts. `/` gives 200. `/api/stock` gives 503 that no cache may store. |
| What a readiness probe sees | The connection fails, so a rolling release keeps the old version. | `/` is ready although stock is down. Probe `/api/stock` too if you need it. |
| Repair | Correct the setting and start the same build again. | The same. |

Both policies name the setting on stderr. Neither prints its value, and the 503 body does not name the setting. The [comparison](check.mjs) tries four faults with each policy on all four builds: a missing feed, an empty feed, a feed with the wrong start and a wrong flag. The exported files do not change.

| | Refuse to start | Serve without the feature |
| --- | --- | --- |
| Astro 7.3.3 and 7.5.5 | `node required.mjs && node dist/server/entry.mjs` | Import `astro:env/server` [inside the handler](src/pages/api/stock.js), in a `try`. |
| Next.js 16.5.3 | `node required.mjs && npx next start` | Read `process.env` in the [handler](../../next/environment/app/api/stock/route.js). |
| Blood 0.0.25 | `proof serve` checks the setting first. | `proof serve --optional-stock` writes the reason once. The handler answers 503. |

[`required.mjs`](required.mjs) is a short script without a package. Copy it beside your `package.json` and run the command from there. Keep its rules the same as the rules in your schema. The comparison starts Astro through its own [`reference.mjs`](../actions/reference.mjs), which uses a free port.

Without one of these policies you get a different failure. [traps.mjs](traps.mjs) repeats each one:

- **An import at the top of an Astro endpoint** gives an empty 500 without a cache policy. A shared cache can then keep it. `validateSecrets` does not help here, because it checks the build and not the server.
- **An error in Next.js `instrumentation.js`** does not stop the process. It prints `Ready`, and then every page gives 500 without `Cache-Control`, also the prerendered one.
- **An error in `next.config.mjs` during `next start`** stops the process with exit 1, but only after it prints `Ready`. Do not use that line as a readiness signal.

## Keep server settings out of static pages

Astro puts all server settings in one module. If a static page imports only `PRESS_EDITION` from `astro:env/server`, the build needs `PRESS_FEED` too. A build machine that has the feed hides the mistake, and the next machine fails.

| The static page | Build without the feed | Build with the feed |
| --- | --- | --- |
| Imports `PRESS_EDITION` from `astro:env/server` | Fails: `PRESS_FEED is missing` | Passes, and hides the mistake |
| The same, with the plugin below | Fails and names the page and `PRESS_EDITION` | Fails with the same message |
| Reads `process.env.PRESS_EDITION`, and the endpoint imports the feed on request | Passes | Passes |

Both Astro pins gave these results. To get the check, copy [`static-settings.mjs`](static-settings.mjs). It is a Vite plugin of about 50 lines without a package:

```js
// astro.config.mjs
import { staticSettings } from './static-settings.mjs';
export default defineConfig({ vite: { plugins: [staticSettings()] } });
```

```text
src/pages/index.astro imports PRESS_EDITION from astro:env/server in a static page.
```

The plugin also finds an import in a shared module, behind an alias, in `import()` and in a `<script>`. One message names the file, all the settings that the file imports and the place, and never a value. For `import *` it says `all settings`. It cannot see an `import()` with a computed name, or a static page that reads `process.env.PRESS_FEED` itself.

| | Static page | Browser code |
| --- | --- | --- |
| Astro 7.3.3 and 7.5.5 | The plugin stops the build. | The plugin stops the build. Without it, Astro reports `ServerOnlyModule` but not the setting. |
| Next.js 16.5.3 | The import alone passes. A read through [`serverSetting`](../../next/environment/app/settings.js) stops the build and names the setting. | `server-only` stops the build. |
| Blood 0.0.25 | The [build command](../../../tests/src/environment.blood) sees three named settings. A read of another one gets nothing, and the check then reports it as missing. | Only the typed `Paper` record goes into the browser module. |

[imports.mjs](imports.mjs) makes each mistake with a private marker as the feed. It clears the output and the caches before each build. No page, script, source map or message contained the marker.

## Versions and limits

Tested on Linux x86-64 with Redweft `6956492c749a78bf012bbdc75dd9ebed3ac7b4f6` plus this fixture. Blood 0.0.25 used the frozen workspace lock and a development binary. The JavaScript tools used Node 26.15.1, npm 11.21.3, Playwright 1.66.1 and sandboxed headless Chrome 159.0.8154.112.

- Both Astro production builds used Vite 8.4.6 with source maps, server output and `@astrojs/node` 11.1.15 in standalone mode. The [loopback host](../actions/reference.mjs) starts the generated handler.
- Next.js used Turbopack, two workers, the Node runtime, `cacheComponents: false`, `productionBrowserSourceMaps: true` and `next start`. The installed React and React DOM versions were 19.3.1. The server and hydrated browser reported React `19.3.0-canary-89d7b2b4-20261123`. Browser React DOM reported the same canary.

This is a native port in the checkout. Validation and defaults are application code in Blood and Next.js. The Blood port uses no environment loader, JavaScript compiler or new runtime dependency. The feed check only validates a synthetic prefix. It provides no authentication. The experiment covers these settings and plain synthetic markers. It does not cover environment file loading or expansion, development reloads, changed settings inside a running process, Edge deployments, unchanged source compatibility or [public hosting](https://github.com/danjdewhurst/redweft/issues/262).
