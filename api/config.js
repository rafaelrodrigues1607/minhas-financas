import { createClient } from '@supabase/supabase-js';
import { FIPE_TYPES, fipeBrands, fipeModels, fipeYears, fipePrice } from './_lib/fipe.js';

// Consulta da tabela FIPE (fica aqui para não ocupar mais uma função: o plano gratuito da Vercel aceita 12)
// GET /api/config?fipe=brands|models|years|price&type=cars&brand=&model=&year=&code=   (precisa estar logado)
async function fipe(req, res) {
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'Faça login novamente.' });
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const { data: { user } } = await supabase.auth.getUser(token);
  if (!user) return res.status(401).json({ error: 'Sessão expirada. Faça login novamente.' });
  const { fipe: what, type = 'cars', brand, model, year, code } = req.query || {};
  if (!FIPE_TYPES.includes(type)) return res.status(400).json({ error: 'Tipo de veículo inválido.' });
  try {
    // listas mudam pouco: cache de 1 dia na borda da Vercel
    if (what !== 'price') res.setHeader('Cache-Control', 'private, max-age=86400');
    if (what === 'brands') return res.json(await fipeBrands(type));
    if (what === 'models') return res.json(await fipeModels(type, brand));
    if (what === 'years') return res.json(await fipeYears(type, brand, model));
    if (what === 'price') return res.json(await fipePrice({ type, brand, model, year, code }));
    return res.status(400).json({ error: 'Consulta inválida.' });
  } catch (e) {
    return res.status(e.status === 429 ? 429 : 502).json({ error: e.status === 429 ? e.message : 'Não consegui consultar a FIPE agora. Tente mais tarde.' });
  }
}

export default function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization'); return res.status(200).end(); }
  if (req.query && req.query.fipe) return fipe(req, res);

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) {
    return res.status(500).json({ error: 'Supabase env vars not configured' });
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ url, key, sentryDsn: process.env.SENTRY_DSN || null, vapidPublicKey: process.env.VAPID_PUBLIC_KEY || '', aiMonthlyLimit: parseInt(process.env.AI_MONTHLY_LIMIT || '30', 10) });
}
