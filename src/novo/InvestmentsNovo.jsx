import React, { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { fmt } from '../lib/format.js'
import Modal from '../components/Modal.jsx'
import BankInvestmentsNovo, { tile } from './BankInvestmentsNovo.jsx'
import { isSyncedInvestment } from '../lib/invest.js'

const tLabels = {
  short_term: 'Curto prazo',
  mid_term: 'Médio prazo',
  long_term: 'Longo prazo',
  stocks: 'Ações',
  crypto: 'Cripto',
  real_estate: 'Imóveis',
  other: 'Outro'
}
const TREND = <><path d="m22 7-8.5 8.5-5-5L2 17" /><path d="M16 7h6v6" /></>
const PIGGY = <><path d="M19 5c-1.5 0-2.8 1.4-3 2-3.5-1.5-11-.3-11 5 0 1.8 0 3 2 4.5V20h4v-2h3v2h4v-4c1-.5 1.7-1 2-2h2v-4h-2c0-1-.5-1.5-1-2V5z" /><path d="M2 9v1c0 1.1.9 2 2 2h1" /><path d="M16 11h.01" /></>
const typeColor = { short_term: '#0891b2', mid_term: '#2563eb', long_term: '#7c3aed', stocks: '#d97706', crypto: '#ea580c', real_estate: '#16a34a', other: '#64748b' }

// Investimentos no visual novo (o clássico continua em components/Investments.jsx, sem mudanças)
export default function InvestmentsNovo({ user, onChanged }) {
  // extrato sincronizado: recarrega esta lista e avisa o Patrimônio (total do topo). Ref para não recriar a função a cada render.
  const syncRef = React.useRef(null)
  const onSynced = React.useCallback(() => syncRef.current?.(), [])
  const s = makeS()
  const box = (r = 18) => ({ background: T.surface, borderRadius: r, boxShadow: s.shadow, border: 'none' })
  const btnP = { height: 42, borderRadius: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '0 16px', fontWeight: 600, fontSize: 14, border: 'none', background: T.brand, color: '#fff', cursor: 'pointer', fontFamily: 'inherit' }
  const btnS = { ...box(12), height: 42, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '0 16px', fontWeight: 600, fontSize: 14, color: T.text, cursor: 'pointer', fontFamily: 'inherit' }
  const [list, setList] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const emptyForm = { name: '', type: 'short_term', institution: '', initial_amount: '', current_amount: '', target_amount: '', expected_return_pct: '', goal: '', start_date: '' }
  const [form, setForm] = useState(emptyForm)

  const [all, setAll] = useState([])
  const load = useCallback(async () => {
    const { data } = await supabase.from('investments').select('*').eq('user_id', user.id).order('created_at', { ascending: false })
    setAll(data || [])
    setList((data || []).filter(i => !isSyncedInvestment(i))) // os do extrato aparecem no bloco do banco
    setLoading(false)
  }, [user.id])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    const ch = supabase.channel('inv-live-novo-' + user.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'investments', filter: `user_id=eq.${user.id}` }, () => load())
      .subscribe()
    return () => supabase.removeChannel(ch)
  }, [user.id])

  const save = async () => {
    if (!form.name) return
    await supabase.from('investments').insert({
      user_id: user.id,
      name: form.name,
      type: form.type,
      institution: form.institution || null,
      initial_amount: parseFloat(form.initial_amount) || 0,
      current_amount: form.current_amount ? parseFloat(form.current_amount) : null,
      target_amount: form.target_amount ? parseFloat(form.target_amount) : null,
      expected_return_pct: form.expected_return_pct ? parseFloat(form.expected_return_pct) : null,
      goal: form.goal || null,
      start_date: form.start_date || null,
      status: 'active'
    })
    setShowModal(false)
    setForm(emptyForm)
    load()
  }

  const remove = async inv => {
    if (!confirm(`Remover o investimento "${inv.name}"? Não dá para desfazer.`)) return
    const id = inv.id
    await supabase.from('investments').delete().eq('id', id)
    load()
  }

  syncRef.current = () => { load(); onChanged?.() }
  const totalI = list.reduce((a, i) => a + i.initial_amount, 0)
  const totalC = list.reduce((a, i) => a + (i.current_amount || i.initial_amount), 0)
  const ret = totalI > 0 ? ((totalC - totalI) / totalI * 100).toFixed(2) : 0
  const bank = all.filter(i => isSyncedInvestment(i) && i.status !== 'closed').reduce((a, i) => a + Number(i.current_amount || 0), 0)
  const manual = list.reduce((a, i) => a + Number(i.current_amount ?? i.initial_amount ?? 0), 0)
  const mini = (l, v, c) => (
    <div key={l} style={{ background: T.bg, borderRadius: 12, padding: 10, minWidth: 0 }}>
      <div style={{ fontSize: 11.5, color: T.muted, fontWeight: 500 }}>{l}</div>
      <div style={{ ...s.mono, fontSize: 14, fontWeight: 600, color: c || T.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v}</div>
    </div>
  )
  const noR = v => fmt(v).replace('R$ ', '')

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2 className="page-title" style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', color: T.text }}>Investimentos</h2>

      {/* Total geral: extratos do banco + cadastrados à mão */}
      <div style={{ ...box(20), padding: 18 }}>
        <div style={{ fontSize: 13, color: T.muted, fontWeight: 500 }}>Total em investimentos</div>
        <div style={{ ...s.mono, fontSize: 32, fontWeight: 700, letterSpacing: '-0.03em', color: T.green, margin: '4px 0 14px' }}>{fmt(bank + manual)}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8 }}>
          {mini('Extratos', noR(bank))}
          {mini('Manuais', noR(manual))}
          {mini('Retorno', `${String(ret).replace('.', ',')}%`, +ret >= 0 ? T.green : T.red)}
        </div>
      </div>

      <BankInvestmentsNovo user={user} onSynced={onSynced} />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 4 }}>
        <span style={{ fontSize: 15, fontWeight: 700, color: T.text }}>Cadastrados manualmente</span>
        <button onClick={() => setShowModal(true)} style={btnP}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>Novo
        </button>
      </div>

      <div style={{ ...box(), overflow: 'hidden' }}>
        {loading ? <div style={{ padding: 28, textAlign: 'center', color: T.muted, fontSize: 13 }}>Carregando…</div> : list.length === 0 ? (
          <div style={{ padding: '24px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, textAlign: 'center' }}>
            {tile(PIGGY, T.muted)}
            <div style={{ fontSize: 13, color: T.muted }}>Nenhum investimento cadastrado.</div>
          </div>
        ) : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8, padding: 12 }}>
              {mini('Investido', noR(totalI))}
              {mini('Saldo atual', noR(totalC))}
              {mini('Retorno', `${String(ret).replace('.', ',')}%`, +ret >= 0 ? T.green : T.red)}
            </div>
            {list.map(inv => {
              const cur = inv.current_amount || inv.initial_amount
              const r = inv.initial_amount > 0 ? ((cur - inv.initial_amount) / inv.initial_amount * 100).toFixed(2) : 0
              const prog = inv.target_amount ? Math.min(cur / inv.target_amount * 100, 100).toFixed(0) : null
              return (
                <div key={inv.id} style={{ padding: '11px 16px', borderTop: `1px solid ${T.border}` }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    {tile(TREND, typeColor[inv.type] || '#64748b')}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14.5, fontWeight: 500, color: T.text, overflowWrap: 'anywhere' }}>{inv.name}</div>
                      <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2 }}>{tLabels[inv.type]} · {inv.institution || '—'}</div>
                      {inv.goal && <div style={{ fontSize: 12.5, color: T.brand, marginTop: 2 }}>Objetivo: {inv.goal}</div>}
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                      <div style={{ ...s.mono, fontSize: 14.5, fontWeight: 600, color: T.text }}>{fmt(cur)}</div>
                      <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999, color: +r >= 0 ? T.green : T.red, background: (+r >= 0 ? T.green : T.red) + '1a' }}>{+r >= 0 ? '+' : ''}{String(r).replace('.', ',')}%</span>
                    </div>
                  </div>
                  {prog && (
                    <div style={{ margin: '10px 0 0 50px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
                        <span style={{ fontSize: 12, color: T.muted }}>Meta {fmt(inv.target_amount)}</span>
                        <span style={{ fontSize: 12, color: T.text, fontWeight: 600 }}>{prog}%</span>
                      </div>
                      <div style={{ background: T.bg, borderRadius: 999, height: 6 }}>
                        <div style={{ width: prog + '%', background: T.brand, borderRadius: 999, height: '100%' }} />
                      </div>
                    </div>
                  )}
                  <div style={{ marginLeft: 50, marginTop: 4 }}>
                    <button onClick={() => remove(inv)} style={{ color: T.muted, fontSize: 12, fontWeight: 500, cursor: 'pointer', background: 'none', border: 'none', padding: 0, fontFamily: 'inherit' }}>Remover</button>
                  </div>
                </div>
              )
            })}
          </>
        )}
      </div>

      {showModal && (
        <Modal title="Novo investimento" onClose={() => setShowModal(false)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label style={s.label}>Nome</label>
              <input style={s.input} placeholder="Ex: Previdência Inter" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={s.label}>Tipo</label>
                <select style={s.input} value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}>
                  {Object.entries(tLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              <div>
                <label style={s.label}>Instituição</label>
                <input style={s.input} placeholder="Inter, XP, Nubank..." value={form.institution} onChange={e => setForm({ ...form, institution: e.target.value })} />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={s.label}>Valor inicial (R$)</label>
                <input style={s.input} type="number" value={form.initial_amount} onChange={e => setForm({ ...form, initial_amount: e.target.value })} />
              </div>
              <div>
                <label style={s.label}>Saldo atual (R$)</label>
                <input style={s.input} type="number" value={form.current_amount} onChange={e => setForm({ ...form, current_amount: e.target.value })} />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={s.label}>Meta (R$)</label>
                <input style={s.input} type="number" value={form.target_amount} onChange={e => setForm({ ...form, target_amount: e.target.value })} />
              </div>
              <div>
                <label style={s.label}>Retorno esperado %</label>
                <input style={s.input} type="number" placeholder="12.5" value={form.expected_return_pct} onChange={e => setForm({ ...form, expected_return_pct: e.target.value })} />
              </div>
            </div>
            <div>
              <label style={s.label}>Objetivo</label>
              <input style={s.input} placeholder="Casa nova, Aposentadoria..." value={form.goal} onChange={e => setForm({ ...form, goal: e.target.value })} />
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => setShowModal(false)} style={{ ...btnS, flex: 1 }}>Cancelar</button>
              <button onClick={save} style={{ ...btnP, flex: 1 }}>Salvar</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
