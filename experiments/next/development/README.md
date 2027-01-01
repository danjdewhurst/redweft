# Edit a running application

[Clay Yard](../../astro/development/README.md) is a small workshop journal. Here the same four pages run in `next dev` and in Redweft's development server. A label field has focus and unsaved text in each tab. The driver edits a file, looks at all four tabs, breaks the file and repairs it. All data is synthetic. See [issue #378](https://github.com/danjdewhurst/redweft/issues/378).

**Result.** For code, Next.js keeps more: it changes a component in place, and the field keeps its text, focus and scroll position. Redweft reloads each page whose HTML changed, and the text is lost. For files that the page only reads, Redweft is ahead: it finds the edit itself, and Next.js shows the old data until you reload. After a broken edit, Next.js puts an error over the page. Redweft keeps the last good page and prints the error in the terminal only.

| Next.js 16.5.3 after a broken component | Redweft after the same edit |
| --- | --- |
| ![An error dialog with the file, the line and the code covers the page](../../../tests/next/yard-broken-next.png) | ![The page looks the same as before the edit](../../../tests/next/yard-broken-redweft.png) |

## Run it

Use the [isolated setup](../README.md#reproduce-the-comparison) through `npm ls --depth=0`. Start at the repository root with Blood 0.0.25 and Chrome.

```sh
export BLOOD_OFFLINE=1
node experiments/next/development/compare.mjs next
node experiments/next/development/compare.mjs redweft
```

Both commands work offline and listen on loopback only. Each one copies the files into a new folder, edits the copy, prints a JSON report and compares it with the [expected results](expected.mjs). The Redweft command also builds the [Blood fixture](../../../tests/src/development.blood) three times, and one of these builds must fail.

The recorded runs used Ubuntu 26.04 x86-64, Node 26.15.1 and Chrome 159 with a window of 320 by 380 px. Next.js used the App Router, Turbopack and `cacheComponents: false`. The App Router runs the React that Next.js contains, `19.3.0-canary-89d7b2b4-20261123`, and not the installed 19.3.1.

## Results

"Kept" means that the tab kept its document, the text in the field, the focus and the scroll position. "Reloaded" means one new document, and the driver counts them. The driver looks at all tabs many times each second from the edit on. After 2.5 s the view must stay the same for 2 s more. So "no change" means that no look in about 4.5 s found a change. Redweft's page asks for changes each second.

| Edit | Next.js | Redweft |
| --- | --- | --- |
| Colour in the stylesheet | All tabs changed and kept | Same |
| Server component on two pages | Changed and kept | Both pages reloaded. Only the scroll position stayed. The other two tabs kept |
| Text of one page | Changed and kept | That page reloaded. The other three kept |
| Title in a Markdown file that the page reads | **No change.** A reload by hand showed it | The two pages that use it reloaded |
| Invalid value in that file | No change. After a reload by hand, an error page with the file and the field | The old page stayed. The terminal named the file and the field |
| Valid value again | **The error stayed** until a second reload by hand | The pages had never changed, and kept |
| Syntax error in a component | An error over all four tabs, also over the two that do not show the component. The page below kept its text and lost the focus | The old page stayed and kept. Only the terminal told the file and the byte |
| Repair | The error went away without a reload. The text was still there | Kept |
| One more edit after each repair | Changed and kept. For the data file, again only after a reload by hand | The pages that use the file reloaded. The stylesheet changed and kept |
| Extra `}` in the stylesheet | An error over all tabs. They keep the last valid stylesheet | No message. Redweft does not check CSS. The tabs got the brace, and the browser ignored it |
| Page file removed and restored | The open tab showed a 404, then the page again. The others kept. The start page still had its link, which is written by hand | Same for the open tab. The start page makes its links from the pages, so it reloaded without the link, and then with it |
| Request-time page | Changed and kept | **Needs a build and a new process.** See below |
| Client component | Changed and kept. With one more hook, React reset the text and the focus | No equivalent. A module is a browser asset, and an edit reloads the page |
| Client component that throws | An error page in place of the content. After the repair, one automatic full reload | No equivalent |
| Configuration file | The server started again by itself. All tabs reloaded | No equivalent. The configuration is Blood code |

### Automatic updates, builds and restarts

| Step for Blood code in Redweft | Result |
| --- | --- |
| Edit the handler, server still runs | No change and no message. The server does not watch `.blood` files |
| Build broken code | Exit 1. The compiler names the file. The old server and its four tabs go on |
| Build repaired code | Exit 0. The old server still shows the old text |
| Stop the old server and start the new one | The new server has another port. The old tabs kept their text. They went on asking the old address and did not get the new page |
| Open the new address | The new text |

## What this means for your work

- **On Next.js**, do not trust an open page after you edit a file that it reads with `readFile`. Reload it. To get automatic updates, import the data as a module, as the visit page does with [`hours.json`](app/visit/hours.json).
- **On Redweft**, keep the terminal in view. A page that does not change after an edit can mean an error. Put text and data in files that the builder reads, because these need no build.
- **On Redweft**, save a long form before you edit its page.

## Limits

This is partial parity. The comparison does not cover the Pages Router, Webpack, Cache Components, Edge, a class component, state in a shared layout across client visits, editor integration, several edits at the same time, other browsers or screen readers. It gives no times. Redweft's [soft navigation](../../astro/development/README.md#connect-another-app) during an edit has its own test.
