# Port an Astro component

[Comparison #269](https://github.com/danjdewhurst/redweft/issues/269) · [Astro components](https://docs.astro.build/en/basics/astro-components/)

Use the [journal prerequisites and locked packages](../README.md#reproduce-the-journal). Run from the repository root. The first command checks the native cases. The second builds the [reference page](src/pages/index.astro) and [Blood port](../../../tests/src/astro_components.blood) offline. Append `baseline` or `upgrade` to run one pin.

```sh
BLOOD_OFFLINE=1 blood test --frozen integration -k "field cards"
node experiments/astro/components/check.mjs
```

For an isolated browser runner, build `blood build integration.cards.main --dev --frozen -o ./build/cards` and set `CARDS_BINARY` to the copied executable. The [shared runner](../fixture.mjs) takes a temporary copy of the project and uses the journal stylesheet. Only the two comparison projects need Node.

## Required rewrites

| Astro source | Blood equivalent |
| --- | --- |
| The page imports [Markdown frontmatter](src/note.md) and components. | `compose` reads the same fields with `redweft.content.frontmatter` and calls ordinary Blood functions. |
| [Note](src/Note.astro) declares TypeScript props and checks the dynamic boolean during the build. | A `Note` record types the props. `optional_bool` checks the data before constructing it. Omission defaults to false. |
| A conditional adds the field pick. The component forwards the remaining attributes. | `card` chooses typed HTML or an empty value. It forwards only `id`, `aria-label` and `data-habitat`. Extend the record and template together for other attributes. |
| The default and named credit slots each have fallback content. | Optional `html.Html` fields distinguish missing content from an explicitly empty fragment. |
| [Shelf](src/Shelf.astro) forwards tools into [Frame](src/Frame.astro) and wraps the default slot. | `shelf` passes the tools fragment to `frame` and wraps the list in a typed template. No raw markup conversion is needed. |

## Observed results

With the journal toolchain and native framework revision, [the browser comparison](check.mjs) passed on Astro 7.3.3 and 7.5.5. At 320 and 1024 px, scripts were disabled. Both outputs produced the same body tree, text and attribute values. Quotes, angle brackets and an ampersand survived as data. The first card showed the supplied slots and badge. The second showed both fallbacks and no badge. Tab and Enter on **Next card** scrolled to the second card.

Changing the shared `featured` value from `true` to `1` failed both builds with exit 1. Astro reported the component and prop through the explicit guard. Blood reported `frontmatter_type`, `src/note.md`, the field and allowed values. It created no output. The comparison makes no claim about editor type checking.

**Source compatibility is separate.** The untouched Astro page is present during the native probe. Neither `discover_pages` nor `discover_app` registers it. The successful native render uses the port above. [#310](https://github.com/danjdewhurst/redweft/issues/310) tracks optional builds of unchanged source.
