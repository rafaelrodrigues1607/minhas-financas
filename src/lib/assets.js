// Patrimônio → Bens: imóvel, veículo… com valor estimado, financiamento e custos que se repetem.
// Custos: ligados a um lançamento recorrente (condomínio, garagem), anuais (IPVA, IPTU, seguro) ou mensais informados.
import { supabase } from './supabase.js'
import { loadPeriodDates, txDate, txDueDate, txDatesLabel, fetchAll } from './txMonths.js'

export { ASSET_KINDS, MES, nextDueLabel, ruleNext12, ruleNextDate, costAnnual, costNextDue, loanInfo, linksYear } from './assetsCore.js'
import { cardInstDate, cardInstName, cardInstLabel } from './assetsCore.js'
const missing = e => !!e && ['42P01', 'PGRST205', 'PGRST204', '42703'].includes(e.code)
const r2 = v => Math.round(Number(v || 0) * 100) / 100

export async function loadAssets(userId) {
  // tudo de uma vez (uma rodada só): bens, custos, recorrentes, histórico do valor e os lançamentos marcados nos custos
  const [a, c, r, v, lt, lc, per, dueDays, dc] = await Promise.all([
    supabase.from('assets').select('*').eq('user_id', userId).order('created_at'),
    supabase.from('asset_costs').select('*').eq('user_id', userId).order('sort_order'),
    supabase.from('recurring_rules').select('*').eq('user_id', userId),
    supabase.from('asset_values').select('*').eq('user_id', userId).order('value_date'),
    supabase.from('transactions').select('*').eq('user_id', userId).not('asset_cost_id', 'is', null),
    supabase.from('card_invoice_items').select('*').eq('user_id', userId).not('asset_cost_id', 'is', null),
    loadPeriodDates(userId),
    cardDueDays(userId),
    supabase.from('asset_documents').select('*').eq('user_id', userId).order('created_at'),
  ])
  const values = v.error ? [] : v.data || []
  const docs = dc.error ? [] : dc.data || []   // documentos no Google Drive (tabela pode ainda não existir)
  const links = {}
  const add = (cid, l) => { (links[String(cid)] ||= []).push(l) }
  if (!lt.error) for (const t of lt.data || []) add(t.asset_cost_id, { type: 'tx', id: t.id, date: txDueDate(t, per.byId), noDay: !t.transaction_date, dates: txDatesLabel(t, per.byId), amount: Number(t.amount_actual || 0), description: t.description, status: t.status })
  // compras do cartão marcadas: cada parcela é um lançamento (data = vencimento da fatura em que cai)
  if (!lc.error) for (const it of lc.data || []) add(it.asset_cost_id, { type: 'card', single: true, id: it.id, card_id: it.card_id, purchase_key: it.purchase_key, date: cardInstDate(it, dueDays.get(String(it.card_id))), dates: cardInstLabel(it), amount: Number(it.amount || 0), description: cardInstName(it) })
  const linksReady = !lt.error
  if (a.error) return { ready: !missing(a.error), assets: [], rules: [], error: a.error }
  const costs = c.data || []
  return { ready: true, rules: (r.data || []).filter(x => x.active !== false), assets: (a.data || []).map(x => ({ ...x, costs: costs.filter(k => String(k.asset_id) === String(x.id)), values: values.filter(k => String(k.asset_id) === String(x.id)), docs: docs.filter(k => String(k.asset_id) === String(x.id)) })), valuesReady: !v.error, docsReady: !dc.error, links, linksReady }
}

