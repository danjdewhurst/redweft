// A closed loop over plain sockets. Each connection sends its next request after a whole reply.
// Each reply must have status 200 and exactly the bytes that the comparison checked before.
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';

const { port, connections, warm, seconds, targets } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const jobs = targets.map(({ path, body }) => ({
  bytes: Buffer.from(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nAccept: */*\r\n\r\n`),
  body: Buffer.from(body, 'base64'),
}));
const times = [];
let measuring = false, stopped = false, next = 0, wrong = 0;

// Return the body and the end of one whole reply, or nothing if more bytes must come.
function reply(data) {
  const head = data.indexOf('\r\n\r\n');
  if (head < 0) return;
  const text = data.latin1Slice(0, head).toLowerCase();
  const ok = text.startsWith('http/1.1 200');
  const length = text.match(/\r\ncontent-length: *(\d+)/);
  let at = head + 4;
  if (length) {
    const end = at + Number(length[1]);
    return data.length < end ? undefined : { ok, body: data.subarray(at, end), end };
  }
  if (!/\r\ntransfer-encoding: *chunked/.test(text)) throw Error('A reply has no length');
  const parts = [];
  for (;;) {
    const line = data.indexOf('\r\n', at);
    if (line < 0) return;
    const size = parseInt(data.latin1Slice(at, line), 16), start = line + 2;
    if (data.length < start + size + 2) return;
    if (size === 0) return { ok, body: parts.length === 1 ? parts[0] : Buffer.concat(parts), end: start + 2 };
    parts.push(data.subarray(start, start + size));
    at = start + size + 2;
  }
}

// Report whether the headers already show another status or a shorter body.
function short(data, wanted) {
  const head = data.indexOf('\r\n\r\n');
  if (head < 0) return false;
  const text = data.latin1Slice(0, head).toLowerCase(), length = text.match(/\r\ncontent-length: *(\d+)/);
  return !text.startsWith('http/1.1 200') || length && Number(length[1]) !== wanted;
}

function open() {
  return new Promise((done, fail) => {
    const socket = connect(port, '127.0.0.1');
    socket.setNoDelay(true);
    let job, sent, held = [], size = 0;
    const send = () => {
      if (stopped) { socket.end(); return done(); }
      job = jobs[next++ % jobs.length];
      sent = process.hrtime.bigint();
      socket.write(job.bytes);
    };
    socket.on('connect', send);
    socket.on('data', part => {
      held.push(part);
      size += part.length;
      // Do not join the parts again for each packet of a reply that cannot be whole yet.
      if (size < job.body.length) {
        // A short error reply never gets that long. Find it in the first packet.
        if (held.length === 1 && short(part, job.body.length)) fail(Error('The load got a wrong reply'));
        return;
      }
      const data = held.length === 1 ? part : Buffer.concat(held);
      held = [data];
      const found = reply(data);
      if (!found) return;
      if (measuring) times.push(Number(process.hrtime.bigint() - sent) / 1000);
      if (!found.ok || found.end !== data.length || !found.body.equals(job.body)) wrong++;
      held = [];
      size = 0;
      send();
    });
    socket.on('error', fail);
    socket.on('close', () => { if (!stopped) fail(Error('The server closed a connection')); });
  });
}

const pause = time => new Promise(done => setTimeout(done, time * 1000));
const all = Promise.all(Array.from({ length: connections }, open));
all.catch(error => { console.error(error); process.exit(1); });
await pause(warm);
const cpu = process.cpuUsage(), start = process.hrtime.bigint();
process.send?.('start');
measuring = true;
await pause(seconds);
measuring = false;
process.send?.('stop');
const span = Number(process.hrtime.bigint() - start) / 1e9, used = process.cpuUsage(cpu);
stopped = true;
const late = setTimeout(() => { console.error('A reply took more than 10 seconds'); process.exit(1); }, 10_000);
await all;
clearTimeout(late);
times.sort((a, b) => a - b);
const at = share => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * share))]);
console.log(JSON.stringify({
  requests: times.length, wrong, perSecond: Math.round(times.length / span),
  p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1),
  client: Math.round((used.user + used.system) / span / 1e4),
}));
process.disconnect?.();
