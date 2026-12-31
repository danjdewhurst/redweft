import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

export const coast = [237, 123, 81, 255];
export const terns = [27, 53, 88, 255];
const inverted = [18, 132, 174, 255];

export function swatch(pixel, expected) {
  assert.ok(expected.every((c, i) => Math.abs(pixel[i] - c) <= 8), 'Expected ' + expected + ', got ' + pixel);
}

// Decode the response independently of the encoders and verify a sky pixel.
export async function decode(bytes, format, width, expected) {
  const photo = sharp(bytes);
  const metadata = await photo.metadata();
  assert.deepEqual([metadata.format, metadata.width, metadata.height], [format, width, width * 5 / 8]);
  const pixel = await photo.extract({
    left: Math.floor(width * .45), top: Math.floor(metadata.height * .04), width: 1, height: 1,
  }).ensureAlpha().raw().toBuffer();
  swatch([...pixel], expected);
}

function endpoint(origin, native) {
  return (url = '/coast.png', w = 320, q = 82) =>
    origin + (native ? '/image?' : '/_next/image?') + new URLSearchParams({ url, w, q });
}

async function request(url, accept = 'image/webp', headers = {}, method = 'GET') {
  // Supplying max-age=0 avoids fetch adding no-cache on conditional requests.
  const reply = await fetch(url, {
    method, headers: { accept, 'cache-control': 'max-age=0', ...headers },
    redirect: 'error', signal: AbortSignal.timeout(20_000),
  });
  const field = name => reply.headers.get(name);
  return {
    status: reply.status, type: field('content-type'), length: field('content-length'),
    vary: field('vary'), control: field('cache-control'), etag: field('etag'),
    cache: field('x-image-cache') ?? field('x-nextjs-cache'), nosniff: field('x-content-type-options'),
    bytes: Buffer.from(await reply.arrayBuffer()),
  };
}

function refused(reply, status, native, code) {
  assert.equal(reply.status, status, code + ' returned ' + reply.status);
  assert.equal(reply.cache, null);
  if (native) {
    assert.equal(reply.type, 'application/json');
    assert.equal(reply.control, 'no-store');
    assert.equal(JSON.parse(reply.bytes).code, code);
  }
}