// ── gravação ───────────────────────────────────────────────────────
export async function saveAsset(userId, asset, costs) {
  const row = { name: asset.name.trim(), kind: asset.kind, value: r2(asset.value), value_date: asset.value_date || new Date().toISOString().slice(0, 10),
    loan_rule_id: asset.loan_rule_id || null, loan_balance: asset.loan_balance === '' || asset.loan_balance == null ? null : r2(asset.loan_balance), notes: asset.notes || null }
  // compra e venda (colunas novas: se ainda não existem no banco, salva o resto sem elas)
  const num = v => v === '' || v == null ? null : r2(String(v).replace(',', '.'))
  const deal = { acquired_at: asset.acquired_at || null, acquired_value: num(asset.acquired_value), sold_at: asset.sold_at || null, sold_value: num(asset.sold_value) }
  const status = deal.sold_at ? 'sold' : 'active'
  const missing = e => e && (e.code === '42703' || e.code === 'PGRST204')
  // veículo na tabela FIPE (colunas novas, opcionais)
  const fipe = { fipe_type: asset.fipe_type || null, fipe_brand: asset.fipe_brand || null, fipe_model: asset.fipe_model || null, fipe_year: asset.fipe_year || null,
    fipe_code: asset.fipe_code || null, fipe_label: asset.fipe_label || null, fipe_ref: asset.fipe_ref || null }
  // tenta com tudo; se faltar coluna no banco, tenta sem a FIPE e depois só com o básico
  // imóvel/terreno: área e valor do m² (colunas novas, opcionais)
  const m2 = { area_m2: num(asset.area_m2), price_m2: num(asset.price_m2) }
  const tries = [{ ...row, ...deal, ...fipe, ...m2, status }, { ...row, ...deal, ...fipe, status }, { ...row, ...deal, status }, row]
  let id = asset.id
  for (let i = 0; i < tries.length; i++) {
    const r = id
      ? await supabase.from('assets').update(tries[i]).eq('id', id).eq('user_id', userId)
      : await supabase.from('assets').insert({ user_id: userId, status: 'active', ...tries[i] }).select('id').single()
    if (missing(r.error) && i < tries.length - 1) continue
    if (r.error) throw r.error
    if (!id) id = r.data.id
    break
  }
  // histórico do valor: guarda o valor nesta data (se a tabela ainda não existe, segue sem histórico)
  if (row.value > 0) await supabase.from('asset_values').upsert({ user_id: userId, asset_id: id, value_date: row.value_date, value: row.value, ...(asset.value_note ? { note: asset.value_note } : {}) }, { onConflict: 'asset_id,value_date' })
  const clean = costs.filter(c => String(c.name || '').trim() && (c.mode !== 'rule' || c.recurring_rule_id)).map((c, n) => c.mode === 'tx' ? ({
    id: c.id || null, user_id: userId, asset_id: id, name: c.name.trim(), mode: 'tx', recurring_rule_id: null, amount: 0, due_month: null, due_day: null, installments: 1, sort_order: n,
  }) : ({
    id: c.id || null, user_id: userId, asset_id: id, name: c.name.trim(), mode: c.mode, recurring_rule_id: c.mode === 'rule' ? c.recurring_rule_id : null,
    amount: c.mode === 'rule' ? 0 : r2(String(c.amount).replace(',', '.')), due_month: c.mode === 'annual' ? (+c.due_month || null) : null,
    due_day: +c.due_day || null, installments: c.mode === 'annual' ? Math.max(1, +c.installments || 1) : 1, sort_order: n,
  }))
  const { data: prev } = await supabase.from('asset_costs').select('id').eq('asset_id', id).eq('user_id', userId)
  const keep = new Set(clean.filter(c => c.id).map(c => String(c.id)))
  const gone = (prev || []).map(c => c.id).filter(x => !keep.has(String(x)))
  if (gone.length) await supabase.from('asset_costs').delete().in('id', gone).eq('user_id', userId)
  for (const c of clean.filter(c => c.id)) { const { id: cid, ...rest } = c; const { error } = await supabase.from('asset_costs').update(rest).eq('id', cid).eq('user_id', userId); if (error) throw error }
  const fresh = clean.filter(c => !c.id).map(({ id: _, ...rest }) => rest)
  if (fresh.length) { const { error } = await supabase.from('asset_costs').insert(fresh); if (error) throw error }
  return id
}
export async function deleteAsset(userId, id) {
  await supabase.from('asset_costs').delete().eq('asset_id', id).eq('user_id', userId)
  await supabase.from('assets').delete().eq('id', id).eq('user_id', userId)
}

