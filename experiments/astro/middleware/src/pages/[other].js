// Give the middleware aliases a routable source. A 200 from here means
// the hook did not short-circuit the original operation.
export const GET = () => new Response('Original endpoint');
