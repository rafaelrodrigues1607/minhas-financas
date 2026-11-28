import React from 'react'
import { T } from '../lib/theme.js'

// Barra de abas embaixo (visual novo, celular): as 4 telas mais usadas + "Mais", que abre o menu completo
const I = {
  dashboard: <path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  transactions: <><path d="M8 3 4 7l4 4" /><path d="M4 7h16" /><path d="m16 21 4-4-4-4" /><path d="M20 17H4" /></>,
  cards: <><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /></>,
  budget: <><path d="M21.2 15.9A10 10 0 1 1 8 2.8" /><path d="M22 12A10 10 0 0 0 12 2v10z" /></>,
  more: <><circle cx="5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="19" cy="12" r="1.4" /></>,
}
const TABS = [['dashboard', 'Início'], ['transactions', 'Transações'], ['cards', 'Cartões'], ['budget', 'Orçamento'], ['more', 'Mais']]
export const BOTTOM_TABS_H = 64

export default function BottomTabs({ active, navigate, openMenu }) {
  const inTabs = TABS.some(([id]) => id === active)
  return (
    <nav aria-label="Navegação principal" style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 200, background: T.surface, borderTop: `1px solid ${T.border}`,
      paddingBottom: 'env(safe-area-inset-bottom, 0px)', display: 'flex' }}>
      {TABS.map(([id, label]) => {
        const on = id === 'more' ? !inTabs : active === id
        return (
          <button key={id} onClick={() => id === 'more' ? openMenu() : navigate(id)} aria-current={on ? 'page' : undefined}
            style={{ flex: 1, height: BOTTOM_TABS_H, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3, background: 'none', border: 'none', cursor: 'pointer',
              color: on ? T.brand : T.muted, fontSize: 10.5, fontWeight: on ? 600 : 500, fontFamily: 'inherit' }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={on ? 2.3 : 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{I[id]}</svg>
            {label}
          </button>
        )
      })}
    </nav>
  )
}
