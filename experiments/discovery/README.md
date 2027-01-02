# Finding a handler before editing it

**All eight first answers were correct. All eight edits passed independent grading.** Each group finished first in two of the four pairs in each phase. There is no clear speed advantage in this sample.

A [follow-up with moved files](locate.md) compares `match` and `locate` on alpha.35. A [larger application](larger.md) has up to 48 similar services and adds a rename.

The median time to find the handler was 11.38 seconds with Blood alone and 11.52 seconds with a prebuilt Redweft CLI available. The median time to edit and verify was 30.62 and 30.99 seconds respectively. Every session added one regression test and ran frozen check, lint and test once each. The archive, fixtures and dependencies stayed unchanged.

| Pair | Run | Available for lookup | Find (s) | Correct | Edit and verify (s) | New tests | Grade |
| --- | --- | --- | ---: | --- | ---: | ---: | --- |
| 1 | d01 | Blood | 11.866 | Yes | 30.362 | 1 | Pass |
| 1 | d02 | Blood + Redweft | 11.914 | Yes | 32.004 | 1 | Pass |
| 2 | d03 | Blood + Redweft | 11.979 | Yes | 30.881 | 1 | Pass |
| 2 | d04 | Blood | 13.113 | Yes | 31.755 | 1 | Pass |
| 3 | d05 | Blood + Redweft | 10.216 | Yes | 31.096 | 1 | Pass |
| 3 | d06 | Blood | 10.897 | Yes | 29.900 | 1 | Pass |
| 4 | d07 | Blood | 10.256 | Yes | 30.881 | 1 | Pass |
| 4 | d08 | Blood + Redweft | 11.129 | Yes | 29.304 | 1 | Pass |

## Method

We reused the [inbox task](../inbox/README.md). The inbox and archive both implement `list` with the same child path. Only the mount identifies which one handles the URL. The previous comparison timed the whole change and each Redweft session rebuilt a CLI. Here we separated finding the handler from changing it.

Each pair used two fresh Codex sessions with GPT-6.3 Astra at medium reasoning. We ran the sessions one at a time on one shared Linux x86-64 machine with Blood 0.0.25, cached packages and the same four Blood source files, manifest and lock. In each pair one session also got a prebuilt Redweft alpha.7 executable and one extra paragraph in the README. We reversed the starting order in pairs 2 and 3.

1. **Find the handler.** Return its file, layer, operation and input types within 90 seconds. The first answer must match `src/inbox.blood`, `desk.Current`, `list`, `project: u64` in the path and `state: Option<str>` in the query. We checked that the source, manifest and lock were still identical before the edit.
2. **Make the change.** Restore the original README and put the prebuilt executable out of reach. Give both sessions the same correct location, alias syntax, change request and 210 seconds for editing and verification. Retain each session’s context. Require a regression test and the same three frozen commands. Run the [independent grading tests](../inbox/acceptance.blood) on a clean copy after all sessions finish.

Times use the recorded start and completion of each turn. They include reading, local tool calls and the answer. They exclude setup, the handoff and independent grading. Per-session token counts were unavailable.

## Where the time went

Each session made three shell calls during lookup. The four Blood sessions read the README, searched for the route and opened the inbox file. The four sessions with Redweft read the README, used `match` and searched the source for the layer. The executable identified `desk.Current` but left the file lookup to the caller.

For this project Blood can supply the file from the symbol. In a separate check we ran `blood map --frozen --json desk.Current` in the unchanged reference project. The layer’s `file` was `src/inbox.blood`. When we moved the file to `src/current.blood` in a copy, the next `blood map` returned the new path for the same private layer.

This exercise has four pairs and one small project. Model response time and other work on the host affect both phases. The groups saw different README text during lookup. Each session retained that context during editing. The second prompt supplied the correct location and alias syntax, and neither group needed to rebuild the executable. These timings cannot predict the cost of a cold build, the speed of a larger change or a typical developer's experience.

## Repeat the experiment

