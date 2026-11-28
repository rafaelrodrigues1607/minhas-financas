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

export async function budgetAlertsFor(supabase, userId, todayIso) {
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
  const out = []
  for (const [id, limit] of limits) {
    const spent = sp.get(id) || 0, ratio = spent / limit
    const level = ratio > 1 ? 100 : ratio >= 0.8 ? 80 : 0
    if (!level) continue
    // grava o aviso; se já existia (mesma categoria, mês e nível), não manda de novo
    const { error: dup } = await supabase.from('budget_alerts_sent').insert({ user_id: userId, category_id: id, year: y, month: m, level })
    if (dup) continue
    const name = (cats || []).find(c => String(c.id) === id)?.name || 'Categoria'
    out.push({ title: level === 100 ? `🧮 Orçamento de ${name} estourou` : `🧮 ${name} chegou a ${Math.round(ratio * 100)}% do orçamento`,
      body: `${brl(spent)} de ${brl(limit)} neste mês`, tag: `budget-${id}-${level}-${y}-${m}`, url: '/' })
  }
  return out
}
