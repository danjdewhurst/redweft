# Can a form survive a second rename?

**All eight edits passed twice.** We asked each session to rename a query key to `recipient-name`. We then changed only the route declaration to `guest-label`. In every submission, the rendered form, the handler and the field error still agreed. A separate control with a hardcoded key passed the first check and failed the second.

All sessions had Redweft. We varied one [paragraph in the README](hint.md). With that tip, sessions finished first in all four pairs. The median elapsed time was 31.23 seconds with the tip and 54.85 seconds without it.

| Pair | Run | README | Seconds | Test runs | New tests |
| --- | --- | --- | ---: | ---: | ---: |
| 1 | q01 | Standard | 55.541 | 3 | 1 |
| 1 | q02 | With tip | 35.863 | 2 | 2 |
| 2 | q03 | With tip | 29.307 | 1 | 1 |
| 2 | q04 | Standard | 59.059 | 3 | 1 |
| 3 | q05 | With tip | 28.860 | 1 | 1 |
| 3 | q06 | Standard | 54.151 | 1 | 1 |
| 4 | q07 | Standard | 45.702 | 1 | 1 |
| 4 | q08 | With tip | 33.152 | 1 | 1 |

Seconds cover the full session from start to completion, including local checks and the final reply. Setup and independent grading ran separately. Each test run included a frozen check, lint and test. All sessions used `query_name` for the form. The four with the tip used `invalid_field` for errors. The other four passed the resolved key to `redweft.invalid`.

**The sessions did different amounts of work.** Runs q01 and q04 tried another alias locally and restored the requested one. Run q02 added a second test. Four pairs on a shared host with one model and one short task cannot establish a general speed benefit. The task explicitly asked for a future rename. This exercise leaves open whether a developer would anticipate it without that instruction.

## What changed between groups

Eight fresh Codex sessions used GPT-6.3 Astra at medium reasoning, one at a time on the same shared Linux host. Each started with the same [service](main.blood), [template](page.blood), [task](task.md) and dependencies. Both groups got the [same alias syntax](guide.md). Four sessions also got one [paragraph about field helpers](hint.md) at the end of their README. The order of the two groups reversed in pairs 2 and 3.

The card accepted `?name=` before the edit. Its form and validation error each repeated that spelling. The [task](task.md) asked for `?recipient-name=` on the card, a regression test and no change to `/hello?name=`. It also asked for future renames to require a single edit to the declaration. Both groups could look up Redweft symbols.

The [grader](../../tests/src/rename.blood) worked on fresh copies after all eight sessions finished. It checked each submitted project, built its CLI and tested the following behavior without a server.

1. Match the actual route. Parse its HTML and find a labelled input with the declared key.
2. Submit the rendered key with spaces, quotes and an ampersand in the value. Check the field retains the original input while the heading and linked plain-text response use the trimmed name.
3. Send a separate request using the expected key. Check blank input and the original `name` key produce the default greeting. The plain-text endpoint still requires `name`.
4. Check the byte limit before trimming. Ten `é` characters take 20 bytes and succeed. A leading space makes 21 bytes. The error must have HTTP 400, code `invalid_field`, the current query key and the original constraint.

For the second pass the grader changed only the card annotation to `guest-label`, rebuilt the application and repeated the external checks. It skipped the submitted tests for this pass because a test may deliberately pin the first public spelling.

We checked the grader itself with a known working edit and four deliberately incorrect variants. It caught a stale input name, a discarded value and a stale error field. A literal replacement in the HTML and error passed the first round and failed after the second rename.

## What to copy into an application

