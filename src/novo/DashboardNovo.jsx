import React, { useState, useEffect, useCallback, useRef } from 'react'
import { markTxPaid, paidAtPatch } from '../lib/paidAt.js'
import MonthPicker from './MonthPickerNovo.jsx'
import CategoryIcon from './CategoryIcon.jsx'
import { supabase, API_BASE } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { fmt } from '../lib/format.js'
import { loadCards, rememberPeriods } from '../lib/cards.js'
import { coversMonth } from '../lib/recurring.js'
import { todayIso, shiftIso } from '../lib/notifications.js'
import CardBadge from '../components/CardBadge.jsx'
import { groupBreakdown, groupLines, incomeOf, targetsOf } from '../lib/incomeGroups.js'
import { effectiveLimits, budgetLevel } from '../lib/budget.js'
import { totals, monthElapsed, expenseLines, byCategory, categoryRows, upcomingList, summarySentences, highlights, positiveStreak, aiFacts, prevOf } from '../lib/overview.js'

// Visão geral no visual novo (o clássico continua em components/Dashboard.jsx, sem mudanças)
// Seções da página (a saudação fica sempre no topo)
const SECTIONS = [
  { id: 'summary', label: 'Resumo do mês' },
  { id: 'leftover', label: 'Quanto sobra' },
  { id: 'groups', label: 'Distribuição da renda' },
  { id: 'upcoming', label: 'Próximos vencimentos' },
  { id: 'categories', label: 'Orçamento e categorias' },
  { id: 'highlights', label: 'Destaques' },
]
const LAYOUT_KEY = 'overview-layout'
function readLayout() {
  try {
    const l = JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null')
    if (l && Array.isArray(l.order)) {
      const order = [...l.order.filter(id => SECTIONS.some(s => s.id === id)), ...SECTIONS.map(s => s.id).filter(id => !l.order.includes(id))]
      return { order, hidden: l.hidden || [] }
    }
  } catch {}
  return { order: SECTIONS.map(s => s.id), hidden: [] }
}
const aiKey = (uid, y, m) => `overview-ai:${uid}:${y}-${m}`
const readAi = (uid, y, m) => { try { return JSON.parse(localStorage.getItem(aiKey(uid, y, m)) || 'null') } catch { return null } }

function greeting(name) {
  const h = new Date().getHours()
  const g = h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'
  return name ? `${g}, ${name}` : g
}
const longDate = () => { const x = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()); return x.charAt(0).toUpperCase() + x.slice(1) }
const pct0 = v => `${Math.round(v * 100)}%`
const Sparkle = ({ size = 16 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></svg>
const CalIcon = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg>
const AlertIcon = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4M12 17h.01" /></svg>

function Loader() {
  return <div style={{ display: 'flex', justifyContent: 'center', padding: 32, color: T.muted, fontSize: 13 }}>⏳ Carregando...</div>
}
function Title({ children, right }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8 }}>
      <div style={{ fontSize: 13, color: T.muted, fontWeight: 600 }}>{children}</div>
      {right}
    </div>
  )
}
function Bar({ value, color, marker }) {
  return (
    <div style={{ position: 'relative', background: T.bg, borderRadius: 999, height: 8 }}>
      <div style={{ width: Math.max(0, Math.min(value, 1)) * 100 + '%', background: color, borderRadius: 999, height: '100%', transition: 'width .5s' }} />
      {marker != null && <div title="Quanto do mês já passou" style={{ position: 'absolute', top: -3, left: `calc(${Math.min(marker, 1) * 100}% - 1px)`, width: 2, height: 13, background: T.text, borderRadius: 1 }} />}
    </div>
  )
}

