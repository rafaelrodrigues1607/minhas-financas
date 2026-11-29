export default function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) {
    return res.status(500).json({ error: 'Supabase env vars not configured' });
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ url, key, sentryDsn: process.env.SENTRY_DSN || null, vapidPublicKey: process.env.VAPID_PUBLIC_KEY || '', aiMonthlyLimit: parseInt(process.env.AI_MONTHLY_LIMIT || '30', 10) });
}
