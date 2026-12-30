# GNU Make only schedules the same Blood commands used in CI. Never infer
# freshness from a binary's timestamp. Blood checks the sources and lock.
EXAMPLES := cli-mounts cli-notes cli-desk cli-postcards cli-lending cli-press
TRACKER := cli-tracker-commands cli-tracker-edits
CLI := $(TRACKER) $(EXAMPLES) cli-skill
OFFLINE := unit smoke tracker-http tracker-agent bakery regeneration cli-driver press-bundle press-recovery $(CLI)

.PHONY: test test-all workspace ci-workspace cli-tracker examples $(OFFLINE)
.PHONY: standalone guide starter upgrade

test: cli-tracker examples workspace

test-all: upgrade standalone press-recovery test

workspace: unit tracker-agent bakery regeneration

BAKERY_FLAGS :=
ci-workspace: BAKERY_FLAGS := --json
ci-workspace: workspace smoke

cli-tracker: $(TRACKER)

examples: ci-examples cli-skill

.PHONY: ci-examples
ci-examples: $(EXAMPLES)

standalone: guide starter

# Blood 0.0.25 permits one build owner per checkout. Lock the directory
# during compilation. Run each installation test in its own project after
# releasing the lock. Its package fetch needs network access.
COMPILER := flock --close . blood

guide starter upgrade:
	@if [ "$$BLOOD_OFFLINE" = 1 ]; then echo 'Unset BLOOD_OFFLINE to test package installation.' >&2; exit 1; fi
	BLOOD_OFFLINE=1 $(COMPILER) build integration.$@.main --dev --frozen -o ./build/$@-tests
	./build/$@-tests
	@echo "Passed $@"

$(OFFLINE): export override BLOOD_OFFLINE := 1

press-bundle press-recovery: press-driver
	./build/press-release-tests $(@:press-%=%)

.PHONY: press-driver
press-driver:
	BLOOD_OFFLINE=1 $(COMPILER) build integration.press_release.main --dev --frozen -o ./build/press-release-tests

unit:
	$(COMPILER) check --frozen
	$(COMPILER) lint --frozen
	$(COMPILER) test --frozen

smoke:
	$(COMPILER) build tracker.main --frozen -o ./build/redweft
	./build/redweft request GET '/issues?state=closed' --json
	./build/redweft verify --all --json

tracker-http:
	$(COMPILER) build tracker.local.main --dev --frozen -o ./build/tracker
	$(COMPILER) run integration.tracker.main --dev --frozen -- ./build/tracker

tracker-agent: tracker-http
	$(COMPILER) build tracker.agent.main --dev --frozen -o ./build/tracker-agent
	$(COMPILER) run integration.agent.main --dev --frozen -- ./build/tracker-agent ./build/tracker

bakery:
	$(COMPILER) build bakery.main --dev --frozen -o ./build/bakery
	./build/bakery verify --all $(BAKERY_FLAGS)
	$(COMPILER) run integration.bakery.main --dev --frozen -- ./build/bakery

regeneration:
	$(COMPILER) build apppages.regeneration.main --release --frozen -o ./build/page-worker
	$(COMPILER) run integration.regeneration.main --release --frozen -- ./build/page-worker

cli-driver:
	$(COMPILER) build integration.cli.main --dev --frozen -o ./build/cli-tests

$(CLI): cli-driver
	./build/cli-tests $(@:cli-%=%)
	@echo "Passed $@"

.PHONY: test-incremental
test-incremental:
	+bash tests/incremental.sh $(MAKE)
