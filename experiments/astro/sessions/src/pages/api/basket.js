import { read } from '../../basket.js';
export const prerender = false;

export async function GET(context) {
  try {
    return Response.json(await read(context));
  } catch (error) {
    return new Response(null, { status: error.status });
  }
}
