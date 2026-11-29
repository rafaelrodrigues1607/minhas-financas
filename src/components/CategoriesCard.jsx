import React, { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { T, makeS, isNew } from '../lib/theme.js'
import { loadEmployers, saveEmployers, categoryUsage, deleteCategory } from '../lib/catalog.js'
import { GROUPS, GROUP_BY_ID, groupOf } from '../lib/incomeGroups.js'

// Configurações → Categorias e empregadores (clássico e visual novo)
const TYPES = [['expense', 'Despesas'], ['income', 'Receitas'], ['investment', 'Investimentos']]

export default function CategoriesCard({ user }) {
  const s = makeS()
  const novo = isNew()
  const [cats, setCats] = useState(null)
  const [tab, setTab] = useState('expense')
  const [edit, setEdit] = useState(null)        // { id?, name, icon, type }
  const [del, setDel] = useState(null)          // { cat, uses, moveTo }
  const [emps, setEmps] = useState(null)        // { list, saved, ready }
  const [newEmp, setNewEmp] = useState('')
  const [msg, setMsg] = useState(null)
  const [open, setOpen] = useState(false)

  const load = () => supabase.from('categories').select('*').eq('user_id', user.id).then(({ data }) => setCats(data || []))
  useEffect(() => { if (open && !cats) { load(); loadEmployers(user.id).then(setEmps) } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const say = (text, err) => { setMsg({ text, err }); if (!err) setTimeout(() => setMsg(null), 2500) }
  const saveCat = async () => {
    const name = edit.name.trim()
    if (!name) return say('Dê um nome à categoria.', true)
    if (cats.some(c => c.id !== edit.id && c.type === edit.type && c.name.trim().toLowerCase() === name.toLowerCase())) return say('Já existe uma categoria com esse nome.', true)
    const row = { name, icon: edit.icon.trim() || '•', type: edit.type }
    if (edit.type !== 'income') row.income_group = edit.group || null
    const { error } = edit.id ? await supabase.from('categories').update(row).eq('id', edit.id).eq('user_id', user.id) : await supabase.from('categories').insert({ ...row, user_id: user.id })
    if (error) return say(/income_group/.test(error.message) ? 'Falta rodar o script supabase/2026-11-grupos-da-renda.sql no Supabase.' : 'Não consegui salvar: ' + error.message, true)
    setEdit(null); load(); window.dispatchEvent(new Event('categories-changed')); say(edit.id ? 'Categoria alterada.' : 'Categoria criada.')
  }
  const askDelete = async cat => setDel({ cat, uses: await categoryUsage(user.id, cat.id), moveTo: '' })
  const confirmDelete = async () => {
    if (del.uses && !del.moveTo) return say('Escolha para qual categoria mover os lançamentos.', true)
    try { await deleteCategory(user.id, del.cat.id, del.moveTo || null); setDel(null); load(); window.dispatchEvent(new Event('categories-changed')); say('Categoria excluída.') } catch (e) { say(e.message, true) }
  }
  const setEmpList = async list => {
    try { await saveEmployers(user.id, list); setEmps({ list: [...new Set(list)].sort((a, b) => a.localeCompare(b, 'pt-BR')), saved: true, ready: true }); window.dispatchEvent(new Event('employers-changed')); say('Empregadores salvos.') } catch (e) { say(e.message, true) }
  }

  const title = novo ? { fontSize: 13, fontWeight: 600, color: T.muted } : { fontSize: 11, color: T.muted2, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1 }
  const sub = novo ? { fontSize: 13, fontWeight: 600, color: T.text, margin: '16px 0 8px' } : { fontSize: 12, fontWeight: 700, color: T.text, margin: '16px 0 8px' }
  const chip = on => novo
    ? { padding: '7px 12px', borderRadius: 999, fontSize: 13, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit', border: 'none', background: on ? T.text : T.bg, color: on ? T.surface : T.muted }
    : { padding: '6px 12px', borderRadius: 6, fontSize: 12, cursor: 'pointer', background: on ? T.green + '22' : T.surface2, color: on ? T.green : T.muted2, border: `1px solid ${on ? T.green + '44' : T.border}` }
  const btn2 = novo ? { background: T.bg, color: T.text, border: 'none', borderRadius: 12, padding: '9px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' } : s.btnS
  const btn1 = novo ? { background: T.brand, color: '#fff', border: 'none', borderRadius: 12, padding: '9px 16px', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' } : s.btnP
  const link = { background: 'none', border: 'none', padding: '4px 6px', color: T.muted, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit' }
  const list = (cats || []).filter(c => c.type === tab).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))

  return (
    <div style={s.card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <div>
          <div style={title}>Categorias e empregadores</div>
          {!open && <div style={{ fontSize: 12, color: T.muted, marginTop: 4 }}>Criar, renomear, trocar o ícone ou excluir categorias; lista de empregadores das receitas.</div>}
        </div>
        <button onClick={() => setOpen(o => !o)} aria-label={open ? 'Fechar categorias e empregadores' : 'Editar categorias e empregadores'} style={btn2}>{open ? 'Fechar' : 'Editar'}</button>
      </div>

      {open && (
        <>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 14 }}>
            {TYPES.map(([v, l]) => <button key={v} onClick={() => { setTab(v); setEdit(null); setDel(null) }} style={chip(tab === v)}>{l}</button>)}
          </div>
          {!cats ? <div style={{ fontSize: 13, color: T.muted, padding: '12px 0' }}>Carregando…</div> : (
            <div style={{ marginTop: 8 }}>
              {list.map(c => (
                <div key={c.id} style={{ borderBottom: `1px solid ${T.border}` }}>
                  {edit?.id === c.id ? null : (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0' }}>
                      <span style={{ fontSize: 18, width: 26, textAlign: 'center' }}>{c.icon || '•'}</span>
                      <span style={{ flex: 1, minWidth: 0, fontSize: 14, color: T.text, overflowWrap: 'anywhere' }}>{c.name}
                        {c.type !== 'income' && (() => { const g = GROUP_BY_ID[groupOf(c)]; return (
                          <span title={c.income_group ? 'Grupo escolhido' : 'Grupo sugerido pelo nome — toque em Editar para confirmar ou trocar'} style={{ display: 'inline-block', marginLeft: 8, fontSize: 11, fontWeight: 600, color: g ? g.color : T.muted, background: (g ? g.color : T.muted) + '1a', borderRadius: 999, padding: '1px 8px', whiteSpace: 'nowrap', fontStyle: c.income_group ? 'normal' : 'italic' }}>
                            {g ? g.label : 'sem grupo'}{c.income_group ? '' : ' (sugerido)'}</span>) })()}
                      </span>
                      <button onClick={() => { setDel(null); setEdit({ id: c.id, name: c.name, icon: c.icon || '', type: c.type, group: c.income_group || groupOf(c) || '' }) }} style={link}>Editar</button>
                      <button onClick={() => { setEdit(null); askDelete(c) }} style={{ ...link, color: T.red }}>Excluir</button>
                    </div>
                  )}
                  {edit?.id === c.id && renderForm()}
                  {del?.cat.id === c.id && (
                    <div style={{ padding: '4px 0 12px', fontSize: 13, color: T.text }}>
                      {del.uses ? <>
                        <div style={{ marginBottom: 6 }}><b>{del.uses}</b> {del.uses === 1 ? 'registro usa' : 'registros usam'} esta categoria. Mover para:</div>
                        <select value={del.moveTo} onChange={e => setDel({ ...del, moveTo: e.target.value })} style={{ ...s.input, marginBottom: 8 }}>
                          <option value="">Escolher categoria…</option>
                          {(cats || []).filter(x => x.id !== c.id).sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name, 'pt-BR')).map(x => <option key={x.id} value={x.id}>{x.icon} {x.name}{x.type !== c.type ? ` (${TYPES.find(t => t[0] === x.type)?.[1]})` : ''}</option>)}
                        </select>
                      </> : <div style={{ marginBottom: 8 }}>Nenhum lançamento usa esta categoria.</div>}
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button onClick={confirmDelete} style={{ ...btn1, background: T.red }}>Excluir categoria</button>
                        <button onClick={() => setDel(null)} style={btn2}>Cancelar</button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
              {edit && !edit.id ? renderForm() : (
                <button onClick={() => { setDel(null); setEdit({ name: '', icon: '', type: tab, group: tab === 'investment' ? 'objetivos' : tab === 'expense' ? 'essencial' : '' }) }} style={{ ...btn2, marginTop: 10 }}>+ Nova categoria</button>
              )}
            </div>
          )}

          <div style={sub}>Empregadores</div>
          <div style={{ fontSize: 12, color: T.muted, marginBottom: 8 }}>Aparecem no campo "Empregador" ao lançar uma receita.</div>
          {emps && (
            <>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {emps.list.map(e => (
                  <span key={e} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 6px 6px 12px', borderRadius: 999, background: novo ? T.bg : T.surface2, fontSize: 13, color: T.text }}>
                    {e}
                    <button onClick={() => setEmpList(emps.list.filter(x => x !== e))} aria-label={`Remover ${e}`} style={{ background: 'none', border: 'none', color: T.muted, cursor: 'pointer', fontSize: 16, lineHeight: 1, padding: '0 4px' }}>×</button>
                  </span>
                ))}
                {!emps.list.length && <span style={{ fontSize: 13, color: T.muted }}>Nenhum empregador.</span>}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <input value={newEmp} onChange={e => setNewEmp(e.target.value)} placeholder="Nome do empregador" style={{ ...s.input, flex: 1 }}
                  onKeyDown={e => { if (e.key === 'Enter' && newEmp.trim()) { setEmpList([...emps.list, newEmp.trim()]); setNewEmp('') } }} />
                <button onClick={() => { if (newEmp.trim()) { setEmpList([...emps.list, newEmp.trim()]); setNewEmp('') } }} style={btn2}>Adicionar</button>
              </div>
              {!emps.ready && <div style={{ fontSize: 12, color: T.yellow, marginTop: 6 }}>Para salvar a lista, rode o script supabase/2026-11-empregadores.sql no Supabase.</div>}
            </>
          )}
          {msg && <div style={{ fontSize: 12.5, color: msg.err ? T.red : T.green, marginTop: 10 }}>{msg.text}</div>}
        </>
      )}
    </div>
  )

  function renderForm() {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 0 12px' }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <input value={edit.icon} onChange={e => setEdit({ ...edit, icon: e.target.value })} placeholder="🏷️" maxLength={4} aria-label="Ícone (emoji)" style={{ ...s.input, width: 60, textAlign: 'center', fontSize: 18 }} />
          <input value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} placeholder="Nome da categoria" aria-label="Nome da categoria" autoFocus style={{ ...s.input, flex: 1 }} />
        </div>
        <select value={edit.type} onChange={e => setEdit({ ...edit, type: e.target.value })} aria-label="Tipo" style={s.input}>
          {TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        {edit.type !== 'income' && (
          <>
            <select value={edit.group || ''} onChange={e => setEdit({ ...edit, group: e.target.value })} aria-label="Grupo da renda" style={s.input}>
              <option value="">Sem grupo (não entra na distribuição)</option>
              {GROUPS.map(g => <option key={g.id} value={g.id}>{g.label} — {g.hint}</option>)}
            </select>
            <div style={{ fontSize: 11.5, color: T.muted, marginTop: -2 }}>Todo lançamento desta categoria conta no grupo escolhido. Compras do cartão contam pela categoria de cada compra.</div>
          </>
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={saveCat} style={btn1}>{edit.id ? 'Salvar' : 'Criar categoria'}</button>
          <button onClick={() => setEdit(null)} style={btn2}>Cancelar</button>
        </div>
      </div>
    )
  }
}
