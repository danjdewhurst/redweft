# Rise & Fold

A Saturday bakery that takes preorders for collection. A customer can choose three kinds of bake, review the total and book a pickup. Staff can print a packing list and record collection after payment. Everything runs locally in Blood.

## Place an order

Use Blood 0.0.25 from the Redweft workspace root. Fetch the locked packages once. The remaining steps work offline.

```sh
blood pkg fetch --frozen
export BLOOD_OFFLINE=1
blood build bakery.main --dev --frozen -o ./build/bakery
bake=$(mktemp -d)/saturday.db
./build/bakery init "$bake"
./build/bakery serve "$bake"
```

Open the printed loopback URL. Choose two country sourdoughs and one cardamom bun. Select **Review basket**. The total should be **£12.45**. Nothing is reserved yet. Choose **09:00** and select **Confirm preorder**. Save the private receipt link for order #1.

Stop the server with Ctrl+C. In the same shell, check the packing list and record collection.

```sh
./build/bakery pack "$bake"
./build/bakery collect "$bake" 1
./build/bakery pack "$bake"
```

The first list shows one outstanding order. The second shows **£0.00** due. Running `collect` again reports that the order was already collected. To read the updated receipt, run `serve` again on the same file. The port can change. Use the new local address with the saved `/orders/…` path.

## Rehearse the checkout

```sh
./build/bakery routes
./build/bakery inspect storefront.place
./build/bakery verify --all
./build/bakery scenario preorder --step remaining --json
```

These commands take no shop file. The [scenario](src/scenarios.blood) uses a fresh simulated disk, clock and random stream. It selects the quantities in the rendered form, reopens the basket and checks the total again. It confirms the edited basket, then retries from the original review. Both replies must point to one receipt. The final menu must show **16 loaves, 12 croissants, 15 buns** and **3 places at 09:00**.

To trace a failure, run `./build/bakery scenario preorder --step review`. The [basket page](src/review.blood) uses [`FormControl.select`](../../redweft/src/select_control.blood) to render the choices. Blood restricts dynamic HTML inside a select. The helper builds the whole control with Blood’s HTML buffer. The [form reader](../../redweft/src/get_form.blood) checks that the requested option is available.

## Try the edge cases

- **Last pickup.** Review an order in one tab. In a second tab, place four small orders at 09:00. Return to the first tab and try that time. The basket stays intact and the page offers the remaining times.
- **Changed stock.** The [ledger](src/ledger.blood) checks stock and pickup capacity in one transaction. If a bake sells out before confirmation, check the new quantities and review the total again.
- **Edit a basket.** The two [review forms](src/review.blood) send the same hidden request ID. Editing keeps it out of the URL. If you confirm two different versions of the same basket, the first order stands.
- **Lost reply.** Retry the same confirmation. Its hidden request ID and the saved order recover the original receipt, even after cutoff. Starting from a fresh menu creates a new basket.
- **Friday cutoff.** Orders close at 18:00 UTC on Friday. A new file defaults to the next Saturday still taking orders. To see a closed bake, use `./build/bakery init "$bake.past" 2000-01-01` and serve that file.

## Limits

One SQLite file holds one Saturday. Customers can order up to six of each item. Pickup windows last one hour. The read-only menu at `GET /api/menu` reports prices in pence and times in UTC.

This is a local example. It does not take online payments or authenticate customers. Anyone with the receipt link can read that order. Anyone with write access to the file can change it. Keep the file private and use test data.

[Order rules](src/preorder.blood) · [HTTP routes](src/storefront.blood) · [Staff commands](src/staff.blood) · [Process test](../../tests/src/bakery_main.blood)
