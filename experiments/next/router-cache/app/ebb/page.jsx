import { readFileSync } from 'node:fs';
import Study from '../study';

export default function Page() {
  return <Study title="Ebb tide" print="ebb" detail={readFileSync('edition.txt', 'utf8')} />;
}
