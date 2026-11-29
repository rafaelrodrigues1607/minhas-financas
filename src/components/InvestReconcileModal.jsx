import React, { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { T, makeS, isNew } from '../lib/theme.js'
import { fmt, MONTH_NAMES } from '../lib/format.js'
import { reconcileData, applyReconcile } from '../lib/investReconcile.js'
import Modal from './Modal.jsx'

// Aparece depois de importar o extrato de movimentações: investimentos lançados à mão x encontrados no extrato
// (mês anterior e atual). Pergunta se troca os manuais pelos do extrato em Transações.
export default function InvestReconcileModal({ user, endDate, onClose, onDone }) {
  const s = makeS()
  const novo = isNew()
  const [months, setMonths] = useState(null)
  const [del, setDel] = useState(new Set())     // ids dos manuais marcados para apagar
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [cats, setCats] = useState([])

  useEffect(() => {
    Promise.all([reconcileData(user.id, endDate), supabase.from('categories').select('*').eq('user_id', user.id)]).catch(e => { alert(e.message); onClose(); return null }).then(res => {
      if (!res) return
      const [ms, { data }] = res
      const relevant = ms.filter(m => m.manual.length || m.aportes.length)
      if (!relevant.length) { onClose(); return }    // nada para conferir
      setMonths(ms); setCats(data || [])
      setDel(new Set(ms.flatMap(m => m.aportes.length ? m.manual.map(t => t.id) : [])))   // já marca os manuais dos meses que têm aporte no extrato
    })
  }, [user.id, endDate]) // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = id => setDel(d => { const n = new Set(d); n.has(id) ? n.delete(id) : n.add(id); return n })
  const apply = async () => {
    setBusy(true); setErr('')
    try {
      const manualAll = months.flatMap(m => m.manual)
      const plan = months.map(m => ({ year: m.year, month: m.month, deleteIds: m.manual.filter(t => del.has(t.id)).map(t => t.id), aportes: m.aportes }))
      const r = await applyReconcile(user.id, plan, cats, manualAll)
      onDone?.(r); onClose()
    } catch (e) { setErr(e.message); setBusy(false) }
  }
  if (!months) return null

  const sec = novo ? { fontSize: 12.5, fontWeight: 600, color: T.muted, margin: '10px 0 4px' } : { fontSize: 11, fontWeight: 600, color: T.muted2, textTransform: 'uppercase', letterSpacing: 1, margin: '10px 0 4px' }
  const row = { display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderTop: `1px solid ${T.border}`, fontSize: 13, color: T.text }
  const dm = d => d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '—'
  const sum = l => l.reduce((a, x) => a + Math.abs(Number(x.amount_actual ?? x.amount) || 0), 0)
  const anyAporte = months.some(m => m.aportes.length)

  return (
    <Modal title="Conferir com Transações" onClose={onClose} maxWidth={520}>
      <p style={{ fontSize: 13, color: T.muted2, lineHeight: 1.5, marginTop: 0 }}>
        Investimentos que você lançou à mão e os aportes encontrados no extrato. Marque os manuais que devem sair; os do extrato entram no lugar, em Transações.
      </p>
      {months.map(m => (
        <div key={`${m.year}-${m.month}`} style={{ marginTop: 14 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: T.text }}>{MONTH_NAMES[m.month - 1]} {m.year}</div>
          <div style={sec}>Lançados à mão · {fmt(sum(m.manual))}</div>
          {m.manual.length === 0 ? <div style={{ fontSize: 12.5, color: T.muted, padding: '4px 0' }}>Nenhum.</div> : m.manual.map(t => (
            <label key={t.id} style={{ ...row, cursor: 'pointer' }}>
              <input type="checkbox" checked={del.has(t.id)} onChange={() => toggle(t.id)} aria-label={`Apagar ${t.description}`} />
              <span style={{ width: 40, color: T.muted, fontSize: 12 }}>{dm(t.transaction_date)}</span>
              <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere', textDecoration: del.has(t.id) ? 'line-through' : 'none', color: del.has(t.id) ? T.muted : T.text }}>{t.description}{t.recurring_id ? ' ↻' : ''}</span>
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(t.amount_actual)}</span>
            </label>
          ))}
          <div style={sec}>Encontrados no extrato · {fmt(sum(m.aportes))}</div>
          {m.aportes.length === 0 ? <div style={{ fontSize: 12.5, color: T.muted, padding: '4px 0' }}>{m.jaLancados.length ? `Já estão em Transações (${m.jaLancados.length}).` : 'Nenhum aporte neste mês.'}</div> : m.aportes.map(a => (
            <div key={a.id || a.dedupe_key} style={row}>
              <span style={{ width: 18, color: T.green }}>+</span>
              <span style={{ width: 40, color: T.muted, fontSize: 12 }}>{dm(a.date)}</span>
              <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{a.asset}</span>
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(a.amount)}</span>
            </div>
          ))}
          {m.resgates.length > 0 && <div style={{ fontSize: 11.5, color: T.muted, marginTop: 4 }}>{m.resgates.length} {m.resgates.length === 1 ? 'resgate' : 'resgates'} no extrato ({fmt(sum(m.resgates))}) não {m.resgates.length === 1 ? 'entra' : 'entram'} em Transações.</div>}
        </div>
      ))}
      {err && <div style={{ fontSize: 12.5, color: T.red, marginTop: 10 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 16 }}>
        <button onClick={apply} disabled={busy || (!del.size && !anyAporte)} style={{ ...s.btnP, opacity: busy || (!del.size && !anyAporte) ? 0.5 : 1 }}>
          {busy ? 'Aplicando…' : del.size ? `Apagar ${del.size} ${del.size === 1 ? 'manual' : 'manuais'} e usar o extrato` : 'Lançar os do extrato'}
        </button>
        <button onClick={onClose} disabled={busy} style={s.btnS}>Manter como está</button>
      </div>
    </Modal>
  )
}
