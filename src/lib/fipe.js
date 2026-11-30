// Consulta da tabela FIPE pelo servidor do app (/api/config?fipe=…)
import { supabase, API_BASE } from './supabase.js'

export const FIPE_KINDS = [['cars', 'Carro'], ['motorcycles', 'Moto'], ['trucks', 'Caminhão']]

export async function fipeApi(what, params = {}) {
  const { data: { session } } = await supabase.auth.getSession()
  const q = new URLSearchParams({ fipe: what, ...Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== '')) })
  const r = await fetch(`${API_BASE}/api/config?${q}`, { headers: { Authorization: `Bearer ${session?.access_token}` } })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(body.error || 'Não consegui consultar a FIPE agora.')
  return body
}
// "novembro de 2026" → "nov/2026"
export const fipeRefShort = ref => { const m = String(ref || '').match(/^(\p{L}{3})\p{L}*\s+de\s+(\d{4})/u); return m ? `${m[1].toLowerCase()}/${m[2]}` : (ref || '') }
// preço atual do veículo ligado ao bem
export const fipePriceOf = a => fipeApi('price', { type: a.fipe_type, brand: a.fipe_brand, model: a.fipe_model, year: a.fipe_year, code: a.fipe_code })
