export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.GAUGE_TRACE === 'on') {
    (await import('./collector')).register();
  }
}

export async function onRequestError(error, request, context) {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.GAUGE_TRACE === 'on') {
    (await import('./collector')).failure(error, request, context);
  }
}
