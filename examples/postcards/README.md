# Postcards

Submit the same draft from a browser and a JSON client. Both call [one validator](src/main.blood). The form keeps your words when a field needs correction. The JSON response lists the fields to fix. The app previews a card in memory. It has no storage or delivery service.

## Open a card

Run these commands from the Redweft workspace root with [Blood 0.0.25 and the locked packages](../../README.md#quick-start).

```sh
export BLOOD_OFFLINE=1
blood build postcards.web.main --dev --frozen -o ./build/postcards-web
./build/postcards-web
```

Open the printed loopback URL. Choose **Preview postcard** with both fields empty. Enter `Ada & Lin` under **To** and try again. Only **Message** needs attention now. Add a message and preview it. Select **Start over** for a blank form. Use sample text. Press Ctrl+C to stop the server.

## Try the same checks in the terminal

```sh
blood build postcards.main --dev --frozen -o ./build/postcards
./build/postcards locate POST /preview --json
./build/postcards verify --all --json
printf '%s' 'to=&message=' | ./build/postcards request POST /preview --body-stdin form --json
printf '%s' '{"recipient":"","message":""}' | ./build/postcards request POST /api/preview --body-stdin json --json
printf '%s' '{"recipient":" Ada & Lin ","message":" Hello! "}' | ./build/postcards request POST /api/preview --body-stdin json --json
```

The first two submissions return HTTP 400. The [form](src/page.blood) links each input to its own error. Read `result.body.problems` in the JSON response to find `recipient` and `message` in that order. The final request returns HTTP 200 with the spaces trimmed. All three commands exit 0 because the handler returned an HTTP response.

Keep both keys in the request. An empty string reaches the validator. If you omit `message`, the [form key check](../../docs/request-checks.md) returns HTTP 400 and the JSON decoder returns HTTP 422.

## Retry a draft

The [offline scenario](src/cli.blood) fills in **Message** and leaves **To** empty. It expects an HTTP 400 page asking for a recipient. It then types `Ada & Lin` into that page. The final check reads the recipient and both paragraphs from **Your preview**. In the alpha.40 development checkout, [each page check](../../docs/cli.md#check-an-html-response) also requires HTML. Serving the preview as plain text fails `corrected-card` even when the status and markup are identical.

Run these commands with the CLI built above. The first prints the checks. The other two print the response pages.

```sh
./build/postcards verify --scenario retry-draft
./build/postcards scenario retry-draft --step incomplete --json
./build/postcards scenario retry-draft --step retry --json
```

Try changing the textarea’s `name` in [the page](src/page.blood) to `note`. Rebuild the CLI and run the first command again. The server still returns HTTP 400. The check named `recipient-only` fails because the request never reached validation. In JSON mode, pass `error.replay_args` to the CLI to see the failed response. Restore the original name and rebuild before continuing.

See [how to keep a field on retry](../../docs/cli.md#keep-a-field-on-retry). The scenario sends only one replacement on the second POST, so a lost message cannot pass unnoticed.

## Rename a field

Change `@http.Query(name: "to")` to `@http.Query(name: "guest")` in [the draft](src/main.blood). Rebuild both executables. Restart the server. The browser now submits `guest`, the [CLI examples](src/cli.blood) still pass and the JSON client still sends `recipient`. The validator refers to the Blood member `recipient_name` throughout.

[Run the regression tests](../../tests/src/cli/postcards.blood) with `blood run integration.cli.main --dev --frozen -- postcards` on an unchanged checkout. They make this edit in a temporary copy. See [how to report several field errors](../../docs/cli.md#report-several-field-errors) in your own handler.
