import { house } from '../../../house.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.setHeader('Allow', 'GET').status(405).json({ error: 'method' });
  const name = (await house('api')).ferns[req.query.fern];
  name ? res.json({ id: req.query.fern, name }) : res.status(404).json({ error: 'fern' });
}
