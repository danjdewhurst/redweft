import { readFileSync } from 'node:fs';

export const GET = () => new Response(readFileSync('visit.css'), { headers: { 'Content-Type': 'text/css' } });
