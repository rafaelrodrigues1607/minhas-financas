// Open Finance: lê o que já está no app só para comparar e guarda as escolhas no aparelho.
// A fonte é a demonstração (buildMock) ou os dados reais da Pluggy (/api/openfinance, só leitura).
// Não grava nada nas tabelas do app.
import { supabase, API_BASE } from './supabase.js'
import { loadCards, loadInvoiceItems, loadRules } from './cards.js'
import { loadInvest } from './invest.js'
import { buildMock, fromPluggy } from './openFinanceCore.js'

const isoLocal = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const isoAdd = (iso, k) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + k); return isoLocal(d) }
const prevMonth = (y, m) => m === 1 ? [y - 1, 12] : [y, m - 1]

// O que já existe no app (lançamentos, categorias, regras, cartões com a fatura aberta e a anterior, investimentos)
async function loadAppContext(userId, todayIso) {
  const [tx, cat, cardsRes, rules, inv] = await Promise.all([
    supabase.from('transactions').select('id, type, description, amount_actual, transaction_date, status, category_id, card_id')
      .eq('user_id', userId).gte('transaction_date', isoAdd(todayIso, -60)).lte('transaction_date', isoAdd(todayIso, 15)),
    supabase.from('categories').select('id, name, icon, type').eq('user_id', userId),
    loadCards(userId).catch(() => ({ cards: [] })),
    loadRules(userId).catch(() => new Map()),
    loadInvest(userId).catch(() => ({ ready: false })),
  ])
  const cards = cardsRes.cards || []
  const [y, m, d] = todayIso.split('-').map(Number)
  const cardItems = {}, demoItems = {}
  await Promise.all(cards.slice(0, 6).map(async c => {
    let yy = y, mm = m
    if (c.due_day && d > c.due_day) { mm++; if (mm > 12) { mm = 1; yy++ } }
    const [py, pm] = prevMonth(yy, mm)
    const [cur, prev] = await Promise.all([loadInvoiceItems(userId, c.id, yy, mm), loadInvoiceItems(userId, c.id, py, pm)])
    cardItems[c.id] = [...cur.items, ...prev.items]
    demoItems[c.id] = cur.items.length ? cur.items : prev.items
  }))
  return { txs: tx.data || [], cats: cat.data || [], cards, rules, cardItems, demoItems,
    appPositions: inv.ready ? inv.positions || [] : [], appIncome: inv.ready ? inv.income || [] : [], lastPos: inv.ready ? inv.lastPos : null }
}

async function callApi(action) {
  const { data: { session } } = await supabase.auth.getSession()
  const r = await fetch(`${API_BASE}/api/openfinance?action=${action}`, { headers: { Authorization: `Bearer ${session?.access_token}` } })
  if (r.status === 404) return { configured: false, allowed: false, unavailable: true }
  const j = await r.json().catch(() => null)
  if (!j) return { configured: false, allowed: false, unavailable: true }   // servidor sem o endpoint (versão antiga)
  if (!r.ok) throw new Error(j.error || `Erro ${r.status}`)
  return j
}
// Situação da integração: configurada? esta conta pode ver? quais bancos/contas a Pluggy devolveu?
export const openFinanceStatus = () => callApi('status')

export async function loadOpenFinance(userId, mode = 'demo', todayIso = isoLocal(new Date())) {
  const ctx = await loadAppContext(userId, todayIso)
  let bank
  if (mode === 'real') {
    const raw = await callApi('data')
    if (raw.error) throw new Error(raw.error)
    if (!raw.configured || !raw.allowed) throw new Error('A integração não está liberada para esta conta.')
    bank = fromPluggy(raw, { cards: ctx.cards, cardItems: ctx.cardItems, cardMap: loadCardMap(userId) })
  } else {
    bank = buildMock({ today: todayIso, txs: ctx.txs, cards: ctx.cards, cardItems: ctx.demoItems, positions: ctx.appPositions, income: ctx.appIncome })
  }
  return { bank, ...ctx }
}
// compatibilidade com a primeira versão
export const loadOpenFinanceDemo = (userId, todayIso) => loadOpenFinance(userId, 'demo', todayIso)

// Escolhas da conferência (enviado / ignorado / ajustes), separadas por fonte e guardadas só neste aparelho
const KEY = (uid, mode = 'demo') => `of-${mode}-${uid}`
export function loadDecisions(uid, mode) { try { return JSON.parse(localStorage.getItem(KEY(uid, mode)) || '{}') } catch { return {} } }
export function saveDecisions(uid, d, mode) { try { localStorage.setItem(KEY(uid, mode), JSON.stringify(d)) } catch {} }
export function clearDecisions(uid, mode) { try { localStorage.removeItem(KEY(uid, mode)) } catch {} }
// Qual cartão do app corresponde a cada cartão do banco (quando o nome não basta)
export function loadCardMap(uid) { try { return JSON.parse(localStorage.getItem('of-cardmap-' + uid) || '{}') } catch { return {} } }
export function saveCardMap(uid, m) { try { localStorage.setItem('of-cardmap-' + uid, JSON.stringify(m)) } catch {} }
// Fonte escolhida (real ou demonstração)
export const getMode = uid => { try { return localStorage.getItem('of-mode-' + uid) || '' } catch { return '' } }
export const setModePref = (uid, m) => { try { localStorage.setItem('of-mode-' + uid, m) } catch {} }
