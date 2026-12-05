// Open Finance (área de conferência): regras puras, sem banco de dados.
// O que vem do banco fica separado; aqui só se compara com o que já está no app e se monta o que seria enviado.
// Nada daqui altera as tabelas do app: o envio usa os mesmos caminhos de digitar ou importar um extrato.
import { normalizeMerchant } from './invoice.js'

const r2 = v => Math.round(Number(v || 0) * 100) / 100
const fold = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
export const daysBetween = (a, b) => Math.abs((new Date(a + 'T12:00:00') - new Date(b + 'T12:00:00')) / 86400000)
const isoAdd = (iso, k) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + k); return d.toISOString().slice(0, 10) }

// Sinal do lançamento do app visto pelo banco: receita entra (+), despesa e investimento saem (−)
const appSign = t => t.type === 'income' ? 1 : -1

// Categoria sugerida: regra aprendida (mesmo estabelecimento) e, sem regra, palavras comuns no nome
const KEYWORDS = [
  [/supermerc|mercado|atacad|padaria|ifood|restaur|lanch/, ['alimenta', 'mercado', 'supermercado']],
  [/farmac|drogar|droga /, ['saude', 'farmacia']],
  [/posto|combust|shell|ipiranga|uber|99 /, ['transporte', 'combust', 'carro']],
  [/agua|saneamento|energia|luz|cemig|enel|condom|aluguel/, ['moradia', 'casa']],
  [/netflix|spotify|streaming|prime|disney/, ['assinatura', 'lazer']],
  [/salario|folha|proventos/, ['salario']],
  [/freela|ted recebida|pix recebido|credito/, ['outras receitas', 'outros', 'renda extra', 'renda']],
]
export function suggestCategory(description, sign, cats = [], rules = new Map()) {
  const byRule = rules.get(normalizeMerchant(description))
  const type = sign > 0 ? 'income' : 'expense'
  const pool = cats.filter(c => !c.type || c.type === type)
  if (byRule != null) { const c = cats.find(x => String(x.id) === String(byRule)); if (c) return { cat: c, why: 'regra aprendida' } }
  const d = fold(description)
  for (const [re, names] of KEYWORDS) {
    if (!re.test(d)) continue
    const c = pool.find(x => names.some(n => fold(x.name).includes(n)))
    if (c) return { cat: c, why: 'pelo nome' }
  }
  return { cat: null, why: '' }
}

// Conta corrente: cada movimentação do banco vira "já no app" (mesmo valor e data próxima),
// "parece ser" (lançamento pendente com valor parecido) ou "nova" (com categoria sugerida)
export function matchAccount(bankTxs, appTxs, { cats = [], rules = new Map() } = {}) {
  const used = new Set()
  return bankTxs.map(b => {
    const sign = b.amount > 0 ? 1 : -1
    const same = appTxs.find(t => !used.has(t.id) && appSign(t) === sign && t.transaction_date
      && Math.abs(Number(t.amount_actual) - Math.abs(b.amount)) < 0.005 && daysBetween(t.transaction_date, b.date) <= 3)
    if (same) { used.add(same.id); return { ...b, status: 'linked', app: same } }
    const near = appTxs.filter(t => !used.has(t.id) && t.status !== 'paid' && appSign(t) === sign && t.transaction_date
      && Math.abs(Number(t.amount_actual) - Math.abs(b.amount)) <= Math.abs(b.amount) * 0.15 && daysBetween(t.transaction_date, b.date) <= 10)
      .sort((x, y) => Math.abs(x.amount_actual - Math.abs(b.amount)) - Math.abs(y.amount_actual - Math.abs(b.amount)))[0]
    if (near) used.add(near.id)
    const sug = suggestCategory(b.description, sign, cats, rules)
    return { ...b, status: 'new', suggestLink: near || null, suggestCat: sug.cat, suggestWhy: sug.why }
  })
}

