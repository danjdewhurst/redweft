# Accessibility of a content site and a form

A person who uses a keyboard or a screen reader must get the same page from both frameworks. This compares two existing ports in Chrome: [Tidal studies](../README.md#page-results), a small print catalogue, and the [Issue desk](../forms/README.md), a form that saves a title. All data is synthetic. It belongs to [#264](https://github.com/danjdewhurst/redweft/issues/264).

**No problem found in 38 page states on each side. In Chrome's accessibility tree, both sides have the same roles, names, text, field values and states.** One difference is the focus after a link: Redweft moves it to `main`, and Next.js leaves it on `body`. No person with a screen reader took part.

## Run it

Start at the repository root with [Blood 0.0.25 and the workspace prerequisites](../../../docs/workspace.md#run-the-issue-tracker). Follow the [locked setup](../README.md#reproduce-the-comparison), which makes `native-build`. Then build the desk and compare:

```sh
mkdir -p build
blood build tracker.desk.main --release --frozen -o ./build/desk
cd experiments/next
node accessibility/compare.mjs native-build ../../build/desk
```

The command builds both Next.js applications, starts each server on loopback and prints a JSON report. It exits 1 if a page has a problem or if the two sides differ. It works offline. Set `STUDIES_CAPTURE_DIR` to an existing folder to keep a picture of each state.

The recorded run used Ubuntu 26.04 x86-64, Node 26.15.1, Chrome 159.0.8154.112 and Next.js 16.5.3 with the App Router, `next start` and `cacheComponents: false`. The Redweft side used release builds.

## What each page must pass

The [checks](../../astro/accessibility.mjs) are the ones of the Astro journal. Each state ran at 320 and 1280 CSS px, with scripts on and off.

| Check | Rule |
| --- | --- |
| Structure | One banner, one `main`, one first-level heading, and no skipped heading level |
| Names | Each link, button, field, heading and picture has a name |
| Content | The text of `main` on the screen is also in the accessibility tree |
| Contrast | 4.5 to 1 for text, or 3 to 1 for large text. Disabled controls and their labels do not count |
| Keyboard | Tab reaches each link, button and field in page order. Each stop is in view and has an outline of at least 2 px with a contrast of 3 to 1 |
| Reflow and zoom | No sideways scroll at 320 px, and the page does not stop zoom |
| Same on both sides | Title, Tab order, and these parts of the tree: roles, names, heading levels, text, field values, descriptions, `invalid`, `busy`, `disabled`, and the roles `alert` and `status`. The route announcer of Next.js is not part of the page |

## Results

| State | Result on both sides |
| --- | --- |
| The list and two prints, opened directly | No problem |
| A print after a link from the list | No problem. With scripts, the next Tab goes to the first link of the new print. Without scripts, the browser loads a document, and Tab starts at the Notes field |
| The form at rest and the list of issues | No problem |
| A refused title | The field is invalid, and its description is the error text. The same text is in an alert |
| Saving, with scripts | The group of controls is busy and its controls are disabled. The status says `Saving…` |
| A saved title and a conflict | The status has the message |

The lowest contrast was 6.05 to 1 on both sides.

### After a link

The command also fails if one of these results changes. With scripts, both sides keep the document.

| With scripts | Redweft | Next.js |
| --- | --- | --- |
| Focus | `main`, with the name "Tidal studies" | `body` |
| Text in the route announcer | Redweft has no announcer | Empty |
| Next Tab | The link to the other print | Same |

Next.js announces a new title. This catalogue has one title for all pages on both sides, because its layout sets it, so nothing was announced. Give each page its own title in an application. See the [metadata comparison](../metadata/README.md).

## Check the checks

Eight controls each damage the Redweft pages: `--contrast`, `--ring`, `--hidden`, `--heading`, `--landmark`, `--name`, `--reach` and `--reflow`. The command then prints what the audit found. It exits 1 if the audit named this damage and nothing else. It exits 3 in all other cases, also when the command itself fails.

```sh
node accessibility/compare.mjs native-build ../../build/desk --contrast
```

All eight exited 1.

## Limits

These checks find some barriers and not all. They do not show that a page conforms to WCAG. They do not cover a screen reader, other browsers, touch targets, text spacing, forced colours, `next dev`, static export or error pages. The contrast check does not read the value of a field, a list marker or a border. The saving state has no Tab check, because the [form comparison](../forms/README.md#results) checks the focus there.
