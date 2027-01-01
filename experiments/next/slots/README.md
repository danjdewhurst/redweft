# Seed drawer: slots and intercepted routes

The seed drawer is a list of seeds. A tray beside it shows the seed that you picked, and a click on a seed opens its page in a sheet over the list. The tray and the sheet are two independent slots. The same readers use the drawer on Redweft and on Next.js 16.5.3. All data is synthetic. See [issue #380](https://github.com/danjdewhurst/redweft/issues/380).

This covers Redweft's own [outlets and dialogs](../../../docs/app-navigation.md#navigate-one-outlet-while-keeping-another). The Blood side is a port. It does not show that unchanged Next.js source with slots runs on Redweft: [Estuary log](../adapter/journey.md), the application of [#263](https://github.com/danjdewhurst/redweft/issues/263), has no slots.

![The sheet with one seed is open over the list. The tray below still shows the picked seed.](../../../tests/next/slots-After-redweft-320.png)

## Run it

Start at the repository root with [Blood 0.0.25 and the workspace prerequisites](../../../README.md#quick-start), Node 26.15.1 and Chrome.

```sh
mkdir -p build
blood build integration.seeds.main --release --frozen -o ./build/seeds
cd experiments/next
npm ci
node slots/compare.mjs redweft ../../build/seeds
node slots/compare.mjs next
```

After `npm ci`, both commands work offline. All servers listen on loopback. Each command uses a new folder and prints a JSON report. After each action it compares the address, the title, the page, the tray, the sheet, the typed text and the focus with the [expected lines](expected.mjs). Next.js needs its packages in `experiments/next/node_modules`, not behind a link.

The recorded runs used Ubuntu 26.04 x86-64, Chrome 159, the App Router, Turbopack, `next build` with `next start`, and `cacheComponents: false`. The Blood side is this [fixture](../../../tests/src/seeds.blood) with these [templates](templates).

## Results

| Case | Redweft | Next.js |
| --- | --- | --- |
| Open `/seeds/` or `/seeds/poppy/` directly, or refresh | The full page. The tray shows its default, and no sheet is open | Same |
| Open `/seeds/pick/poppy/` directly, or refresh | The tray has the seed. The page shows its default | Same |
| Pick a seed in the list | Only the tray changes. The list and its text stay | Same |
| Back and Forward between picks | The right seed in the tray. The list and its text stay. Text in the tray is lost | Same |
| Open a seed from the list | The sheet opens at the seed's address. The list, the tray and all text stay | Same |
| Close, Escape or Back | The sheet closes, and the focus returns to its link. Forward after Close opens it again | Same |
| Refresh while the sheet is open | The full page. Back shows the list, and Forward the full page | Same |
| Follow a link to another seed inside the sheet | The full page replaces the list, and the text in the list is lost | The sheet shows the other seed. Back shows the first one |
| Pick a seed from inside the sheet | The sheet closes, and the tray shows the seed. The list and its text stay. Back shows the full page of the seed | The sheet closes, and the tray shows the seed. The list and its text stay. Back opens the sheet again |
| Follow a link to a seed from the site menu while the list is open | The full page. Only a link with `data-redweft-intercept` opens the sheet | The sheet, for each link that starts below `/seeds/` |
| Come from a page without slots | The full page with the default tray | Same |
| Leave with a pick, and come back | By a link, the tray shows its default. By Back, it shows the pick | Same |
| Focus after a link that opens no sheet | `main` | Stays on the link. From inside the sheet it goes to the link that opened the sheet |
| Focus after Back or Forward with no sheet | `main` | Does not move |
| Title | The one title of `layout.html` | Each page below `/seeds/` has its own. The start page and an open sheet have the title of the layout |
| Scripts are off, direct entry | The full page, with the same tray | Same |
| A record is missing, also one with the name `constructor` | 404, in the page and in the tray | Same |
| `/seeds/poppy/more/`, which no page has | 404 | 200 with the defaults, because `@sheet/[...rest]` matches it |
| The tray has no default | `/seeds/` gives 404. `/seeds/pick/poppy/` works | The build fails |

No case loaded a new document, apart from a direct entry and a refresh. The header's text stayed in every visit, Back and Forward that followed it. A refresh clears it.

## What each side needs

- **Redweft.** All pages with the same layout send the same outlets. The start page has no tray, so it sends the empty tray as an ordinary outlet and hides it with CSS. Without the outlet, the router replaces the whole body. With the default mark, it keeps the old pick.
- **Next.js.** The sheet stays open after a visit to another page unless its slot has a page for that address. The drawer has an empty `@sheet/[...rest]/page.jsx` for this. Without it, a pick inside the sheet left the sheet open. This page also causes the 200 above. The dialog, its focus and the way back are application code in [`sheet.jsx`](<app/seeds/@sheet/(.)[id]/sheet.jsx>). Redweft's router has them.

## Limits

This is partial parity. It does not cover `next dev`, Cache Components, the Edge runtime, a prefetch of a slot, loading and error files in a slot, slots inside slots, `(..)` and `(...)` intercepts, a slot that depends on the reader's role, other browsers or screen readers. Scroll positions are in [other checks](../README.md#interrupted-visits). `AppRenderer` gives a page no title of its own, so all Redweft pages here have the title of the layout.
