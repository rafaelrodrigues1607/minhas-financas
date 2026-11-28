import React, { useEffect, useMemo, useRef, useState } from 'react'
import CategoryIcon from './CategoryIcon.jsx'
import { isNew } from '../lib/theme.js'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { fmt, fmtDM, MONTHS, MONTH_NAMES } from '../lib/format.js'
import { isAdvanced } from '../lib/advance.js'
import { todayIso } from '../lib/notifications.js'
import CardBadge from './CardBadge.jsx'

const idx = (y, m) => y * 12 + m
const fromIdx = i => ({ year: Math.floor((i - 1) / 12), month: ((i - 1) % 12) + 1 })
// sem acento e sem maiúscula: "farmacia" acha "FARMÁCIA"
const norm = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const PERIODS = [['month', 'Este mês'], ['3m', '3 meses'], ['12m', '12 meses'], ['year', 'Este ano'], ['all', 'Tudo']]
const TYPES = [['income', 'Receita'], ['expense', 'Despesa'], ['investment', 'Investimento']]
const STATUS = [['paid', 'Pago'], ['pending', 'Pendente'], ['late', 'Atrasado']]
const OTHERS = [['recurring', 'Recorrentes'], ['installments', 'Parcelados'], ['advanced', 'Adiantados']]

function rangeFor(period) {
  const now = new Date(), cur = idx(now.getFullYear(), now.getMonth() + 1)
  if (period === 'month') return [cur, cur]
  if (period === '3m') return [cur - 2, cur]
  if (period === '12m') return [cur - 11, cur]
  if (period === 'year') return [idx(now.getFullYear(), 1), idx(now.getFullYear(), 12)]
  return [0, Infinity]
}

