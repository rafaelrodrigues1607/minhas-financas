import React, { useCallback, useEffect, useState } from 'react'
import CategoryIcon from './CategoryIcon.jsx'
import { isNew } from '../lib/theme.js'
import MonthPicker from './MonthPicker.jsx'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { fmt, MONTH_NAMES } from '../lib/format.js'
import { loadBudgets, effectiveLimits, saveLimit, clearMonthOverride, spendByCategory, suggestLimits, budgetLevel } from '../lib/budget.js'

const levelColor = lv => lv === 'over' ? T.red : lv === 'warn' ? T.yellow : T.green
const pct = (a, b) => b ? Math.round(a / b * 100) : 0
const parse = v => { const n = parseFloat(String(v).replace(/\./g, '').replace(',', '.')); return isNaN(n) ? 0 : n }

// Página Orçamento: limite mensal por categoria, gasto do mês e sugestão pela média dos últimos meses
export default function Budget({ user }) {
  const s = makeS()
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [st, setSt] = useState({ loading: true })
  const [drafts, setDrafts] = useState({})
  const [scope, setScope] = useState('from')   // 'from' = a partir deste mês · 'only' = só este mês
  const [sugg, setSugg] = useState(null)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    const [{ data: cats }, b, spend, { data: bal }] = await Promise.all([
      supabase.from('categories').select('id, name, icon, type').eq('user_id', user.id),
      loadBudgets(user.id),
      spendByCategory(user.id, year, month),
      supabase.from('monthly_balance').select('total_income').eq('user_id', user.id).eq('year', year).eq('month', month).maybeSingle(),
    ])
    setSt({ loading: false, ready: b.ready, cats: (cats || []).filter(c => c.type !== 'income'), rows: b.rows, spend, income: Number(bal?.total_income || 0) })
  }, [user.id, year, month])
  useEffect(() => { setDrafts({}); setSugg(null); load() }, [load])

  const suggest = async () => {
    setBusy('sugg'); setMsg('')
    const m = await suggestLimits(user.id, year, month)
    setSugg(m)
    const limits = effectiveLimits(st.rows, year, month)
    const d = { ...drafts }
    let n = 0
    for (const [k, v] of m) if (!limits.has(k) && d[k] == null && st.cats.some(c => String(c.id) === k)) { d[k] = String(v); n++ }
    setDrafts(d); setBusy('')
    setMsg(n ? `${n} ${n === 1 ? 'limite sugerido' : 'limites sugeridos'} pela média dos últimos 3 meses. Confira e toque em Salvar.` : 'Nenhuma categoria sem limite com gasto nos últimos 3 meses.')
  }

  const saveAll = async () => {
    setBusy('save'); setMsg('')
    try {
      const limits = effectiveLimits(st.rows, year, month)
      for (const [k, v] of Object.entries(drafts)) {
        const amount = parse(v), cur = limits.get(k)?.amount || 0
        if (Math.abs(amount - cur) < 0.01) continue
        await saveLimit(user.id, k, year, month, amount, scope === 'only')
      }
      setDrafts({}); await load()
      setMsg(scope === 'only' ? `Limites salvos só para ${MONTH_NAMES[month - 1]}.` : `Limites salvos a partir de ${MONTH_NAMES[month - 1]}.`)
    } catch (e) { setMsg('Erro ao salvar: ' + (e.message || e)) }
    setBusy('')
  }

  if (st.loading) return <div style={{ padding: 32, textAlign: 'center', color: T.muted, fontSize: 13 }}>⏳ Carregando…</div>
  const monthLabel = `${MONTH_NAMES[month - 1]}/${year}`
  const limits = effectiveLimits(st.rows, year, month)
  const rows = st.cats.map(c => {
    const k = String(c.id), lim = limits.get(k), spent = st.spend.get(k) || 0
    return { c, k, lim, spent, level: budgetLevel(spent, lim?.amount) }
  }).sort((a, b) => (b.lim ? 1 : 0) - (a.lim ? 1 : 0) || (a.lim && b.lim ? b.spent / b.lim.amount - a.spent / a.lim.amount : b.spent - a.spent))
  const budgeted = rows.reduce((a, r) => a + (r.lim?.amount || 0), 0)
  const spentIn = rows.filter(r => r.lim).reduce((a, r) => a + r.spent, 0)
  const changed = Object.keys(drafts).length > 0

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <h2 className="page-title" style={{ fontSize: 20, fontWeight: 700, color: T.text }}>Orçamento</h2>
        <MonthPicker year={year} month={month} onChange={(y, m) => { setYear(y); setMonth(m) }} style={{ flex: '1 1 300px', maxWidth: 460 }} />
      </div>

      {!st.ready ? (
        <div style={{ ...s.card, fontSize: 13, color: T.yellow }}>Rode o script <b>supabase/2026-11-orcamento.sql</b> no Supabase para ativar o orçamento.</div>
      ) : (
        <>
          <div style={s.card}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 10 }}>
              {[
                { l: 'Orçado', v: budgeted, c: T.text },
                { l: 'Gasto', v: spentIn, c: budgeted && spentIn > budgeted ? T.red : T.text, sub: budgeted ? `${pct(spentIn, budgeted)}% do orçado` : '' },
                { l: 'Receita', v: st.income, c: T.green, sub: st.income && budgeted ? `orçado = ${pct(budgeted, st.income)}%` : '' },
              ].map(k => (
                <div key={k.l} style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 10, color: T.muted, textTransform: 'uppercase', letterSpacing: 1 }}>{k.l}</div>
                  <div style={{ ...s.mono, fontSize: 15, fontWeight: 700, color: k.c, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{fmt(k.v)}</div>
                  <div style={{ fontSize: 10, color: T.muted }}>{k.sub}</div>
                </div>
              ))}
            </div>
            {budgeted > 0 && (
              <div style={{ background: T.border, borderRadius: 4, height: 7, marginTop: 12, overflow: 'hidden' }}>
                <div style={{ width: Math.min(100, pct(spentIn, budgeted)) + '%', background: levelColor(budgetLevel(spentIn, budgeted)), height: '100%' }} />
              </div>
            )}
          </div>

          <div style={{ ...s.card, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 12, color: T.muted2 }}>Ao mudar um limite:</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {[['from', `vale a partir de ${monthLabel}`], ['only', `só em ${monthLabel}`]].map(([v, l]) => (
                <button key={v} onClick={() => setScope(v)} style={{ ...s.btnS, padding: '6px 12px', fontSize: 12, ...(scope === v ? { background: T.green + '22', color: T.green, borderColor: T.green + '66' } : {}) }}>{scope === v ? '● ' : '○ '}{l}</button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button onClick={suggest} disabled={!!busy} style={{ ...s.btnS, padding: '8px 12px', fontSize: 12 }}>{busy === 'sugg' ? 'Calculando…' : '✨ Sugerir pelos últimos 3 meses'}</button>
              <button onClick={saveAll} disabled={!changed || !!busy} style={{ ...s.btnP, padding: '8px 14px', fontSize: 12, opacity: changed ? 1 : 0.5 }}>{busy === 'save' ? 'Salvando…' : 'Salvar'}</button>
            </div>
            {msg && <div style={{ fontSize: 12, color: msg.startsWith('Erro') ? T.red : T.muted2 }}>{msg}</div>}
          </div>

          <div style={{ ...s.card, padding: '4px 14px' }}>
            {rows.length === 0 ? <p style={{ fontSize: 13, color: T.muted, padding: '12px 0' }}>Nenhuma categoria de despesa cadastrada.</p> : rows.map(({ c, k, lim, spent, level }) => {
              const draft = drafts[k]
              const value = draft != null ? draft : lim ? String(lim.amount).replace('.', ',') : ''
              const avg = sugg?.get(k)
              return (
                <div key={k} style={{ padding: '11px 0', borderBottom: `1px solid ${T.border}` }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    {isNew() ? <CategoryIcon cat={c} size={34} /> : <span style={{ fontSize: 18, width: 24, textAlign: 'center' }}>{c.icon || '•'}</span>}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, color: T.text, overflowWrap: 'anywhere' }}>{c.name}
                        {lim?.onlyMonth && <span style={{ fontSize: 10, color: T.blue, background: T.blue + '1a', borderRadius: 4, padding: '1px 5px', marginLeft: 6, whiteSpace: 'nowrap' }}>só este mês</span>}
                      </div>
                      <div style={{ fontSize: 11, color: T.muted, marginTop: 2 }}>
                        {lim ? <>gasto <b style={{ color: T.text }}>{fmt(spent)}</b> de {fmt(lim.amount)} · <span style={{ color: levelColor(level), fontWeight: 600 }}>{pct(spent, lim.amount)}%</span></> : <>gasto {fmt(spent)} · sem limite</>}
                        {avg != null && <> · média 3 meses {fmt(avg)}</>}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                      <span style={{ fontSize: 11, color: T.muted }}>R$</span>
                      <input inputMode="decimal" aria-label={`Limite de ${c.name}`} placeholder="sem limite" value={value}
                        onChange={e => setDrafts(d => ({ ...d, [k]: e.target.value }))}
                        style={{ ...s.input, width: 96, padding: '7px 8px', textAlign: 'right', borderColor: draft != null ? T.green : undefined }} />
                    </div>
                  </div>
                  {lim && (
                    <div style={{ background: T.border, borderRadius: 4, height: 6, marginTop: 8, marginLeft: 34, overflow: 'hidden' }}>
                      <div style={{ width: Math.min(100, pct(spent, lim.amount)) + '%', background: levelColor(level), height: '100%', borderRadius: 4 }} />
                    </div>
                  )}
                  {lim?.onlyMonth && <button onClick={async () => { await clearMonthOverride(user.id, k, year, month); load() }} style={{ marginLeft: 34, marginTop: 6, background: 'none', border: 'none', color: T.blue, fontSize: 11, cursor: 'pointer', padding: 0 }}>voltar ao limite geral</button>}
                </div>
              )
            })}
          </div>
          <div style={{ fontSize: 11, color: T.muted }}>Compras do cartão entram pela categoria de cada compra da fatura importada. Deixe vazio (ou 0) para tirar o limite.</div>
        </>
      )}
    </div>
  )
}
