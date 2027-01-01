# Issue desk

[Next.js matrix](../README.md#native-behaviour) · [Issue #291](https://github.com/danjdewhurst/redweft/issues/291) · [Forms guide](https://nextjs.org/docs/app/guides/forms)

An editor changes the title of issue #1. The page shows the new title at once and locks the form. Then the reply confirms the title, or puts the saved title back and says why. Without scripts, the same form posts a document and gives the same messages.

**Partial native match.** Redweft provides [`form_script` and `form_response`](../../../redweft/src/optimistic_forms.blood). The [Blood desk](../../../examples/tracker/src/desk.blood) uses the tracker's permission check, validation and transaction. The [Next.js desk](app/editor.jsx) uses a Server Action, `useActionState`, `useFormStatus` and `useOptimistic`, with its own copy of the rules in [store.js](app/store.js).

## Try the Blood desk

Start at the repository root with [Blood 0.0.25 and the workspace prerequisites](../../../docs/workspace.md#run-the-issue-tracker). The second argument of `serve` chooses the role.

```sh
mkdir -p build
blood build tracker.desk.main --release --frozen -o ./build/desk
desk="$PWD/build/desk"
issues="$(mktemp -d)/issues.sqlite"
"$desk" seed "$issues"
(cd experiments/next/forms && "$desk" serve "$issues" editor)
```

Open the address that it prints. Press Ctrl-C to stop it. The database has two synthetic issues.

## Reproduce the comparison

Follow the [locked setup](../README.md#reproduce-the-comparison) through `npm ls --depth=0`. Disconnect external networking and keep loopback available. Build the desk as above, then run both sides.

```sh
cd experiments/next
node forms/compare.mjs redweft ../../build/desk
node forms/compare.mjs next
```

`make browser-optimistic_forms` runs the Redweft side without Next.js. CI runs it on each change.

Each run makes a new database, starts a server for a reader, one for an editor and one after a restart, and prints a JSON report. The Redweft run used a release build. Set `STUDIES_CAPTURE_DIR` to an existing directory to keep captures. The recorded runs used Ubuntu 26.04 x86-64, Node 26.15.1, Playwright 1.66.1, Chrome 159.0.8154.112 and Next.js 16.5.3 with the App Router, Turbopack, the Node.js runtime and `cacheComponents: false`. React and React DOM were 19.3.1, and the page reported `19.3.0-canary-89d7b2b4-20261123`.

## Results

The [driver](browser.mjs) holds the real request, so it can look at the page while the edit is pending. A second SQLite connection checks the rows after each step. It also notices a commit that writes the same title again. A browser without scripts reads the cached list after each reply.

| Case | With scripts, both sides | Without scripts, both sides |
| --- | --- | --- |
| Edit in flight | The heading shows the draft as text. The field and button are disabled, `aria-busy` is true and the status says **Saving…** | The browser shows its own progress |
| Saved | Title, field and comparison value are the saved ones. Focus returns to the button | Same |
| Blank or 81 two-byte letters | The saved title returns. The draft stays. The field has the error text, `aria-invalid` and the focus | Same |
| A reader submits | The saved title returns, with a message. Nothing is written | Same |
| Another editor saves first | The winning title shows, and the draft stays. A second try cannot overwrite it | Same |
| Enter again, or `requestSubmit`, while pending | One request | Not tested |
| Focus on another link while pending | Focus stays on that link | Does not apply |
| The same edit again | **This title is already saved.** No write, and the cached list stays warm | Same |
| The request is lost | The old title returns, with **No reply. Check the saved title before retrying.** The same edit again is saved once | Not tested |
| The reply is lost after the write | The old title returns with the same message, although the new one is saved. The same edit again finds it and writes nothing | The browser shows its error page. A copy of the form finds the saved title and writes nothing |
| An old reply arrives after a newer edit | The old tab shows its own result. A reload shows the newer title. The newer row stays | Not tested |

The Blood desk has two more cases. A reply for a form that a soft visit has replaced is ignored, also when the new form has the same ID. A reply without the `X-Redweft-Form` header counts as a lost reply. [Another test](../../../tests/optimistic_forms.cjs) checks controls named `id`, `method` and `action`, a text with line breaks, and a form that leaves the page and comes back. The Next.js desk uses document links, so it has no replaced form.

Both sides keep the cached list until a title really changes, and a changed title replaces it.

See the edit in flight on [Redweft](../../../tests/next/forms-After-redweft-pending-320.png) and [Next.js](../../../tests/next/forms-After-next-pending-320.png), and a refused title on [Redweft](../../../tests/next/forms-After-redweft-invalid-1280.png) and [Next.js](../../../tests/next/forms-After-next-invalid-1280.png).

## Differences that remain

| Subject | Redweft | Next.js |
| --- | --- | --- |
| Status of a refused edit | 400, 403 or 409 | 200 |
| Reply with scripts | The complete HTML page. The script takes the form from it | Flight, `text/x-component` |
| Optimistic output | The text of one element, from one field | Any React state |
| A 303 redirect after the write | Counts as no reply. Answer with the page | `redirect()`, not tested here |
| A reply that never comes | The script gives up after 15 seconds | This fixture sets no limit |
| Files and multipart forms | Use the normal document post | Supported, not tested here |

## Limits

The comparison uses one server process, one role for each process, Chrome and loopback. It does not cover a login that ends while the form is open, React transport outside Next.js (#263), an edit of a list item, Cache Components, a development server, other browsers or a screen reader. Two tabs do not tell each other about an edit.
