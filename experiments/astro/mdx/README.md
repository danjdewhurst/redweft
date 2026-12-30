# Compose a Markdown article

[Comparison #268](https://github.com/danjdewhurst/redweft/issues/268) · [Astro MDX integration](https://docs.astro.build/en/guides/integrations-guide/mdx/)

Use the [journal setup](../README.md#reproduce-the-journal). Run `npm ci` again for both pins if the installation predates this fixture. Astro 7.3.3 uses `@astrojs/mdx` 8.1.6. Astro 7.5.5 uses 8.2.1. Both use the journal's Node, Chrome, Blood and Redweft base versions plus the [composition API](../../../redweft-markdown/src/components.blood) in this checkout.

```sh
BLOOD_OFFLINE=1 blood test --frozen redweft.markdown
node experiments/astro/mdx/check.mjs
```

The [comparison](check.mjs) runs both pins. Append `baseline` or `upgrade` to select one. For a separate isolated runner, build `blood build integration.meadow.main --dev --frozen -o ./build/meadow` and set `MEADOW_BINARY` to the copied executable.

The [shared article](src/article.mdx) uses literal props. The [Astro page](src/pages/index.astro) binds the names to Astro components. The [Blood application](../../../tests/src/astro_mdx.blood) registers two typed HTML functions and supplies a keyboard-focusable code wrapper. Only the reviewed reference project runs executable MDX. Do not point the Astro build at untrusted articles.

| Input | Astro 7.3.3 and 7.5.5 | Blood 0.0.25 |
| --- | --- | --- |
| Nested article | Renders the callout and figure | Matched headings, IDs, links, emphasis, escaped text, child order and code. The comparison ignores highlighter theme styles and inter-tag whitespace. |
| [Module import](src/pages/imported.mdx) | Imports a callout and renders the title | `mdx_module` at byte 0 |
| [Expression](src/pages/expression.mdx) | Renders the computed total 3 | `mdx_expression` at byte 11 |
| [Dynamic JSX](src/pages/jsx.mdx) | Computes a span class | `mdx_expression` at byte 0 |

Each rejection exited 1, named the source and produced no export. The article worked without browser JavaScript at 320 and 1024 px. Tab and Enter followed the field key link. The next Tab focused the code block. [Native tests](../../../redweft-markdown/src/components_tests.blood) also cover literal examples, rejected names and props, invalid nesting, duplicate headings and the depth limit. The native renderer does not execute JavaScript or load modules.
