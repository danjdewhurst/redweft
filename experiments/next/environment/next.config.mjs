export default phase => {
  // These constraints belong to the application. next start can run
  // without the build settings.
  if (phase === 'phase-production-build') {
    if (!process.env.PRESS_EDITION) throw Error('PRESS_EDITION is missing');
    if (!['Ebb', 'Flood'].includes(process.env.PRESS_EDITION)) throw Error('PRESS_EDITION must be Ebb or Flood');
    if (!/^[1-9]$/.test(process.env.NEXT_PUBLIC_INK_COUNT || '3')) throw Error('NEXT_PUBLIC_INK_COUNT must be 1 through 9');
  }
  return { productionBrowserSourceMaps: true, cacheComponents: false, experimental: { cpus: 2 } };
};
