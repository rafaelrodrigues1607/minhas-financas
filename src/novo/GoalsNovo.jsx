import React, { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { fmt } from '../lib/format.js'
import Modal from '../components/Modal.jsx'

// categoria da meta → [rótulo, ícone de linha, cor]
const CATS = {
  emergency_fund: ['Reserva de emergência', <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />, '#0f766e'],
  property: ['Imóvel', <><path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M9 22V12h6v10" /></>, '#2563eb'],
  vehicle: ['Veículo', <><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9L18 10l-2.7-3.6A2 2 0 0 0 13.7 6H7.2a2 2 0 0 0-1.7.9L3 10l-.7 1.1c-.2.3-.3.6-.3.9v4c0 .6.4 1 1 1h2" /><circle cx="7" cy="17" r="2" /><circle cx="17" cy="17" r="2" /><path d="M9 17h6" /></>, '#ea580c'],
  travel: ['Viagem', <path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z" />, '#0284c7'],
  education: ['Educação', <><path d="M22 10 12 5 2 10l10 5 10-5z" /><path d="M6 12v5c3 3 9 3 12 0v-5" /></>, '#7c3aed'],
  retirement: ['Aposentadoria', <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>, '#d97706'],
  other: ['Outro', <><circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" /></>, '#db2777'],
}
const Tile = ({ cat, size = 40 }) => {
  const [, d, color] = CATS[cat] || CATS.other
  return (
    <span style={{ width: size, height: size, borderRadius: 12, background: color + '1f', color, display: 'inline-grid', placeItems: 'center', flexShrink: 0 }}>
      <svg width={Math.round(size * 0.52)} height={Math.round(size * 0.52)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
    </span>
  )
}

// Metas no visual novo (o clássico continua em components/Goals.jsx, sem mudanças)
export default function GoalsNovo({ user }) {
  const s = makeS()
  const box = (r = 18) => ({ background: T.surface, borderRadius: r, boxShadow: s.shadow, border: 'none' })
  const btnP = { height: 42, borderRadius: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '0 16px', fontWeight: 600, fontSize: 14, border: 'none', background: T.brand, color: '#fff', cursor: 'pointer', fontFamily: 'inherit' }
  const btnS = { ...box(12), height: 42, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '0 16px', fontWeight: 600, fontSize: 14, color: T.text, cursor: 'pointer', fontFamily: 'inherit' }
  const [list, setList] = useState([])
  const [invList, setInvList] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const emptyForm = { title: '', target_amount: '', current_amount: '0', deadline: '', category: 'other', investment_id: '' }
  const [form, setForm] = useState(emptyForm)

  const load = async () => {
    setLoading(true)
    const [{ data: d }, { data: inv }] = await Promise.all([
      supabase.from('financial_goals').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
      supabase.from('investments').select('id,name,institution,status').eq('user_id', user.id)
    ])
    setList(d || [])
    setInvList(inv || [])
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  useEffect(() => {
    const ch = supabase.channel('goals-live-novo-' + user.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'financial_goals', filter: `user_id=eq.${user.id}` }, () => load())
      .subscribe()
    return () => supabase.removeChannel(ch)
  }, [user.id])

  const save = async () => {
    if (!form.title) return
    await supabase.from('financial_goals').insert({
      user_id: user.id,
      title: form.title,
      category: form.category,
      target_amount: parseFloat(form.target_amount) || 0,
      current_amount: parseFloat(form.current_amount) || 0,
      deadline: form.deadline || null,
      investment_id: form.investment_id || null,
      status: 'active'
    })
    setShowModal(false)
    setForm(emptyForm)
    load()
  }

  const remove = async id => {
    await supabase.from('financial_goals').delete().eq('id', id)
    load()
  }

  const target = list.reduce((a, g) => a + Number(g.target_amount || 0), 0)
  const saved = list.reduce((a, g) => a + Number(g.current_amount || 0), 0)
  const done = list.filter(g => g.target_amount > 0 && g.current_amount >= g.target_amount).length
  const totalPct = target > 0 ? Math.min(saved / target * 100, 100) : 0
  const plus = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2 className="page-title" style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', color: T.text }}>Metas</h2>

      {!loading && list.length > 0 && (
        <div style={{ ...box(20), padding: 18 }}>
          <div style={{ fontSize: 13, color: T.muted, fontWeight: 500 }}>Guardado para as metas</div>
          <div style={{ ...s.mono, fontSize: 32, fontWeight: 700, letterSpacing: '-0.03em', color: T.green, margin: '4px 0 2px' }}>{fmt(saved)}</div>
          <div style={{ fontSize: 13, color: T.muted, marginBottom: 12 }}>de <b style={{ color: T.text, fontWeight: 600 }}>{fmt(target)}</b> · {done} de {list.length} {list.length === 1 ? 'meta concluída' : 'metas concluídas'}</div>
          <div style={{ background: T.bg, borderRadius: 999, height: 6 }}>
            <div style={{ width: totalPct + '%', background: T.brand, borderRadius: 999, height: '100%', transition: 'width .5s' }} />
          </div>
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button onClick={() => setShowModal(true)} style={btnP}>{plus}Nova meta</button>
      </div>

      {loading ? <div style={{ ...box(), padding: 28, textAlign: 'center', color: T.muted, fontSize: 13 }}>Carregando…</div> : list.length === 0 ? (
        <div style={{ ...box(), padding: '28px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, textAlign: 'center' }}>
          <Tile cat="other" size={44} />
          <div style={{ fontSize: 14.5, fontWeight: 600, color: T.text }}>Nenhuma meta cadastrada</div>
          <div style={{ fontSize: 13, color: T.muted, maxWidth: 260 }}>Crie uma meta (reserva, viagem, imóvel…) e acompanhe quanto falta.</div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))', gap: 14 }}>
          {list.map(goal => {
            const pct = goal.target_amount > 0 ? Math.min(goal.current_amount / goal.target_amount * 100, 100).toFixed(0) : 0
            const reached = +pct >= 100
            return (
              <div key={goal.id} style={{ ...box(), padding: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                  <Tile cat={goal.category} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 500, color: T.text, overflowWrap: 'anywhere' }}>{goal.title}</div>
                    <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2 }}>{(CATS[goal.category] || CATS.other)[0]}{goal.deadline ? <> · <span style={{ whiteSpace: 'nowrap' }}>até <b style={{ color: T.text, fontWeight: 600 }}>{new Date(goal.deadline).toLocaleDateString('pt-BR')}</b></span></> : ''}</div>
                  </div>
                  <button onClick={() => remove(goal.id)} aria-label="Remover meta" title="Remover meta" style={{ color: T.muted, cursor: 'pointer', background: 'none', border: 'none', padding: 4, display: 'inline-flex' }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
                  </button>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
                  <span style={{ ...s.mono, fontSize: 18, fontWeight: 700, color: T.text }}>{fmt(goal.current_amount)}</span>
                  <span style={{ ...s.mono, fontSize: 13, color: T.muted }}>de {fmt(goal.target_amount)}</span>
                </div>
                <div style={{ background: T.bg, borderRadius: 999, height: 6 }}>
                  <div style={{ width: pct + '%', background: reached ? T.green : T.brand, borderRadius: 999, height: '100%', transition: 'width .5s' }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999, color: reached ? T.green : T.brand, background: (reached ? T.green : T.brand) + '1a' }}>{reached ? 'Concluída' : `${pct}%`}</span>
                  <span style={{ fontSize: 12.5, color: T.muted }}>{reached ? 'Meta alcançada' : <>Faltam <b style={{ color: T.text, fontWeight: 600 }}>{fmt(goal.target_amount - goal.current_amount)}</b></>}</span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {showModal && (
        <Modal title="Nova meta" onClose={() => setShowModal(false)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label style={s.label}>Título</label>
              <input style={s.input} placeholder="Ex: Entrada da casa" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} />
            </div>
            <div>
              <label style={s.label}>Categoria</label>
              <select style={s.input} value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>
                {Object.entries(CATS).map(([v, [label]]) => <option key={v} value={v}>{label}</option>)}
              </select>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={s.label}>Valor alvo (R$)</label>
                <input style={s.input} type="number" value={form.target_amount} onChange={e => setForm({ ...form, target_amount: e.target.value })} />
              </div>
              <div>
                <label style={s.label}>Já tenho (R$)</label>
                <input style={s.input} type="number" value={form.current_amount} onChange={e => setForm({ ...form, current_amount: e.target.value })} />
              </div>
            </div>
            <div>
              <label style={s.label}>Prazo</label>
              <input style={s.input} type="date" value={form.deadline} onChange={e => setForm({ ...form, deadline: e.target.value })} />
            </div>
            {invList.length > 0 && (
              <div>
                <label style={s.label}>Vincular aplicação</label>
                <select style={s.input} value={form.investment_id} onChange={e => setForm({ ...form, investment_id: e.target.value })}>
                  <option value="">Nenhuma</option>
                  {invList.filter(i => i.status !== 'closed').map(i => <option key={i.id} value={i.id}>{i.name}{i.institution ? ` — ${i.institution}` : ''}</option>)}
                </select>
              </div>
            )}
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