// ── Histórico do valor ─────────────────────────────────────────────
// Atualiza o valor: guarda no histórico e, se for a data mais recente, vira o valor atual do bem
// novo valor do m² (imóvel/terreno): guarda no bem; o valor (área × m²) vai para o histórico por updateAssetValue
export async function updateAssetPriceM2(userId, asset, priceM2) {
  await supabase.from('assets').update({ price_m2: r2(priceM2) }).eq('id', asset.id).eq('user_id', userId)
}
export async function updateAssetValue(userId, asset, value, date, note = null) {
  const v = r2(value)
  const { error } = await supabase.from('asset_values').upsert({ user_id: userId, asset_id: asset.id, value_date: date, value: v, note: note || null }, { onConflict: 'asset_id,value_date' })
  if (error) throw error
  if (!asset.value_date || date >= asset.value_date) await supabase.from('assets').update({ value: v, value_date: date }).eq('id', asset.id).eq('user_id', userId)
}
export async function deleteAssetValue(userId, asset, row) {
  await supabase.from('asset_values').delete().eq('id', row.id).eq('user_id', userId)
  // se apagou o mais recente, o valor atual volta para o anterior
  const rest = (asset.values || []).filter(x => x.id !== row.id).sort((a, b) => a.value_date.localeCompare(b.value_date))
  const last = rest[rest.length - 1]
  if (last && row.value_date === asset.value_date) await supabase.from('assets').update({ value: last.value, value_date: last.value_date }).eq('id', asset.id).eq('user_id', userId)
}
// variação: do primeiro valor guardado até o atual
export function valueChange(asset) {
  const vs = (asset.values || []).slice().sort((a, b) => a.value_date.localeCompare(b.value_date))
  if (vs.length < 2) return null
  const first = vs[0], cur = Number(asset.value || 0)
  if (!(Number(first.value) > 0)) return null
  return { from: first.value_date, fromValue: Number(first.value), diff: r2(cur - first.value), pct: (cur / first.value - 1) * 100 }
}

