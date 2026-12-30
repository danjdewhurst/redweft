// This is a local fixture provider. Only the test harness supplies identity.
// Real applications must resolve an authenticated session on every request.
export function resolve(request: Request, sailing: number, part: 'pass' | 'locker') {
  const token = request.headers.get('x-test-traveller');
  if (sailing !== 8) return { status: 400 };
  if (token !== 'iris' && token !== 'jay' && token !== 'guest') return { status: 403 };
  if (part === 'locker' && token === 'guest') return { status: 403 };
  if (request.headers.get('x-test-outage') === part) return { status: 503 };
  const passenger = token === 'iris' ? 'Iris & Flo' : token === 'jay' ? 'Jay' : 'Day guest';
  const value = part === 'pass' ? passenger : token === 'iris' ? 'Locker 27' : 'Locker 14';
  return { status: 200, value };
}
