# Markdown for static sites

Use `redweft.markdown` in a Blood workspace with the package available. It requires no filesystem access. Read the file in the application and remove front matter before rendering.

```blood
let article = redweft.markdown.render("## First steps\n\n> [!TIP]\n> Save a copy.")?
assert article.headings[0].slug == "first-steps"
assert article.html.contains("data-callout=\"tip\"")
```

The renderer uses Blood's GFM parser. It adds smart punctuation, callouts, syntax highlighting and unique heading IDs. The outline includes level two and three headings except the reserved `footnote-label`. Inline code and fenced examples preserve literal text. The renderer supplies markup only. The application owns styles and scripts.

For trusted static MDX, pass `true` as the second argument. This enables literal `a`, `br`, `div`, `figcaption`, `figure`, `img`, `picture` and `span` tags with quoted attributes from a limited set. Close void tags with `/>`. The renderer does not execute JavaScript, import components or support general JSX. Rejected blocks raise `std.Malformed` with a byte offset in the body. Use trusted source files. This package is not a sanitizer for arbitrary HTML.

Pass [Options](src/markdown.blood) as the third argument to add anchor links or replace the default code wrapper. Both callbacks return trusted HTML. The anchor receives the generated slug. The code callback receives the escaped language, the original code body for measurements and highlighted HTML. Keep raw code out of generated markup. See the [callback test](src/markdown_tests.blood).