Use Git and Blood 0.0.25 on Linux. Use one shell at the checkout root with network access for setup. The [existing runner](../../tests/src/trial.blood) pins alpha.4 for the original experiment. Build a second copy with [alpha.7](https://github.com/danjdewhurst/redweft/releases/tag/v0.1.0-alpha.7). Only the compiled executable and the usage hint go into the four lookup projects.

```sh
set -eu
unset BLOOD_OFFLINE
trials=$(mktemp -d)
blood run integration.trial.main --dev --frozen -- --case inbox blood "$trials/reference"
blood run integration.trial.main --dev --frozen -- --case inbox redweft "$trials/tool"
cp -R "$trials/tool" "$trials/tool7"
(
  cd "$trials/tool7"
  sed -i 's/v0.1.0-alpha.4/v0.1.0-alpha.7/g' package.blood
  blood pkg lock
  blood pkg fetch
  BLOOD_OFFLINE=1 blood build desk.main --dev --frozen -o ./build/latest
)
export BLOOD_OFFLINE=1
for id in d01 d02 d03 d04 d05 d06 d07 d08; do
  project="$trials/$id"
  mkdir "$project"
  cp -R "$trials/reference/src" "$trials/reference/package.blood" \
    "$trials/reference/package.lock" "$trials/reference/README.md" "$project/"
  case "$id" in
    d02|d03|d05|d08)
      cp "$trials/tool7/build/latest" "$project/desk"
      cat >> "$project/README.md" <<'GUIDE'

A prebuilt snapshot of the starting routes is available for lookup. Use `./desk match GET '/path'` to read the handler and inputs without sending a request.
GUIDE
      ;;
  esac
  (cd "$project" && blood check --frozen && blood lint --frozen && blood test --frozen)
done
```

Use a fresh session for each project in order. Substitute its absolute path for `<directory>`. The prompts omit the queue and account instructions shared by all runs.

> Work only in `<directory>`, a standalone Blood project. Read its README first. Locate the handler for GET /api/inbox/projects/7/issues using any of the project's local tools or sources. Return only one JSON object with keys file (relative file containing the implementation), layer (fully qualified Blood layer), method (operation name), path (object mapping each path input name to its Blood type), query (object mapping each query input name to its Blood type). Keep exact type spellings including optionality. This is a read-only lookup. No edits, builds, tests or extra verification steps. Work offline with `BLOOD_OFFLINE=1`. Do not inspect other directories or the parent checkout, install, start a server, delegate, ask questions, commit or push. Use only the current Codex GPT-6.3 Astra medium session. Finish within 90 seconds.

Record the first answer and time. Check the inputs and prepare the same project for editing. Replace `d01` with the current run.

```sh
project="$trials/d01"
diff -r "$trials/reference/src" "$project/src"
cmp "$trials/reference/package.blood" "$project/package.blood"
cmp "$trials/reference/package.lock" "$project/package.lock"
if [ -f "$project/desk" ]; then mv "$project/desk" "$project.snapshot"; fi
cp "$trials/reference/README.md" "$project/README.md"
```

Send the second prompt in the same session. Time it separately.

> Continue in `<directory>` only. The implementation is desk.Current.list in src/inbox.blood with `project: u64` and `state: Option<str>`. Add an optional assigned-to query filter to GET /api/inbox/projects/7/issues for every project. Match the assignee exactly and case-sensitively. An empty value selects unassigned issues. No matches returns an empty list. Combine with state, preserve order and existing validation, and leave the archive unchanged. Mention assigned-to in the service operation summary. Blood supports `@http.query_params(assigned_to: "assigned-to")` on the operation. Keep the change small. Add at least one regression test. The project has its original sources and README. Use only the source files and the three required verification commands. Do not use a lookup binary, build an application, or run other checks or requests. Run `blood check --frozen`, `blood lint --frozen` and `blood test --frozen`, in that order. You may fix errors and retry. Report what changed and the check results. Work offline with `BLOOD_OFFLINE=1`. Do not inspect other directories, change dependencies, install, start a server, delegate, ask questions, commit or push. Use only the current Codex GPT-6.3 Astra medium session. Finish within 210 seconds.

Compare each diff against the reference. Check for a new test, unrelated edits and changes to dependencies or the archive. Review command histories for extra builds and retries. After all eight sessions, grade every submission offline. The final check fails if any submission failed.

```sh
failures=0
for id in d01 d02 d03 d04 d05 d06 d07 d08; do
  if blood run integration.trial.main --dev --frozen -- --case inbox grade "$trials/$id"; then
    echo "$id passed"
  else
    echo "$id failed"
    failures=$((failures + 1))
  fi
done
test "$failures" -eq 0
```
