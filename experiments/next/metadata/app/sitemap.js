import { origin, pathFor, prints } from './data';

export default function sitemap() {
  return ['/', '/prints/', ...prints.map(pathFor)].map(path => ({ url: origin + path }));
}
