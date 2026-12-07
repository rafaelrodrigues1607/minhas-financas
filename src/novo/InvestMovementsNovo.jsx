import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { fmt, MONTH_NAMES } from '../lib/format.js'
import { PRODUCTS, INSTITUTIONS } from '../lib/invest.js'
import { loadMonthInvestTx, linkedTx, isManualTx, maybeDuplicate, applyMovement, categoryFor } from '../lib/investReconcile.js'
import { useBackClose } from '../lib/backstack.js'
import MonthPicker from './MonthPickerNovo.jsx'

// Movimentações dos investimentos, mês a mês. Tocar numa aplicação abre os detalhes e a opção de mostrá-la
// em Transações daquele mês (excluindo, se quiser, um lançamento que ficaria duplicado).
// Resgates e Time Deposit (US$) abrem só os detalhes: não entram em Transações.
const dmy = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—'
const dm = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '—'
const money = m => (Number(m.amount) < 0 ? '−' : '+') + (m.currency === 'USD' ? `US$ ${Math.abs(m.amount).toFixed(2)}` : fmt(Math.abs(m.amount)))
const canShow = m => Number(m.amount) > 0 && (m.currency || 'BRL') === 'BRL'
const pct = v => v == null || v === '' ? null : `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`

export default function InvestMovementsNovo({ user, movements, statements, box, head, onChanged }) {
  const s = makeS()
  const latest = movements.length ? movements.reduce((a, m) => m.date > a ? m.date : a, '') : null
  const now = new Date()
  const [ym, setYm] = useState(() => latest ? { year: +latest.slice(0, 4), month: +latest.slice(5, 7) } : { year: now.getFullYear(), month: now.getMonth() + 1 })
  const [txs, setTxs] = useState(null)
  const [cats, setCats] = useState([])
  const [open, setOpen] = useState(null)
  const key = `${ym.year}-${String(ym.month).padStart(2, '0')}`
  const list = useMemo(() => movements.filter(m => String(m.date).slice(0, 7) === key).sort((a, b) => a.date < b.date ? 1 : -1), [movements, key])

  const reload = useCallback(() => { setTxs(null); loadMonthInvestTx(user.id, ym.year, ym.month).then(setTxs).catch(() => setTxs([])) }, [user.id, ym.year, ym.month])
  useEffect(reload, [reload])
  useEffect(() => { supabase.from('categories').select('*').eq('user_id', user.id).then(({ data }) => setCats(data || [])) }, [user.id])

  const brl = list.filter(m => (m.currency || 'BRL') === 'BRL')
  const ins = brl.filter(m => m.amount > 0).reduce((a, m) => a + Number(m.amount), 0)
  const outs = brl.filter(m => m.amount < 0).reduce((a, m) => a + Number(m.amount), 0)
  const eligible = list.filter(canShow)
  const inTx = txs ? eligible.filter(m => linkedTx(m, txs)).length : 0
  const pill = c => ({ fontSize: 11.5, fontWeight: 600, borderRadius: 999, padding: '3px 9px', color: c, background: c + '14' })

  return (
    <div style={{ ...box(), overflow: 'hidden' }}>
      <div style={{ ...head, padding: '14px 16px 8px' }}>Movimentações · {list.length} no mês</div>
      <MonthPicker year={ym.year} month={ym.month} onChange={(year, month) => setYm({ year, month })} style={{ margin: '0 16px 10px' }} />
      {list.length > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '0 16px 10px' }}>
        {ins > 0 && <span style={pill(T.green)}>Aplicações +{fmt(ins)}</span>}
        {outs < 0 && <span style={pill(T.red)}>Resgates −{fmt(-outs)}</span>}
        {eligible.length > 0 && txs && <span style={pill(T.muted)}>{inTx} de {eligible.length} em Transações</span>}
      </div>}
      {list.length === 0 && <div style={{ padding: '14px 16px', borderTop: `1px solid ${T.border}`, fontSize: 13, color: T.muted }}>Nenhuma movimentação neste mês.</div>}
      {list.map(m => {
        const linked = txs && canShow(m) ? !!linkedTx(m, txs) : null
        return (
          <button key={m.id} onClick={() => setOpen(m)} style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '10px 16px', border: 'none', borderTop: `1px solid ${T.border}`, background: 'none', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 13.5, color: T.text, overflowWrap: 'anywhere' }}>{m.asset}</span>
              <span style={{ display: 'block', fontSize: 12, color: T.muted }}>{PRODUCTS[m.product]?.label} · <b style={{ color: T.text, fontWeight: 600 }}>{dm(m.date)}</b>{m.amount < 0 ? ' · resgate' : ''}</span>
              {linked != null && <span style={{ ...pill(linked ? T.brand : T.muted), display: 'inline-block', marginTop: 4, fontSize: 11, padding: '1px 8px' }}>{linked ? 'em Transações' : 'fora de Transações'}</span>}
            </span>
            <span style={{ ...s.mono, fontSize: 13.5, fontWeight: 600, color: Number(m.amount) < 0 ? T.red : T.green, whiteSpace: 'nowrap' }}>{money(m)}</span>
          </button>
        )
      })}
      {open && <MovementSheet user={user} mv={open} txs={txs || []} cats={cats} statements={statements} onClose={() => setOpen(null)}
        onSaved={() => { setOpen(null); reload(); onChanged?.() }} />}
    </div>
  )
}

