import React, { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { T } from '../lib/theme.js'
import { fmt, MONTHS, MONTH_NAMES } from '../lib/format.js'
import { groupBreakdown, groupLines, incomeOf, targetsOf } from '../lib/incomeGroups.js'
import CategoryIcon from './CategoryIcon.jsx'
import { ui } from './estilosNovo.jsx'

const idx = (y, m) => y * 12 + m
const fromIdx = i => ({ year: Math.floor((i - 1) / 12), month: ((i - 1) % 12) + 1 })

function monthsFor(period, year) {
  const now = new Date(), cur = idx(now.getFullYear(), now.getMonth() + 1)
  if (period === 'year') return Array.from({ length: 12 }, (_, k) => idx(year, 1) + k).filter(i => i <= Math.max(cur, idx(year, 1)))
  const n = period === '1m' ? 1 : period === '3m' ? 3 : 12
  return Array.from({ length: n }, (_, k) => cur - n + 1 + k)
}

// Relatórios → Por grupo: os 5 grupos da renda (Essencial, Objetivos, Aposentadoria, Livre, Educação) com as categorias dentro
export default function GroupReportNovo({ user, year }) {
  const { box, title, chip } = ui()
  const [period, setPeriod] = useState('1m')
  const [st, setSt] = useState({ loading: true })
  const [open, setOpen] = useState(null)
  const [openCat, setOpenCat] = useState(null)   // categoria aberta dentro do grupo (mostra os lançamentos)
  const [showAll, setShowAll] = useState(false)
  const months = useMemo(() => monthsFor(period, year), [period, year])

  useEffect(() => {
    let alive = true
    setSt(x => ({ ...x, loading: true }))
    ;(async () => {
      const first = months[0], last = months[months.length - 1], a = fromIdx(first), z = fromIdx(last)
      const [{ data: periods }, { data: cats }, { data: prof }] = await Promise.all([
        supabase.from('monthly_periods').select('id, year, month').eq('user_id', user.id),
        supabase.from('categories').select('*').eq('user_id', user.id),
        supabase.from('user_profiles').select('*').eq('id', user.id),
      ])
      const inRange = (periods || []).filter(p => idx(p.year, p.month) >= first && idx(p.year, p.month) <= last)
      const [{ data: txs }, { data: items }] = await Promise.all([
        inRange.length ? supabase.from('transactions').select('id, period_id, type, description, amount_actual, category_id, card_id, transaction_date').eq('user_id', user.id).in('period_id', inRange.map(p => p.id)) : Promise.resolve({ data: [] }),
        supabase.from('card_invoice_items').select('card_id, description, amount, category_id, purchase_date, due_year, due_month').eq('user_id', user.id).eq('projected', false).gte('due_year', a.year).lte('due_year', z.year),
      ])
      let lines = [], income = 0
      for (const i of months) {
        const p = inRange.find(x => idx(x.year, x.month) === i)
        const t = p ? (txs || []).filter(x => x.period_id === p.id) : []
        lines = lines.concat(groupLines(t, (items || []).filter(x => idx(x.due_year, x.due_month) === i)))
        income += incomeOf(t)
      }
      const profile = Array.isArray(prof) ? prof[0] : prof
      if (alive) setSt({ loading: false, groups: groupBreakdown(lines, cats || [], income, targetsOf(profile)), income })
    })()
    return () => { alive = false }
  }, [user.id, months])

  const st2 = { ok: T.green, warn: T.yellow, over: T.red, low: T.red }
  const label = period === '1m' ? `${MONTH_NAMES[fromIdx(months[0]).month - 1]} ${fromIdx(months[0]).year}` : period === 'year' ? `Ano de ${year}` : `${MONTHS[fromIdx(months[0]).month - 1]}/${String(fromIdx(months[0]).year).slice(2)} a ${MONTHS[fromIdx(months[months.length - 1]).month - 1]}/${String(fromIdx(months[months.length - 1]).year).slice(2)}`

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {[['1m', 'Este mês'], ['3m', '3 meses'], ['12m', '12 meses'], ['year', 'Ano']].map(([v, l]) => <button key={v} onClick={() => setPeriod(v)} aria-pressed={period === v} style={chip(period === v)}>{l}</button>)}
      </div>
      {st.loading ? <div style={{ ...box(), padding: 18, color: T.muted, fontSize: 13, textAlign: 'center' }}>Calculando…</div> : (
        <>
          <div style={{ ...box(), padding: 18 }}>
            <div style={title}>Receitas · {label}</div>
            <div style={{ fontSize: 26, fontWeight: 700, color: T.green, marginTop: 4, letterSpacing: '-0.02em' }}>{fmt(st.income)}</div>
            <div style={{ fontSize: 12, color: T.muted, marginTop: 4 }}>Cada grupo mostra quanto da renda foi para ele e a meta. Toque num grupo para ver as categorias.</div>
          </div>
          <div style={{ ...box(), padding: 0, overflow: 'hidden' }}>
            {st.groups.map((g, k) => {
              const isOpen = open === g.id
              return (
                <div key={g.id} style={{ borderTop: k ? `1px solid ${T.border}` : 'none' }}>
                  <button onClick={() => setOpen(isOpen ? null : g.id)} aria-expanded={isOpen} style={{ width: '100%', background: 'none', border: 'none', textAlign: 'left', padding: '14px 16px', cursor: 'pointer', fontFamily: 'inherit', color: T.text }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ width: 10, height: 10, borderRadius: 999, background: g.color, flexShrink: 0 }} />
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ fontSize: 15, fontWeight: 600 }}>{g.label}</span>
                        <span style={{ display: 'block', fontSize: 12, color: T.muted, marginTop: 1 }}>{g.hint} · {g.cats.length} {g.cats.length === 1 ? 'categoria' : 'categorias'}</span>
                      </span>
                      <span style={{ textAlign: 'right', flexShrink: 0 }}>
                        <span style={{ display: 'block', fontSize: 14.5, fontWeight: 600 }}>{fmt(g.amount)}</span>
                        {g.pct != null && g.target != null && <span style={{ fontSize: 12, fontWeight: 600, color: st2[g.status] || T.muted }}>{Math.round(g.pct)}% <span style={{ color: T.muted, fontWeight: 500 }}>de {g.target}%</span></span>}
                      </span>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={T.muted} strokeWidth="2" strokeLinecap="round" style={{ transform: isOpen ? 'rotate(90deg)' : 'none', transition: 'transform .15s', flexShrink: 0 }}><path d="m9 18 6-6-6-6" /></svg>
                    </div>
                    {g.target != null && st.income > 0 && (
                      <div style={{ position: 'relative', background: T.bg, borderRadius: 999, height: 6, marginTop: 10, marginLeft: 20 }}>
                        <div style={{ width: Math.min(100, g.pct / Math.max(g.target, 1) * 80) + '%', background: g.color, borderRadius: 999, height: '100%' }} />
                        <div style={{ position: 'absolute', top: -3, left: 'calc(80% - 1px)', width: 2, height: 12, background: T.text, borderRadius: 1 }} />
                      </div>
                    )}
                  </button>
                  {isOpen && (
                    <div style={{ padding: '0 16px 12px 36px' }}>
                      {g.cats.length === 0 ? <div style={{ fontSize: 13, color: T.muted, padding: '4px 0 8px' }}>Nada neste período.</div> : g.cats.map(c => {
                        const ck = g.id + ':' + c.id, catOpen = openCat === ck
                        const shown = showAll && catOpen ? c.lines : c.lines.slice(0, 30)
                        return (
                          <div key={c.id} style={{ borderTop: `1px solid ${T.border}` }}>
                            <button onClick={() => { setOpenCat(catOpen ? null : ck); setShowAll(false) }} aria-expanded={catOpen}
                              style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left', color: T.text }}>
                              <CategoryIcon cat={c} size={30} />
                              <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, overflowWrap: 'anywhere' }}>{c.name}<span style={{ display: 'block', fontSize: 11.5, color: T.muted }}>{c.lines.length} {c.lines.length === 1 ? 'lançamento' : 'lançamentos'}</span></span>
                              <span style={{ fontSize: 12, color: T.muted, flexShrink: 0 }}>{g.amount ? Math.round(c.amount / g.amount * 100) : 0}%</span>
                              <span style={{ fontSize: 13.5, fontWeight: 600, flexShrink: 0, minWidth: 92, textAlign: 'right' }}>{fmt(c.amount)}</span>
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={T.muted} strokeWidth="2" strokeLinecap="round" style={{ transform: catOpen ? 'rotate(90deg)' : 'none', transition: 'transform .15s', flexShrink: 0 }}><path d="m9 18 6-6-6-6" /></svg>
                            </button>
                            {catOpen && (
                              <div style={{ margin: '0 0 8px 40px', background: T.bg, borderRadius: 12, padding: '4px 12px' }}>
                                {shown.map((l, i) => (
                                  <div key={i} style={{ display: 'flex', alignItems: 'baseline', gap: 10, padding: '7px 0', borderTop: i ? `1px solid ${T.border}` : 'none' }}>
                                    <span style={{ fontSize: 11.5, color: T.muted, width: 38, flexShrink: 0, fontWeight: 600 }}>{l.date ? `${String(l.date).slice(8, 10)}/${String(l.date).slice(5, 7)}` : '—'}</span>
                                    <span style={{ flex: 1, minWidth: 0, fontSize: 13, color: T.text, overflowWrap: 'anywhere' }}>{l.description}{l.card && <span style={{ display: 'block', fontSize: 11, color: T.muted }}>no {l.cardName || 'cartão'}</span>}</span>
                                    <span style={{ fontSize: 13, color: T.text, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{fmt(l.amount)}</span>
                                  </div>
                                ))}
                                {c.lines.length > shown.length && <button onClick={() => setShowAll(true)} style={{ background: 'none', border: 'none', color: T.brand, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', padding: '6px 0 8px', fontFamily: 'inherit' }}>Ver todos os {c.lines.length}</button>}
                              </div>
                            )}
                          </div>
                        )
                      })}
                      {g.id === 'none' && <div style={{ fontSize: 12, color: T.muted, paddingTop: 6 }}>Escolha o grupo dessas categorias em Configurações → Categorias e empregadores, ou dê categoria às compras do cartão.</div>}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
