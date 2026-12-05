// Open Finance (demonstração): lê o que já está no app só para comparar e guarda as escolhas no aparelho.
// Não grava nada nas tabelas do app. Quando a integração real existir, só a fonte (buildMock) muda.
import { supabase } from './supabase.js'
import { loadCards, loadInvoiceItems, loadRules } from './cards.js'
import { loadInvest } from './invest.js'
import { buildMock } from './openFinanceCore.js'

const isoLocal = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const isoAdd = (iso, k) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + k); return isoLocal(d) }

export async function loadOpenFinanceDemo(userId, todayIso = isoLocal(new Date())) {
  const [tx, cat, cardsRes, rules, inv] = await Promise.all([
    supabase.from('transactions').select('id, type, description, amount_actual, transaction_date, status, category_id, card_id')
      .eq('user_id', userId).gte('transaction_date', isoAdd(todayIso, -45)).lte('transaction_date', isoAdd(todayIso, 15)),
    supabase.from('categories').select('id, name, icon, type').eq('user_id', userId),
    loadCards(userId).catch(() => ({ cards: [] })),
    loadRules(userId).catch(() => new Map()),
    loadInvest(userId).catch(() => ({ ready: false })),
  ])
  const txs = tx.data || []
  const cats = cat.data || []
  const cards = cardsRes.cards || []
  // fatura aberta de cada cartão: a do próximo vencimento; sem compras nela, a anterior
  const [y, m, d] = todayIso.split('-').map(Number)
  const cardItems = {}
  await Promise.all(cards.slice(0, 3).map(async c => {
    let yy = y, mm = m
    if (c.due_day && d > c.due_day) { mm++; if (mm > 12) { mm = 1; yy++ } }
    let { items } = await loadInvoiceItems(userId, c.id, yy, mm)
    if (!items.length) { const pm = mm === 1 ? 12 : mm - 1, py = mm === 1 ? yy - 1 : yy; items = (await loadInvoiceItems(userId, c.id, py, pm)).items }
    cardItems[c.id] = items
  }))
  const positions = inv.ready ? inv.positions || [] : []
  const income = inv.ready ? inv.income || [] : []
  const bank = buildMock({ today: todayIso, txs, cards, cardItems, positions, income })
  return { bank, txs, cats, rules, appPositions: positions, appIncome: income, lastPos: inv.ready ? inv.lastPos : null }
}

// Escolhas da conferência (enviado / ignorado / ajustes), guardadas só neste aparelho na demonstração
const KEY = uid => 'of-demo-' + uid
export function loadDecisions(uid) { try { return JSON.parse(localStorage.getItem(KEY(uid)) || '{}') } catch { return {} } }
export function saveDecisions(uid, d) { try { localStorage.setItem(KEY(uid), JSON.stringify(d)) } catch {} }
export function clearDecisions(uid) { try { localStorage.removeItem(KEY(uid)) } catch {} }
