// node rehearse.mjs FIRST SECOND NGINX : run the whole service on loopback,
// break it in known ways, and compare replies, stored state and logs.
// Everything lives in a new temporary folder. All people and keys are made up.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import tls from "node:tls";
import { setTimeout as sleep } from "node:timers/promises";

const [first, second, nginx = "nginx"] = process.argv.slice(2);
if (!first || !second) { console.error("usage  rehearse.mjs FIRST SECOND [NGINX]"); process.exit(2); }
const here = import.meta.dirname;
const root = fs.mkdtempSync(path.join(os.tmpdir(), "desk-"));
const HOST = "desk.test";
const WAIT_MS = 600; // How long the late part of each page takes.
const port = await new Promise((done) => {
  const probe = net.createServer().listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => done(port)); });
});
const authority = `${HOST}:${port}`, origin = `https://${authority}`;
const passed = [], numbers = {};
let proxy;

// Stop everything that this run started, also after a signal.
function stopAll() {
  const ids = fs.existsSync(`${root}/run`) ? fs.readdirSync(`${root}/run`).filter((name) => name.startsWith("w.")).map((name) => `${root}/run/${name}/pid`) : [];
  for (const file of [...ids, `${root}/proxy/nginx.pid`]) {
    try {
      const pid = Number(fs.readFileSync(file, "utf8"));
      if (file.endsWith("nginx.pid") || fs.readlinkSync(`/proc/${pid}/exe`).startsWith(root)) process.kill(pid, file.endsWith("nginx.pid") ? "SIGTERM" : "SIGKILL");
    } catch { /* It ended already. */ }
  }
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  fs.rmSync(root, { recursive: true, force: true });
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { stopAll(); process.exit(1); });

// --- Set up -----------------------------------------------------------------
for (const dir of ["data", "tls", "proxy", "releases/first", "releases/second", "releases/broken", "releases/mute", "releases/half", "releases/fading", "bin"]) fs.mkdirSync(path.join(root, dir), { recursive: true, mode: 0o700 });
fs.copyFileSync(first, `${root}/releases/first/app`);
fs.copyFileSync(second, `${root}/releases/second/app`);
fs.writeFileSync(`${root}/releases/broken/app`, "#!/bin/sh\nexit 1\n", { mode: 0o700 });
// It takes connections and never answers.
fs.writeFileSync(`${root}/releases/mute/app`, `#!/bin/sh\nexec "${process.execPath}" -e 'require("net").createServer(() => {}).listen(process.argv[1])' "$2"\n`, { mode: 0o700 });
// Its first start works, and each later one fails.
fs.writeFileSync(`${root}/releases/half/app`, `#!/bin/sh\nmkdir "${root}/half" 2>/dev/null || exit 1\nexec "${root}/releases/first/app" "$@"\n`, { mode: 0o700 });
// Its second start ends the worker that started first. Both answer at first.
fs.writeFileSync(`${root}/releases/fading/app`, `#!/bin/sh\nif mkdir "${root}/fading" 2>/dev/null; then echo $$ > "${root}/fading/pid"; else kill -9 "$(cat "${root}/fading/pid")"; fi\nexec "${root}/releases/first/app" "$@"\n`, { mode: 0o700 });
// `find` reads the links. It fails once, at the call that `bad-read` counts.
fs.writeFileSync(`${root}/bin/find`, `#!/bin/sh\nif [ -f "${root}/bad-read" ]; then\n  n=$(cat "${root}/bad-read")\n  if [ "$n" = 1 ]; then rm "${root}/bad-read"; exit 1; fi\n  echo $((n - 1)) > "${root}/bad-read"\nfi\nexec /usr/bin/find "$@"\n`, { mode: 0o700 });
// `mv` that fails for the link of one worker while the file `bad-slot` names it.
fs.writeFileSync(`${root}/bin/mv`, `#!/bin/sh\nfor last; do :; done\n[ -f "${root}/bad-slot" ] && [ "$last" = "${root}/run/$(cat "${root}/bad-slot").sock" ] && rm "${root}/bad-slot" && exit 1\nexec /bin/mv "$@"\n`, { mode: 0o700 });
fs.writeFileSync(`${root}/origin`, origin);
execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "2",
  "-subj", `/CN=${HOST}`, "-addext", `subjectAltName=DNS:${HOST}`, "-keyout", `${root}/tls/key.pem`, "-out", `${root}/tls/cert.pem`], { stdio: "ignore" });
const ca = fs.readFileSync(`${root}/tls/cert.pem`);
fs.writeFileSync(`${root}/proxy/nginx.conf`, fs.readFileSync(`${here}/nginx.conf`, "utf8")
  .replaceAll("@ROOT@", root).replaceAll("@LISTEN@", `127.0.0.1:${port}`).replaceAll("@HOST@", HOST));
