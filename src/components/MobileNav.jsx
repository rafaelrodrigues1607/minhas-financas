import React, { useEffect } from 'react'
import { NAV } from '../lib/constants.js'
import { T } from '../lib/theme.js'
import { useBranding } from '../lib/branding.js'
import { useBackClose } from '../lib/backstack.js'

export const MOBILE_BAR_H = 52

// Navegação para telas pequenas (PWA no celular e app Android):
// barra fina no topo com ☰ + título da tela, e uma gaveta lateral com todos os itens.
export default function MobileNav({ active, setActive, open, setOpen, onLogout, theme, onToggleTheme, bell, right }) {
  const current = NAV.find(n => n.id === active)
  const brand = useBranding()
  useBackClose(open, () => setOpen(false))

  useEffect(() => {
    if (!open) return
    const onKey = e => { if (e.key === 'Escape') setOpen(false) }
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const iconBtn = {
    background: 'none', border: 'none', cursor: 'pointer', color: T.text,
    width: 40, height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center',
    borderRadius: 8, fontSize: 20, fontFamily: 'inherit', padding: 0
  }

  return (
    <>
      <header style={{
        position: 'fixed', top: 0, left: 0, right: 0, zIndex: 200,
        paddingTop: 'env(safe-area-inset-top, 0px)',
        background: T.surface, borderBottom: `1px solid ${T.border}`
      }}>
        <div style={{ height: MOBILE_BAR_H, display: 'flex', alignItems: 'center', gap: 6, padding: '0 8px' }}>
          <button aria-label="Abrir menu" onClick={() => setOpen(true)} style={iconBtn}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          <span style={{ flex: 1, fontSize: 16, fontWeight: 600, color: T.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {current?.label === 'Config' ? 'Configurações' : current?.label}
          </span>
          {bell}
          <button aria-label={theme === 'dark' ? 'Modo claro' : 'Modo escuro'} onClick={onToggleTheme} style={{ ...iconBtn, fontSize: 18 }}>
            {theme === 'dark' ? '☀️' : '🌙'}
          </button>
          {right}{/* ex.: botão Clássico/Novo, na ponta direita como no visual novo */}
        </div>
      </header>

      <div
        onClick={() => setOpen(false)}
        style={{
          position: 'fixed', inset: 0, zIndex: 300,
          background: 'rgba(0,0,0,.45)', backdropFilter: 'blur(3px)', WebkitBackdropFilter: 'blur(3px)',
          opacity: open ? 1 : 0, pointerEvents: open ? 'auto' : 'none', transition: 'opacity .2s'
        }}
      />

      <aside
        aria-hidden={!open}
        style={{
          position: 'fixed', top: 0, bottom: 0, left: 0, zIndex: 301,
          width: 'min(80vw, 300px)', background: T.surface,
          borderRight: `1px solid ${T.border}`, boxShadow: open ? '0 0 30px rgba(0,0,0,.35)' : 'none',
          transform: open ? 'translateX(0)' : 'translateX(-105%)', transition: 'transform .22s ease',
          display: 'flex', flexDirection: 'column',
          paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 12px 14px 18px' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 800, fontSize: 20, color: T.text }}>
            <img src={brand.logo} alt="" style={{ width: 32, height: 32, borderRadius: 8, objectFit: 'cover' }} />
            {brand.name}
          </span>
          <button aria-label="Fechar menu" onClick={() => setOpen(false)} style={{ ...iconBtn, color: T.muted2 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>

        <nav style={{ flex: 1, overflowY: 'auto', padding: '6px 10px' }}>
          {NAV.map(n => {
            const on = active === n.id
            return (
              <button
                key={n.id}
                onClick={() => { setActive(n.id); setOpen(false) }}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', gap: 14,
                  padding: '12px 12px', marginBottom: 2, borderRadius: 10, border: 'none', cursor: 'pointer',
                  background: on ? T.green + '1f' : 'transparent',
                  color: on ? T.green : T.text, fontWeight: on ? 600 : 500, fontSize: 15,
                  fontFamily: 'inherit', textAlign: 'left'
                }}
              >
                <span style={{ fontSize: 18, width: 22, textAlign: 'center' }}>{n.icon}</span>
                {n.label === 'Config' ? 'Configurações' : n.label}
              </button>
            )
          })}
        </nav>

        <div style={{ borderTop: `1px solid ${T.border}`, padding: '8px 10px 12px' }}>
          <button
            onClick={() => { setOpen(false); onLogout() }}
            style={{
              width: '100%', display: 'flex', alignItems: 'center', gap: 14, padding: '12px 12px',
              borderRadius: 10, border: 'none', cursor: 'pointer', background: 'transparent',
              color: T.red, fontSize: 15, fontWeight: 500, fontFamily: 'inherit', textAlign: 'left'
            }}
          >
            <span style={{ fontSize: 18, width: 22, textAlign: 'center' }}>🚪</span>
            Sair
          </button>
        </div>
      </aside>
    </>
  )
}
