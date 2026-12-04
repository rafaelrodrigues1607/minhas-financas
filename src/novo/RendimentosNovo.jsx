import React, { useEffect, useState } from 'react'
import { T, makeS } from '../lib/theme.js'
import { fmt, MONTHS } from '../lib/format.js'
import { PRODUCTS, periodReturn } from '../lib/invest.js'
import { useBackClose } from '../lib/backstack.js'

// Rendimentos dos investimentos (visual novo): só com os extratos já importados (posição e movimentações)
const r2 = v => Math.round(Number(v || 0) * 100) / 100
const dm = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const dmy = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const monthLabel = ym => `${MONTHS[+ym.slice(5, 7) - 1]}/${ym.slice(0, 4)}`
const pctTxt = (a, b) => b ? `${(a / b * 100).toFixed(1).replace('.', ',').replace('-', '−')}%` : ''
const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v))
const signedN = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Ganho de cada ativo da posição: valor de hoje − aplicado. Sem aplicado na posição (ações), usa o que foi pago nas compras.
// Proventos (dividendos, JCP, rendimentos de FII) entram no ganho do ativo de mesmo ticker.
export function gainsByAsset(positions, movements, income = []) {
  const incOf = name => r2(income.filter(i => i.asset === name).reduce((a, i) => a + Number(i.amount || 0), 0))
  const groups = new Map()
  for (const p of positions) {
    const k = `${p.product}|${p.asset_group || p.asset}`
    const g = groups.get(k) || { product: p.product, name: p.asset_group || p.asset, gross: 0, invested: 0, hasInvested: true, count: 0 }
    g.gross += Number(p.gross || 0); g.count++
    if (p.invested == null || Number(p.invested) === 0) g.hasInvested = false; else g.invested += Number(p.invested)
    groups.set(k, g)
  }
  const classes = {}
  for (const g of groups.values()) {
    let invested = null, source = 'aplicado'
    if (g.hasInvested) invested = g.invested
    else if (g.product === 'renda_variavel') {
      const net = movements.filter(m => m.product === g.product && m.asset === g.name && (m.currency || 'BRL') === 'BRL').reduce((a, m) => a + Number(m.amount), 0)
      if (net > 0) { invested = net; source = 'comprado' }
    }
    const inc = g.product === 'renda_variavel' ? incOf(g.name) : 0
    const price = invested == null ? null : r2(g.gross - invested)
    const item = { ...g, gross: r2(g.gross), invested: invested == null ? null : r2(invested), price, income: inc, gain: price == null ? null : r2(price + inc), source }
    ;(classes[g.product] ||= { k: g.product, items: [] }).items.push(item)
  }
  return Object.keys(PRODUCTS).filter(k => classes[k]).map(k => {
    const c = classes[k]
    const known = c.items.filter(i => i.gain != null)
    c.items.sort((a, b) => (b.gain == null ? -Infinity : Math.abs(b.gain)) - (a.gain == null ? -Infinity : Math.abs(a.gain)))
    return { ...c, gross: r2(c.items.reduce((a, i) => a + i.gross, 0)), invested: r2(known.reduce((a, i) => a + i.invested, 0)), gain: known.length ? r2(known.reduce((a, i) => a + i.gain, 0)) : null,
      price: known.length ? r2(known.reduce((a, i) => a + i.price, 0)) : null, income: r2(known.reduce((a, i) => a + i.income, 0)), partial: known.length > 0 && known.length < c.items.length }
  })
}

// Rendimento por mês: extratos de movimentações de um mês só viram barras; extrato de vários meses fica numa linha à parte
export function yieldsByMonth(statements, movements) {
  const months = new Map(), ranges = []
  for (const st of statements.filter(x => x.kind === 'movimentacoes' && x.start_date && x.end_date).sort((a, b) => a.start_date < b.start_date ? -1 : 1)) {
    const ret = periodReturn(st, movements)
    if (ret == null) continue
    const flows = r2(movements.filter(m => (m.currency || 'BRL') === 'BRL' && m.institution === st.institution && m.date >= st.start_date && m.date <= st.end_date).reduce((a, m) => a + Number(m.amount), 0))
    if (st.start_date.slice(0, 7) === st.end_date.slice(0, 7)) {
      const k = st.start_date.slice(0, 7)
      const m = months.get(k) || { month: k, ret: 0, flows: 0, initial: Number(st.initial_total), start: st.start_date, end: st.end_date, final: Number(st.final_total), parts: 0 }
      m.ret = r2(m.ret + ret); m.flows = r2(m.flows + flows); m.parts++
      if (st.end_date >= m.end) { m.end = st.end_date; m.final = Number(st.final_total) }
      months.set(k, m)
    } else ranges.push({ start: st.start_date, end: st.end_date, ret, flows, initial: Number(st.initial_total), final: Number(st.final_total) })
  }
  return { months: [...months.values()].sort((a, b) => a.month < b.month ? -1 : 1), ranges }
}

