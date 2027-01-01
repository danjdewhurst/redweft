// The synthetic data, and the text that each page must show.
const starts = ['Alder', 'Birch', 'Cedar', 'Drift', 'Ember', 'Fallow', 'Gull', 'Heron', 'Iron', 'Juniper', 'Kelp', 'Linden', 'Marl', 'North', 'Otter', 'Pebble', 'Quill', 'Rook', 'Salt', 'Tern'];
const ends = ['bay', 'beach', 'cove', 'creek', 'fleet', 'ford', 'haven', 'head', 'holm', 'mouth', 'ness', 'point', 'quay', 'sand', 'wick'];
const areas = ['East coast', 'South coast', 'West coast', 'North isles'];
const two = number => String(number).padStart(2, '0');

export const ports = starts.flatMap((start, i) => ends.map((end, j) => {
  const seed = i * ends.length + j, tides = [];
  // A tide each 6 hours and 12 minutes, for 28 days with 4 tides each.
  for (let n = 0; n < 112; n++) {
    const minute = (seed * 7 + n % 4 * 372) % 1440, high = (n + seed) % 2 === 0;
    tides.push({ day: Math.floor(n / 4) + 1, time: two(Math.floor(minute / 60)) + ':' + two(minute % 60), kind: high ? 'High' : 'Low', height: (high ? 400 : 60) + (seed * 13 + n * 5) % 120 });
  }
  return { id: (start + end).toLowerCase(), name: start + end, area: areas[seed % 4], tides };
}));

// Keep the title and the main element. Remove comments and the space between tags.
export function shown(page) {
  const clean = page.replace(/<!--.*?-->/gs, '');
  const title = clean.match(/<title>(.*?)<\/title>/s)?.[1], main = clean.match(/<main>(.*?)<\/main>/s)?.[1];
  return title + ' | ' + main?.replace(/>\s+/g, '>').replace(/\s+</g, '<').trim();
}

export function wanted(port, day) {
  if (!port) return `Tide tables | <h1>Tide tables</h1><ul>${ports.map(({ id, name }) => `<li><a href="/ports/${id}/">${name}</a></li>`).join('')}</ul>`;
  const rows = port.tides.filter(tide => !day || tide.day === day)
    .map(tide => `<tr><td>Day ${tide.day}</td><td>${tide.time}</td><td>${tide.kind}</td><td>${tide.height} cm</td></tr>`);
  return `${port.name} | <h1>${port.name}</h1><p>${port.area}</p><table><tbody>${rows.join('')}</tbody></table>`;
}
