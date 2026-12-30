#!/usr/bin/env bash
set -euo pipefail

# Hash the checked-out merge, not the PR head. Unknown paths invalidate
# every suite. The local selector and its test run on every workspace job.
inputs() {
    local target=$1
    local paths=(. ':(exclude)tests/incremental.sh' ':(exclude)tests/incremental_test.sh' ':(exclude)docs/workspace.md'
        ':(exclude)ROADMAP.md' ':(exclude)BETA.md' ':(exclude)CONTRIBUTING.md')
    if [[ $target != cli-skill ]]; then paths+=(':(exclude).agents/skills/redweft'); fi
    case "$target" in
        guide) ;;
        cli-tracker) paths+=(':(exclude)docs/start.md' ':(exclude)docs/greeting-tool.md') ;;
        *) paths+=(':(exclude)docs') ;;
    esac
    if [[ $target != starter ]]; then paths+=(':(exclude)starter'); fi
    # Install tests consume the published guide and starter, or the
    # beta.2 tracker from Git. The workspace job checks all current sources.
    case "$target" in
        guide|starter|upgrade) paths+=(':(exclude)examples/*/src/**' ':(exclude)site/src') ;;
    esac
    # A symlink can bring an excluded file back into scope.
    if git ls-files --stage | grep -E '^(120000|160000) ' >/dev/null; then
        git rev-parse HEAD
    else
        git ls-files --stage -z -- "${paths[@]}"
    fi
}

# Look only at the direct parent on the same branch. A PR needs the same
# base and the same workflow and selector, even if a job name matches.
previous() {
    local run parent base='' branch event
    if (( GITHUB_RUN_ATTEMPT > 1 )); then
        echo "$GITHUB_RUN_ID/attempts/$((GITHUB_RUN_ATTEMPT - 1))"
        return
    fi
    event=$GITHUB_EVENT_NAME
    branch=$GITHUB_REF_NAME
    if [[ $event == pull_request ]]; then
        [[ $(jq -r .pull_request.head.repo.full_name "$GITHUB_EVENT_PATH") == "$GITHUB_REPOSITORY" ]] || return 1
        branch=$GITHUB_HEAD_REF
        base=$(git rev-parse HEAD^1) || return 1
        parent=$(git rev-parse HEAD^2^1) || return 1
    else
        parent=$(git rev-parse HEAD^1) || return 1
    fi
    git diff --quiet "$parent" HEAD -- .github/workflows/test.yml tests/ci-inputs.sh || return 1
    run=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/test.yml/runs?head_sha=$parent&event=$event" |
        jq -er --arg repo "$GITHUB_REPOSITORY" --arg branch "$branch" --arg base "$base" '
          [.workflow_runs[] | select(.conclusion == "success" and .head_repository.full_name == $repo
            and .head_branch == $branch and ($base == "" or .pull_requests[0].base.sha == $base))][0].id // empty') || return 1
    echo "$run"
}

if [[ $1 == inputs ]]; then
    inputs "$2"
    exit
fi
if prior=$(previous) && gh api "repos/$GITHUB_REPOSITORY/actions/runs/$prior/jobs" |
    jq -e 'any(.jobs[]; .name == ("Blood / " + env.SUITE) and .conclusion == "success"
        and any(.steps[]; .name == ("Verified " + env.KEY) and .conclusion == "success"))' >/dev/null; then
    echo "Reusing $SUITE from $prior" >> "$GITHUB_STEP_SUMMARY"
    echo "passed=true" >> "$GITHUB_OUTPUT"
fi
