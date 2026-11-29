// Visão geral: números, frases do resumo, destaques e vencimentos (tudo calculado, sem IA)
import { MONTH_NAMES } from './format.js'
import { todayIso, daysLate } from './notifications.js'

const brl = v => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0)
const r2 = v => Math.round(Number(v || 0) * 100) / 100
const amt = t => Number(t.amount_actual) || 0
export const monthName = m => MONTH_NAMES[m - 1].toLowerCase()
export const prevOf = (y, m) => (m === 1 ? [y - 1, 12] : [y, m - 1])

// Totais do mês separando pago e pendente
export function totals(txs) {
  const t = { income: 0, expense: 0, investment: 0, paid: { income: 0, expense: 0, investment: 0 } }
  for (const tx of txs) {
    if (!(tx.type in t.paid)) continue
    t[tx.type] += amt(tx)
    if (tx.status === 'paid') t.paid[tx.type] += amt(tx)
  }
  for (const k of ['income', 'expense', 'investment']) { t[k] = r2(t[k]); t.paid[k] = r2(t.paid[k]) }
  t.leftover = r2(t.income - t.expense - t.investment)
  t.available = r2(t.paid.income - t.paid.expense - t.paid.investment)
  t.pendingExpense = r2(t.expense - t.paid.expense)
  return t
}

// Quanto do mês já passou (0–1): mês atual pelo dia de hoje, passado = 1, futuro = 0
export function monthElapsed(year, month, today = todayIso()) {
  const [ty, tm, td] = today.split('-').map(Number)
  if (year * 12 + month < ty * 12 + tm) return 1
  if (year * 12 + month > ty * 12 + tm) return 0
  return td / new Date(year, month, 0).getDate()
}

// Despesas por categoria; a linha do cartão com fatura importada é trocada pelas compras (cada uma na sua categoria)
export function expenseLines(txs, invoiceItems = []) {
  const byCard = new Map()
  for (const it of invoiceItems) {
    const k = String(it.card_id)
    if (!byCard.has(k)) byCard.set(k, [])
    byCard.get(k).push(it)
  }
  const out = []
  for (const tx of txs) {
    if (tx.type !== 'expense') continue
    const items = tx.card_id ? byCard.get(String(tx.card_id)) : null
    if (items && items.length) {
      for (const it of items) out.push({ description: it.description, amount: Number(it.amount) || 0, category_id: it.category_id ?? tx.category_id ?? null, card: true, date: it.purchase_date || null, cardName: tx.description })
      byCard.delete(String(tx.card_id)) // a mesma fatura só entra uma vez
    } else out.push({ description: tx.description, amount: amt(tx), category_id: tx.category_id ?? null, card: false, date: tx.transaction_date || null })
  }
  return out
}

export function byCategory(lines, cats) {
  const name = new Map(cats.map(c => [String(c.id), c]))
  const acc = new Map()
  for (const l of lines) {
    const k = l.category_id == null ? 'none' : String(l.category_id)
    const c = name.get(k)
    const o = acc.get(k) || { id: k, name: c ? c.name : 'Sem categoria', icon: c?.icon || '•', amount: 0 }
    o.amount += l.amount
    acc.set(k, o)
  }
  return [...acc.values()].map(o => ({ ...o, amount: r2(o.amount) })).filter(o => o.amount > 0).sort((a, b) => b.amount - a.amount)
}

// Top N categorias + "Outras", com a variação contra o mês anterior
export function categoryRows(cur, prev, n = 5) {
  const prevMap = new Map(prev.map(p => [p.id, p.amount]))
  const rows = cur.slice(0, n).map(c => ({ ...c, prev: prevMap.get(c.id) ?? 0 }))
  const rest = cur.slice(n)
  if (rest.length) {
    const restIds = new Set(rest.map(r => r.id))
    rows.push({ id: 'others', name: `Outras (${rest.length})`, icon: '…', amount: r2(rest.reduce((a, r) => a + r.amount, 0)), prev: r2(prev.filter(p => restIds.has(p.id)).reduce((a, p) => a + p.amount, 0)) })
  }
  return rows.map(r => ({ ...r, delta: r.prev > 0 ? (r.amount - r.prev) / r.prev : null }))
}