export async function requests(origin, { native, project, mode, fixture }) {
  const url = endpoint(origin, native);
  const remote = native ? 'https://plates.invalid/terns.png' : fixture.url;
  const control = 'public, max-age=' + (native || mode === 'dev' ? 0 : 3600) + ', must-revalidate';
  async function image(reply, format, width, pixel, cache) {
    assert.equal(reply.status, 200);
    assert.equal(reply.type, 'image/' + format);
    assert.equal(reply.length, String(reply.bytes.length));
    assert.equal(reply.vary, 'Accept');
    assert.equal(reply.control, control);
    assert.ok(reply.etag);
    if (native) {
      assert.equal(reply.nosniff, 'nosniff');
      assert.equal(reply.etag, '"' + createHash('sha256').update(reply.bytes).digest('hex') + '"');
    }
    if (cache) assert.equal(reply.cache, cache);
    await decode(reply.bytes, format, width, pixel);
  }

  const denied = [
    [url('/unregistered.png'), 'image_source'],
    [url(remote.replace('terns.png', 'other.png')), 'image_source'],
    [url(remote + '?other'), 'image_source'],
    [url(remote, 0), 'image_width'], [url(remote, 321), 'image_width'], [url(remote, '320px'), 'image_width'],
    [url(remote, 320, 0), 'image_quality'], [url(remote, 320, 71), 'image_quality'],
    [url(remote, 320, 101), 'image_quality'], [url(remote, 320, '82.0'), 'image_quality'],
    [url(remote) + '&w=640', 'image_query'], [url(remote) + '&q=50', 'image_query'],
    [url(remote) + '&url=/coast.png', 'image_query'], [url(remote).replace('&q=82', ''), 'image_query'],
  ];
  for (const [path, code] of denied) refused(await request(path), 400, native, code);
  assert.deepEqual(fixture.reads, [], 'No remote reads while building or rejecting parameters');

  const blurQuality = await request(url('/coast.png', 320, 70));
  const blur = await request(url('/coast.png', 8, 70));
  if (!native && mode === 'dev') {
    await image(blurQuality, 'webp', 320, coast, 'MISS');
    assert.equal(blur.status, 200);
    assert.equal(blur.type, 'image/svg+xml');
    assert.match(blur.bytes.toString(), /<svg/);
  } else {
    refused(blurQuality, 400, native, 'image_quality');
    refused(blur, 400, native, 'image_quality');
  }

  const first = await request(url());
  await image(first, 'webp', 320, coast, 'MISS');
  const repeat = await request(url());
  await image(repeat, 'webp', 320, coast, 'HIT');
  assert.deepEqual(repeat, firstWithHit(first));
  const head = await request(url(), 'image/webp', {}, 'HEAD');
  assert.deepEqual(head, { ...repeat, bytes: Buffer.alloc(0) });
  const validator = { 'if-none-match': first.etag };
  const conditional = await request(url(), 'image/webp', validator);
  assert.deepEqual([conditional.status, conditional.bytes.length, conditional.type], [304, 0, null]);
  assert.deepEqual([conditional.etag, conditional.vary, conditional.control], [first.etag, 'Accept', control]);

  const fallback = native ? 'jpeg' : 'png';
  const plain = await request(url(), '*/*', validator);
  await image(plain, fallback, 320, coast, 'MISS');
  assert.notEqual(plain.etag, first.etag);
  const excluded = await request(url(), 'image/webp;q=0, image/*');
  assert.deepEqual(excluded, firstWithHit(plain));
  const unsupported = await request(url(), 'image/avif');
  if (native) refused(unsupported, 406, true, 'image_accept');
  else assert.deepEqual(unsupported, firstWithHit(plain));

  const low = url('/coast.png', 320, 50);
  const webp = await request(low);
  await image(webp, 'webp', 320, coast, native ? 'HIT' : 'MISS');
  assert.equal(webp.bytes.equals(first.bytes), native);
  const other = await request(low, '*/*');
  await image(other, fallback, 320, coast, 'MISS');
  if (native) assert.notEqual(other.etag, plain.etag);

  const burst = await Promise.all(Array.from({ length: 8 }, () => request(url(remote))));
  for (const result of burst) {
    await image(result, 'webp', 320, terns);
    assert.ok(['MISS', 'HIT'].includes(result.cache));
    assert.deepEqual(result.bytes, burst[0].bytes);
    assert.equal(result.etag, burst[0].etag);
  }
  const misses = burst.filter(reply => reply.cache === 'MISS').length;
  assert.ok(misses > 0);
  if (native) assert.equal(misses, 1);
  assert.deepEqual(await request(url(remote)), firstWithHit(burst[0]));
  assert.deepEqual(fixture.reads, native ? [] : ['/terns.png']);

  // The native reader checks the provider on a hit. Next.js can serve the
  // previous bytes during its cache lifetime. A new key must see the outage.
  const path = join(project, 'fixtures/terns.png');
  const original = readFileSync(path);
  unlinkSync(path);
  const warm = await request(url(remote));
  if (native) refused(warm, 503, true, 'plate_unavailable');
  else assert.deepEqual(warm, firstWithHit(burst[0]));
  const cold = url(remote, 640, 50);
  refused(await request(cold), 503, native, 'plate_unavailable');
  writeFileSync(path, 'damaged');
  refused(await request(cold), native ? 422 : 400, native, 'image_format');
  writeFileSync(path, original);
  await image(await request(cold), 'webp', 640, terns, 'MISS');
  await image(await request(cold), 'webp', 640, terns, 'HIT');

  // A valid signature with no complete pixel data exercises the encoder's
  // fallback separately from an unrecognisable source.
  const prefix = original.subarray(0, 64);
  writeFileSync(path, prefix);
  const truncated = await request(cold, 'image/png');
  writeFileSync(path, original);
  const repaired = await request(cold, 'image/png');
  if (native) {
    refused(truncated, 422, true, 'image_data');
    await image(repaired, 'png', 640, terns, 'MISS');
  } else {
    assert.deepEqual([truncated.status, truncated.type, truncated.cache], [200, 'image/png', 'MISS']);
    assert.deepEqual(truncated.bytes, prefix);
    await assert.rejects(sharp(truncated.bytes).raw().toBuffer());
    assert.deepEqual(repaired, firstWithHit(truncated));
  }
  const large = await request(url(remote, 1600));
  if (native) refused(large, 400, true, 'image_width');
  else await image(large, 'webp', 640, terns, 'MISS');

  const local = join(project, 'public/coast.png');
  const source = readFileSync(local);
  writeFileSync(local, await sharp(source).negate({ alpha: false }).png().toBuffer());
  const same = await request(url());
  await image(same, 'webp', 320, native ? inverted : coast, native ? 'MISS' : 'HIT');
  assert.equal(same.etag !== first.etag, native);
  const revalidated = await request(url(), 'image/webp', validator);
  if (native) assert.deepEqual(revalidated, firstWithHit(same));
  else assert.deepEqual(revalidated, conditional);
  const revised = await request(url('/coast.png', 640, 50));
  await image(revised, 'webp', 640, inverted, 'MISS');
  writeFileSync(local, source);
  assert.deepEqual(await request(url()), firstWithHit(first));

  return {
    rejected: denied.length, blurQuality: blurQuality.status, blur: blur.status,
    control, head: head.status, conditional: conditional.status,
    fallback, unmatchedAccept: unsupported.status, qualityChangesWebp: !webp.bytes.equals(first.bytes),
    concurrent: { requests: burst.length, misses, hits: burst.length - misses, upstream: native ? null : 1 },
    unavailableWarm: warm.status, recoveredCold: true, oversized: large.status,
    truncated: { status: truncated.status, afterRepair: repaired.cache, decoded: !repaired.bytes.equals(prefix) },
    sourceEdit: same.etag !== first.etag ? 'replaced' : 'cached', oldValidator: revalidated.status,
    unseenWidth: 'replaced',
  };
}

function firstWithHit(first) {
  return { ...first, cache: 'HIT' };
}

export async function restart(origin, native) {
  const reply = await request(endpoint(origin, native)());
  assert.equal(reply.status, 200);
  assert.equal(reply.cache, native ? 'MISS' : 'HIT');
  await decode(reply.bytes, 'webp', 320, coast);
  return reply.cache;
}
