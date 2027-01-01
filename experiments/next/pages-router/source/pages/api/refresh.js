// The key stands in for your own permission check.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.setHeader('Allow', 'POST').status(405).json({ error: 'method' });
  if (req.headers['x-house-key'] !== 'test-key') return res.status(403).json({ error: 'key' });
  await res.revalidate('/walks/pond/');
  res.json({ refreshed: true });
}
