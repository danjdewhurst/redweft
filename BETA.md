# Redweft beta releases

**Use Redweft for local development with Blood 0.0.25 on Linux x86-64.** Keep HTTP on loopback and use disposable data. Check the [published releases](https://github.com/danjdewhurst/redweft/releases) before choosing a tag. The [compatibility policy](docs/versions.md#beta-compatibility) covers the packages and the CLI.

## Beta.3 release checks

[Choose a beta.3 download](https://github.com/danjdewhurst/redweft/releases/tag/v0.1.0-beta.3). Follow the checksum steps in the release notes before extracting an archive.

- **Try Press without Blood.** Download `tidemark-press-linux-x86_64.tar.gz`, its `.sha256` file and `VERSION`. The executable requires Linux x86-64 and glibc symbols through `GLIBC_2.42`. Keep the sample draft private. Publish only the exported `prints/` directory.
- **Start an application.** The [starter archive](https://github.com/danjdewhurst/redweft/releases/download/v0.1.0-beta.3/redweft-starter.tar.gz) and [checksum](https://github.com/danjdewhurst/redweft/releases/download/v0.1.0-beta.3/redweft-starter.tar.gz.sha256) come from [the beta.3 starter update](https://github.com/danjdewhurst/redweft/tree/c281229d7057babb3c6fc5956403edad6f717213/starter). After the first package fetch, all 18 tests passed offline in both build profiles.
- **Build from source.** The GitHub ZIP and tarball each matched all 391 files at [the beta.3 tag](https://github.com/danjdewhurst/redweft/tree/v0.1.0-beta.3). Its starter and greeting guides still use beta.2 for upgrade practice.

We ran the published Press archive offline in a fresh Ubuntu 26.04 container with glibc 2.43, without Git or Blood. Press found Low Water and returned `unknown_page` for a missing URL. All 13 exported files matched the tagged build byte for byte. The winter draft stayed out. We also restored the previous catalogue and executable on the build host.

To repeat the download and export check, run [Published Press download](.github/workflows/press-download.yml) from GitHub Actions. It downloads the public files without checking out the repository, verifies the archive and runs Press with networking disabled.

### Beta.3 from source

[Tidemark Press](examples/press/README.md) now builds a catalogue from an ordered list of Markdown files. [Change a print](examples/press/README.md#refresh-while-editing) and watch the browser refresh. If you enter an invalid print run, the last good page stays visible. Fix the number and the browser shows the new page.

- **Building an app?** [Inspect a static build in memory](docs/static-sites.md#inspect-a-build-in-memory) with `StaticSite.lookup` and `StaticSite.same_files`. The [starter](starter/README.md) and [greeting guide](docs/start.md) in this checkout pin beta.3.
- **Bringing a beta.2 catalogue?** [Move each print’s details into its Markdown header](examples/press/README.md#move-a-beta2-catalogue). This change affects the example’s publication list. Applications using the three Redweft packages keep their existing grants.
- **Testing a handoff?** [Build and install a standalone copy](examples/press/README.md#install-a-standalone-copy) on a compatible Linux system. Keep the source and drafts private. Only the exported `prints/` directory belongs on a static host.

The [upgrade and recovery checks](docs/workspace.md#check-a-clean-installation-and-rollback) start with the beta.2 tracker and print catalogue. They use a Git checkout.

## Beta.2 release checks

[Beta.2 is available on GitHub](https://github.com/danjdewhurst/redweft/releases/tag/v0.1.0-beta.2). Try [Tidemark Press at the release tag](https://github.com/danjdewhurst/redweft/blob/v0.1.0-beta.2/examples/press/README.md) to preview an edition and keep a draft out of the export. The [static site guide](https://github.com/danjdewhurst/redweft/blob/v0.1.0-beta.2/docs/static-sites.md) covers page discovery, typed YAML frontmatter and optional browser navigation.

| Choose a download | What we verified |
| --- | --- |
| **Start a new app** with the [starter](https://github.com/danjdewhurst/redweft/releases/download/v0.1.0-beta.2/redweft-starter.tar.gz) and its [SHA-256 checksum](https://github.com/danjdewhurst/redweft/releases/download/v0.1.0-beta.2/redweft-starter.tar.gz.sha256). [Verify it before extracting](starter/README.md#use-a-release-archive). | The [starter at `a952e46`](https://github.com/danjdewhurst/redweft/tree/a952e46cb3f96cd12ef0e370fbf63a22cb2a8f38/starter) pins beta.2. Both downloads matched the tested files. After the first fetch, all 18 tests passed offline in both build profiles. |
| **Run the examples** from the [beta.2 source](https://github.com/danjdewhurst/redweft/tree/v0.1.0-beta.2). Its starter and greeting guides keep the beta.1 pin for upgrade practice. | The ZIP and tarball each matched all 379 files at [`c908bb8`](https://github.com/danjdewhurst/redweft/commit/c908bb8cd2b57b677887d38c69c94fb0b3b6af03). The tracker, bakery and print catalogue ran offline from the unpacked ZIP after package setup. |

The [release candidate](https://github.com/danjdewhurst/redweft/pull/246) passed 507 tests in each build profile and nine CLI suites. It retained all 187 public signatures from beta.1 in Redweft and the MCP adapter. The tracker still uses schema 2.

### Replay the beta.2 upgrade

Start in an empty directory with the [quick start prerequisites](README.md#quick-start), `tar` and `sqlite3` with JSON support. Stay online for package installation. The test uses a temporary tracker database and runs the rollback offline.

```sh
(
  set -eu
  unset BLOOD_OFFLINE
  git clone --depth 1 --no-tags --branch v0.1.0-beta.2 https://github.com/danjdewhurst/redweft.git
  cd ./redweft
  git fetch --depth=1 --no-tags origin refs/tags/v0.1.0-beta.1
  blood pkg fetch
  blood run integration.upgrade.main --dev --frozen -- --published
)
```

The [upgrade test](docs/workspace.md#check-a-clean-installation-and-rollback) resolved all three published packages to `c908bb8`. It verified a saved request, a new write and an offline rollback to beta.1. The tracker ran without YAML. The last check printed `Verified redweft.content alone and with redweft`.

## First beta checklist

**Redweft 0.1.0-beta.1 targets local development.** Use Blood 0.0.25 on Linux x86-64. Work offline after fetching locked packages. Run the browser and stdio examples only on a trusted machine with disposable data.

[Beta.1 is available on GitHub](https://github.com/danjdewhurst/redweft/releases/tag/v0.1.0-beta.1). The [publication checks](#publication-checks) cover both packages, the starter, a separate application and the [versioned guides](https://redweft.ddewhurst.com/docs/v0.1.0-beta.1/). [Public hosting remains out of scope](#public-hosting-remains-out-of-scope).

## Decision rule

For beta.1 we required every item under **Before tagging** to pass. [PR #227](https://github.com/danjdewhurst/redweft/pull/227) passed all six checks. The tagged tree matches the reviewed revision `b21fe2f`. Any missing result, failing check or defect that breaks a supported workflow blocks a release. If a program or package input changes, repeat all checks that depend on it. Verify the tag before publishing. Check the public files again after publication.

## Before tagging

- [x] **Report developer time and failure modes.** The [bakery study](experiments/bakery/README.md) at `afb42d6` kept all 16 attempts. Every change passed independent checks. Neither task showed consistent time savings. All four Redweft menu edits hit the same [two compiler errors](experiments/bakery/results.csv). The interface check below must cover both.
- [x] **Define the supported interfaces.** The [compatibility policy](docs/versions.md#beta-compatibility) covers both packages, CLI version 1 and data upgrades. The [standalone guide check](tests/src/guide.blood) moves a route and checks the old path and exit code. With Blood 0.0.25, the [menu example](docs/cli.md#render-a-dropdown-from-a-form-field) and the snippet from `blood show redweft.FormControl.select` passed in development and release builds.
- [x] **Prove the local operating limits.** The [local deployment guide](docs/local.md) covers setup, transport, roles, readiness, shutdown and recovery. The release binaries passed [HTTP and stdio checks](#local-runtime-checks), including a restart and a retry.
- [x] **Upgrade a locked application.** The [upgrade rehearsal](#upgrade-rehearsal) rebuilt the published alpha.42 tracker with both packages from the beta candidate. CLI success and failure, HTTP and MCP checks, an existing SQLite receipt, a new write and offline rollback passed.
- [x] **Try an independent application.** The [rain gauge trial](#standalone-results) passed the source upgrade, retry, rejection, route move and rollback checks. An independent review covered the source and acceptance checks. We repeated the trial with the [public download](#public-downloads).
- [x] **Test the candidate.** The [candidate checks](#candidate-results) passed, including development and release tests. The starter packaging rehearsal used a private tag. The publication checks below cover the real downloads.

## Publication checks

- [x] **Verify the tag before release.** From empty caches, both Git dependencies resolved to [`2e0ee93`](https://github.com/danjdewhurst/redweft/commit/2e0ee93b9892b2484d0a23c3c70a101f7f06ca90) at `0.1.0-beta.1`. The locked tracker and independent application passed upgrade and rollback. [PR #228](https://github.com/danjdewhurst/redweft/pull/228) pinned the downloadable starter. We built and tested the two archives. For each archive, `sha256sum` rejected a changed copy before extraction.
- [x] **Verify the published files.** We downloaded the ZIP, tarball, both applications and both checksum files from GitHub. The [downloaded files](#public-downloads) matched the tested inputs. The first live check saw old pages and HTTP 404s during deployment. On two later checks, all 21 [versioned guides](https://redweft.ddewhurst.com/docs/v0.1.0-beta.1/), the release page, images and stylesheet matched the build from published release data. Both documentation redirects reached beta.1.

## Public downloads

The ZIP and tarball each contained all 320 files from the tag, byte for byte. From the unpacked ZIP we fetched dependencies once and disabled external networking. Without Git history, `locate GET /issues --json` identified the handler and supplied the arguments for seven filter checks. The valid filter, invalid filter, missing route and close retry all passed.

Both application archives matched their checksums. All four attachments matched the original build. Download the archive and matching checksum to an empty directory. Run `sha256sum -c` with the checksum filename. Extract only after it reports `OK`.

| Download | What we checked |
| --- | --- |
| [Starter](https://github.com/danjdewhurst/redweft/releases/download/v0.1.0-beta.1/redweft-starter.tar.gz) · [SHA-256](https://github.com/danjdewhurst/redweft/releases/download/v0.1.0-beta.1/redweft-starter.tar.gz.sha256) | The [starter at `1cb6463`](https://github.com/danjdewhurst/redweft/tree/1cb64636b29337ec1913cf6cebbbc30f18c1bf1c/starter) pins beta.1. All 18 tests passed. We checked a route move, a retry and a forced stop and restart with SQLite. |
| [Rain gauges](https://github.com/danjdewhurst/redweft/releases/download/v0.1.0-beta.1/redweft-rain-gauge.tar.gz) · [SHA-256](https://github.com/danjdewhurst/redweft/releases/download/v0.1.0-beta.1/redweft-rain-gauge.tar.gz.sha256) | All five tests and CLI checks passed in both build profiles. The [standalone trial](#standalone-results) covered a route move and an offline rollback. |

The [starter in the source tag](https://github.com/danjdewhurst/redweft/tree/v0.1.0-beta.1/starter) and that tag’s greeting guides keep the earlier alpha.42 pin for upgrade practice. The release attachment and the [matching installation guide](https://github.com/danjdewhurst/redweft/blob/1cb64636b29337ec1913cf6cebbbc30f18c1bf1c/docs/start.md) use beta.1. With unchanged starter code, all 34 CLI replies and four exported files matched across the two versions and build profiles.

The tagged workspace passed all 485 tests per profile, six CLI suites and the tracker, bakery, HTTP and stdio integrations. A separate local test harness outside this repository repeated 46 application suites and 35 database upgrade paths with synthetic data. All passed.

### Replay the public upgrade

Use the [quick start prerequisites](README.md#quick-start), `tar` and `sqlite3` with JSON support. Start in an empty directory. Stay online for the upgrade test. It fetches alpha.42 and beta.1 into a separate cache, then runs the rollback offline.

```sh
(
  set -eu
  unset BLOOD_OFFLINE
  git clone --depth 1 --no-tags --branch v0.1.0-beta.1 https://github.com/danjdewhurst/redweft.git
  cd ./redweft
  git fetch --depth=1 --no-tags origin refs/tags/v0.1.0-alpha.42
  blood pkg fetch
  blood run integration.upgrade.main --dev --frozen -- --published
)
```

The test checks both package commits against the checkout. Run it at the tag. A successful run ends with `Verified offline rollback to alpha.42` on stderr. The [rehearsal](#upgrade-rehearsal) describes the data checks.

## Interface checks

Run `blood run integration.guide.main --dev --frozen` for the route edit. It passed against the guide’s alpha.42 pin, including the optional MCP adapter. A first install needs `blood pkg fetch`. With an empty cache, `blood pkg fetch --frozen` refused the missing packages.

We compiled the menu examples from [the help](redweft/src/select_control.blood) and [the guide](docs/cli.md#render-a-dropdown-from-a-form-field) against the candidate. Both preserved the wire name, required flag and options. Comparing `blood map redweft/src redweft-mcp/src --sig --all --frozen` in the candidate and alpha.42 checkouts showed identical public signatures. This checks declarations. The application tests also exercise behavior.

## Local runtime checks

We ran the candidate release builds in a Linux network namespace with only loopback. The [tracker tests](tests/src/tracker_main.blood) and [stdio tests](tests/src/agent_store.blood) passed. Run the [integration commands](docs/workspace.md#tests) from a matching checkout.

- A system call trace of `inspect` and `match` showed no socket or SQLite open. Serving without a migrated store failed before the listener started.
- For three launches the process owned one listening socket. Its address in the kernel was `127.0.0.1` and its port matched stdout. We also checked a live GET, refused hosts and origins, and shutdown on SIGINT and SIGTERM.
- Reader writes failed over HTTP and stdio. An editor closed issue 1. After restart the reader saw both closed issues. Repeating the close through MCP reported `changed: false`. An independent SQLite read confirmed the saved states.

## Upgrade rehearsal

The [beta.1 replay](#replay-the-public-upgrade) uses the [published alpha.42 tracker](https://github.com/danjdewhurst/redweft/tree/v0.1.0-alpha.42/examples/tracker/src) and the [standalone lock at beta.1](https://github.com/danjdewhurst/redweft/blob/v0.1.0-beta.1/tests/upgrade/package.lock). It keeps the application source unchanged. The [current workspace test](docs/workspace.md#check-a-clean-installation-and-rollback) starts at beta.1.

We used a shallow clone in a directory with spaces and an empty package cache. The test checked the tag or revision, commit, version and package path for both dependencies. The original tracker created issue 3 and saved its request ID. The frozen check refused the changed manifest with the original lock. We regenerated the lock and rebuilt offline.

All three builds passed the tracker tests, route lookup, an unknown route error, HTTP reads, an invalid filter, a repeated create, a stdio list and a denied close. After the upgrade an editor closed issue 1. We stopped the clients, restored the old manifest, lock and SQLite file and rebuilt offline. SQLite confirmed that issue 1 was open again, issue 3 and its receipt remained and the later close event was gone. Both versions use schema 2. This test covers restoring a backup with the same schema.

## Standalone results

A fresh Codex session built a rain gauge service outside the repository using the published alpha.42 package and guide text at `440bd12`. It used two synthetic stations and an in-memory provider. This was a controlled trial, with no outside users. With a fresh cache, `blood test --frozen` passed its three tests. Two independent HTTP tests checked the returned totals, repeated readings, invalid input and the 512-byte boundary. After a move from `/gauges/hill` to `/meters/hill`, the ID stayed `rainfall.gauge`. The old path returned 404 and `match` exited 2 with `unknown_route`.

The service uses Blood to decode an integer rainfall measurement. Redweft reports the body and byte limit but cannot derive the field list. The application checks media type and size itself. These runs do not test `CheckedBodies`. The author used the supplied guides, compiler diagnostics and installed dependency interfaces without help from the framework team. A reviewer flagged missing checks for the replay reply and CLI. The added tests check the reply and use the Python standard library to exercise the compiled CLI.

At `688d838`, both development and release builds passed all five HTTP tests and the CLI checks. A fresh copy upgraded from alpha.42 without source changes, rebuilt with its original lock offline and then returned to the new revision for the route move. The [rain gauge download](https://github.com/danjdewhurst/redweft/releases/download/v0.1.0-beta.1/redweft-rain-gauge.tar.gz) includes those sources, the checks and both sets of package files. We repeated the trial with the public tag. The application source stayed unchanged. The extra CLI checks require Python 3.10 or later. The Blood walkthrough also passed without them.

## Candidate results

We tested `7d17878` with Blood 0.0.25 on Linux x86-64. Both packages reported `0.1.0-beta.1`. The Git tree IDs for `redweft` and `redweft-mcp` start with `721a95663d39` and `bd66c61cee4f`. The packaging instructions and checklist changed at `688d838`. Both package trees stayed the same.

- We ran the [workspace checks](docs/workspace.md#tests) with a fresh toolchain and locked dependencies. `blood check --frozen` passed. `blood lint --frozen` reported no findings. All 485 tests passed in development and again with `blood test --release --frozen`. All six CLI suites, the tracker, MCP and bakery integrations, the standalone guide and the starter passed.
- Additional local tests passed for 46 application suites and 35 tracker database upgrades. Alpha.8 needed an explicit migration. Alpha.9 through alpha.42 kept schema 2. This release test harness runs outside the repository. These were synthetic tests. No external users took part.
- We tested the release commands, the rain gauge and a starter built with a temporary beta tag at `688d838`. Two starter builds produced identical archives. The checksum verified the original and rejected a changed copy before extraction. The unpacked service passed the lessons in both build profiles, including a retry after a forced stop.
- The [site build](site/README.md#build) with simulated release metadata passed its link checks. We tested keyboard navigation and scrolling down to 320 pixels. The [public download checks](#public-downloads) used the published files.

## Public hosting remains out of scope

Do not expose the development server or forward its port. A process role applies to everyone who can use that process. Local request checks do not authenticate users. The MCP example uses stdio only.

[Blood 0.0.25 warns against production use of its TLS and cryptography](https://github.com/anomalyco/blood/blob/427981f4d5a53da52eaa1f70b75170bd23c2de46/pkg/http/README.md). A public runtime would need a suitable transport, client identity and authorization, operating limits, and separate deployment and recovery tests. Publishing the static documentation site does not deploy a Redweft server.
