import { supabase, API_BASE } from './supabase.js'
import { buildRows, normalizeMerchant } from './invoice.js'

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

export async function getPeriodId(userId, year, month, create = false) {
  const { data } = await supabase.from('monthly_periods').select('id').eq('user_id', userId).eq('year', year).eq('month', month).single()
  if (data?.id || !create) return data?.id || null
  const { data: created } = await supabase.from('monthly_periods').insert({ user_id: userId, year, month }).select().single()
  return created?.id || null
}

// Lançamento "Fatura X" do cartão no mês, e outros lançamentos de cartão do mês ainda sem cartão vinculado
export async function findInvoiceTransactions(userId, card, year, month, cats = []) {
  const periodId = await getPeriodId(userId, year, month)
  if (!periodId) return { linked: null, candidates: [] }
  const { data } = await supabase.from('transactions').select('*').eq('user_id', userId).eq('period_id', periodId).eq('type', 'expense')
  const list = data || []
  const linked = list.find(t => String(t.card_id) === String(card.id)) || null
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
    user_id: userId, period_id: periodId, type: 'expense', description: `Cartão ${card.name}`, category_id: categoryId || null,
    amount_actual: amount || 0, payment_method: 'credit_card', status: 'pending',
    transaction_date: dueDate || null, card_id: card.id,
  }).select().single()
  if (error) throw error
  return data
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

// Envia o PDF ao servidor, que pede a leitura ao Claude.
export async function parseInvoicePdf(file, categoryNames) {
  const buf = new Uint8Array(await file.arrayBuffer())
  let bin = ''
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000))
  const pdfBase64 = btoa(bin)
  const { data: { session } } = await supabase.auth.getSession()
  const res = await fetch(API_BASE + '/api/invoices/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
    body: JSON.stringify({ pdfBase64, categories: categoryNames }),
  })
  let body = null
  try { body = await res.json() } catch {}
  if (!res.ok) throw new Error(body?.error || `Falha na leitura (${res.status}).`)
  return body
}

// Grava a fatura importada: substitui as compras do mês e atualiza as parcelas futuras previstas.
export async function saveImportedInvoice({ userId, cardId, period, data, categoryFor, tx, updateAmount }) {
  const { dueYear, dueMonth, real, projected } = buildRows(data, { userId, cardId, categoryFor, period })
  const idx = dueYear * 12 + dueMonth
  const futureFilter = `due_year.gt.${dueYear},and(due_year.eq.${dueYear},due_month.gt.${dueMonth})`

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
    const patch = { card_id: cardId }
    if (updateAmount) patch.amount_actual = data.statement_total
    if (!tx.transaction_date && data.due_date) patch.transaction_date = data.due_date
    r = await supabase.from('transactions').update(patch).eq('id', tx.id)
    if (r.error) throw r.error
  }

  const rules = new Map()
  for (const it of real) {
    const pattern = normalizeMerchant(it.description)
    if (pattern && it.category_id) rules.set(pattern, it.category_id)
  }
  if (rules.size) {
    const now = new Date().toISOString()
    await supabase.from('category_rules').upsert([...rules].map(([pattern, category_id]) => ({ user_id: userId, pattern, category_id, updated_at: now })))
  }
  return { saved: real.length, projected: projected.length }
}