// Busca em todos os meses: texto (lançamentos e compras das faturas) + filtros; resultados por mês, com total e exportação
export default function TransactionSearch({ user, cats, cards, rules, onOpenTx, navigate, onClose, stamp }) {
  const s = makeS()
  const [q, setQ] = useState('')
  const [period, setPeriod] = useState('12m')
  useEffect(() => { setData(null) }, [period])
  const [f, setF] = useState({ types: [], status: [], cats: [], cards: [], others: [], min: '', max: '' })
  const [showFilters, setShowFilters] = useState(false)
  const [expanded, setExpanded] = useState({})   // faturas abertas (compras embaixo da linha do cartão)
  const [data, setData] = useState(null)
  const inputRef = useRef(null)
  useEffect(() => { inputRef.current?.focus() }, [])

  // carrega o período uma vez; texto e filtros são aplicados na hora, sem nova consulta
  useEffect(() => {
    let alive = true
    ;(async () => {
      const [a, z] = rangeFor(period)
      const { data: periods } = await supabase.from('monthly_periods').select('id, year, month').eq('user_id', user.id)
      const ps = (periods || []).filter(p => idx(p.year, p.month) >= a && idx(p.year, p.month) <= z)
      const ids = ps.map(p => p.id)
      const txs = []
      for (let i = 0; i < ids.length; i += 100) {
        const { data: d } = await supabase.from('transactions').select('*').eq('user_id', user.id).in('period_id', ids.slice(i, i + 100))
        txs.push(...(d || []))
      }
      let itemsQ = supabase.from('card_invoice_items').select('id, card_id, description, amount, category_id, purchase_date, installment_number, installment_total, due_year, due_month, kind').eq('user_id', user.id).eq('projected', false)
      if (a > 0) itemsQ = itemsQ.gte('due_year', fromIdx(a).year)
      if (z !== Infinity) itemsQ = itemsQ.lte('due_year', fromIdx(z).year)
      const { data: items } = await itemsQ
      const pById = new Map(ps.map(p => [p.id, p]))
      if (alive) setData({
        txs: txs.map(t => { const p = pById.get(t.period_id); return { ...t, _m: p ? idx(p.year, p.month) : 0 } }),
        items: (items || []).filter(i => idx(i.due_year, i.due_month) >= a && idx(i.due_year, i.due_month) <= z).map(i => ({ ...i, _m: idx(i.due_year, i.due_month) })),
      })
    })()
    return () => { alive = false }
  }, [user.id, period, stamp])   // stamp: lançamentos mudaram (pagar, editar, excluir) → busca de novo

  const toggle = (key, v) => setF(x => ({ ...x, [key]: x[key].includes(v) ? x[key].filter(y => y !== v) : [...x[key], v] }))
  const activeCount = f.types.length + f.status.length + f.cats.length + f.cards.length + f.others.length + (f.min ? 1 : 0) + (f.max ? 1 : 0)

  const results = useMemo(() => {
    if (!data) return null
    const text = norm(q.trim())
    const today = todayIso()
    const min = parseFloat(String(f.min).replace(',', '.')), max = parseFloat(String(f.max).replace(',', '.'))
    const catOk = c => !f.cats.length || f.cats.includes(String(c))
    const amtOk = v => (isNaN(min) || v >= min) && (isNaN(max) || v <= max)
    const ruleOf = t => t.recurring_id ? rules.find(r => String(r.id) === String(t.recurring_id)) : null
    // compras filtradas quando a busca é por texto, categoria ou cartão; sem isso a linha do cartão representa a fatura
    const itemMode = !!text || f.cats.length > 0 || f.cards.length > 0
    const itemPass = it => (!text || norm(it.description).includes(text)) && catOk(it.category_id) && (!f.cards.length || f.cards.includes(String(it.card_id)))
      && amtOk(Math.abs(Number(it.amount))) && (!f.others.length || (f.others.includes('installments') && Number(it.installment_total) > 1))
      && (!f.types.length || f.types.includes('expense')) && !f.status.length
    const toItem = it => ({ kind: 'item', key: 'i' + it.id, m: it._m, desc: it.description, amount: Number(it.amount), type: 'expense', category_id: it.category_id, card_id: it.card_id, date: it.purchase_date, raw: it,
      extra: it.installment_total > 1 ? `${it.installment_number}/${it.installment_total}` : null })
    // compras de cada fatura (cartão + mês), para aparecerem embaixo da linha do cartão
    const byInvoice = new Map()
    for (const it of data.items) { const k = `${it.card_id}@${it._m}`; if (!byInvoice.has(k)) byInvoice.set(k, []); byInvoice.get(k).push(it) }
    const txPass = t => {
      if (f.types.length && !f.types.includes(t.type)) return false
      const late = t.status !== 'paid' && t.transaction_date && t.transaction_date < today
      if (f.status.length && !f.status.some(st => st === 'late' ? late : st === 'pending' ? t.status !== 'paid' : t.status === 'paid')) return false
      if (!catOk(t.category_id) || (f.cards.length && !f.cards.includes(String(t.card_id))) || !amtOk(Number(t.amount_actual || 0))) return false
      if (f.others.length) {
        const { year, month } = fromIdx(t._m), rule = ruleOf(t)
        if (!f.others.some(o => o === 'recurring' ? !!t.recurring_id : o === 'installments' ? rule?.mode === 'count' : isAdvanced(t, year, month))) return false
      }
      return true
    }
    const toTx = t => ({ kind: 'tx', key: 't' + t.id, m: t._m, desc: t.description, amount: Number(t.amount_actual || 0), type: t.type, category_id: t.category_id, card_id: t.card_id, date: t.transaction_date, raw: t,
      late: t.status !== 'paid' && t.transaction_date && t.transaction_date < today,
      extra: (() => { const r = ruleOf(t); return r?.mode === 'count' && t.recurrence_index ? `${t.recurrence_index}/${r.total_count}` : t.recurring_id ? '🔁' : null })() })
    const out = [], usedInvoices = new Set()
    for (const t of data.txs) {
      const invKey = t.card_id ? `${t.card_id}@${t._m}` : null
      const its = invKey ? byInvoice.get(invKey) || [] : []
      if (invKey) usedInvoices.add(invKey)
      const selfText = !text || norm(t.description).includes(text) || norm(t.empregador).includes(text)
      if (invKey && itemMode) {
        // linha do cartão: aparece se ela mesma bate ou se alguma compra da fatura bate
        const matched = its.filter(itemPass)
        const selfOk = selfText && txPass(t) && !(f.cats.length && !catOk(t.category_id))
        if (!selfOk && !matched.length) continue
        const row = toTx(t)
        row.children = (matched.length ? matched : its).map(toItem)
        row.childrenMatched = matched.length > 0
        row.count = matched.length ? matched.reduce((a, it) => a + Number(it.amount), 0) : row.amount   // soma só as compras encontradas
        out.push(row)
        continue
      }
      if (!selfText || !txPass(t)) continue
      const row = toTx(t)
      if (its.length) { row.children = its.map(toItem); row.childrenMatched = false }
      row.count = row.amount
      out.push(row)
    }
    // compras de faturas sem linha do cartão no período (ex.: mês ainda não aberto): uma linha "fatura" agrupando
    if (itemMode) {
      for (const [k, its] of byInvoice) {
        if (usedInvoices.has(k)) continue
        const matched = its.filter(itemPass)
        if (!matched.length) continue
        const card = cards.find(c => String(c.id) === String(its[0].card_id))
        out.push({ kind: 'invoice', key: 'f' + k, m: its[0]._m, desc: card ? card.name : 'Fatura do cartão', amount: matched.reduce((a, it) => a + Number(it.amount), 0), type: 'expense', card_id: its[0].card_id,
          children: matched.map(toItem), childrenMatched: true, count: matched.reduce((a, it) => a + Number(it.amount), 0) })
      }
    }
    out.sort((a, b) => b.m - a.m || String(b.date || '').localeCompare(String(a.date || '')))
    const groups = []
    for (const r of out) { let g = groups[groups.length - 1]; if (!g || g.m !== r.m) { g = { m: r.m, rows: [], exp: 0, inc: 0 }; groups.push(g) } g.rows.push(r); if (r.type === 'income') g.inc += r.count; else g.exp += r.count }
    return { rows: out, groups, exp: out.filter(r => r.type !== 'income').reduce((a, r) => a + r.count, 0), inc: out.filter(r => r.type === 'income').reduce((a, r) => a + r.count, 0),
      flat: out.flatMap(r => r.childrenMatched ? r.children : [r]) }
  }, [data, q, f, rules, cards])

  const exportCsv = () => {
    const cat = id => cats.find(c => String(c.id) === String(id))?.name || ''
    const card = id => cards.find(c => String(c.id) === String(id))?.name || ''
    const head = ['Mês', 'Data', 'Descrição', 'Tipo', 'Categoria', 'Cartão', 'Valor', 'Status']
    const lines = results.flat.map(r => { const { year, month } = fromIdx(r.m); return [`${MONTHS[month - 1]}/${year}`, r.date ? fmtDM(r.date) : '', `"${String(r.desc || '').replace(/"/g, '""')}"`,
      r.kind === 'item' ? 'Compra no cartão' : r.type === 'income' ? 'Receita' : r.type === 'investment' ? 'Investimento' : 'Despesa', cat(r.category_id), card(r.card_id), r.amount.toFixed(2).replace('.', ','),
      r.kind === 'item' ? '' : r.raw.status === 'paid' ? 'Pago' : 'Pendente'] })
    const blob = new Blob(['﻿' + [head.join(';'), ...lines.map(l => l.join(';'))].join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob), a = document.createElement('a')
    a.href = url; a.download = `busca-${q.trim() ? norm(q.trim()).replace(/[^a-z0-9]+/g, '-') : 'filtros'}.csv`; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }

  const chip = (on, label, onClick, key) => (
    <button key={key || label} onClick={onClick} aria-pressed={on} style={{ ...s.btnS, padding: '5px 11px', fontSize: 12, whiteSpace: 'nowrap', ...(on ? { background: T.green + '22', color: T.green, borderColor: T.green + '66', fontWeight: 600 } : {}) }}>{label}</button>
  )
  const group = (title, children) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ fontSize: 11, color: T.muted, textTransform: 'uppercase', letterSpacing: 1 }}>{title}</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{children}</div>
    </div>
  )
  const expCats = cats.filter(c => c.type !== 'income' || f.types.includes('income'))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: 1 }}>
          <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', fontSize: 14, color: T.muted }}>🔍</span>
          <input ref={inputRef} value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar em lançamentos e compras do cartão" aria-label="Buscar"
            style={{ ...s.input, paddingLeft: 34 }} />
        </div>
        <button onClick={onClose} style={{ ...s.btnS, padding: '9px 12px', fontSize: 12, whiteSpace: 'nowrap' }}>✕ Fechar</button>
      </div>

      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
        {PERIODS.map(([v, l]) => chip(period === v, l, () => setPeriod(v), v))}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <button onClick={() => setShowFilters(v => !v)} style={{ ...s.btnS, padding: '6px 12px', fontSize: 12 }}>⚙️ Filtros{activeCount ? ` (${activeCount})` : ''} {showFilters ? '▴' : '▾'}</button>
        {activeCount > 0 && <button onClick={() => setF({ types: [], status: [], cats: [], cards: [], others: [], min: '', max: '' })} style={{ background: 'none', border: 'none', color: T.blue, fontSize: 12, cursor: 'pointer' }}>Limpar filtros</button>}
        {results?.rows.length > 0 && <button onClick={exportCsv} title="Exportar planilha (abre no Excel)" style={{ ...s.btnS, marginLeft: 'auto', padding: '6px 12px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3" fill="#1D6F42" /><path d="M3 9h18M3 15h18M9 9v12M15 9v12" stroke="#fff" strokeWidth="1.4" opacity=".9" /></svg>Exportar</button>}
      </div>

      {showFilters && (
        <div style={{ ...s.card, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {group('Tipo', TYPES.map(([v, l]) => chip(f.types.includes(v), l, () => toggle('types', v), v)))}
          {group('Status', STATUS.map(([v, l]) => chip(f.status.includes(v), l, () => toggle('status', v), v)))}
          {group('Categoria', expCats.map(c => chip(f.cats.includes(String(c.id)), `${c.icon || ''} ${c.name}`, () => toggle('cats', String(c.id)), c.id)))}
          {cards.length > 0 && group('Cartão', cards.map(c => chip(f.cards.includes(String(c.id)), c.name, () => toggle('cards', String(c.id)), c.id)))}
          {group('Valor (R$)', <>
            <input inputMode="decimal" placeholder="mínimo" value={f.min} onChange={e => setF(x => ({ ...x, min: e.target.value }))} style={{ ...s.input, width: 110, padding: '6px 8px' }} />
            <span style={{ color: T.muted, alignSelf: 'center' }}>até</span>
            <input inputMode="decimal" placeholder="máximo" value={f.max} onChange={e => setF(x => ({ ...x, max: e.target.value }))} style={{ ...s.input, width: 110, padding: '6px 8px' }} />
          </>)}
          {group('Outros', OTHERS.map(([v, l]) => chip(f.others.includes(v), l, () => toggle('others', v), v)))}
        </div>
      )}

      {!results ? <div style={{ padding: 24, textAlign: 'center', color: T.muted, fontSize: 13 }}>⏳ Buscando…</div> : (
        <>
          <div style={{ fontSize: 13, color: T.text }}>
            <b>{results.flat.length}</b> {results.flat.length === 1 ? 'resultado' : 'resultados'}
            {results.exp > 0 && <> · <span style={{ ...s.mono, color: T.red }}>{fmt(results.exp)}</span></>}
            {results.inc > 0 && <> · <span style={{ ...s.mono, color: T.green }}>{fmt(results.inc)}</span> em receitas</>}
          </div>
          {results.rows.length === 0 ? (
            <div style={{ ...s.card, textAlign: 'center', fontSize: 13, color: T.muted }}>Nada encontrado{q.trim() ? ` para "${q.trim()}"` : ''}. Tente outro período ou menos filtros.</div>
          ) : results.groups.slice(0, 36).map(g => {
            const { year, month } = fromIdx(g.m)
            return (
              <div key={g.m} style={{ ...s.card, padding: 0, overflow: 'hidden' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 14px', background: T.border + '55', fontSize: 12 }}>
                  <span style={{ fontWeight: 700, color: T.text }}>{MONTH_NAMES[month - 1]} {year}</span>
                  <span style={{ ...s.mono, color: T.muted2 }}>{fmt(g.exp || g.inc)}</span>
                </div>
                {g.rows.slice(0, 200).map(r => {
                  const cat = cats.find(c => String(c.id) === String(r.category_id))
                  const card = r.card_id ? cards.find(c => String(c.id) === String(r.card_id)) : null
                  const kids = r.children || []
                  const isOpen = r.childrenMatched || expanded[r.key]
                  return (
                    <div key={r.key} style={{ borderTop: `1px solid ${T.border}` }}>
                      <div onClick={() => r.kind === 'tx' ? onOpenTx(r.raw) : navigate?.('cards', { cardId: r.card_id, year, month })}
                        style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', cursor: 'pointer' }}>
                        {card ? <CardBadge card={card} size={isNew() ? 36 : 24} /> : <CategoryIcon cat={cat} size={36} classicSize={18} />}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 13, color: T.text, overflowWrap: 'anywhere' }}>{r.desc}{r.extra && <span style={{ fontSize: 10, color: T.blue, background: T.blue + '1a', borderRadius: 4, padding: '1px 5px', marginLeft: 6 }}>{r.extra}</span>}</div>
                          <div style={{ fontSize: 11, color: T.muted, marginTop: 2 }}>
                            {r.kind === 'invoice' ? 'Fatura do cartão' : cat?.name || ''}{r.date ? <> · <b style={{ color: T.text }}>{fmtDM(r.date)}</b></> : null}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <div style={{ ...s.mono, fontSize: 13, fontWeight: 600, color: r.type === 'income' ? T.green : r.type === 'investment' ? T.blue : T.red }}>{fmt(r.amount)}</div>
                          {r.kind === 'tx' && <div style={{ fontSize: 10, color: r.raw.status === 'paid' ? T.green : r.late ? T.red : T.yellow }}>{r.raw.status === 'paid' ? '✓ pago' : r.late ? 'atrasado' : 'pendente'}</div>}
                        </div>
                      </div>
                      {kids.length > 0 && (
                        <div style={{ margin: '0 14px 10px 48px', borderLeft: `2px solid ${T.blue}55`, paddingLeft: 10 }}>
                          {!r.childrenMatched && (
                            <button onClick={() => setExpanded(x => ({ ...x, [r.key]: !x[r.key] }))} style={{ background: 'none', border: 'none', color: T.blue, fontSize: 12, cursor: 'pointer', padding: '2px 0', fontFamily: 'inherit' }}>
                              {isOpen ? '▾' : '▸'} {kids.length} {kids.length === 1 ? 'compra' : 'compras'} desta fatura
                            </button>
                          )}
                          {r.childrenMatched && <div style={{ fontSize: 11, color: T.blue, padding: '2px 0' }}>{kids.length} {kids.length === 1 ? 'compra encontrada' : 'compras encontradas'} · {fmt(r.count)}</div>}
                          {isOpen && kids.slice(0, 300).map(k => {
                            const kc = cats.find(c => String(c.id) === String(k.category_id))
                            return (
                              <div key={k.key} onClick={() => navigate?.('cards', { cardId: k.card_id, year, month })} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', cursor: 'pointer', borderTop: `1px dashed ${T.border}` }}>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div style={{ fontSize: 12, color: T.text, overflowWrap: 'anywhere' }}>{k.desc}{k.extra && <span style={{ fontSize: 10, color: T.blue, background: T.blue + '1a', borderRadius: 4, padding: '1px 5px', marginLeft: 6 }}>{k.extra}</span>}</div>
                                  <div style={{ fontSize: 10, color: T.muted }}>{kc ? `${kc.icon || ''} ${kc.name}` : 'Sem categoria'}{k.date ? <> · {fmtDM(k.date)}</> : null}</div>
                                </div>
                                <div style={{ ...s.mono, fontSize: 12, color: k.amount < 0 ? T.green : T.text, flexShrink: 0 }}>{fmt(k.amount)}</div>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </>
      )}
    </div>
  )
}
