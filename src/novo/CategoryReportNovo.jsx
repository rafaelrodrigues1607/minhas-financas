import React, { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { fmt, MONTHS } from '../lib/format.js'
import { expenseLines } from '../lib/overview.js'
import { normalizeMerchant } from '../lib/invoice.js'
import { loadBudgets, effectiveLimits } from '../lib/budget.js'
import CategoryIcon from './CategoryIcon.jsx'
import { ui, ExcelIcon } from './estilosNovo.jsx'

const idx = (y, m) => y * 12 + m
const fromIdx = i => ({ year: Math.floor((i - 1) / 12), month: ((i - 1) % 12) + 1 })
const label = i => { const { year, month } = fromIdx(i); return `${MONTHS[month - 1]}/${String(year).slice(2)}` }
const r2 = v => Math.round(v * 100) / 100

// Meses do período escolhido (e o período anterior do mesmo tamanho, para comparar)
function monthsFor(period, year) {
  const now = new Date(), cur = idx(now.getFullYear(), now.getMonth() + 1)
  if (period === 'year') { const s = idx(year, 1); return Array.from({ length: 12 }, (_, k) => s + k).filter(i => i <= Math.max(cur, idx(year, 1))) }
  const n = period === '3m' ? 3 : 12
  return Array.from({ length: n }, (_, k) => cur - n + 1 + k)
}

// Relatórios → Por categoria: ranking, variação, orçamento, detalhe por categoria e tabela categorias × meses
export default function CategoryReportNovo({ user, year }) {
  const { s, box, title, chip: chipS, ghost } = ui()
  const [period, setPeriod] = useState('12m')
  const [st, setSt] = useState({ loading: true })
  const [open, setOpen] = useState(null)
  const months = useMemo(() => monthsFor(period, year), [period, year])

  useEffect(() => {
    let alive = true
    setSt(x => ({ ...x, loading: true }))
    ;(async () => {
      const n = months.length, first = months[0] - n, last = months[n - 1]   // inclui o período anterior
      const a = fromIdx(first), z = fromIdx(last)
      const [{ data: periods }, { data: cats }, b] = await Promise.all([
        supabase.from('monthly_periods').select('id, year, month').eq('user_id', user.id),
        supabase.from('categories').select('id, name, icon, type').eq('user_id', user.id),
        loadBudgets(user.id),
      ])
      const inRange = (periods || []).filter(p => idx(p.year, p.month) >= first && idx(p.year, p.month) <= last)
      const [{ data: txs }, { data: items }] = await Promise.all([
        inRange.length ? supabase.from('transactions').select('id, period_id, type, description, amount_actual, category_id, card_id, transaction_date').eq('user_id', user.id).in('period_id', inRange.map(p => p.id)) : Promise.resolve({ data: [] }),
        supabase.from('card_invoice_items').select('card_id, description, amount, category_id, purchase_date, due_year, due_month').eq('user_id', user.id).eq('projected', false).gte('due_year', a.year).lte('due_year', z.year),
      ])
      // linhas de despesa por mês (compras do cartão pela categoria de cada compra)
      const byMonth = new Map()
      for (let i = first; i <= last; i++) {
        const p = inRange.find(x => idx(x.year, x.month) === i)
        const t = p ? (txs || []).filter(x => x.period_id === p.id) : []
        const its = (items || []).filter(x => idx(x.due_year, x.due_month) === i)
        byMonth.set(i, expenseLines(t, its).map(l => ({ ...l, month: i })))
      }
      if (alive) setSt({ loading: false, byMonth, cats: (cats || []).filter(c => c.type !== 'income'), budgetRows: b.rows || [] })
    })()
    return () => { alive = false }
  }, [user.id, months])

  const data = useMemo(() => {
    if (st.loading || !st.byMonth) return null
    const n = months.length, prevMonths = months.map(i => i - n)
    const catName = id => st.cats.find(c => String(c.id) === id) || { name: id === 'none' ? 'Sem categoria' : 'Outra', icon: '•' }
    const sum = (ms) => { const m = new Map(); for (const i of ms) for (const l of st.byMonth.get(i) || []) { const k = l.category_id == null ? 'none' : String(l.category_id); m.set(k, (m.get(k) || 0) + l.amount) } return m }
    const cur = sum(months), prev = sum(prevMonths)
    const total = [...cur.values()].reduce((a, v) => a + v, 0), prevTotal = [...prev.values()].reduce((a, v) => a + v, 0)
    const active = new Set(months.filter(i => (st.byMonth.get(i) || []).length))   // meses com lançamentos (antes de usar o app não contam)
    const monthsWithData = active.size || 1
    const firstActive = months.findIndex(i => active.has(i))
    const shown = firstActive > 0 ? months.slice(firstActive) : months   // tabela e gráfico começam no primeiro mês com dados
    const rows = [...cur].filter(([, v]) => v > 0).map(([k, v]) => {
      const perMonth = shown.map(i => r2((st.byMonth.get(i) || []).filter(l => (l.category_id == null ? 'none' : String(l.category_id)) === k).reduce((a, l) => a + l.amount, 0)))
      const limits = shown.map(i => { if (!active.has(i)) return 0; const f = fromIdx(i); return effectiveLimits(st.budgetRows, f.year, f.month).get(k)?.amount || 0 })
      const lines = months.flatMap(i => (st.byMonth.get(i) || []).filter(l => (l.category_id == null ? 'none' : String(l.category_id)) === k))
      const merchants = new Map()
      for (const l of lines) { const mk = normalizeMerchant(l.description) || l.description; const o = merchants.get(mk) || { name: l.description, count: 0, amount: 0 }; o.count++; o.amount += l.amount; merchants.set(mk, o) }
      const p = prev.get(k) || 0
      return { id: k, ...catName(k), total: r2(v), share: total ? v / total : 0, avg: r2(v / monthsWithData), prev: r2(p), delta: p > 0 ? (v - p) / p : null,
        perMonth, limits, limitTotal: limits.reduce((a, x) => a + x, 0),
        top: [...lines].sort((a, b) => b.amount - a.amount).slice(0, 5),
        merchants: [...merchants.values()].filter(m => m.count > 1).sort((a, b) => b.amount - a.amount).slice(0, 5) }
    }).sort((a, b) => b.total - a.total)
    return { rows, shown, total: r2(total), prevTotal: r2(prevTotal), avg: r2(total / monthsWithData), delta: prevTotal > 0 ? (total - prevTotal) / prevTotal : null }
  }, [st, months])

  const exportCsv = () => {
    const head = ['Categoria', ...data.shown.map(label), 'Total']
    const lines = data.rows.map(r => [`"${r.name.replace(/"/g, '""')}"`, ...r.perMonth.map(v => v.toFixed(2).replace('.', ',')), r.total.toFixed(2).replace('.', ',')])
    const blob = new Blob(['﻿' + [head.join(';'), ...lines.map(l => l.join(';'))].join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob), a = document.createElement('a')
    a.href = url; a.download = `categorias-${label(data.shown[0]).replace('/', '-')}-a-${label(data.shown[data.shown.length - 1]).replace('/', '-')}.csv`; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }

  const chip = (v, l) => <button key={v} onClick={() => { setPeriod(v); setOpen(null) }} aria-pressed={period === v} style={chipS(period === v)}>{l}</button>
  const delta = d => d == null ? null : <span style={{ fontSize: 11, fontWeight: 600, color: d > 0 ? T.red : T.green, background: (d > 0 ? T.red : T.green) + '1a', borderRadius: 999, padding: '2px 7px', whiteSpace: 'nowrap' }}>{d > 0 ? '↑' : '↓'} {Math.abs(Math.round(d * 100))}%</span>

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: 6, overflowX: 'auto', flex: 1, minWidth: 0, padding: 2, margin: -2, scrollbarWidth: 'none' }}>
          {chip('3m', '3 meses')}{chip('12m', '12 meses')}{chip('year', `Ano ${year}`)}
        </div>
        {data?.rows.length > 0 && <button onClick={exportCsv} title="Exportar planilha (abre no Excel)" aria-label="Exportar planilha" style={{ ...ghost, height: 36, padding: '0 12px', fontSize: 13 }}><ExcelIcon size={16} />Exportar</button>}
      </div>

      {st.loading || !data ? <div style={{ padding: 32, textAlign: 'center', color: T.muted, fontSize: 13 }}>Carregando…</div> : data.rows.length === 0 ? (
        <div style={{ ...box(), padding: 24, fontSize: 13, color: T.muted, textAlign: 'center' }}>Sem despesas em {label(months[0])} – {label(months[months.length - 1])}.</div>
      ) : (
        <>
          <div style={{ ...box(20), padding: 18 }}>
            <div style={{ fontSize: 13, color: T.muted, fontWeight: 500 }}>Gasto de {label(data.shown[0])} a {label(data.shown[data.shown.length - 1])}</div>
            <div style={{ ...s.mono, fontSize: 30, fontWeight: 700, letterSpacing: '-0.03em', color: T.text, margin: '4px 0 14px' }}>{fmt(data.total)}</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 8 }}>
              <div style={{ background: T.bg, borderRadius: 12, padding: 10, minWidth: 0 }}>
                <div style={{ fontSize: 11.5, color: T.muted, fontWeight: 500 }}>Média por mês</div>
                <div style={{ ...s.mono, fontSize: 14, fontWeight: 600, color: T.text }}>{fmt(data.avg)}</div>
              </div>
              <div style={{ background: T.bg, borderRadius: 12, padding: 10, minWidth: 0 }}>
                <div style={{ fontSize: 11.5, color: T.muted, fontWeight: 500 }}>Período anterior</div>
                <div style={{ ...s.mono, fontSize: 14, fontWeight: 600, color: T.text, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>{data.prevTotal ? <>{fmt(data.prevTotal)} {delta(data.delta)}</> : <span style={{ color: T.muted, fontWeight: 500 }}>sem dados</span>}</div>
              </div>
            </div>
          </div>

          <div style={{ ...box(), overflow: 'hidden' }}>
            <div style={{ ...title, padding: '14px 16px 6px' }}>Onde você mais gastou</div>
            {data.rows.map(r => {
              const scale = Math.max(...data.rows.map(x => x.total), 1)
              const isOpen = open === r.id
              return (
                <div key={r.id} style={{ borderTop: `1px solid ${T.border}`, padding: '0 16px' }}>
                  <div onClick={() => setOpen(isOpen ? null : r.id)} style={{ padding: '12px 0', cursor: 'pointer' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <CategoryIcon cat={r} size={38} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                          <span style={{ fontSize: 14.5, fontWeight: 500, color: T.text, minWidth: 0, overflowWrap: 'anywhere' }}>{r.name}</span>
                          <span style={{ ...s.mono, fontSize: 14.5, color: T.text, flexShrink: 0 }}>{fmt(r.total)}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 2 }}>
                          <span style={{ fontSize: 12.5, color: T.muted }}>{Math.round(r.share * 100)}% do total · média {fmt(r.avg)}/mês</span>{delta(r.delta)}
                        </div>
                      </div>
                    </div>
                    <div style={{ position: 'relative', background: T.bg, borderRadius: 999, height: 6, marginTop: 8, marginLeft: 50 }}>
                      <div style={{ width: (r.total / scale * 100) + '%', background: r.limitTotal && r.total > r.limitTotal ? T.red : T.brand, borderRadius: 999, height: '100%' }} />
                      {r.limitTotal > 0 && <div title={`Orçamento no período: ${fmt(r.limitTotal)}`} style={{ position: 'absolute', top: -3, left: `calc(${Math.min(100, r.limitTotal / scale * 100)}% - 1px)`, width: 2, height: 13, background: T.text }} />}
                    </div>
                    <div style={{ fontSize: 12, color: T.muted, marginTop: 6, marginLeft: 50 }}>{r.limitTotal > 0 ? `orçamento ${fmt(r.limitTotal)} no período · ` : ''}<span style={{ color: T.brand, fontWeight: 600 }}>{isOpen ? 'Fechar' : 'Ver detalhes'}</span></div>
                  </div>
                  {isOpen && (
                    <div style={{ padding: '0 0 14px' }}>
                      <MonthBars months={data.shown} values={r.perMonth} limits={r.limits} />
                      {r.top.length > 0 && <div style={{ ...title, margin: '14px 0 4px' }}>Maiores gastos</div>}
                      {r.top.map((l, i) => (
                        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, padding: '6px 0', borderTop: `1px solid ${T.border}` }}>
                          <span style={{ color: T.text, minWidth: 0, overflowWrap: 'anywhere' }}>{l.description} <span style={{ color: T.muted }}>· {label(l.month)}{l.card ? ' · cartão' : ''}</span></span>
                          <span style={{ ...s.mono, color: T.text, flexShrink: 0 }}>{fmt(l.amount)}</span>
                        </div>
                      ))}
                      {r.merchants.length > 0 && <div style={{ ...title, margin: '14px 0 4px' }}>Onde mais aparece</div>}
                      {r.merchants.map((m, i) => (
                        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, padding: '6px 0', borderTop: `1px solid ${T.border}` }}>
                          <span style={{ color: T.text, minWidth: 0, overflowWrap: 'anywhere' }}>{m.name} <span style={{ color: T.muted }}>· {m.count} vezes</span></span>
                          <span style={{ ...s.mono, color: T.text, flexShrink: 0 }}>{fmt(m.amount)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          <div style={{ ...box(), overflow: 'hidden' }}>
            <div style={{ ...title, padding: '14px 16px 8px' }}>Categorias × meses</div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ borderCollapse: 'collapse', fontSize: 12.5, minWidth: '100%' }}>
                <thead><tr>
                  <th style={{ position: 'sticky', left: 0, background: T.surface, textAlign: 'left', padding: '8px 16px', color: T.muted, fontWeight: 500 }}>Categoria</th>
                  {data.shown.map(i => <th key={i} style={{ padding: '8px 10px', color: T.muted, fontWeight: 500, whiteSpace: 'nowrap', textAlign: 'right' }}>{label(i)}</th>)}
                </tr></thead>
                <tbody>{data.rows.map(r => {
                  const max = Math.max(...r.perMonth)
                  return (
                    <tr key={r.id} style={{ borderTop: `1px solid ${T.border}` }}>
                      <td style={{ position: 'sticky', left: 0, background: T.surface, padding: '8px 16px', color: T.text, whiteSpace: 'nowrap', fontWeight: 500 }}>{r.name}</td>
                      {r.perMonth.map((v, k) => (
                        <td key={k} style={{ padding: '8px 10px', textAlign: 'right', whiteSpace: 'nowrap', ...s.mono, color: v && v === max ? T.brand : v ? T.text : T.muted, fontWeight: v && v === max ? 700 : 400 }}>{v ? fmt(v).replace('R$ ', '') : '–'}</td>
                      ))}
                    </tr>
                  )
                })}</tbody>
              </table>
            </div>
            <div style={{ padding: '10px 16px 14px', fontSize: 12, color: T.muted, borderTop: `1px solid ${T.border}` }}>Em destaque, o mês mais alto de cada categoria. Compras do cartão entram pela categoria de cada compra da fatura importada.</div>
          </div>
        </>
      )}
    </div>
  )
}

// Barras mês a mês de uma categoria, com a linha do orçamento quando houver
function MonthBars({ months, values, limits }) {
  const W = 320, H = 120, pad = 18, n = months.length
  const max = Math.max(...values, ...limits, 1)
  const bw = (W - pad) / n
  const y = v => H - pad - (v / max) * (H - pad - 8)
  const hasLimit = limits.some(Boolean)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Gasto por mês" style={{ display: 'block', maxWidth: 520 }}>
      {values.map((v, k) => {
        const over = limits[k] && v > limits[k]
        return (
          <g key={k}>
            <title>{`${label(months[k])}: ${fmt(v)}${limits[k] ? ` · orçamento ${fmt(limits[k])}` : ''}`}</title>
            <rect x={pad + k * bw + bw * 0.18} y={y(v)} width={bw * 0.64} height={Math.max(0, H - pad - y(v))} rx="5" fill={over ? T.red : T.brand} />
            {(n <= 6 || k % 2 === 0) && <text x={pad + k * bw + bw / 2} y={H - 4} textAnchor="middle" fontSize="9" fill={T.muted}>{label(months[k]).slice(0, 3)}</text>}
          </g>
        )
      })}
      {hasLimit && <polyline fill="none" stroke={T.text} strokeWidth="1.5" strokeDasharray="4 3" points={limits.map((l, k) => `${pad + k * bw + 2},${y(l)} ${pad + (k + 1) * bw - 2},${y(l)}`).join(' ')} />}
      <line x1={pad} x2={W} y1={H - pad} y2={H - pad} stroke={T.border} />
    </svg>
  )
}
