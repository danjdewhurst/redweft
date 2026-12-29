# Equipment library

Which lamp is on loan? Search six items on a local shelf. Then ask the same question in the terminal and over MCP. All three paths use [one filter and one collection](src/main.blood). The sample keeps everything in memory. Anyone can read the items. There are no writes.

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

The four examples check the two lamps, the loan filter, the page and the icon. No listener or model is required.

## Browse the shelf

```sh
blood build lending.web.main --dev --frozen -o ./build/lending-web
./build/lending-web
```

Open the printed loopback URL. Search for `lamp`. Choose **On loan**. Only the camp lamp remains. **View JSON** keeps both filters. Go back and choose **Available** to see the desk lamp. Stop the server with Ctrl+C.

[The form](src/shelf.blood) gets its input names from the route. Blood builds the links from the same `ProductFilter`. The page works without JavaScript.

## Ask the tool

```sh
blood build lending.agent.main --dev --frozen -o ./build/lending-agent
./build/lending-agent < examples/lending/session.jsonl
```

[The sample session](session.jsonl) initializes the agent, lists the tools and calls `products.list` with `{"q":"lamp","available":false}`. The last reply contains the camp lamp as JSON text. The tool accepts a boolean for `available`. The URL carries its text form.

[The adapter](src/agent.blood) grants only `products.list`. It prepares a [typed query decoder](../../docs/actions.md#publish-a-query-record) once and checks each call against the catalog. The HTML page and icon stay out of tool discovery.

## Rename a field

```sh
blood build integration.cli.main --dev --frozen -o ./build/cli-tests
./build/cli-tests lending
```

[The test](../../tests/src/cli/lending.blood) changes the external name of `term` from `q` to `search` in a temporary copy. It rebuilds the CLI and agent. The form, JSON link and tool schema must use the new key. An old URL returns HTTP 400. An old tool call returns JSON-RPC error `-32602`. The updated request and tool call still find the same lamp.
