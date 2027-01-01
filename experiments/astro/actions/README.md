# Edit a print label

[Astro comparison](../README.md#capability-matrix) · [Issue #302](https://github.com/danjdewhurst/redweft/issues/302) · [Astro Actions](https://docs.astro.build/en/guides/actions/)

Low Water Press edits the caption and featured flag of **Ebb tide**. **Flood tide** must stay cached. The [Astro actions](src/actions/index.ts) and [Blood service](../../../tests/src/labels.blood) each use one operation for both submissions. The browser [controls](src/editor.js) and styles are shared. All data is synthetic.

## Repeat offline

Follow the [isolated setup](../README.md#reproduce-the-journal). Disconnect external networking and allow only loopback. Run from the checkout root with the locked packages installed.

```sh
export BLOOD_OFFLINE=1
blood check --frozen
blood lint --frozen
blood test --frozen
node experiments/astro/actions/check.mjs
```

Append `baseline` or `upgrade` to select one pin. The [runner](check.mjs) builds fresh server projects and type-checks the generated action client with TypeScript 5.9.3. It starts a new process for each run. The conversions run sends one distinct edit for each case in [Port a form](#port-a-form). Blood repeats the direct and conversions runs with `ported` as its argument, and the direct and client runs with the script from Astro. For a separate runner, create `build/`, run `blood build integration.labels.main --dev --frozen -o ./build/labels` and set `LABELS_BINARY` to its absolute path. For the run with Astro behind Blood, do the same with `integration.astro_server.main` and `ASTRO_FRONT_BINARY`. Set `CAPTURE_DIR` to an existing private directory for the baseline run's native images.

Tested on Linux x86-64 with Redweft `8aad1e0451a7670b3a297031def85bc1812dd47d` plus this fixture and Blood 0.0.25. Both [Astro builds](astro.config.mjs) use server output, `@astrojs/node` 11.1.15 in standalone mode and `memoryCache()`. The tests read the locked devalue packages (5.9.4 and 6.0.4). Blood needs neither package. No feature flag is needed. Node 26.15.1, Playwright 1.66.1 and sandboxed Chrome 159.0.8154.112 run the comparison.

## Observed behaviour

| Check | Astro 7.3.3 and 7.5.5 | Native Blood |
| --- | --- | --- |
| Scripts off | The [form](src/pages/index.astro) posts to `/?_action=label`. The page reads `Astro.getActionResult` and issues a 303 to `/prints/ebb/` on success. | The generated form URL is `/label`. [FormActions](../../../redweft/src/app_actions.blood) checks the submission. The handler returns the same redirect. |
| Scripts on | The [typed caller](src/client.ts) posts JSON to `/_actions/save/`. The generated client decodes the saved row from `application/json+devalue`. | [CheckedBodies](../../../redweft/src/request_body.blood) and Blood's decoder check `POST /save`. The response is a typed row encoded as ordinary JSON. |
| Conversion | Both trim the caption. A checked box sends `true`. Omitting the box clears it. The client sends a Boolean. Astro also accepts `on`, takes the first repeated caption and drops extra fields with this Zod schema. | Same edits with an explicit checkbox value. `on`, repeated captions and unknown form fields return 400, unless the application [ports the form](#port-a-form). Extra JSON fields return 422. |
| Field errors | Blank text returns 400 and focuses the caption. JSON `"true"` in place of a Boolean returns 400 with `fields.featured`. | Blank text returns 400 with the same focus. The JSON type error returns 422 with `field: "featured"`. |
| Direct requests | Missing role, reader and foreign origin return 403. Oversized bodies return 413. An older revision with a different edit returns 409. | Same statuses. Both applications check the editor role inside the operation and limit bodies to 1024 bytes. |

### Port a form

Astro converts some input before the handler runs. Blood refuses it by default. Either change the form, or keep the form and list the field in a [`FormPort`](../../../docs/request-checks.md#accept-forms-from-an-older-application). The [fixture](../../../tests/src/labels.blood) reads its port from `astro_form`. The handler is the same in both modes.

| Input | Astro 7.3.3 and 7.5.5 | Blood by default | Blood with the port | Change to the form or caller |
| --- | --- | --- | --- | --- |
| Checked box without a `value` (`featured=on`) | Saves true | 400 | Saves true | Set `value="true"` |
| Unchecked box | Saves false | Saves false | Saves false | None |
| Two captions | Saves the first | 400 | Saves the first | Send one |
| Field `unused` | Drops it | 400 | Drops it | Remove it |
| Another extra field | Drops it | 400 | 400 | Remove it |
| `featured=no` | Saves true | 400 | 400 | Send `false` or omit it |
| `featured=1` | Saves true | Saves true | Saves true | None |
| Extra JSON field | Drops it | 422, names the field | 422, names the field | Remove it from the caller |
| JSON `"true"` for a Boolean | 400, names the field | 422, names the field | 422, names the field | Send `true` |

The [check](check.mjs) sends each form as a reader and then as an editor, to both Astro pins and to Blood in both modes. A reader gets 403 for every form that an editor can send, and nothing changes. After each request the check reads the stored rows, the writes and the render counts.

### Keep Astro's generated caller

You can move the operation to Blood first and keep the browser code. Astro still builds the script, and `actions.save(...)` stays in your source without a change. A layer in [`astro_caller.blood`](../../../tests/src/astro_caller.blood) connects it. Copy that file into your application. It is not part of the Redweft package.

```blood
let actions: Vec<integration.astro_caller.CalledAction> = [
    integration.astro_caller.CalledAction { address: "/_actions/save", path: Prints.Http.Url {}.save() },
]
provide { integration.astro_caller.AstroCaller(actions) } {
    // Start your server here, inside your other layers.
}
```

The layer sends a POST for a listed address to the native route and translates the reply. Any other method there gets 405. Requests for other addresses pass without a change. If Astro has a `base`, put it before `/_actions/`. Validation, permission and the write stay in the native operation. `POST /save` still answers with ordinary JSON.

| Native result | What the generated caller gets |
| --- | --- |
| 200 with JSON | `data`, in the devalue format that Astro reads |
| 204 | Neither `data` nor `error` |
| 400 or 422 that names a field | `isInputError(error)` is true. `error.fields` has the field. The status is 400. |
| 401, 403, 404, 405, 409, 413, 415, 429, 503, and 400 or 422 without a field | `error` with the same status, its Astro code, and the message of the handler |
| Any other status, or a 200 without JSON | `error` with status 500 |

The [comparison](check.mjs) takes the script that Astro built, serves the same bytes from Blood and repeats the direct and Chrome journeys on both pins. They cover the address, the saved row, pending controls, a field error, a denial, a conflict, an oversized body, an outage, and a lost reply with a retry. The stored rows, writes and render counts match Astro.

Know these limits:

- **Types.** The caller gets its TypeScript types from the Astro action definition. Nothing compares them with the Blood record. If you change one, change the other, and keep the definition in the Astro project for the build.
- **Values.** Only JSON values cross. `Date`, `Map`, `Set`, `URL` and `undefined` do not. An integer above 2^53 loses precision in the browser. Send it as text. A 200 reply with a field named `__proto__` at any depth becomes an `error` with status 500, because Astro cannot read it. The action can have written by then.
- **Input.** An extra field or a wrong type gives an input error, because the native rules stay strict. If its name is `constructor` or another member that all JavaScript objects have, the caller gets a normal `error` with the native status, 400 or 422. Astro's client would throw on an input error for it. An action with `accept: 'form'` that the script calls sends multipart data. Blood answers 415.
- **Messages.** A refusal before the handler has the text `The action failed (HTTP 413).` Astro names the limit. The Blood listener has its own limit, 1 MiB by default. It refuses a larger body in plain text before any layer runs, and the caller then reports status 500 with the text `Content Too Large`.
- **Headers.** Cookies and the cache policy pass through. `ETag`, `Content-Encoding` and other fields about the native bytes do not. Put a layer that compresses replies outside `AstroCaller`.
- **Runtime.** The browser needs the Astro script, which contains devalue. The server needs neither Node nor Astro. Build the script again after an Astro upgrade, and repeat this comparison, because Astro does not document the wire format.

To remove the layer later, replace `actions.save` with the [`fetch` caller](src/editor.js) and delete the file.

### Keep the action in Astro

Blood cannot run an Astro action. `defineAction`, Zod, `cache.invalidate` and `Astro.getActionResult` need Node. If you do not want to change them yet, keep Astro as a private process and put Blood in front of it. Blood then serves the routes that you have moved and sends the others to Astro.

[`astro_server.blood`](../../../tests/src/astro_server.blood) has the `AstroRoutes` layer and a small server that uses it. Copy it into your application. It is not part of the Redweft package.

```blood
let server = integration.astro_server.AstroServer {
    address: "http://127.0.0.1:4321",
    authority: "press.example",
    routes: ["/", "/_actions/*", "/_astro/*", "/prints/*", "/state"],
}
provide { integration.astro_server.AstroRoutes(server) } {
    // Start your server here, inside your other layers and an HTTP client.
}
```

The layer needs an HTTP client that can reach a private address. The `main` function of the file sets `allow_http` and `allow_private_ips` for it. Use that client only for this layer.

Start Astro on a loopback address, for example with `HOST=127.0.0.1 PORT=4321 node dist/server/entry.mjs`. List your public host in [`security.allowedDomains`](astro.config.mjs) of the Astro project, because Astro compares it with `Origin`. The fixture had that setting before this test.

The [comparison](check.mjs) checks the SHA-256 of every file in `src`, the configuration and the server script. They are the files from #302. No source changed. On both pins the same checks as for Astro alone pass through Blood: the script-free form and its redirect, the typed caller, permissions, field errors, stale edits, reload, Back, and a lost reply with a retry. The stored rows, writes and render counts are equal.

| Part | Runs in |
| --- | --- |
| Validation, permission, action, rows | Astro |
| Page cache and `cache.invalidate` | Astro |
| The choice of route, `/studio.css`, and a refusal of a wrong `Host` | Blood |

Know these limits:

- **Cache.** Do not put a Blood page cache in front of these routes. It does not see `cache.invalidate`.
- **Waiting.** Blood waits for Astro and serves nothing else during that time. With a reply that took 1.5 seconds, a request for `/studio.css` waited too. Astro gets 10 seconds by default (`timeout_ms`), and then the visitor gets a 504.
- **Failure.** If Astro is down, its routes answer 502 with `no-store`. The native routes continue. Blood sends a POST only once. It can repeat a GET or HEAD if the connection closes before a reply. After a 502 or 504 the action can have run, so a retry must be safe.
- **Size.** Blood holds the whole reply in memory and does not stream it. A reply above 8 MiB gives 502.
- **Paths.** Astro resolves dot segments and decodes the path. Blood answers 400 for a path in the list that contains a dot segment, a backslash, an encoded slash, an encoded percent sign or two slashes together. Otherwise `/prints/../other` could reach a route that you did not list.
- **Actions.** An Astro page runs any action that `?_action=` names. If you list one page, you expose every action to the permission check in that action.
- **HEAD.** Blood sends a GET to Astro and returns the headers and the length of that reply. It does not send `Range`.
- **Headers.** Cookies, `Origin` and your own request headers pass through. Blood replaces each `X-Forwarded-*` field that a visitor sends. `Astro.clientAddress` is the address of Blood.

### Choose how to move an action

| Choice | Server runtime | Change in the Astro source | Choose it if |
| --- | --- | --- | --- |
| [Keep the action in Astro](#keep-the-action-in-astro) | Blood and Node | None | You move other routes first. |
| [Keep Astro's generated caller](#keep-astros-generated-caller) | Blood | None in the browser code. The operation is native. | The server must stop using Node, and the browser code can wait. |
| Port the operation and the caller | Blood | The native version replaces both. | You want typed Blood records, offline tests and no Astro build. |

The third choice does not use either file, and this fixture runs it without an Astro process. Move one action at a time. An action and the rows that it writes must stay in one runtime.

Pending controls, focus and retry policy are application code. The [Chrome checks](visit.mjs) hold a POST before delivery. The original document stays in place. The enhanced form disables its controls and announces **Saving…**. The script-free form uses document navigation. A simulated 503 keeps the draft and focuses **Save label**. The enhanced success shows the returned caption and flag. Enter on **View print** opens the same result as the redirect. Reloading the saved print and going Back and Forward between GET pages issue no further POST.

In script-free Chrome, going Back from the saved print directly to the preceding 503 entry **repeated the rejected POST**. The outage had ended. The retry matched the stored revision's values and redirected to the same print. The tests check the exact replayed bytes, stored rows and cache counts. Applications must check permission on every submission and handle retries.

In a second tab, a stale submit returns 409 and keeps the proposed caption for copying. **Open current label** makes a GET for the latest revision in both clients. Compare [before](../../../tests/astro/Before-labels-conflict-320.png) and [after](../../../tests/astro/After-labels-conflict-320.png). The earlier recovery message suggested reloading a POST.

The direct HTTP case saves 900 ampersands as its second caption. The JSON request fits the 1,024-byte limit. HTML escaping takes 9,000 bytes for the caption in the title and heading alone. Both reads return the saved print. The native fixture allows 16 KiB per cached render.

Submitting the same caption unchanged without scripts encodes every ampersand as `%26`. The form sends revision 3 and omits the unchecked box. The body takes 2,719 bytes. Both applications return 413 and keep both rows, two writes and four renders. When porting a form, size the request limit for the encoded fields or restrict the input so it fits both transports.

The test discards a real 303 or 200 after the second edit. It checks the rows and warms the updated print before retrying the identical bytes. The client offers a retry. Without scripts the test submits a second tab's copy of the old form. Both finish with **Dusk + salt** unfeatured at revision 3, **North pier** featured at revision 1, two writes and four renders. Both caches start with two renders. Each change invalidates only `print-ebb`. Denial, validation, failure and retry add none.

After captures show the editor at [320](../../../tests/astro/After-labels-320.png) and [1080 px](../../../tests/astro/After-labels-1080.png) and its result at [320](../../../tests/astro/After-labels-print-320.png) and [1080 px](../../../tests/astro/After-labels-print-1080.png). The narrow keyboard run checks scrolling and focused controls.

## Porting limits

Replace `defineAction`, Zod, the Astro form result and the generated proxy with Blood records, HTTP routes, typed HTML and a hand-written, type-checked `fetch` caller. You can [keep the generated caller](#keep-astros-generated-caller) for a time. You can also [keep the action in Astro](#keep-the-action-in-astro). Blood does not run `defineAction` itself. The role and outage headers are test inputs anyone can send. Never deploy this fixture. Its rows and caches live in one process. A replay succeeds while the row still matches the edit. There is no durable retry key. Blood uses fixed fixture time. Crashes, concurrent edits, multipart uploads and real authentication are untested. [#291](https://github.com/danjdewhurst/redweft/issues/291) covers optimistic updates and reconciliation. [#303](https://github.com/danjdewhurst/redweft/issues/303) covers wider cache behaviour.
