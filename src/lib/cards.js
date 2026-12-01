import { isAdvanced, monthRange } from './advance.js'
import { hasManualColumn } from './cardAmount.js'
import { supabase, API_BASE } from './supabase.js'
import { buildRows, normalizeMerchant, round2 } from './invoice.js'
import { uploadPayload } from './docUpload.js'

export const SQL_FILE = 'supabase/2026-11-cartoes-e-faturas.sql'

// Tabela ainda não criada (SQL não rodado)
export const isMissingTable = error => !!error && (error.code === '42P01' || error.code === 'PGRST205' || error.code === 'PGRST204' || error.code === '42703')

export async function loadCards(userId) {
  const { data, error } = await supabase.from('credit_cards').select('*').eq('user_id', userId).order('name')
  if (error) return { cards: [], ready: !isMissingTable(error), error }
  return { cards: data || [], ready: true }
}

export async function loadInvoiceItems(userId, cardId, year, month) {
  const { data, error } = await supabase.from('card_invoice_items').select('*')
    .eq('user_id', userId).eq('card_id', cardId).eq('due_year', year).eq('due_month', month)
    .order('card_digits', { nullsFirst: true }).order('purchase_date')
  return { items: data || [], error }
}

const fold = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const escapeRe = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Lançamento parece ser a fatura de um cartão? (categoria de cartão, ou "cartão"/"fatura" no nome)
export function looksLikeInvoice(tx, cats = []) {
  const cat = cats.find(c => String(c.id) === String(tx.category_id))
  return /cartao|fatura/.test(fold(tx.description)) || /cartao|fatura/.test(fold(cat?.name))
}

// Cartão cadastrado cujo nome aparece como palavra no lançamento de fatura (ex.: "Cartão Caixa Infinite" → Caixa)
export function matchCardByName(tx, cards, cats = []) {
  if (tx.type !== 'expense' || !looksLikeInvoice(tx, cats)) return null
  const desc = fold(tx.description)
  return cards.find(c => new RegExp(`(^|[^a-z0-9])${escapeRe(fold(c.name))}([^a-z0-9]|$)`).test(desc)) || null
}

// Cartão da fatura: o vínculo gravado ou, se não houver, o reconhecido pelo nome
export function cardForTransaction(tx, cards, cats = []) {
  if (tx.type !== 'expense') return null
  if (tx.card_id) return cards.find(c => String(c.id) === String(tx.card_id)) || null
  return matchCardByName(tx, cards, cats)
}

// O id de um mês nunca muda depois de criado: guardado em memória e neste aparelho (abre a tela já com os lançamentos)
const periodCache = new Map()
const loadedFor = new Set()
const pkey = userId => `periods:${userId}`
function loadSaved(userId) {
  if (loadedFor.has(userId)) return
  loadedFor.add(userId)
  try { for (const [k, id] of Object.entries(JSON.parse(localStorage.getItem(pkey(userId)) || '{}'))) if (!periodCache.has(`${userId}:${k}`)) periodCache.set(`${userId}:${k}`, id) } catch {}
}
export function rememberPeriods(userId, periods) {
  loadSaved(userId)
  let added = false
  for (const p of periods || []) if (p?.id && periodCache.get(`${userId}:${p.year}-${p.month}`) !== p.id) { periodCache.set(`${userId}:${p.year}-${p.month}`, p.id); added = true }
  if (added) try {
    const mine = {}; for (const [k, id] of periodCache) if (k.startsWith(userId + ':')) mine[k.slice(userId.length + 1)] = id
    localStorage.setItem(pkey(userId), JSON.stringify(mine))
  } catch {}
}
export const knownPeriodId = (userId, year, month) => { loadSaved(userId); return periodCache.get(`${userId}:${year}-${month}`) || null }

export async function getPeriodId(userId, year, month, create = false) {
  const known = knownPeriodId(userId, year, month)
  if (known) return known
  const { data } = await supabase.from('monthly_periods').select('id').eq('user_id', userId).eq('year', year).eq('month', month).single()
  if (data?.id) { rememberPeriods(userId, [{ id: data.id, year, month }]); return data.id }
  if (!create) return null
  const { data: created } = await supabase.from('monthly_periods').insert({ user_id: userId, year, month }).select().single()
  if (created?.id) rememberPeriods(userId, [{ id: created.id, year, month }])
  return created?.id || null
}

