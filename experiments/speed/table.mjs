// Print the medians, with the lowest and the highest round, of one results file.
import { readFileSync } from 'node:fs';

const labels = { next: 'Next.js 16.5.3', baseline: 'Astro 7.3.3', upgrade: 'Astro 7.5.5', redweft: 'Redweft' };
const kinds = { static: 'Built page', page: 'Page for one request', json: 'JSON for one request' };
const number = value => value.toLocaleString('en-GB');
function spread(rows, field, scale = 1, places = 2) {
  const list = rows.map(row => row[field] / scale).sort((a, b) => a - b), middle = list.length / 2;
  const median = list.length % 2 ? list[Math.floor(middle)] : (list[middle - 1] + list[middle]) / 2;
  const show = value => scale === 1 ? number(Math.round(value)) : value.toFixed(places);
  return `${show(median)} (${show(list[0])}–${show(list.at(-1))})`;
}

export function table({ builds, loads, bytes }) {
  const text = ['| Clean build | Seconds |', '| --- | ---: |'];
  for (const [side, label] of Object.entries(labels)) {
    const rows = builds.filter(row => row.side === side);
    text.push(`| ${label} | ${spread(rows, 'build', 1000)} |`);
    if (rows[0].compile) for (const step of ['compile', 'pages']) text.push(`| ${label}, ${step === 'compile' ? 'compiler only' : 'pages only'} | ${spread(rows, step, 1000)} |`);
  }
  for (const [kind, title] of Object.entries(kinds)) {
    text.push('', `| ${title} | Bytes | Median ms, 1 connection | p99 ms, 1 connection | Replies/s, 32 connections | p99 ms, 32 connections | Server CPU µs/reply | Client CPU % |`, '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const [side, label] of Object.entries(labels)) {
      const [one, many] = [1, 32].map(count => loads.filter(row => row.side === side && row.kind === kind && row.connections === count));
      text.push(`| ${label} | ${number(bytes[side][kind])} | ${spread(one, 'p50', 1000)} | ${spread(one, 'p99', 1000)} | ${spread(many, 'perSecond')} | ${spread(many, 'p99', 1000)} | ${spread(many, 'serverMicros')} | ${spread(many, 'client')} |`);
    }
  }
  return text.join('\n');
}

if (import.meta.main) console.log(table(JSON.parse(readFileSync(process.argv[2], 'utf8'))));
