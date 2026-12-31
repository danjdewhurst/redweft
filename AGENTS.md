# Redweft

Redweft is a web framework for Blood. Imagine a developer asks a coding agent to add a filter for closed issues. The agent should be able to find the handler, learn what it accepts, make a small edit and prove the result against two local issues. The developer should be able to follow the same steps and review the diff.

Use that task to judge a design. The [README](README.md) describes what works today. The [roadmap](ROADMAP.md) describes what we still need to prove.

## What developers should be able to trust

### 1. What you inspect is what runs

A route has one definition. Derive dispatch, inspection and public descriptions from it. When changing a route, test a rename or removal. A stale entry can look perfectly valid to a coding agent.

Use a stable operation ID for references. Include a workspace-relative location or a resolvable symbol for navigation. A line number can help a reader find a handler, but it makes a poor identifier. Say when information is unavailable. An unknown set of effects and an empty set mean different things.

### 2. A failed command gives you a next step

A duplicate route error should identify the method, path and both declarations. A validation failure should name the field and the constraint. Keep a stable error code so a tool can act without parsing a sentence.

Build human and JSON output from the same result. In JSON mode, write one versioned document to stdout. Keep progress on stderr. Use deterministic ordering and test exit status as well as content. Treat changes to field meanings and exit codes as compatibility changes.

### 3. Local work stays local

A developer with the toolchain and dependencies installed should be able to inspect and test an application offline. Inspection must not start a listener, open the application database or run migrations. Use explicit providers for storage, time and external calls. A missing test provider must fail closed.

Use synthetic fixtures and temporary directories. Never fall back to a developer's live configuration. Keep secrets, raw cookies and private request bodies out of examples, diagnostics and captures.

### 4. Discovery grants no authority

A coding agent working in a checkout and an agent calling a deployed application have different permissions. Keep source locations and development tools local. Publish application actions by explicit choice. Check permissions inside the operation on every call, including calls that skip the UI.

For a write, define what happens on validation failure, interruption and retry. Test the resulting state. A correct status code can hide a partial write.

## Before changing an interface

Trace one request through all affected callers. Check the route, handler, test provider, CLI output and any HTML, JSON or agent interface that exposes it. Reuse the same validation and permission checks. Keep presentation differences at the edge.

Prefer Blood's existing HTTP, JSON and test facilities. Introduce a framework abstraction when the example demonstrates a repeated problem. Keep the example honest by using the same public entry points as an application would. Avoid a second parser for Blood source.

## Blood-first dependencies

Write framework and application logic in native Blood wherever practical. Prefer the standard library and official Blood packages. Isolate necessary OS, hardware and platform calls behind small interfaces. Keep independent test and comparison tools when they help verify behaviour. Keep build and test dependencies out of shipped runtimes.

For each new non-Blood runtime dependency, name it in the PR. Explain where the Blood alternatives fall short, list the affected targets and describe how you test the interface.

Review existing exceptions when you change the code that uses them. Keep OpenSSL for HTTPS publication while Blood's TLS implementation is unsuitable for that use. Avoid wholesale rewrites. Preserve safety, correctness, compatibility and performance.

## Working here

Start with the smallest case that can disprove the change. For the first prototype use Blood 0.0.25. Check `blood --version` and consult `blood guide` for the installed release. Once a workspace exists, follow its toolchain pin and keep runnable setup instructions in the README.

- For Blood changes, run `blood check`, `blood lint` and `blood test` in the affected package. Exercise the example when shared behaviour changes.
- For CLI changes, run the binary from a fresh temporary project. Parse stdout and check stderr and exit status independently. Include a failing invocation.
- For visible changes, use test data. Check keyboard interaction, scrolling and narrow layouts. Capture matching Before and After views, or only After for a new view.
- For performance claims, compare the same workload, build mode and machine. Separate cold builds from warm requests. Verify that both runs did the same work.
- For documentation changes, check links and distinguish runnable commands from proposals. Report any gaps in verification.

## Keep the project easy to change

Run disposable checks from the repository root with `bash .agents/with-scratch.sh command [args...]`. Put generated projects, test databases and build output under the command’s private `$TMPDIR`. Keep the command in the foreground and stop its servers before it exits. The helper removes that directory on exit. Send interrupts to the foreground process group. A forced kill can leave files behind. For manual runs, remove only scratch directories you created after the last comparison.

Run `make test-incremental` outside the helper because its cache key includes `TMPDIR`. Reuse installed SDKs and dependency caches when the check permits it. For cold builds or isolation tests, set cache paths inside the private directory. Copy required evidence to the intended destination before exit. Preserve user files, shared caches and worktrees.

Keep durable constraints here. Explain local surprises near the code. Update outdated guidance in place. Leave scratch research, generated applications, local databases and benchmark output outside the repository.

Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/). Keep each commit focused. For example, `feat(cli): inspect a route by ID` or `test(http): reject duplicate routes`. Mark breaking changes with `!` and explain the migration in the commit body.
