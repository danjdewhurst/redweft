# First beta checklist

**The first beta targets local development.** `0.1.0-beta.1` still has open checks. Use Blood 0.0.25 on Linux x86-64. Work offline after fetching locked packages, or use a trusted workstation with disposable data for the browser and stdio examples.

## Decision rule

Every item under **Before tagging** must pass. A missing result, a failing check or a known defect that breaks a supported workflow blocks the tag. Record the tested revision, command or test, outcome and any remaining limits here. If the program or package inputs change, repeat all checks that depend on them. Verify the public tag before publishing the GitHub prerelease.

## Before tagging

- [x] **Report developer time and failure modes.** The [bakery study](experiments/bakery/README.md) kept all 16 attempts. Every change passed independent checks. Neither task showed consistent time savings. All four Redweft menu edits hit the same [two compiler errors](experiments/bakery/results.csv). The interface check below must cover both.
- [ ] **Define the supported interfaces.** Name the supported Blood entry points and CLI behavior. Separate experimental APIs. State how changes to fields, errors, exit codes and stored data are handled. Test a consumer against that contract, including a failing command, a route change and a working dropdown built from a growing list.
- [ ] **Prove the local operating limits.** Document prerequisites, setup, readiness, shutdown and recovery. Verify the actual loopback binding, permitted and refused writes, persistence after restart and stdio permissions. Check that inspection works without a listener or database. Record the limits of each transport.
- [ ] **Upgrade a locked application.** Start with an empty cache. Install `redweft` and `redweft.mcp`. Upgrade a standalone alpha.42 project to the candidate without editing application source. Check package identities and rebuild offline. Compare successful and failing CLI requests, HTTP behavior and MCP results. Verify rollback with the old lock and data backup.
- [ ] **Try an independent application.** Build a new application outside the repository from published instructions, without copying an example. Keep the source and acceptance checks reproducible. Change a route and verify that the old path disappears. Test invalid input, a repeated write and the resulting state. Have a separate reviewer check it. Record any help needed.
- [ ] **Test the candidate.** Run frozen check, lint, development and release tests, CLI and application integrations, the standalone install and upgrade checks, and the documentation build. Verify both package versions, release notes, starter archive and checksums. Resolve review findings and check CI before tagging.

## Publication checks

- [ ] **Verify the tag before release.** Resolve both Git dependencies from the public tag with an empty cache. Check the commit and versions. Rebuild and run the independent application, starter and upgrade checks. Stop publication on any discrepancy.
- [ ] **Verify the published files.** Fetch the release and starter archives again. Compare checksums and sources, run the downloaded starter, and open the versioned guides. Record any failure here and mark the affected release unusable until resolved.

## What we already know

[Alpha.42](https://github.com/danjdewhurst/redweft/releases/tag/v0.1.0-alpha.42) passed 482 workspace tests in each build profile and 34 upgrade checks. The [installation test](tests/src/guide.blood) builds from the guide. The [tracker](tests/src/tracker.blood) and [MCP tests](tests/src/agent.blood) exercise local clients. Those results establish a baseline. The candidate needs its own evidence.

## Public hosting remains out of scope

Do not expose the development server or forward its port. A process role applies to everyone who can use that process. Local request checks do not authenticate users. The MCP example uses stdio only.

[Blood 0.0.25 warns against production use of its TLS and cryptography](https://github.com/anomalyco/blood/blob/427981f4d5a53da52eaa1f70b75170bd23c2de46/pkg/http/README.md). A public runtime would need a suitable transport, client identity and authorization, operating limits, and separate deployment and recovery tests. Publishing the static documentation site does not deploy a Redweft server.
