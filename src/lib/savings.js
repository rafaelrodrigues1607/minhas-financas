// "Onde economizar": busca os dados (uma rodada de consultas) e monta a análise de savingsCore.js
import { supabase } from './supabase.js'
import { loadSubscriptionOverrides } from './subscriptions.js'
import { fetchAll } from './txMonths.js'
import { ymKey, shiftYm, monthLines, categoriesAboveAverage, subscriptionsList, antSpending } from './savingsCore.js'

const HIST = 6      // meses de comparação para a média
const ANT = 3       // meses para os gastos formiga

export async function loadSavings(userId, y, m) {
  const keys = Array.from({ length: HIST + 1 }, (_, i) => shiftYm(y, m, i - HIST)).map(x => ymKey(x.y, x.m))   // do mais antigo ao mês escolhido
  const first = shiftYm(y, m, -HIST)
  const [{ data: periods }, items, { data: cats }, { data: rules }, { data: cards }, { data: goals }] = await Promise.all([
    supabase.from('monthly_periods').select('id, year, month').eq('user_id', userId),
    fetchAll(() => supabase.from('card_invoice_items').select('id, card_id, description, amount, category_id, purchase_date, installment_total, kind, due_year, due_month').eq('user_id', userId).eq('projected', false).gte('due_year', first.y).order('id')),
    supabase.from('categories').select('id, name, icon, type').eq('user_id', userId),
    supabase.from('recurring_rules').select('*').eq('user_id', userId),
    supabase.from('credit_cards').select('id, name').eq('user_id', userId),
    supabase.from('financial_goals').select('id, title, target_amount, current_amount, status, deadline').eq('user_id', userId),
    loadSubscriptionOverrides(supabase, userId),
  ])
  const perKey = new Map((periods || []).map(p => [String(p.id), ymKey(p.year, p.month)]))
  const pids = (periods || []).filter(p => keys.includes(ymKey(p.year, p.month))).map(p => p.id)
  const txs = pids.length ? await fetchAll(() => supabase.from('transactions').select('id, type, description, amount_actual, category_id, card_id, period_id, transaction_date').eq('user_id', userId).eq('type', 'expense').in('period_id', pids).order('id')) : []

  const txsByMonth = {}, itemsByMonth = {}, itemsByCardMonth = {}
  for (const t of txs) { const k = perKey.get(String(t.period_id)); if (k) (txsByMonth[k] ||= []).push(t) }
  for (const it of items) {
    const k = ymKey(it.due_year, it.due_month); if (!keys.includes(k)) continue
    if (it.kind === 'credit') continue
    ;(itemsByMonth[k] ||= []).push(it)
    ;((itemsByCardMonth[it.card_id] ||= {})[k] ||= []).push(it)
  }
  const lines = monthLines(txsByMonth, itemsByMonth, keys)
  const target = keys[keys.length - 1], history = keys.slice(0, -1)
  const cardName = id => (cards || []).find(c => String(c.id) === String(id))?.name || ''
  const subs = subscriptionsList(itemsByCardMonth, rules, cardName)
  const subsKeys = new Set(subs.filter(s => s.mkey).map(s => s.mkey))
  const antKeys = keys.slice(-ANT)
  return {
    target, history, antKeys,
    hasHistory: history.some(k => (lines[k] || []).length),
    monthTotal: Math.round((lines[target] || []).reduce((a, l) => a + l.amount, 0) * 100) / 100,
    categories: categoriesAboveAverage(lines, target, history, (cats || []).filter(c => (c.type || 'expense') === 'expense')),
    subscriptions: subs,
    ants: antSpending(lines, antKeys, subsKeys),
    goals: (goals || []).filter(g => g.status !== 'completed' && Number(g.target_amount) > Number(g.current_amount || 0)),
  }
}