// Proventos por mês (últimos 12 meses até o mês atual)
export function incomeByMonth(income, now = new Date()) {
  const axis = Array.from({ length: 12 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` })
  const byM = {}
  for (const i of income) { const k = String(i.date).slice(0, 7); byM[k] = r2((byM[k] || 0) + Number(i.amount || 0)) }
  return axis.map(month => ({ month, total: byM[month] || 0 }))
}

export default function RendimentosNovo({ positions, movements, statements, lastPos, income = [], incomeReady = false, onClose }) {
  const s = makeS()
  const [tab, setTab] = useState('inv')
  const [open, setOpen] = useState({})
  useBackClose(true, onClose)
  useEffect(() => { window.scrollTo(0, 0) }, [])

  const box = { background: T.surface, borderRadius: 18, boxShadow: s.shadow, padding: 14 }
  const classes = gainsByAsset(positions, movements, income)
  const incTotal = r2(income.reduce((a, i) => a + Number(i.amount || 0), 0))
  const incMonths = incomeByMonth(income)
  const inc12 = r2(incMonths.reduce((a, m) => a + m.total, 0))
  const incMax = Math.max(1, ...incMonths.map(m => m.total))
  const firstInc = income.length ? String(income[0].date) : null
  const known = classes.filter(c => c.gain != null)
  const totalGain = r2(known.reduce((a, c) => a + c.gain, 0))
  const { months, ranges } = yieldsByMonth(statements, movements)
  const last = months[months.length - 1]
  // últimos 6 meses até o mais recente com extrato (ou o mês atual)
  const endYm = last?.month || new Date().toISOString().slice(0, 7)
  const axis = Array.from({ length: 6 }, (_, i) => { const d = new Date(+endYm.slice(0, 4), +endYm.slice(5, 7) - 6 + i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` })
  const maxAbs = Math.max(1, ...months.filter(m => axis.includes(m.month)).map(m => Math.abs(m.ret)))
  const lastDay = ym => new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate()

  const segBtn = (k, label) => (
    <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} style={{ border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: 9, borderRadius: 10, fontSize: 14, fontWeight: 600, background: tab === k ? T.brand : 'transparent', color: tab === k ? '#fff' : T.text }}>{label}</button>
  )
  const tag = (txt) => <span style={{ display: 'inline-block', fontSize: 11, fontWeight: 700, borderRadius: 999, padding: '1px 8px', marginTop: 4, background: '#f59e0b22', color: '#b45309' }}>{txt}</span>
  const gainColor = v => v > 0 ? T.green : v < 0 ? T.red : T.muted

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 250, background: T.bg, overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>
      <div style={{ maxWidth: 640, margin: '0 auto', padding: 'calc(env(safe-area-inset-top, 0px) + 14px) 14px 40px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button onClick={onClose} aria-label="Voltar" style={{ width: 38, height: 38, borderRadius: 12, border: 'none', background: T.surface, boxShadow: s.shadow, color: T.text, cursor: 'pointer', display: 'grid', placeItems: 'center' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
          </button>
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', color: T.text }}>Rendimentos</h2>
        </div>
        <div role="tablist" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', background: T.surface, borderRadius: 14, padding: 4, boxShadow: s.shadow }}>
          {segBtn('inv', 'Por investimento')}{segBtn('mes', 'Por mês')}
        </div>

        {tab === 'inv' ? (<>
          <div style={box}>
            <div style={{ fontSize: 13, color: T.muted, fontWeight: 500 }}>Ganho sobre o que está aplicado hoje</div>
            <div style={{ ...s.mono, fontSize: 26, fontWeight: 700, color: gainColor(totalGain), letterSpacing: '-0.03em', margin: '2px 0' }}>{signed(totalGain)}</div>
            <div style={{ fontSize: 12.5, color: T.muted }}>{lastPos ? `posição de ${dmy(lastPos.end_date)} · ` : ''}valor de hoje − valor aplicado</div>
          </div>
          {classes.map(c => {
            const show = open[c.k] ? c.items : c.items.slice(0, 3)
            return (
              <div key={c.k} style={{ ...box, padding: '10px 14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '4px 0 6px' }}>
                  <span style={{ fontSize: 14, fontWeight: 700, color: T.text }}><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 5, background: PRODUCTS[c.k].color, marginRight: 7 }} />{PRODUCTS[c.k].label}</span>
                  {c.gain != null
                    ? <span style={{ ...s.mono, fontSize: 13.5, fontWeight: 700, color: gainColor(c.gain) }}>{signed(c.gain)} · {pctTxt(c.gain, c.invested)}</span>
                    : <span style={{ ...s.mono, fontSize: 13.5, fontWeight: 600, color: T.muted }}>{fmt(c.gross)}</span>}
                </div>
                {c.gain == null ? (
                  <div style={{ borderTop: `1px solid ${T.border}`, padding: '8px 0 4px' }}>
                    {tag('ganho não calculado')}
                    <div style={{ fontSize: 12.5, color: T.muted, marginTop: 4, lineHeight: 1.45 }}>Os extratos não trazem tudo o que foi aplicado aqui, então o ganho não é confiável.</div>
                  </div>
                ) : show.map(i => (
                  <div key={i.name} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: `1px solid ${T.border}` }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.name}</div>
                      <div style={{ fontSize: 12, color: T.muted }}>{i.count > 1 ? `${i.count} aplicações · ` : ''}{i.invested != null ? `${i.source} ${fmt(i.invested)}` : 'sem valor aplicado no extrato'}</div>
                      {i.income > 0 && <div style={{ fontSize: 12, color: T.muted }}>preço <span style={{ color: gainColor(i.price ?? 0) }}>{i.price == null ? '—' : signedN(i.price)}</span> · proventos <span style={{ color: T.green }}>{signedN(i.income)}</span></div>}
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div style={{ ...s.mono, fontSize: 13.5, fontWeight: 600, color: T.text }}>{fmt(i.gross)}</div>
                      {i.gain != null && <div style={{ ...s.mono, fontSize: 12, color: gainColor(i.gain) }}>{signedN(i.gain)} · {pctTxt(i.gain, i.invested)}</div>}
                    </div>
                  </div>
                ))}
                {c.gain != null && c.items.length > 3 && (
                  <button onClick={() => setOpen(o => ({ ...o, [c.k]: !o[c.k] }))} style={{ width: '100%', background: 'none', border: 'none', borderTop: `1px solid ${T.border}`, color: T.brand, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', padding: '9px 0 4px' }}>
                    {open[c.k] ? 'Mostrar menos' : `Ver todos (${c.items.length})`}
                  </button>
                )}
                {c.k === 'renda_variavel' && c.gain != null && (c.income > 0
                  ? <div style={{ fontSize: 12, color: T.muted, padding: '2px 0 4px', lineHeight: 1.45 }}>preço <b style={{ color: gainColor(c.price) }}>{signed(c.price)}</b> + proventos recebidos na conta <b style={{ color: T.green }}>+{fmt(c.income)}</b></div>
                  : <div style={{ paddingBottom: 4 }}>{tag('só variação do preço · dividendos caem na conta')}{!incomeReady && <div style={{ fontSize: 11.5, color: T.muted, marginTop: 4 }}>Para somar os dividendos, rode supabase/2026-12-proventos.sql e o script de proventos.</div>}</div>)}
                {c.partial && <div style={{ fontSize: 11.5, color: T.muted, paddingBottom: 4 }}>Parte dos ativos não tem valor aplicado no extrato e ficou fora do ganho.</div>}
              </div>
            )
          })}
          <div style={{ fontSize: 12, color: T.muted, lineHeight: 1.5, padding: '0 4px' }}>Tesouro e CDB usam o valor aplicado do próprio extrato de posição. Renda Variável usa o que foi pago nas compras (extrato de movimentações){income.length ? ' mais os proventos recebidos na conta corrente' : ' e não inclui dividendos'}.</div>
        </>) : (<>
          <div style={box}>
            {last ? (<>
              <div style={{ fontSize: 13, color: T.muted, fontWeight: 500 }}>Rendimento em {monthLabel(last.month)}{+last.end.slice(8, 10) < lastDay(last.month) ? ` (até ${dm(last.end)})` : ''}</div>
              <div style={{ ...s.mono, fontSize: 26, fontWeight: 700, color: gainColor(last.ret), letterSpacing: '-0.03em', margin: '2px 0' }}>{signed(last.ret)}</div>
              {last.initial > 0 && <div style={{ fontSize: 12.5, color: T.muted }}>{pctTxt(last.ret, last.initial)} sobre o saldo do começo do mês</div>}
            </>) : <div style={{ fontSize: 13, color: T.muted }}>Ainda não há extrato de movimentações de um mês só.</div>}
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 120, marginTop: 12 }}>
              {axis.map(ym => {
                const m = months.find(x => x.month === ym)
                const h = m ? Math.max(8, Math.abs(m.ret) / maxAbs * 100) : 30
                return <div key={ym} title={m ? `${monthLabel(ym)}: ${signed(m.ret)}` : `${monthLabel(ym)}: sem extrato do mês`} style={{ flex: 1, height: `${h}%`, borderRadius: '6px 6px 2px 2px', background: m ? (m.ret < 0 ? T.red : ym === last?.month ? T.brand : T.brand + '88') : `repeating-linear-gradient(45deg, ${T.border}, ${T.border} 4px, transparent 4px, transparent 8px)` }} />
              })}
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 5 }}>
              {axis.map(ym => <span key={ym} style={{ flex: 1, textAlign: 'center', fontSize: 11, color: ym === last?.month ? T.brand : T.muted, fontWeight: ym === last?.month ? 700 : 400 }}>{MONTHS[+ym.slice(5, 7) - 1]}</span>)}
            </div>
          </div>
          {(months.length > 0 || ranges.length > 0) && (
            <div style={{ ...box, padding: '4px 14px' }}>
              {[...months].reverse().map((m, i) => (
                <div key={m.month} style={{ padding: '10px 0', borderTop: i ? `1px solid ${T.border}` : 'none' }}>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: T.text }}>{monthLabel(m.month)}</div>
                      <div style={{ fontSize: 12.5, color: T.muted }}>{dm(m.start)} a {dm(m.end)}{m.parts > 1 ? ` · ${m.parts} extratos` : ''}</div>
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div style={{ ...s.mono, fontSize: 14, fontWeight: 700, color: gainColor(m.ret) }}>{signed(m.ret)}</div>
                      <div style={{ ...s.mono, fontSize: 11.5, color: T.muted }}>{signedN(m.initial).replace('+', '')} → {signedN(m.final).replace('+', '')}</div>
                    </div>
                  </div>
                  <div style={{ fontSize: 11.5, color: T.muted, marginTop: 4, lineHeight: 1.5 }}>início {fmt(m.initial)} + aportes líquidos {fmt(m.flows)} + <b style={{ color: gainColor(m.ret) }}>rendimento {fmt(m.ret)}</b> = fim {fmt(m.final)}</div>
                </div>
              ))}
              {ranges.map((r, i) => (
                <div key={r.start + r.end} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 0', borderTop: months.length || i ? `1px solid ${T.border}` : 'none' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: T.text }}>{monthLabel(r.start.slice(0, 7))} a {monthLabel(r.end.slice(0, 7))}</div>
                    <div style={{ fontSize: 12.5, color: T.muted }}>{dmy(r.start)} a {dmy(r.end)} · um extrato só</div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{ ...s.mono, fontSize: 14, fontWeight: 700, color: gainColor(r.ret) }}>{signed(r.ret)}</div>
                    {tag('sem divisão por mês')}
                  </div>
                </div>
              ))}
            </div>
          )}
          {income.length > 0 && (
            <div style={box}>
              <div style={{ fontSize: 13, color: T.muted, fontWeight: 500 }}>Proventos da renda variável · últimos 12 meses</div>
              <div style={{ ...s.mono, fontSize: 24, fontWeight: 700, color: T.green, letterSpacing: '-0.03em', margin: '2px 0' }}>{fmt(inc12)}</div>
              <div style={{ fontSize: 12.5, color: T.muted }}>média de {fmt(r2(inc12 / 12))} por mês · {fmt(incTotal)} desde {monthLabel(firstInc.slice(0, 7))}</div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 90, marginTop: 12 }}>
                {incMonths.map(m => <div key={m.month} title={`${monthLabel(m.month)}: ${fmt(m.total)}`} style={{ flex: 1, height: `${m.total ? Math.max(6, m.total / incMax * 100) : 3}%`, borderRadius: '5px 5px 2px 2px', background: m.total ? '#f59e0b' : T.border }} />)}
              </div>
              <div style={{ display: 'flex', gap: 4, marginTop: 5 }}>
                {incMonths.map(m => <span key={m.month} style={{ flex: 1, textAlign: 'center', fontSize: 10, color: T.muted }}>{MONTHS[+m.month.slice(5, 7) - 1].slice(0, 1)}</span>)}
              </div>
              <div style={{ fontSize: 11.5, color: T.muted, marginTop: 8, lineHeight: 1.45 }}>Dividendos, JCP e rendimentos de FII caem na conta corrente, por isso não entram no rendimento dos extratos de movimentações acima.</div>
            </div>
          )}
          <div style={{ ...box, fontSize: 12.5, color: T.muted2, lineHeight: 1.55 }}>
            📅 Cada extrato de movimentações de um mês que você importar vira uma barra aqui, sozinho. Um extrato que cobre vários meses aparece numa linha só, porque não dá para separar o rendimento de cada mês.
          </div>
        </>)}
      </div>
    </div>
  )
}
