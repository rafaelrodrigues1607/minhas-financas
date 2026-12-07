import React, { useCallback, useEffect, useState } from 'react'
import MonthPicker from './MonthPickerNovo.jsx'
import CategoryIcon from './CategoryIcon.jsx'
import { usePageBlocks, BlocksEditor } from './PageBlocks.jsx'
import { newStyles } from './cartoesUi.jsx'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { fmt, MONTH_NAMES } from '../lib/format.js'
import { loadBudgets, effectiveLimits, saveLimit, clearMonthOverride, spendByCategory, suggestLimits, budgetLevel } from '../lib/budget.js'

const levelColor = lv => lv === 'over' ? T.red : lv === 'warn' ? T.yellow : T.green
const pct = (a, b) => b ? Math.round(a / b * 100) : 0
const BUDGET_BLOCKS = [{ id: 'summary', label: 'Gasto nas categorias com limite' }, { id: 'limites', label: 'Ao mudar um limite' }, { id: 'categorias', label: 'Categorias' }]
const parse = v => { const n = parseFloat(String(v).replace(/\./g, '').replace(',', '.')); return isNaN(n) ? 0 : n }

// Página Orçamento: limite mensal por categoria, gasto do mês e sugestão pela média dos últimos meses
// Orçamento no visual novo (o clássico continua em components/Budget.jsx)
export default function BudgetNovo({ user, navParams }) {
  const s = makeS()
  const n = newStyles(s)
  const blocks = usePageBlocks('orcamento', BUDGET_BLOCKS)
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  // vindo de uma notificação de orçamento: abre o mês do aviso
  useEffect(() => { if (navParams?.year && navParams?.month) { setYear(navParams.year); setMonth(navParams.month) } }, [navParams?.at]) // eslint-disable-line react-hooks/exhaustive-deps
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

  if (st.loading) return <div style={{ padding: 32, textAlign: 'center', color: T.muted, fontSize: 13 }}>Carregando…</div>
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
      <h2 className="page-title" style={{ fontSize: 20, fontWeight: 700, color: T.text }}>Orçamento</h2>
      <MonthPicker year={year} month={month} onChange={(y, m) => { setYear(y); setMonth(m) }} />

      {!st.ready ? (
        <div style={{ ...n.box(), padding: 18, fontSize: 13, color: T.yellow }}>Rode o script <b>supabase/2026-11-orcamento.sql</b> no Supabase para ativar o orçamento.</div>
      ) : (
        <>
          {blocks.render({
            summary: (
          <div style={{ ...n.box(20), padding: 18 }}>
            <div style={{ fontSize: 13, color: T.muted, fontWeight: 500 }}>Gasto nas categorias com limite</div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', margin: '4px 0 12px' }}>
              <span style={{ ...s.mono, fontSize: 32, fontWeight: 700, letterSpacing: '-0.03em', color: budgeted && spentIn > budgeted ? T.red : T.text }}>{fmt(spentIn)}</span>
              {budgeted > 0 && <span style={{ fontSize: 13, color: T.muted }}>de {fmt(budgeted)}</span>}
            </div>
            {budgeted > 0 && (
              <div style={{ ...n.bar, marginBottom: 14 }}>
                <div style={{ width: Math.min(100, pct(spentIn, budgeted)) + '%', background: levelColor(budgetLevel(spentIn, budgeted)), height: '100%', borderRadius: 999 }} />
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8 }}>
              {[
                { l: 'Orçado', v: budgeted, c: T.text },
                { l: 'Gasto', v: spentIn, c: budgeted && spentIn > budgeted ? T.red : T.text, sub: budgeted ? `${pct(spentIn, budgeted)}% do orçado` : '' },
                { l: 'Receita', v: st.income, c: T.green, sub: st.income && budgeted ? `orçado = ${pct(budgeted, st.income)}%` : '' },
              ].map(k => (
                <div key={k.l} style={{ background: T.bg, borderRadius: 12, padding: 10, minWidth: 0 }}>
                  <div style={{ fontSize: 11.5, color: T.muted, fontWeight: 500 }}>{k.l}</div>
                  <div style={{ ...s.mono, fontSize: 14, fontWeight: 600, color: k.c, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{fmt(k.v).replace('R$\u00a0', '')}</div>
                  {k.sub && <div style={{ fontSize: 10.5, color: T.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{k.sub}</div>}
                </div>
              ))}
            </div>
          </div>
            ),
            limites: (
          <div style={{ ...n.box(), padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={n.section}>Ao mudar um limite</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {[['from', `vale a partir de ${monthLabel}`], ['only', `só em ${monthLabel}`]].map(([v, l]) => (
                <button key={v} onClick={() => setScope(v)} aria-pressed={scope === v} style={{ padding: '7px 12px', borderRadius: 999, fontSize: 13, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit', border: 'none', background: scope === v ? T.text : T.bg, color: scope === v ? T.surface : T.muted }}>{l}</button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button onClick={suggest} disabled={!!busy} style={{ ...n.btnS, boxShadow: 'none', background: T.bg, flex: '1 1 200px' }}>{busy === 'sugg' ? 'Calculando…' : 'Sugerir pelos últimos 3 meses'}</button>
              <button onClick={saveAll} disabled={!changed || !!busy} style={{ ...n.btnP, flex: '0 0 auto', opacity: changed ? 1 : 0.5 }}>{busy === 'save' ? 'Salvando…' : 'Salvar'}</button>
            </div>
            {msg && <div style={{ fontSize: 12, color: msg.startsWith('Erro') ? T.red : T.muted2 }}>{msg}</div>}
          </div>
            ),
            categorias: (
          <div style={{ ...n.box(), overflow: 'hidden' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '14px 16px 6px' }}><span style={n.section}>Categorias</span><span style={{ fontSize: 12, color: T.muted }}>limite por mês</span></div>
            {rows.length === 0 ? <p style={{ fontSize: 13, color: T.muted, padding: '12px 16px' }}>Nenhuma categoria de despesa cadastrada.</p> : rows.map(({ c, k, lim, spent, level }) => {
              const draft = drafts[k]
              const value = draft != null ? draft : lim ? String(lim.amount).replace('.', ',') : ''
              const avg = sugg?.get(k)
              return (
                <div key={k} style={{ padding: '11px 16px', borderTop: `1px solid ${T.border}` }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <CategoryIcon cat={c} size={38} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14.5, fontWeight: 500, color: T.text, overflowWrap: 'anywhere' }}>{c.name}
                        {lim?.onlyMonth && <span style={{ ...n.pill(T.brand), marginLeft: 6 }}>só este mês</span>}
                      </div>
                      <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2 }}>
                        {lim ? <>gasto <b style={{ color: T.text, fontWeight: 600 }}>{fmt(spent)}</b> de {fmt(lim.amount)} · <span style={{ color: levelColor(level), fontWeight: 600 }}>{pct(spent, lim.amount)}%</span></> : <>gasto {fmt(spent)} · sem limite</>}
                        {avg != null && <> · média 3 meses {fmt(avg)}</>}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                                            <input inputMode="decimal" aria-label={`Limite de ${c.name}`} placeholder="sem limite" value={value}
                        onChange={e => setDrafts(d => ({ ...d, [k]: e.target.value }))}
                        style={{ ...s.input, width: 100, height: 38, padding: '0 10px', textAlign: 'right', borderRadius: 10, background: T.bg, border: `1.5px solid ${draft != null ? T.brand : 'transparent'}`, fontSize: 14 }} />
                    </div>
                  </div>
                  {lim && (
                    <div style={{ ...n.bar, marginTop: 10, marginLeft: 50 }}>
                      <div style={{ width: Math.min(100, pct(spent, lim.amount)) + '%', background: levelColor(level), height: '100%', borderRadius: 999 }} />
                    </div>
                  )}
                  {lim?.onlyMonth && <button onClick={async () => { if (!confirm('Voltar ao limite geral nesta categoria? O limite "só este mês" será apagado.')) return; await clearMonthOverride(user.id, k, year, month); load() }} style={{ ...n.link, marginLeft: 50, marginTop: 8, fontSize: 12 }}>voltar ao limite geral</button>}
                </div>
              )
            })}
          </div>
            ),
          })}
          <div style={{ fontSize: 12, color: T.muted, padding: '0 4px' }}>Compras do cartão entram pela categoria de cada compra da fatura importada. Deixe vazio (ou 0) para tirar o limite.</div>
          <BlocksEditor layout={blocks} />
        </>
      )}
    </div>
  )
}