// Fatura do cartão: compra do banco já está na fatura do app quando bate valor e data (ou a mesma parcela)
export function matchCard(bankItems, appItems, { cats = [], rules = new Map() } = {}) {
  const used = new Set()
  return bankItems.map(b => {
    const same = appItems.find(a => !used.has(a.id) && Math.abs(Number(a.amount) - b.amount) < 0.005
      && ((b.installment && a.installment_number === b.installment) || (a.purchase_date && b.date && daysBetween(a.purchase_date, b.date) <= 3)))
    if (same) { used.add(same.id); return { ...b, status: 'linked', app: same } }
    const sug = suggestCategory(b.description, -1, cats, rules)
    return { ...b, status: 'new', suggestCat: sug.cat, suggestWhy: sug.why }
  })
}

// Investimentos: posição do banco × última posição guardada no app, ativo por ativo
const assetKey = n => fold(n).replace(/[^a-z0-9]/g, '')
export function comparePositions(bankPos, appPos) {
  const appBy = new Map()
  for (const p of appPos) { const k = assetKey(p.asset_group || p.asset); appBy.set(k, (appBy.get(k) || 0) + Number(p.gross || 0)) }
  const seen = new Set()
  const rows = bankPos.map(b => {
    const k = assetKey(b.asset); seen.add(k)
    const app = appBy.has(k) ? r2(appBy.get(k)) : null
    return { ...b, app, diff: app == null ? null : r2(b.gross - app), status: app == null ? 'new' : 'linked' }
  })
  for (const p of appPos) {
    const k = assetKey(p.asset_group || p.asset)
    if (seen.has(k)) continue
    seen.add(k)
    rows.push({ id: 'missing-' + k, product: p.product, asset: p.asset_group || p.asset, gross: 0, app: r2(appBy.get(k)), diff: -r2(appBy.get(k)), status: 'missing' })
  }
  const bankTotal = r2(bankPos.reduce((a, b) => a + b.gross, 0))
  const appTotal = r2(appPos.reduce((a, p) => a + Number(p.gross || 0), 0))
  return { rows, bankTotal, appTotal, diff: r2(bankTotal - appTotal) }
}

// Aplicações e resgates: liga ao aporte que já está em Transações (tipo investimento, mesmo valor, data próxima)
export function matchInvestMovements(bankMv, appTxs) {
  const used = new Set()
  return bankMv.map(m => {
    if (m.amount <= 0) return { ...m, status: 'new', aporte: null }
    const t = appTxs.find(x => !used.has(x.id) && x.type === 'investment' && Math.abs(Number(x.amount_actual) - m.amount) < 0.005 && x.transaction_date && daysBetween(x.transaction_date, m.date) <= 7)
    if (t) used.add(t.id)
    return { ...m, status: 'new', aporte: t || null }
  })
}

// Proventos: já estão no app quando o mesmo ativo tem o mesmo valor em data próxima (ex.: veio do extrato da conta)
export function matchIncome(bankInc, appInc) {
  const used = new Set()
  return bankInc.map(b => {
    const same = appInc.find(a => !used.has(a.id) && assetKey(a.asset) === assetKey(b.asset) && Math.abs(Number(a.amount) - b.amount) < 0.005 && daysBetween(a.date, b.date) <= 5)
    if (same) { used.add(same.id); return { ...b, status: 'linked', app: same } }
    return { ...b, status: 'new' }
  })
}