// Vencimentos: despesas pendentes atrasadas (até 30 dias) e dos próximos 7 dias
export function upcomingList(txs, cards = [], imported = new Set(), today = todayIso()) {
  return txs.filter(t => t.transaction_date).map(t => {
    const late = daysLate(today, t.transaction_date)
    const card = t.card_id ? cards.find(c => String(c.id) === String(t.card_id)) : null
    const [y, m] = t.transaction_date.split('-').map(Number)
    const when = late > 0 ? `atrasada há ${late} ${late === 1 ? 'dia' : 'dias'}` : late === 0 ? 'vence hoje' : late === -1 ? 'vence amanhã' : `vence em ${-late} dias`
    return { tx: t, late, card, year: y, month: m, name: card ? card.name : t.description, when, notImported: !!card && !imported.has(`${card.id}@${y}-${m}`) }
  }).filter(u => u.late <= 30 && u.late >= -7).sort((a, b) => b.late - a.late)
}

const pctTxt = v => `${Math.round(Math.abs(v) * 100)}%`

// Resumo do mês em frases
export function summarySentences({ year, month, t, prevT, catRows, upcoming, targetInvest, elapsed, today = todayIso() }) {
  const out = []
  const [ty, tm, td] = today.split('-').map(Number)
  const isCurrent = ty === year && tm === month
  const isPast = year * 12 + month < ty * 12 + tm
  const mn = monthName(month)
  if (!t.income && !t.expense && !t.investment) return [`Ainda não há lançamentos em ${mn}.`]

  if (isCurrent) {
    const left = new Date(year, month, 0).getDate() - td
    out.push(left === 0 ? `Hoje é o último dia de ${mn}.` : `Faltam ${left} ${left === 1 ? 'dia' : 'dias'} para fechar ${mn}.`)
  } else if (isPast) out.push(`${MONTH_NAMES[month - 1]} de ${year} fechou com ${t.leftover >= 0 ? 'sobra' : 'falta'} de ${brl(Math.abs(t.leftover))}.`)
  else out.push(`Planejamento de ${mn} de ${year}.`)

  if (t.expense > 0 && !isPast) {
    const paidPct = t.paid.expense / t.expense
    let s = `Você já pagou ${pctTxt(paidPct)} das despesas`
    if (t.pendingExpense > 0) {
      s += ` e ainda faltam ${brl(t.pendingExpense)}`
      const next = upcoming.find(u => u.late <= 0 && u.year === year && u.month === month)
      if (next) s += ` (próximo: ${next.name}, ${next.when.replace('vence ', '')})`
    }
    out.push(s + '.')
  }
  const lateOnes = upcoming.filter(u => u.late > 0)
  if (lateOnes.length) out.push(`⚠️ ${lateOnes.length === 1 ? `${lateOnes[0].name} está atrasada` : `${lateOnes.length} contas estão atrasadas`}.`)

  if (prevT && prevT.expense > 0 && t.expense > 0 && (isPast || elapsed >= 0.5)) {
    const d = (t.expense - prevT.expense) / prevT.expense
    if (Math.abs(d) >= 0.03) {
      let s = `Gastou ${pctTxt(d)} ${d < 0 ? 'a menos' : 'a mais'} que em ${monthName(prevOf(year, month)[1])}`
      const driver = [...catRows].filter(c => c.id !== 'others' && c.id !== 'none' && c.prev > 0).sort((a, b) => d < 0 ? (a.amount - a.prev) - (b.amount - b.prev) : (b.amount - b.prev) - (a.amount - a.prev))[0]
      if (driver && Math.sign(driver.amount - driver.prev) === Math.sign(d)) s += `, puxado por ${driver.name}`
      out.push(s + '.')
    } else out.push(`Os gastos estão parecidos com os de ${monthName(prevOf(year, month)[1])}.`)
  }

  if (t.income > 0) {
    const ip = t.investment / t.income * 100
    if (t.investment > 0) out.push(`Investiu ${brl(t.investment)} (${ip.toFixed(0)}% da receita) ${ip >= targetInvest ? `e bateu a meta de ${targetInvest}% 🎯` : `— a meta é ${targetInvest}%`}.`)
    else out.push(`Nenhum investimento lançado ainda (meta de ${targetInvest}% da receita).`)
  }
  if (!isPast && t.income > 0) out.push(t.leftover >= 0 ? `Se tudo sair como previsto, sobram ${brl(t.leftover)} no fim do mês.` : `Pelo previsto, faltam ${brl(-t.leftover)} para fechar o mês.`)
  return out
}

