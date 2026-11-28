import React from 'react'
import { T } from '../lib/theme.js'

// Liga/desliga do visual novo (fica ao lado do sininho). Clássico = desligado.
export default function UiToggle({ mode, onToggle, withLabel = false }) {
  const on = mode === 'new'
  return (
    <button onClick={onToggle} role="switch" aria-checked={on} aria-label={on ? 'Visual novo ligado (tocar para o clássico)' : 'Visual clássico (tocar para o novo)'}
      title={on ? 'Visual novo — tocar para voltar ao clássico' : 'Visual clássico — tocar para experimentar o novo'}
      style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: 'none', cursor: 'pointer', padding: '6px 4px', color: T.muted2, fontSize: 12, fontFamily: 'inherit' }}>
      <span style={{ position: 'relative', width: 40, height: 24, borderRadius: 999, background: on ? T.brand : T.border, transition: 'background .2s', flexShrink: 0 }}>
        <span style={{ position: 'absolute', top: 3, left: on ? 19 : 3, width: 18, height: 18, borderRadius: '50%', background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,.25)', transition: 'left .2s',
          display: 'grid', placeItems: 'center', fontSize: 10, color: on ? T.brand : '#94a3b8' }}>✦</span>
      </span>
      {withLabel && <span>{on ? 'Visual novo' : 'Visual clássico'}</span>}
    </button>
  )
}
