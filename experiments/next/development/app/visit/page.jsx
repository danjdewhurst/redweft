import Frame from '../Frame';
import hours from './hours.json';

export default function Page() {
  return <Frame title="Visit"><p>Open on {hours.days}</p></Frame>;
}
