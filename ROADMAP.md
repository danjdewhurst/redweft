# Redweft roadmap

This page lists what Redweft still has to prove. The [README](README.md) shows how to start. The [version guide](docs/versions.md) shows which release contains a feature.

## How we judge the project

Redweft starts with one test. Can a coding agent make a correct, reviewable change to an unfamiliar Blood application?

For example, an agent adds a filter for closed issues to the [issue tracker](docs/workspace.md#run-the-issue-tracker). It finds the handler, learns what the handler accepts, makes a small edit and proves the result against two local issues. A developer can follow the same steps and review the diff.

A feature needs a working example and a test that fails when the behaviour breaks. A comparison needs pinned versions, commands, results and a list of untested cases.

## What the agent experiments found

We ran twelve comparisons with fresh sessions on one shared machine. Eleven used one model, and the last one used three. The tasks were synthetic, and all but two used a small project. All submissions that made an edit passed independent grading.

**We found no reliable speed advantage.** Results were split or inconclusive for the [checkout changes](experiments/bakery/README.md), the [priority filter](experiments/priority/README.md) and [finding a handler](experiments/discovery/README.md). On the [two-inbox task](experiments/inbox/README.md), agents with Blood alone finished first in all four pairs. A [project with up to 48 similar services](experiments/discovery/larger.md) did not change that: agents with Blood alone were faster in eight of twelve pairs. In the [comparison of three models](experiments/people/README.md), Claude Sonnet 5.6 ended first with the CLI in all four pairs, but three of these pairs had a session that broke a rule of the protocol, and the two arms did different work.

Some output did help readers. `locate` gave the [file of a moved handler](experiments/discovery/locate.md) in one command, although a scripted search was faster in that small project. An [item count](experiments/diagnosis/counts.md) showed whether a wrong list was too long or too short. A check name alone [did not explain the fault](experiments/diagnosis/README.md), and every reader still wanted the records. In the [broken filter task](experiments/filter/README.md), `example` showed those records. Sessions with a short [tip about form helpers](experiments/rename/README.md) finished first in all four pairs, but they ran different numbers of checks.

## Open gaps

- **Real applications.** The largest [agent comparison](experiments/discovery/larger.md) used a generated project with 51 regular Blood files, where a text search for the address works well. We have not compared route tools in an application that people wrote.
- **[Other people](https://github.com/danjdewhurst/redweft/issues/432).** No outside developer has taken part. A [protocol](experiments/people/protocol.md) with a consent text is ready, and it needs at least four developers. Three models have done its tasks with an earlier text.
- **Build time.** A clean release build of a [301-page site](experiments/speed/README.md) took 13.8 seconds, against 5.8 with Next.js and about 1.5 with Astro. Almost all of it is compiler time. The same site sent more replies each second than both. We have not measured builds with a cache.
- **Other platforms.** We test on [Linux x86-64 and arm64](docs/versions.md#supported-machines) with Blood 0.0.25. Browser scripts are tested on x86-64 only. macOS and Windows are untested.

## Open parity work

The comparisons use fixed versions of [Next.js](experiments/next/README.md) and [Astro](experiments/astro/README.md). Each matrix marks a case as verified, partial or untested. A native Blood port that passes does not show that unchanged source will run.

Each comparison planned in [#264](https://github.com/danjdewhurst/redweft/issues/264) for Next.js and [#266](https://github.com/danjdewhurst/redweft/issues/266) for Astro has run. This is not full parity. The matrices keep the partial rows, the differences and the untested cases. Open an issue for a case that your application needs.

One unchanged App Router application [runs through an optional Node.js adapter](experiments/next/adapter/journey.md). The adapter uses private Next.js APIs and [refuses `pages/`](experiments/next/adapter/README.md#why-it-refuses-pages). Compatibility with other applications is unproven.

## Before a public runtime release

We rehearse [one configuration](docs/public-runtime.md): a proxy that ends TLS, and two workers that share one store. The [rehearsal](experiments/runtime/README.md) covers identity and permissions, limits, slow clients, overload, replacement under load, rollback, killed deployments and crashes. It runs on loopback for each change.

These points stay open, and each needs a person to decide:

- **A security review** of the HTTP parser, the sessions and this configuration by someone outside the project. Blood 0.0.25 warns against production use of its TLS and cryptography. The workers do not use its TLS, but sessions use its hash and random functions.
- **A trial on a real server**, with its own accounts, certificate, supervision, backup and load.

## What works today

Items marked † are newer than beta.3. Use this checkout to try them.

| Capability | Guide | Test |
| --- | --- | --- |
| Find a route and its handler | [CLI](docs/cli.md#find-a-handler-from-a-url) | [Tracker CLI](tests/src/cli/tracker.blood) |
| Check examples and scenarios offline | [CLI](docs/cli.md#verify-examples) | [Fixtures](redweft/src/examples_tests.blood) |
| Keep writes after a restart or lost reply | [Tracker](docs/tracker.md) | [HTTP](tests/src/tracker_main.blood), [storage](examples/tracker/src/sqlite_tests.blood) |
| Publish chosen actions through OpenAPI and MCP | [Actions](docs/actions.md) | [Adapters](tests/src/agent.blood) |
| Export a static catalogue | [Tidemark Press](examples/press/README.md) | [CLI](tests/src/cli/press.blood), [Chrome](tests/press.cjs) |
| Replace two workers behind a proxy † | [Runbook](docs/public-runtime.md) | [Rehearsal](experiments/runtime/rehearse.mjs) |
| Refresh a local browser | [Tidemark Press](examples/press/README.md#refresh-while-editing) | [Server](tests/src/cli/press_dev.blood), [Chrome](tests/press-dev.cjs) |
| Install and roll back without Blood | [Tidemark Press](examples/press/README.md#install-a-standalone-copy) | [Recovery](tests/src/press_recovery.blood) |
| Build a publication with search, feeds and images † | [Static sites](docs/static-sites.md#build-a-publication) | [Content](tests/src/static_content.blood) |
| Serve pages and typed form actions † | [App pages](docs/app-pages.md) | [HTTP](redweft/src/app_http_tests.blood), [studio](examples/app-pages/src/studio_tests.blood) |
| Show a form edit before the server answers † | [App pages](docs/app-pages.md#show-an-edit-before-the-server-answers) | [Desk](examples/tracker/src/desk_tests.blood), [Chrome](tests/optimistic_forms.cjs) |
| Keep sessions and preview drafts † | [App pages](docs/app-pages.md#request-scoped-sessions) | [Sessions](tests/src/session_store_tests.blood), [drafts](redweft/src/draft_session_tests.blood) |
| Redirect, rewrite and run request hooks † | [Routing](docs/routing.md) | [Rules](redweft/src/routing/rules_tests.blood) |
| Stream slow regions † | [Streaming](docs/streaming.md) | [Pull buffers](redweft/src/app_stream_tests.blood), [Chrome](tests/app_stream.cjs) |
| Keep a layout across visits † | [Navigation](docs/app-navigation.md) | [Slots](redweft/src/app_slots_tests.blood), [Chrome](tests/app_navigation.cjs) |
| Load web fonts by page † | [Static sites](docs/static-sites.md#load-web-fonts-by-page) | [Planner](redweft/src/web_fonts_tests.blood), [Tide FM](tests/src/web_fonts.blood) |
| Schedule page scripts across visits † | [Static sites](docs/static-sites.md#schedule-scripts-across-visits) | [Plan](redweft/src/scripts_tests.blood), [Chrome](tests/page_scripts.cjs) |
| Cache pages, data and components † | [Revalidation](docs/revalidation.md) | [Workers](tests/src/regeneration.blood), [scopes](redweft/src/cache_scopes_tests.blood) |

[`make browser`](docs/workspace.md#check-the-browser-scripts) runs the Chrome checks under `tests/*.cjs`. CI runs the same target.
