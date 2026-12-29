# First beta checklist

**The first beta targets local development.** `0.1.0-beta.1` still has open checks. Use Blood 0.0.25 on Linux x86-64. Work offline after fetching locked packages, or use a trusted workstation with disposable data for the browser and stdio examples.

## Decision rule

Every item under **Before tagging** must pass. A missing result, a failing check or a known defect that breaks a supported workflow blocks the tag. Record the tested revision, command or test, outcome and any remaining limits here. If the program or package inputs change, repeat all checks that depend on them. Verify the public tag before publishing the GitHub prerelease.

## Before tagging

- [x] **Report developer time and failure modes.** The [bakery study](experiments/bakery/README.md) at `afb42d6` kept all 16 attempts. Every change passed independent checks. Neither task showed consistent time savings. All four Redweft menu edits hit the same [two compiler errors](experiments/bakery/results.csv). The interface check below must cover both.
- [x] **Define the supported interfaces.** The [compatibility policy](docs/versions.md#beta-compatibility) covers both packages, CLI version 1 and data upgrades. The [standalone guide check](tests/src/guide.blood) moves a route and checks the old path and exit code. With Blood 0.0.25, the [menu example](docs/cli.md#render-a-dropdown-from-a-form-field) and the snippet from `blood show redweft.FormControl.select` passed in development and release builds.
- [x] **Prove the local operating limits.** The [local deployment guide](docs/local.md) covers setup, transport, roles, readiness, shutdown and recovery. The tracker passed HTTP and stdio checks on Linux x86-64. Recheck the release binaries before tagging.
- [x] **Upgrade a locked application.** The [upgrade rehearsal](#upgrade-rehearsal) rebuilt the published alpha.42 tracker with both packages from this work. CLI success and failure, HTTP and MCP checks, an existing SQLite receipt, a new write and offline rollback passed. Repeat with the final release commit.
- [x] **Try an independent application.** The [rain gauge trial](#standalone-results) passed the source upgrade, retry, rejection, route move and rollback checks. An independent review covered the source and acceptance checks. Repeat with the final tag and publish the replay project.
- [ ] **Test the candidate.** Run frozen check, lint, development and release tests, CLI and application integrations, the standalone install and upgrade checks, and the documentation build. Verify both package versions and the release notes. Rehearse building the starter archive with a local test tag, verify the checksum and reject an altered copy. Resolve review findings and check CI before tagging.

## Publication checks

- [ ] **Verify the tag before release.** Resolve both Git dependencies from the public tag with an empty cache. Check the commit and versions. Rebuild and run the independent application and upgrade checks. Pin the starter to the verified public tag in a [reviewed follow-up](site/README.md#package-the-starter). Build the final starter and rain gauge archives, verify both checksums and test the unpacked projects. Stop publication on any discrepancy.
- [ ] **Verify the published files.** Download the tagged source, starter and rain gauge again. Compare their contents to the tested inputs, check both attached checksum files, run both downloaded projects and open the versioned guides. Record any failure here and mark the affected release unusable until resolved.

## Interface checks

Run `blood run integration.guide.main --dev --frozen` for the route edit. The standalone guide passed against its alpha.42 pin, including the optional MCP adapter. A first install needs `blood pkg fetch`. With an empty cache, `blood pkg fetch --frozen` refused the missing packages. For the menu checks we used the alpha.42 workspace at `30bbd98` with [the updated help](redweft/src/select_control.blood) and [CLI guide](docs/cli.md). Their Git blob IDs start with `3f9f743e` and `0398c90f`. We compiled the snippets in the bakery package and checked the wire name, required flag and options. Neither public package changed any signature reported by `blood map --sig --all`.

## Local runtime checks

We used the program sources at `a2f4a9a` with Blood 0.0.25 in a Linux network namespace with only loopback. The [tracker tests](tests/src/tracker_main.blood) and [stdio tests](tests/src/agent_store.blood) passed. Run the [integration commands](README.md#tests) from a matching checkout.

- A system call trace of `inspect` and `match` showed no socket or SQLite open. Serving without a migrated store failed before the listener started.
- For three launches the process owned one listening socket. Its address in the kernel was `127.0.0.1` and its port matched stdout. We also checked a live GET, refused hosts and origins, and shutdown on SIGINT and SIGTERM.
- Reader writes failed over HTTP and stdio. An editor closed issue 1. After restart the reader saw both closed issues. Repeating the close through MCP reported `changed: false`. An independent SQLite read confirmed the saved states.

## Upgrade rehearsal

From a checkout with the alpha.42 commit, run `blood run integration.upgrade.main --dev --frozen` as described in the [test instructions](README.md#tests). The test uses the [published tracker source](https://github.com/danjdewhurst/redweft/tree/v0.1.0-alpha.42/examples/tracker/src) and a [standalone lock](tests/upgrade/package.lock). It does not use the current example or change application code.

We rehearsed with the package sources at `d646d0d` and Blood 0.0.25. Both packages still reported alpha.42, so the test also checked the source commit and package path. We started with an empty package cache. The original tracker passed 77 tests. It created issue 3 and saved its request ID. The frozen check refused the changed manifest with the original lock. We regenerated the lock and rebuilt offline.

All three builds passed the tracker tests, route lookup, an unknown route error, HTTP reads, an invalid filter, a repeated create, a stdio list and a denied close. After the upgrade an editor closed issue 1. We stopped the clients, restored the old manifest, lock and SQLite file and rebuilt offline. SQLite confirmed that issue 1 was open again, issue 3 and its receipt remained and the later close event was gone. Both versions use schema 2. This test covers restoring a backup with the same schema.

## Standalone results

A fresh Codex session built a rain gauge service outside the repository using the published alpha.42 package and guide text at `440bd12`. It used two synthetic stations and an in-memory provider. This was a controlled trial, with no outside users. With a fresh cache, `blood test --frozen` passed its three tests. Two independent HTTP tests checked the returned totals, repeated readings, invalid input and the 512-byte boundary. After a move from `/gauges/hill` to `/meters/hill`, the ID stayed `rainfall.gauge`. The old path returned 404 and `match` exited 2 with `unknown_route`.

The service uses Blood to decode an integer rainfall measurement. Redweft reports the body and byte limit but cannot derive the field list. The application checks media type and size itself. These runs do not test `CheckedBodies`. The author used the supplied guides, compiler diagnostics and installed dependency interfaces without help from the framework team. A reviewer flagged missing checks for the replay reply and CLI. The added tests check the reply and use the Python standard library to exercise the compiled CLI.

At `d7556f1`, both development and release builds passed all five HTTP tests and the CLI checks. A fresh copy upgraded from alpha.42 without source changes, rebuilt with its original lock offline and then returned to the new revision for the route move. The planned `redweft-rain-gauge.tar.gz` asset will include the tested source, checks and both sets of package files. Before publication we must rerun the trial with the public tag.

## What we already know

[Alpha.42](https://github.com/danjdewhurst/redweft/releases/tag/v0.1.0-alpha.42) passed 482 workspace tests in each build profile and 34 upgrade checks. The [installation test](tests/src/guide.blood) builds from the guide. The [tracker](tests/src/tracker.blood) and [MCP tests](tests/src/agent.blood) exercise local clients. Those results establish a baseline. The candidate needs its own evidence.

## Public hosting remains out of scope

Do not expose the development server or forward its port. A process role applies to everyone who can use that process. Local request checks do not authenticate users. The MCP example uses stdio only.

[Blood 0.0.25 warns against production use of its TLS and cryptography](https://github.com/anomalyco/blood/blob/427981f4d5a53da52eaa1f70b75170bd23c2de46/pkg/http/README.md). A public runtime would need a suitable transport, client identity and authorization, operating limits, and separate deployment and recovery tests. Publishing the static documentation site does not deploy a Redweft server.
