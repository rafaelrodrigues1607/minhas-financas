import React from 'react'
import { T } from '../lib/theme.js'
import { ICON } from './navIcons.jsx'
import { useBottomTabs, TAB_LABEL, MAX_TABS } from '../lib/bottomTabs.js'

// Barra de abas embaixo (visual novo, celular): as 4 telas escolhidas (menu Mais → Personalizar) + "Mais", que abre o menu completo
const MORE = <><circle cx="5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="19" cy="12" r="1.4" /></>
export const BOTTOM_TABS_H = 64

export default function BottomTabs({ active, navigate, openMenu }) {
  const tabs = useBottomTabs().slice(0, MAX_TABS)
  const items = [...tabs.map(id => [id, TAB_LABEL[id] || id]), ['more', 'Mais']]
  const inTabs = tabs.includes(active)
  return (
    <nav aria-label="Navegação principal" style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 200, background: T.surface, borderTop: `1px solid ${T.border}`,
      paddingBottom: 'env(safe-area-inset-bottom, 0px)', display: 'flex' }}>
      {items.map(([id, label]) => {
        const on = id === 'more' ? !inTabs : active === id
        return (
          <button key={id} onClick={() => id === 'more' ? openMenu() : navigate(id)} aria-current={on ? 'page' : undefined}
            style={{ flex: 1, minWidth: 0, height: BOTTOM_TABS_H, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3, background: 'none', border: 'none', cursor: 'pointer',
              color: on ? T.brand : T.muted, fontSize: 10.5, fontWeight: on ? 600 : 500, fontFamily: 'inherit' }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={on ? 2.3 : 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{id === 'more' ? MORE : ICON[id]}</svg>
            <span style={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '0 2px' }}>{label}</span>
          </button>
        )
      })}
    </nav>
  )
}
