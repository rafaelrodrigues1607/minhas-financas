// Despesa adiantada: fica no mês em que entra no saldo (period_id) e mantém a data de vencimento (transaction_date) num mês posterior.
import { supabase } from './supabase.js'

export const ymIdx = (y, m) => y * 12 + m
export const dateIdx = d => d ? ymIdx(+d.slice(0, 4), +d.slice(5, 7)) : null
export const ymKey = (y, m) => `${y}-${String(m).padStart(2, '0')}`
export const parseYm = k => ({ year: +k.slice(0, 4), month: +k.slice(5, 7) })
export const shiftYm = (y, m, n) => { const i = ymIdx(y, m) - 1 + n; return { year: Math.floor(i / 12), month: (i % 12) + 1 } }

// tx está no mês (y, m) mas vence depois: foi adiantada
export const isAdvanced = (tx, y, m) => !!tx?.transaction_date && dateIdx(tx.transaction_date) > ymIdx(y, m)

// Mês "de verdade" do lançamento (o do vencimento, se adiantado); usado por recorrentes e faturas
export const occurrenceOf = (tx, y, m) => isAdvanced(tx, y, m)
  ? { year: +tx.transaction_date.slice(0, 4), month: +tx.transaction_date.slice(5, 7) }
  : { year: y, month: m }

export function monthRange(y, m) {
  return [`${ymKey(y, m)}-01`, `${ymKey(y, m)}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`]
}

// Lançamentos que vencem em (y, m) mas foram adiantados para um mês anterior
export async function advancedInto(userId, y, m, periodId, periods) {
  const [from, to] = monthRange(y, m)
  let q = supabase.from('transactions').select('*').eq('user_id', userId).gte('transaction_date', from).lte('transaction_date', to)
  if (periodId) q = q.neq('period_id', periodId)
  const { data } = await q
  const byId = new Map((periods || []).map(p => [String(p.id), p]))
  return (data || []).map(t => ({ t, p: byId.get(String(t.period_id)) }))
    .filter(x => x.p && ymIdx(x.p.year, x.p.month) < ymIdx(y, m))
    .map(x => ({ ...x.t, from_year: x.p.year, from_month: x.p.month }))
}
