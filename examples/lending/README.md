# Equipment library

Which lamp is on loan? Search six items on a local shelf. Then ask the same question in the terminal and over MCP. All three paths use [one filter](src/main.blood) and [one collection](src/equipment.blood). The sample keeps everything in memory. Anyone can read the items. There are no writes.

![Common Shelf with six illustrated items and their availability](../../docs/lending.png)

## Try the filter

Run the commands from the Redweft workspace root after [installing Blood 0.0.25 and fetching the packages](../../README.md#quick-start).

```sh
export BLOOD_OFFLINE=1
blood build lending.main --dev --frozen -o ./build/lending
./build/lending inspect products.list
./build/lending request GET '/api/products?q=lamp&available=false' --json
./build/lending verify --all
```

Look for `Camp lamp` in the JSON body. Omit `available` to include the desk lamp. The search trims spaces and ignores ASCII case. A repeated key, unknown key or invalid boolean gives HTTP 400.

Try an old bookmark with `./build/lending request GET '/?term=lamp&available=false'`. The shelf expects `q`. When it sees an unknown key, it [offers a fresh search](../../docs/cli.md#choose-an-error-page) and clears both filters. Search for `lamp` to find both lamps or choose **Browse all equipment** to see all six items. The same query on `/api/products` returns the JSON error `invalid_query`.

The four examples check the two lamps, the loan filter, the page and the icon. Two scenarios follow the links a reader would use. No listener or model is required.

In the alpha.40 development checkout, `./build/lending verify shelf` also checks that the browser will [treat the page as HTML](../../docs/cli.md#check-an-html-response). If `search-form-result-and-link` fails, run `./build/lending example shelf --json`. Check `result.content_type` before inspecting the form in `result.body`.

## Follow a search offline

```sh
./build/lending verify --scenario search-on-loan
./build/lending scenario search-on-loan --step json --json
```

The [scenario](src/scenarios.blood) opens **On loan**, enters `lamp` and follows **View JSON**. The shelf must show one card. The JSON body must contain just the camp lamp with `available` set to `false`.

If the form loses the hidden filter, a direct API request can still pass. Replay the page that supplied the controls with `./build/lending scenario search-on-loan --step shelf`. Check that the hidden input is inside the form. Use `--step search` to inspect the result and its JSON link.

The [`get_form` step](../../docs/cli.md#submit-a-rendered-get-form) finds the search input by ID and keeps the hidden availability field. Change the field name and the test submits the new name. The next step uses [`follow_link`](../../docs/cli.md#follow-a-rendered-link) to open the anchor with the class `json`. An unsupported form or a missing link stops the scenario with `unresolved_target`. Use a browser to check layout and keyboard interaction.

## Return to the same results

```sh
./build/lending inspect products.item
./build/lending verify --scenario return-to-shelf
./build/lending scenario return-to-shelf --step item --json
```

The first command shows the path parameter `code` and the query fields `q` and `available`. The code selects one item. The query tells **Back to results** which shelf to open. A missing code such as `/equipment/unknown` returns an HTTP 404 page with the same way back.

The [scenario](src/scenarios.blood) follows the only link with the class `details` on the filtered shelf, checks the camp lamp’s seven-day loan period and follows the link with the class `back`. If the link drops `available=false`, the shelf still returns HTTP 200. Both lamps now appear and the `same-filters` check fails. The last command shows the item page so you can inspect the link.

## Browse the shelf

```sh
blood build lending.web.main --dev --frozen -o ./build/lending-web
./build/lending-web
```

Open the printed loopback URL. Search for `lamp`. Choose **On loan**. Open **Camp lamp** to see the loan period and what comes with it. Choose **Back to results**. Only the camp lamp remains. **View JSON** keeps both filters. Go back and choose **Available** to see the desk lamp. Stop the server with Ctrl+C.

[The form](src/shelf.blood) gets its input names from the route. Blood builds the links from the same `ProductFilter`. The page works without JavaScript.

## Ask the tool

```sh
blood build lending.agent.main --dev --frozen -o ./build/lending-agent
./build/lending-agent < examples/lending/session.jsonl
```

[The sample session](session.jsonl) initializes the agent, lists the tools and calls `products.list` with `{"q":"lamp","available":false}`. The last reply contains the camp lamp as JSON text. The tool accepts a boolean for `available`. The URL carries its text form.

[The adapter](src/agent.blood) grants only `products.list`. It prepares a [typed query decoder](../../docs/actions.md#publish-a-query-record) once and checks each call against the catalog. Both HTML pages and the icon stay out of tool discovery.

## Rename a field

```sh
blood build integration.cli.main --dev --frozen -o ./build/cli-tests
./build/cli-tests lending
```

[The test](../../tests/src/cli/lending.blood) changes the external name of `term` from `q` to `search` in a temporary copy. It moves the item page to `/gear/{code}` and rebuilds the CLI and agent. The form, links and tool schema must use the new key. The old path returns HTTP 404. An old query key returns HTTP 400. An old tool call returns JSON-RPC error `-32602`. The updated request and tool call still find the same lamp.

The test then moves the hidden input outside the form. The direct shelf example still passes. The `search-on-loan` scenario fails and suggests how to replay the broken page.
