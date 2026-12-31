// In the export use one image per public slug. No request-time image ID.
export { default, size } from './card';
export { generateStaticParams } from './layout';
export const dynamic = 'force-static';
export const alt = 'A coastal print from Sun studies';
