import React from 'react'
import { NAV } from '../lib/constants.js'
import { T, makeS } from '../lib/theme.js'
import { useBranding } from '../lib/branding.js'
import UiToggle from './UiToggle.jsx'

// Barra lateral do visual novo (computador). O clássico continua em components/Sidebar.jsx.
const ICON = {
  dashboard: <path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  transactions: <><path d="M8 3 4 7l4 4" /><path d="M4 7h16" /><path d="m16 21 4-4-4-4" /><path d="M20 17H4" /></>,
  budget: <><path d="M21.2 15.9A10 10 0 1 1 8 2.8" /><path d="M22 12A10 10 0 0 0 12 2v10z" /></>,
  cards: <><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /></>,
  investments: <><path d="m22 7-8.5 8.5-5-5L2 17" /><path d="M16 7h6v6" /></>,
  goals: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  reports: <><path d="M3 3v18h18" /><path d="M7 16v-5" /><path d="M12 16V8" /><path d="M17 16v-8" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>,
}
const Svg = ({ children, size = 20 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>

export const SIDEBAR_NOVO_W = { open: 232, closed: 72 }

export default function SidebarNovo({ active, setActive, onLogout, collapsed, setCollapsed, theme, onToggleTheme, bell, uiMode, onToggleUi }) {
  const s = makeS()
  const brand = useBranding()
  const w = collapsed ? SIDEBAR_NOVO_W.closed : SIDEBAR_NOVO_W.open
  const item = on => ({
    width: '100%', display: 'flex', alignItems: 'center', gap: 12, height: 42, padding: collapsed ? 0 : '0 12px', justifyContent: collapsed ? 'center' : 'flex-start',
    borderRadius: 12, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 14, marginBottom: 2,
    background: on ? T.brand + '1a' : 'transparent', color: on ? T.brand : T.muted2, fontWeight: on ? 600 : 500,
  })
  const label = n => n.label === 'Config' ? 'Configurações' : n.label
  return (
    <aside style={{ width: w, background: T.surface, boxShadow: s.shadow === 'none' ? `1px 0 0 ${T.border}` : '1px 0 0 rgba(16,24,40,.06)', display: 'flex', flexDirection: 'column', height: '100vh',
      position: 'fixed', top: 0, left: 0, zIndex: 100, transition: 'width .2s', padding: collapsed ? '16px 12px' : '18px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: collapsed ? 'center' : 'flex-start', marginBottom: 18, minHeight: 36 }}>
        <img src={brand.logo} alt={brand.name} style={{ width: 34, height: 34, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }} />
        {!collapsed && <span style={{ fontSize: 16, fontWeight: 700, color: T.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{brand.name}</span>}
      </div>

      <nav style={{ flex: 1, overflowY: 'auto' }}>
        {NAV.map(n => (
          <button key={n.id} onClick={() => setActive(n.id)} title={collapsed ? label(n) : undefined} aria-current={active === n.id ? 'page' : undefined} style={item(active === n.id)}>
            <Svg>{ICON[n.id]}</Svg>
            {!collapsed && <span>{label(n)}</span>}
          </button>
        ))}
      </nav>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
        {bell}
        <button onClick={onToggleTheme} title={theme === 'dark' ? 'Modo claro' : 'Modo escuro'} style={item(false)}>
          <Svg>{theme === 'dark'
            ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
            : <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />}</Svg>
          {!collapsed && (theme === 'dark' ? 'Modo claro' : 'Modo escuro')}
        </button>
        <div style={{ display: 'flex', justifyContent: collapsed ? 'center' : 'flex-start', paddingLeft: collapsed ? 0 : 6 }}><UiToggle mode={uiMode} onToggle={onToggleUi} withLabel={!collapsed} /></div>
        <button onClick={onLogout} title="Sair" style={{ ...item(false), color: T.red }}>
          <Svg><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></Svg>
          {!collapsed && 'Sair'}
        </button>
        <button onClick={() => setCollapsed(c => !c)} title={collapsed ? 'Expandir menu' : 'Recolher menu'} aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'} style={{ ...item(false), color: T.muted }}>
          <Svg>{collapsed ? <path d="m9 18 6-6-6-6" /> : <path d="m15 18-6-6 6-6" />}</Svg>
          {!collapsed && 'Recolher'}
        </button>
      </div>
    </aside>
  )
}