const keys = Object.fromEntries(execFileSync(`${root}/releases/first/app`, ["create", `${root}/data`], { encoding: "utf8" }).trim().split("\n").map((line) => line.split(" ")));

// --- Clients ------------------------------------------------------------------
// One request on a new connection. `from` is a loopback client address.
function ask(method, target, { cookie, body, type, from, headers = {}, onPart, servername = HOST } = {}) {
  return new Promise((done) => {
    const started = performance.now(), chunks = [];
    let first;
    const end = (error, reply) => done({
      status: reply?.statusCode ?? 0, headers: reply?.headers ?? {}, text: Buffer.concat(chunks).toString(),
      whole: !error && !!reply?.complete, error: error?.code, first, ms: performance.now() - started,
    });
    const req = https.request({
      host: "127.0.0.1", port, servername, ca, method, path: target, localAddress: from, agent: false, timeout: 30000,
      headers: Object.fromEntries(Object.entries({
        Host: authority, ...(cookie && { Cookie: cookie }), ...(method === "POST" && { Origin: origin }),
        ...(body !== undefined && { "Content-Type": type ?? "application/json", "Content-Length": Buffer.byteLength(body) }),
        ...headers.add,
      }).filter(([name]) => !(headers.without ?? []).includes(name))),
    }, (reply) => {
      reply.on("data", (part) => { first ??= performance.now() - started; chunks.push(part); onPart?.(req); });
      reply.on("end", () => end(undefined, reply));
      reply.on("error", (error) => end(error, reply));
    });
    req.on("error", (error) => end(error)).on("timeout", () => req.destroy(new Error("timeout")));
    req.end(body);
  });
}
const form = (target, fields, more) => ask("POST", target, { ...more, type: "application/x-www-form-urlencoded", body: new URLSearchParams(fields).toString() });
const cookieOf = (reply) => (reply.headers["set-cookie"] ?? []).map((line) => line.split(";")[0]).find((pair) => /=.+/.test(pair));
const addTool = (cookie, name, request = randomUUID(), more) => ask("POST", "/api/tools", { cookie, body: JSON.stringify({ request, name }), ...more });
// The proxy limits sign-ins for each address, so use a new address each time.
let visitor = 100;
async function signIn(person, cookie) {
  const reply = await form("/sign-in", { key: keys[person] }, { cookie, from: `127.0.0.${visitor++}` });
  assert.equal(reply.status, 303);
  return reply;
}

// --- Workers and stored state ------------------------------------------------
const run = `${root}/run`;
const workerOf = (slot) => `${run}/${path.dirname(fs.readlinkSync(`${run}/${slot}.sock`))}`;
const pidOf = (slot) => Number(fs.readFileSync(`${workerOf(slot)}/pid`, "utf8"));
const workers = () => fs.readdirSync(run).filter((name) => name.startsWith("w."));
const links = () => [1, 2].map((slot) => path.dirname(fs.readlinkSync(`${run}/${slot}.sock`)));
const lives = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const health = (slot) => new Promise((done) => {
  const req = http.get({ socketPath: `${run}/${slot}.sock`, path: "/health", headers: { Host: authority }, agent: false, timeout: 3000 }, (reply) => {
    let text = ""; reply.on("data", (part) => { text += part; }).on("end", () => done(JSON.parse(text))).on("error", () => done(undefined));
  });
  req.on("error", () => done(undefined)).on("timeout", () => req.destroy());
});
function roll(release, env = {}, { killAfter } = {}) {
  return new Promise((done) => {
    const child = spawn(`${here}/roll.sh`, release ? [root, release] : [root], { env: { ...process.env, PATH: `${root}/bin:${process.env.PATH}`, LOANS_WAIT_MS: WAIT_MS, ...env }, stdio: ["ignore", "ignore", "pipe"] });
    let text = ""; child.stderr.on("data", (part) => { text += part; });
    if (killAfter !== undefined) setTimeout(() => child.kill("SIGKILL"), killAfter);
    child.on("exit", (code, signal) => done({ code: code ?? signal, text }));
  });
}
function rows(sql, ...values) {
  const db = new DatabaseSync(`${root}/data/loans.db`, { timeout: 5000 });
  try { return db.prepare(sql).all(...values); } finally { db.close(); }
}
const count = (table) => rows(`SELECT count(*) AS n FROM ${table}`)[0].n;
async function until(what, test, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await test()) return;
  assert.fail(`no ${what} after ${ms} ms`);
}
async function check(name, body) {
  const started = performance.now();
  await body();
  passed.push(name);
  console.error(`pass ${name} (${Math.round(performance.now() - started)} ms)`);
}

