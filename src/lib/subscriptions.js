// Detecta assinaturas nas compras da fatura comparando com as faturas anteriores do mesmo cartão (sem IA).
// Assinatura = uma cobrança por mês, mesmo valor (±2%), perto do mesmo dia (±5), em pelo menos 2 dos 3 meses anteriores.
// Nomes conhecidos de assinatura são marcados já na primeira fatura e aceitam mudança de preço (aviso "preço mudou").

const KNOWN = /NETFLIX|SPOTIFY|DEEZER|AMAZON ?PRIME|PRIME ?VIDEO|AMAZONPRIME|GOOGLE|YOUTUBE|APPLE|ITUNES|ICLOUD|DISNEY|HBO|HBOMAX|GLOBOPLAY|PARAMOUNT|STAR ?PLUS|CRUNCHYROLL|MICROSOFT|XBOX|PLAYSTATION|ADOBE|CANVA|DROPBOX|CHATGPT|OPENAI|CLAUDE|ANTHROPIC|SMART ?FIT|SMARTFIT|TOTALPASS|GYMPASS|WELLHUB|ASSINATURA|MENSALIDADE|UBER ?ONE|IFOOD ?CLUB|MELI ?\+|MELI ?MAIS|MELIMAIS|CLARO ?FLEX|SEG ?RESID|SEGURO ?RESID|MERCADO ?PAGO ?ASSIN|DUOLINGO|KINDLE|AUDIBLE|LINKEDIN|NUBANK ?ULTRA/

// Nome sem números, datas e pontuação; mantém o que vem depois do "*" (ex.: "PG *SPOTIFY" → "PG SPOTIFY")
const keyOf = it => String(it.description || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/\d+\s*(DE|\/)\s*\d+/g, ' ').replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 3).join(' ')
const day = it => it.purchase_date ? +String(it.purchase_date).slice(8, 10) : null
const near = (a, b, pct) => Math.abs(a - b) <= Math.max(0.01, Math.abs(b) * pct)
const dayClose = (a, b) => a == null || b == null || Math.min(Math.abs(a - b), 31 - Math.abs(a - b)) <= 5
const eligible = it => Number(it.amount) > 0 && !(Number(it.installment_total) > 1) && (!it.kind || it.kind === 'purchase')

// Compras elegíveis agrupadas por estabelecimento (só quem tem exatamente uma cobrança no mês)
function singles(items) {
  const g = new Map()
  for (const it of items.filter(eligible)) { const k = keyOf(it); if (k) g.set(k, [...(g.get(k) || []), it]) }
  const out = new Map()
  for (const [k, list] of g) if (list.length === 1) out.set(k, list[0])
  return out
}

// items: compras da fatura atual; previous: [compras de m-1, m-2, m-3] (faturas importadas)
export function detectSubscriptions(items, previous) {
  const cur = singles(items)
  const prev = previous.map(singles)
  const known = k => KNOWN.test(k.replace(/ /g, '')) || KNOWN.test(k)
  const flags = new Map()   // id → { prevAmount|null }
  const flagged = new Set() // os próprios itens marcados (não depende de o item ter id)
  for (const [k, it] of cur) {
    const amt = Number(it.amount)
    const hist = prev.map(m => m.get(k)).filter(Boolean)
    // histórico estável: valores parecidos entre si e no mesmo período do mês
    const stable = hist.filter(h => near(Number(h.amount), Number(hist[0].amount), 0.02) && dayClose(day(h), day(hist[0])))
    const sameNow = hist.filter(h => near(amt, Number(h.amount), 0.02) && dayClose(day(it), day(h)))
    if (sameNow.length >= 2 || (known(k) && sameNow.length >= 1)) flags.set(it.id, { prevAmount: null }), flagged.add(it)
    // nome conhecido de assinatura e sem histórico (primeira fatura importada): já marca
    else if (known(k) && !hist.length) flags.set(it.id, { prevAmount: null }), flagged.add(it)
    else if (hist.length && (stable.length >= 2 || known(k)) && near(amt, Number(hist[0].amount), 0.5) && dayClose(day(it), day(hist[0])))
      flags.set(it.id, { prevAmount: Number(hist[0].amount) }), flagged.add(it)   // mesma assinatura com preço novo
  }
  // assinaturas dos meses anteriores que não vieram nesta fatura
  const missing = []
  if (prev[0] && prev[0].size) {
    for (const [k, h] of prev[0]) {
      if (cur.has(k) || items.some(i => keyOf(i) === k)) continue
      const older = prev.slice(1).map(m => m.get(k)).filter(o => o && near(Number(o.amount), Number(h.amount), 0.02) && dayClose(day(o), day(h)))
      if (older.length >= 1) missing.push({ description: h.description, amount: Number(h.amount) })
    }
  }
  const subs = items.filter(i => flagged.has(i))
  const total = Math.round(subs.reduce((a, i) => a + Number(i.amount), 0) * 100) / 100
  return { flags, subs, total, missing, hasHistory: previous.some(p => p.length > 0) }
}

// Previsão de uma fatura ainda não importada: parcelas previstas + assinaturas da última fatura importada (até 3 meses antes).
// cur: itens do mês (só previstos, se a fatura não foi importada); previous: [itens reais de m-1, m-2, m-3]
export function predictInvoice(cur, previous) {
  if (cur.some(i => !i.projected)) return null   // já importada: vale o valor real
  const installments = cur.filter(i => i.projected).reduce((a, i) => a + Number(i.amount), 0)
  const k = previous.findIndex(p => p.length > 0)
  const subs = k < 0 ? 0 : detectSubscriptions(previous[k], previous.slice(k + 1)).total
  const total = Math.round((installments + subs) * 100) / 100
  return total > 0 ? { total, installments: Math.round(installments * 100) / 100, subs } : null
}
