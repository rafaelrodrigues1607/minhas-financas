import React, { useEffect } from 'react'
import { NAV } from '../lib/constants.js'
import { T, makeS } from '../lib/theme.js'
import UiToggle from './UiToggle.jsx'
import { useBranding } from '../lib/branding.js'
import { useBackClose } from '../lib/backstack.js'
import { getTabs, setTabs, DEFAULT_TABS, MAX_TABS, TAB_LABEL } from '../lib/bottomTabs.js'
import { ICON } from './navIcons.jsx'

export const TOPBAR_NOVO_H = 60

// Topo do visual novo (celular): título grande e botões redondos (busca em Transações, sininho e o liga/desliga Clássico/Novo).
// Também tem o botão de claro/escuro (e no menu Mais).
// O menu completo abre pela aba "Mais" lá embaixo (MenuNovo). O clássico continua em components/MobileNav.jsx.
export default function TopBarNovo({ active, bell, uiMode, onToggleUi, theme, onToggleTheme }) {
  const shadow = makeS().shadow
  const current = NAV.find(n => n.id === active)
  const title = current?.label === 'Config' ? 'Configurações' : current?.label
  const round = { background: T.surface, border: 'none', boxShadow: shadow, borderRadius: 12, width: 38, height: 38, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: T.text, padding: 0, fontFamily: 'inherit', flexShrink: 0 }
  return (
    <header style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 200, paddingTop: 'env(safe-area-inset-top, 0px)', background: T.bg }}>
      <div style={{ height: TOPBAR_NOVO_H, display: 'flex', alignItems: 'center', gap: 8, padding: '0 20px' }}>
        <h1 style={{ flex: 1, minWidth: 0, fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', color: T.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</h1>
        {active === 'transactions' && (
          <button aria-label="Buscar em todos os meses" title="Buscar em todos os meses" onClick={() => window.dispatchEvent(new Event('novo:buscar'))} style={round}>
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          </button>
        )}
        <div style={{ ...round, cursor: 'default' }}>{bell}</div>
        <button aria-label={theme === 'dark' ? 'Modo claro' : 'Modo escuro'} title={theme === 'dark' ? 'Modo claro' : 'Modo escuro'} onClick={onToggleTheme} style={round}>
          {theme === 'dark'
            ? <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
            : <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>}
        </button>
        <UiToggle mode={uiMode} onToggle={onToggleUi} />
      </div>
    </header>
  )
}

