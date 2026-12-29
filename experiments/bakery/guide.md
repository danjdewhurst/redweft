# Saturday pickup

This is a small checkout in Blood 0.0.25. All dependencies are installed. Set `BLOOD_OFFLINE=1` and keep the lock file unchanged.

Use `blood show` for symbols and `blood guide` for the language. The HTML package provides templates and `html.Buffer.element_with` for dynamic elements. The tests send requests through Blood’s generated HTTP app. You can send a sequence of requests on one simulated disk. Separate calls to `request` each use a fresh disk.

Use `./build/shop preview` for the review page and `./build/shop sample` for a single order through collection. Rebuild with `blood build bakery.main --dev --frozen -o ./build/shop` after editing.

Run `blood check --frozen`, `blood lint --frozen` and `blood test --frozen`.
