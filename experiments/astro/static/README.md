# Publish selected Astro pages

[Comparison #310](https://github.com/danjdewhurst/redweft/issues/310) retains an unchanged [.astro page](../components/src/pages/index.astro) and a second [layout that imports MDX](../mdx/src/pages/index.astro). Astro compiles these projects. A [Blood example](../../../tests/src/astro_static.blood) selects the public output and adds its own robots file. This is an optional static build integration. Redweft does not compile Astro syntax or run a Node service.

## Reproduce

Use the [locked journal setup](../README.md#reproduce-the-journal) and a disposable workspace without credentials. Disconnect external networking. From the repository root run

```sh
BLOOD_OFFLINE=1 blood test --frozen redweft
node experiments/astro/static/check.mjs
```

Append `baseline` or `upgrade` to select one pin. To separate the build from browser checks, build `blood build integration.astro_static.main --dev --frozen -o ./build/astro-static` and set `ASTRO_STATIC_BINARY` to the copied executable. The [runner](check.mjs) creates a temporary project for each test.

## Integrate a trusted static build

1. Build the original project with a locked Astro toolchain and a fresh output directory. Stop if the build fails. Astro can execute frontmatter, imports and integrations with the build user's permissions. Only build reviewed projects in an isolated environment.
2. Select every public page and asset explicitly. For the field cards use `let site = redweft.StaticSite.from_export("dist", ["/", "/journal.css"])?`. The [importer](../../../redweft/src/static_import.blood) reads `dist/index.html` and `dist/journal.css` without changing the bytes. It does not follow links in the document or discover other files. Trust the root's parents. Keep the build directory private and immutable during import. File checks cannot protect against concurrent replacements.
3. Add any native pages or assets to the same plan. Call `site.write` once with a new destination. Discard the plan on failure. Replace a published tree only after checking the new output. Rebuild the list when pages move. Unselected files stay behind even if still present in the input tree.

## Results on both pins

- Astro 7.3.3 and 7.5.5 compiled the same field cards, Markdown frontmatter, local component imports, named slots, fallback content and forwarded attributes. The MDX fixture additionally used `@astrojs/mdx` 8.1.6 and 8.2.1 respectively. Neither path adds a build tool to ordinary Blood discovery or the static host.
- The [browser checks](../components/visit.mjs) passed with scripts disabled at 320 and 1024 px. Renaming the page to `cards.astro` moved it to `/cards/`. The stylesheet and keyboard link to `#second` still worked. Deleting the source removed both page URLs. A stale selection named `/cards/index.html`.
- A missing import identified `index.astro` and `Lost.astro`. Invalid props triggered the component's own boolean check. Using `server:defer` without an adapter failed with `NoAdapterInstalledServerIslands`. Invalid frontmatter syntax reported `index.astro:5:6`. None produced a native export. Restoring the source reproduced the first HTML bytes.
- Duplicate destinations, aliases, symlinks and files blocking native destinations fail [before writing](../../../redweft/src/static_import_tests.blood). The example accepts directory pages and CSS only. A server entry point was refused. The runner also left unselected CSS and executable MDX examples out of the final publication.

No server rendering, on-demand routes, automatic asset selection, hydration, TypeScript type checking or arbitrary plugin compatibility is claimed. Use the [Blood port](../components/README.md) to remove the Astro build step.
