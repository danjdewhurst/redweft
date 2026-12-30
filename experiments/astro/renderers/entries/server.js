import { renderToString } from 'react-dom/server';
import { createSSRApp } from 'vue';
import { renderToString as renderVue } from 'vue/server-renderer';
import { render } from 'svelte/server';
import { prints } from '../views/prints.js';
import { seat } from '../views/seat.js';
import Tag from '../views/Tag.svelte';
import { cards } from '../src/workshops.mjs';

const renderers = {
  react: props => renderToString(prints(props)),
  vue: props => renderVue(createSSRApp({ render: () => seat(props) })),
  svelte: async props => (await render(Tag, { props })).body,
};

export async function workshop() {
  return Promise.all(cards.map(async ({ renderer, only, ...props }) => ({
    renderer, only, props, html: only ? '' : await renderers[renderer](props),
  })));
}
