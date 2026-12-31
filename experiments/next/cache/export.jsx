// Keep request APIs and POST out of the export probe. Check the cached
// component itself with a fixed, entirely public set of inputs.
import { PrintCard } from './card';

export default function Page() {
  return <PrintCard room="Gallery" slug="ebb" />;
}
