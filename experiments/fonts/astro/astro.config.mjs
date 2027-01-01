import { defineConfig, fontProviders } from 'astro/config';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const fixture = {
  name: 'tide-fixture',
  resolveFont({ familyName, weights, styles, subsets }) {
    const data = JSON.parse(readFileSync('assets/inter.json', 'utf8'));
    if (familyName !== data.family || weights[0] !== data.min + ' ' + data.max || styles[0] !== 'normal') {
      throw new Error('No matching fixture face');
    }
    return { fonts: subsets.map(subset => {
      const { first, last } = data.subsets.find(item => item.name === subset);
      return {
        weight: weights[0], style: styles[0], meta: { subset },
        src: [{ url: resolve('assets', subset + '.woff2') }],
        unicodeRange: ['U+' + first.toString(16) + '-' + last.toString(16)],
      };
    }) };
  },
};

export default defineConfig({
  fonts: [
    { provider: fixture, name: 'Inter', cssVariable: '--station', weights: ['100 900'],
      styles: ['normal'], subsets: ['latin', 'latin-ext'] },
    { provider: fontProviders.local(), name: 'Tide Dial', cssVariable: '--dial',
      fallbacks: ['monospace'], optimizedFallbacks: false, options: { variants: [
        { src: ['./assets/dial.woff2'], weight: 400, style: 'normal' },
        { src: ['./assets/dial-italic.woff2'], weight: 700, style: 'italic' },
      ] },
    },
  ],
});