// Readers and writers during a change of the workers. A writer repeats the
// same request while the answer is "busy" or the connection fails. It also
// repeats each third one after its answer, as if that answer was lost.
function traffic(keeper, member) {
  let on = true;
  const seen = { pages: 0, writes: 0, repeats: 0, replays: 0, statuses: {} }, saved = [], faults = [];
  const note = (reply) => { const key = reply.status || reply.error; seen.statuses[key] = (seen.statuses[key] ?? 0) + 1; };
  const reader = async () => {
    while (on) {
      const reply = await ask("GET", "/", { cookie: member, from: "127.0.0.3" });
      note(reply);
      if (reply.status === 200 && reply.whole && reply.text.endsWith("</html>")) seen.pages++;
      else if (reply.status !== 503) { faults.push(`page ${reply.status} whole ${reply.whole} ${reply.error}`); on = false; }
    }
  };
  const writer = async (id) => {
    for (let i = 0; on; i++) {
      const name = `tool ${id} ${i} ${randomBytes(4).toString("hex")}`, request = randomUUID();
      let lost = i % 3 === 0 ? undefined : "none";
      for (const end = Date.now() + 15000; ; await sleep(50)) {
        const reply = await addTool(keeper, name, request, { from: "127.0.0.4" });
        note(reply);
        if (reply.status === 201 && lost === undefined) { lost = reply.text; continue; }
        if (reply.status === 201) {
          if (lost !== "none") { seen.replays++; if (reply.text !== lost) faults.push(`replay ${lost} ${reply.text}`); }
          seen.writes++; saved.push({ name, request, id: JSON.parse(reply.text).id }); break;
        }
        if (![0, 503].includes(reply.status) || Date.now() > end) { faults.push(`write ${reply.status} ${reply.text}`); on = false; return; }
        seen.repeats++;
      }
    }
  };
  const all = [reader(), reader(), reader(), reader(), writer(1), writer(2)];
  return {
    done: () => [seen.pages, seen.writes],
    stop: async () => {
      on = false; await Promise.all(all);
      assert.deepEqual(faults, []);
      assert.ok(seen.replays > 0);
      // The workers that stored the first two writes are gone. Ask the new ones.
      for (const { name, request, id } of saved.slice(0, 2)) {
        const reply = await addTool(keeper, name, request);
        assert.deepEqual([reply.status, JSON.parse(reply.text).id], [201, id]);
      }
      // Each answered write is stored once, under the number in its answer.
      for (const { name, id } of saved) assert.deepEqual(rows("SELECT id FROM tools WHERE name=?", name).map((row) => row.id), [id]);
      return seen;
    },
  };
}

