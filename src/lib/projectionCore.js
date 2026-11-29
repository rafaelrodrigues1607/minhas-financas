// Saldo futuro: núcleo puro (app e servidor — o resumo do fim do mês no push usa o mesmo cálculo)
import { coversMonth, occurrenceDate } from './recurringCore.js'
import { predictInvoice, loadSubscriptionOverrides } from './subscriptions.js'
import { effectiveLimits } from './budgetCore.js'

const idx = (y, m) => y * 12 + m
export const fromIdx = i => ({ year: Math.floor((i - 1) / 12), month: ((i - 1) % 12) + 1 })
const r2 = v => Math.round(Number(v || 0) * 100) / 100
const dIdx = d => d ? idx(+d.slice(0, 4), +d.slice(5, 7)) : null

export async function loadProjectionData(supabase, userId, startIdx, n) {
  const endIdx = startIdx + n - 1
  const a = fromIdx(startIdx - 3), z = fromIdx(endIdx)
  await loadSubscriptionOverrides(supabase, userId)
  const [{ data: periods }, { data: rules }, { data: cards }, { data: items }, { data: budgets }, { data: cats }] = await Promise.all([
    supabase.from('monthly_periods').select('id, year, month').eq('user_id', userId),
    supabase.from('recurring_rules').select('*').eq('user_id', userId),
    supabase.from('credit_cards').select('*').eq('user_id', userId),
    supabase.from('card_invoice_items').select('id, card_id, description, amount, category_id, purchase_date, installment_number, installment_total, kind, projected, due_year, due_month').eq('user_id', userId).gte('due_year', a.year).lte('due_year', z.year),
    supabase.from('category_budgets').select('category_id, year, month, amount, only_month').eq('user_id', userId),
    supabase.from('categories').select('id, name, icon, type').eq('user_id', userId),
  ])
  // lançamentos de 2 meses antes (podem ter sido adiantados de um mês da projeção) até o fim
  const ps = (periods || []).filter(p => idx(p.year, p.month) >= startIdx - 2 && idx(p.year, p.month) <= endIdx)
  const { data: txs } = ps.length ? await supabase.from('transactions').select('*').eq('user_id', userId).in('period_id', ps.map(p => p.id)) : { data: [] }
  const pIdx = new Map(ps.map(p => [p.id, idx(p.year, p.month)]))
  return { txs: (txs || []).map(t => ({ ...t, _m: pIdx.get(t.period_id) })), rules: rules || [], cards: cards || [], items: items || [], budgets: budgets || [], cats: cats || [] }
}

// Calcula cada mês: lançamentos que já existem + recorrentes ainda não lançados + faturas previstas + (opcional) estimativa do orçamento
export function computeProjection(d, startIdx, n, { variable = false } = {}) {
  const months = []
  // mês "de verdade" de um lançamento: o do vencimento, se foi adiantado
  const occ = t => { const di = dIdx(t.transaction_date); return di && t._m && di > t._m ? di : t._m }
  const itemsAt = (cardId, i) => d.items.filter(it => String(it.card_id) === String(cardId) && idx(it.due_year, it.due_month) === i)
  for (let k = 0; k < n; k++) {
    const i = startIdx + k, { year, month } = fromIdx(i)
    const lines = []   // { label, amount, type, source, category_id }
    const own = d.txs.filter(t => t._m === i)
    for (const t of own) lines.push({ label: t.description, amount: Number(t.amount_actual || 0), type: t.type, category_id: t.category_id, date: t.transaction_date || null, paid: t.status === 'paid', source: t.card_id ? 'fatura' : t.recurring_id ? 'recorrente' : dIdx(t.transaction_date) > i ? 'adiantado' : 'lançado' })
    // recorrentes que vão cair neste mês e ainda não têm lançamento (nem adiantado para um mês anterior)
    for (const r of d.rules) {
      if (!coversMonth(r, year, month)) continue
      if (d.txs.some(t => String(t.recurring_id) === String(r.id) && occ(t) === i)) continue
      lines.push({ label: r.description, amount: Number(r.amount || 0), type: r.type || 'expense', category_id: r.category_id, date: occurrenceDate(r, year, month), source: r.mode === 'count' ? 'parcela' : 'recorrente', virtual: true })
    }
    // faturas dos cartões que ainda não têm a linha neste mês: parcelas previstas + assinaturas
    for (const c of d.cards) {
      const since = c.created_at ? new Date(c.created_at) : null
      if (since && i < idx(since.getFullYear(), since.getMonth() + 1)) continue
      if (d.txs.some(t => String(t.card_id) === String(c.id) && occ(t) === i)) continue
      const pr = predictInvoice(itemsAt(c.id, i), [1, 2, 3].map(b => itemsAt(c.id, i - b).filter(it => !it.projected)))
      if (pr) lines.push({ label: c.name, amount: pr.total, type: 'expense', source: 'fatura', virtual: true, date: c.due_day ? `${year}-${String(month).padStart(2, '0')}-${String(Math.min(c.due_day, new Date(year, month, 0).getDate())).padStart(2, '0')}` : null, detail: `parcelas ${pr.installments.toFixed(2)} + assinaturas ${pr.subs.toFixed(2)}` })
    }
    // gastos variáveis: o que falta para chegar ao limite do orçamento em cada categoria
    if (variable) {
      const limits = effectiveLimits(d.budgets, year, month)
      for (const [catId, l] of limits) {
        const counted = lines.filter(x => x.type === 'expense' && String(x.category_id) === catId).reduce((a, x) => a + x.amount, 0)
          + d.items.filter(it => it.projected && idx(it.due_year, it.due_month) === i && String(it.category_id) === catId).reduce((a, it) => a + Number(it.amount), 0)
        const rest = l.amount - counted
        if (rest > 0.009) { const c = d.cats.find(x => String(x.id) === catId); lines.push({ label: `${c?.name || 'Categoria'} (orçamento)`, amount: r2(rest), type: 'expense', category_id: catId, source: 'orçamento', virtual: true }) }
      }
    }
    const sum = t => r2(lines.filter(x => x.type === t).reduce((a, x) => a + x.amount, 0))
    const income = sum('income'), expense = sum('expense'), investment = sum('investment')
    months.push({ i, year, month, lines, income, expense, investment, leftover: r2(income - expense - investment) })
  }
  let acc = 0
  for (const m of months) { acc = r2(acc + m.leftover); m.acc = acc }
  return months
}
