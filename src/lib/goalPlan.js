// Números para planejar as metas: renda e gastos essenciais médios dos últimos 3 meses fechados
// e as metas de distribuição da renda (Objetivos, Aposentadoria).
import { supabase } from './supabase.js'
import { groupBreakdown, groupLines, incomeOf, targetsOf } from './incomeGroups.js'

const r2 = v => Math.round(v * 100) / 100
export async function loadGoalPlan(userId) {
  const d = new Date()
  const months = [1, 2, 3].map(k => { const t = new Date(d.getFullYear(), d.getMonth() - k, 1); return { y: t.getFullYear(), m: t.getMonth() + 1 } })
  const [{ data: profile }, { data: cats }, { data: periods }] = await Promise.all([
    supabase.from('user_profiles').select('*').eq('id', userId).maybeSingle(),
    supabase.from('categories').select('*').eq('user_id', userId),
    supabase.from('monthly_periods').select('id, year, month').eq('user_id', userId),
  ])
  const per = months.map(({ y, m }) => ({ y, m, p: (periods || []).find(p => p.year === y && p.month === m) })).filter(x => x.p)
  const [{ data: txs }, { data: items }] = per.length ? await Promise.all([
    supabase.from('transactions').select('*').eq('user_id', userId).in('period_id', per.map(x => x.p.id)),
    supabase.from('card_invoice_items').select('card_id, description, amount, category_id, due_year, due_month').eq('user_id', userId).eq('projected', false).gte('due_year', months[2].y).lte('due_year', months[0].y),
  ]) : [{ data: [] }, { data: [] }]
  const targets = targetsOf(profile)
  const stats = per.map(({ y, m, p }) => {
    const t = (txs || []).filter(x => x.period_id === p.id), it = (items || []).filter(i => i.due_year === y && i.due_month === m)
    const income = incomeOf(t)
    const ess = groupBreakdown(groupLines(t, it), cats || [], income, targets).find(g => g.id === 'essencial')?.amount || 0
    return { income, ess }
  }).filter(s => s.income > 0 || s.ess > 0)
  const avg = k => stats.length ? r2(stats.reduce((a, s) => a + s[k], 0) / stats.length) : 0
  const base = Number(profile?.monthly_income_base) || 0
  return { incomeAvg: base > 0 ? base : avg('income'), incomeFromProfile: base > 0, essentialAvg: avg('ess'), monthsUsed: stats.length, targets }
}
