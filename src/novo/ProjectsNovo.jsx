import React, { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { T } from '../lib/theme.js'
import { fmt } from '../lib/format.js'
import Modal from '../components/Modal.jsx'
import { ui } from './estilosNovo.jsx'
import { PROJECT_KINDS, plannedTotal, loadProjects, saveProject, deleteProject, setProjectStatus } from '../lib/projects.js'

// Planejamento → aba Projetos (visual novo): orçamento por itens e a meta "filha" para juntar o dinheiro
const dmy = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : ''
const daysTo = iso => { if (!iso) return null; const a = new Date(iso + 'T12:00:00'), b = new Date(); b.setHours(12, 0, 0, 0); return Math.round((a - b) / 86400000) }
const when = p => {
  const d = daysTo(p.start_date), e = daysTo(p.end_date || p.start_date)
  if (d == null) return 'sem data'
  if (d > 0) return d > 60 ? `faltam ${Math.round(d / 30)} meses` : `faltam ${d} ${d === 1 ? 'dia' : 'dias'}`
  if (e != null && e >= 0) return 'acontecendo agora'
  return 'já aconteceu'
}
const blankItem = () => ({ key: Math.random().toString(36).slice(2), name: '', planned: '' })

export default function ProjectsNovo({ user, focusId, onOpenGoal }) {
  const { s, box, chip, primary, ghost, input } = ui()
  const [st, setSt] = useState({ loading: true, ready: true, projects: [] })
  const [goals, setGoals] = useState([])
  const [filter, setFilter] = useState('active')
  const [openId, setOpenId] = useState(null)
  const [form, setForm] = useState(null)       // { id?, name, kind, start_date, end_date, items: [], goal: { mode, id } }
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const [r, { data: g }] = await Promise.all([loadProjects(user.id), supabase.from('financial_goals').select('id, title, target_amount, current_amount, deadline, status').eq('user_id', user.id)])
    setSt({ loading: false, ...r }); setGoals(g || [])
  }, [user.id])
  useEffect(() => { load() }, [load])
  useEffect(() => { if (focusId) { setOpenId(focusId); setTimeout(() => document.getElementById('proj-' + focusId)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 200) } }, [focusId])

  if (st.loading) return <div style={{ ...box(), padding: 24, textAlign: 'center', color: T.muted, fontSize: 13 }}>Carregando…</div>
  if (!st.ready) return (
    <div style={{ ...box(), padding: 18, fontSize: 13, color: T.muted, lineHeight: 1.5 }}>
      Os projetos ainda não foram criados no banco. Rode o script <b style={{ color: T.text }}>supabase/2026-11-projetos.sql</b> no Supabase (SQL Editor).
    </div>
  )

  const goalOf = p => p.goal_id ? goals.find(g => String(g.id) === String(p.goal_id)) : null
  const linkedGoalIds = new Set(st.projects.filter(p => p.goal_id).map(p => String(p.goal_id)))
  const list = st.projects.filter(p => filter === 'active' ? p.status !== 'completed' : p.status === 'completed')

  const openNew = () => setForm({ name: '', kind: 'viagem', start_date: '', end_date: '', items: PROJECT_KINDS.viagem.items.map(n => ({ ...blankItem(), name: n })), goal: { mode: 'new', id: '' }, touched: false })
  const openEdit = p => setForm({ id: p.id, name: p.name, kind: p.kind, start_date: p.start_date || '', end_date: p.end_date || '', items: p.items.length ? p.items.map(i => ({ key: i.id, name: i.name, planned: String(i.planned) })) : [blankItem()], goal: p.goal_id ? { mode: 'keep', id: p.goal_id } : { mode: 'none', id: '' }, touched: true, goalName: goalOf(p)?.title })
  const submit = async () => {
    if (!form.name.trim()) { alert('Dê um nome ao projeto.'); return }
    if (form.end_date && form.start_date && form.end_date < form.start_date) { alert('A data de volta/fim é antes da data de início.'); return }
    if (form.goal.mode === 'existing' && !form.goal.id) { alert('Escolha a meta.'); return }
    setBusy(true)
    try { const id = await saveProject(user.id, form, form.items, form.goal); setForm(null); setOpenId(id); await load() }
    catch (e) { alert(/projects|project_items/.test(e.message || '') ? 'Falta rodar o script supabase/2026-11-projetos.sql no Supabase.' : 'Não consegui salvar: ' + e.message) }
    setBusy(false)
  }
  const conclude = async p => {
    const g = goalOf(p)
    if (!confirm(`Concluir o projeto "${p.name}"?`)) return
    const goalToo = !!g && g.status !== 'completed' && confirm(`Concluir também a meta "${g.title}"? (as aplicações dela ficam livres para outras metas)`)
    await setProjectStatus(user.id, p, 'completed', { goalToo }); load()
  }
  const remove = async p => {
    const g = goalOf(p)
    if (!confirm(`Excluir o projeto "${p.name}" e os itens dele?${g ? ` A meta "${g.title}" continua existindo, com o dinheiro guardado.` : ''}`)) return
    await deleteProject(user.id, p.id); load()
  }
  const link = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 600 }

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <button onClick={openNew} style={primary}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>Novo projeto</button>
        <span style={{ flex: 1 }} />
        <button onClick={() => setFilter('active')} style={chip(filter === 'active')}>Ativos</button>
        <button onClick={() => setFilter('completed')} style={chip(filter === 'completed')}>Concluídos</button>
      </div>

      {!list.length ? (
        <div style={{ ...box(), padding: '28px 16px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
          <div style={{ fontSize: 30 }} aria-hidden="true">✈️</div>
          <div style={{ fontSize: 14.5, fontWeight: 600, color: T.text }}>{filter === 'active' ? 'Nenhum projeto em andamento' : 'Nenhum projeto concluído'}</div>
          <div style={{ fontSize: 13, color: T.muted, maxWidth: 320, lineHeight: 1.45 }}>Viagem, reforma, festa… Monte o orçamento por itens e, se quiser, crie uma meta para juntar o dinheiro até a data.</div>
        </div>
      ) : list.map(p => {
        const k = PROJECT_KINDS[p.kind] || PROJECT_KINDS.outro, total = plannedTotal(p.items), g = goalOf(p), open = openId === p.id
        const saved = g ? Number(g.current_amount || 0) : 0, target = g ? Number(g.target_amount || 0) : 0
        const pct = target > 0 ? Math.min(100, saved / target * 100) : 0
        return (
          <div key={p.id} id={'proj-' + p.id} style={{ ...box(), padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <button onClick={() => setOpenId(open ? null : p.id)} aria-expanded={open} style={{ display: 'flex', gap: 12, alignItems: 'center', background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
              <span style={{ width: 42, height: 42, borderRadius: 12, background: T.brand + '1a', display: 'grid', placeItems: 'center', fontSize: 20, flexShrink: 0 }} aria-hidden="true">{k.icon}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 15, fontWeight: 600, color: T.text, overflowWrap: 'anywhere' }}>{p.name}</span>
                <span style={{ display: 'block', fontSize: 12.5, color: T.muted }}>{k.label}{p.start_date ? ` · ${dmy(p.start_date)}${p.end_date && p.end_date !== p.start_date ? ` a ${dmy(p.end_date)}` : ''}` : ''} · {when(p)}</span>
              </span>
              <span style={{ textAlign: 'right', flexShrink: 0 }}>
                <span style={{ display: 'block', ...s.mono, fontSize: 15, fontWeight: 700, color: T.text }}>{fmt(total)}</span>
                <span style={{ display: 'block', fontSize: 11.5, color: T.muted }}>planejado</span>
              </span>
            </button>

            {g ? (
              <div style={{ background: T.bg, borderRadius: 12, padding: '10px 12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, fontSize: 13 }}>
                  <span style={{ color: T.muted }}>Juntar <span style={{ color: T.muted }}>(meta)</span></span>
                  <span style={{ ...s.mono, color: T.text }}><b>{fmt(saved)}</b> de {fmt(target)}</span>
                </div>
                <div style={{ background: T.surface, borderRadius: 999, height: 6, margin: '7px 0' }}><div style={{ width: pct + '%', height: '100%', borderRadius: 999, background: T.brand }} /></div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, color: T.muted }}>{g.status === 'completed' ? 'Meta concluída' : saved >= target && target > 0 ? 'Dinheiro já guardado ✓' : `Faltam ${fmt(Math.max(0, target - saved))}`}</span>
                  <button onClick={() => onOpenGoal?.(g.id)} style={{ ...link, color: T.brand, fontSize: 12.5 }}>Ver meta →</button>
                </div>
              </div>
            ) : (
              <div style={{ fontSize: 12.5, color: T.muted }}>Sem meta para juntar o dinheiro. <button onClick={() => openEdit(p)} style={{ ...link, color: T.brand, fontSize: 12.5 }}>Ligar a uma meta</button></div>
            )}

            {open && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, borderTop: `1px solid ${T.border}`, paddingTop: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: T.muted, marginBottom: 4 }}>Orçamento por item</div>
                {p.items.length ? p.items.map(i => (
                  <div key={i.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13.5, padding: '5px 0' }}>
                    <span style={{ color: T.text }}>{i.name}</span><span style={{ ...s.mono, color: T.text }}>{fmt(i.planned)}</span>
                  </div>
                )) : <div style={{ fontSize: 13, color: T.muted }}>Nenhum item ainda.</div>}
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13.5, padding: '7px 0 0', borderTop: `1px solid ${T.border}`, marginTop: 4, fontWeight: 700 }}>
                  <span style={{ color: T.text }}>Total</span><span style={{ ...s.mono, color: T.text }}>{fmt(total)}</span>
                </div>
                <div style={{ fontSize: 11.5, color: T.muted, marginTop: 6 }}>Em breve: marcar os gastos e as compras do cartão em cada item e ver planejado × gasto.</div>
                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 10 }}>
                  <button onClick={() => openEdit(p)} style={{ ...link, color: T.brand }}>Editar</button>
                  {p.status === 'completed'
                    ? <button onClick={async () => { await setProjectStatus(user.id, p, 'active'); load() }} style={{ ...link, color: T.brand }}>Reabrir</button>
                    : <button onClick={() => conclude(p)} style={{ ...link, color: T.text }}>Concluir</button>}
                  <button onClick={() => remove(p)} style={{ ...link, color: T.red }}>Excluir</button>
                </div>
              </div>
            )}
          </div>
        )
      })}

      {form && (() => {
        const total = plannedTotal(form.items.map(i => ({ planned: parseFloat(String(i.planned).replace(',', '.')) || 0 })))
        const freeGoals = goals.filter(g => g.status !== 'completed' && (!linkedGoalIds.has(String(g.id)) || String(g.id) === String(form.goal.id)))
        const setItem = (key, patch) => setForm(f => ({ ...f, touched: true, items: f.items.map(i => i.key === key ? { ...i, ...patch } : i) }))
        const radio = (mode, label, extra) => (
          <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13.5, color: T.text, cursor: 'pointer', padding: '6px 0' }}>
            <input type="radio" name="goalmode" checked={form.goal.mode === mode} onChange={() => setForm(f => ({ ...f, goal: { ...f.goal, mode } }))} style={{ marginTop: 3, accentColor: T.brand }} />
            <span style={{ flex: 1 }}>{label}{extra}</span>
          </label>
        )
        return (
          <Modal title={form.id ? 'Editar projeto' : 'Novo projeto'} onClose={() => setForm(null)}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={s.label}>Nome</label>
                <input style={input} value={form.name} placeholder="Ex: Viagem Europa" onChange={e => setForm({ ...form, name: e.target.value })} />
              </div>
              <div>
                <label style={s.label}>Tipo</label>
                <select style={input} value={form.kind} onChange={e => {
                  const kind = e.target.value
                  // projeto novo e itens ainda não mexidos: troca pela sugestão do tipo
                  setForm(f => ({ ...f, kind, items: !f.id && !f.touched ? (PROJECT_KINDS[kind].items.length ? PROJECT_KINDS[kind].items.map(n => ({ ...blankItem(), name: n })) : [blankItem()]) : f.items }))
                }}>
                  {Object.entries(PROJECT_KINDS).map(([id, k]) => <option key={id} value={id}>{k.icon} {k.label}</option>)}
                </select>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div><label style={s.label}>{form.kind === 'viagem' ? 'Ida' : 'Início'}</label><input type="date" style={input} value={form.start_date} onChange={e => setForm({ ...form, start_date: e.target.value })} /></div>
                <div><label style={s.label}>{form.kind === 'viagem' ? 'Volta' : 'Fim'}</label><input type="date" style={input} value={form.end_date} onChange={e => setForm({ ...form, end_date: e.target.value })} /></div>
              </div>

              <div>
                <label style={s.label}>Orçamento por item</label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {form.items.map(i => (
                    <div key={i.key} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input aria-label="Item" placeholder="Item" value={i.name} onChange={e => setItem(i.key, { name: e.target.value })} style={{ ...input, flex: 1, minWidth: 0 }} />
                      <input aria-label={`Valor de ${i.name || 'item'}`} placeholder="0,00" inputMode="decimal" value={i.planned} onChange={e => setItem(i.key, { planned: e.target.value })} style={{ ...input, width: 110, ...s.mono }} />
                      <button onClick={() => setForm(f => ({ ...f, touched: true, items: f.items.filter(x => x.key !== i.key) }))} aria-label={`Remover ${i.name || 'item'}`} style={{ background: 'none', border: 'none', color: T.muted, fontSize: 20, cursor: 'pointer', padding: '0 4px' }}>×</button>
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
                  <button onClick={() => setForm(f => ({ ...f, touched: true, items: [...f.items, blankItem()] }))} style={{ ...link, color: T.brand }}>+ Adicionar item</button>
                  <span style={{ fontSize: 13.5, color: T.text }}>Total <b style={s.mono}>{fmt(total)}</b></span>
                </div>
              </div>

              <div style={{ borderTop: `1px solid ${T.border}`, paddingTop: 10 }}>
                <label style={s.label}>Meta para juntar o dinheiro</label>
                {form.goal.mode === 'keep' ? (
                  <div style={{ fontSize: 13.5, color: T.text, lineHeight: 1.5 }}>
                    Ligada à meta <b>{form.goalName || 'do projeto'}</b>: o valor alvo vira {fmt(total)}{form.start_date ? ` e o prazo, ${dmy(form.start_date)}` : ''}.
                    <div><button onClick={() => setForm(f => ({ ...f, goal: { mode: 'none', id: '' } }))} style={{ ...link, color: T.muted, fontWeight: 500, marginTop: 4 }}>Desligar a meta (ela continua existindo)</button></div>
                  </div>
                ) : <>
                  {radio('new', <>Criar a meta "<b>{form.name.trim() || 'nome do projeto'}</b>"</>, <span style={{ display: 'block', fontSize: 12, color: T.muted }}>Valor alvo {fmt(total)}{form.start_date ? ` até ${dmy(form.start_date)}` : ''}; acompanha o projeto.</span>)}
                  {freeGoals.length > 0 && radio('existing', 'Usar uma meta que já existe', form.goal.mode === 'existing' && (
                    <select style={{ ...input, marginTop: 6 }} value={form.goal.id} onChange={e => setForm(f => ({ ...f, goal: { mode: 'existing', id: e.target.value } }))}>
                      <option value="">Escolha…</option>
                      {freeGoals.map(g => <option key={g.id} value={g.id}>{g.title} · {fmt(g.current_amount)} guardado</option>)}
                    </select>
                  ))}
                  {radio('none', 'Sem meta', <span style={{ display: 'block', fontSize: 12, color: T.muted }}>Vou pagar com o dinheiro do mês.</span>)}
                  {form.goal.mode === 'existing' && <div style={{ fontSize: 12, color: T.muted, marginTop: 2 }}>O valor alvo e o prazo da meta passam a vir do projeto.</div>}
                </>}
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => setForm(null)} style={{ ...ghost, flex: 1 }}>Cancelar</button>
                <button onClick={submit} disabled={busy} style={{ ...primary, flex: 1, opacity: busy ? 0.6 : 1 }}>{busy ? 'Salvando…' : 'Salvar'}</button>
              </div>
            </div>
          </Modal>
        )
      })()}
    </>
  )
}