// Lançamento "Fatura X" do cartão no mês, e outros lançamentos de cartão do mês ainda sem cartão vinculado
export async function findInvoiceTransactions(userId, card, year, month, cats = []) {
  const periodId = await getPeriodId(userId, year, month)
  // a fatura deste mês pode ter sido adiantada para um mês anterior (continua vencendo neste mês)
  const [from, to] = monthRange(year, month)
  const [{ data }, { data: adv }] = await Promise.all([
    periodId ? supabase.from('transactions').select('*').eq('user_id', userId).eq('period_id', periodId).eq('type', 'expense') : Promise.resolve({ data: [] }),
    supabase.from('transactions').select('*').eq('user_id', userId).eq('card_id', card.id).gte('transaction_date', from).lte('transaction_date', to),
  ])
  // linhas deste período que vencem depois foram adiantadas de outro mês: não são a fatura deste mês
  const list = (data || []).filter(t => !isAdvanced(t, year, month))
  const linked = list.find(t => String(t.card_id) === String(card.id)) || (adv || []).find(t => String(t.period_id) !== String(periodId)) || null
  if (!periodId) return { linked, candidates: [] }
  // candidatos: faturas sem vínculo; primeiro as que têm o nome deste cartão
  const score = t => (matchCardByName(t, [card], cats) ? 2 : 0) + (looksLikeInvoice(t, cats) ? 1 : 0)
  const candidates = list
    .filter(t => !t.card_id && looksLikeInvoice(t, cats))
    .sort((a, b) => score(b) - score(a))
  return { linked, candidates, periodId }
}

export async function createInvoiceTransaction(userId, card, year, month, { amount, dueDate, categoryId }) {
  const periodId = await getPeriodId(userId, year, month, true)
  const { data, error } = await supabase.from('transactions').insert({
    user_id: userId, period_id: periodId, type: 'expense', description: card.name, category_id: categoryId || null,
    amount_actual: amount || 0, payment_method: 'credit_card', status: 'pending',
    transaction_date: dueDateFor(card, year, month) || dueDate || null, card_id: card.id,
  }).select().single()
  if (error) throw error
  return data
}

const sameId = (a, b) => a != null && b != null && String(a) === String(b)
const ensuring = new Set()

