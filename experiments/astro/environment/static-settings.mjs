// An optional Vite plugin for the build. It stops a static page or a browser
// script that imports astro:env/server. Such a page needs every server setting
// during the build, and a build that has them all hides the mistake.
const places = { prerender: 'a static page', client: 'a browser script' };
const server = 'astro:env/server';

function names(tree) {
  const found = [];
  const visit = node => {
    if (!node || typeof node !== 'object') return;
    if (node.source?.value === server) {
      const fields = (node.specifiers ?? []).map(item => (item.imported ?? item.local)?.name);
      found.push(...(fields.length ? fields : ['every setting']));
    }
    for (const value of Object.values(node)) Array.isArray(value) ? value.forEach(visit) : visit(value);
  };
  visit(tree);
  return found;
}

export function staticSettings() {
  return {
    name: 'static-settings', apply: 'build', enforce: 'post',
    transform(code, id) {
      const place = places[this.environment.name];
      if (!place || !code.includes(server)) return;
      const fields = names(this.parse(code));
      if (!fields.length) return;
      const file = id.split('?')[0].replace(this.environment.config.root + '/', '');
      this.error(`${file} imports ${fields.join(', ')} from ${server} in ${place}. Read a build setting another way, or move the import to a route that runs on request.`);
    },
  };
}
