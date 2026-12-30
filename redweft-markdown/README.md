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

## Bind local images

Use [`render_images`](src/markdown.blood) with the same first three arguments as `render` and a trailing callback. It receives an `ImageRef` with the decoded `src`, plain `alt` text and optional `title`. Return `.Some(html)` for a known image. Return `.None` to reject the block with `std.Malformed`. Match the source against an explicit catalogue. Never read an arbitrary path or fetch a URL supplied by the article.

The callback handles Markdown image syntax, including reference links. It leaves code examples and literal MDX tags alone. The ordinary renderer and `compose` keep their existing image markup. See the [image callback tests](src/markdown_tests.blood).

## Compose block components

Use [`compose`](src/components.blood) for a trusted article with application-defined components. Register a function through `Components { render: component }`. It receives the name, a map of decoded string props and the rendered children as `html.Html`. Return `.None` for unsupported names, props or values. Validate URLs separately. Use typed HTML to escape prop values. The [meadow example](../tests/src/astro_mdx.blood) renders this [article](../experiments/astro/mdx/src/article.mdx).

Put each opening, closing or self-closing tag on its own line, with blank lines between blocks. Start a component name with an uppercase letter. Use ASCII letters only in names and prop keys. Quote each literal value and supply each prop once. Nest up to 32 components. Keep component tags outside lists, quotes and literal elements. Ordinary Markdown, including lists, can appear inside the component.

The renderer uses the same Markdown events and heading IDs across component boundaries. Fenced examples stay literal. A `ComponentDiagnostic` gives a stable code, a byte offset in the body and a suggested correction. A rejected component points to its opening block. A module or expression points to its failing block. See the [MDX comparison](../experiments/astro/mdx/README.md) for executable syntax that requires a port.
