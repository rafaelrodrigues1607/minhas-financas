import React from 'react'
import { T, makeS } from '../lib/theme.js'

// Peças de estilo comuns do visual novo (cartões, títulos, pílulas e botões), iguais à maquete
export function ui() {
  const s = makeS()
  return {
    s,
    box: (r = 18) => ({ background: T.surface, borderRadius: r, boxShadow: s.shadow, border: 'none' }),
    title: { fontSize: 13, fontWeight: 600, color: T.muted },
    chip: on => ({ padding: '7px 12px', borderRadius: 999, fontSize: 13, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap', flexShrink: 0,
      background: on ? T.text : T.surface, color: on ? T.surface : T.muted, border: 'none', boxShadow: s.shadow }),
    primary: { height: 42, borderRadius: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '0 16px', fontWeight: 600, fontSize: 14, border: 'none', background: T.brand, color: '#fff', cursor: 'pointer', fontFamily: 'inherit' },
    ghost: { height: 42, borderRadius: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '0 16px', fontWeight: 600, fontSize: 14, border: 'none', background: T.surface, color: T.text, boxShadow: s.shadow, cursor: 'pointer', fontFamily: 'inherit' },
    pill: c => ({ display: 'inline-block', fontSize: 11, fontWeight: 600, color: c, background: c + '1a', borderRadius: 999, padding: '2px 8px', whiteSpace: 'nowrap' }),
    input: { ...s.input, borderRadius: 12 },
  }
}

export const ExcelIcon = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#1D6F42" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3" /><path d="M3 9h18M9 21V9" /></svg>
)

// Interruptor no estilo do botão Clássico/Novo
export function Switch({ on, onChange, label, disabled }) {
  return (
    <button role="switch" aria-checked={!!on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      style={{ position: 'relative', width: 44, height: 26, borderRadius: 999, border: 'none', padding: 0, cursor: disabled ? 'default' : 'pointer', flexShrink: 0, opacity: disabled ? .5 : 1,
        background: on ? T.brand : T.border, transition: 'background .2s' }}>
      <span style={{ position: 'absolute', top: 3, left: on ? 21 : 3, width: 20, height: 20, borderRadius: '50%', background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,.25)', transition: 'left .2s' }} />
    </button>
  )
}
