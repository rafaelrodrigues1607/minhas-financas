// Avisos de orçamento para o push diário: categoria que passou de 80% ou de 100% do limite no mês (cada aviso uma vez só)
const ym = (y, m) => y * 12 + m

function effectiveLimits(rows, y, m) {
  const out = new Map(), byCat = new Map()
  for (const r of rows) { const k = String(r.category_id); if (!byCat.has(k)) byCat.set(k, []); byCat.get(k).push(r) }
  for (const [k, list] of byCat) {
    const only = list.find(r => r.only_month && r.year === y && r.month === m)
    const base = list.filter(r => !r.only_month && ym(r.year, r.month) <= ym(y, m)).sort((a, b) => ym(b.year, b.month) - ym(a.year, a.month))[0]
    const pick = only || base
    if (pick && Number(pick.amount) > 0) out.set(k, Number(pick.amount))
  }
  return out
}

// Gasto por categoria: a linha do cartão com fatura importada é trocada pelas compras (cada uma na sua categoria)
function spend(txs, items) {
  const out = new Map(), used = new Set()
  const add = (cat, v) => { const k = cat == null ? 'none' : String(cat); out.set(k, (out.get(k) || 0) + Number(v || 0)) }
  for (const tx of txs) {
    if (tx.type !== 'expense') continue
    const its = tx.card_id ? items.filter(i => String(i.card_id) === String(tx.card_id)) : []
    if (its.length) { if (!used.has(String(tx.card_id))) { used.add(String(tx.card_id)); its.forEach(i => add(i.category_id ?? tx.category_id, i.amount)) } }
    else add(tx.category_id, tx.amount_actual)
  }
  return out
}

// warnPct: percentual do primeiro aviso (padrão 80); o segundo é ao passar de 100%
export async function budgetAlertsFor(supabase, userId, todayIso, warnPct = 80) {
  const [y, m] = todayIso.split('-').map(Number)
  const { data: rows, error } = await supabase.from('category_budgets').select('category_id, year, month, amount, only_month').eq('user_id', userId)
  if (error || !rows?.length) return []
  const limits = effectiveLimits(rows, y, m)
  if (!limits.size) return []
  const { data: period } = await supabase.from('monthly_periods').select('id').eq('user_id', userId).eq('year', y).eq('month', m).maybeSingle()
  const [{ data: txs }, { data: items }, { data: cats }] = await Promise.all([
    period ? supabase.from('transactions').select('type, amount_actual, category_id, card_id').eq('user_id', userId).eq('period_id', period.id) : Promise.resolve({ data: [] }),
    supabase.from('card_invoice_items').select('card_id, amount, category_id').eq('user_id', userId).eq('projected', false).eq('due_year', y).eq('due_month', m),
    supabase.from('categories').select('id, name').eq('user_id', userId),
  ])
  const sp = spend(txs || [], items || [])
  const brl = v => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v)
  const warn = Math.min(99, Math.max(1, Number(warnPct) || 80)) / 100
  const out = []
  for (const [id, limit] of limits) {
    const spent = sp.get(id) || 0, ratio = spent / limit
    const level = ratio > 1 ? 100 : ratio >= warn ? 80 : 0
    if (!level) continue
    const name = (cats || []).find(c => String(c.id) === id)?.name || 'Categoria'
    const pct = `${Math.round(ratio * 100)}%`
    // a mesma categoria, mês e nível só gera um aviso (a central de notificações também não repete pelo tag)
    out.push({ kind: 'budget', tag: `budget-${id}-${level}-${y}-${m}`, target: { tab: 'budget', params: { year: y, month: m, categoryId: id } },
      vars: { categoria: name, gasto: brl(spent), limite: brl(limit), percentual: pct, situacao: level === 100 ? 'estourou' : `chegou a ${pct}` } })
  }
  return out
}
