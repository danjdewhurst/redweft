# Static export and migration parity

## Capture before and after

1. Before changing source, identify the actual build command, working directory, public inputs and output root. For a migration record the old URLs, selected content, links, assets and exclusions. Use the old generator for the baseline.
2. Run a clean export to a **new** output directory under an existing parent. Preserve that tree. For fixed output names use isolated working copies or move only the disposable output aside. Keep evidence outside both trees. Never clear an existing project output to make a test pass.
3. Make the change, rebuild and run a second clean export with the same inputs except for intended edits. Require both commands to succeed. Set `before` and `after` to the actual output roots. If a baseline is unavailable, state the gap.

## Compare every file

This Bash example uses GNU tools. It includes hidden files and binary assets and stops on symlinks or special files. Check against the expected public inventory too. Two identical exports can both omit a page or include a draft.

```bash
set -euo pipefail
evidence=$(mktemp -d)
export LC_ALL=C
for side in before after; do
  (
    cd "${!side}"
    find . ! -type f ! -type d -print0 > "$evidence/$side.special"
    test ! -s "$evidence/$side.special"
    find . -type f -print0 | sort -z | xargs -0 -r sha256sum
  ) > "$evidence/$side.sha256"
done
diff -u "$evidence/before.sha256" "$evidence/after.sha256" || test "$?" -eq 1
```

Review every addition, deletion and changed digest. The command accepts exit 1 to show changes for review. For identical exports require `cmp "$evidence/before.sha256" "$evidence/after.sha256"` to pass. For an intentional migration difference compare the rendered text, metadata, internal URLs, anchors, asset bytes and draft exclusions against the agreed changes. Follow links from the exported pages. Check keyboard use, scrolling and narrow layouts for visible edits.

For the print fixture the only change is a move. Assert both complete inventories, the missing old URL directory and unchanged bytes. Adapt the lists and content assertions for the project.

```bash
printf '%s\n' index.html prints/ebb/index.html style.css > "$evidence/expected-before"
printf '%s\n' index.html prints/flow/index.html style.css > "$evidence/expected-after"
for side in before after; do
  sed 's@^.*  \./@@' "$evidence/$side.sha256" > "$evidence/$side.files"
  diff -u "$evidence/expected-$side" "$evidence/$side.files"
done
test ! -e "$after/prints/ebb"
cmp "$before/prints/ebb/index.html" "$after/prints/flow/index.html"
cmp "$before/index.html" "$after/index.html"
cmp "$before/style.css" "$after/style.css"
```

## StaticSite diagnostics

- `invalid_static_response` requires a complete HTTP 200 `text/html` GET body. Check the response before calling `page`.
- `invalid_static_path` requires a root-relative URL with safe ASCII segments. Exclude dot segments, empty interior segments, percent escapes, query and fragment.
- `static_conflict` means inspect final file and parent paths. Both `/about` and `/about/` produce `about/index.html`. A lowercase `.html` path stays literal. `asset` writes the given file path.
- `static_output_exists` protects existing output. Pick a fresh destination. Use `write_staged` only for rebuildable output under a private staging parent. It skips per-file syncs.
