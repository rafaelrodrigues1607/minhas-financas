// Projetos (viagem, reforma, evento…): orçamento por itens e, opcionalmente, uma meta "filha" para juntar o dinheiro.
// Com a meta ligada, o valor alvo dela = total planejado e o prazo = data de início do projeto (só mudam pelo projeto).
import { supabase } from './supabase.js'
import { loadPeriodDates, txDate, txDatesLabel, fetchAll } from './txMonths.js'

export const PROJECT_KINDS = {
  viagem: { label: 'Viagem', icon: '✈️', goalCategory: 'travel', items: ['Passagens', 'Hospedagem', 'Alimentação', 'Passeios', 'Transporte local', 'Seguro viagem'] },
  reforma: { label: 'Reforma', icon: '🛠️', goalCategory: 'property', items: ['Material', 'Mão de obra', 'Móveis', 'Decoração'] },
  evento: { label: 'Evento', icon: '🎉', goalCategory: 'other', items: ['Local', 'Comida e bebida', 'Decoração', 'Convites'] },
  compra: { label: 'Compra grande', icon: '🛒', goalCategory: 'other', items: ['Produto', 'Frete', 'Instalação'] },
  outro: { label: 'Outro', icon: '📌', goalCategory: 'other', items: [] },
}
const missing = e => !!e && ['42P01', 'PGRST205', 'PGRST204', '42703'].includes(e.code)
const r2 = v => Math.round(Number(v || 0) * 100) / 100
export const plannedTotal = items => r2((items || []).reduce((a, i) => a + Number(i.planned || 0), 0))

export async function loadProjects(userId) {
  const [p, it] = await Promise.all([
    supabase.from('projects').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    supabase.from('project_items').select('*').eq('user_id', userId).order('sort_order'),
  ])
  if (p.error) return { ready: !missing(p.error), projects: [], error: p.error }
  const items = it.data || []
  return { ready: true, projects: (p.data || []).map(x => ({ ...x, items: items.filter(i => String(i.project_id) === String(x.id)) })) }
}

// Meta filha acompanha o projeto: valor alvo = total planejado, prazo = data de início
export async function syncGoal(userId, project, items) {
  if (!project.goal_id) return
  await supabase.from('financial_goals').update({ target_amount: plannedTotal(items), deadline: project.start_date || null })
    .eq('id', project.goal_id).eq('user_id', userId)
}

// goal: { mode: 'none' | 'new' | 'existing', id }
export async function saveProject(userId, { id, name, kind, start_date, end_date, notes }, items, goal) {
  const row = { name: name.trim(), kind, start_date: start_date || null, end_date: end_date || null, notes: notes || null }
  let goalId = null
  if (goal?.mode === 'existing' && goal.id) goalId = goal.id
  if (goal?.mode === 'new') {
    const { data: g, error } = await supabase.from('financial_goals').insert({
      user_id: userId, title: row.name, category: PROJECT_KINDS[kind]?.goalCategory || 'other',
      target_amount: plannedTotal(items), current_amount: 0, deadline: row.start_date, status: 'active',
    }).select('id').single()
    if (error) throw error
    goalId = g.id
  }
  if (goal?.mode !== 'keep') row.goal_id = goalId
  let pid = id
  if (id) {
    const { error } = await supabase.from('projects').update(row).eq('id', id).eq('user_id', userId)
    if (error) throw error
  } else {
    const { data, error } = await supabase.from('projects').insert({ user_id: userId, ...row, status: 'active' }).select('id, goal_id').single()
    if (error) throw error
    pid = data.id
  }
  // itens: os que já existiam mantêm o id (os gastos marcados neles continuam ligados); removidos são apagados
  const clean = items.filter(i => String(i.name || '').trim()).map((i, n) => ({ id: i.id || null, user_id: userId, project_id: pid, name: i.name.trim(), planned: r2(i.planned), sort_order: n }))
  const { data: prevItems } = await supabase.from('project_items').select('id').eq('project_id', pid).eq('user_id', userId)
  const keep = new Set(clean.filter(i => i.id).map(i => String(i.id)))
  const gone = (prevItems || []).map(i => i.id).filter(id => !keep.has(String(id)))
  if (gone.length) await supabase.from('project_items').delete().in('id', gone).eq('user_id', userId)
  for (const it of clean.filter(i => i.id)) {
    const { id: itemId, ...rest } = it
    const { error } = await supabase.from('project_items').update(rest).eq('id', itemId).eq('user_id', userId)
    if (error) throw error
  }
  const fresh = clean.filter(i => !i.id).map(({ id, ...rest }) => rest)
  if (fresh.length) { const { error } = await supabase.from('project_items').insert(fresh); if (error) throw error }
  const { data: saved } = await supabase.from('projects').select('*').eq('id', pid).maybeSingle()
  if (saved?.goal_id) await syncGoal(userId, saved, clean)
  return pid
}

// Excluir o projeto não apaga a meta (ela guarda dinheiro de verdade): só fica solta
export async function deleteProject(userId, id) {
  await supabase.from('project_items').delete().eq('project_id', id).eq('user_id', userId)
  await supabase.from('projects').delete().eq('id', id).eq('user_id', userId)
}
export async function setProjectStatus(userId, project, status, { goalToo = false } = {}) {
  await supabase.from('projects').update({ status }).eq('id', project.id).eq('user_id', userId)
  if (goalToo && project.goal_id) await supabase.from('financial_goals').update({ status: status === 'completed' ? 'completed' : 'active' }).eq('id', project.goal_id).eq('user_id', userId)
}
export async function unlinkGoal(userId, project) {
  await supabase.from('projects').update({ goal_id: null }).eq('id', project.id).eq('user_id', userId)
}

