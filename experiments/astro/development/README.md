# Edit a publication and a mixed app locally

[Local development #272](https://github.com/danjdewhurst/redweft/issues/272) · [Capability matrix](../README.md#capability-matrix) · [Astro development guide](https://docs.astro.build/en/develop-and-build/)

[Tidemark Press](../../../examples/press/src/dev.blood) and [Clay Yard](../../../tests/src/development.blood) both call [`redweft.develop()`](../../../redweft/src/dev.blood). Press builds a catalogue. Clay Yard builds a journal and handles `GET /desk/` on each request. Both commands build the initial public pages before opening an ephemeral IPv4 loopback port. Open the printed URL. Stop with Ctrl+C.

## Run the examples

Start at the repository root with Blood 0.0.25 and the [locked packages](../../../README.md#quick-start) installed. Use a disposable checkout with no private data. Other local programs can read the last successful build. Neither native example needs Node or an outbound connection.

```sh
export BLOOD_OFFLINE=1
sample=$(mktemp -d)
blood build press.main --dev --frozen -o "$sample/press"
"$sample/press" dev
```

Try the [catalogue edits](../../../examples/press/README.md#refresh-while-editing). Stop Press. Use the same shell for Clay Yard.

```sh
blood build integration.development.main --dev --frozen -o "$sample/yard"
cp -R experiments/astro/development "$sample/work"
(cd "$sample/work" && ../yard inspect && ../yard build && ../yard dev)
```

`inspect` prints a versioned JSON deployment manifest without creating files or calling the desk. `build` writes the same manifest to `release/routes.json` and the public files to `release/public/`. It refuses to overwrite an existing release. Only `dev` starts a listener. It serves a fresh in-memory build. The production desk requires a separate runtime host.

Open `/`, `/visit/`, `/notes/ash/` and `/desk/?shift=late` in four tabs. The last page says **Evening shift**. Remove the query to see **Morning shift**. Type a sample label in each tab. Scroll partway down. Edit only the files under `$sample/work`.

1. Change `#ac4728` to `#185998` in [src/yard.css](src/yard.css). The plates turn blue. The labels stay filled.
2. Change **Spring firing** to **Autumn firing** in [src/Seal.html](src/Seal.html). Only the home page and the note reload.
3. In [pages/visit.md](pages/visit.md) change **Fridays** to **Sundays**. Only the visit page reloads. Move this file out of the directory, then move it back to see a 404 recover.
4. In [notes/ash.md](notes/ash.md) change the title and set `draft: unknown`. Read the terminal diagnostic. The previous title remains visible. Set `draft: false` to apply the title. Set `draft: true` to retire the note and its link.

## Connect another app

Implement `redweft.DevSource.build` with the same validation and selection as the export. Return a `redweft.DevSite` with a `StaticSite` and an optional 404 document. Use [`inputs.pages` and `inputs.read`](../../../redweft/src/dev_inputs.blood) for discovered Markdown paths and selected file bytes. Use `inputs.stat` before a read for size or file-kind checks. Use `redweft.DevInputs.new()` for a one-shot build.

Inside the CLI's `std.sys.Host` provider, choose the application layers.

- For a publication, use `provide { PressSource, redweft.NoRuntime } { redweft.develop()? }`.
- For a mixed app, supply the normal handlers and generated router, as in `provide { Kiln, Staff, Yard.Http.App } { redweft.develop()? }`.

Keep runtime paths separate from public files, their directory URLs and the reserved `/__redweft/revision` endpoint. The server rejects a collision with a declared route even if the methods differ. For a page tree such as `WithPages`, public files win. Other paths reach the supplied application. Its custom 404 responses survive. Only the plain unmatched response gets the publication’s 404 document. Keep authorisation inside each handler.

Each request, including a browser poll about once per second, checks the recorded inputs. The first change triggers a full build of the selection. A failed refresh prints the diagnostic code and message once on stderr and keeps the last good output. A repair with identical output leaves the revision unchanged. The server stores one transition. The [loopback guard](../../../redweft/src/local.blood) checks Host and unsafe request origins and sets `Cache-Control: no-store`.

The [client](../../../redweft/src/dev_client.blood) swaps enabled, directly linked same-origin stylesheets after the replacements load. A changed or removed HTML file reloads its own page. Other asset changes, CSS removal, a different 404 document, a failed stylesheet swap or a missed revision cause a full reload. Unsaved input can be lost. JavaScript disabled or blocked by a content security policy requires manual reload. Use complete, uncompressed UTF-8 HTML documents with `</body>`. Marked fragments, downloads and responses with explicit length, range, validators or digests get no client.

The native example also opts into [soft navigation](../../../docs/app-navigation.md). Its development client checks the revision in the arriving document and ignores a late poll from the previous page. The browser test holds a visit response across a destination edit and releases the previous poll on each side of the swap. Both cases reload the changed page.

The native loop watches files the builder reads. It has no module graph for CSS imports or live handlers. Recompile and restart for Blood code changes, including changes to handler declarations. The diagnostics checked here are terminal messages. Editor integration and browser error overlays remain untested.

Both examples require an explicit Boolean `draft` on each note. The Blood example checks for presence in its schema because the collection loader otherwise treats an omitted flag as published.

The editable shared component is a trusted literal HTML file. Clay Yard checks its nesting and permits only `strong` and `em` without attributes. It selects only `visit.md` from the routes discovered under `pages/`. Astro uses [its own route](src/pages/visit.astro).

## Repeat the comparison

Use [the locked comparison setup](../README.md#reproduce-the-journal). Disconnect external networking and allow loopback in the disposable environment. Run at the repository root.

```sh
export BLOOD_OFFLINE=1
blood test --frozen redweft -k development
blood test --frozen examples/press
node experiments/astro/development/check.mjs
```

Append `baseline` or `upgrade` to select one pin. The [runner](../fixture.mjs) builds the native example and prints the revision by default. For a split run, set `YARD_BINARY` to the absolute path of the executable built above. Set `CAPTURE_DIR` to an existing directory to save baseline screenshots from both renderers. The [browser checks](check.mjs) edit independent temporary projects. The [server checks](server.mjs) start and stop local processes and inspect production output.

With the Press executable from the first example, repeat the [catalogue browser checks](../../../tests/press-dev.cjs) using the same installed browser tools.

```sh
NODE_PATH="$PWD/experiments/astro/baseline/node_modules" node tests/press-dev.cjs "$sample/press"
```

## Observed results

The split run used Redweft `329d943` plus this fixture, Blood 0.0.25, Ubuntu 26.04 x86-64, Node 26.15.1, Playwright 1.66.1 and sandboxed headless Chrome 159.0.8154.112. Both [baseline](../baseline/package-lock.json) and [upgrade](../upgrade/package-lock.json) used Vite 8.4.6, [the Node middleware adapter](astro.config.mjs) 11.1.15 and Astro's [development server](reference.mjs) with the toolbar disabled. Replacing `--dev` with `--release` in the Clay Yard build produced byte-identical public files and manifest.

| Edit or check | Astro 7.3.3 and 7.5.5 | Redweft |
| --- | --- | --- |
| CSS colour | Four live documents kept input, focus and scroll | Same |
| Shared component | All four reloaded | Home and note reloaded |
| Visit text | All four reloaded | Visit reloaded |
| Collection title or repair | All four reloaded | Home and note reloaded |
| Mismatched closing tag | Served the mismatched markup. Chrome repaired it. | File and byte diagnostic. Kept the previous page. |
| Invalid draft value | Named the entry and expected a boolean. Kept the previous entry. | Same. Fresh `inspect`, `build` and `dev` exited 1 with `frontmatter_type`. |
| Remove or misspell the draft field after retirement | Schema requires the flag. This exact edit was not replayed on Astro. | The note and link stayed absent. Fresh commands exited 1 with `frontmatter_required`. |
| Remove and restore visit | Link disappeared and the old URL returned 404. The 404 tab needed a manual reload after restoration. | Home and visit reloaded. The 404 tab recovered automatically. |
| Mark as draft and republish | All four reloaded. The note returned 404 and its link disappeared. Republishing required a manual reload of the 404 tab. | Home and note reloaded. A further edit to the draft body left the revision unchanged. Republishing restored the tab automatically. |
| Production build before and after retirement | No development client in the public files or either desk response from the [adapter preview](../platform/reference.mjs). Only the home HTML remained after both retirements. | The manifest matched inspection. The public files and both [desk responses](../../../tests/src/development.blood) were clean. The desk test called the handler in process. |

At 320 and 1024 px the checks found no horizontal overflow. Tabs with unchanged documents kept the typed label and focus. Full reloads cleared the test input. Chrome restored the 110 px scroll offset on the surviving pages. Other browsers may behave differently. A fifth tab at 320 px used Tab and Enter with JavaScript disabled. It required manual refresh. For Redweft, holding a poll across two updates and failing a stylesheet request each forced a reload that preserved the desk query.

The paired baseline captures from both renderers matched byte for byte. See the note [Before](../../../tests/astro/yard-before.png) and [After](../../../tests/astro/yard-after.png) the CSS change, and the [wide home page After](../../../tests/astro/yard-1024.png).
