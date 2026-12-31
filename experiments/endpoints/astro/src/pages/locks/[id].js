import { reading } from '../../../lock.mjs';

export function GET({ request, params }) { return reading(request, params.id); }
export const POST = GET;
