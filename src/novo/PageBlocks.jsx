import React, { useState } from 'react'
import { T, makeS } from '../lib/theme.js'

// Ordem dos blocos de uma tela (visual novo), guardada no aparelho.
// blocks: [{ id, label }] na ordem padrão. Blocos novos entram no fim; ids que sumiram são ignorados.
const KEY = k => 'blocks-' + k
function read(key, ids) {
  try {
    const o = JSON.parse(localStorage.getItem(KEY(key)) || 'null')
    if (Array.isArray(o)) {
      // bloco novo entra logo depois do bloco que vem antes dele na ordem padrão
      const out = o.filter(id => ids.includes(id))
      ids.forEach((id, i) => { if (out.includes(id)) return; const at = i ? out.indexOf(ids[i - 1]) : -1; out.splice(at + 1, 0, id) })
      return out
    }
  } catch {}
  return ids
}

export function usePageBlocks(key, blocks) {
  const ids = blocks.map(b => b.id)
  const [order, setOrderState] = useState(() => read(key, ids))
  const [editing, setEditing] = useState(false)
  const save = o => { setOrderState(o); try { localStorage.setItem(KEY(key), JSON.stringify(o)) } catch {} }
  const move = (id, dir) => {
    const o = [...order], i = o.indexOf(id), j = i + dir
    if (i < 0 || j < 0 || j >= o.length) return
    ;[o[i], o[j]] = [o[j], o[i]]
    save(o)
  }
  const reset = () => { try { localStorage.removeItem(KEY(key)) } catch {} ; setOrderState(ids) }
  // map: { id: JSX | null } → blocos na ordem escolhida (null não aparece)
  const render = map => order.map(id => map[id] ? <React.Fragment key={id}>{map[id]}</React.Fragment> : null)
  return { order, move, reset, editing, setEditing, render, blocks }
}

// Editor (setas ↑ ↓) + link "Organizar os blocos". Fica no fim da tela, como em "Personalizar esta página".
export function BlocksEditor({ layout, title = 'Organizar os blocos' }) {
  const s = makeS()
  const { order, move, reset, editing, setEditing, blocks } = layout
  const label = id => blocks.find(b => b.id === id)?.label || id
  const btn = { width: 34, height: 34, borderRadius: 10, border: 'none', background: T.bg, color: T.text, cursor: 'pointer', display: 'grid', placeItems: 'center', padding: 0, fontFamily: 'inherit' }
  const arrow = d => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d={d} /></svg>
  if (!editing) return (
    <button onClick={() => setEditing(true)} style={{ background: 'none', border: 'none', alignSelf: 'center', color: T.muted, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', padding: '6px 4px', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4" /></svg>{title}
    </button>
  )
  return (
    <div role="region" aria-label={title} ref={el => { if (el && !el.dataset.shown) { el.dataset.shown = '1'; el.scrollIntoView({ behavior: 'smooth', block: 'start' }) } }} style={{ scrollMarginTop: 80, background: T.surface, borderRadius: 18, boxShadow: s.shadow, padding: 16, outline: `1.5px dashed ${T.brand}`, outlineOffset: -1 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontSize: 15, fontWeight: 700, color: T.text }}>{title}</span>
        <button onClick={() => setEditing(false)} style={{ height: 36, borderRadius: 12, border: 'none', background: T.brand, color: '#fff', fontWeight: 600, fontSize: 13, padding: '0 14px', cursor: 'pointer', fontFamily: 'inherit' }}>Pronto</button>
      </div>
      <div style={{ fontSize: 12.5, color: T.muted, margin: '2px 0 8px' }}>Use as setas para mudar a ordem. Fica guardado neste aparelho.</div>
      {order.map((id, i) => (
        <div key={id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 0', borderTop: `1px solid ${T.border}` }}>
          <span style={{ width: 24, height: 24, borderRadius: 7, display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 700, flexShrink: 0, background: T.bg, color: T.muted }}>{i + 1}</span>
          <span style={{ flex: 1, fontSize: 14, color: T.text }}>{label(id)}</span>
          <button aria-label={`Subir ${label(id)}`} onClick={() => move(id, -1)} disabled={i === 0} style={{ ...btn, opacity: i === 0 ? 0.35 : 1 }}>{arrow('m18 15-6-6-6 6')}</button>
          <button aria-label={`Descer ${label(id)}`} onClick={() => move(id, 1)} disabled={i === order.length - 1} style={{ ...btn, opacity: i === order.length - 1 ? 0.35 : 1 }}>{arrow('m6 9 6 6 6-6')}</button>
        </div>
      ))}
      <button onClick={reset} style={{ marginTop: 6, background: 'none', border: 'none', color: T.muted, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit', padding: '4px 0' }}>Voltar à ordem padrão</button>
    </div>
  )
}

// Ordem dos itens de uma lista (cartões, bens, projetos), guardada no aparelho. Itens novos entram no fim.
// Devolve a lista ordenada e o mesmo objeto que o BlocksEditor usa.
export function useListOrder(key, items, idOf = x => x.id, labelOf = x => x.name) {
  const [saved, setSaved] = useState(() => { try { const o = JSON.parse(localStorage.getItem(KEY(key)) || 'null'); return Array.isArray(o) ? o.map(String) : [] } catch { return [] } })
  const [editing, setEditing] = useState(false)
  const ids = items.map(x => String(idOf(x)))
  const order = [...saved.filter(id => ids.includes(id)), ...ids.filter(id => !saved.includes(id))]
  const save = o => { setSaved(o); try { localStorage.setItem(KEY(key), JSON.stringify(o)) } catch {} }
  const move = (id, dir) => {
    const o = [...order], i = o.indexOf(id), j = i + dir
    if (i < 0 || j < 0 || j >= o.length) return
    ;[o[i], o[j]] = [o[j], o[i]]
    save(o)
  }
  const reset = () => { try { localStorage.removeItem(KEY(key)) } catch {} ; setSaved([]) }
  const sorted = [...items].sort((a, b) => order.indexOf(String(idOf(a))) - order.indexOf(String(idOf(b))))
  const blocks = items.map(x => ({ id: String(idOf(x)), label: labelOf(x) }))
  return { sorted, layout: { order, move, reset, editing, setEditing, blocks } }
}
