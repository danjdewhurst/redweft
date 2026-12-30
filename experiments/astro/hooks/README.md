# Opening hours in two publications

[Astro comparison](../README.md#capability-matrix) · [Issue #277](https://github.com/danjdewhurst/redweft/issues/277) · [Astro integrations](https://docs.astro.build/en/reference/integrations-reference/)

Salt Museum and Elm Garden have separate home pages. Each installs the same integration to add a visiting-hours page, a stylesheet and a generated listing. The [Blood application](../../../tests/src/astro_hooks.blood) and [Astro integration](integration.mjs) share the stylesheet and fixture inputs. The native callbacks run in Blood. Running Astro or Vite plugins requires the separate JavaScript build.

## Try the native integration

Use Blood 0.0.25 in this checkout with the locked dependencies installed. Run from the repository root.

```sh
export BLOOD_OFFLINE=1
blood check --frozen
blood lint --frozen
blood test --frozen -k 'site hook'
sample=$(mktemp -d)
blood build integration.hours.main --dev --frozen -o "$sample/hours"
cp experiments/astro/hooks/visit.css "$sample/"
cd "$sample"
./hours museum inspect unused
printf '%s\n' '10:00 – 16:00' > hours.txt
./hours museum build first
./hours garden dev opened
printf '%s\n' '11:00 – 17:00' > hours.txt
./hours garden refresh changed
./hours museum off removed
```

Inspect `first/visit/index.html`, `first/visit.css` and `first/visit.json`. The garden refresh writes the changed public path to `changed/changed.txt`. The final museum export contains only `removed/index.html`. Each successful command writes a version 1 JSON plan to stdout. The inspection command ignores the output argument and needs neither input file. The `route` and `asset` commands deliberately introduce conflicts. Both exit 1 with a diagnostic on stderr and no output directory. Bad arguments exit 2.

## Order and capability

Start with a fresh `StaticSite` containing the application pages. Pass its ownership, the run mode, typed data and declared hooks to [`StaticSite.integrate`](../../../redweft/src/site_hooks.blood). Call `redweft.site_steps` with the same mode and hooks to inspect the exact order without invoking anything.

| Phase | Runs | Opening-hours example |
| --- | --- | --- |
| `Configure` | All | Add `/visit.css` from the supplied text |
| `Routes` | All | Check the opening times and render `/visit/` |
| `Refresh` | Only `SiteRun.Refresh` | Read the supplied change name and report the affected page |
| `Complete` | Only `SiteRun.Build` | Check that both pages exist and generate `/visit.json` |

Each phase visits integrations in declaration order. Each callback receives the phase, mode, typed application input, prior outputs for reading, and an empty site for its contributions. It can call the ordinary page and asset APIs. Callbacks have no ambient filesystem, clock, socket or process capabilities. The caller reads the files and publishes the result. The change name is data. The framework never uses it to open a path.

A duplicate or invalid name fails before the first callback. Duplicate outputs identify both owners and the public path. A rejected contribution discards the candidate. Keep the last successful site active and build a new one after an edit. Leaving out an integration retires its files on the next successful build. [Focused tests](../../../redweft/src/site_hooks_tests.blood) cover ordering, inspection, errors and removal.

## Repeat the reference checks

Return to the repository root. Follow the [isolated setup](../README.md) for the two locked installs and Chrome. With external networking disconnected and no private configuration, run `node experiments/astro/hooks/check.mjs`. Add `baseline` or `upgrade` to select one version. Set `HOURS_BINARY` to an absolute path to reuse the compiled program. Set `CAPTURE_DIR` to a writable private directory to save the baseline views.

The [driver](check.mjs) checks the real Astro build hooks and a Vite watcher. The [browser checks](visit.mjs) start an ephemeral loopback development server for each application and stop it afterwards. Blood receives the same edit through an explicit refresh call. The test host switches to the resulting directory and reloads the page. This establishes a refresh hook. The shared development server and browser update policy have their own [comparison #272](https://github.com/danjdewhurst/redweft/issues/272).

## Observed results

Both applications passed on Astro 7.3.3 and 7.5.5 with Node 26.15.1, npm 11.21.3, Playwright 1.66.1 and Chrome 159.0.8154.112.

- Astro emitted two route-resolution notifications during each successful build. The native route phase ran once per integration. Both changed the displayed times after editing `hours.txt`. Astro used a full reload sent through Vite.
- Astro warned when a file took the injected route and served the application's file. The native build refused the duplicate. Creating `visit.json` with exclusive creation in the Astro completion hook rejected an existing asset. The native planner rejected the duplicate before writing.
- Missing hours failed both builds. The driver kept the previous successful directories, restored the source and rebuilt both outputs. Removing the integration removed the page, link, asset and listing. Native inspection also succeeded with the hours file absent.
- Keyboard activation and return worked with JavaScript disabled. The narrow view scrolled without horizontal overflow. The [320 px](../../../tests/astro/hours-320.png) and [980 px](../../../tests/astro/hours-980.png) museum captures matched the baseline byte for byte.
