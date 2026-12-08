// Rendimentos mês a mês: marcos do patrimônio, rendimento por grupo de ativo e aportes x rendimento.
// Funções puras: usam só os extratos já importados (posições, movimentações e proventos).
import { periodReturn } from './invest.js'

const r2 = v => Math.round(Number(v || 0) * 100) / 100
export const MILESTONES = [50000, 100000, 250000, 500000, 1000000]
export const ymOf = d => String(d).slice(0, 7)
export const addMonths = (ym, n) => { const d = new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
const brl = m => (m.currency || 'BRL') === 'BRL'
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
// grupos que entram na divisão (o Time Deposit é em dólar: os aportes em US$ não batem com o valor em R$)
const SPLIT_PRODUCTS = ['tesouro', 'renda_fixa', 'renda_variavel', 'previdencia']

// Retratos de posição por data: total e valor de cada grupo/ativo
export function snapshotsOf(allPositions = []) {
  const by = new Map()
  for (const p of allPositions) {
    const d = p.snapshot_date; if (!d) continue
    const s = by.get(d) || { date: d, total: 0, byProduct: {}, items: {} }
    const g = Number(p.gross || 0), name = p.asset_group || p.asset
    s.total += g
    s.byProduct[p.product] = (s.byProduct[p.product] || 0) + g
    const k = `${p.product}|${name}`
    s.items[k] = { product: p.product, name, gross: (s.items[k]?.gross || 0) + g }
    by.set(d, s)
  }
  const list = [...by.values()].map(s => ({ ...s, total: r2(s.total) })).sort((a, b) => a.date < b.date ? -1 : 1)
  // extrato de posição de um produto só (ex.: previdência) vira um retrato parcial: completa com os outros produtos do retrato anterior
  for (let i = 1; i < list.length; i++) {
    const prev = list[i - 1], cur = list[i]
    const missing = Object.keys(prev.byProduct).filter(p => !(p in cur.byProduct))
    if (!missing.length || cur.total >= prev.total * 0.6) continue
    for (const p of missing) {
      cur.byProduct[p] = prev.byProduct[p]
      for (const [k, it] of Object.entries(prev.items)) if (it.product === p) cur.items[k] = it
    }
    cur.total = r2(Object.values(cur.byProduct).reduce((a, v) => a + v, 0)); cur.completed = true
  }
  return list
}

// Valor estimado da carteira inteira numa data: retrato de posição mais próximo ± aplicações/resgates entre as datas
function estimateAt(date, snaps, movements) {
  if (!snaps.length) return null
  const t = d => new Date(d + 'T12:00:00Z').getTime()
  const near = [...snaps].sort((a, b) => Math.abs(t(a.date) - t(date)) - Math.abs(t(b.date) - t(date)))[0]
  const lo = near.date < date ? near.date : date, hi = near.date < date ? date : near.date
  const f = movements.filter(m => brl(m) && m.date > lo && m.date <= hi).reduce((a, m) => a + Number(m.amount), 0)
  return { value: near.date < date ? near.total + f : near.total - f, days: Math.abs(t(near.date) - t(date)) / 864e5 }
}
const dayBefore = d => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10) }
// Extrato de movimentações curto traz um "patrimônio" só dos produtos que se mexeram no período.
// Só vale o extrato cujo saldo inicial e final batem com a carteira inteira (estimada pelos retratos de posição).
export function fullStatements(statements, snaps, movements) {
  if (!snaps.length) return statements
  const ok = (v, date) => {
    if (v == null) return true
    const e = estimateAt(date, snaps, movements); if (!e || !(e.value > 0) || e.days > 90) return true
    return Math.abs(Number(v) - e.value) / e.value <= 0.1 + 0.01 * (e.days / 30)
  }
  return statements.filter(st => st.kind !== 'movimentacoes' || (ok(st.final_total, st.end_date) && (!st.start_date || ok(st.initial_total, dayBefore(st.start_date)))))
}