// Destaques curtos (até 3)
export function highlights({ lines, catRows, recurringMonthly, streak, t }) {
  const out = []
  const top = [...lines].sort((a, b) => b.amount - a.amount)[0]
  if (top && top.amount > 0) out.push({ icon: '🏷️', text: `Maior gasto: ${top.description} ${brl(top.amount)}${top.card ? ' (no cartão)' : ''}` })
  const up = catRows.filter(c => c.id !== 'others' && c.delta != null && c.delta >= 0.15 && c.amount - c.prev >= 100).sort((a, b) => (b.amount - b.prev) - (a.amount - a.prev))[0]
  const down = catRows.filter(c => c.id !== 'others' && c.delta != null && c.delta <= -0.15 && c.prev - c.amount >= 100).sort((a, b) => (b.prev - b.amount) - (a.prev - a.amount))[0]
  if (streak >= 2) out.push({ icon: '🔥', text: `${streak} meses seguidos fechando no azul` })
  if (down) out.push({ icon: '📉', text: `${down.name}: ${brl(down.prev - down.amount)} a menos que no mês passado` })
  else if (up) out.push({ icon: '📈', text: `${up.name}: ${brl(up.amount - up.prev)} a mais que no mês passado` })
  if (recurringMonthly > 0 && out.length < 3) out.push({ icon: '🔁', text: `Contas recorrentes somam ${brl(recurringMonthly)} por mês${t.income > 0 ? ` (${Math.round(recurringMonthly / t.income * 100)}% da receita)` : ''}` })
  return out.slice(0, 3)
}

// Meses seguidos com saldo positivo, terminando no mês anterior ao escolhido (o mês atual ainda não fechou)
export function positiveStreak(balances, year, month) {
  const map = new Map(balances.map(b => [b.year * 12 + b.month, Number(b.balance)]))
  let n = 0, i = year * 12 + month - 1
  while (map.has(i) && map.get(i) > 0) { n++; i-- }
  return n
}

// Dados enviados para a análise da IA (só números e nomes, nada de conta bancária)
export function aiFacts({ year, month, t, prevT, catRows, upcoming, lines, targets, sentences }) {
  return {
    mes: `${MONTH_NAMES[month - 1]} ${year}`,
    totais: { receita: t.income, despesas: t.expense, investido: t.investment, sobra_prevista: t.leftover, despesas_pagas: t.paid.expense, despesas_pendentes: t.pendingExpense },
    mes_anterior: prevT ? { receita: prevT.income, despesas: prevT.expense, investido: prevT.investment } : null,
    metas_pct_da_receita: targets,
    categorias: catRows.map(c => ({ categoria: c.name, valor: c.amount, mes_anterior: c.prev })),
    maiores_gastos: [...lines].sort((a, b) => b.amount - a.amount).slice(0, 8).map(l => ({ descricao: l.description, valor: r2(l.amount) })),
    vencimentos: upcoming.slice(0, 8).map(u => ({ conta: u.name, situacao: u.when, valor: amt(u.tx) })),
    resumo_automatico: sentences,
  }
}
