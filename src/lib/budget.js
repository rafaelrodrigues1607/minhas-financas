// Orçamento por categoria: limites mensais, quanto já foi gasto e a situação de cada categoria
import { supabase } from './supabase.js'
import { getPeriodId } from './cards.js'
import { expenseLines } from './overview.js'

const ym = (y, m) => y * 12 + m
const r2 = v => Math.round(Number(v || 0) * 100) / 100
export const isMissing = e => !!e && ['42P01', 'PGRST205', 'PGRST204', '42703'].includes(e.code)

export async function loadBudgets(userId) {
  const { data, error } = await supabase.from('category_budgets').select('*').eq('user_id', userId)
  if (error) return { ready: !isMissing(error), rows: [] }
  return { ready: true, rows: data || [] }
}

// Limite que vale em (y, m) para cada categoria: o "só este mês" ganha; senão o mais recente até esse mês
export function effectiveLimits(rows, y, m) {
  const out = new Map()
  const byCat = new Map()
  for (const r of rows) { const k = String(r.category_id); if (!byCat.has(k)) byCat.set(k, []); byCat.get(k).push(r) }
  for (const [k, list] of byCat) {
    const only = list.find(r => r.only_month && r.year === y && r.month === m)
    const base = list.filter(r => !r.only_month && ym(r.year, r.month) <= ym(y, m)).sort((a, b) => ym(b.year, b.month) - ym(a.year, a.month))[0]
    const pick = only || base
    if (pick && Number(pick.amount) > 0) out.set(k, { amount: Number(pick.amount), onlyMonth: !!only, from: pick })
  }
  return out
}

export async function saveLimit(userId, categoryId, y, m, amount, onlyMonth) {
  const { error } = await supabase.from('category_budgets').upsert({
    user_id: userId, category_id: categoryId, year: y, month: m, amount: r2(amount), only_month: !!onlyMonth, updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id,category_id,year,month,only_month' })
  if (error) throw error
}
// Volta a usar o limite geral naquele mês (apaga o "só este mês")
export async function clearMonthOverride(userId, categoryId, y, m) {
  await supabase.from('category_budgets').delete().eq('user_id', userId).eq('category_id', categoryId).eq('year', y).eq('month', m).eq('only_month', true)
}

// Gasto por categoria no mês (compras do cartão entram pela categoria de cada compra da fatura importada)
export async function spendByCategory(userId, y, m) {
  const pid = await getPeriodId(userId, y, m)
  const [{ data: txs }, { data: items }] = await Promise.all([
    pid ? supabase.from('transactions').select('id, type, description, amount_actual, category_id, card_id').eq('user_id', userId).eq('period_id', pid) : Promise.resolve({ data: [] }),
    supabase.from('card_invoice_items').select('card_id, description, amount, category_id').eq('user_id', userId).eq('projected', false).eq('due_year', y).eq('due_month', m),
  ])
  return spendFromLines(expenseLines(txs || [], items || []))
}
export function spendFromLines(lines) {
  const out = new Map()
  for (const l of lines) { const k = l.category_id == null ? 'none' : String(l.category_id); out.set(k, r2((out.get(k) || 0) + l.amount)) }
  return out
}

// Sugestão de limite: média dos últimos 3 meses com gasto, arredondada para cima em R$ 10
export async function suggestLimits(userId, y, m) {
  const months = [1, 2, 3].map(k => { const i = ym(y, m) - k - 1; return [Math.floor(i / 12), (i % 12) + 1] })
  const spends = await Promise.all(months.map(([yy, mm]) => spendByCategory(userId, yy, mm)))
  const acc = new Map()
  for (const s of spends) for (const [k, v] of s) { if (v > 0) { const a = acc.get(k) || []; a.push(v); acc.set(k, a) } }
  const out = new Map()
  for (const [k, list] of acc) out.set(k, Math.ceil(list.reduce((a, v) => a + v, 0) / list.length / 10) * 10)
  return out
}

// Situação de uma categoria: 'ok' até 80%, 'warn' de 80% a 100%, 'over' acima
export function budgetLevel(spent, limit) {
  if (!limit) return null
  const p = spent / limit
  return p > 1 ? 'over' : p >= 0.8 ? 'warn' : 'ok'
}
