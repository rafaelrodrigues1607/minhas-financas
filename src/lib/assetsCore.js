// Bens: cálculos puros (app e servidor — os avisos de IPVA/IPTU usam o mesmo próximo vencimento)
import { coversMonth, occurrenceDate } from './recurringCore.js'

export const ASSET_KINDS = {
  imovel: { label: 'Imóvel', icon: '🏠', costs: ['Condomínio', 'IPTU', 'Seguro residencial'] },
  veiculo: { label: 'Veículo', icon: '🚗', costs: ['IPVA', 'Seguro', 'Licenciamento'] },
  terreno: { label: 'Terreno', icon: '🌳', costs: ['IPTU'] },
  outro: { label: 'Outro', icon: '📦', costs: [] },
}
export const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
// parcela do cartão: data = vencimento da fatura em que ela cai (dia de vencimento do cartão; sem ele, dia 1)
export function cardInstDate(it, dueDay) {
  if (!it.due_year || !it.due_month) return it.purchase_date || null
  const last = new Date(it.due_year, it.due_month, 0).getDate()
  const d = Math.min(Math.max(1, +dueDay || 1), last)
  return `${it.due_year}-${String(it.due_month).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
// "YOUSE AUTO 15/24"
export const cardInstName = it => it.installment_total > 1 ? `${it.description} ${it.installment_number || '?'}/${it.installment_total}` : it.description
// "fatura nov/2026 · compra 13/10/25"
export function cardInstLabel(it) {
  const p = []
  if (it.due_year && it.due_month) p.push(`fatura ${MES[it.due_month - 1]}/${it.due_year}${it.projected ? ' (prevista)' : ''}`)
  if (it.purchase_date) p.push(`compra ${it.purchase_date.slice(8, 10)}/${it.purchase_date.slice(5, 7)}/${it.purchase_date.slice(2, 4)}`)
  return p.join(' · ')
}
const missing = e => !!e && ['42P01', 'PGRST205', 'PGRST204', '42703'].includes(e.code)
const r2 = v => Math.round(Number(v || 0) * 100) / 100
const ymi = (y, m) => y * 12 + m
const fromI = i => ({ y: Math.floor((i - 1) / 12), m: ((i - 1) % 12) + 1 })
const nowI = () => { const d = new Date(); return ymi(d.getFullYear(), d.getMonth() + 1) }
const pad = n => String(n).padStart(2, '0')

// ── cálculos (puros) ───────────────────────────────────────────────
// valor de um lançamento recorrente nos próximos 12 meses
export function ruleNext12(rule, from = nowI()) {
  let t = 0
  for (let i = from; i < from + 12; i++) { const { y, m } = fromI(i); if (coversMonth(rule, y, m)) t += Number(rule.amount || 0) }
  return r2(t)
}
// próxima data de um lançamento recorrente a partir de hoje (datas que já passaram no mês não contam)
export function ruleNextDate(rule, from = nowI()) {
  const today = new Date().toISOString().slice(0, 10)
  for (let i = from; i < from + 24; i++) {
    const { y, m } = fromI(i)
    if (!coversMonth(rule, y, m)) continue
    const d = occurrenceDate(rule, y, m) || `${y}-${pad(m)}-01`
    if (d >= today) return d
  }
  return null
}
// Custo pelos lançamentos marcados (modo 'tx'): links = [{ date, amount }] das transações e compras do cartão ligadas ao custo.
// Valor de um ano = soma dos 12 meses que terminam no lançamento mais recente (ex.: IPVA de janeiro em 3x).
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
const addYears = (iso, n) => { const y = +iso.slice(0, 4) + n, m = +iso.slice(5, 7), d = Math.min(+iso.slice(8, 10), new Date(y, m, 0).getDate()); return `${y}-${pad(m)}-${pad(d)}` }
export function linksYear(links) {
  const ls = (links || []).filter(l => l.date).sort((a, b) => a.date.localeCompare(b.date))
  if (!ls.length) return { total: 0, items: [] }
  const last = ls[ls.length - 1].date, from = addDays(last, -365)
  const items = ls.filter(l => l.date > from)
  return { total: r2(items.reduce((t, l) => t + Number(l.amount || 0), 0)), items }
}
// texto da data do próximo: "15/04", ou "abr/2027" quando só se sabe o mês
export const nextDueLabel = d => d.noDay ? `${MES[+d.date.slice(5, 7) - 1]}/${d.date.slice(0, 4)}` : `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}`
// custo por ano de um item
export function costAnnual(cost, rules, links = []) {
  if (cost.mode === 'tx') return linksYear(links).total
  if (cost.mode === 'rule') { const r = rules.find(x => String(x.id) === String(cost.recurring_rule_id)); return r ? ruleNext12(r) : 0 }
  if (cost.mode === 'monthly') return r2(Number(cost.amount || 0) * 12)
  return r2(cost.amount)
}
// próximo pagamento de um custo: { date: 'AAAA-MM-DD', amount }
export function costNextDue(cost, rules, today = new Date(), links = []) {
  if (cost.mode === 'tx') {
    const tIso = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`
    const ls = (links || []).filter(l => l.date).sort((a, b) => a.date.localeCompare(b.date))
    // já lançado para frente e ainda não pago (ex.: parcelas do IPVA em Transações); sem dia certo (só o mês), vale o mês todo
    const monthEnd = d => `${d.slice(0, 8)}${pad(new Date(+d.slice(0, 4), +d.slice(5, 7), 0).getDate())}`
    const fut = ls.find(l => l.status !== 'paid' && (l.noDay ? monthEnd(l.date) : l.date) >= tIso)
    if (fut) return { date: fut.date, amount: Number(fut.amount || 0), scheduled: true, noDay: !!fut.noDay }
    if (!ls.length) return null
    // senão: previsão pela mesma época do ano passado (primeiro lançamento do último ciclo + 1 ano)
    const yr = linksYear(ls)
    let d = addYears(yr.items[0].date, 1)
    while (d < tIso) d = addYears(d, 1)
    return { date: d, amount: yr.total, estimated: true, noDay: !!yr.items[0].noDay }
  }
  if (cost.mode === 'rule') {
    const r = rules.find(x => String(x.id) === String(cost.recurring_rule_id)); if (!r) return null
    const d = ruleNextDate(r); return d ? { date: d, amount: Number(r.amount || 0) } : null
  }
  // dia do vencimento em cada mês (dia 31 vira o último dia em meses mais curtos)
  const dayIn = i => { const { y, m } = fromI(i); return Math.min(Math.max(1, cost.due_day || 10), new Date(y, m, 0).getDate()) }
  const ti = ymi(today.getFullYear(), today.getMonth() + 1), td = today.getDate()
  const at = i => { const { y, m } = fromI(i); return `${y}-${pad(m)}-${pad(dayIn(i))}` }
  if (cost.mode === 'monthly') {
    const i = dayIn(ti) >= td ? ti : ti + 1
    return { date: at(i), amount: Number(cost.amount || 0) }
  }
  if (!cost.due_month) return null
  // anual em N vezes a partir do mês (ex.: IPTU 10x de fevereiro a novembro; também a série que começou no ano passado)
  const n = Math.max(1, cost.installments || 1)
  for (const y of [today.getFullYear() - 1, today.getFullYear(), today.getFullYear() + 1]) {
    for (let k = 0; k < n; k++) {
      const i = ymi(y, cost.due_month) + k
      if (i > ti || (i === ti && dayIn(i) >= td)) return { date: at(i), amount: r2(Number(cost.amount || 0) / n), part: n > 1 ? `${k + 1}/${n}` : null }
    }
  }
  return null
}
// financiamento pelo lançamento parcelado: parcela atual, quantas faltam e o valor das que faltam
export function loanInfo(asset, rules) {
  const r = asset.loan_rule_id ? rules.find(x => String(x.id) === String(asset.loan_rule_id)) : null
  if (!r) return asset.loan_balance != null ? { balance: r2(asset.loan_balance), manual: true } : null
  const amt = Number(r.amount || 0), cur = nowI(), start = ymi(r.start_year, r.start_month)
  if (r.mode === 'count' && r.total_count) {
    const k = Math.min(Math.max(cur - start + 1, 0), r.total_count), left = r.total_count - k
    return { rule: r, current: k, total: r.total_count, left, amount: amt, remaining: r2(left * amt), balance: asset.loan_balance != null ? r2(asset.loan_balance) : r2(left * amt), manual: asset.loan_balance != null }
  }
  let left = 0
  if (r.end_date) { const e = ymi(+r.end_date.slice(0, 4), +r.end_date.slice(5, 7)); left = Math.max(0, e - cur) }
  return { rule: r, current: null, total: null, left, amount: amt, remaining: r2(left * amt), balance: asset.loan_balance != null ? r2(asset.loan_balance) : r2(left * amt), manual: asset.loan_balance != null }
}

