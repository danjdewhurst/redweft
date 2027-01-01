// An optional Vite plugin for the build. It stops a static page or a browser
// script that imports astro:env/server. Such a page needs every server setting
// during the build, and a build that has them all hides the mistake.
const places = { prerender: 'a static page', client: 'a browser script' };
const server = 'astro:env/server';

const text = node => node?.type === 'TemplateLiteral' && !node.expressions.length ? node.quasis[0].value.cooked : node?.value;
const name = node => node.name ?? node.value;
const dynamic = node => (node?.type === 'AwaitExpression' ? node.argument : node)?.type === 'ImportExpression';

// List the source of each import and the names that it takes. No names means
// that the code can read every setting.
function imports(tree) {
  const found = [];
  const visit = (node, names) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'VariableDeclarator' && node.id.type === 'ObjectPattern' && dynamic(node.init)) {
      const keys = node.id.properties;
      if (keys.every(item => item.type === 'Property' && !item.computed)) names = keys.map(item => name(item.key));
    }
    if (typeof text(node.source) === 'string') {
      const list = node.specifiers ?? [];
      const whole = list.some(item => item.type === 'ImportNamespaceSpecifier');
      const fields = node.type === 'ImportExpression' ? names : whole ? [] : list.map(item => name(item.imported ?? item.local));
      found.push({ source: text(node.source), fields: fields ?? [] });
    }
    const inherited = node.type === 'VariableDeclarator' || node.type === 'AwaitExpression' ? names : undefined;
    for (const value of Object.values(node)) for (const child of [value].flat()) visit(child, inherited);
  };
  visit(tree);
  return found;
}

export function staticSettings() {
  return {
    name: 'static-settings', apply: 'build', enforce: 'post',
    async transform(code, id) {
      const place = places[this.environment.name];
      if (!place || !/\bimport\b|\bexport\b/.test(code)) return;
      const names = new Set();
      for (const { source, fields } of imports(this.parse(code))) {
        // An alias can hide the name, so ask where the import goes.
        if (source !== server && (await this.resolve(source, id))?.id !== '\0' + server) continue;
        for (const field of fields.length ? fields : ['all settings']) names.add(field);
      }
      if (!names.size) return;
      const file = id.split('?')[0].replace(this.environment.config.root + '/', '');
      const list = names.has('all settings') ? 'all settings' : [...names].join(', ');
      this.error(`${file} imports ${list} from ${server} in ${place}. Read a build setting another way, or move the import to a route that runs on request.`);
    },
  };
}
