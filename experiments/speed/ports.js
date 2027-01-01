// Both references read the same file as the Blood port, once for each process.
import { readFileSync } from 'node:fs';

export const ports = JSON.parse(readFileSync('tides.json', 'utf8'));
const byId = new Map(ports.map(port => [port.id, port]));
export const find = id => byId.get(id);

// The day comes from the query on every request.
export function forecast(id, day) {
  const port = find(id);
  const number = typeof day === 'string' && /^[1-9]\d?$/.test(day) ? Number(day) : 0;
  if (!port || number < 1 || number > 28) return;
  return { port, day: number, tides: port.tides.filter(tide => tide.day === number) };
}
