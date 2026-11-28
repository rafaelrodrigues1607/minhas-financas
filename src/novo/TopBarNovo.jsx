import React, { useEffect } from 'react'
import { NAV } from '../lib/constants.js'
import { T } from '../lib/theme.js'
import UiToggle from './UiToggle.jsx'

export const TOPBAR_NOVO_H = 60

// Topo do visual novo (celular): título grande da tela e botões redondos (sininho, clássico/novo, tema).
// O menu completo abre pela aba "Mais" lá embaixo (MenuNovo). O clássico continua em components/MobileNav.jsx.
export default function TopBarNovo({ active, bell, theme, onToggleTheme, uiMode, onToggleUi }) {
  const current = NAV.find(n => n.id === active)
  const title = current?.label === 'Config' ? 'Configurações' : current?.label
  const round = { background: T.surface, border: `1px solid ${T.border}`, borderRadius: 12, width: 40, height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: T.text, padding: 0, fontFamily: 'inherit', flexShrink: 0 }
  return (
    <header style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 200, paddingTop: 'env(safe-area-inset-top, 0px)', background: T.bg }}>
      <div style={{ height: TOPBAR_NOVO_H, display: 'flex', alignItems: 'center', gap: 8, padding: '0 14px 0 16px' }}>
        <h1 style={{ flex: 1, minWidth: 0, fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', color: T.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</h1>
        <UiToggle mode={uiMode} onToggle={onToggleUi} />
        <div style={{ ...round, cursor: 'default' }}>{bell}</div>
        <button aria-label={theme === 'dark' ? 'Modo claro' : 'Modo escuro'} onClick={onToggleTheme} style={round}>
          {theme === 'dark'
            ? <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
            : <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>}
        </button>
      </div>
    </header>
  )
}

// Menu "Mais" do visual novo: folha que sobe de baixo com todas as telas e Sair
export function MenuNovo({ open, setOpen, active, setActive, onLogout }) {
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
        padding: '10px 16px calc(16px + env(safe-area-inset-bottom, 0px))', transform: open ? 'translateY(0)' : 'translateY(105%)', transition: 'transform .22s ease', boxShadow: '0 -10px 30px rgba(0,0,0,.2)' }}>
        <div style={{ width: 40, height: 4, borderRadius: 4, background: T.border, margin: '0 auto 14px' }} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 8 }}>
          {NAV.map(n => (
            <button key={n.id} onClick={() => { setActive(n.id); setOpen(false) }} style={item(active === n.id)}>
              <span style={{ fontSize: 22 }}>{n.icon}</span>{n.label === 'Config' ? 'Ajustes' : n.label === 'Visão geral' ? 'Início' : n.label}
            </button>
          ))}
        </div>
        <button onClick={() => { setOpen(false); onLogout() }} style={{ marginTop: 12, width: '100%', padding: '12px', borderRadius: 14, border: `1px solid ${T.border}`, background: 'none', color: T.red, fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Sair</button>
      </div>
    </>
  )
}
