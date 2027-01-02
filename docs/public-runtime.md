# Run workers behind a proxy

This is the one configuration for a public application that we rehearse. nginx ends TLS and listens on the network. Two Redweft workers listen on Unix sockets in a private folder behind it. A script replaces the workers one at a time.

**This is a beta, and the rehearsal ran on one machine with made-up people.** It does not replace a security review of your application, your server or Blood's packages. The person who runs the server decides if it can go live. Read [what we have not shown](#what-this-does-not-show) first.

The parts are in this repository. Copy and change them:

| Part | File |
| --- | --- |
| Proxy configuration | [`nginx.conf`](../experiments/runtime/nginx.conf) |
| Start, replace, recover and roll back | [`roll.sh`](../experiments/runtime/roll.sh) |
| A test application with sign-in, roles, forms, JSON and a streamed page | [Service](../tests/src/loans.blood), [store](../tests/src/loans_store.blood), [server](../tests/src/loans_serve.blood) |
| The rehearsal and its results | [Report](../experiments/runtime/README.md) |

## What each part does

| Concern | Rule |
| --- | --- |
| Transport | TLS 1.2 or 1.3 ends at nginx. Blood's own TLS is [not audited](local.md#before-a-public-deployment), so a worker never uses it and never opens a network port. |
| Who can reach a worker | Any program that can open the socket. Keep the folder private to the service account and the proxy. |
| Who sent a request | The [session](#identify-each-client). A header from the proxy is not an identity. |
| Permission | Each operation reads the role again, inside its transaction for a write. |
| Private replies | Each reply of the service has `Cache-Control: private, no-store`, also a refusal by the proxy. The proxy has no cache. |
| Shared state | Both workers use the same SQLite files on one local disk. |

## Identify each client

Check `Host`, and for writes `Origin`, against the public origin that you configure. Do this before the session:

```blood
if !redweft.origin_request(req, "https://desk.example") { return .Reply(http.Response.status(403)) }
```

`redweft.local_request` is for loopback and always expects `http://`. [`FormActions`](app-pages.md) checks the same origin again for forms. A client that is not a browser must send `Origin` itself.

Then open the [session](../redweft/src/session.blood) in each operation. Save only the name of the person in it. Give a new session at each sign-in. The test application stores a digest of a random 256-bit access key. If people choose passwords, use a slow password hash or an identity provider instead.

## Limits

The proxy protects the workers from one client. The workers have their own limits in case the proxy has an error.

| Limit | Proxy | Worker |
| --- | --- | --- |
| Time to send the headers | 5 s in total | 10 s for the request |
| Gap in a body | 5 s | 5 s |
| Body | 2 KB | 2 KB, and less for each operation |
| Connections | 32 for each address, 24 to each worker | 64 |
| Sign-in | 5 each second for each address, 5 more at once | |
| Time for a reply | 15 s without data | 10 s without progress |

Change them for your application and test again. Keep the header limits at the `http` level. nginx ignores them in a named server that shares its address, and we made that mistake first.

A client gets one of these:

- **429:** this address asks too much.
- **503 with `Retry-After`:** both workers are full, or no worker answered. **A write can be complete.** Send the same request again.
- **A page without its end:** the worker stopped in the middle. Load it again.

## Make each write safe to repeat

nginx gives a request to the other worker if a worker does not accept it. It does not send a write again after a worker received it, because it cannot know the result. So each write needs a name from the client:

1. The form or client makes a random request name and keeps it for each retry.
2. The operation saves the name, a digest of the input and the result in the same transaction as the change.
3. The same name with the same input gives the saved result. With other input it gives 409.

The test application keeps names for one day. A retry after that is a new request. Return a conflict only for a real conflict. A fault of the store is a 503, so that the client tries again.

## Prepare the server

You need nginx 1.24 or later, Bash, curl and util-linux. Use one account for the workers. Put each build in its own folder:

```text
/srv/desk/origin                  https://desk.example
/srv/desk/releases/2027-01-02/app the program
/srv/desk/data/                   the SQLite files
/srv/desk/tls/                    the certificate and its key
/srv/desk/proxy/                  the logs and temporary files of nginx
```

Keep the path short, because a socket path has a limit. Replace `@ROOT@`, `@LISTEN@` and `@HOST@` in `nginx.conf`, and check it with `nginx -t`. The rehearsal ran nginx under the same account as the workers. If yours uses another account, give that account access to `run` and its sockets, but not to `data`.

## Deploy

1. Make a [backup of the store](local.md#recover-a-working-copy).
2. Add the release. Do not change an old one.
3. Run its migration, if it has one. **Both releases use the store for some time, so a migration may only add.** The old release must still read and write. It must also refuse a field that it cannot save, because a form of the new release can reach it. If it drops the field, that input is lost without a message.
4. Replace the workers:

```sh
./roll.sh /srv/desk 2027-01-02
```

Each program gets `serve SOCKET DATA ORIGIN RELEASE`. Its `/health` gives the release name back when it can use the store.

For each worker, the script starts a new one, waits for that answer, and moves the link that the proxy uses. Then it stops the old one. The old worker finishes its open requests and pages, for 10 seconds at most. After 15 seconds the script kills it.

If a new worker is not ready in 10 seconds, or its link cannot move, the script removes it. Then both workers go back to the last release that ran in both, and the script exits 1. Exit 0 means that both workers ran the release that you gave when the script looked at the end. A worker can still end later, so run the script again after a crash. If the script cannot read a link, it changes nothing more and exits 1. Run it again.

## Roll back

```sh
./roll.sh /srv/desk 2026-12-19
```

This changes only the program. Writes of the newer release stay. Do not put an old backup back for a normal rollback, because that loses each write since then.

## Recover

Run the script without a release after any problem:

```sh
./roll.sh /srv/desk
```

It looks at what runs, removes workers that the proxy does not use, and starts what is missing. After a killed deployment it continues to the release of that deployment, and goes back if that one does not work. Exit 3 means that another run is active. `release` has the last complete release, and `target` the one that is not complete.

The script does not watch the workers. Run it from a timer or at each start of the machine, and check its exit code. While one worker is down, the proxy uses the other.

To stop the service, stop nginx, then run:

```sh
./roll.sh /srv/desk --stop
```

Do not send a signal to the number in a `pid` file yourself. After a crash the number can belong to another program. The script first checks that the process has the lock file of that worker open.

## Read the logs

`proxy/access.log` and `worker.log` have the same request ID for each request. The worker log has the release, the route number and the status. Neither has a cookie, a key, a query, a client address or a body. Keep it that way in your handlers.

**`proxy/error.log` is different.** nginx writes the full request line there, with the query and the client address. Limit who can read it and how long you keep it, and never put a secret in an address. Rotate all three files with your own tool.

A reply of 503 in the proxy log with `upstream -` or `502` did not get an answer from a worker. `stopped … stream` in the worker log is a reader who left.

## What this does not show

- **One machine and one local disk.** SQLite must not be on a network disk. We have not tested a second server, a loss of power or a full disk.
- **No security review.** Nobody outside the project has examined the HTTP parser, the session code or this configuration.
- **HTTP/1.1 only.** The configuration does not turn on HTTP/2 or HTTP/3.
- **One slow write stops the other requests of its worker.** Each worker handles one request at a time, and SQLite lets one worker write. Keep writes short. Measure your own load.
- **No protection from a large attack.** The limits are for each address. Many addresses together can still fill both workers.
- **Not a static site.** Publish fixed pages with the [static export](static-sites.md). That needs none of this.
