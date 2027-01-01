# Redweft roadmap

This page lists what Redweft still has to prove. The [README](README.md) shows how to start. The [version guide](docs/versions.md) shows which release contains a feature.

## How we judge the project

Redweft starts with one test. Can a coding agent make a correct, reviewable change to an unfamiliar Blood application?

For example, an agent adds a filter for closed issues to the [issue tracker](docs/workspace.md#run-the-issue-tracker). It finds the handler, learns what the handler accepts, makes a small edit and proves the result against two local issues. A developer can follow the same steps and review the diff.

A feature needs a working example and a test that fails when the behaviour breaks. A comparison needs pinned versions, commands, results and a list of untested cases.

## What the agent experiments found

We ran ten comparisons with fresh sessions of one model on one shared machine. The tasks were small and synthetic. All submissions that made an edit passed independent grading.

**We found no reliable speed advantage.** Results were split or inconclusive for the [checkout changes](experiments/bakery/README.md), the [priority filter](experiments/priority/README.md) and [finding a handler](experiments/discovery/README.md). On the [two-inbox task](experiments/inbox/README.md), agents with Blood alone finished first in all four pairs.

Some output did help readers. `locate` gave the [file of a moved handler](experiments/discovery/locate.md) in one command, although a scripted search was faster in that small project. An [item count](experiments/diagnosis/counts.md) showed whether a wrong list was too long or too short. A check name alone [did not explain the fault](experiments/diagnosis/README.md), and every reader still wanted the records. In the [broken filter task](experiments/filter/README.md), `example` showed those records. Sessions with a short [tip about form helpers](experiments/rename/README.md) finished first in all four pairs, but they ran different numbers of checks.

## Open gaps

- **[Larger applications](https://github.com/danjdewhurst/redweft/issues/374).** The experiments used small projects. They do not show whether route tools save time when a search returns many matches.
- **[Other people and models](https://github.com/danjdewhurst/redweft/issues/375).** No outside developer has taken part. Every agent session used the same model.
- **[Performance](https://github.com/danjdewhurst/redweft/issues/376).** We have not compared cold builds or warm requests with [Next.js](experiments/next/README.md#developer-experience) or Astro.
- **[Other platforms](https://github.com/danjdewhurst/redweft/issues/377).** We test only on Linux x86-64 with Blood 0.0.25.

## Open parity work

The comparisons use fixed versions of [Next.js](experiments/next/README.md) and [Astro](experiments/astro/README.md). Each matrix marks a case as verified, partial or untested. A native Blood port that passes does not show that unchanged source will run. [#264](https://github.com/danjdewhurst/redweft/issues/264) tracks Next.js and [#266](https://github.com/danjdewhurst/redweft/issues/266) tracks Astro.

| Area | Open issues |
| --- | --- |
| Pages and navigation | [Nested error recovery](https://github.com/danjdewhurst/redweft/issues/306), [interrupted Next.js navigation and scroll restoration](https://github.com/danjdewhurst/redweft/issues/379), [App Router parallel slots and intercepted routes](https://github.com/danjdewhurst/redweft/issues/380), [streaming during Astro navigation](https://github.com/danjdewhurst/redweft/issues/383) |
| Development | [Next.js Fast Refresh and recovery after a broken edit](https://github.com/danjdewhurst/redweft/issues/378) |
| Publishing | [Self-hosted fonts on live routes and soft visits](https://github.com/danjdewhurst/redweft/issues/382), [Astro journal redirects, social cards and syntax highlighting](https://github.com/danjdewhurst/redweft/issues/385), [journal production previews and accessibility](https://github.com/danjdewhurst/redweft/issues/386) |
| Forms and actions | [Pending and optimistic state](https://github.com/danjdewhurst/redweft/issues/291), [Astro input conversion](https://github.com/danjdewhurst/redweft/issues/345), [the generated Astro caller](https://github.com/danjdewhurst/redweft/issues/346), [unchanged Astro actions](https://github.com/danjdewhurst/redweft/issues/347) |
| Routing | [Full reroutes](https://github.com/danjdewhurst/redweft/issues/338), [redirect status and query](https://github.com/danjdewhurst/redweft/issues/339), [page and endpoint collisions](https://github.com/danjdewhurst/redweft/issues/354), [slashes on mounted endpoints](https://github.com/danjdewhurst/redweft/issues/357) |
| Endpoints | [OPTIONS and Allow](https://github.com/danjdewhurst/redweft/issues/355), [prerendered JSON](https://github.com/danjdewhurst/redweft/issues/356), [Next.js Route Handlers with Cache Components or Edge](https://github.com/danjdewhurst/redweft/issues/381), [Astro `ALL` handlers](https://github.com/danjdewhurst/redweft/issues/384) |
| Caching | [Public JSON](https://github.com/danjdewhurst/redweft/issues/349), [public variants](https://github.com/danjdewhurst/redweft/issues/350), [Astro freshness limits](https://github.com/danjdewhurst/redweft/issues/351), [delayed refreshes](https://github.com/danjdewhurst/redweft/issues/352), [adapter errors](https://github.com/danjdewhurst/redweft/issues/353) |
| Sessions | [Cookie and expiry migration](https://github.com/danjdewhurst/redweft/issues/341), [provider checks](https://github.com/danjdewhurst/redweft/issues/342) |
| Settings | [Numeric values](https://github.com/danjdewhurst/redweft/issues/359), [missing server settings](https://github.com/danjdewhurst/redweft/issues/360), [server-only imports](https://github.com/danjdewhurst/redweft/issues/361) |
| Running code | [Instrumentation and tracing](https://github.com/danjdewhurst/redweft/issues/292), [work after a response](https://github.com/danjdewhurst/redweft/issues/307) |
| Source compatibility | [Pages Router](https://github.com/danjdewhurst/redweft/issues/293) |

One unchanged App Router application [runs through an optional Node.js adapter](experiments/next/adapter/journey.md). The adapter uses private Next.js APIs. Compatibility with other applications is unproven.

## Before a public runtime release

Keep Redweft [on a trusted machine](docs/local.md#public-deployment-is-blocked). Publishing static files does not show that a request-time application can run safely in public. [#262](https://github.com/danjdewhurst/redweft/issues/262) tracks the evidence that we need.

- A supported transport and proxy configuration. Blood 0.0.25 warns against production use of its TLS and cryptography.
- Identity for each client and permission checks for each operation.
- Resource limits and defined behaviour under overload.
- Tests with slow clients, cancelled requests, shutdown and retries during a replacement.
- A deployment and rollback that keep committed writes and isolate private responses.

## What works today

Items marked † are newer than beta.3. Use this checkout to try them.

| Capability | Guide | Test |
| --- | --- | --- |
| Find a route and its handler | [CLI](docs/cli.md#find-a-handler-from-a-url) | [Tracker CLI](tests/src/cli/tracker.blood) |
| Check examples and scenarios offline | [CLI](docs/cli.md#verify-examples) | [Fixtures](redweft/src/examples_tests.blood) |
| Keep writes after a restart or lost reply | [Tracker](docs/tracker.md) | [HTTP](tests/src/tracker_main.blood), [storage](examples/tracker/src/sqlite_tests.blood) |
| Publish chosen actions through OpenAPI and MCP | [Actions](docs/actions.md) | [Adapters](tests/src/agent.blood) |
| Export a static catalogue | [Tidemark Press](examples/press/README.md) | [CLI](tests/src/cli/press.blood), [Chrome](tests/press.cjs) |
| Refresh a local browser | [Tidemark Press](examples/press/README.md#refresh-while-editing) | [Server](tests/src/cli/press_dev.blood), [Chrome](tests/press-dev.cjs) |
| Install and roll back without Blood | [Tidemark Press](examples/press/README.md#install-a-standalone-copy) | [Recovery](tests/src/press_recovery.blood) |
| Build a publication with search, feeds and images † | [Static sites](docs/static-sites.md#build-a-publication) | [Content](tests/src/static_content.blood) |
| Serve pages and typed form actions † | [App pages](docs/app-pages.md) | [HTTP](redweft/src/app_http_tests.blood), [studio](examples/app-pages/src/studio_tests.blood) |
| Keep sessions and preview drafts † | [App pages](docs/app-pages.md#request-scoped-sessions) | [Sessions](tests/src/session_store_tests.blood), [drafts](redweft/src/draft_session_tests.blood) |
| Redirect, rewrite and run request hooks † | [Routing](docs/routing.md) | [Rules](redweft/src/routing/rules_tests.blood) |
| Stream slow regions † | [Streaming](docs/streaming.md) | [Pull buffers](redweft/src/app_stream_tests.blood), [Chrome](tests/app_stream.cjs) |
| Keep a layout across visits † | [Navigation](docs/app-navigation.md) | [Slots](redweft/src/app_slots_tests.blood), [Chrome](tests/app_navigation.cjs) |
| Load web fonts by page † | [Static sites](docs/static-sites.md#load-web-fonts-by-page) | [Planner](redweft/src/web_fonts_tests.blood), [Tide FM](tests/src/web_fonts.blood) |
| Schedule page scripts across visits † | [Static sites](docs/static-sites.md#schedule-scripts-across-visits) | [Plan](redweft/src/scripts_tests.blood), [Chrome](tests/page_scripts.cjs) |
| Cache pages, data and components † | [Revalidation](docs/revalidation.md) | [Workers](tests/src/regeneration.blood), [scopes](redweft/src/cache_scopes_tests.blood) |

[`make browser`](docs/workspace.md#check-the-browser-scripts) runs the Chrome checks under `tests/*.cjs`. CI runs the same target.
