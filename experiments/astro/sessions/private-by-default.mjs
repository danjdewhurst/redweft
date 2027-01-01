// An optional outer policy for a Node host. Put it around the whole request
// handler. The adapter can answer before your middleware runs, and a failed
// session save can replace the reply after it. Both lose your cache header.
//
// A shared cache can keep a reply only if the application says "public" on a
// successful GET or HEAD without a cookie. Every other reply gets
// "private, no-store".
export function privateByDefault(handler) {
  return (req, res, ...rest) => {
    const writeHead = res.writeHead;
    // Node also calls this method for a reply that sets no headers itself.
    res.writeHead = function (status, ...args) {
      const headers = args.pop();
      if (Array.isArray(headers)) throw new TypeError('Pass headers as an object');
      if (headers && typeof headers === 'object') {
        for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
      } else if (headers !== undefined) args.push(headers);
      const asked = String(res.getHeader('Cache-Control') ?? '').toLowerCase().split(',').map(part => part.trim());
      const shared = ['GET', 'HEAD'].includes(req.method) && status < 400 && !res.hasHeader('Set-Cookie') &&
        asked.includes('public') && !asked.includes('private') && !asked.includes('no-store');
      if (!shared) {
        // A CDN can prefer one of these to Cache-Control.
        for (const name of res.getHeaderNames()) {
          if (/(^|-)cdn-cache-control$|^surrogate-control$|^expires$/.test(name)) res.removeHeader(name);
        }
        res.setHeader('Cache-Control', 'private, no-store');
      }
      return writeHead.call(this, status, ...args);
    };
    return handler(req, res, ...rest);
  };
}
