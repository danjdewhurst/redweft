import { reading } from '../../../lock.mjs';

export async function GET(request, { params }) { return reading(request, (await params).id); }
export const POST = GET;
