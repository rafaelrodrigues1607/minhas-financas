// Busca os dados das pendências (uma rodada de consultas). Recebe o cliente do Supabase: serve ao app e ao servidor.
const pad = n => String(n).padStart(2, '0')
const missing = e => !!e && ['42P01', 'PGRST205', 'PGRST204', '42703'].includes(e.code)

async function all(build) {
  const out = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999)
    if (error) return { data: out, error }
    out.push(...(data || []))
    if (!data || data.length < 1000) return { data: out, error: null }
  }
}

export async function loadPendingData(supabase, userId, today) {
  const [ty, tm] = today.split('-').map(Number)
  const back = (k) => { const i = ty * 12 + tm - 1 - k; return { y: Math.floor(i / 12), m: (i % 12) + 1 } }
  const from6 = back(6), from12 = back(12)
  const { data: periods } = await supabase.from('monthly_periods').select('id, year, month').eq('user_id', userId)
  // transações dos últimos 6 meses e do próximo (atrasadas, sem categoria, sem comprovante)
  const pids = (periods || []).filter(p => p.year * 12 + p.month >= from6.y * 12 + from6.m && p.year * 12 + p.month <= ty * 12 + tm + 1).map(p => p.id)
  const [tx, att, cards, items, budgets, cats, goals, inv, assets, costs, docs, costTx, costCard, backup] = await Promise.all([
    pids.length ? all(() => supabase.from('transactions').select('*').eq('user_id', userId).in('period_id', pids).order('id')) : Promise.resolve({ data: [] }),
    all(() => supabase.from('transaction_attachments').select('transaction_id').eq('user_id', userId).order('id')),
    supabase.from('credit_cards').select('id, name, due_day').eq('user_id', userId),
    all(() => supabase.from('card_invoice_items').select('id, card_id, description, amount, category_id, purchase_date, installment_total, kind, projected, due_year, due_month').eq('user_id', userId).gte('due_year', back(5).y).order('id')),
    supabase.from('category_budgets').select('*').eq('user_id', userId),
    supabase.from('categories').select('id, name').eq('user_id', userId),
    supabase.from('financial_goals').select('id, title, target_amount, current_amount, status, deadline, created_at').eq('user_id', userId),
    supabase.from('invest_statements').select('end_date, kind').eq('user_id', userId),
    supabase.from('assets').select('*').eq('user_id', userId),
    supabase.from('asset_costs').select('id, asset_id, name, mode').eq('user_id', userId),
    supabase.from('asset_documents').select('asset_id').eq('user_id', userId),
    supabase.from('transactions').select('asset_cost_id, transaction_date, period_id').eq('user_id', userId).not('asset_cost_id', 'is', null),
    supabase.from('card_invoice_items').select('asset_cost_id, due_year, due_month').eq('user_id', userId).not('asset_cost_id', 'is', null),
    supabase.from('backup_settings').select('last_backup_at, last_status').eq('user_id', userId).maybeSingle(),
  ])
  const dismissed = await supabase.from('pending_dismissals').select('key').eq('user_id', userId)
  const minItem = from6.y * 12 + from6.m
  const perYm = new Map((periods || []).map(p => [String(p.id), `${p.year}-${pad(p.month)}-01`]))
  return {
    periods: periods || [],
    transactions: tx.data || [],
    hasPaidAt: (tx.data || []).some(t => 'paid_at' in t),
    attachments: (att.data || []).map(a => a.transaction_id),
    cards: cards.data || [],
    cardItems: (items.data || []).filter(i => i.due_year * 12 + i.due_month >= minItem),
    budgets: budgets.error ? [] : budgets.data || [],
    categories: cats.data || [],
    goals: goals.error ? [] : goals.data || [],
    investStatements: inv.error ? [] : inv.data || [],
    assets: assets.error ? [] : assets.data || [],
    assetCosts: costs.error ? [] : costs.data || [],
    assetDocs: docs.error ? [] : docs.data || [],
    docsReady: !docs.error,
    costLinkDates: [
      ...(costTx.error ? [] : costTx.data || []).map(t => ({ cost_id: t.asset_cost_id, date: t.transaction_date || perYm.get(String(t.period_id)) || null })),
      ...(costCard.error ? [] : costCard.data || []).map(i => ({ cost_id: i.asset_cost_id, date: i.due_year ? `${i.due_year}-${pad(i.due_month)}-01` : null })),
    ],
    backup: backup.error ? null : backup.data,
    backupReady: !missing(backup.error),
    dismissed: dismissed.error ? [] : (dismissed.data || []).map(r => r.key),
    dismissMissing: missing(dismissed.error),
    from12,
  }
}