// O que aconteceria no app ao enviar o item (texto mostrado antes de confirmar)
export function planFor(source, item, edit = {}) {
  const cat = edit.cat !== undefined ? edit.cat : item.suggestCat
  const desc = edit.description || item.description
  if (source === 'account') {
    const kind = edit.kind || (item.suggestLink ? 'link' : item.amount > 0 ? 'income' : 'expense')
    if (kind === 'link' && item.suggestLink) return `Marcar "${item.suggestLink.description}" como paga${Math.abs(Number(item.suggestLink.amount_actual) - Math.abs(item.amount)) >= 0.005 ? ' e corrigir o valor' : ''}`
    if (kind === 'transfer') return 'Registrar como transferência entre contas (não entra como gasto)'
    const tipo = kind === 'income' ? 'Receita' : 'Despesa'
    return `${tipo} "${desc}"${cat ? ' · ' + cat.name : ' · sem categoria'}`
  }
  if (source === 'card' && item.amount < 0) return `Crédito na fatura · "${desc}"`
  if (source === 'card') return `Compra na fatura · "${desc}"${cat ? ' · ' + cat.name : ' · sem categoria'}`
  if (source === 'invest-mv' && item.amount < 0) return 'Movimentação · resgate (reduz ou encerra o ativo na carteira)'
  if (source === 'invest-mv') return item.aporte ? `Movimentação · liga ao aporte "${item.aporte.description}"` : 'Movimentação · sem aporte em Transações'
  if (source === 'invest-inc') return `Proventos · ${item.asset}`
  return ''
}
export const needsChoice = (source, item, edit = {}) => (source === 'account' || (source === 'card' && item.amount > 0)) && !(edit.kind === 'link' || edit.kind === 'transfer' || (!edit.kind && item.suggestLink)) && !(edit.cat !== undefined ? edit.cat : item.suggestCat)

