# Choosing the frontend packages

Redweft can discover pages with the standard library and render them with the packages already used by the [documentation site](../../site/package.blood). Two more official packages passed a small offline trial for search and images. The [roadmap](../../ROADMAP.md#a-content-site-in-blood) sets the tests each feature still needs.

## Design references

We read Bloodshot at [`3450ead`](https://github.com/anomalyco/bloodshot/tree/3450ead3737c6634fc58fa854c0282d75497def9). Its [architecture](https://github.com/anomalyco/bloodshot/blob/3450ead3737c6634fc58fa854c0282d75497def9/ARCHITECTURE.md) describes the frame and verification pipelines. We used four ideas.

- The [catalogue](https://github.com/anomalyco/bloodshot/tree/3450ead3737c6634fc58fa854c0282d75497def9/tools) joins search results to sources, examples and recipes using only the standard library. Use Redweft’s compiled contracts, Blood symbols and discovered filenames. Avoid a second Blood parser. Keep developer results separate from the [public action catalog](../../docs/actions.md).
- The [project skill](https://github.com/anomalyco/bloodshot/tree/3450ead3737c6634fc58fa854c0282d75497def9/skills/bloodshot) takes a reader from a concrete change to a check. Make the first Redweft exercise a page move with an old URL that must disappear.
- Expose editable inputs on a local preview. Keep the same component and layout code in the exported page.
- The [verifier](https://github.com/anomalyco/bloodshot/tree/3450ead3737c6634fc58fa854c0282d75497def9/src/verify) reports named rules and locations. Measure text and element bounds in the browser. Test each rule with a broken fixture and a working control.

Bloodshot pins Blood 0.0.23. Its [engine](https://github.com/anomalyco/bloodshot/blob/3450ead3737c6634fc58fa854c0282d75497def9/src/package.blood) uses `abi`, `ui` with FFI, `ui.tokens`, `audio`, `audio.sfx`, `timeline`, `materials` and `motion`. Its workspace also includes graphics and math packages. Neither the native canvas nor the audio stack measures browser layout. We did not build the engine or add Bloodshot to Redweft.

## Decisions for Blood 0.0.25

The [upstream packages](https://github.com/anomalyco/blood/tree/427981f4d5a53da52eaa1f70b75170bd23c2de46/pkg) match Redweft’s pinned toolchain. We checked the manifests and source. Only the packages in the trial below have new runtime evidence here.

| Job | Decision and remaining check |
| --- | --- |
| Find pages | Use `std.sys.Fs.list` with an explicit root and sorted relative paths. Test hidden files, symlinks, read failures and conflicts. Assume a trusted source tree that stays still during a build. Defer `walk`. It also requests environment access, declares a Darwin FFI symbol and handles ignore files outside the selected directory by default. |
| Render pages | Reuse `md` and `html` with raw Markdown HTML escaped. Keep the existing [static writer](../../redweft/src/static.blood) and HTTP contracts. Compare the complete file tree with manual registration on the same inputs. |
| Find an API | Try `fuzzy` for ranked searches. Resolve exact IDs directly. Presort ties by ID and define empty-query order. Measure warm searches separately from index construction. |
| Prepare images | Try `image` for bounded decoding, resizing, encoding and pixel comparisons. It does not apply EXIF orientation or ICC correction. Check those cases before accepting photographs. Browser geometry still needs a real layout engine. |
| Refresh locally | Evaluate `watch` only for the development server. It uses `walk`, platform calls, the clock, environment and filesystem. Test lost events, exclusion of generated files and shutdown on Linux before adoption. |

## Repeat the trial

Use [Blood 0.0.25 on Linux x86-64](../../README.md#quick-start). From the repository root, copy the isolated project to a temporary directory. Fetch its locked dependencies once.

```sh
trial=$(mktemp -d)
cp -R experiments/frontend "$trial/probe"
cd "$trial/probe"
blood pkg fetch
export BLOOD_OFFLINE=1
blood check --frozen
blood lint --frozen
blood test --frozen
blood test --release --frozen
```

The [three tests](src/sample.blood) passed in both profiles. They checked escaped Markdown and template text, ranked search with a tie, and a two-pixel PPM resized to one pixel and round-tripped through PNG. The four direct dependencies request no capabilities. Only the initial package fetch needs a connection. The trial adds no packages to the main workspace.

This tests compatibility on one target. Before claiming a performance improvement, compare the same output in the same build profile on the same machine. Report cold compilation separately from warm work and peak memory.
