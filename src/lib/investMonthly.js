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
  return [...by.values()].map(s => ({ ...s, total: r2(s.total) })).sort((a, b) => a.date < b.date ? -1 : 1)
}

// Rendimento dos extratos de movimentações de um mês só (o mesmo cálculo da lista por mês)
export function statementMonths(statements, movements) {
  const out = {}
  for (const st of statements.filter(x => x.kind === 'movimentacoes' && x.start_date && x.end_date && ymOf(x.start_date) === ymOf(x.end_date))) {
    const ret = periodReturn(st, movements); if (ret == null) continue
    const k = ymOf(st.start_date), o = out[k] || (out[k] = { ret: 0, end: st.end_date, final: Number(st.final_total) })
    o.ret = r2(o.ret + ret)
    if (st.end_date >= o.end) { o.end = st.end_date; o.final = Number(st.final_total) }
  }
  return out
}

// Rendimento de cada grupo entre o último retrato antes do mês e o último retrato dentro do mês:
// valor final − valor inicial − (aplicações − resgates do grupo no período). Sem os dois retratos, null.
export function groupSplit(ym, snaps, movements, income = []) {
  const first = `${ym}-01`
  const end = [...snaps].reverse().find(s => ymOf(s.date) === ym)
  const start = [...snaps].reverse().find(s => s.date < first)
  if (!end || !start) return null
  // o retrato inicial precisa ser do mês anterior (senão o período mistura vários meses)
  if (ymOf(start.date) !== addMonths(ym, -1)) return null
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
    const inc = p === 'renda_variavel' ? r2(income.filter(i => ymOf(i.date) === ym).reduce((a, i) => a + Number(i.amount || 0), 0)) : 0
    items.sort((a, b) => Math.abs(b.ret) - Math.abs(a.ret))
    return { product: p, start: s0, end: s1, flows: flowTotal, price, income: inc, ret: r2(price + inc), pct: s0 > 0 ? (price + inc) / s0 : null, items }
  })
  return { start: start.date, end: end.date, groups, total: r2(groups.reduce((a, g) => a + g.ret, 0)) }
}

// Patrimônio investido no fim de um mês: o dado mais recente do mês (retrato de posição ou fim do extrato de movimentações)
export function patrimonyPoints(snaps, statements) {
  const pts = snaps.map(s => ({ date: s.date, value: s.total }))
  for (const st of statements) if (st.kind === 'movimentacoes' && st.end_date && st.final_total != null) pts.push({ date: st.end_date, value: Number(st.final_total) })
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
export function monthSeries(statements, movements, snaps, income = []) {
  const stm = statementMonths(statements, movements)
  const cache = {}
  const yieldOf = ym => {
    if (ym in cache) return cache[ym]
    const inc = r2(income.filter(i => ymOf(i.date) === ym).reduce((a, i) => a + Number(i.amount || 0), 0))
    let base = stm[ym]?.ret
    if (base == null) { const sp = groupSplit(ym, snaps, movements, []); base = sp ? sp.total : null }
    return (cache[ym] = base == null ? null : r2(base + inc))
  }
  const aporteOf = ym => r2(movements.filter(m => brl(m) && ymOf(m.date) === ym).reduce((a, m) => a + Number(m.amount), 0))
  return { yieldOf, aporteOf, incomeOf: ym => r2(income.filter(i => ymOf(i.date) === ym).reduce((a, i) => a + Number(i.amount || 0), 0)), statementOf: ym => stm[ym] || null }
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
