# Keep a film playing between lessons

Motion notes has [three short studies](studies.json). Start the film. Add two to the tally. Follow **Next · Watch the middle**. The film keeps playing. The new lesson starts at zero. **Restart from the beginning** loads a fresh document and stops the film.

The [Astro page](src/pages/%5B...lesson%5D.astro) uses [ClientRouter and view transitions](https://docs.astro.build/en/guides/view-transitions/). The [Blood port](../../../tests/src/astro_navigation.blood) publishes complete pages with `redweft.StaticSite` and [Redweft navigation](../../../docs/app-navigation.md). They share the data, [silent film](public/track.webm), [CSS](public/motion.css) and [tally widget](public/tally.js). Each build renders its own HTML and connects its own router.

## Run offline

Use the [journal prerequisites and locked installs](../README.md#reproduce-the-journal). Run in a disposable checkout without credentials. Disable external networking and allow loopback only. The [runner](../fixture.mjs) checks the dependencies, builds both static sites and launches sandboxed headless Chrome. The [test host](host.mjs) uses two temporary ports on `127.0.0.1` for same-origin and cross-origin checks. From the repository root run

```sh
export BLOOD_OFFLINE=1
blood test --frozen tests -k 'motion studies'
node experiments/astro/navigation/check.mjs
```

Pass `baseline` or `upgrade` as the last argument to select one pin. Set `CAPTURE_DIR` to an existing directory to save both sites before and after the first link on the baseline run. For a separate offline runner, set `MOTION_BINARY` to a copy of the executable built below.

To export just the native site, run

```sh
export BLOOD_OFFLINE=1
work=$(mktemp -d)
blood build integration.motion.main --dev --frozen -o "$work/motion"
cp -R experiments/astro/navigation/public "$work/"
cp experiments/astro/navigation/studies.json experiments/astro/navigation/study.js "$work/"
(cd "$work" && ./motion)
```

Serve `$work/native` at the root of a local HTTP origin. Serve JavaScript as `text/javascript` and the film as `video/webm`. Enable byte ranges for seeking. Each export needs a fresh destination. The site needs no Astro, Node or FFmpeg runtime. To regenerate the 30-second clip, run [film.sh](film.sh) with `sh` from an empty directory. FFmpeg 8.0.1 with libvpx produced an identical 80,907-byte WebM with one VP9 video stream and no audio.

## What to port

- In Astro, match the video by `transition:persist="player"`. In Blood, put it outside the `lesson` outlet in a matching `player` layout. Keep the style and script URLs root-relative. Only enable speculative GETs on public pages.
- Give the video and heading the transition names `film` and `lesson`. Astro sets these with `transition:name`. The native stylesheet sets `view-transition-name`. Removing just `transition:persist` from a test copy on 7.3.3 paused the film at the first link.
- Register the [native setup](study.js) once per document. Mount the tally immediately. Dispose its click handler on `redweft:before-swap` and mount the replacement on `redweft:after-swap`. Update the persistent live region with the new title. The page supplies this announcement.
- In Astro, dispose on `astro:before-swap` and initialise on `astro:page-load`. A link can finish before the first film load. Both pins then fired two page-load events for the second lesson. Guard the mount so one press still adds one.
- Keep normal links, video controls and a labelled number input in every response. The extra **Add one** button stays hidden until its handler is ready. Use `data-astro-reload` or `data-redweft-reload` on the restart link.

## Results

The [browser checks](check.mjs) passed on Astro 7.3.3, Astro 7.5.5 and the Blood 0.0.25 port. The run used Node 26.15.1, npm 11.21.3, Playwright 1.66.1 and Chrome 159.0.8154.112. Both pins gave the same results.

| Check | Astro | Blood |
| --- | --- | --- |
| Link, Back and Forward | Same video, advancing time and 1.25× rate. One new tally per swap. | Same |
| Paused video with focus, then programmatic link | Kept the position, paused state and video focus | Kept the position and paused state. Focus moved to `main`. |
| Enter on a link, then a link to `#tip` | Focus moved to `body`, then to the tip | Focus moved to `main`, then to the tip |
| Scroll | New lesson at the top. Back restored 72 px and Forward 144 px. | Same |
| Motion preference changed during the visit | Chrome animated both named groups. With reduced motion the transition ran with no animations. | Both groups animated. Reduced motion skipped the transition API. |
| Route announcement | One assertive, atomic live region with the new title | One polite, atomic live region with the new title |
| Scripts | Startup module once. The inline `data-astro-rerun` probe ran after each swap, before page-load. | Startup module once. Incoming scripts stayed inert. Setup used the swap event. |
| Same-origin 302 to `/middle/` | Fetched the final page and kept playback. Back and Forward used the final URL. | Rejected the redirect during fetch. A document request followed it and reset playback. |
| Redirect to another origin | Fetched the CORS-readable target, then opened a new document | The fetch stopped at the redirect. Only the document request crossed origins. |
| Direct cross-origin link or restart | New document with fresh controls | Same |
| Forward interrupts a pending Back | Remounted the current lesson at zero. The next press gave one. | Kept the mounted lesson at two. The next press gave three. |

At 320 × 560 and 1120 × 700, Space started playback. Arrow Up changed the input. Tab and Enter followed a link. With scripts disabled a direct visit to `/middle/` still played the film and navigated to `/turns/` without a script request. Both widths scrolled without horizontal overflow. Compare the first native link at 320 px [Before](../../../tests/astro/Before-motion-blood-320.png) and [After](../../../tests/astro/After-motion-blood-320.png), or at 1120 px [Before](../../../tests/astro/Before-motion-blood-1120.png) and [After](../../../tests/astro/After-motion-blood-1120.png).

## Failure and recovery

The test holds a real response, starts a second visit and releases the first response after cancellation. It does this for a link and a history traversal. Both routers aborted the first signal. The late result caused no swap or extra history entry. Astro still emitted `astro:after-preparation`.

The test records the fixture's `study:script`, `study:boot`, `tally:mount` and `tally:dispose` events alongside the router events. Both sites ignored clicks on detached tally controls. Each active button added exactly one. In a test copy on 7.3.3, removing just `removeEventListener` failed the first swap check even though the disposal event still fired.

Aborting the fetch on a link or Back caused a document retry. HTTP 200 restored a fresh, usable page. HTTP 204 after a link left the original player and tally usable. **Always serve a complete document at each page URL.** A 204 after Back left the previous lesson under a different address. Astro left the old controls active. Forward restored the matching lesson with a fresh tally.

Redweft keeps old controls inert so their links and forms cannot resolve against the wrong address. The native page sets [`data-redweft-return`](../../../docs/static-sites.md) to offer a return button during the document retry. Enter at 320 px and Escape at 1120 px restored the original entry, player and tally without a second swap. See [Before](../../../tests/astro/Before-return-320.png) and [After](../../../tests/astro/After-return-320.png). The [router check](../../../tests/navigation.cjs) covers two rapid Back visits and a slow document response. Without a label, use browser history to return.

These are static exports. The host returns HTML even when Redweft sends `Redweft-Stream: 1`. The separate [soft streaming checks](../../../tests/stream_navigation.cjs) cover interrupted regions and [the streaming guide](../../../docs/streaming.md#stream-a-soft-visit) explains the wire format. The comparison checks DOM focus and live-region content. It does not measure screen-reader speech, test other browsers or force a browser back-forward cache restore.
