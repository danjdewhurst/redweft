# Build and reply times

Three frameworks build and serve the same tide tables for 300 synthetic ports. The driver compares Redweft with Next.js 16.5.3 and with Astro 7.3.3 and 7.5.5. See [issue #376](https://github.com/danjdewhurst/redweft/issues/376).

**Redweft had the slowest clean build and the fastest replies.**

- A clean build took 13.8 seconds with Redweft, 5.8 with Next.js, and 1.5 and 1.4 with the two Astro versions. The Blood compiler used 12.6 of the 13.8 seconds.
- With 32 connections, Redweft sent about 8 times as many built pages, 14 times as many live pages and 18 times as many JSON replies each second as the faster Astro version. In single rounds the factor was between 5 and 25. Next.js was slower than Astro in all three.
- These are medians of six rounds on a busy virtual machine. The size of each difference is uncertain. The direction was the same in every round.

## What each site does

Each site reads the same `tides.json`. It is made from a [formula](tides.mjs), and the process reads it once.

| Address | Work | Next.js | Astro | Redweft |
| --- | --- | --- | --- | --- |
| `/` and `/ports/ID/` | 301 built pages. A port page has 112 rows | [Static parameters](next/app/ports/[id]/page.jsx) | [`getStaticPaths`](<astro/src/pages/ports/[id].astro>) | [`StaticSite`](../../tests/src/tides.blood) in a `Deployment` |
| `/live/ID/?day=N` | A page with 4 rows, made for each request | [Page with `searchParams`](next/app/live/[id]/page.jsx) | [`prerender = false`](<astro/src/pages/live/[id].astro>) | Typed HTML in an `http.Exchange` |
| `/api/ports/ID/?day=N` | The same 4 rows as JSON | [Route Handler](next/app/api/ports/[id]/route.js) | [Endpoint](<astro/src/pages/api/ports/[id].js>) | `http.Response.json` |

Before a measurement, the driver checks that all sides did the same work:

- After each build, it compares the title and the `main` element of all 301 files with the data.
- At each server start, it asks for 64 addresses of each kind two times. Status, media type and content must be right, and both replies must have the same bytes. For the live pages and JSON it also asks each port for the next day, so a reply stored under the port alone is found. Six wrong addresses must give 404.
- During the load, each reply must have status 200 and exactly those bytes. One wrong reply, or a reply that takes more than 10 seconds to end, stops the run.

## Settings

| Setting | Value |
| --- | --- |
| Machine | Virtual machine with 12 processors of an AMD Ryzen 7 3800X and 24 GiB. Ubuntu 26.04, Linux 7.3.0-23 |
| Tools | Node 26.15.1, npm 11.21.3, Blood 0.0.25, `@astrojs/node` 11.1.15, React 19.3.1 |
| Build mode | `next build` with Turbopack, `astro build`, and `blood build --release` followed by the page export |
| Server | `next start`, the standalone Astro server with `NODE_ENV=production`, and the Blood executable. One process each, plain HTTP on loopback |
| Processors | Builds and servers use processors 0 to 3. The load client uses 4 to 7 |
| Build workers | Next.js 4. `RAYON_NUM_THREADS` is 4. Astro and Blood choose their own number |
| Clean build | A new folder for each build, without output or framework caches. For Blood, also an empty compiler cache. Packages are installed before the clock starts. The system keeps files in memory, so this is not a start from a cold disk |
| Warm server | Each round starts a new server. Each measurement sends requests for 4 seconds first and then counts for 6 seconds |
| Load | A [closed loop](load.mjs) with 1 or 32 open connections. No compression. Next.js and Astro would compress for a browser |
| Order | Six rounds. Each second round runs in the opposite order |

## Results

Each cell shows the median of six rounds, then the lowest and highest round in brackets. The [raw results](results.json) also have the 95th percentile, the slowest reply, the processor times and the system load before each measurement.

| Clean build | Seconds |
| --- | ---: |
| Next.js 16.5.3 | 5.83 (4.72–7.66) |
| Astro 7.3.3 | 1.49 (1.30–1.93) |
| Astro 7.5.5 | 1.36 (1.13–1.86) |
| Redweft | 13.77 (9.71–14.89) |
| Redweft, compiler only | 12.63 (9.25–13.59) |
| Redweft, pages only | 0.82 (0.42–1.42) |

| Built page | Bytes | Median ms, 1 connection | p99 ms, 1 connection | Replies/s, 32 connections | p99 ms, 32 connections | Server CPU µs/reply | Client CPU % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Next.js 16.5.3 | 39,493 | 0.53 (0.47–0.87) | 2.36 (1.03–6.54) | 2,054 (1,582–2,350) | 30.63 (25.38–67.81) | 518 (449–603) | 13 (11–15) |
| Astro 7.3.3 | 7,538 | 0.24 (0.19–1.26) | 1.87 (0.32–10.79) | 9,939 (6,407–12,306) | 7.11 (3.73–9.91) | 128 (113–189) | 29 (26–32) |
| Astro 7.5.5 | 7,538 | 0.24 (0.20–0.35) | 2.86 (0.40–3.24) | 9,186 (6,819–12,077) | 11.09 (3.85–19.32) | 132 (113–169) | 27 (19–30) |
| Redweft | 7,540 | 0.06 (0.04–0.07) | 0.80 (0.11–2.36) | 78,830 (54,493–87,390) | 2.45 (0.85–3.85) | 11 (11–15) | 96 (85–105) |

| Page for one request | Bytes | Median ms, 1 connection | p99 ms, 1 connection | Replies/s, 32 connections | p99 ms, 32 connections | Server CPU µs/reply | Client CPU % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Next.js 16.5.3 | 6,831 | 2.18 (1.59–3.81) | 9.00 (5.68–15.95) | 616 (349–648) | 81.47 (66.22–190.75) | 1,978 (1,860–3,529) | 4 (4–4) |
| Astro 7.3.3 | 516 | 0.42 (0.39–1.42) | 3.44 (1.88–8.27) | 3,068 (1,639–3,605) | 26.25 (18.18–42.32) | 367 (327–733) | 15 (13–24) |
| Astro 7.5.5 | 516 | 0.41 (0.35–0.55) | 3.25 (1.47–3.92) | 2,600 (2,083–3,861) | 30.28 (15.50–52.65) | 405 (302–470) | 13 (12–20) |
| Redweft | 518 | 0.08 (0.06–0.10) | 0.80 (0.12–3.14) | 41,769 (17,752–53,935) | 2.60 (1.02–8.07) | 22 (18–27) | 58 (33–61) |

| JSON for one request | Bytes | Median ms, 1 connection | p99 ms, 1 connection | Replies/s, 32 connections | p99 ms, 32 connections | Server CPU µs/reply | Client CPU % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Next.js 16.5.3 | 264 | 0.47 (0.44–0.89) | 2.48 (1.07–8.04) | 2,058 (1,349–2,198) | 26.18 (21.79–53.98) | 554 (503–861) | 12 (11–19) |
| Astro 7.3.3 | 264 | 0.34 (0.29–0.35) | 2.47 (1.35–3.43) | 3,696 (2,657–4,117) | 22.65 (18.58–39.70) | 284 (272–415) | 17 (15–27) |
| Astro 7.5.5 | 264 | 0.40 (0.27–0.59) | 4.27 (0.68–8.49) | 3,050 (2,713–4,780) | 33.73 (11.28–50.84) | 338 (237–365) | 17 (13–21) |
| Redweft | 264 | 0.05 (0.04–0.08) | 0.59 (0.09–1.41) | 65,221 (46,168–101,287) | 3.32 (0.74–4.04) | 13 (10–14) | 83 (63–99) |

## How to read this

- **The Redweft build time is compiler time.** The release build starts with an empty compiler cache and compiles the framework, its packages and the site. The export of 301 pages took 0.8 seconds. This test does not say how long a second build takes.
- **The client can limit Redweft.** For built pages and JSON, the client used 96% and 83% of one processor in the median round. A faster client could possibly get more replies. We did not test that. The server time for each reply depends less on the client: 11 µs with Redweft, 128 and 132 µs with Astro, and 518 µs with Next.js for a built page.
- **Redweft sends built pages from memory.** It reads the whole release when it starts. Next.js and Astro used their own servers with their normal settings.
- **Each server used about one processor** of its four. Several Node.js processes could use the others. We did not test that.
- **The Next.js pages are larger.** Next.js adds the component data for the browser and its script links, which this site does not need. Its built page has 39,493 bytes and Astro's has 7,538. The JSON replies have the same size, so they compare the servers more directly.
- **Other programs used the machine.** The system load was between 4 and 19, with a median of 8. This makes the slowest replies uncertain. With one connection, the ranges for the 99th percentile of Redweft and Astro overlap, so do not rank those two by it.
- **The two Astro versions did not differ clearly.** Their ranges overlap in every row.

## Run it

Install the pinned packages for [Next.js](../next/README.md#reproduce-the-comparison) and for [both Astro versions](../astro/README.md#reproduce-the-journal). Use Linux with at least eight processors and `taskset`. Stop other work on the machine. Start at the repository root. Both guides start with `blood pkg fetch`. After the installation, all commands work offline.

```sh
node experiments/speed/compare.mjs check
node experiments/speed/compare.mjs measure ./speed.json
node experiments/speed/table.mjs ./speed.json
```

`check` builds each site once and compares all content. `measure` takes about 30 minutes and refuses to replace a file. Both stop their servers and remove their folders, also after Ctrl+C.

Three controls must fail. Change `tide.day == day` to `tide.day <= day` in the Blood port, and the check stops at the first live page. Change one byte of an expected reply in the load client, and the measurement stops with `The load got a wrong reply`. Keep the rows of an Astro live page in a `Map` under the port alone, and the check stops at the second day of the first port.

## Limits

- One small site on one virtual machine that other programs also use. The load column of the raw results shows when they were busy.
- The client and the server share one machine, and there is no network delay. A real visitor waits for the network much longer than for any of these servers.
- Not measured: a second build with caches, an edit during development, memory, start time, several server processes, a proxy or CDN, compression, TLS, images, browser scripts and the time until a page shows.
- Redweft has [no supported public server](../../docs/local.md#public-deployment-is-blocked). These numbers do not change that.