// Menu "Mais" do visual novo: folha que sobe de baixo com todas as telas e Sair
export function MenuNovo({ open, setOpen, active, setActive, onLogout, theme, onToggleTheme }) {
  const brand = useBranding()
  // Personalizar a barra de baixo: escolher até 4 telas e a ordem delas
  const [editing, setEditing] = React.useState(null)   // lista de ids em edição, ou null
  useEffect(() => { if (!open) setEditing(null) }, [open])
  useBackClose(open, () => setOpen(false))
  useEffect(() => {
    if (!open) return
    const onKey = e => { if (e.key === 'Escape') setOpen(false) }
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey) }
  }, [open])
  const item = on => ({ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '14px 4px', borderRadius: 14, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
    background: on ? T.brand + '1a' : T.bg, color: on ? T.brand : T.text, fontSize: 12.5, fontWeight: on ? 600 : 500 })
  return (
    <>
      <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 300, background: 'rgba(0,0,0,.4)', opacity: open ? 1 : 0, pointerEvents: open ? 'auto' : 'none', transition: 'opacity .2s' }} />
      <div role="dialog" aria-label="Menu" aria-hidden={!open} style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 301, background: T.surface, borderRadius: '22px 22px 0 0',
        padding: '10px 16px calc(16px + env(safe-area-inset-bottom, 0px))', transform: open ? 'translateY(0)' : 'translateY(105%)', visibility: open ? 'visible' : 'hidden', transition: open ? 'transform .22s ease' : 'transform .22s ease, visibility 0s .22s', boxShadow: '0 -10px 30px rgba(0,0,0,.2)' }}>
        <div style={{ width: 40, height: 4, borderRadius: 4, background: T.border, margin: '0 auto 14px' }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '0 2px 14px' }}>
          <img src={brand.logo} alt="" style={{ width: 32, height: 32, borderRadius: 9, objectFit: 'cover' }} />
          <span style={{ fontSize: 16, fontWeight: 700, color: T.text }}>{brand.name}</span>
        </div>
        {editing ? (() => {
          const toggle = id => setEditing(l => l.includes(id) ? l.filter(x => x !== id) : l.length >= MAX_TABS ? l : [...l, id])
          const move = (id, d) => setEditing(l => { const a = [...l], i = a.indexOf(id), j = i + d; if (j < 0 || j >= a.length) return l; [a[i], a[j]] = [a[j], a[i]]; return a })
          const btn = { width: 34, height: 34, borderRadius: 10, border: 'none', background: T.bg, color: T.text, cursor: 'pointer', display: 'grid', placeItems: 'center', padding: 0 }
          const ordered = [...editing, ...NAV.map(n => n.id).filter(id => !editing.includes(id))]
          return (
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, color: T.text }}>Barra de baixo</div>
              <div style={{ fontSize: 12.5, color: T.muted, margin: '2px 0 10px' }}>Escolha até {MAX_TABS} telas e a ordem. As outras ficam aqui no Mais. ({editing.length}/{MAX_TABS})</div>
              <div style={{ maxHeight: '48vh', overflowY: 'auto' }}>
                {ordered.map(id => {
                  const pos = editing.indexOf(id), on = pos >= 0, full = !on && editing.length >= MAX_TABS
                  return (
                    <div key={id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: `1px solid ${T.border}`, opacity: full ? 0.45 : 1 }}>
                      <button onClick={() => toggle(id)} disabled={full} role="checkbox" aria-checked={on} aria-label={`${on ? 'Tirar' : 'Pôr'} ${TAB_LABEL[id]} na barra`}
                        style={{ width: 24, height: 24, borderRadius: 7, border: `2px solid ${on ? T.brand : T.border}`, background: on ? T.brand : 'transparent', color: '#fff', fontSize: 12, fontWeight: 700, cursor: full ? 'default' : 'pointer', padding: 0, flexShrink: 0 }}>{on ? pos + 1 : ''}</button>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={on ? T.brand : T.muted} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICON[id]}</svg>
                      <span onClick={() => !full && toggle(id)} style={{ flex: 1, fontSize: 14, color: T.text, cursor: full ? 'default' : 'pointer' }}>{TAB_LABEL[id]}</span>
                      {on && <>
                        <button onClick={() => move(id, -1)} disabled={pos === 0} aria-label={`Subir ${TAB_LABEL[id]}`} style={{ ...btn, opacity: pos === 0 ? 0.35 : 1 }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="m18 15-6-6-6 6" /></svg></button>
                        <button onClick={() => move(id, 1)} disabled={pos === editing.length - 1} aria-label={`Descer ${TAB_LABEL[id]}`} style={{ ...btn, opacity: pos === editing.length - 1 ? 0.35 : 1 }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="m6 9 6 6 6-6" /></svg></button>
                      </>}
                    </div>
                  )
                })}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button onClick={() => { setTabs(editing); setEditing(null) }} disabled={!editing.length} style={{ flex: 1, padding: 12, borderRadius: 14, border: 'none', background: T.brand, color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', opacity: editing.length ? 1 : 0.5 }}>Salvar</button>
                <button onClick={() => setEditing(null)} style={{ flex: 1, padding: 12, borderRadius: 14, border: `1px solid ${T.border}`, background: 'none', color: T.text, fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Cancelar</button>
              </div>
              <button onClick={() => setEditing([...DEFAULT_TABS])} style={{ marginTop: 8, background: 'none', border: 'none', color: T.muted, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit', padding: '4px 0' }}>Voltar ao padrão (Início, Transações, Cartões, Orçamento)</button>
            </div>
          )
        })() : <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 8 }}>
          {NAV.map(n => (
            <button key={n.id} onClick={() => { setActive(n.id); setOpen(false) }} style={item(active === n.id)}>
              <span style={{ fontSize: 22 }}>{n.icon}</span>{n.label === 'Config' ? 'Ajustes' : n.label === 'Visão geral' ? 'Início' : n.label}
            </button>
          ))}
        </div>
        <button onClick={() => setEditing([...getTabs()])} style={{ marginTop: 12, width: '100%', padding: '12px', borderRadius: 14, border: `1px solid ${T.border}`, background: 'none', color: T.text, fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h10" /></svg>Personalizar a barra de baixo
        </button>
        <button onClick={onToggleTheme} style={{ marginTop: 8, width: '100%', padding: '12px', borderRadius: 14, border: `1px solid ${T.border}`, background: 'none', color: T.text, fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>{theme === 'dark' ? '☀️ Modo claro' : '🌙 Modo escuro'}</button>
        <button onClick={() => { setOpen(false); onLogout() }} style={{ marginTop: 8, width: '100%', padding: '12px', borderRadius: 14, border: `1px solid ${T.border}`, background: 'none', color: T.red, fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Sair</button>
        </>}
      </div>
    </>
  )
}