// ---------- Dados de demonstração ----------
// Montados a partir do que já existe no app (para mostrar o "já no app") mais itens fictícios.
// Mesmo formato que a integração real vai entregar, para trocar a fonte depois sem mexer nas telas.
const bankStyle = t => String(t || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').slice(0, 34)
export function buildMock({ today, txs = [], cards = [], cardItems = {}, positions = [], income = [] }) {
  const past = txs.filter(t => !t.card_id && t.transaction_date && t.transaction_date <= today && t.status === 'paid' && daysBetween(t.transaction_date, today) <= 40)
    .sort((a, b) => a.transaction_date < b.transaction_date ? 1 : -1).slice(0, 8)
  const account = past.map((t, i) => ({ id: 'acc-app-' + t.id, date: t.transaction_date, description: (t.type === 'income' ? 'CREDITO ' : 'DEBITO ') + bankStyle(t.description), amount: r2(appSign(t) * Number(t.amount_actual)), via: t.type === 'income' ? 'crédito' : 'débito' }))
  const pend = txs.find(t => !t.card_id && t.type === 'expense' && t.status !== 'paid' && t.transaction_date && t.transaction_date >= today && daysBetween(t.transaction_date, today) <= 10 && Number(t.amount_actual) > 0)
  if (pend) account.push({ id: 'acc-boleto-' + pend.id, date: today, description: 'PAGAMENTO BOLETO ' + bankStyle(pend.description), amount: -r2(Number(pend.amount_actual) * 1.024), via: 'boleto' })
  account.push(
    { id: 'acc-demo-1', date: isoAdd(today, -1), description: 'SUPERMERCADO BOM PRECO', amount: -186.4, via: 'débito' },
    { id: 'acc-demo-2', date: isoAdd(today, -3), description: 'PIX ENVIADO J SILVA', amount: -50, via: 'Pix' },
    { id: 'acc-demo-3', date: isoAdd(today, -2), description: 'TED RECEBIDA FREELA', amount: 800, via: 'TED' },
    { id: 'acc-demo-4', date: isoAdd(today, -4), description: 'DROGARIA SAO JOSE', amount: -42.9, via: 'débito' },
  )
  const cardsOut = cards.slice(0, 3).map((c, ci) => {
    const app = (cardItems[c.id] || []).filter(i => !i.projected && i.kind !== 'payment' && i.kind !== 'previous_balance').slice(0, 12)
    const items = app.map(i => ({ id: 'card-app-' + i.id, date: i.purchase_date, description: bankStyle(i.description), amount: r2(i.amount), installment: i.installment_number || null, installmentTotal: i.installment_total || null }))
    if (ci === 0) items.push(
      { id: `card-demo-${c.id}-1`, date: isoAdd(today, -2), description: 'STREAMING PLUS', amount: 39.9 },
      { id: `card-demo-${c.id}-2`, date: isoAdd(today, -3), description: 'POSTO IPIRANGA', amount: 210 },
      { id: `card-demo-${c.id}-3`, date: isoAdd(today, -5), description: 'PAG*XYZ COMERCIO', amount: 12.5 },
      { id: `card-demo-${c.id}-4`, date: isoAdd(today, -6), description: 'ESTORNO LOJA ONLINE', amount: -112.7 },
    )
    return { card: c, items, appItems: cardItems[c.id] || [] }
  })
  const pos = positions.length ? positions : [
    { product: 'tesouro', asset: 'Tesouro Selic 2029', gross: 21300 }, { product: 'renda_fixa', asset: 'CDB Liquidez Diária', gross: 9850 },
    { product: 'renda_variavel', asset: 'ITSA4', gross: 3240 }, { product: 'renda_variavel', asset: 'HGLG11', gross: 3180 },
  ]
  const groups = new Map()
  for (const p of pos) { const n = p.asset_group || p.asset; const g = groups.get(n) || { product: p.product, asset: n, gross: 0 }; g.gross += Number(p.gross || 0); groups.set(n, g) }
  const list = [...groups.values()]
  const gone = list.length > 3 ? [...list].sort((a, b) => a.gross - b.gross)[0] : null   // o menor "não veio do banco" (para mostrar o resgate)
  const keep = list.filter(g => g !== gone)
  const bankPos = keep.map((g, i) => ({ id: 'pos-' + i, product: g.product, asset: g.asset, gross: r2(g.gross * (g.product === 'renda_variavel' ? (i % 2 ? 1.01 : 0.986) : 1.0072)) }))
  const rf = keep.find(g => g.product !== 'renda_variavel') || keep[0]
  const rv = keep.filter(g => g.product === 'renda_variavel').map(g => g.asset)
  const inv = txs.find(t => t.type === 'investment' && t.transaction_date && daysBetween(t.transaction_date, today) <= 30)
  const movements = [
    { id: 'mv-1', date: inv?.transaction_date || isoAdd(today, -3), description: 'Aplicação · ' + (rf?.asset || 'CDB'), asset: rf?.asset || 'CDB', amount: inv ? r2(inv.amount_actual) : 1000, kind: 'aplicação' },
    { id: 'mv-2', date: isoAdd(today, -2), description: `Compra · ${rv[0] || 'HGLG11'} (2 cotas)`, asset: rv[0] || 'HGLG11', amount: 321.4, kind: 'compra' },
  ]
  if (gone) movements.push({ id: 'mv-3', date: isoAdd(today, -4), description: 'Resgate · ' + gone.asset, asset: gone.asset, amount: -r2(gone.gross), kind: 'resgate' })
  const inc = [
    { id: 'inc-1', date: isoAdd(today, -3), asset: rv[0] || 'ITSA4', kind: 'dividendos', amount: 24.8 },
    { id: 'inc-2', date: isoAdd(today, -1), asset: rv[1] || 'MXRF11', kind: 'rendimento', amount: 22 },
  ]
  const lastInc = [...income].sort((a, b) => a.date < b.date ? 1 : -1)[0]
  if (lastInc) inc.push({ id: 'inc-app-' + lastInc.id, date: lastInc.date, asset: lastInc.asset, kind: lastInc.kind, amount: r2(lastInc.amount) })
  return {
    syncedAt: today,
    connections: [
      { id: 'inter', name: 'Banco Inter', short: 'IN', color: '#ff7a00', products: ['Conta corrente', 'Investimentos'], consentUntil: isoAdd(today, 340) },
      ...cardsOut.map((c, i) => ({ id: 'card-' + c.card.id, name: c.card.name, short: c.card.name.replace(/cart[aã]o/i, '').trim().slice(0, 2).toUpperCase() || 'CC', color: ['#1f1f1f', '#005ca9', '#7c3aed'][i], products: ['Cartão de crédito'], consentUntil: isoAdd(today, i === 1 ? 12 : 200) })),
    ],
    account, cards: cardsOut, invest: { date: today, positions: bankPos, movements, income: inc },
  }
}
