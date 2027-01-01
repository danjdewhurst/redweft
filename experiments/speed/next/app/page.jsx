import { ports } from '../ports.js';

export const metadata = { title: 'Tide tables' };

// The plain anchors keep the router from preparing 300 pages.
export default () => <main><h1>Tide tables</h1>
  <ul>{ports.map(port => <li key={port.id}><a href={`/ports/${port.id}/`}>{port.name}</a></li>)}</ul>
</main>;
