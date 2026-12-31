// Inspect the real transport used by both builds. Never parse or manufacture
// wire rows. These assertions follow Next 16.5.3's *decoded* tree.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join } from 'node:path';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);
// An element whose type *or prop* still needs a chunk may itself be lazy.
async function resolve(value) {
  while (value?.$$typeof === Symbol.for('react.lazy')) value = await value._payload;
  return value;
}

async function signature(action, id, bound) {
  // React suspends on the first read of a bound reference.
  try {
    return action.$$IS_SIGNATURE_EQUAL(id, bound);
  } catch (pending) {
    if (!pending.then) throw pending;
    await pending;
    return action.$$IS_SIGNATURE_EQUAL(id, bound);
  }
}

function suspense(element, label) {
  assert.equal(element.type, Symbol.for('react.suspense'));
  assert.equal(element.props.fallback.props.role, 'status');
  assert.equal(element.props.fallback.props.children, label);
  assert.equal(element.props.children.$$typeof, Symbol.for('react.lazy'));
  return element.props.children;
}

export async function survey(outer) {
  const aside = await resolve(outer);
  assert.equal(aside.type, 'aside');
  const [heading, inner] = aside.props.children;
  assert.equal(heading.type, 'h2');
  assert.equal(heading.props.children, 'Morning survey');
  return suspense(inner, 'Reading the gauge…');
}

export async function reading(inner) {
  const result = await resolve(inner);
  assert.equal(result.type, 'p');
  assert.equal(result.props.children, 'Water level · 1.4 m');
}

export function actionIds(fixture) {
  const file = join(fixture.project, '.next/server/server-reference-manifest.json');
  const { node } = JSON.parse(readFileSync(file, 'utf8'));
  return Object.fromEntries(Object.entries(node).map(([id, ref]) => [ref.exportedName, id]));
}

// The client requires global chunk loaders. Use one build at a time in the
// comparison process and keep both live renderers in separate child processes.
export function flightClient(t, fixture) {
  const dist = join(fixture.project, '.next/server');
  const page = '/stations/[slug]/page';
  const entry = join(dist, 'app' + page);
  const context = {};
  runInNewContext(readFileSync(entry + '_client-reference-manifest.js', 'utf8'), context, {
    timeout: 1000, contextCodeGeneration: { strings: false, wasm: false },
  });
  const table = context.__RSC_MANIFEST[page];
  const prefix = '[project]/' + basename(fixture.project) + '/app/stations/';
  const reference = file => table.clientModules[prefix + file].id;
  const actions = actionIds(fixture);

  require('next/dist/server/node-environment-baseline');
  const runtime = require('next/dist/compiled/next-server/app-page-turbo.runtime.prod.js');
  const { React, ReactDOM, ReactServerDOMTurbopackClient } = runtime.vendored['react-ssr'];
  assert.equal(React.version, '19.3.0-canary-89d7b2b4-20261123');
  assert.equal(ReactDOM.version, React.version);
  const { __next_app__: app } = require(entry + '.js');
  const previous = [globalThis.__next_require__, globalThis.__next_chunk_load__];
  globalThis.__next_require__ = app.require;
  globalThis.__next_chunk_load__ = app.loadChunk;
  t.after(() => { [globalThis.__next_require__, globalThis.__next_chunk_load__] = previous; });

  function client(type, file) {
    const expected = table.ssrModuleMapping[reference(file)]['*'];
    assert.equal(typeof type, 'function', file);
    assert.equal(type, app.require(expected.id).default, file);
  }

  async function decode(response, omitEditor = false) {
    const moduleMap = { ...table.ssrModuleMapping };
    if (omitEditor) delete moduleMap[reference('[slug]/editor.tsx')];
    return ReactServerDOMTurbopackClient.createFromReadableStream(response.body, {
      serverConsumerManifest: { moduleMap, moduleLoading: table.moduleLoading, serverModuleMap: null },
    });
  }

  async function checkDetail(payload, row) {
    const root = payload.t.t;
    const layout = root.c.get('children');
    const station = layout.c.get('children');
    const detail = station.c.get('children');
    assert.equal(root.d.r.props.children[1].props['data-server-react'], React.version);
    assert.equal(layout.s, 'stations');
    assert.equal(station.s.n, 'slug');
    assert.equal(station.s.k, row.slug);
    assert.equal(detail.s, '__PAGE__');
    const [, notebook] = await resolve(layout.d.r.props.children[1]);
    client(await resolve(notebook.type), 'notebook.tsx');
    const router = await resolve(station.d.r.props.children[1]);
    client(router.props.error, '[slug]/error.tsx');
    const [title, , editor, , outer] = await resolve(detail.d.r.props.children[0]);
    assert.equal(title.props.children, row.title);
    client(await resolve(editor.type), '[slug]/editor.tsx');
    assert.equal(editor.key, row.slug);
    assert.deepEqual(editor.props.station, row);
    const { submitAction, saveAction } = editor.props;
    assert.equal(await signature(submitAction, actions.submit, 2), true);
    assert.equal(await signature(saveAction, actions.save, 0), true);
    assert.equal(await signature(submitAction, actions.save, 2), false);
    return suspense(outer, 'Opening survey…');
  }

  return { actions, encodeReply: ReactServerDOMTurbopackClient.encodeReply, decode, checkDetail };
}

export function consumer(t, fixture) {
  const { decode, checkDetail } = flightClient(t, fixture);
  return async (response, row, omitEditor = false) => {
    const payload = await decode(response, omitEditor);
    const deployment = response.headers.get('x-nextjs-deployment-id');
    assert.equal(deployment ?? payload.b, fixture.buildId);
    assert.equal(payload.b, fixture.name === 'next' ? fixture.buildId : undefined);
    const requested = new URL(response.url);
    requested.searchParams.delete('_rsc');
    assert.equal(payload.q, requested.search);
    return checkDetail(payload, row);
  };
}
