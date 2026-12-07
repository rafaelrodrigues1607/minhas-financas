import React, { useCallback, useEffect, useState } from 'react'
import { useListOrder, BlocksEditor } from './PageBlocks.jsx'
import { supabase } from '../lib/supabase.js'
import { T } from '../lib/theme.js'
import { fmt } from '../lib/format.js'
import Modal from '../components/Modal.jsx'
import { ui } from './estilosNovo.jsx'
import { PROJECT_KINDS, plannedTotal, loadProjects, saveProject, deleteProject, setProjectStatus, loadProjectSpend, loadSpendCandidates, linkTransaction, linkCardPurchase } from '../lib/projects.js'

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

export default function ProjectsNovo({ user, visible, focusId, onOpenGoal }) {
  const { s, box, chip, primary, ghost, input } = ui()
  const [st, setSt] = useState({ loading: true, ready: true, projects: [] })
  const [goals, setGoals] = useState([])
  const [filter, setFilter] = useState('active')
  const [openId, setOpenId] = useState(null)
  const [form, setForm] = useState(null)       // { id?, name, kind, start_date, end_date, items: [], goal: { mode, id } }
  const [busy, setBusy] = useState(false)
  const [spend, setSpend] = useState({ ready: true, byItem: {} })   // gastos marcados em cada item
  const [openItem, setOpenItem] = useState(null)                     // item com a lista de gastos aberta
  const [picker, setPicker] = useState(null)                         // { item, project, list, q } — marcar gastos

  const load = useCallback(async () => {
    const [r, { data: g }] = await Promise.all([loadProjects(user.id), supabase.from('financial_goals').select('id, title, target_amount, current_amount, deadline, status').eq('user_id', user.id)])
    setSt({ loading: false, ...r }); setGoals(g || [])
    if (r.ready) setSpend(await loadProjectSpend(user.id, r.projects.flatMap(p => p.items.map(i => i.id))))
  }, [user.id])
  // recarrega ao voltar para a página (gastos podem ter sido marcados em Transações)
  useEffect(() => { if (visible !== false) load() }, [load, visible])
  useEffect(() => { if (focusId) { setOpenId(focusId); setTimeout(() => document.getElementById('proj-' + focusId)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 200) } }, [focusId])

  const projOrder = useListOrder('projetos', st.projects || [])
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
  const openEdit = p => setForm({ id: p.id, name: p.name, kind: p.kind, start_date: p.start_date || '', end_date: p.end_date || '', items: p.items.length ? p.items.map(i => ({ key: i.id, id: i.id, name: i.name, planned: String(i.planned) })) : [blankItem()], goal: p.goal_id ? { mode: 'keep', id: p.goal_id } : { mode: 'none', id: '' }, touched: true, goalName: goalOf(p)?.title })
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
  const itemLabel = id => { for (const p of st.projects) { const i = p.items.find(x => String(x.id) === String(id)); if (i) return `${p.name} › ${i.name}` } return 'outro projeto' }
  const spentOf = i => spend.byItem[String(i.id)] || { spent: 0, future: 0, txs: [], purchases: [] }
  const openPicker = async (p, i, all = false, q = '') => { setPicker({ project: p, item: i, list: null, q, all }); const list = await loadSpendCandidates(user.id, all); setPicker(pk => pk && { ...pk, list }) }
  const toggleLink = async c => {
    const mine = String(c.linked) === String(picker.item.id)
    if (!mine && c.linked && !confirm(`Este gasto está em "${itemLabel(c.linked)}". Mover para "${picker.project.name} › ${picker.item.name}"?`)) return
    const to = mine ? null : picker.item.id
    try { c.type === 'tx' ? await linkTransaction(user.id, c.id, to) : await linkCardPurchase(user.id, c, to) }
    catch (e) { alert(/project_item_id/.test(e.message || '') ? 'Falta rodar a parte 2 do script supabase/2026-11-projetos.sql no Supabase.' : 'Não consegui marcar: ' + e.message); return }
    setPicker(pk => pk && { ...pk, list: pk.list.map(x => x.key === c.key ? { ...x, linked: to } : x) })
    load()
  }
  const unlink = async (kind, obj) => { kind === 'tx' ? await linkTransaction(user.id, obj.id, null) : await linkCardPurchase(user.id, obj, null); load() }
  const bar = (v, max, over) => <div style={{ background: T.bg, borderRadius: 999, height: 5, marginTop: 5 }}><div style={{ width: `${max > 0 ? Math.min(100, v / max * 100) : v > 0 ? 100 : 0}%`, height: '100%', borderRadius: 999, background: over ? T.red : T.brand }} /></div>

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
      ) : projOrder.sorted.filter(p => list.includes(p)).map(p => {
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

            {(() => {
              // gasto no projeto: soma do que foi marcado nos itens (compras parceladas contam inteiras)
              const spent = p.items.reduce((a, i) => a + spentOf(i).spent, 0), fut = p.items.reduce((a, i) => a + spentOf(i).future, 0)
              return (
                <div style={{ padding: '0 2px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, fontSize: 13 }}>
                    <span style={{ color: T.muted }}>Gasto</span>
                    <span style={{ ...s.mono, color: spent > total + 0.005 ? T.red : T.text }}><b>{fmt(spent)}</b> de {fmt(total)}</span>
                  </div>
                  {bar(spent, total, spent > total + 0.005)}
                  <div style={{ fontSize: 12, color: T.muted, marginTop: 5 }}>{spent > total + 0.005 ? `${fmt(spent - total)} acima do planejado` : `Livre: ${fmt(total - spent)}`}{fut > 0 ? ` · ${fmt(fut)} em parcelas ainda por vir` : ''}</div>
                </div>
              )
            })()}

            {open && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, borderTop: `1px solid ${T.border}`, paddingTop: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: T.muted, marginBottom: 4 }}>Planejado × gasto por item</div>
                {p.items.length ? p.items.map(i => {
                  const sp = spentOf(i), over = sp.spent > Number(i.planned) + 0.005, iOpen = openItem === i.id, n = sp.txs.length + sp.purchases.length
                  return (
                    <div key={i.id} style={{ padding: '7px 0', borderBottom: `1px solid ${T.border}` }}>
                      <button onClick={() => setOpenItem(iOpen ? null : i.id)} aria-expanded={iOpen} style={{ width: '100%', background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
                        <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13.5 }}>
                          <span style={{ color: T.text }}>{i.name}{n ? <span style={{ color: T.muted, fontSize: 12 }}> · {n} {n === 1 ? 'gasto' : 'gastos'}</span> : null}</span>
                          <span style={{ ...s.mono, color: over ? T.red : T.text, whiteSpace: 'nowrap' }}>{fmt(sp.spent)} <span style={{ color: T.muted }}>/ {fmt(i.planned)}</span></span>
                        </span>
                        {bar(sp.spent, Number(i.planned), over)}
                      </button>
                      {iOpen && (
                        <div style={{ padding: '8px 0 2px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {sp.txs.map(tx => (
                            <div key={'t' + tx.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
                              <span style={{ flex: 1, minWidth: 0, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tx.description} <span style={{ color: T.muted }}>· {tx.transaction_date ? dmy(tx.transaction_date).slice(0, 5) : ''}</span></span>
                              <span style={{ ...s.mono, color: T.text }}>{fmt(tx.amount_actual)}</span>
                              <button onClick={() => unlink('tx', tx)} aria-label={`Tirar ${tx.description} do item`} style={{ background: 'none', border: 'none', color: T.muted, cursor: 'pointer', fontSize: 16, padding: '0 2px' }}>×</button>
                            </div>
                          ))}
                          {sp.purchases.map(g => (
                            <div key={g.key} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
                              <span style={{ flex: 1, minWidth: 0, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>💳 {g.description}{g.of > 1 ? <span style={{ color: T.muted }}> · {g.of}x</span> : null}{g.future > 0 ? <span style={{ color: T.muted }}> · {fmt(g.future)} a vir</span> : null}</span>
                              <span style={{ ...s.mono, color: T.text }}>{fmt(g.total)}</span>
                              <button onClick={() => unlink('card', g)} aria-label={`Tirar ${g.description} do item`} style={{ background: 'none', border: 'none', color: T.muted, cursor: 'pointer', fontSize: 16, padding: '0 2px' }}>×</button>
                            </div>
                          ))}
                          <button onClick={() => openPicker(p, i)} style={{ ...link, color: T.brand, alignSelf: 'flex-start', fontSize: 12.5 }}>+ Marcar gastos em {i.name}</button>
                        </div>
                      )}
                    </div>
                  )
                }) : <div style={{ fontSize: 13, color: T.muted }}>Nenhum item ainda.</div>}
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13.5, padding: '7px 0 0', marginTop: 2, fontWeight: 700 }}>
                  <span style={{ color: T.text }}>Total planejado</span><span style={{ ...s.mono, color: T.text }}>{fmt(total)}</span>
                </div>
                {!spend.ready && <div style={{ fontSize: 11.5, color: T.red, marginTop: 6 }}>Para marcar gastos, rode a parte 2 do script supabase/2026-11-projetos.sql no Supabase.</div>}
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
      {(st.projects || []).length > 1 && <BlocksEditor layout={projOrder.layout} title="Organizar os projetos" />}

      {picker && (
        <Modal title={`Marcar gastos · ${picker.item.name}`} onClose={() => setPicker(null)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45 }}>Despesas e compras do cartão {picker.all ? 'de todo o histórico' : 'dos últimos 12 meses e as já lançadas nos próximos meses'}. Toque para marcar em <b style={{ color: T.text }}>{picker.project.name} › {picker.item.name}</b>. Compra parcelada entra inteira (todas as parcelas).</div>
            <input style={input} placeholder="Buscar (ex.: Latam, hotel, Booking)" value={picker.q} onChange={e => setPicker({ ...picker, q: e.target.value })} aria-label="Buscar gastos" />
            {!picker.list ? <div style={{ fontSize: 13, color: T.muted, padding: 12, textAlign: 'center' }}>Carregando…</div> : (() => {
              const norm = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
              const q = norm(picker.q)
              const rows = picker.list.filter(c => !q || norm(c.description).includes(q))
              const mine = rows.filter(c => String(c.linked) === String(picker.item.id)), rest = rows.filter(c => String(c.linked) !== String(picker.item.id))
              return (
                <div style={{ maxHeight: '55vh', overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
                  {[...mine, ...rest].slice(0, 150).map(c => {
                    const on = String(c.linked) === String(picker.item.id)
                    return (
                      <button key={c.key} role="checkbox" aria-checked={on} onClick={() => toggleLink(c)} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '9px 2px', background: 'none', border: 'none', borderBottom: `1px solid ${T.border}`, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
                        <span style={{ width: 20, height: 20, borderRadius: 6, border: `2px solid ${on ? T.brand : T.border}`, background: on ? T.brand : 'transparent', color: '#fff', display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 700, flexShrink: 0 }}>{on ? '✓' : ''}</span>
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ display: 'block', fontSize: 13.5, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.type === 'card' ? '💳 ' : ''}{c.description}</span>
                          <span style={{ display: 'block', fontSize: 11.5, color: T.muted }}>{c.dates || (c.date ? dmy(c.date) : 'sem data')}{c.type === 'card' && c.of > 1 ? ` · ${c.of}x` : ''}{c.linked && !on ? ` · em ${itemLabel(c.linked)}` : ''}</span>
                        </span>
                        <span style={{ ...s.mono, fontSize: 13, color: T.text, flexShrink: 0 }}>{fmt(c.amount)}</span>
                      </button>
                    )
                  })}
                  {!rows.length && <div style={{ fontSize: 13, color: T.muted, padding: 12, textAlign: 'center' }}>Nada encontrado.</div>}
                  {!picker.all && <button onClick={() => openPicker(picker.project, picker.item, true, picker.q)} style={{ background: 'none', border: 'none', color: T.brand, fontWeight: 600, fontSize: 13, padding: 12, cursor: 'pointer', fontFamily: 'inherit' }}>Mostrar lançamentos mais antigos</button>}
                </div>
              )
            })()}
            <button onClick={() => setPicker(null)} style={{ ...primary }}>Pronto</button>
          </div>
        </Modal>
      )}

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
