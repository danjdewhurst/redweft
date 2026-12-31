import { ActionError } from 'astro:actions';

// Test context only. A cookie never grants permission to read or change a basket.
export async function read({ request, session }, editing = false) {
  const access = request.headers.get('x-test-access');
  if (access !== 'edit' && (editing || access !== 'read')) {
    throw new ActionError({ code: 'FORBIDDEN' });
  }
  if (!session) throw new ActionError({ code: 'SERVICE_UNAVAILABLE' });
  try {
    return await session.get('basket') ?? null;
  } catch {
    throw new ActionError({ code: 'SERVICE_UNAVAILABLE' });
  }
}

export function summary(basket) {
  if (!basket) return 'Your basket is empty';
  const name = basket.loaf ? 'Country pair' : 'Almond pair';
  return name + ' · £' + (basket.total_pence / 100).toFixed(2);
}
