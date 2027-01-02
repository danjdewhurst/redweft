<p align="center">
  <img src="site/mark.svg" width="64" height="64" alt="">
</p>

<h1 align="center">Redweft</h1>

<p align="center">Build websites and APIs in Blood. Test your routes without starting a server.</p>

<p align="center">
  <a href="#quick-start"><strong>Quick start</strong></a> ·
  <a href="examples/bakery/README.md">Bakery demo</a> ·
  <a href="starter/README.md">Starter app</a> ·
  <a href="https://redweft.ddewhurst.com/docs/">Docs</a>
</p>

<!-- End GitHub header -->

[![Rise & Fold’s desktop menu alongside a £12.45 mobile basket for two loaves and a bun.](docs/bakery.png)](examples/bakery/README.md)

Redweft is a web framework for [Blood](https://github.com/anomalyco/blood). In [Rise & Fold](examples/bakery/README.md), customers choose bread, review their basket and book a pickup. The bakery gets a packing list. The whole checkout works without JavaScript.

What if a customer loses the confirmation and tries again? The bakery recognises the order by its request ID. A Redweft test submits the form twice and checks for **one receipt** and **one change to stock**.

## Quick start

Use Git and [Blood 0.0.25](https://github.com/anomalyco/blood/releases/tag/v0.0.25) on Linux x86-64 or arm64. Keep `std-store` beside the compiler. [Check the CPU and library versions](docs/versions.md#supported-machines) that Blood needs.

```sh
git clone https://github.com/danjdewhurst/redweft.git
cd redweft
blood pkg fetch
blood build bakery.main --dev --frozen -o ./build/bakery
./build/bakery verify --scenario preorder
```

The eight steps run locally with sample stock and a simulated clock. Look for `retry` and `remaining`. To [place an order](examples/bakery/README.md#place-an-order) in a browser, start a fresh local shop.

**[Redweft betas](https://github.com/danjdewhurst/redweft/releases) are for local development.** Keep HTTP on loopback. The examples have no login and take no payments. [Check the limits](docs/local.md) before you run them.

```sh
bash .agents/with-scratch.sh bash -e <<'EOF'
bake="$TMPDIR/saturday.db"
./build/bakery init "$bake"
./build/bakery serve "$bake"
EOF
```

Open the printed URL. Stop the server with Ctrl+C before the next step. This removes the temporary shop database.

## From a URL to the code

Here is the opening page from the [bakery service and handler](examples/bakery/src/storefront.blood). Other routes are omitted.

```blood
@derive(http.Api, redweft.FormBodies, redweft.JsonResponses)
pub service Storefront {
    /// Start a fresh basket for the Saturday bake.
    @http.get(path: "/")
    fn browse() -> http.Response
}

pub layer Handlers: Storefront needs { Shop } {
    fn browse() -> http.Response {
        show_basket(Basket {}, Shop.basket_key() ?? return unavailable())
    }
}
```

Blood generates the router and its description from the same declaration. Run `./build/bakery match GET /` to find the operation. You can also use its ID with `./build/bakery inspect storefront.browse`.

```text
storefront.browse  GET /
Start a fresh basket for the Saturday bake.
Handler  bakery.Handlers
Returns  200 Response
Services  bakery.Shop
```

Run `./build/bakery locate GET /` at the project root. It points you or a coding agent to [the handler file](examples/bakery/src/storefront.blood) and the `preorder` check. [Route lookup](docs/cli.md#locate-a-layer-in-the-current-checkout) leaves the database closed.

## What the tests catch

In the [issue tracker](docs/tracker.md#use-the-board), choose **Closed** and follow **View JSON**. If the link loses `state=closed`, the API still returns HTTP 200.

[Build the tracker CLI](docs/workspace.md#run-the-issue-tracker) and run its [board check](docs/cli.md#check-the-boards-json-link). It follows the actual link. If the filter disappears, the `json` step fails and reports four issues instead of two.

```sh
./build/redweft verify --scenario closed-board
```

## Build your own

- [Build a greeting service](docs/start.md) or [start with HTML and JSON](starter/README.md).
- [Install the Redweft skill](docs/workspace.md#install-the-redweft-skill) to trace routes and check page moves in your own app.
- [Build a publication](docs/static-sites.md#build-a-publication) with Markdown, search, feeds and social cards in the development workspace.
- [Generate two print pages](examples/app-pages/README.md) from one dynamic route with nested layouts. [Serve the same pages and handle edits](docs/app-pages.md), [redirect old URLs](docs/routing.md), [stream slow regions](docs/streaming.md), [refresh cached pages](docs/revalidation.md), [trace requests](docs/tracing.md), [do work after a response](docs/after-response.md), [run workers behind a proxy](docs/public-runtime.md) or [keep a layout across visits](docs/app-navigation.md).
- [Edit a print in Tidemark Press](examples/press/README.md#refresh-while-editing). Watch the browser refresh, then [export a static site](docs/static-sites.md) without JavaScript.
- [Install the catalogue without Blood](examples/press/README.md#install-a-standalone-copy) and roll back an update.
- [Expose selected operations](docs/actions.md) through OpenAPI and the Model Context Protocol (MCP).
- [Explore the examples and tests](docs/workspace.md) or check the [roadmap](ROADMAP.md).

[Contribute](CONTRIBUTING.md) · [Report a security issue privately](SECURITY.md) · [MIT licence](LICENSE) © 2026 Daniel Dewhurst
