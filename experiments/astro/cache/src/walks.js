// One synthetic catalogue per adapter process. Count actual handler calls,
// including failed attempts. Hits never enter these handlers.
export const club = {
  title: 'Reed beds', offline: false, hold: null,
  calls: { page: 0, json: 0, waiting: 0 },
};

export async function listing(context, kind, headers) {
  club.calls[kind]++;
  const { cache, url, request, cookies } = context;
  const view = url.searchParams.get('view');
  const life = url.searchParams.get('life');
  if (life) cache.set({ maxAge: Number(life), swr: 0 });
  const reader = request.headers.get('X-Test-Access');
  // "optional" deliberately mixes public and personal reads at one URL.
  // A hit can skip this branch. "mine" has a separate, always-private URL.
  const personal = view === 'mine' || (view === 'optional' && reader);
  if (personal) {
    cache.set(false);
    if (reader !== 'iris' && reader !== 'jay') return new Response('Denied', { status: 403 });
  }
  if (club.offline) {
    cache.set(false);
    return new Response('Unavailable', { status: 503 });
  }

  const title = club.title;
  if (club.hold?.title === title) {
    club.calls.waiting++;
    await club.hold.promise;
    club.calls.waiting--;
  }
  const miles = view === 'cookie' ? cookies.get('units')?.value === 'mi' : request.headers.get('X-Units') === 'mi';
  headers.set('Vary', view === 'cookie' ? 'Cookie' : 'X-Units');
  if (view === 'remember') cookies.set('units', 'mi', { path: '/', sameSite: 'lax' });

  const walks = [
    { time: '09:00', title, distance: miles ? '2 mi' : '3 km' },
    { time: '11:30', title: 'Salt meadow', distance: miles ? '5 mi' : '8 km' },
    { time: '15:00', title: 'Ferry steps', distance: miles ? '1 mi' : '2 km' },
  ];
  if (personal) {
    return { heading: reader === 'iris' ? 'Iris’s walk' : 'Jay’s walk', walks: [walks[reader === 'iris' ? 0 : 1]] };
  }
  if (view === 'short') walks.splice(1, 1);
  if (url.searchParams.get('order') === 'late') walks.reverse();
  return { heading: view === 'short' ? 'Short walks' : 'Estuary walks', walks };
}