try {
  assert.equal((await roll("first")).code, 0);
  proxy = spawn(nginx, ["-p", `${root}/proxy`, "-c", `${root}/proxy/nginx.conf`, "-e", `${root}/proxy/error.log`, "-g", "daemon off;"], { stdio: ["ignore", "ignore", "inherit"] });
  await until("proxy", async () => (await ask("GET", "/sign-in")).status === 200);

  await check("only the proxy listens, with TLS, for the right name", async () => {
    // Accept any certificate here, so that only the proxy can refuse the name.
    const named = (servername) => new Promise((done) => {
      const socket = tls.connect({ host: "127.0.0.1", port, servername, rejectUnauthorized: false }, () => { socket.destroy(); done("connected"); }).on("error", (error) => done(error.code));
    });
    assert.deepEqual([await named(HOST), await named("other.test")], ["connected", "ERR_SSL_TLSV1_UNRECOGNIZED_NAME"]);
    const other = await ask("GET", "/sign-in", { headers: { add: { Host: `other.test:${port}` } } });
    assert.deepEqual([other.status, other.headers["cache-control"]], [421, "private, no-store"]);
    assert.equal((await ask("GET", "/health")).status, 404);
    const plain = await new Promise((done) => http.get({ host: "127.0.0.1", port, headers: { Host: authority } }, (reply) => { reply.resume(); done(reply.statusCode); }));
    assert.equal(plain, 400);
    for (const slot of [1, 2]) {
      const sockets = fs.readdirSync(`/proc/${pidOf(slot)}/fd`).map((fd) => { try { return fs.readlinkSync(`/proc/${pidOf(slot)}/fd/${fd}`); } catch { return ""; } })
        .map((link) => /^socket:\[(\d+)\]$/.exec(link)?.[1]).filter(Boolean);
      const tcp = ["tcp", "tcp6"].flatMap((kind) => fs.readFileSync(`/proc/net/${kind}`, "utf8").split("\n").slice(1).map((line) => line.trim().split(/\s+/)[9]));
      assert.deepEqual(sockets.filter((inode) => tcp.includes(inode)), []);
    }
    assert.equal(fs.statSync(run).mode & 0o777, 0o700);
  });

  const keeper = cookieOf(await signIn("mara")), ines = cookieOf(await signIn("ines")), tobin = cookieOf(await signIn("tobin"));

  await check("each operation checks who asks", async () => {
    const before = [count("tools"), count("loans")];
    const nobody = await ask("GET", "/");
    assert.deepEqual([nobody.status, nobody.headers.location], [303, "/sign-in"]);
    assert.equal((await ask("GET", "/api/loans")).status, 401);
    assert.equal((await addTool(undefined, "axe")).status, 401);
    assert.equal((await form("/sign-in", { key: randomBytes(32).toString("hex") })).status, 401);
    assert.equal((await addTool(ines, "axe")).status, 403);
    assert.equal((await form("/loans", { request: randomUUID(), tool: "axe" }, { cookie: keeper })).status, 403);
    for (const headers of [...["https://other.test", `http://${authority}`, "null"].map((Origin) => ({ add: { Origin } })), { without: ["Origin"] }]) {
      assert.equal((await addTool(keeper, "axe", randomUUID(), { headers })).status, 403);
      assert.equal((await form("/loans", { request: randomUUID(), tool: "axe" }, { cookie: ines, headers })).status, 403);
    }
    // HEAD follows the same rules and opens no stream.
    assert.deepEqual([await ask("HEAD", "/"), await ask("HEAD", "/", { cookie: ines })].map((reply) => [reply.status, reply.text]), [[303, ""], [200, ""]]);
    assert.deepEqual([(await health(1)).streams, (await health(2)).streams], [0, 0]);
    assert.deepEqual([count("tools"), count("loans")], before);
  });

  await check("a session ends on both workers, and a role applies at once", async () => {
    const reply = await signIn("tobin");
    assert.match(reply.headers["set-cookie"].join(), /^__Host-redweft=[0-9a-f]{64}; .*Secure/);
    assert.match(reply.headers["set-cookie"].join(), /HttpOnly/);
    const old = cookieOf(reply), fresh = cookieOf(await signIn("tobin", old));
    for (let i = 0; i < 4; i++) assert.equal((await ask("GET", "/api/loans", { cookie: old })).status, 401);
    for (let i = 0; i < 4; i++) assert.equal((await ask("GET", "/api/loans", { cookie: fresh })).status, 200);
    rows("UPDATE people SET role='keeper' WHERE name='tobin' RETURNING name");
    for (let i = 0; i < 2; i++) assert.equal((await addTool(fresh, `plane ${i}`)).status, 201);
    rows("UPDATE people SET role='member' WHERE name='tobin' RETURNING name");
    for (let i = 0; i < 2; i++) assert.equal((await addTool(fresh, `saw ${i}`)).status, 403);
    assert.equal((await form("/sign-out", { confirm: "yes" }, { cookie: fresh })).status, 303);
    for (let i = 0; i < 4; i++) assert.equal((await ask("GET", "/api/loans", { cookie: fresh })).status, 401);
  });

  await check("a repeated request changes the store once", async () => {
    const request = randomUUID();
    const replies = [];
    for (let i = 0; i < 4; i++) replies.push(await addTool(keeper, "drill", request));
    assert.deepEqual(replies.map((reply) => reply.status), [201, 201, 201, 201]);
    assert.equal(new Set(replies.map((reply) => reply.text)).size, 1);
    assert.equal(rows("SELECT * FROM tools WHERE name='drill'").length, 1);
    assert.equal((await addTool(keeper, "other drill", request)).status, 409);
    const borrow = randomUUID();
    const both = await Promise.all([1, 2, 3, 4].map(() => form("/loans", { request: borrow, tool: "drill" }, { cookie: ines })));
    assert.deepEqual(both.map((reply) => reply.status), [303, 303, 303, 303]);
    assert.equal(rows("SELECT * FROM loans").length, 1);
    assert.equal((await form("/loans", { request: randomUUID(), tool: "drill" }, { cookie: tobin })).status, 409);
    for (const [body, status] of [["{", 422], ["{}", 422], ['{"request":"short","name":"x"}', 400]]) assert.equal((await ask("POST", "/api/tools", { cookie: keeper, body })).status, status);
    assert.equal((await addTool(keeper, "x".repeat(4000))).status, 413);
    assert.equal(rows("SELECT * FROM tools WHERE name LIKE 'x%'").length, 0);
    assert.equal((await addTool(keeper, "lathe")).status, 201);
    assert.equal((await form("/loans", { request: randomUUID(), tool: "lathe" }, { cookie: tobin })).status, 303);
  });

  await check("a fault of the store is not a conflict, and a request name ends after a day", async () => {
    const write = (sql) => { const db = new DatabaseSync(`${root}/data/loans.db`, { timeout: 5000 }); try { db.exec(sql); } finally { db.close(); } };
    write("CREATE TRIGGER fault BEFORE INSERT ON tools BEGIN SELECT RAISE(ABORT, 'fault'); END");
    const request = randomUUID();
    assert.equal((await addTool(keeper, "anvil", request)).status, 503);
    assert.equal(rows("SELECT * FROM tools WHERE name='anvil'").length, 0);
    write("DROP TRIGGER fault");
    assert.equal((await addTool(keeper, "anvil", request)).status, 201);
    assert.equal((await addTool(keeper, "anvil")).status, 409); // A real conflict.
    write(`UPDATE requests SET at_ms=at_ms-86400001 WHERE request='${request}'`);
    assert.equal((await addTool(keeper, "anvil", request)).status, 409); // No saved result, so the name is taken.
    const split = randomUUID();
    assert.equal((await form("/loans", { request: split, tool: "anvil", note: "" }, { cookie: ines })).status, 303);
    assert.equal((await form("/loans", { request: split, tool: "anvil\n", note: "" }, { cookie: ines })).status, 409);
  });

  await check("a page streams through the proxy", async () => {
    const page = await ask("GET", "/", { cookie: ines });
    assert.equal(page.status, 200);
    assert.ok(page.whole && page.text.includes("On loan to ines") && page.text.endsWith("</html>"));
    assert.ok(page.first < WAIT_MS * 0.75 && page.ms >= WAIT_MS * 0.9, `${page.first} ${page.ms}`);
  });

  await check("no client gets the private page of another", async () => {
    const people = [["ines", ines, "drill", "lathe"], ["tobin", tobin, "lathe", "drill"]];
    const pages = [];
    for (let round = 0; round < 5; round++) pages.push(...await Promise.all(people.flatMap(([name, cookie, own, other], i) => Array.from({ length: 12 }, async (_, n) => {
      const reply = n % 2 ? await ask("GET", "/", { cookie, from: `127.0.0.${10 + i}` }) : await ask("GET", "/api/loans", { cookie, from: `127.0.0.${10 + i}` });
      assert.equal(reply.status, 200);
      assert.ok(reply.text.includes(name) && reply.text.includes(own) && !reply.text.includes(other));
      assert.equal(reply.headers["cache-control"], "private, no-store");
      return reply;
    }))));
    numbers.private_replies = pages.length;
    for (const reply of [await ask("GET", "/"), await ask("GET", "/api/loans"), await ask("GET", "/missing", { cookie: ines }), await ask("GET", "/sign-in"),
      await ask("GET", "/health"), await addTool(keeper, "x".repeat(4000))]) {
      assert.equal(reply.headers["cache-control"], "private, no-store"); // Workers and proxy, once each.
    }
  });

  const streams = async () => (await health(1)).streams + (await health(2)).streams;
  const stopped = () => (fs.readFileSync(`${root}/worker.log`, "utf8").match(/^stopped \w+ stream$/gm) ?? []).length;
  await check("a worker stops each page whose reader leaves", async () => {
    const before = stopped(), start = performance.now();
    await Promise.all(Array.from({ length: 12 }, () => ask("GET", "/", { cookie: ines, onPart: (req) => req.destroy() })));
    await until("12 stopped pages", () => stopped() === before + 12);
    numbers.cancelled_ms = Math.round(performance.now() - start);
    assert.ok(numbers.cancelled_ms < WAIT_MS * 0.8); // Before any of them could end by itself.
    assert.equal(await streams(), 0);
  });

  await check("slow clients wait at the proxy", async () => {
    const slow = Array.from({ length: 60 }, (_, i) => new Promise((done) => {
      const started = performance.now();
      const socket = tls.connect({ host: "127.0.0.1", port, servername: HOST, ca, localAddress: `127.0.0.${20 + (i % 4)}` }, () => {
        // Half never end their headers. Half never end their body.
        socket.write(i % 2 ? `GET / HTTP/1.1\r\nHost: ${authority}\r\n` : `POST /api/tools HTTP/1.1\r\nHost: ${authority}\r\nOrigin: ${origin}\r\nContent-Type: application/json\r\nContent-Length: 200\r\n\r\n{`);
      });
      // A byte each second does not extend the time for the headers.
      const drip = setInterval(() => { if (i % 2) socket.write("X"); }, 1000);
      socket.on("data", () => {}).on("error", () => {}).on("close", () => { clearInterval(drip); done(performance.now() - started); });
    }));
    await sleep(500);
    const times = [];
    for (let i = 0; i < 20; i++) {
      const reply = await ask("GET", "/api/loans", { cookie: ines });
      assert.equal(reply.status, 200);
      times.push(reply.ms);
    }
    numbers.request_ms_with_60_slow_clients = Math.round(times.sort((a, b) => a - b)[10]);
    assert.ok(Math.max(...times) < 1000);
    const longest = Math.max(...await Promise.all(slow));
    numbers.slow_client_closed_after_ms = Math.round(longest);
    assert.ok(longest < 12000);
  });

  await check("too much work gets a clear refusal, and the service recovers", async () => {
    const pages = await Promise.all(Array.from({ length: 200 }, (_, i) => ask("GET", "/", { cookie: ines, from: `127.0.0.${30 + (i % 10)}` })));
    const by = (status) => pages.filter((reply) => reply.status === status);
    numbers.overload = { ok: by(200).length, busy: by(503).length };
    assert.equal(by(200).length + by(503).length, 200, JSON.stringify(pages.map((reply) => reply.status || reply.error)));
    assert.ok(by(200).length >= 40 && by(503).length > 0);
    assert.ok(pages.every((reply) => reply.headers["cache-control"] === "private, no-store"));
    assert.ok(by(200).every((reply) => reply.whole) && by(503).every((reply) => reply.headers["retry-after"] === "1"));
    const greedy = await Promise.all(Array.from({ length: 60 }, () => ask("GET", "/", { cookie: ines, from: "127.0.0.50" })));
    const limited = greedy.filter((reply) => reply.status === 429);
    assert.ok(limited.length > 0 && limited.every((reply) => reply.headers["cache-control"] === "private, no-store"));
    const guesses = await Promise.all(Array.from({ length: 30 }, () => form("/sign-in", { key: "0".repeat(64) }, { from: "127.0.0.51" })));
    numbers.guesses = { refused: guesses.filter((reply) => reply.status === 401).length, limited: guesses.filter((reply) => reply.status === 429).length };
    assert.ok(numbers.guesses.limited >= 20 && numbers.guesses.refused + numbers.guesses.limited === 30);
    await until("free worker", async () => await streams() === 0);
    assert.equal((await ask("GET", "/", { cookie: ines })).status, 200);
  });

  const same = async (body) => {
    const before = [pidOf(1), pidOf(2)];
    await body();
    assert.deepEqual([pidOf(1), pidOf(2)], before);
    assert.equal(fs.readFileSync(`${root}/release`, "utf8").trim(), "first");
    assert.ok(!fs.existsSync(`${root}/target`));
    assert.equal(workers().length, 2);
    assert.equal((await ask("GET", "/", { cookie: ines })).status, 200);
  };
  const releases = async () => [(await health(1))?.release, (await health(2))?.release];
  await check("a release that cannot work does not replace the other", async () => {
    for (const release of ["broken", "second", "mute"]) await same(async () => { // `second` needs a new column.
      const start = performance.now();
      assert.equal((await roll(release)).code, 1);
      assert.ok(performance.now() - start < 14000, `${release} took too long`);
    });
  });

  await check("a deployment that fails half way goes back", async () => {
    assert.equal((await roll("half")).code, 1); // Worker 1 runs it, worker 2 cannot.
    assert.ok(fs.existsSync(`${root}/half`));
    assert.deepEqual(await releases(), ["first", "first"]);
    for (const slot of ["1", "2"]) { // The link of this worker cannot move.
      fs.rmSync(`${root}/half`, { recursive: true, force: true });
      fs.cpSync(`${root}/releases/first`, `${root}/releases/again`, { recursive: true });
      fs.writeFileSync(`${root}/bad-slot`, slot);
      const before = pidOf(slot);
      const reply = await roll("again");
      assert.equal(reply.code, 1, reply.text);
      assert.ok(!fs.existsSync(`${root}/bad-slot`)); // The fault did happen.
      assert.equal(pidOf(slot), before); // Its worker never stopped.
      assert.deepEqual(await releases(), ["first", "first"]);
      assert.ok([1, 2].every((slot) => lives(pidOf(slot))) && workers().length === 2);
    }
    assert.equal((await roll("fading")).code, 1); // Worker 1 ends while worker 2 starts.
    assert.ok(fs.existsSync(`${root}/fading`));
    assert.deepEqual(await releases(), ["first", "first"]);
    assert.equal(fs.readFileSync(`${root}/release`, "utf8").trim(), "first");
    // Each read of a link fails once. No worker in use may stop.
    let reads = 0;
    for (let target = "again"; ; target = target === "again" ? "first" : "again") {
      fs.writeFileSync(`${root}/bad-read`, `${reads + 1}`);
      const reply = await roll(target);
      if (fs.existsSync(`${root}/bad-read`)) { assert.equal(reply.code, 0); break; } // There are no more reads.
      reads++;
      assert.equal(reply.code, 1, reply.text);
      assert.ok([1, 2].every((slot) => lives(pidOf(slot))), `read ${reads}`);
      assert.equal((await roll(target)).code, 0);
      assert.equal(workers().length, 2);
    }
    fs.rmSync(`${root}/bad-read`);
    numbers.failed_link_reads = reads;
    assert.ok(reads >= 8);
    assert.equal((await roll("first")).code, 0);
    // Killed after the script saved its target. The target never works.
    await until("killed run", async () => (await roll("mute", {}, { killAfter: 1500 })).code === "SIGKILL");
    assert.equal(fs.readFileSync(`${root}/target`, "utf8").trim(), "mute");
    await same(() => until("recovery", async () => (await roll()).code === 1, 30000));
    assert.equal((await roll()).code, 0);
  });

  await check("an old process ID is never signalled", async () => {
    const other = spawn("sleep", ["60"]);
    process.kill(pidOf(1), "SIGKILL");
    await until("end of worker 1", () => !lives(pidOf(1)));
    fs.writeFileSync(`${workerOf(1)}/pid`, `${other.pid}\n`);
    assert.equal((await roll()).code, 0);
    assert.ok(lives(other.pid) && lives(pidOf(1)));
    // Also if the worker with that wrong number still runs, and for --stop.
    const pid = pidOf(2);
    fs.writeFileSync(`${workerOf(2)}/pid`, `${other.pid}\n`);
    const stop = roll("--stop");
    await sleep(1000);
    assert.ok(lives(other.pid) && lives(pid));
    process.kill(pid, "SIGTERM");
    assert.equal((await stop).code, 0);
    assert.ok(lives(other.pid) && workers().length === 0);
    other.kill();
    // From here the folder of the workers is a link to another place.
    fs.renameSync(run, `${root}/elsewhere`);
    fs.symlinkSync("elsewhere", run);
    assert.equal((await roll()).code, 0);
    const now = [pidOf(1), pidOf(2)];
    assert.equal((await roll()).code, 0);
    assert.deepEqual([pidOf(1), pidOf(2)], now);
  });

  const note = { request: randomUUID(), tool: "plane 1", note: "sharpen first" };
  await check("a replacement under load keeps each answered write", async () => {
    execFileSync(`${root}/releases/second/app`, ["migrate", `${root}/data`]);
    const load = traffic(keeper, ines);
    await until("traffic", () => load.done().every((n) => n > 3));
    const before = load.done();
    assert.equal((await roll("second")).code, 0);
    numbers.during_replacement = load.done().map((n, i) => n - before[i]);
    assert.ok(numbers.during_replacement.every((n) => n > 0));
    await sleep(700);
    numbers.replacement = await load.stop();
    assert.deepEqual(await releases(), ["second", "second"]);
    assert.equal(workers().length, 2);
    assert.equal((await addTool(keeper, "router")).status, 201);
    assert.equal((await form("/loans", { request: randomUUID(), tool: "router", note: "for the shed door" }, { cookie: ines })).status, 303);
    assert.match((await ask("GET", "/", { cookie: ines })).text, /name="note"/);
  });

  await check("a rollback under load keeps the writes of the newer release", async () => {
    const load = traffic(keeper, ines);
    await until("traffic", () => load.done().every((n) => n > 3));
    const before = load.done();
    assert.equal((await roll("first")).code, 0);
    numbers.during_rollback = load.done().map((n, i) => n - before[i]);
    assert.ok(numbers.during_rollback.every((n) => n > 0));
    await sleep(700);
    numbers.rollback = await load.stop();
    assert.deepEqual(await releases(), ["first", "first"]);
    assert.equal(rows("SELECT note FROM loans JOIN tools ON tools.id=loans.tool WHERE name='router'")[0].note, "for the shed door");
    assert.match((await ask("GET", "/", { cookie: ines })).text, /router/);
    assert.equal((await form("/loans", { request: randomUUID(), tool: "plane 0" }, { cookie: tobin })).status, 303);
    // A page of the newer release is still open. Its note may not get lost.
    assert.equal((await form("/loans", note, { cookie: tobin })).status, 409);
    assert.equal(rows("SELECT * FROM loans JOIN tools ON tools.id=loans.tool WHERE name='plane 1'").length, 0);
  });

  await check("a deployment that is killed at any step can run again", async () => {
    const load = traffic(keeper, ines);
    let target = "second", interrupted = 0, left = 0;
    for (const killAfter of [20, 60, 120, 200, 300, 400, 550, 700, 900, 1200]) {
      if ((await roll(target, {}, { killAfter })).code === "SIGKILL") interrupted++;
      if (workers().length > 2) left++;
      await until("second run", async () => (await roll(target)).code === 0, 20000); // The first tries can find the old lock.
      assert.deepEqual(await releases(), [target, target]);
      assert.equal(workers().length, 2);
      target = target === "second" ? "first" : "second";
    }
    numbers.interrupted = { ...await load.stop(), runs_killed: interrupted, workers_left_behind: left };
    assert.ok(interrupted >= 6 && left > 0);
    // The form from before the rollback works once the newer release is back.
    assert.equal((await roll("second")).code, 0);
    for (let i = 0; i < 2; i++) assert.equal((await form("/loans", note, { cookie: tobin })).status, 303);
    assert.deepEqual(rows("SELECT note FROM loans JOIN tools ON tools.id=loans.tool WHERE name='plane 1'").map((row) => row.note), ["sharpen first"]);
    assert.equal((await roll("first")).code, 0);
    assert.equal((await form("/loans", note, { cookie: tobin })).status, 303); // A saved result, also here.
  });

  await check("a worker that dies inside a change leaves nothing half done", async () => {
    const before = count("tools");
    for (const slot of [1, 2]) process.kill(pidOf(slot), "SIGKILL");
    await until("end of the workers", () => !lives(pidOf(1)) && !lives(pidOf(2)));
    const down = await ask("GET", "/", { cookie: ines });
    assert.deepEqual([down.status, down.headers["retry-after"]], [503, "1"]);
    assert.equal((await roll(undefined, { LOANS_HOLD_MS: 1500 })).code, 0); // Also the recovery after a crash.
    process.kill(pidOf(2), "SIGKILL");
    await until("end of worker 2", () => !lives(pidOf(2)));
    const request = randomUUID(), reply = addTool(keeper, "chisel", request);
    // The change has the write lock and has written its first row to the store.
    await until("open change", () => {
      const db = new DatabaseSync(`${root}/data/loans.db`, { timeout: 0 });
      try { db.exec("BEGIN IMMEDIATE"); db.exec("ROLLBACK"); return false; } catch { return true; } finally { db.close(); }
    });
    const page = ask("GET", "/sign-in", { from: "127.0.0.5" }); // It waits behind the change.
    await sleep(200);
    process.kill(pidOf(1), "SIGKILL");
    assert.deepEqual([(await reply).status, (await page).status], [503, 503]);
    assert.equal((await roll()).code, 0);
    assert.equal(count("tools"), before);
    assert.equal(rows("SELECT * FROM requests WHERE request=?", request).length, 0);
    for (let i = 0; i < 2; i++) assert.equal((await addTool(keeper, "chisel", request)).status, 201);
    assert.equal(rows("SELECT * FROM tools WHERE name='chisel'").length, 1);
    assert.equal(rows("PRAGMA integrity_check")[0].integrity_check, "ok");
  });

  await check("a reader can see that a page broke off", async () => {
    const page = ask("GET", "/", { cookie: ines });
    await sleep(WAIT_MS / 2);
    for (const slot of [1, 2]) process.kill(pidOf(slot), "SIGKILL");
    const reply = await page;
    assert.ok(reply.status === 200 && !reply.whole && !reply.text.includes("On loan to"));
    assert.equal((await roll()).code, 0);
    assert.equal((await ask("GET", "/", { cookie: ines })).status, 200);
  });

  await check("the logs join up and hold no private data", async () => {
    await ask("GET", "/api/loans?q=marker-in-query", { cookie: ines });
    await sleep(200);
    const access = fs.readFileSync(`${root}/proxy/access.log`, "utf8"), worker = fs.readFileSync(`${root}/worker.log`, "utf8");
    const errors = fs.readFileSync(`${root}/proxy/error.log`, "utf8");
    for (const secret of [...Object.values(keys), ...[keeper, ines, tobin].map((cookie) => cookie.split("=")[1]), "drill", "chisel", "shed door", "sharpen"]) assert.ok(!(access + worker + errors).includes(secret));
    // Only the error log has queries and addresses of clients. The runbook says so.
    assert.ok(!(access + worker).includes("marker-in-query") && !(access + worker).includes("127.0.0."));
    const ids = new Map([...worker.matchAll(/^sent \S+ ([0-9a-f]{32}) route \d+ status (\d+)$/gm)].map((line) => [line[1], line[2]]));
    const answered = access.trim().split("\n").map((line) => /^\S+ (\S+) .* (\d+) upstream (?:.*, )?(\d+) \S+$/.exec(line)).filter((line) => line && line[3] !== "502");
    for (const [line, id, , status] of answered) assert.equal(ids.get(id), status, line);
    assert.ok(answered.length > 500 && answered.some((line) => line[3] === "403") && answered.some((line) => line[3] === "409"));
    numbers.joined_log_lines = answered.length;
  });
  console.log(JSON.stringify({ passed, numbers }, null, 2));
} catch (error) {
  console.error(error);
  console.error(`last lines of worker.log\n${fs.readFileSync(`${root}/worker.log`, "utf8").split("\n").slice(-15).join("\n")}`);
  process.exitCode = 1;
} finally {
  stopAll();
  // After a failure some test clients can still wait for an answer.
  process.exit(process.exitCode ?? 0);
}
