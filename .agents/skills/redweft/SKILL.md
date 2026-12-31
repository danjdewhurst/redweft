---
name: redweft
description: Trace a URL to a handler and its fixture checks in a Redweft Blood app. Search offline recipes for Redweft route edits, filename-based pages, typed HTML components and layouts, static site migrations, export checks and related diagnostics.
---

# Redweft

In the Redweft repository, run disposable checks from the root with
`bash .agents/with-scratch.sh command [args...]`. Write fixtures and exports
under the child’s `$TMPDIR`. Compare them and copy any evidence you need
before the command exits. In another checkout, clean up only your own
temporary files.

## Find a recipe offline

For a page move, check that the old URL disappears and compare both export trees. Open [Move a page](references/pages.md#move-a-page) directly or search the bundled guides. Run these commands in the skill’s [catalogue directory](catalogue/) with Blood 0.0.25. The catalogue uses only the standard library.

```sh
export BLOOD_OFFLINE=1
blood run catalogue.main \
  --dev --frozen -- \
  search "move page" --json
blood run catalogue.main \
  --dev --frozen -- \
  show pages.move --json
```

Omit `--json` for text. Use `search` alone to list all IDs. Quote multiple words. Each word must occur in the ID, title, terms or qualified symbols. Search ignores ASCII case and returns matches in ID order. Use `show` with an exact, case-sensitive ID.

JSON version 1 has a `result` array for search (empty for no matches) or one guide for show. Resolve `example` and `recipe` from the skill root. Check `availability` before using a symbol. Bad arguments (`usage`) and unknown IDs (`unknown_id`) exit 2 with `error.code` and `error.message`. JSON goes to stdout with stderr empty.

The catalogue reads no application data and runs no examples. Return to the application to resolve `symbols` with `blood map` and run the relevant checks. The Desk and Tidemark commands need a framework checkout. They are examples for adapting to another app.

## Trace the application

Work in the application's Blood package or workspace. Read its local instructions, build targets and tests first. Reuse its entry points, fixture providers, content root and output conventions. The CLI belongs to the application. A static generator may have no HTTP CLI at all.

With Blood 0.0.25 and locked dependencies already available, run offline from the directory that contains `package.blood` or `workspace.blood`.

```sh
export BLOOD_OFFLINE=1
blood --version
blood pkg info redweft --frozen --json
```

Check the package source and the available symbols. A workspace can report the same version as a release and have newer APIs. Use `blood map --frozen --json redweft.StaticSite.page` with the relevant qualified symbol for its source location and signature. For a dependency the path can be virtual. Use `blood show redweft.StaticSite.page --frozen` to read the implementation. Keep the lock intact. If a dependency is missing, report the prerequisite.

- For HTTP methods, operation IDs, handlers, mounts and targeted verification, use [HTTP routes](references/http.md).
- For static URLs, Markdown and MDX filenames, draft selection, components and layouts, use [Pages and typed HTML](references/pages.md).
- For a site migration or page change, use [Export parity](references/export.md). Capture a fresh baseline while the old source still exists.

Use synthetic data for new tests. Keep existing private content and build reports local. Keep inspection separate from fixture execution, database access, serving and publication. Discovery grants no permissions. After Blood edits, run the project’s focused checks, then `blood check --frozen`, `blood lint --frozen` and `blood test --frozen` in the affected package. Report what ran and any gaps.