// Rendimento dos extratos de movimentações de um mês só (o mesmo cálculo da lista por mês)
export function statementMonths(statements, movements, snaps = []) {
  const out = {}
  for (const st of fullStatements(statements, snaps, movements).filter(x => x.kind === 'movimentacoes' && x.start_date && x.end_date && ymOf(x.start_date) === ymOf(x.end_date))) {
    const ret = periodReturn(st, movements); if (ret == null) continue
    const flows = r2(movements.filter(m => brl(m) && m.institution === st.institution && m.date >= st.start_date && m.date <= st.end_date).reduce((a, m) => a + Number(m.amount), 0))
    const k = ymOf(st.start_date), o = out[k] || (out[k] = { ret: 0, flows: 0, parts: 0, start: st.start_date, initial: Number(st.initial_total), end: st.end_date, final: Number(st.final_total) })
    o.ret = r2(o.ret + ret); o.flows = r2(o.flows + flows); o.parts++
    if (st.start_date <= o.start) { o.start = st.start_date; o.initial = Number(st.initial_total) }
    if (st.end_date >= o.end) { o.end = st.end_date; o.final = Number(st.final_total) }
  }
  return out
}

// Rendimento de cada grupo entre o último retrato antes do mês e o último retrato dentro do mês:
// valor final − valor inicial − (aplicações − resgates do grupo no período). Sem os dois retratos, null.
// partial: sem retrato do mês anterior, usa o primeiro retrato do próprio mês (só um trecho do mês)
export function groupSplit(ym, snaps, movements, income = [], { partial = false } = {}) {
  const first = `${ym}-01`
  const end = [...snaps].reverse().find(s => ymOf(s.date) === ym)
  if (!end) return null
  let start = [...snaps].reverse().find(s => s.date < first), isPartial = false
  // o retrato inicial precisa ser do mês anterior (senão o período mistura vários meses)
  if (!start || ymOf(start.date) !== addMonths(ym, -1)) {
    if (!partial) return null
    start = snaps.find(s => ymOf(s.date) === ym && s.date < end.date)
    if (!start) return null
    isPartial = true
  }
  const flows = movements.filter(m => brl(m) && m.date > start.date && m.date <= end.date)
  const groups = SPLIT_PRODUCTS.filter(p => (start.byProduct[p] || 0) || (end.byProduct[p] || 0) || flows.some(m => m.product === p)).map(p => {
    const fl = flows.filter(m => m.product === p)
    const flowTotal = r2(fl.reduce((a, m) => a + Number(m.amount), 0))
    const names = new Set([...Object.values(start.items), ...Object.values(end.items)].filter(i => i.product === p).map(i => i.name))
    const used = new Set()
    const items = [...names].map(name => {
      const s0 = start.items[`${p}|${name}`]?.gross || 0, s1 = end.items[`${p}|${name}`]?.gross || 0
      const mine = fl.filter(m => !used.has(m) && (norm(m.asset) === norm(name) || norm(m.asset_group) === norm(name)))
      mine.forEach(m => used.add(m))
      const f = mine.reduce((a, m) => a + Number(m.amount), 0)
      return { name, start: r2(s0), end: r2(s1), flows: r2(f), ret: r2(s1 - s0 - f) }
    })
    // aplicações/resgates sem ativo correspondente no retrato ficam numa linha própria, para o total do grupo fechar
    const loose = r2(fl.filter(m => !used.has(m)).reduce((a, m) => a + Number(m.amount), 0))
    if (Math.abs(loose) >= 0.01) items.push({ name: 'Aplicações/resgates sem ativo no extrato', start: 0, end: 0, flows: loose, ret: r2(-loose), loose: true })
    const s0 = r2(start.byProduct[p] || 0), s1 = r2(end.byProduct[p] || 0)
    const price = r2(s1 - s0 - flowTotal)
    const inc = p === 'renda_variavel' ? r2(income.filter(i => isPartial ? String(i.date) > start.date && String(i.date) <= end.date : ymOf(i.date) === ym).reduce((a, i) => a + Number(i.amount || 0), 0)) : 0
    items.sort((a, b) => Math.abs(b.ret) - Math.abs(a.ret))
    return { product: p, start: s0, end: s1, flows: flowTotal, price, income: inc, ret: r2(price + inc), pct: s0 > 0 ? (price + inc) / s0 : null, items }
  })
  return { start: start.date, end: end.date, partial: isPartial, groups, total: r2(groups.reduce((a, g) => a + g.ret, 0)) }
}

