// Transações sem data de vencimento contam pelo mês em que estão (o "período" do mês).
import { supabase } from './supabase.js'

// meses do usuário: id do período → 'AAAA-MM-01'; recent = ids dos últimos 12 meses, deste e de todos os futuros
export async function loadPeriodDates(userId) {
  const { data } = await supabase.from('monthly_periods').select('id, year, month').eq('user_id', userId)
  const d = new Date(), now = d.getFullYear() * 12 + d.getMonth() + 1
  const byId = new Map((data || []).map(p => [String(p.id), `${p.year}-${String(p.month).padStart(2, '0')}-01`]))
  const recent = (data || []).filter(p => { const i = p.year * 12 + p.month; return i >= now - 12 }).map(p => p.id)
  return { byId, recent }
}
// data para ordenar e calcular: o vencimento; sem ele, a data do pagamento; sem as duas, o mês da transação
export const txDate = (t, byId) => t.transaction_date || t.paid_at || byId.get(String(t.period_id)) || null
// data do vencimento para custos e previsões: vencimento; sem ele, o mês em que está (a data do pagamento só por último)
export const txDueDate = (t, byId) => t.transaction_date || byId.get(String(t.period_id)) || t.paid_at || null
// texto das datas: "vence 10/04 · pago 12/04", ou o mês quando não há nenhuma
const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const dmy = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`
export function txDatesLabel(t, byId) {
  const parts = []
  if (t.transaction_date) parts.push(`vence ${dmy(t.transaction_date)}`)
  if (t.paid_at) parts.push(`pago ${dmy(t.paid_at)}`)
  if (!parts.length) { const m = byId.get(String(t.period_id)); if (m) parts.push(`${MES[+m.slice(5, 7) - 1]}/${m.slice(0, 4)} (sem data)`) }
  return parts.join(' · ')
}

// busca todas as linhas (o Supabase devolve no máximo 1000 por consulta)
export async function fetchAll(build) {
  const out = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999)
    if (error || !data) break
    out.push(...data)
    if (data.length < 1000) break
  }
  return out
}
