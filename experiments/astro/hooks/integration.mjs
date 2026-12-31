import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

function record(event) {
  appendFileSync('.hours.log', event + '\n');
}

export function hours({ title }) {
  const source = resolve('hours.txt');
  return {
    name: 'opening-hours',
    hooks: {
      'astro:config:setup'({ injectRoute, command }) {
        record('configure ' + command);
        injectRoute({ pattern: '/visit', entrypoint: './visit.astro' });
        injectRoute({ pattern: '/visit.css', entrypoint: './style.js' });
      },
      'astro:routes:resolved'({ routes }) {
        if (routes.some(row => row.pathname?.replace(/\/$/, '') === '/visit')) record('routes');
      },
      'astro:server:setup'({ server }) {
        record('server');
        server.watcher.add(source);
        server.watcher.on('change', file => {
          if (file !== source) return;
          record('refresh');
          server.ws.send({ type: 'full-reload', path: '*' });
        });
      },
      'astro:build:done'({ dir }) {
        const card = { title, path: '/visit/', hours: readFileSync(source, 'utf8').trim() };
        writeFileSync(new URL('visit.json', dir), JSON.stringify(card), { flag: 'wx' });
        record('complete');
      },
    },
  };
}