// Vencimento da fatura no mês, pelo dia cadastrado no cartão
export function dueDateFor(card, year, month) {
  if (!card?.due_day) return null
  const lastDay = new Date(year, month, 0).getDate()
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(card.due_day, lastDay)).padStart(2, '0')}`
}

// Nome e vencimento da linha do cartão sempre vêm do cadastro em Cartões
export function cardLinePatch(card, tx, year, month) {
  const patch = {}
  if (tx.description !== card.name) patch.description = card.name
  const due = dueDateFor(card, year, month)
  if (due && tx.transaction_date !== due) patch.transaction_date = due
  return patch
}

// Cada cartão cadastrado tem a sua linha de fatura em Transações em todo mês (a partir do mês em que foi criado).
// Se já existe um lançamento do cartão com o nome dele (ex.: "Cartão Caixa Infinite"), ele é vinculado; senão, é criado.
// Devolve true se mudou algo (para recarregar a lista).
export async function ensureCardInvoices({ userId, cards, cats = [], year, month, periodId, txs }) {
  const key = `${userId}:${year}-${month}`
  if (!cards.length || ensuring.has(key)) return false
  ensuring.add(key)
  try {
    let changed = false
    const idx = year * 12 + month
    const cardCat = cats.find(c => c.type === 'expense' && /cart[aã]o/i.test(c.name))
    for (const card of cards) {
      const since = card.created_at ? new Date(card.created_at) : new Date()
      if (idx < since.getFullYear() * 12 + since.getMonth() + 1) continue
      const linked = txs.find(t => sameId(t.card_id, card.id))
      if (linked) {
        const patch = cardLinePatch(card, linked, year, month)
        if (Object.keys(patch).length) { await supabase.from('transactions').update(patch).eq('id', linked.id); changed = true }
        continue
      }
      const match = txs.find(t => !t.card_id && matchCardByName(t, [card], cats))
      if (match) {
        await supabase.from('transactions').update({ card_id: card.id, ...cardLinePatch(card, match, year, month) }).eq('id', match.id)
        match.card_id = card.id
        changed = true
        continue
      }
      periodId = periodId || await getPeriodId(userId, year, month, true)
      if (!periodId) continue
      const { data: its } = await supabase.from('card_invoice_items').select('amount')
        .eq('user_id', userId).eq('card_id', card.id).eq('due_year', year).eq('due_month', month)
      const amount = round2((its || []).reduce((a, i) => a + Number(i.amount), 0))
      const dueDate = dueDateFor(card, year, month)
      const { data: created } = await supabase.from('transactions').insert({
        user_id: userId, period_id: periodId, type: 'expense', description: card.name,
        amount_actual: amount, payment_method: 'credit_card', status: 'pending',
        transaction_date: dueDate, card_id: card.id, category_id: cardCat?.id || null,
      }).select().single()
      if (created) { txs.push(created); changed = true }
    }
    return changed
  } finally {
    ensuring.delete(key)
  }
}

// Cartões com fatura importada no mês (valor travado em Transações)
export async function importedCardIds(userId, year, month) {
  const { data } = await supabase.from('card_invoice_items').select('card_id')
    .eq('user_id', userId).eq('due_year', year).eq('due_month', month).eq('projected', false)
  return new Set((data || []).map(r => String(r.card_id)))
}

export async function loadRules(userId) {
  const { data } = await supabase.from('category_rules').select('pattern, category_id').eq('user_id', userId)
  return new Map((data || []).map(r => [r.pattern, r.category_id]))
}

export async function saveRule(userId, description, categoryId) {
  const pattern = normalizeMerchant(description)
  if (!pattern || !categoryId) return
  await supabase.from('category_rules').upsert({ user_id: userId, pattern, category_id: categoryId, updated_at: new Date().toISOString() })
}

// Envia o PDF ou o texto colado da fatura ao servidor, que pede a leitura à IA.
export async function parseInvoice({ file, text }, categoryNames, onStage = () => {}) {
  onStage('reading')
  const doc = file ? await uploadPayload(file) : null   // PDF ou imagens
  const { data: { session } } = await supabase.auth.getSession()
  onStage('sending')
  const res = await fetch(API_BASE + '/api/invoices/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
    body: JSON.stringify(file ? { ...doc, categories: categoryNames } : { text, categories: categoryNames }),
  })
  let body = null
  try { body = await res.json() } catch {}
  if (!res.ok) throw new Error(body?.error || `Falha na leitura (${res.status}).`)
  return body
}

// Grava a fatura importada: substitui as compras do mês e atualiza as parcelas futuras previstas.
export async function saveImportedInvoice({ userId, cardId, period, data, categoryFor, tx }) {
  const { dueYear, dueMonth, real, projected } = buildRows(data, { userId, cardId, categoryFor, period })
  const idx = dueYear * 12 + dueMonth
  const futureFilter = `due_year.gt.${dueYear},and(due_year.eq.${dueYear},due_month.gt.${dueMonth})`

  // Mantém a categoria que você já deu às compras: a mesma compra (purchase_key = estabelecimento + data + parcelas + valor)
  // reimportada ou a próxima parcela dela fica com a categoria anterior, em vez da sugerida pela IA/regras.
  const { data: prevCats } = await supabase.from('card_invoice_items').select('purchase_key, category_id, due_year, due_month')
    .eq('user_id', userId).eq('card_id', cardId).not('category_id', 'is', null)
  const sameMonth = new Map(), byPurchase = new Map()
  for (const p of (prevCats || []).filter(p => p.purchase_key).sort((a, b) => (a.due_year * 12 + a.due_month) - (b.due_year * 12 + b.due_month))) {
    sameMonth.set(`${p.purchase_key}@${p.due_year * 12 + p.due_month}`, p.category_id)
    byPurchase.set(p.purchase_key, p.category_id)   // a mais recente vale para as parcelas seguintes
  }
  const kept = new Set()
  for (const row of [...real, ...projected]) {
    const c = sameMonth.get(`${row.purchase_key}@${row.due_year * 12 + row.due_month}`) ?? byPurchase.get(row.purchase_key)
    if (c != null) { row.category_id = c; kept.add(row) }
  }

  // Mantém a compra marcada num projeto (ex.: passagem parcelada): reimportação e parcelas seguintes continuam no mesmo item
  const { data: prevProj, error: projErr } = await supabase.from('card_invoice_items').select('purchase_key, project_item_id')
    .eq('user_id', userId).eq('card_id', cardId).not('project_item_id', 'is', null)
  if (!projErr) {
    const projOf = new Map((prevProj || []).filter(p => p.purchase_key).map(p => [p.purchase_key, p.project_item_id]))
    for (const row of [...real, ...projected]) { const pi = projOf.get(row.purchase_key); if (pi) row.project_item_id = pi }
  }
  // o mesmo para a compra marcada num bem (manutenção do carro, reforma…)
  const { data: prevAsset, error: assetErr } = await supabase.from('card_invoice_items').select('purchase_key, asset_id')
    .eq('user_id', userId).eq('card_id', cardId).not('asset_id', 'is', null)
  if (!assetErr) {
    const assetOf = new Map((prevAsset || []).filter(p => p.purchase_key).map(p => [p.purchase_key, p.asset_id]))
    for (const row of [...real, ...projected]) { const ai = assetOf.get(row.purchase_key); if (ai) row.asset_id = ai }
  }
  const { data: prevCost, error: costErr } = await supabase.from('card_invoice_items').select('purchase_key, asset_cost_id')
    .eq('user_id', userId).eq('card_id', cardId).not('asset_cost_id', 'is', null)
  if (!costErr) {
    const costOf = new Map((prevCost || []).filter(p => p.purchase_key).map(p => [p.purchase_key, p.asset_cost_id]))
    for (const row of [...real, ...projected]) { const ci = costOf.get(row.purchase_key); if (ci) row.asset_cost_id = ci }
  }

  let r = await supabase.from('card_invoice_items').delete().eq('user_id', userId).eq('card_id', cardId).eq('due_year', dueYear).eq('due_month', dueMonth)
  if (r.error) throw r.error
  if (real.length) {
    r = await supabase.from('card_invoice_items').insert(real)
    if (r.error) throw r.error
  }

  const keys = [...new Set(projected.map(p => p.purchase_key))]
  if (keys.length) {
    r = await supabase.from('card_invoice_items').delete().eq('user_id', userId).eq('card_id', cardId).eq('projected', true).in('purchase_key', keys).or(futureFilter)
    if (r.error) throw r.error
    // meses futuros que já têm a fatura real importada não recebem previsão
    const { data: existing } = await supabase.from('card_invoice_items').select('purchase_key, due_year, due_month')
      .eq('user_id', userId).eq('card_id', cardId).eq('projected', false).in('purchase_key', keys).or(futureFilter)
    const taken = new Set((existing || []).map(e => `${e.purchase_key}@${e.due_year * 12 + e.due_month}`))
    const toInsert = projected.filter(p => p.due_year * 12 + p.due_month > idx && !taken.has(`${p.purchase_key}@${p.due_year * 12 + p.due_month}`))
    if (toInsert.length) {
      r = await supabase.from('card_invoice_items').insert(toInsert)
      if (r.error) throw r.error
    }
  }

  if (tx) {
    // depois de importar, o valor da linha é o total da fatura
    const patch = { card_id: cardId, amount_actual: data.statement_total }
    if (!tx.transaction_date && data.due_date) patch.transaction_date = data.due_date
    if (await hasManualColumn()) patch.amount_manual = false   // a fatura real substitui o previsto manual
    r = await supabase.from('transactions').update(patch).eq('id', tx.id)
    if (r.error) throw r.error
  }

  const rules = new Map()
  for (const it of real) {
    if (kept.has(it)) continue   // categoria mantida de antes não vira regra nova (pode ter sido "só esta compra")
    const pattern = normalizeMerchant(it.description)
    if (pattern && it.category_id) rules.set(pattern, it.category_id)
  }
  if (rules.size) {
    const now = new Date().toISOString()
    await supabase.from('category_rules').upsert([...rules].map(([pattern, category_id]) => ({ user_id: userId, pattern, category_id, updated_at: now })))
  }
  return { saved: real.length, projected: projected.length }
}

// Ao trocar a categoria de uma compra da fatura: as próximas do mesmo estabelecimento neste cartão
// (faturas seguintes já importadas e parcelas previstas). Mesma parcela = mesmo purchase_key.
export async function futureItemsLike(userId, item) {
  if (!item?.card_id || !item.due_year) return []
  const pattern = normalizeMerchant(item.description)
  const cur = item.due_year * 12 + item.due_month
  const { data } = await supabase.from('card_invoice_items').select('id, description, purchase_key, due_year, due_month, category_id')
    .eq('user_id', userId).eq('card_id', item.card_id).gte('due_year', item.due_year)
  return (data || []).filter(i => i.due_year * 12 + i.due_month > cur && i.id !== item.id &&
    ((item.purchase_key && i.purchase_key === item.purchase_key) || (pattern && normalizeMerchant(i.description) === pattern)))
}

// Ao trocar a categoria de uma transação que não é recorrente: as dos próximos meses com o mesmo nome e a mesma categoria antiga
export async function futureTxsLike(userId, tx, year, month) {
  if (!tx?.description) return []
  const cur = year * 12 + month
  const { data: periods } = await supabase.from('monthly_periods').select('id, year, month').eq('user_id', userId)
  const ids = (periods || []).filter(p => p.year * 12 + p.month > cur).map(p => p.id)
  if (!ids.length) return []
  let q = supabase.from('transactions').select('id, category_id').eq('user_id', userId).in('period_id', ids).eq('description', tx.description)
  const { data } = await q
  return (data || []).filter(t => t.id !== tx.id && String(t.category_id ?? '') === String(tx.category_id ?? ''))
}
