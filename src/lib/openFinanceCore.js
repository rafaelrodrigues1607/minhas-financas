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
// O banco pode mandar o mesmo ativo em vários lotes (ex.: cada aplicação de CDB) com nome diferente do app:
// junta os lotes de mesmo nome e, se sobrar um só ativo da mesma família dos dois lados, liga os dois.
// Previdência não vem pelo Open Finance de investimentos: fica de fora da diferença.
const FAMILY = n => (fold(n).match(/\b(cdb|lci|lca|lc|cri|cra|debenture|poupanca)\b/) || [])[1] || null
export const OUTSIDE_OF = new Set(['previdencia'])
export function comparePositions(bankPos, appPos) {
  const appBy = new Map()
  for (const p of appPos) {
    const k = assetKey(p.asset_group || p.asset)
    const cur = appBy.get(k) || { asset: p.asset_group || p.asset, product: p.product, gross: 0 }
    cur.gross += Number(p.gross || 0); appBy.set(k, cur)
  }
  // lotes do banco com o mesmo nome viram uma linha
  const groups = new Map()
  for (const b of bankPos) {
    const k = assetKey(b.asset)
    const g = groups.get(k)
    if (g) { g.gross = r2(g.gross + b.gross); g.lots++; g.taxes = r2((g.taxes || 0) + (b.taxes || 0)) }
    else groups.set(k, { ...b, lots: 1, key: k })
  }
  const used = new Set()
  const rows = [...groups.values()].map(b => {
    if (appBy.has(b.key)) { used.add(b.key); const app = r2(appBy.get(b.key).gross); return { ...b, app, diff: r2(b.gross - app), status: 'linked' } }
    return { ...b, app: null, diff: null, status: 'new' }
  })
  // mesma família (CDB do banco × "CDB Pós DI" do app), quando só há um candidato de cada lado
  for (const r of rows) {
    if (r.status !== 'new') continue
    const fam = FAMILY(r.asset); if (!fam) continue
    const bankSame = rows.filter(x => x.status === 'new' && x.product === r.product && FAMILY(x.asset) === fam)
    const appSame = [...appBy.entries()].filter(([k, a]) => !used.has(k) && a.product === r.product && FAMILY(a.asset) === fam)
    if (bankSame.length !== 1 || appSame.length !== 1) continue
    const [k, a] = appSame[0]; used.add(k)
    const app = r2(a.gross)
    Object.assign(r, { app, appName: a.asset, diff: r2(r.gross - app), status: 'linked' })
  }
  for (const [k, a] of appBy) {
    if (used.has(k)) continue
    const app = r2(a.gross), outside = OUTSIDE_OF.has(a.product)
    rows.push({ id: 'missing-' + k, product: a.product, asset: a.asset, gross: 0, app, diff: -app, status: 'missing', outside })
  }
  const bankTotal = r2(bankPos.reduce((s, b) => s + b.gross, 0))
  const appTotal = r2(appPos.reduce((s, p) => s + Number(p.gross || 0), 0))
  const outsideTotal = r2(rows.filter(r => r.outside).reduce((s, r) => s + r.app, 0))
  const missingTotal = r2(rows.filter(r => r.status === 'missing' && !r.outside).reduce((s, r) => s + r.app, 0))
  const newTotal = r2(rows.filter(r => r.status === 'new').reduce((s, r) => s + r.gross, 0))
  return { rows, bankTotal, appTotal, diff: r2(bankTotal - appTotal), outsideTotal, missingTotal, newTotal,
    comparable: r2(bankTotal - (appTotal - outsideTotal)),
    priceDiff: r2(rows.filter(r => r.status === 'linked').reduce((s, r) => s + r.diff, 0)) }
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

// ---------- Dados reais (Pluggy) ----------
// Converte o que o servidor devolveu (formato da Pluggy, já enxuto) para o mesmo formato da demonstração.
const TICKER = /\b([A-Z]{4}\d{1,2})F?\b/
const INCOME_RE = [[/dividend/i, 'dividendos'], [/juros s\/? ?cap|jcp|jscp/i, 'jcp'], [/rendimento|rend\.? fii/i, 'rendimento'], [/evento b3|provento/i, 'outro']]
export function incomeFromTx(t) {
  if (!(t.amount > 0) && t.type !== 'CREDIT') return null
  const d = String(t.description || '')
  const kind = (INCOME_RE.find(([re]) => re.test(d)) || [])[1]
  const tk = d.toUpperCase().match(TICKER)
  if (!kind || !tk) return null
  return { id: 'inc-' + t.id, date: t.date, asset: tk[1], kind, amount: r2(Math.abs(t.amount)) }
}
const PRODUCT_OF = v => {
  const st = String(v.subtype || '').toUpperCase(), ty = String(v.type || '').toUpperCase(), n = fold(v.name)
  if (st.includes('TREASURY') || /tesouro/.test(n)) return 'tesouro'
  if (st.includes('RETIREMENT') || st.includes('PENSION') || /previd|pgbl|vgbl/.test(n)) return 'previdencia'
  if (ty === 'EQUITY' || ty === 'ETF' || st.includes('STOCK') || st.includes('REAL_ESTATE') || st.includes('BDR') || st.includes('ETF')) return 'renda_variavel'
  return 'renda_fixa'
}
const initials = n => { const w = String(n || '').replace(/\b(banco|bank|s\.?a\.?)\b/gi, '').trim().split(/\s+/).filter(Boolean); return (w.length === 1 ? w[0].slice(0, 2) : w.map(x => x[0]).join('').slice(0, 2)).toUpperCase() || 'BK' }
// Cartão do app que corresponde à conta de cartão do banco: escolha guardada ou nome do banco no nome do cartão
export function guessAppCard(connectorName, account, cards, saved = {}) {
  if (saved[account.id]) return cards.find(c => String(c.id) === String(saved[account.id])) || null
  const words = fold(connectorName + ' ' + (account.name || '')).split(/[^a-z0-9]+/).filter(w => w.length >= 2 && !['banco', 'bank', 'cartao', 'credito', 'card', 'sa', 'de', 'do'].includes(w))
  return cards.find(c => words.some(w => fold(c.name).split(/[^a-z0-9]+/).includes(w))) || null
}
export function fromPluggy(raw, { cards = [], cardItems = {}, cardMap = {} } = {}) {
  const itemBy = new Map(raw.items.map(i => [i.id, i]))
  const accBy = new Map(raw.accounts.map(a => [a.id, a]))
  const conn = i => i?.connector?.name || 'Banco'
  // pelo Meu Pluggy o conector se chama "MeuPluggy": o nome útil é o da conta
  const isMP = i => /meu\s*pluggy/i.test(conn(i))
  const accName = (a, fb) => titleCase((a?.name || '').trim()) || fb
  // nome do banco: no Meu Pluggy vem do nome da conta corrente do mesmo item (ex.: "BANCO INTER" → "Banco Inter")
  const bankName = i => { if (!isMP(i)) return conn(i); const b = raw.accounts.find(a => a.itemId === i?.id && a.type === 'BANK'); return b?.name ? titleCase(b.name) : 'Meu Pluggy' }
  const bankAcc = raw.accounts.filter(a => a.type === 'BANK')
  const creditAcc = raw.accounts.filter(a => a.type === 'CREDIT')
  const bankTx = raw.transactions.filter(t => accBy.get(t.accountId)?.type === 'BANK')
  const income = bankTx.map(incomeFromTx).filter(Boolean)
  const incIds = new Set(income.map(i => i.id.slice(4)))
  const account = bankTx.filter(t => !incIds.has(t.id)).map(t => ({
    id: 'tx-' + t.id, date: t.date, description: t.description,
    amount: r2(t.type === 'DEBIT' ? -Math.abs(t.amount) : t.type === 'CREDIT' ? Math.abs(t.amount) : t.amount),
    via: [bankAcc.length > 1 ? bankName(itemBy.get(accBy.get(t.accountId)?.itemId)) : '', t.paymentMethod || '', t.status === 'PENDING' ? 'pendente' : ''].filter(Boolean).join(' · '),
  })).sort((a, b) => a.date < b.date ? 1 : -1)
  const cardsOut = creditAcc.map(a => {
    const item = itemBy.get(a.itemId)
    const app = guessAppCard(bankName(item), a, cards, cardMap)
    const items = raw.transactions.filter(t => t.accountId === a.id && !(t.type === 'CREDIT' && /pagamento|pgto/i.test(t.description)))
      .map(t => ({ id: 'cc-' + t.id, date: t.card?.purchaseDate || t.date, description: t.description, amount: r2(t.type === 'CREDIT' ? -Math.abs(t.amount) : Math.abs(t.amount)), installment: t.card?.installmentNumber || null, installmentTotal: t.card?.totalInstallments || null }))
      .sort((x, y) => x.date < y.date ? 1 : -1)
    const label = (isMP(item) ? `${bankName(item)} · ${accName(a, 'Cartão')}` : conn(item)) + (a.number ? ` ····${a.number}` : '')
    return { card: app ? { ...app, name: app.name } : { id: 'acc-' + a.id, name: label }, account: { id: a.id, label }, mapped: !!app, items, appItems: app ? cardItems[app.id] || [] : [] }
  })
  const positions = raw.investments.filter(v => v.balance > 0).map(v => { const product = PRODUCT_OF(v); return { id: 'pos-' + v.id, product, asset: product === 'renda_variavel' && v.code ? String(v.code).toUpperCase().replace(/F$/, '') : v.name, gross: r2(v.balance), taxes: r2(Number(v.taxes || 0) + Number(v.taxes2 || 0)) } })
  const invBy = new Map(raw.investments.map(v => [v.id, v]))
  const movements = raw.investmentTransactions.filter(t => t.amount).map(t => {
    const v = invBy.get(t.investmentId); const out = t.type === 'SELL' || t.movementType === 'DEBIT'
    const asset = v ? (PRODUCT_OF(v) === 'renda_variavel' && v.code ? v.code : v.name) : ''
    return { id: 'mv-' + t.id, date: t.date, description: `${out ? 'Resgate/venda' : 'Aplicação/compra'} · ${asset}`, asset, amount: r2(out ? -Math.abs(t.amount) : Math.abs(t.amount)), kind: out ? 'resgate' : 'aplicação' }
  }).sort((a, b) => a.date < b.date ? 1 : -1)
  const firstWith = type => raw.items.find(i => raw.accounts.some(a => a.itemId === i.id && a.type === type))
  const invItem = raw.items.find(i => raw.investments.some(v => v.itemId === i.id))
  return {
    real: true, syncedAt: raw.to,
    accountLabel: bankAcc.length === 1 ? `${bankName(itemBy.get(bankAcc[0].itemId))} · Conta corrente` : 'Contas correntes',
    investLabel: invItem ? `${bankName(invItem)} · Investimentos` : 'Investimentos',
    connections: raw.items.map(i => {
      const accs = raw.accounts.filter(a => a.itemId === i.id)
      const products = [...new Set(accs.map(a => a.type === 'CREDIT' ? 'Cartão de crédito' : 'Conta corrente'))]
      if (raw.investments.some(v => v.itemId === i.id)) products.push('Investimentos')
      const shown = bankName(i)
      return { id: i.id, name: shown, short: initials(shown), color: i.connector?.primaryColor ? '#' + String(i.connector.primaryColor).replace('#', '') : '#475569', products: products.length ? products : ['Sem contas'], consentUntil: day10(i.consentExpiresAt), status: i.status, updatedAt: day10(i.lastUpdatedAt) }
    }),
    account, cards: cardsOut, invest: { date: raw.to, positions, movements, income },
    hasBank: !!firstWith('BANK'), errors: raw.errors || [],
  }
}
const titleCase = t => String(t || '').toLowerCase().replace(/(^|\s)(\p{L})/gu, (m, a, b) => a + b.toUpperCase())
const day10 = v => v ? String(v).slice(0, 10) : null