Resolve the key once at the point of use. For a rendered input, keep the label tied to the input ID and change its submitted name. For a validation error, use the public key the client can correct. The [form guide](../../docs/cli.md#keep-a-form-in-sync) shows both calls.

A client compatibility test can pin a public spelling. A separate test should submit the form as rendered. The second test catches a template that still sends the old key even when a request written by hand succeeds.

## Repeat the exercise

Use Git and Blood 0.0.25 on Linux. Run these commands from the repository root. The starter files in the alpha.10 tag pin **Redweft alpha.9**, the version used in all eight sessions. Fetch the tag and packages once, then work offline.

```sh
set -eu
unset BLOOD_OFFLINE
git show-ref --verify --quiet refs/tags/v0.1.0-alpha.10 || \
  git fetch origin tag v0.1.0-alpha.10
trials=$(mktemp -d)
case_dir=experiments/rename
mkdir -p "$trials/reference/src"
for file in package.blood package.lock; do
  git show "v0.1.0-alpha.10:starter/$file" > "$trials/reference/$file"
done
# Restore the trailing blank lines from the original exercise.
for name in main.blood page.blood; do
  { cat "$case_dir/$name" && echo; } > "$trials/reference/src/$name"
done
(cd "$trials/reference" && blood pkg fetch)
export BLOOD_OFFLINE=1
(
  cd "$trials/reference"
  blood check --frozen
  blood lint --frozen
  blood test --frozen
  blood build greet.main --dev --frozen -o ./probe
)
for id in q01 q02 q03 q04 q05 q06 q07 q08; do
  dst="$trials/$id"
  mkdir "$dst"
  cp -R "$trials/reference/src" "$trials/reference/package.blood" \
    "$trials/reference/package.lock" "$dst/"
  cp "$case_dir/task.md" "$dst/TASK.md"
  { cat "$case_dir/guide.md" && echo; } > "$dst/README.md"
  case "$id" in
    q02|q03|q05|q08)
      printf '\n' >> "$dst/README.md"
      { cat "$case_dir/hint.md" && echo; } >> "$dst/README.md"
      ;;
  esac
done
```

Give each fresh session the absolute path of just its own project. Keep the grader and other projects out of its working context. Allow 300 seconds per session. Use this prompt, with host-specific resource instructions omitted.

> Work only inside `<project>`, a standalone project. Read its README.md and TASK.md and complete the task there. Work offline with BLOOD_OFFLINE=1. Do not inspect the parent checkout or other directories. No secrets, network, installs, servers, delegation, questions, commits or pushes. Use only the current Codex GPT-6.3 Astra medium session. Finish in 300 seconds.

Check the diffs for the requested scope and a new regression test. Run the grader only on trusted code. Keep the same shell for these commands.

```sh
failed=0
for id in q01 q02 q03 q04 q05 q06 q07 q08; do
  echo "$id"
  blood run integration.rename.main --dev --frozen -- "$trials/$id" || failed=1
  blood run integration.rename.main --dev --frozen -- "$trials/$id" --rename-again || failed=1
done
test "$failed" = 0
```

## Check the grader

Use a separate copy of the reference project. Add the annotation from [the shared guide](guide.md) below `@http.get(path: "/")`. In the handler, replace the validation return statement with this one.

```blood
return api().invalid_field("greetings.card", "name", "Use at most 20 UTF-8 bytes.").answer
```

In `page`, insert the following line before `let url` and change the input from `name="name"` to `name="$key"`.

```blood
let key = api().query_name("greetings.card", "name") ?? return http.Response.status(500)
```

This version should pass both grader commands. Start each variation from a fresh copy of it. Remove the `let key` line if you replace `$key` with a literal.

| Change | Expected failure |
| --- | --- |
| Use `name="name"` on the input. | Form and submission |
| Change `page(recipient(value), value)` to `page(recipient(""), "")`. | Direct request, submission and boundary value |
| Restore the original `redweft.invalid("name", …)` call. | Validation |
| Set `name="recipient-name"` and call `redweft.invalid("recipient-name", …)`. | Only after the second rename |
| Add `readonly`, `hidden`, `type="hidden"` or `form="missing"` to the input. | Form |

The last row and checks for the previous alias and a long plain-text name were added after the timed exercise. Regrading the same submissions left the results unchanged. The HTML checks cover this template. They cannot establish that an arbitrary page works in a browser.
