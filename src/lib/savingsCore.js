// "Onde economizar": análise pura (sem banco) dos gastos — assinaturas, categorias acima da média e gastos formiga.
import { expenseLines } from './overview.js'
import { detectSubscriptions, subscriptionKey } from './subscriptions.js'

const r2 = v => Math.round(v * 100) / 100
export const ymKey = (y, m) => `${y}-${String(m).padStart(2, '0')}`
export const shiftYm = (y, m, d) => { const i = y * 12 + (m - 1) + d; return { y: Math.floor(i / 12), m: (i % 12) + 1 } }

// Gastos de cada mês: linhas de despesa (fatura importada vira as compras, cada uma na sua categoria)
// txsByMonth / itemsByMonth: { 'AAAA-MM': [...] }
export function monthLines(txsByMonth, itemsByMonth, keys) {
  const out = {}
  for (const k of keys) out[k] = expenseLines(txsByMonth[k] || [], itemsByMonth[k] || [])
  return out
}

// 1) Categorias acima da sua média: mês escolhido × média dos meses anteriores com gasto
//    só entra quem passou da média em pelo menos 15% e R$ 50
export function categoriesAboveAverage(lines, target, history, cats) {
  const byCat = ls => { const m = new Map(); for (const l of ls || []) { const k = l.category_id == null ? 'none' : String(l.category_id); m.set(k, (m.get(k) || 0) + l.amount) } return m }
  const cur = byCat(lines[target])
  const hist = history.map(k => byCat(lines[k])).filter(m => m.size)
  const name = new Map(cats.map(c => [String(c.id), c]))
  const out = []
  for (const [k, v] of cur) {
    const vals = hist.map(m => m.get(k) || 0)
    if (!vals.length) continue
    const avg = vals.reduce((a, x) => a + x, 0) / vals.length
    const diff = v - avg
    if (avg <= 0 || diff < 50 || v < avg * 1.15) continue
    const c = name.get(k)
    out.push({ id: k, name: c?.name || 'Sem categoria', icon: c?.icon || '•', amount: r2(v), avg: r2(avg), diff: r2(diff), pct: Math.round(diff / avg * 100), months: vals.length })
  }
  return out.sort((a, b) => b.diff - a.diff)
}

// 2) Assinaturas: última fatura importada de cada cartão (detecção que o app já usa nas faturas)
//    + lançamentos recorrentes sem fim em Transações (internet, academia, streaming no débito…)
export function subscriptionsList(itemsByCardMonth, rules, cardName = () => '') {
  const out = []
  for (const [cardId, months] of Object.entries(itemsByCardMonth)) {
    const keys = Object.keys(months).sort().reverse()   // mais recente primeiro
    if (!keys.length) continue
    const [last, ...prev] = keys
    const det = detectSubscriptions(months[last], prev.slice(0, 3).map(k => months[k]))
    for (const it of det.subs) out.push({ key: `card-${cardId}-${subscriptionKey(it)}`, mkey: subscriptionKey(it), name: it.description, monthly: r2(Number(it.amount)), source: `cartão ${cardName(cardId)}`.trim(), kind: 'card' })
  }
  for (const r of rules || []) {
    if (r.active === false || (r.type || 'expense') !== 'expense' || r.total_count || r.end_date) continue
    out.push({ key: `rule-${r.id}`, name: r.description, monthly: r2(Number(r.amount || 0)), source: 'recorrente em Transações', kind: 'rule' })
  }
  return out.filter(s => s.monthly > 0).sort((a, b) => b.monthly - a.monthly)
}

// 3) Gastos formiga: compras pequenas (até R$ 80) e frequentes no mesmo lugar, nos últimos meses
export function antSpending(lines, keys, subsKeys = new Set(), max = 80) {
  const g = new Map()
  for (const k of keys) for (const l of lines[k] || []) {
    if (!(l.amount > 0) || l.amount > max) continue
    const key = subscriptionKey(l)
    if (!key || subsKeys.has(key)) continue
    const o = g.get(key) || { key, name: l.description, count: 0, total: 0, cats: {} }
    o.count++; o.total += l.amount; g.set(key, o)
    const c = l.category_id == null ? 'none' : String(l.category_id); o.cats[c] = (o.cats[c] || 0) + 1
  }
  const months = Math.max(1, keys.length)
  return [...g.values()].filter(o => o.count >= 3).map(({ cats, ...o }) => ({ ...o, catId: Object.entries(cats).sort((a, b) => b[1] - a[1])[0]?.[0] || null, total: r2(o.total), monthly: r2(o.total / months), avgTicket: r2(o.total / o.count) }))
    .sort((a, b) => b.total - a.total)
}

// Simulador: soma do que foi marcado (por mês) e quanto tempo antecipa a meta
export function simulate(picks, goal) {
  const monthly = r2(Object.values(picks).reduce((a, v) => a + (Number(v) || 0), 0))
  const remaining = goal ? Math.max(0, Number(goal.target_amount || 0) - Number(goal.current_amount || 0)) : 0
  return { monthly, yearly: r2(monthly * 12), goalMonths: goal && monthly > 0 && remaining > 0 ? Math.ceil(remaining / monthly) : null, remaining: r2(remaining) }
}
