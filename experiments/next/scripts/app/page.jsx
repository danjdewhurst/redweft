import { Station } from './station';

export default function North() {
  return <Station id="north" number="01" title="North Point"
    description="A white tower above a shelf of dark rock. Two gold flashes mark the mouth of the inlet."
    href="/south/" next="South Pier" />;
}
