const headers = { 'Cache-Control': 'private, no-store' };

export async function GET() {
  try {
    // Import the settings here and not at the top of the file. Then a missing
    // one fails inside this handler, which can still answer.
    const { PRESS_FEED, PRESS_STOCK } = await import('astro:env/server');
    return Response.json({ available: Boolean(PRESS_FEED) && PRESS_STOCK }, { headers });
  } catch (error) {
    // Astro names the setting and its rule. It does not repeat the value.
    console.error(error.message);
    return new Response(null, { status: 503, headers });
  }
}
