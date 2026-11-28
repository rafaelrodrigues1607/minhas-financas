import React, { useEffect, useMemo, useState } from 'react'
import { T, makeS } from '../lib/theme.js'
import { fmt, MONTHS, MONTH_NAMES } from '../lib/format.js'
import { loadProjectionData, computeProjection } from '../lib/projection.js'
import { ui, Switch } from './estilosNovo.jsx'

const SOURCE = { 'lançado': 'Lançado', recorrente: 'Recorrente', parcela: 'Parcela', fatura: 'Fatura do cartão', adiantado: 'Adiantado para este mês', 'orçamento': 'Estimativa pelo orçamento' }
const short = (y, m) => `${MONTHS[m - 1]}/${String(y).slice(2)}`

// Relatórios → Projeção: saldo dos próximos meses com recorrentes, parcelas, faturas previstas e (opcional) o orçamento
export default function ProjectionReportNovo({ user }) {
  const { s, box, title, chip: chipS } = ui()
  const [n, setN] = useState(6)
  const [variable, setVariable] = useState(false)
  const [raw, setRaw] = useState(null)
  const [open, setOpen] = useState(null)
  const now = new Date(), start = now.getFullYear() * 12 + now.getMonth() + 1

  useEffect(() => {
    let alive = true
    setRaw(null)
    loadProjectionData(user.id, start, 12).then(d => { if (alive) setRaw(d) })
    return () => { alive = false }
  }, [user.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const months = useMemo(() => raw ? computeProjection(raw, start, n, { variable }) : null, [raw, n, variable]) // eslint-disable-line react-hooks/exhaustive-deps

  const chip = (on, label, onClick) => <button key={label} onClick={onClick} aria-pressed={on} style={chipS(on)}>{label}</button>
  const firstNeg = months?.find(m => m.leftover < 0)
  const hasBudget = raw?.budgets?.length > 0

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: 2, margin: -2 }}>
        {chip(n === 6, 'Próximos 6 meses', () => setN(6))}{chip(n === 12, 'Próximos 12 meses', () => setN(12))}
      </div>
      <div title={hasBudget ? '' : 'Defina limites em Orçamento para estimar os gastos variáveis'} style={{ ...box(14), padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ flex: 1, fontSize: 14, color: T.text }}>Incluir gastos variáveis<span style={{ display: 'block', fontSize: 12, color: T.muted, marginTop: 2 }}>{hasBudget ? 'Estimativa pelos limites do Orçamento' : 'Defina limites em Orçamento para usar'}</span></span>
        <Switch on={variable} onChange={setVariable} disabled={!hasBudget} label="Incluir gastos variáveis (orçamento)" />
      </div>

      {!months ? <div style={{ padding: 32, textAlign: 'center', color: T.muted, fontSize: 13 }}>Calculando…</div> : (
        <>
          {firstNeg ? (
            <div role="alert" style={{ background: T.red + '14', borderRadius: 14, padding: '12px 14px', fontSize: 13.5, color: T.red }}>
              <b>{MONTH_NAMES[firstNeg.month - 1]}/{firstNeg.year}</b> fica negativo em {fmt(-firstNeg.leftover)}
              {firstNeg.income === 0 ? ' — nenhuma receita prevista nesse mês.' : '.'}
              <span style={{ display: 'block', fontSize: 12.5, color: T.muted, marginTop: 4, lineHeight: 1.45 }}>
                {firstNeg.acc >= 0 ? `O saldo acumulado ainda fica positivo (${fmt(firstNeg.acc)}), então a sobra dos meses anteriores cobre a falta. ` : `O saldo acumulado fica negativo (${fmt(firstNeg.acc)}). `}
                Considere adiantar despesas para um mês com sobra, ou lance a receita esperada nesse mês.
              </span>
            </div>
          ) : (
            <div style={{ background: T.green + '14', borderRadius: 14, padding: '12px 14px', fontSize: 13.5, color: T.green, fontWeight: 500 }}>Nenhum mês negativo nos próximos {n} meses pelo que está previsto.</div>
          )}

          <div style={{ ...box(), padding: 18 }}>
            <div style={{ ...title, marginBottom: 10 }}>Sobra por mês e saldo acumulado</div>
            <Chart months={months} />
            <div style={{ display: 'flex', gap: 14, fontSize: 12, color: T.muted, marginTop: 10, flexWrap: 'wrap' }}>
              <span><span style={{ display: 'inline-block', width: 8, height: 8, background: T.green, borderRadius: '50%', marginRight: 6 }} />sobra do mês</span>
              <span><span style={{ display: 'inline-block', width: 8, height: 8, background: T.red, borderRadius: '50%', marginRight: 6 }} />falta no mês</span>
              <span><span style={{ display: 'inline-block', width: 14, height: 2, background: T.brand, marginRight: 6, verticalAlign: 'middle' }} />saldo acumulado</span>
            </div>
          </div>

          <div style={{ ...box(), overflow: 'hidden' }}>
            <div style={{ ...title, padding: '14px 16px 6px' }}>Mês a mês</div>
            {months.map(m => {
              const isOpen = open === m.i
              const groups = Object.entries(m.lines.reduce((g, l) => { (g[l.source] = g[l.source] || []).push(l); return g }, {}))
              return (
                <div key={m.i} style={{ borderTop: `1px solid ${T.border}`, padding: '0 16px' }}>
                  <div onClick={() => setOpen(isOpen ? null : m.i)} style={{ padding: '11px 0', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14.5, color: T.text, fontWeight: 500 }}>{MONTH_NAMES[m.month - 1]} {m.year}{m.i === start ? <span style={{ fontSize: 12, color: T.brand, fontWeight: 600 }}> · mês atual</span> : null}</div>
                      <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2, lineHeight: 1.45 }}><span style={{ color: T.green }}>+{fmt(m.income)}</span> · −{fmt(m.expense)}{m.investment ? ` · invest. ${fmt(m.investment)}` : ''} · <span style={{ color: T.brand, fontWeight: 600 }}>{isOpen ? 'Fechar' : 'Detalhes'}</span></div>
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div style={{ ...s.mono, fontSize: 14.5, fontWeight: 600, color: m.leftover >= 0 ? T.green : T.red }}>{fmt(m.leftover)}</div>
                      <div style={{ fontSize: 11.5, color: T.muted, marginTop: 2 }}>acumulado <span style={{ ...s.mono, color: m.acc >= 0 ? T.text : T.red }}>{fmt(m.acc)}</span></div>
                    </div>
                  </div>
                  {isOpen && (
                    <div style={{ paddingBottom: 12 }}>
                      {groups.map(([src, ls]) => (
                        <div key={src} style={{ marginTop: 8 }}>
                          <div style={{ ...title, fontSize: 12.5 }}>{SOURCE[src] || src}</div>
                          {ls.sort((a, b) => b.amount - a.amount).map((l, k) => (
                            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, padding: '5px 0' }}>
                              <span style={{ color: T.text, minWidth: 0, overflowWrap: 'anywhere' }}>{l.label}{l.virtual ? <span style={{ color: T.muted }}> · previsto</span> : null}</span>
                              <span style={{ ...s.mono, flexShrink: 0, color: l.type === 'income' ? T.green : T.text }}>{l.type === 'income' ? '+' : '−'}{fmt(l.amount)}</span>
                            </div>
                          ))}
                        </div>
                      ))}
                      {!groups.length && <div style={{ fontSize: 12, color: T.muted }}>Nada previsto neste mês.</div>}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          <div style={{ fontSize: 12, color: T.muted, lineHeight: 1.5 }}>Soma o que já está lançado, os recorrentes e parcelas que ainda vão cair, as faturas previstas dos cartões (parcelas + assinaturas){variable ? ' e a estimativa de gastos variáveis pelo orçamento' : ''}. Compras novas e receitas avulsas não lançadas não entram.</div>
        </>
      )}
    </div>
  )
}

// Barras da sobra/falta de cada mês (em torno do zero) e a linha do saldo acumulado, no mesmo eixo em R$
function Chart({ months }) {
  const W = 340, H = 170, padL = 6, padB = 18, n = months.length
  const vals = months.flatMap(m => [m.leftover, m.acc, 0])
  const max = Math.max(...vals), min = Math.min(...vals), span = (max - min) || 1
  const y = v => 8 + (max - v) / span * (H - padB - 14)
  const bw = (W - padL) / n
  const x = k => padL + k * bw + bw / 2
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Sobra por mês e saldo acumulado" style={{ display: 'block' }}>
      <line x1={padL} x2={W} y1={y(0)} y2={y(0)} stroke={T.border} strokeWidth="1.5" />
      {months.map((m, k) => (
        <g key={m.i}>
          <title>{`${short(m.year, m.month)}: sobra ${fmt(m.leftover)} · acumulado ${fmt(m.acc)}`}</title>
          <rect x={x(k) - bw * 0.25} y={Math.min(y(m.leftover), y(0))} width={bw * 0.5} height={Math.max(1, Math.abs(y(m.leftover) - y(0)))} rx="5" fill={m.leftover >= 0 ? T.green : T.red} opacity=".85" />
          {(n <= 6 || k % 2 === 0) && <text x={x(k)} y={H - 4} textAnchor="middle" fontSize="9.5" fontFamily="Inter, sans-serif" fill={T.muted}>{short(m.year, m.month)}</text>}
        </g>
      ))}
      <polyline fill="none" stroke={T.brand} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" points={months.map((m, k) => `${x(k)},${y(m.acc)}`).join(' ')} />
      {months.map((m, k) => <circle key={m.i} cx={x(k)} cy={y(m.acc)} r="3.5" fill={T.surface} stroke={T.brand} strokeWidth="2" />)}
    </svg>
  )
}
