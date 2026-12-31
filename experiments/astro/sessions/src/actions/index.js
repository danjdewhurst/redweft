import { ActionError, defineAction } from 'astro:actions';
import { read } from '../basket.js';

export const server = {
  change: defineAction({
    accept: 'form',
    async handler(input, context) {
      const current = await read(context, true);
      const change = input.get('change');
      if (change === 'logout') return context.session.destroy();
      if (change === 'rotate' && current) return context.session.regenerate();
      if (change !== 'bread' && change !== 'pastry') {
        throw new ActionError({ code: 'BAD_REQUEST' });
      }
      const loaf = change === 'bread' ? 2 : 0;
      const croissant = 2 - loaf;
      const total_pence = loaf * 475 + croissant * 320 + 295;
      context.session.set('basket', { loaf, croissant, bun: 1, total_pence });
    },
  }),
};