// Busca e calcula tudo da visão geral de um mês (usada também para adiantar os meses vizinhos)
const periodIds = new Map()
async function fetchOverview(userId, year, month) {
    const today = todayIso()
    const [py, pm] = prevOf(year, month)
    // itens de fatura e faturas importadas não dependem do período; os lançamentos já saem aqui se o id do mês for conhecido
    const itemsOf = (y, m) => supabase.from('card_invoice_items').select('card_id, description, amount, category_id, due_year, due_month').eq('user_id', userId).eq('projected', false).eq('due_year', y).eq('due_month', m)
    const txOfId = id => supabase.from('transactions').select('*').eq('user_id', userId).eq('period_id', id)
    const knownTx = (y, m) => { const id = periodIds.get(`${userId}:${y}-${m}`); return id ? txOfId(id).then(r => ({ ...r, pid: id })) : Promise.resolve(null) }
    const [{ data: profile }, { data: periods }, { data: cats }, cr, { data: balances }, { data: pend }, { data: rules }, { data: items0 }, { data: prevItems0 }, { data: its }, k1, k2, { data: budgetRows }] = await Promise.all([
      supabase.from('user_profiles').select('*').eq('id', userId).single(),
      supabase.from('monthly_periods').select('id, year, month').eq('user_id', userId),
      supabase.from('categories').select('*').eq('user_id', userId),
      loadCards(userId),
      supabase.from('monthly_balance').select('year, month, balance').eq('user_id', userId),
      supabase.from('transactions').select('id, description, amount_actual, transaction_date, card_id, status, type')
        .eq('user_id', userId).eq('type', 'expense').eq('status', 'pending')
        .gte('transaction_date', shiftIso(today, -30)).lte('transaction_date', shiftIso(today, 7)),
      supabase.from('recurring_rules').select('*').eq('user_id', userId),
      itemsOf(year, month), itemsOf(py, pm),
      supabase.from('card_invoice_items').select('card_id, due_year, due_month').eq('user_id', userId).eq('projected', false).gte('due_year', +today.slice(0, 4) - 1),
      knownTx(year, month), knownTx(py, pm),
      supabase.from('category_budgets').select('category_id, year, month, amount, only_month').eq('user_id', userId),
    ])
    for (const p of periods || []) periodIds.set(`${userId}:${p.year}-${p.month}`, p.id)
    rememberPeriods(userId, periods)
    const per = (y, m) => (periods || []).find(p => p.year === y && p.month === m)
    const cur = per(year, month), prev = per(py, pm)
    // se o id conhecido estava certo, reaproveita; senão busca agora
    const txFor = (p, known) => !p ? Promise.resolve({ data: [] }) : known && known.pid === p.id ? Promise.resolve(known) : txOfId(p.id)
    const [{ data: txs }, { data: prevTxs }] = await Promise.all([txFor(cur, k1), txFor(prev, k2)])
    const hasCards = cr.ready && cr.cards.length
    const items = hasCards ? items0 || [] : [], prevItems = hasCards ? prevItems0 || [] : []
    const imported = new Set(hasCards ? (its || []).map(i => `${i.card_id}@${i.due_year}-${i.due_month}`) : [])
    const expCats = (cats || []).filter(c => c.type !== 'income')
    const lines = expenseLines(txs || [], items || [])
    const t = totals(txs || []), prevT = prev ? totals(prevTxs || []) : null
    const curCats = byCategory(lines, expCats)
    const catRows = categoryRows(curCats, byCategory(expenseLines(prevTxs || [], prevItems || []), expCats))
    // Orçamento do mês: gasto x limite de cada categoria com limite (vazio se não houver limites)
    const limits = effectiveLimits(budgetRows || [], year, month)
    const spentOf = new Map(curCats.map(c => [c.id, c.amount]))
    const budget = [...limits].map(([id, l]) => { const c = expCats.find(x => String(x.id) === id); return c ? { id, name: c.name, icon: c.icon || '•', limit: l.amount, spent: spentOf.get(id) || 0 } : null })
      .filter(Boolean).sort((a, b) => b.spent / b.limit - a.spent / a.limit)
    const unbudgeted = curCats.filter(c => !limits.has(c.id))
    const upcoming = upcomingList(pend || [], cr.cards, imported, today)
    // metas da renda: Investido compara com Objetivos + Aposentadoria; despesas por grupo ficam no cartão "Distribuição da renda"
    const tg = targetsOf(profile)
    const targets = { despesas: tg.essencial, investimentos: tg.objetivos + tg.aposentadoria }
    const elapsed = monthElapsed(year, month, today)
    const sentences = summarySentences({ year, month, t, prevT, catRows, upcoming, targetInvest: targets.investimentos, elapsed, today })
    const recurringMonthly = (rules || []).filter(r => r.active !== false && (r.type || 'expense') === 'expense' && coversMonth(r, year, month)).reduce((a, r) => a + Number(r.amount || 0), 0)
    const hl = highlights({ lines, catRows, recurringMonthly, streak: positiveStreak(balances || [], year, month), t })
    const name = (profile?.full_name || '').trim().split(/\s+/)[0] || ''
    const income = incomeOf(txs || [])
    const groups = groupBreakdown(groupLines(txs || [], items || []), cats || [], income, targetsOf(profile))
    return { key: `${year}-${month}`, year, month, income, groups, t, prevT, catRows, budget, unbudgeted, upcoming, sentences, hl, targets, elapsed, name, lines }
}

