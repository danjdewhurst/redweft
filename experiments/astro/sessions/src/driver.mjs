import { once } from 'node:events';
import { existsSync, unlinkSync } from 'node:fs';
import fsLite from 'unstorage/drivers/fs-lite';

// Instrument the pinned file driver without recording identifiers or values.
// Hold one real read so that a second request can commit before it returns.
export default function driver() {
  const disk = fsLite({ base: './astro-store' });
  return {
    ...disk,
    async getItem(key) {
      if (existsSync('read-outage')) throw new Error('Synthetic read failure');
      const value = await disk.getItem(key);
      if (existsSync('hold-read')) {
        unlinkSync('hold-read');
        process.send('snapshot');
        await once(process, 'message', { signal: AbortSignal.timeout(10000) });
      }
      return value;
    },
    async removeItem(key) {
      if (existsSync('delete-outage')) throw new Error('Synthetic removal failure');
      await disk.removeItem(key);
    },
    async setItem(key, value) {
      if (existsSync('write-outage')) throw new Error('Synthetic write failure');
      await disk.setItem(key, value);
    },
  };
}
