# Greeting card

This small Blood 0.0.25 application uses Redweft. The locked dependencies are installed. Work offline with `BLOOD_OFFLINE=1`. You can look up a symbol with `blood show`.

A client sends a GET to the card path. The form displays the submitted value. The heading and plain-text link use a trimmed name or `world` for blank input. The card rejects input longer than 20 UTF-8 bytes before trimming. The plain-text route takes a required `name` with no length limit.

Blood supports an alias on the service declaration with `@http.query_params(name: "recipient-name")`. The layer still calls its argument `name`. Use `request(.Get, target)` in tests. No database or server is needed.