// Última visão de cada mês: aparece na hora (inclusive ao reabrir o app) e é atualizada em seguida
const memCache = new Map()
const lsKey = (uid, k) => `overview-cache:${uid}:${k}`
function readCached(uid, k) {
  if (memCache.has(`${uid}:${k}`)) return memCache.get(`${uid}:${k}`)
  try { const v = JSON.parse(localStorage.getItem(lsKey(uid, k)) || 'null'); if (v?.key === k) return v } catch {}
  return null
}
function writeCached(uid, k, v) {
  memCache.set(`${uid}:${k}`, v)
  try { localStorage.setItem(lsKey(uid, k), JSON.stringify(v)) } catch {}
}

export default function DashboardNovo({ user, navigate, navAt }) {
  const s = makeS()
  const box = (r = 18) => ({ background: T.surface, borderRadius: r, boxShadow: s.shadow, border: 'none', padding: 18 })
  const btnP = { height: 42, borderRadius: 12, display: 'inline-flex', alignItems: 'center', gap: 8, padding: '0 16px', fontWeight: 600, fontSize: 14, border: 'none', background: T.brand, color: '#fff', cursor: 'pointer', fontFamily: 'inherit' }
  const btnG = { background: T.surface, color: T.text, border: 'none', boxShadow: s.shadow, borderRadius: 12, height: 42, display: 'inline-flex', alignItems: 'center', gap: 8, padding: '0 16px', fontWeight: 600, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }
  const pillBtn = (c, solid) => ({ fontSize: 12, fontWeight: 600, borderRadius: 999, padding: '5px 12px', cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0, border: 'none', background: solid ? c : c + '1a', color: solid ? '#fff' : c })
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [d, setD] = useState(null)
  const [loading, setLoading] = useState(true)
  const [rt, setRt] = useState(0)
  const [layout, setLayout] = useState(readLayout)
  const [editing, setEditing] = useState(false)
  const [paying, setPaying] = useState(null)
  const [ai, setAi] = useState(() => readAi(user.id, now.getFullYear(), now.getMonth() + 1))
  const [aiBusy, setAiBusy] = useState(false)
  const [aiError, setAiError] = useState('')
  const [aiOpen, setAiOpen] = useState(false)

  const shown = useRef(null)
  const load = useCallback(async () => {
    const k = `${year}-${month}`
    if (shown.current !== k) {
      shown.current = k
      const c = readCached(user.id, k)
      if (c) { setD(c); setLoading(false) } else setLoading(true)
    }
    try {
      const v = await fetchOverview(user.id, year, month)
      writeCached(user.id, k, v)
      if (shown.current !== k) return // já trocou de mês
      setD(v); setLoading(false)
      // adianta os meses vizinhos para a troca de mês ser instantânea
      for (const [y, m] of [prevOf(year, month), month === 12 ? [year + 1, 1] : [year, month + 1]]) {
        if (!memCache.has(`${user.id}:${y}-${m}`)) fetchOverview(user.id, y, m).then(x => writeCached(user.id, `${y}-${m}`, x)).catch(() => {})
      }
    } catch { if (shown.current === k) setLoading(false) }
  }, [user.id, year, month])

  useEffect(() => { load() }, [load])
  useEffect(() => { if (rt || navAt) load() }, [rt, navAt]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setAi(readAi(user.id, year, month)); setAiError(''); setAiOpen(false) }, [user.id, year, month])
  useEffect(() => {
    const ch = supabase.channel('dash-live-' + user.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions', filter: `user_id=eq.${user.id}` }, () => setRt(x => x + 1))
      .subscribe()
    return () => supabase.removeChannel(ch)
  }, [user.id])

  const saveLayout = l => { setLayout(l); try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(l)) } catch {} }
  const move = (id, dir) => {
    const o = [...layout.order], i = o.indexOf(id), j = i + dir
    if (j < 0 || j >= o.length) return
    ;[o[i], o[j]] = [o[j], o[i]]
    saveLayout({ ...layout, order: o })
  }
  const toggle = id => saveLayout({ ...layout, hidden: layout.hidden.includes(id) ? layout.hidden.filter(x => x !== id) : [...layout.hidden, id] })

  const pay = async tx => {
    setPaying(tx.id)
    await markTxPaid(tx)   // guarda também a data do pagamento
    await load(); setPaying(null)
  }

  const analyze = async () => {
    setAiBusy(true); setAiError('')
    try {
      const facts = aiFacts({ year, month, t: d.t, prevT: d.prevT, catRows: d.catRows, upcoming: d.upcoming, lines: d.lines, targets: d.targets, sentences: d.sentences })
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch(API_BASE + '/api/overview/analyze', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` }, body: JSON.stringify({ facts }),
      })
      let body = null; try { body = await res.json() } catch {}
      if (!res.ok) throw new Error(body?.error || `Falha na análise (${res.status}).`)
      const v = { at: new Date().toISOString(), data: body.data }
      setAi(v); setAiOpen(true); try { localStorage.setItem(aiKey(user.id, year, month), JSON.stringify(v)) } catch {}
    } catch (e) { setAiError(e.message) }
    setAiBusy(false)
  }

  const go = (tab, params) => navigate?.(tab, params)

  const sections = !d ? {} : {
    summary: (
      <div style={box()}>
        <Title>Resumo de {new Intl.DateTimeFormat('pt-BR', { month: 'long' }).format(new Date(d.year, d.month - 1, 1))}</Title>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {d.sentences.map((x, i) => <p key={i} style={{ fontSize: 14.5, color: T.text, lineHeight: 1.5, margin: 0 }}>{x}</p>)}
        </div>
        <div style={{ marginTop: 14, paddingTop: 12, borderTop: `1px solid ${T.border}` }}>
          {ai?.data ? (
            <div>
              <button onClick={() => setAiOpen(o => !o)} aria-expanded={aiOpen} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
                <span>
                  <span style={{ fontSize: 13.5, fontWeight: 600, color: T.brand, display: 'inline-flex', alignItems: 'center', gap: 6 }}><Sparkle /> {aiOpen ? 'Ocultar análise da IA' : 'Ver análise da IA'}</span>
                  <span style={{ display: 'block', fontSize: 11, color: T.muted, marginTop: 2 }}>de {new Date(ai.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                </span>
                <span style={{ fontSize: 14, color: T.muted2, transform: aiOpen ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }}>▾</span>
              </button>
              {aiOpen && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: T.text, marginBottom: 6 }}>{ai.data.titulo}</div>
                  {(ai.data.analise || []).map((p, i) => <p key={i} style={{ fontSize: 13, color: T.muted2, lineHeight: 1.55, margin: '0 0 8px' }}>{p}</p>)}
                  {ai.data.dicas?.length > 0 && (
                    <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                      {ai.data.dicas.map((p, i) => <li key={i} style={{ fontSize: 13, color: T.text, lineHeight: 1.5, marginBottom: 4 }}>{p}</li>)}
                    </ul>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                    <button onClick={analyze} disabled={aiBusy} style={{ ...btnG, height: 36, fontSize: 13 }}>{aiBusy ? 'Analisando…' : '↻ Gerar nova análise'}</button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13, color: T.muted }}>Quer uma análise mais completa, com dicas?</span>
              <button onClick={analyze} disabled={aiBusy || (!d.t.income && !d.t.expense)} style={{ ...btnP, opacity: aiBusy || (!d.t.income && !d.t.expense) ? 0.6 : 1 }}><Sparkle size={18} />{aiBusy ? 'Analisando…' : 'Analisar com IA'}</button>
            </div>
          )}
          {aiError && <div style={{ fontSize: 12, color: T.red, marginTop: 8 }}>{aiError}</div>}
        </div>
      </div>
    ),
    leftover: (() => {
      const { t, targets, elapsed } = d
      const eP = t.income > 0 ? t.expense / t.income : 0, iP = t.income > 0 ? t.investment / t.income : 0
      const paidP = t.expense > 0 ? t.paid.expense / t.expense : 0
      return (
        <div style={box(20)}>
          <div style={{ fontSize: 13, color: T.muted, fontWeight: 500 }}>Quanto sobra no fim do mês</div>
          <div style={{ ...s.mono, fontSize: 32, fontWeight: 700, letterSpacing: '-0.03em', color: t.leftover >= 0 ? T.green : T.red, margin: '4px 0 4px' }}>{fmt(t.leftover)}</div>
          <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45 }}>receitas − despesas − investimentos, contando o que ainda está pendente · disponível agora: <b style={{ color: T.text }}>{fmt(t.available)}</b></div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8, marginTop: 14 }}>
            {[
              { l: 'Receita', v: t.income, sub: t.income ? `${pct0(t.income ? t.paid.income / t.income : 0)} recebida` : '', c: T.green },
              { l: 'Despesas', v: t.expense, sub: t.income ? `${pct0(eP)} da receita` : '', c: T.text, sc: T.muted },
              { l: 'Investido', v: t.investment, sub: t.income ? `${pct0(iP)} · meta ${targets.investimentos}%` : '', c: T.text, sc: iP * 100 < targets.investimentos ? T.yellow : T.green },
            ].map(k => (
              <div key={k.l} style={{ minWidth: 0, background: T.bg, borderRadius: 12, padding: 10 }}>
                <div style={{ fontSize: 11.5, color: T.muted, fontWeight: 500 }}>{k.l}</div>
                <div style={{ ...s.mono, fontSize: 14, fontWeight: 600, color: k.c, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{fmt(k.v).replace('R$\u00a0', '')}</div>
                <div style={{ fontSize: 10.5, color: k.sc || T.muted, marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={k.sub}>{k.sub.replace(' · meta ', ' de ')}</div>
              </div>
            ))}
          </div>
          {t.expense > 0 && (
            <div style={{ marginTop: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, color: T.muted, marginBottom: 8 }}>
                <span>Despesas pagas: <b style={{ color: T.text, fontWeight: 600 }}>{pct0(paidP)}</b></span>
                <span>Mês decorrido: <b style={{ color: T.text, fontWeight: 600 }}>{pct0(elapsed)}</b></span>
              </div>
              <Bar value={paidP} color={T.brand} marker={elapsed} />
            </div>
          )}
        </div>
      )
    })(),
    groups: d.groups ? (() => {
      const st = { ok: T.green, warn: T.yellow, over: T.red, low: T.red }
      const ess = d.groups.find(g => g.id === 'essencial')
      return (
        <div style={box()}>
          <Title right={<button onClick={() => go('reports', { tab: 'groups' })} style={{ background: 'none', border: 'none', color: T.brand, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', padding: 0, fontFamily: 'inherit' }}>Ver detalhes ›</button>}>Distribuição da renda</Title>
          <div style={{ fontSize: 12.5, color: T.muted, marginTop: -6, marginBottom: 12 }}>{d.income > 0 ? <>Do que entrou no mês: <b style={{ color: T.text }}>{fmt(d.income)}</b></> : 'Nenhuma receita lançada neste mês ainda.'}</div>
          {d.groups.map(g => (
            <div key={g.id} style={{ padding: '7px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 5 }}>
                <span style={{ fontSize: 14, color: T.text, display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}><span style={{ width: 8, height: 8, borderRadius: 999, background: g.color, flexShrink: 0 }} />{g.label}</span>
                <span style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexShrink: 0 }}>
                  {g.pct != null && g.target != null && <span style={{ fontSize: 12, fontWeight: 600, color: st[g.status] || T.muted }}>{Math.round(g.pct)}% <span style={{ color: T.muted, fontWeight: 500 }}>de {g.target}%</span></span>}
                  <span style={{ ...s.mono, fontSize: 13, color: T.text }}>{fmt(g.amount)}</span>
                </span>
              </div>
              {g.target != null && d.income > 0 && (
                <div style={{ position: 'relative', background: T.bg, borderRadius: 999, height: 8 }}>
                  <div style={{ width: Math.min(100, g.pct / Math.max(g.target, 1) * 100 * 0.8) + '%', background: g.color, borderRadius: 999, height: '100%', transition: 'width .5s' }} />
                  <div title={`Meta: ${g.target}% da renda`} style={{ position: 'absolute', top: -3, left: 'calc(80% - 1px)', width: 2, height: 13, background: T.text, borderRadius: 1 }} />
                </div>
              )}
            </div>
          ))}
          {ess?.status === 'over' && <div style={{ marginTop: 10, fontSize: 12.5, color: T.red, background: T.red + '12', borderRadius: 12, padding: '8px 10px' }}>Os gastos essenciais passaram de {ess.target}% da renda: o orçamento está acima do que a renda comporta. Vale buscar alternativas mais baratas ou aumentar os ganhos.</div>}
          <div style={{ fontSize: 11, color: T.muted, marginTop: 8 }}>A marca na barra é a meta. Objetivos e Aposentadoria: o ideal é chegar na meta; nos outros, ficar abaixo dela.</div>
        </div>
      )
    })() : null,
    upcoming: (
      <div style={{ ...box(), padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '14px 16px 6px' }}><Title>Próximos vencimentos · 7 dias</Title></div>
        {d.upcoming.length === 0 ? (
          <p style={{ color: T.muted, fontSize: 13, textAlign: 'center', padding: '8px 16px 18px' }}>Nada vencendo nos próximos 7 dias.</p>
        ) : d.upcoming.map(u => {
          const color = u.late > 0 ? T.red : u.late === 0 ? T.yellow : T.muted2
          const noValue = !(Number(u.tx.amount_actual) > 0)
          return (
            <div key={u.tx.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 16px', borderTop: `1px solid ${T.border}` }}>
              {u.card ? <span style={{ position: 'relative', display: 'inline-flex', flexShrink: 0 }}><CardBadge card={u.card} size={38} /><span style={{ position: 'absolute', inset: 0, borderRadius: 11, boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.14)', pointerEvents: 'none' }} /></span>
                : <span style={{ width: 38, height: 38, borderRadius: 12, flexShrink: 0, display: 'grid', placeItems: 'center', background: (u.late > 0 ? T.red : T.brand) + '1a', color: u.late > 0 ? T.red : T.brand }}>{u.late > 0 ? <AlertIcon /> : <CalIcon />}</span>}
              <div style={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => u.card ? go('cards', { cardId: u.card.id, year: u.year, month: u.month }) : go('transactions', { year: u.year, month: u.month })}>
                <div style={{ fontSize: 14.5, fontWeight: 500, color: T.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.name}</div>
                <div style={{ fontSize: 12.5, color, marginTop: 2 }}>{u.when}{u.notImported ? <span style={{ color: T.red }}> · fatura não importada</span> : null}</div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
              <div style={{ ...s.mono, fontSize: 14.5, fontWeight: 600, color: T.text }}>{noValue ? '—' : fmt(u.tx.amount_actual)}</div>
              {u.notImported ? (
                <button onClick={() => go('cards', { cardId: u.card.id, year: u.year, month: u.month })} style={pillBtn(T.brand, false)}>Importar</button>
              ) : (
                <button onClick={() => pay(u.tx)} disabled={paying === u.tx.id || noValue} style={{ ...pillBtn(T.brand, true), opacity: noValue ? 0.5 : 1 }}>{paying === u.tx.id ? '…' : 'Pagar'}</button>
              )}
              </div>
            </div>
          )
        })}
      </div>
    ),
    categories: d.budget?.length ? (() => {
      const color = lv => lv === 'over' ? T.red : lv === 'warn' ? T.yellow : T.green
      const other = d.unbudgeted || []
      return (
        <div style={box()}>
          <Title right={<button onClick={() => go('budget')} style={{ background: 'none', border: 'none', color: T.brand, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', padding: 0, fontFamily: 'inherit' }}>Ajustar limites ›</button>}>Orçamento do mês</Title>
          {d.budget.map(b => {
            const lv = budgetLevel(b.spent, b.limit), p = Math.round(b.spent / b.limit * 100)
            return (
              <div key={b.id} title={`${b.name}: ${fmt(b.spent)} de ${fmt(b.limit)}`} onClick={() => go('budget')} style={{ padding: '8px 0', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 12 }}>
                <CategoryIcon cat={b} size={34} />
                <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 6 }}>
                  <span style={{ fontSize: 14, fontWeight: 500, color: T.text, minWidth: 0, overflowWrap: 'anywhere' }}>{b.name}</span>
                  <span style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexShrink: 0 }}>
                    <span style={{ fontSize: 11.5, color: color(lv), fontWeight: 600 }}>{p}%</span>
                    <span style={{ ...s.mono, fontSize: 12.5, fontWeight: 600, color: T.text }}>{fmt(b.spent)} <span style={{ color: T.muted }}>/ {fmt(b.limit)}</span></span>
                  </span>
                </div>
                <div style={{ background: T.bg, borderRadius: 999, height: 6, overflow: 'hidden' }}>
                  <div style={{ width: Math.min(100, p) + '%', background: color(lv), borderRadius: 999, height: '100%' }} />
                </div>
                </div>
              </div>
            )
          })}
          {other.length > 0 && (
            <div style={{ fontSize: 12.5, color: T.muted, marginTop: 10, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
              Sem limite: {other.slice(0, 3).map(c => `${c.name} ${fmt(c.amount)}`).join(' · ')}{other.length > 3 ? ` · +${other.length - 3}` : ''}
            </div>
          )}
        </div>
      )
    })() : (() => {
      const rows = d.catRows, max = Math.max(1, ...rows.map(r => r.amount)), total = rows.reduce((a, r) => a + r.amount, 0)
      return (
        <div style={box()}>
          <Title right={<span style={{ fontSize: 12, color: T.muted }}>vs. mês anterior</span>}>Para onde foi o dinheiro</Title>
          {rows.length === 0 ? <p style={{ color: T.muted, fontSize: 13, textAlign: 'center', padding: 8 }}>Sem despesas neste mês.</p> : rows.map(r => (
            <div key={r.id} title={`${r.name}: ${fmt(r.amount)} (${pct0(total ? r.amount / total : 0)} das despesas) · mês anterior ${fmt(r.prev)}`} onClick={() => go('transactions', { year, month })} style={{ padding: '8px 0', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 12 }}>
              <CategoryIcon cat={r} size={34} />
              <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 6 }}>
                <span style={{ fontSize: 14, fontWeight: 500, color: T.text, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span>
                <span style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexShrink: 0 }}>
                  {r.delta != null && Math.abs(r.delta) >= 0.01 && <span style={{ fontSize: 11, color: r.delta > 0 ? T.red : T.green }}>{r.delta > 0 ? '▲' : '▼'} {pct0(Math.abs(r.delta))}</span>}
                  {r.delta == null && r.prev === 0 && <span style={{ fontSize: 11, color: T.muted }}>novo</span>}
                  <span style={{ ...s.mono, fontSize: 13, fontWeight: 600, color: T.text }}>{fmt(r.amount)}</span>
                </span>
              </div>
              <div style={{ background: T.bg, borderRadius: 999, height: 6 }}>
                <div style={{ width: (r.amount / max * 100) + '%', background: T.brand, borderRadius: 999, height: '100%' }} />
              </div>
              </div>
            </div>
          ))}
          {rows.length > 0 && <div style={{ fontSize: 12, color: T.muted, marginTop: 8 }}>Faturas de cartão importadas entram pelas categorias das compras.</div>}
        </div>
      )
    })(),
    highlights: d.hl.length === 0 ? null : (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 10 }}>
        {d.hl.map((h, i) => (
          <div key={i} style={{ ...box(), padding: '12px 16px', display: 'flex', gap: 12, alignItems: 'center' }}>
            <span style={{ width: 38, height: 38, borderRadius: 12, flexShrink: 0, display: 'grid', placeItems: 'center', background: T.brand + '14', fontSize: 18 }}>{h.icon}</span>
            <span style={{ fontSize: 14, color: T.text, lineHeight: 1.4 }}>{h.text}</span>
          </div>
        ))}
      </div>
    ),
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <div style={{ fontSize: 17, fontWeight: 600, color: T.text, letterSpacing: '-0.01em' }}>{greeting(d?.name)}</div>
        <div style={{ color: T.muted, fontSize: 13, marginTop: 1 }}>{longDate()}</div>
      </div>
      <MonthPicker year={year} month={month} onChange={(y, m) => { setYear(y); setMonth(m) }} />

      {loading || !d ? <Loader /> : (
        <>
          {editing && (
            <div ref={el => { if (el && !el.dataset.shown) { el.dataset.shown = '1'; el.scrollIntoView({ behavior: 'smooth', block: 'start' }) } }} style={{ ...box(), outline: `1.5px dashed ${T.brand}`, outlineOffset: -1, scrollMarginTop: 80 }}>
              <Title right={<button onClick={() => setEditing(false)} style={{ ...btnP, height: 36, fontSize: 13 }}>Pronto</button>}>Personalizar a visão geral</Title>
              {layout.order.map((id, i) => {
                const sec = SECTIONS.find(x => x.id === id), hidden = layout.hidden.includes(id)
                return (
                  <div key={id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderBottom: `1px solid ${T.border}`, opacity: hidden ? 0.5 : 1 }}>
                    <span style={{ flex: 1, fontSize: 14, color: T.text }}>{sec.label}</span>
                    <button aria-label="Subir" onClick={() => move(id, -1)} disabled={i === 0} style={{ ...btnG, height: 34, width: 34, padding: 0, justifyContent: 'center' }}>↑</button>
                    <button aria-label="Descer" onClick={() => move(id, 1)} disabled={i === layout.order.length - 1} style={{ ...btnG, height: 34, width: 34, padding: 0, justifyContent: 'center' }}>↓</button>
                    <button onClick={() => toggle(id)} style={{ ...btnG, height: 34, padding: '0 12px', fontSize: 12.5, minWidth: 76, justifyContent: 'center' }}>{hidden ? 'Mostrar' : 'Ocultar'}</button>
                  </div>
                )
              })}
            </div>
          )}
          {layout.order.filter(id => !layout.hidden.includes(id)).map(id => sections[id] ? <React.Fragment key={id}>{sections[id]}</React.Fragment> : null)}
          {!editing && <button onClick={() => setEditing(true)} style={{ background: 'none', border: 'none', alignSelf: 'center', color: T.muted, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', padding: '6px 4px', display: 'inline-flex', alignItems: 'center', gap: 6 }}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" /></svg>Personalizar esta página</button>}
        </>
      )}
    </div>
  )
}