function MovementSheet({ user, mv, txs, cats, statements, onClose, onSaved }) {
  const s = makeS()
  useBackClose(true, onClose)
  const eligible = canShow(mv)
  const linked = linkedTx(mv, txs)
  const invCats = cats.filter(c => c.type === 'investment')
  const [show, setShow] = useState(!!linked)
  const [cat, setCat] = useState(linked?.category_id || categoryFor(mv.product, invCats, null) || '')
  const [del, setDel] = useState(new Set())
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const monthName = MONTH_NAMES[+mv.date.slice(5, 7) - 1].toLowerCase()
  // possíveis duplicados primeiro, depois por data
  const others = txs.filter(t => t.id !== linked?.id).sort((a, b) => (maybeDuplicate(mv, b) - maybeDuplicate(mv, a)) || (String(a.transaction_date) < String(b.transaction_date) ? -1 : 1))
  const st = (statements || []).filter(x => x.kind === 'movimentacoes' && x.start_date <= mv.date && x.end_date >= mv.date).sort((a, b) => a.end_date < b.end_date ? 1 : -1)[0]
  const delTxs = others.filter(t => del.has(t.id))
  const dirty = show !== !!linked || del.size > 0 || (show && linked && cat && cat !== linked.category_id)
  const toggleDel = id => setDel(d => { const n = new Set(d); n.has(id) ? n.delete(id) : n.add(id); return n })
  const save = async () => {
    setBusy(true); setErr('')
    try { await applyMovement(user.id, { mv, show, categoryId: cat || null, txs, deleteIds: [...del] }); onSaved() }
    catch (e) { setErr(e.message || 'Não consegui salvar.'); setBusy(false) }
  }
  const kv = (l, v) => v == null || v === '' ? null : <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13.5, padding: '7px 0', borderTop: `1px solid ${T.border}` }}><span style={{ color: T.muted }}>{l}</span><b style={{ color: T.text, fontWeight: 600, textAlign: 'right' }}>{v}</b></div>
  const sw = on => ({ width: 46, height: 28, borderRadius: 99, border: 'none', background: on ? T.brand : T.border, position: 'relative', cursor: 'pointer', flexShrink: 0, padding: 0 })
  const strike = on => on ? { textDecoration: 'line-through', color: T.muted } : {}

  return (<>
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.45)', zIndex: 300 }} />
    <div role="dialog" aria-label="Detalhes da movimentação" style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 301, background: T.surface, borderRadius: '22px 22px 0 0', padding: '10px 18px calc(18px + env(safe-area-inset-bottom))', maxHeight: '92vh', overflowY: 'auto', maxWidth: 560, margin: '0 auto' }}>
      <div style={{ width: 40, height: 4, borderRadius: 9, background: T.border, margin: '0 auto 12px' }} />
      <div style={{ fontSize: 18, fontWeight: 800, color: T.text, lineHeight: 1.25, overflowWrap: 'anywhere' }}>{mv.asset}</div>
      <div style={{ fontSize: 13, color: T.muted, margin: '2px 0 10px' }}>{PRODUCTS[mv.product]?.label || mv.product} · {mv.amount < 0 ? 'resgate' : 'aplicação'}</div>
      <div style={{ ...s.mono, fontSize: 26, fontWeight: 800, color: mv.amount < 0 ? T.red : T.green, marginBottom: 8 }}>{money(mv)}</div>
      {kv('Data', dmy(mv.date))}
      {kv('Instituição', INSTITUTIONS[mv.institution] || mv.institution)}
      {kv('Tipo', PRODUCTS[mv.product]?.label || mv.product)}
      {mv.code ? kv('Código', mv.code) : null}
      {mv.quantity != null ? kv('Quantidade', Number(mv.quantity).toLocaleString('pt-BR', { maximumFractionDigits: 8 })) : null}
      {kv('Moeda', mv.currency === 'USD' ? 'US$' : 'R$')}
      {kv('IOF', pct(mv.iof_pct))}
      {kv('IR', pct(mv.ir_pct))}
      {mv.net_amount != null ? kv('Valor líquido', mv.currency === 'USD' ? `US$ ${Math.abs(mv.net_amount).toFixed(2)}` : fmt(Math.abs(mv.net_amount))) : null}
      {st ? kv('Veio do extrato', `Movimentações ${dm(st.start_date)} a ${dm(st.end_date)}`) : null}

      {eligible ? <>
        <div style={{ border: `1px solid ${T.border}`, borderRadius: 14, padding: 12, marginTop: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ flex: 1, fontSize: 14, fontWeight: 600, color: T.text }}>Mostrar em Transações de {monthName}<div style={{ fontWeight: 400, color: T.muted, fontSize: 12, marginTop: 2 }}>{show ? `Entra como investimento pago em ${dm(mv.date)}` : 'Fica só aqui em Patrimônio'}</div></div>
            <button role="switch" aria-checked={show} aria-label={`Mostrar em Transações de ${monthName}`} onClick={() => setShow(v => !v)} style={sw(show)}>
              <span style={{ position: 'absolute', top: 3, left: show ? 21 : 3, width: 22, height: 22, borderRadius: '50%', background: '#fff', transition: 'left .15s' }} />
            </button>
          </div>
          {show && <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 10, background: T.surface2, borderRadius: 10, padding: '6px 6px 6px 12px', fontSize: 13.5 }}>
            <span style={{ color: T.muted }}>Categoria</span>
            <select aria-label="Categoria" value={cat || ''} onChange={e => setCat(e.target.value)} style={{ ...s.input, width: 'auto', maxWidth: '65%', padding: '6px 8px', fontWeight: 600 }}>
              {!cat && <option value="">Sem categoria</option>}
              {invCats.map(c => <option key={c.id} value={c.id}>{c.icon ? c.icon + ' ' : ''}{c.name}</option>)}
            </select>
          </label>}
        </div>

        <div style={{ fontSize: 13, fontWeight: 700, color: T.muted, margin: '14px 0 4px' }}>Já lançados em {monthName} · investimentos</div>
        {others.length === 0 && <div style={{ fontSize: 13, color: T.muted, padding: '6px 0' }}>Nenhum outro investimento neste mês.</div>}
        {others.map(t => {
          const on = del.has(t.id), dup = maybeDuplicate(mv, t)
          return (
            <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: `1px solid ${T.border}`, fontSize: 13.5 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <span style={{ color: T.text, overflowWrap: 'anywhere', ...strike(on) }}>{t.description}{t.recurring_id ? ' ↻' : ''}</span>
                <div style={{ fontSize: 12, color: T.muted }}>{dm(t.transaction_date)} · {on ? 'será excluído ao salvar' : isManualTx(t) ? 'lançado à mão' : 'do extrato'}</div>
                {dup && !on && <span style={{ display: 'inline-block', marginTop: 3, fontSize: 11, fontWeight: 600, borderRadius: 99, padding: '1px 8px', color: T.yellow, background: T.yellow + '17' }}>possível duplicado</span>}
              </div>
              <b style={{ ...s.mono, color: T.text, fontWeight: 600, whiteSpace: 'nowrap', ...strike(on) }}>{fmt(t.amount_actual)}</b>
              <button onClick={() => toggleDel(t.id)} style={{ fontSize: 12, fontWeight: 600, color: on ? T.text : T.red, background: 'none', border: `1px solid ${on ? T.border : T.red + '55'}`, borderRadius: 9, padding: '5px 9px', cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}>{on ? 'Desfazer' : 'Excluir'}</button>
            </div>
          )
        })}
        {delTxs.some(t => t.recurring_id) && <div style={{ fontSize: 12.5, color: T.yellow, background: T.yellow + '12', borderRadius: 10, padding: '8px 10px', marginTop: 8, lineHeight: 1.4 }}>Recorrente: excluir só <b>{monthName}</b> (a regra continua nos outros meses).</div>}
        {dirty && <div style={{ fontSize: 12, color: T.muted, lineHeight: 1.45, marginTop: 8 }}>Ao salvar: {[
          show && !linked ? `entra "${mv.asset}" ${fmt(mv.amount)}` : '',
          !show && linked ? `sai "${linked.description}"` : '',
          delTxs.length ? `sai ${delTxs.map(t => `"${t.description}" ${fmt(t.amount_actual)}`).join(', ')}` : '',
          show && linked && cat !== linked.category_id ? 'muda a categoria' : ''].filter(Boolean).join(' e ')} em Transações de {monthName}.</div>}
      </> : <div style={{ fontSize: 12.5, color: T.muted, background: T.surface2, borderRadius: 10, padding: '9px 11px', marginTop: 12, lineHeight: 1.45 }}>
        {mv.amount < 0 ? 'Resgates não entram em Transações.' : 'Aplicações em dólar não entram em Transações.'}
      </div>}

      {err && <div style={{ fontSize: 12.5, color: T.red, marginTop: 10 }}>{err}</div>}
      {eligible && <button onClick={save} disabled={busy || !dirty} style={{ ...s.btnP, width: '100%', height: 46, marginTop: 14, opacity: busy || !dirty ? 0.5 : 1 }}>{busy ? 'Salvando…' : 'Salvar'}</button>}
      <button onClick={onClose} style={{ ...s.btnS, width: '100%', height: 44, marginTop: 8 }}>{eligible ? 'Cancelar' : 'Fechar'}</button>
    </div>
  </>)
}
