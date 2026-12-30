# A greeting card in Blood

Enter a name in the browser. The server draws a card and generates a link to the same greeting as plain text. You can also request the greeting as JSON or [save the card to disk](#export-a-card). You can inspect the routes from the terminal, run the examples and find routes that still need a check.

Once the card works, [filter two issues](inbox.md) in the same package. Add a second executable, catch a broken filter that returns HTTP 200 and move its route without editing the checks. Then [close an issue twice](retry.md) to check what happens when a caller misses the first reply. To repeat that check across two server processes, [keep the inbox in SQLite](sqlite.md).

This is a standalone Blood package. Its [manifest](package.blood) and [lock file](package.lock) pin [Redweft beta.3](https://github.com/danjdewhurst/redweft/releases/tag/v0.1.0-beta.3). Use [Blood 0.0.25](https://github.com/anomalyco/blood/releases/tag/v0.0.25) with its `std-store`, Git and Clang 16+ on Linux x86-64.

## Make a copy

From the root of the Redweft checkout, copy the starter to an unused directory beside it.

```sh
cp -R starter ../greet
cd ../greet
```

If you already have a project, [check its version](#run-the-app). If you prefer a download, [use a release archive](#use-a-release-archive).

## Run the app

The first fetch needs network access. Run these commands in your copy to install the locked dependencies and check the Redweft version.

```sh
unset BLOOD_OFFLINE
blood pkg fetch
blood pkg info redweft --frozen --json
```

Read `source.tag` to see which Redweft version your copy uses. Keep the lock file in your project.

For a copy that uses alpha.28 or earlier, [upgrade the package](https://github.com/danjdewhurst/redweft/blob/v0.1.0-beta.3/docs/versions.md#upgrade-a-standalone-application) before using `inspect ID --response`. Upgrading a dependency leaves your routes unchanged. The `/message` route below comes from this starter’s [source](src/main.blood).

You can now build and test offline.

```sh
export BLOOD_OFFLINE=1
blood check --frozen
blood lint --frozen
blood test --frozen
blood build greet.web.main --dev --frozen -o ./build/web
./build/web
```

Open the printed URL. Enter `Ada` and choose **Say hello**. Select **Plain text** to see `Hello, Ada!` at `/hello?name=Ada`. Go back and select **Redweft** to reset the card. Press Ctrl+C in the terminal to stop the server.

Use a sample name. It appears in the URL. The server listens on a free loopback port. Any program on your computer can use it.

## Use a release archive

If a [Redweft release](https://github.com/danjdewhurst/redweft/releases) lists `redweft-starter.tar.gz`, download it and `redweft-starter.tar.gz.sha256` from that release to an empty directory. Verify the download before unpacking it.

```sh
sha256sum -c redweft-starter.tar.gz.sha256 &&
  tar -xzf redweft-starter.tar.gz &&
  cd ./redweft-starter
```

Now [run the app](#run-the-app) in the unpacked directory. Check `source.tag` after fetching the dependencies. Older archives can pin an earlier version.

To practise upgrading, copy the [starter from the beta.3 source tag](https://github.com/danjdewhurst/redweft/tree/v0.1.0-beta.3/starter) to a new directory. In that copy’s `package.blood`, change the Redweft tag from `v0.1.0-beta.2` to `v0.1.0-beta.3`. Then [update the lock file and test offline](https://github.com/danjdewhurst/redweft/blob/v0.1.0-beta.3/docs/versions.md#upgrade-a-standalone-application).

## Export a card

After fetching the dependencies, build a card you can open without the server.
Use a sample name. Everyone with a copy of the directory can read it.

```sh
blood build greet.export.main --dev --frozen -o ./build/export
./build/export ./build/card 'Ada & Lin'
```

Open `./build/card/index.html`. You should see **Hello, Ada & Lin!**.
Follow **Plain text** and **JSON** to read the same greeting.
The [exporter](src/site.blood) calls the handlers locally. The saved card has
links to files and no form. Copy the whole directory to keep the links and logo working.

Choose a new directory for each card. If the directory already exists,
the command reports `static_output_exists`, exits 1 and keeps the first card.
For scripts, put `--json` before the directory. The version 1 response gives
the index path in `result` or a diagnostic in `error`. Usage errors exit 2.

The [static site builder](https://github.com/danjdewhurst/redweft/blob/v0.1.0-beta.3/docs/static-sites.md) requires Redweft alpha.31 or later.
For an older starter, copy the current example to a new directory.
Updating the package alone leaves your application code unchanged.

## Find a handler

```sh
blood build greet.main --dev --frozen -o ./build/greet
./build/greet routes
./build/greet routes --unchecked
./build/greet match GET /hello
./build/greet locate GET /hello
blood show greet.Handlers
./build/greet request GET '/hello?name=Ada' --json
./build/greet request GET /hello --json
./build/greet verify
./build/greet verify --all --json
./build/greet verify --all --operation greetings.card --json
```

The first list shows four routes. `routes --unchecked` shows only `greetings.icon`. It has no registered example or scenario step. The command lists the gaps without running the examples.

The match identifies `greetings.hello` in `greet.Handlers`. Run `locate` from the project root to find the layer in [src/main.blood](src/main.blood). Add `--json` to see `hello` in `result.checks.examples` and `card-form` in `result.checks.scenarios`. The scenario follows the **Plain text** link to this handler. After an edit, rebuild and pass the arguments in `result.verify_args` to `./build/greet`.

The first request returns HTTP 200. The second omits the required name and returns HTTP 400. Both commands exit 0 because the fixture produced an HTTP response.

`verify` runs three examples with `Ada & Lin`. The `hello` example checks the exact greeting. The `message` example checks the same greeting in JSON. Use `verify --all --json` to also run [the `card-form` scenario](#submit-the-rendered-form-offline). Find the examples in `result.examples` and the five steps in `result.scenarios[0].steps`.

The [Blood test](src/main_tests.blood) first checks that every route except `greetings.icon` has a registered check. Then `assert_verified()` runs all three examples and the scenario. After an edit, run `blood test --frozen -k 'run the registered greetings'` from this directory. It reads your source and works before you rebuild either executable.

`./build/greet verify --all --operation greetings.card --json` runs the `card` example and `card-form`. The example checks the HTML in this order and stops at the first failure.

| `error.expectation` | What to check in the card |
| --- | --- |
| `escaped-greeting` | The HTML contains `<span>Hello,</span> Ada &amp; Lin!`. |
| `input-name` | The `#name` text input is editable and uses the declared query key in the GET form for `/`. |
| `plain-text-link` | One link has the class `plain` and uses the generated URL for the same name. |

A failed check exits 1 even when the response is HTTP 200. Try changing `HELLO` to `"Welcome,"`. The Blood test stops at `hello`, which has no named expectation. Rebuild the CLI and run `./build/greet verify card --json` to see `escaped-greeting` in `error.expectation`. Use `./build/greet example card` to read the HTML. Restore `HELLO` and rebuild when finished.

The [service and handlers](src/main.blood) supply the same application to the CLI and the [web entry point](src/web.blood). The [HTML template](src/page.blood) uses Blood’s generated URL helpers. The [illustration and styles](src/design.blood) need no scripts or external assets.

## Inspect a JSON greeting

Read the expected response before you make a request.

```sh
./build/greet inspect greetings.message --response --json
./build/greet request GET '/message?name=Ada' --json
./build/greet verify message
```

The schema in `result.schema` requires one string named `message`. The request returns `{"message":"Hello, Ada!"}` in `result.body`. Both routes use the same greeting function. For `greetings.hello`, the response is plain text and `result.schema` is `null`.

Try adding `@std.Json(rename: "text")` above `pub message: str` in [Greeting](src/main.blood). Rebuild and repeat the commands. Both the schema and the JSON body now use `text`. The example still reads the Blood member `message`. Remove the annotation and rebuild to restore the original key.

The CLI’s catalog includes the two public greeting routes. The browser card has no grant. Running `./build/greet inspect greetings.card --response` reports `unpublished_action` and exits 1. Use `./build/greet inspect greetings.card` to inspect the local route.

## Move the route

Replace `/hello` with `/welcome` in [the service declaration](src/main.blood) and [its tests](src/main_tests.blood). Run the tests and rebuild the CLI and web server. Restart the server. Rebuild the exporter too if you use it.

The card’s **Plain text** link follows the new path. Run `./build/greet locate --operation greetings.hello --json` to find the same handler at `/welcome`. The old URL in `./build/greet locate GET /hello --json` now gives `unknown_route` and exit code 2.

## Rename a form field

Add `@http.query_params(name: "display-name")` just above `fn card` in the service declaration. Leave the layer and template unchanged. Run the tests, rebuild the CLI and web server and restart the server.

Enter `Ada` on the card. The browser now submits `/?display-name=Ada`. The card still says **Hello, Ada!** because the template uses `api().query_name("greetings.card", "name")` for the input’s name. The plain-text route still uses `?name=Ada`. Each operation owns its query keys.

Open the old link `/?name=Ada`. The card now returns HTTP 400 and offers a fresh form. Enter a name again to use the new key. The browser and the CLI use the same `CardQueries` layer, which checks the card’s query keys against the service declaration.

Run `./build/greet verify --all` again. The examples use generated URLs. The scenario submits the new field name from each rendered form.

## Submit the rendered form offline

A card can show the right greeting and still link to the wrong name. Run [the form scenario](src/check_card.blood) from the starter directory after fetching dependencies.

```sh
export BLOOD_OFFLINE=1
blood build greet.main --dev --frozen -o ./build/greet
./build/greet verify --scenario card-form
./build/greet scenario card-form --step recover --json
./build/greet scenario card-form --step plain --json
```

`verify` checks the full journey. The two `scenario` commands show the recovery page and the final plain text in `result.body`.

| Step | Expected reply |
| --- | --- |
| `open` | HTTP 200 with a blank, editable input. |
| `submit` | HTTP 200 with the greeting and the submitted name in the input. |
| `recover` | HTTP 400 for an old query key, with a fresh blank form. |
| `retry` | HTTP 200 with the same greeting and name after submitting that form. |
| `plain` | HTTP 200 with `Hello, Ada + é & "Lin"!` as UTF-8 plain text. |

The scenario checks the field name against the service declaration. Both submissions use [`get_form`](https://github.com/danjdewhurst/redweft/blob/v0.1.0-beta.3/docs/cli.md#submit-a-rendered-get-form) to fill the text input with ID `name`. The final step uses [`follow_link`](https://github.com/danjdewhurst/redweft/blob/v0.1.0-beta.3/docs/cli.md#follow-a-rendered-link) to open the link on the card returned by `retry`. To compare the field name with the compiled CLI’s `match` output too, run `blood run greet.check_card.main --frozen`.

Try replacing `url.hello(display)` with `url.hello(display.replace("+", "-"))` in [the template](src/page.blood). Rebuild the CLI. The three examples still pass because their name has no `+`. Run `./build/greet verify --all --operation greetings.hello --json`. The `plain-greeting` check fails at `plain` even though the reply is HTTP 200. Use `error.replay_args` to see the changed name. Undo the edit and rebuild.

Try changing only the query annotation to `@http.query_params(name: "guest-label")`. Rebuild and run the scenario again. Both forms should pass.

Add `disabled` after `name="$field"` in [the template](src/page.blood) and rebuild. Run `./build/greet verify card --json` to see `input-name` in `error.expectation`. Run `./build/greet verify --scenario card-form --json` to see `blank-input` at `open`. Both commands exit 1. Undo the edit and rebuild when finished.

The check covers this starter’s single GET form, text input, hidden fields, submit button and local link. Use a browser to check layout, focus and other form controls.
