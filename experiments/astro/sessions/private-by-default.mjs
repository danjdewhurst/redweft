// An optional outer policy for a Node host. Put it around the whole request
// handler. The adapter can answer before your middleware runs, and a failed
// session save can replace the reply after it. Both lose your cache header.
//
// A shared cache can keep a reply only if the application says "public" on a
// successful GET or HEAD without a cookie. Every other reply gets
// "private, no-store".

// A proxy can prefer one of these to Cache-Control.
const OVERRIDES = /-cache-control$|^(surrogate-control|x-accel-expires|edge-control|expires)$/;

export function privateByDefault(handler) {
  return (req, res, ...rest) => {
    const writeHead = res.writeHead;
    // Node also calls this method for a reply that sets no headers itself.
    res.writeHead = function (status, reason, headers) {
      if (typeof reason !== 'string') [reason, headers] = [undefined, reason ?? headers];
      if (Array.isArray(headers)) throw new TypeError('Pass headers as an object');
      // Keep every value of a name that comes twice in different letter cases.
      const fields = Object.groupBy(Object.entries(headers ?? {}), ([name]) => name.toLowerCase());
      for (const same of Object.values(fields)) {
        res.setHeader(same[0][0], same.length > 1 ? same.flatMap(([, value]) => value) : same[0][1]);
      }
      // A quoted value can contain any word, so it never counts as public.
      const policy = String(res.getHeader('Cache-Control') ?? '').toLowerCase();
      const asked = policy.split(',').map(part => part.trim());
      const shared = ['GET', 'HEAD'].includes(req.method) && status >= 200 && status < 400 &&
        !res.hasHeader('Set-Cookie') && asked.includes('public') && !/private|no-store|"/.test(policy);
      if (!shared) {
        for (const name of res.getHeaderNames()) if (OVERRIDES.test(name)) res.removeHeader(name);
        res.setHeader('Cache-Control', 'private, no-store');
      }
      // Pass no headers on, because Node would put them over this policy.
      return reason === undefined ? writeHead.call(this, status) : writeHead.call(this, status, reason);
    };
    return handler(req, res, ...rest);
  };
}