// ── Gastos avulsos no bem (manutenção, reforma…) ──────────────────
export async function linkTxAsset(userId, txId, assetId) {
  const { error } = await supabase.from('transactions').update({ asset_id: assetId || null }).eq('id', txId).eq('user_id', userId)
  if (error) throw error
}
export async function linkCardAsset(userId, item, assetId) {
  let q = supabase.from('card_invoice_items').update({ asset_id: assetId || null }).eq('user_id', userId)
  q = item.purchase_key ? q.eq('card_id', item.card_id).eq('purchase_key', item.purchase_key) : q.eq('id', item.id)
  const { error } = await q
  if (error) throw error
}
// gastos marcados em cada bem nos últimos 12 meses: { [assetId]: { total, txs, purchases } }
// assetIds vazio/nulo: busca os gastos de todos os bens (dá para carregar junto com os bens, sem esperar a lista)
export async function loadAssetSpend(userId, assetIds = null) {
  const out = Object.fromEntries((assetIds || []).map(id => [String(id), { total: 0, txs: [], purchases: [] }]))
  if (assetIds && !assetIds.length) return { ready: true, byAsset: out }
  const since = new Date(); since.setFullYear(since.getFullYear() - 1)
  const iso = since.toISOString().slice(0, 10)
  const by = q => assetIds ? q.in('asset_id', assetIds) : q.not('asset_id', 'is', null)
  const [t, c, per] = await Promise.all([
    by(supabase.from('transactions').select('*').eq('user_id', userId)),
    by(supabase.from('card_invoice_items').select('id, card_id, purchase_key, description, amount, purchase_date, installment_total, projected, asset_id').eq('user_id', userId)),
    loadPeriodDates(userId),
  ])
  if (t.error || c.error) return { ready: !(missing(t.error) || missing(c.error)), byAsset: out }
  const slot = id => (out[String(id)] ||= { total: 0, txs: [], purchases: [] })
  for (const tx of t.data || []) {
    const d = txDate(tx, per.byId); if (d && d < iso) continue
    const o = slot(tx.asset_id); if (o) { o.total = r2(o.total + Number(tx.amount_actual || 0)); o.txs.push({ ...tx, transaction_date: d }) }
  }
  const groups = new Map()
  for (const it of c.data || []) {
    if (it.purchase_date && it.purchase_date < iso) continue
    const k = `${it.asset_id}|${it.card_id}|${it.purchase_key || it.id}`
    const g = groups.get(k) || { key: k, assetId: String(it.asset_id), id: it.id, card_id: it.card_id, purchase_key: it.purchase_key, description: it.description, purchase_date: it.purchase_date, total: 0, of: it.installment_total || 1 }
    g.total = r2(g.total + Number(it.amount || 0)); groups.set(k, g)
  }
  for (const g of groups.values()) { const o = slot(g.assetId); if (o) { o.total = r2(o.total + g.total); o.purchases.push(g) } }
  return { ready: true, byAsset: out }
}
// dia de vencimento de cada cartão
async function cardDueDays(userId) {
  const { data } = await supabase.from('credit_cards').select('id, due_day').eq('user_id', userId)
  return new Map((data || []).map(c => [String(c.id), c.due_day]))
}
// candidatos para marcar no bem: despesas (sem as linhas de fatura) e compras do cartão dos últimos 12 meses
// all: todo o histórico (ex.: IPVA de anos anteriores); sem ele, últimos 12 meses e os futuros
// perItem (custos do bem): cada parcela do cartão aparece separada, para marcar uma a uma
export async function loadAssetCandidates(userId, all = false, perItem = false) {
  const since = new Date(); since.setFullYear(since.getFullYear() - 1)
  const iso = since.toISOString().slice(0, 10)
  // transações dos últimos 12 meses pelo mês em que estão (muitas não têm data de vencimento)
  const per = await loadPeriodDates(userId)
  const [t, c] = await Promise.all([
    all ? fetchAll(() => supabase.from('transactions').select('*').eq('user_id', userId).eq('type', 'expense').order('id')).then(data => ({ data }))
      : per.recent.length ? supabase.from('transactions').select('*').eq('user_id', userId).eq('type', 'expense').in('period_id', per.recent) : Promise.resolve({ data: [] }),
    // compras do cartão: todas, e sem 'all' ficam as com alguma parcela nos últimos 12 meses ou depois
    fetchAll(() => supabase.from('card_invoice_items').select('*').eq('user_id', userId).order('id')).then(data => ({ data })),
  ])
  const txs = (t.data || []).filter(x => !x.card_id).map(x => ({ type: 'tx', key: 'tx-' + x.id, id: x.id, description: x.description, date: txDate(x, per.byId), dates: txDatesLabel(x, per.byId), amount: Number(x.amount_actual || 0), linked: x.asset_id || null, costLinked: x.asset_cost_id || null }))
  if (perItem) {
    const dueDays = await cardDueDays(userId)
    const items = (c.data || []).filter(i => i.kind !== 'credit').map(it => ({ type: 'card', single: true, key: 'cardi-' + it.id, id: it.id, card_id: it.card_id, purchase_key: it.purchase_key, description: cardInstName(it), date: cardInstDate(it, dueDays.get(String(it.card_id))), dates: cardInstLabel(it), amount: Number(it.amount || 0), linked: it.asset_id || null, costLinked: it.asset_cost_id || null }))
      .filter(x => all || String(x.date || '') >= iso)
    return [...txs, ...items].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
  }
  const groups = new Map()
  for (const it of (c.data || []).filter(i => i.kind !== 'credit')) {
    const k = `${it.card_id}|${it.purchase_key || it.id}`
    const g = groups.get(k) || { type: 'card', key: 'card-' + k, id: it.id, card_id: it.card_id, purchase_key: it.purchase_key, description: it.description, date: it.purchase_date, amount: 0, of: it.installment_total || 1, linked: it.asset_id || null, costLinked: it.asset_cost_id || null }
    const due = it.due_year ? `${it.due_year}-${String(it.due_month).padStart(2, '0')}-31` : it.purchase_date
    if (!g.last || String(due) > g.last) g.last = String(due)
    g.amount = r2(g.amount + Number(it.amount || 0)); if (it.asset_id) g.linked = it.asset_id; if (it.asset_cost_id) g.costLinked = it.asset_cost_id
    groups.set(k, g)
  }
  const cards = [...groups.values()].filter(g => all || g.last >= iso)
  return [...txs, ...cards].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
}

// ── Custos pelos lançamentos marcados ─────────────────────────────
export async function linkTxCost(userId, txId, costId) {
  const { error } = await supabase.from('transactions').update({ asset_cost_id: costId || null }).eq('id', txId).eq('user_id', userId)
  if (error) throw error
}
export async function linkCardCost(userId, item, costId) {
  let q = supabase.from('card_invoice_items').update({ asset_cost_id: costId || null }).eq('user_id', userId)
  q = item.purchase_key && !item.single ? q.eq('card_id', item.card_id).eq('purchase_key', item.purchase_key) : q.eq('id', item.id)
  const { error } = await q
  if (error) throw error
}

// valor pela FIPE: entra no histórico com a nota "FIPE nov/2026" e guarda o mês da tabela
export async function saveFipeValue(userId, asset, value, ref, note) {
  const today = new Date().toISOString().slice(0, 10)
  await updateAssetValue(userId, asset, value, today, note)
  await supabase.from('assets').update({ fipe_ref: ref || null }).eq('id', asset.id).eq('user_id', userId)
}