// Patrimônio investido no fim de um mês: o dado mais recente do mês (retrato de posição ou fim do extrato de movimentações)
export function patrimonyPoints(snaps, statements, movements = []) {
  const pts = snaps.map(s => ({ date: s.date, value: s.total }))
  for (const st of fullStatements(statements, snaps, movements)) if (st.kind === 'movimentacoes' && st.end_date && st.final_total != null) pts.push({ date: st.end_date, value: Number(st.final_total) })
  return pts.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
}
export function patrimonyAt(ym, points) {
  const p = [...points].reverse().find(x => ymOf(x.date) <= ym)
  return p ? { ...p, exact: ymOf(p.date) === ym } : null
}

export function nextMilestone(v) {
  const m = MILESTONES.find(x => x > v)
  return m || Math.ceil((v + 1) / 1000000) * 1000000
}
// marco cruzado num mês: o valor anterior ao mês estava abaixo e o do fim do mês ficou acima
export function crossedIn(ym, points) {
  const now = patrimonyAt(ym, points), before = [...points].reverse().find(x => ymOf(x.date) < ym)
  if (!now?.exact || !before) return null
  const all = [...MILESTONES]; for (let m = 2000000; m <= now.value; m += 1000000) all.push(m)
  return all.filter(m => before.value < m && now.value >= m).pop() || null
}

// Série mês a mês: aporte líquido (aplicações − resgates em R$) e rendimento (extrato do mês, ou soma dos grupos) + proventos
// splitSnaps: retratos usados no rendimento pela base (bruto ou líquido); snaps (bruto) validam os extratos
export function monthSeries(statements, movements, snaps, income = [], splitSnaps = snaps) {
  const stm = statementMonths(statements, movements, snaps)
  const cache = {}
  const yieldInfo = ym => {
    if (ym in cache) return cache[ym]
    const inc = r2(income.filter(i => ymOf(i.date) === ym).reduce((a, i) => a + Number(i.amount || 0), 0))
    // 1º a base toda (posições do fim do mês e do mês anterior + todas as movimentações); 2º estimativa pelo extrato de movimentações
    const sp = groupSplit(ym, splitSnaps, movements, income)
    if (sp) return (cache[ym] = { value: sp.total, source: 'base' })
    const base = stm[ym]?.ret
    return (cache[ym] = base == null ? null : { value: r2(base + inc), source: 'extrato' })
  }
  const aporteOf = ym => r2(movements.filter(m => brl(m) && ymOf(m.date) === ym).reduce((a, m) => a + Number(m.amount), 0))
  return { yieldOf: ym => yieldInfo(ym)?.value ?? null, sourceOf: ym => yieldInfo(ym)?.source || null, aporteOf, incomeOf: ym => r2(income.filter(i => ymOf(i.date) === ym).reduce((a, i) => a + Number(i.amount || 0), 0)), statementOf: ym => stm[ym] || null }
}

// Médias dos últimos n meses com rendimento conhecido até o mês (inclusive)
export function averages(ym, series, n = 6) {
  const months = []
  for (let i = 0, k = ym; i < 24 && months.length < n; i++, k = addMonths(k, -1)) if (series.yieldOf(k) != null) months.push(k)
  if (!months.length) return null
  const ap = r2(months.reduce((a, k) => a + series.aporteOf(k), 0) / months.length)
  const y = r2(months.reduce((a, k) => a + series.yieldOf(k), 0) / months.length)
  return { months, aporte: ap, yield: y, coverage: ap > 0 ? y / ap : null }
}