// ── Parte 2: gastos marcados nos itens ───────────────────────────────────────────────
// Transação: liga (ou desliga, com itemId null) a um item do projeto
export async function linkTransaction(userId, txId, itemId) {
  const { error } = await supabase.from('transactions').update({ project_item_id: itemId || null }).eq('id', txId).eq('user_id', userId)
  if (error) throw error
}
// Compra no cartão: liga a compra inteira (todas as parcelas, reais e previstas)
export async function linkCardPurchase(userId, item, itemId) {
  let q = supabase.from('card_invoice_items').update({ project_item_id: itemId || null }).eq('user_id', userId)
  q = item.purchase_key ? q.eq('card_id', item.card_id).eq('purchase_key', item.purchase_key) : q.eq('id', item.id)
  const { error } = await q
  if (error) throw error
}

// Gastos de cada item: { [itemId]: { spent, future, txs, purchases } }
// future = parcelas do cartão ainda previstas (meses sem fatura importada)
export async function loadProjectSpend(userId, itemIds) {
  const out = Object.fromEntries(itemIds.map(id => [String(id), { spent: 0, future: 0, txs: [], purchases: [] }]))
  if (!itemIds.length) return { ready: true, byItem: out }
  const [t, c] = await Promise.all([
    supabase.from('transactions').select('*').eq('user_id', userId).in('project_item_id', itemIds),
    supabase.from('card_invoice_items').select('id, card_id, purchase_key, description, amount, purchase_date, installment_number, installment_total, projected, due_year, due_month, project_item_id').eq('user_id', userId).in('project_item_id', itemIds),
  ])
  if (t.error || c.error) return { ready: !(missing(t.error) || missing(c.error)), byItem: out }
  const per = await loadPeriodDates(userId)
  for (const tx of t.data || []) {
    const o = out[String(tx.project_item_id)]; if (!o) continue
    o.spent = r2(o.spent + Number(tx.amount_actual || 0)); o.txs.push({ ...tx, transaction_date: txDate(tx, per.byId) })
  }
  // compras: agrupa as parcelas de uma mesma compra
  const groups = new Map()
  for (const it of c.data || []) {
    const k = `${it.project_item_id}|${it.card_id}|${it.purchase_key || it.id}`
    const g = groups.get(k) || { key: k, itemId: String(it.project_item_id), card_id: it.card_id, purchase_key: it.purchase_key, id: it.id, description: it.description, purchase_date: it.purchase_date, total: 0, future: 0, parts: 0, of: it.installment_total || 1 }
    g.total = r2(g.total + Number(it.amount || 0)); g.parts++
    if (it.projected) g.future = r2(g.future + Number(it.amount || 0))
    groups.set(k, g)
  }
  for (const g of groups.values()) {
    const o = out[g.itemId]; if (!o) continue
    o.spent = r2(o.spent + g.total); o.future = r2(o.future + g.future); o.purchases.push(g)
  }
  return { ready: true, byItem: out }
}

// Candidatos para marcar: despesas (sem as linhas de fatura do cartão) e compras do cartão dos últimos 12 meses
// all: todo o histórico (ex.: IPVA de anos anteriores); sem ele, últimos 12 meses e os futuros
export async function loadSpendCandidates(userId, all = false) {
  const since = new Date(); since.setFullYear(since.getFullYear() - 1)
  const iso = since.toISOString().slice(0, 10)
  // transações dos últimos 12 meses pelo mês em que estão (muitas não têm data de vencimento)
  const per = await loadPeriodDates(userId)
  const [t, c] = await Promise.all([
    all ? fetchAll(() => supabase.from('transactions').select('*').eq('user_id', userId).eq('type', 'expense').order('id')).then(data => ({ data }))
      : per.recent.length ? supabase.from('transactions').select('*').eq('user_id', userId).eq('type', 'expense').in('period_id', per.recent) : Promise.resolve({ data: [] }),
    // compras do cartão: todas, e sem 'all' ficam as com alguma parcela nos últimos 12 meses ou depois
    fetchAll(() => supabase.from('card_invoice_items').select('id, card_id, purchase_key, description, amount, purchase_date, installment_number, installment_total, projected, kind, project_item_id, due_year, due_month').eq('user_id', userId).order('id')).then(data => ({ data })),
  ])
  const txs = (t.data || []).filter(x => !x.card_id).map(x => ({ type: 'tx', key: 'tx-' + x.id, id: x.id, description: x.description, date: txDate(x, per.byId), dates: txDatesLabel(x, per.byId), amount: Number(x.amount_actual || 0), linked: x.project_item_id || null }))
  const groups = new Map()
  for (const it of (c.data || []).filter(i => i.kind !== 'credit')) {
    const k = `${it.card_id}|${it.purchase_key || it.id}`
    const g = groups.get(k) || { type: 'card', key: 'card-' + k, id: it.id, card_id: it.card_id, purchase_key: it.purchase_key, description: it.description, date: it.purchase_date, amount: 0, of: it.installment_total || 1, linked: it.project_item_id || null }
    const due = it.due_year ? `${it.due_year}-${String(it.due_month).padStart(2, '0')}-31` : it.purchase_date
    if (!g.last || String(due) > g.last) g.last = String(due)
    g.amount = r2(g.amount + Number(it.amount || 0)); if (it.project_item_id) g.linked = it.project_item_id
    groups.set(k, g)
  }
  const cards = [...groups.values()].filter(g => all || g.last >= iso)
  return [...txs, ...cards].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
}
