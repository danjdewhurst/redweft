# GNU Make only schedules the same Blood commands used in CI. Never infer
# freshness from a binary's timestamp. Blood checks the sources and lock.
EXAMPLES := cli-mounts cli-notes cli-desk cli-postcards cli-lending cli-press
TRACKER := cli-tracker-commands cli-tracker-edits
CLI := $(TRACKER) $(EXAMPLES) cli-skill
OFFLINE := unit smoke targets targets-record tracker-http tracker-agent bakery regeneration cli-driver runtime press-bundle press-recovery browser-fixtures $(CLI)

.PHONY: test test-all workspace ci-workspace cli-tracker examples $(OFFLINE)
.PHONY: standalone guide starter upgrade

test: cli-tracker examples workspace

test-all: upgrade standalone press-recovery targets runtime browser test

workspace: unit tracker-agent bakery regeneration

BAKERY_FLAGS :=
ci-workspace: BAKERY_FLAGS := --json
ci-workspace: workspace targets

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

# Both CI architectures must match one record.
targets: targets-driver
	./build/targets tests/fixtures/targets.txt
	@echo "Passed $@"

# Write a candidate. Compare it with the record before you replace that.
targets-record: targets-driver
	./build/targets > ./build/targets.txt
	@echo "Wrote ./build/targets.txt"

.PHONY: targets-driver
targets-driver: smoke tracker-http
	$(COMPILER) build press.main --dev --frozen -o ./build/press
	$(COMPILER) build integration.targets.main --dev --frozen -o ./build/targets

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

# A proxy and two workers on loopback. NGINX can name another program.
NGINX ?= nginx
runtime:
	$(COMPILER) build integration.loans.first.main --dev --frozen -o ./build/loans-first
	$(COMPILER) build integration.loans.second.main --dev --frozen -o ./build/loans-second
	node experiments/runtime/rehearse.mjs ./build/loans-first ./build/loans-second "$(NGINX)"
	@echo "Passed $@"

cli-driver:
	$(COMPILER) build integration.cli.main --dev --frozen -o ./build/cli-tests

$(CLI): cli-driver
	./build/cli-tests $(@:cli-%=%)
	@echo "Passed $@"

# Chrome checks for the shipped JavaScript. Install the pinned driver once
# with npm ci --prefix tests. The exporters refuse an existing directory, so
# each run replaces ./build/browser.
NAVIGATION := $(addprefix browser-,app_navigation navigation navigation_cache navigation_errors stream_navigation viewport_prefetch)
PAGES := browser-app_stream browser-islands browser-server_islands
BROWSER := browser-press browser-press-compare browser-press-dev browser-search browser-page_scripts browser-optimistic_forms $(NAVIGATION) $(PAGES)

.PHONY: browser browser-ready $(BROWSER)
browser: $(BROWSER)

browser-ready:
	node tests/browser_ready.cjs

browser-fixtures: browser-ready
	$(COMPILER) build press.main --dev --frozen -o ./build/press
	$(COMPILER) build apppages.browser.main --dev --frozen -o ./build/tides-browser
	$(COMPILER) build integration.search_browser.main --dev --frozen -o ./build/search-browser
	$(COMPILER) build integration.page_scripts.main --dev --frozen -o ./build/lights
	$(COMPILER) build tracker.desk.main --dev --frozen -o ./build/desk
	rm -rf ./build/browser
	mkdir -p ./build/browser/compare/examples/press ./build/browser/lights
	./build/press export ./build/browser/prints
	cp -R examples/press/assets examples/press/pages ./build/browser/compare/examples/press
	sed '1s/{/{ "compare_inks": true,/' examples/press/public.json > ./build/browser/compare/examples/press/public.json
	cd ./build/browser/compare && ../../press export ../compare-prints
	./build/tides-browser ./build/browser/tides
	./build/search-browser > ./build/browser/search.js
	cp -R experiments/next/scripts/public experiments/next/scripts/init.js ./build/browser/lights
	cd ./build/browser/lights && ../../lights

$(BROWSER): browser-fixtures
	node tests/$(CHECK).cjs $(ARGS)
	@echo "Passed $@"

$(BROWSER): CHECK = $(@:browser-%=%)
browser-press: ARGS = ./build/browser/prints
browser-press-compare: CHECK = press
browser-press-compare: ARGS = ./build/browser/compare-prints --compare
browser-press-dev: ARGS = ./build/press
browser-search: ARGS = < ./build/browser/search.js
browser-page_scripts: ARGS = ./build/browser/lights/native
browser-optimistic_forms: ARGS = ./build/desk
$(NAVIGATION): ARGS = ./build/browser/tides/navigation.js
$(PAGES): ARGS = ./build/browser/tides

.PHONY: test-incremental
test-incremental:
	+bash tests/incremental.sh $(MAKE)