// Quando chega ao próximo marco no ritmo médio (aporte + rendimento por mês)
export function forecast(value, avg, fromYm) {
  if (!avg) return null
  const rate = avg.aporte + avg.yield, target = nextMilestone(value)
  if (rate <= 0) return { target, months: null }
  const months = Math.ceil((target - value) / rate)
  return { target, months, ym: addMonths(fromYm, months) }
}

// Avisos para o sininho: marco cruzado no dado mais recente e o primeiro mês em que o rendimento alcança o aporte médio
export function milestoneAlerts(points, series) {
  const out = []
  if (points.length >= 2) {
    const last = points[points.length - 1], prev = [...points].reverse().find(p => p.date < last.date)
    const all = [...MILESTONES]; for (let m = 2000000; m <= last.value; m += 1000000) all.push(m)
    const m = prev && all.filter(x => prev.value < x && last.value >= x).pop()
    if (m) out.push({ kind: 'invest_milestone', tag: `invest-marco-${m}`, title: `🎉 Você passou dos ${m >= 1000000 ? `R$ ${m / 1000000} milhão${m > 1000000 ? 'ões' : ''}` : `R$ ${m / 1000} mil`} investidos!`, body: `Seus investimentos somaram ${last.value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}. Veja quanto falta para o próximo marco.` })
  }
  const lastYm = points.length ? ymOf(points[points.length - 1].date) : null
  if (lastYm) {
    for (const ym of [lastYm, addMonths(lastYm, -1)]) {
      const y = series.yieldOf(ym), avg = averages(addMonths(ym, -1), series)
      if (y != null && avg?.aporte > 0 && y >= avg.aporte) {
        out.push({ kind: 'invest_milestone', tag: 'invest-magica-primeira', title: '✨ Mês da mágica!', body: `Seus investimentos renderam ${y.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}, mais que o seu aporte médio de ${avg.aporte.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}.` })
        break
      }
    }
  }
  return out
}

// ── Valor líquido (depois de IR e IOF) ──
// CDB: o extrato de posição já traz o líquido. Tesouro: IR estimado pela tabela regressiva sobre o ganho
// (22,5% até 180 dias, 20% até 360, 17,5% até 720, 15% depois) e IOF regressivo nos primeiros 30 dias.
// Renda variável e previdência ficam no bruto (IR só na venda / no resgate, com regras próprias).
const IOF = [96, 93, 90, 86, 83, 80, 76, 73, 70, 66, 63, 60, 56, 53, 50, 46, 43, 40, 36, 33, 30, 26, 23, 20, 16, 13, 10, 6, 3, 0]
export function irRate(days) { return days <= 180 ? 0.225 : days <= 360 ? 0.2 : days <= 720 ? 0.175 : 0.15 }
export function netOf(p) {
  const gross = Number(p.gross || 0)
  if (p.net != null && Number(p.net) > 0) return { value: Number(p.net), kind: 'extrato' }
  if (p.product !== 'tesouro' && p.product !== 'renda_fixa') return { value: gross, kind: 'bruto' }
  const inv = Number(p.invested || 0)
  if (!(inv > 0) || !p.application_date || !p.snapshot_date) return { value: gross, kind: 'sem_dado' }
  const gain = gross - inv
  if (gain <= 0) return { value: gross, kind: 'estimado' }
  const days = Math.max(0, Math.round((new Date(p.snapshot_date + 'T12:00:00Z') - new Date(p.application_date + 'T12:00:00Z')) / 864e5))
  const iof = days < 30 ? gain * IOF[days] / 100 : 0
  const ir = (gain - iof) * irRate(days)
  return { value: r2(gross - iof - ir), kind: 'estimado' }
}
// posições com o valor líquido no lugar do bruto (para reaproveitar os mesmos cálculos)
export function withNet(positions = []) {
  return positions.map(p => { const n = netOf(p); return { ...p, gross: n.value, gross_raw: p.gross, net_kind: n.kind } })
}
export const hasEstimatedNet = positions => positions.some(p => p.product === 'tesouro' && (p.net == null || !(Number(p.net) > 0)))
