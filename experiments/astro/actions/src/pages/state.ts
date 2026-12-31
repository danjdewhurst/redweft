import { studio } from '../store';

export const GET = () => Response.json(studio, { headers: { 'Cache-Control': 'no-store' } });
