// Número mágico dos FIIs: quantas cotas fazem o rendimento de um mês comprar uma cota nova.
// número mágico = cotação ÷ rendimento por cota (arredondado para cima).
// Cotação: valor ÷ quantidade do último extrato de posição. Rendimento por cota: proventos importados (kind 'rendimento').
const r2 = v => Math.round(Number(v || 0) * 100) / 100
// ticker do provento pode vir como "ITUB4F" (fracionário) ou em outra caixa
export const tickerKey = t => String(t || '').toUpperCase().trim().replace(/F$/, '')
const isFiiTicker = t => /^[A-Z]{4}11$/.test(t)

export function magicNumbers(positions = [], income = [], { basis = 'last' } = {}) {
  const byTicker = new Map()
  for (const p of positions) {
    if (p.product !== 'renda_variavel') continue
    const k = tickerKey(p.asset_group || p.asset)
    const o = byTicker.get(k) || { ticker: k, qty: 0, gross: 0, date: p.snapshot_date }
    o.qty += Number(p.quantity || 0); o.gross += Number(p.gross || 0)
    byTicker.set(k, o)
  }
  const out = []
  for (const o of byTicker.values()) {
    if (!isFiiTicker(o.ticker) || !(o.qty > 0) || !(o.gross > 0)) continue
    // pagamentos mensais de rendimento (FII), do mais novo para o mais antigo
    const pays = income.filter(i => tickerKey(i.asset) === o.ticker && i.kind === 'rendimento' && Number(i.quantity) > 0 && Number(i.amount) > 0)
      .map(i => ({ date: String(i.date), perCota: Number(i.amount) / Number(i.quantity) }))
      .sort((a, b) => a.date < b.date ? 1 : -1)
    if (!pays.length) continue
    const last6 = pays.slice(0, 6)
    const perCota = basis === 'avg' ? last6.reduce((a, p) => a + p.perCota, 0) / last6.length : pays[0].perCota
    const price = o.gross / o.qty
    const magic = Math.ceil(price / perCota - 1e-9)
    const missing = Math.max(0, magic - o.qty)
    out.push({
      ticker: o.ticker, qty: o.qty, price: r2(price), date: o.date, perCota, lastPay: pays[0], payments: last6.length,
      magic, reached: o.qty >= magic, missing, cost: r2(missing * price),
      monthly: r2(o.qty * perCota), shareOfCota: (o.qty * perCota) / price, progress: Math.min(1, o.qty / magic),
      magicLast: Math.ceil(price / pays[0].perCota - 1e-9), magicAvg: Math.ceil(price / (last6.reduce((a, p) => a + p.perCota, 0) / last6.length) - 1e-9),
    })
  }
  return out.sort((a, b) => (b.reached - a.reached) || (b.progress - a.progress))
}

// Meses até chegar ao número mágico aportando `monthly` por mês neste fundo (cotas inteiras; sobra fica para o mês seguinte)
export function monthsToMagic(f, monthly, reinvest = true) {
  if (f.reached) return 0
  let c = f.qty, cash = 0
  for (let m = 1; m <= 600; m++) {
    cash += monthly + (reinvest ? c * f.perCota : 0)
    const n = Math.floor(cash / f.price); c += n; cash -= n * f.price
    if (c >= f.magic) return m
  }
  return null
}
