---
name: redweft
description: Trace a URL to a handler and its fixture checks in a Redweft Blood app. Use for Redweft route edits, filename-based pages, typed HTML components and layouts, static site migrations, export checks and related diagnostics.
---

# Redweft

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
