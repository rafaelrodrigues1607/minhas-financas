import React from 'react'
import { T, makeS, isNew } from '../lib/theme.js'

// Configurações → Aparência: seguir o tema do celular (claro/escuro) ou escolher manualmente
export default function ThemeCard({ theme, onToggleTheme, followSystem, onFollowSystem }) {
  const s = makeS()
  const novo = isNew()
  const title = novo ? { fontSize: 13, fontWeight: 600, color: T.muted, marginBottom: 4 } : { fontSize: 11, color: T.muted2, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 }
  const sw = (on, onClick, label) => (
    <button role="switch" aria-checked={on} aria-label={label} onClick={onClick} style={{
      width: novo ? 44 : 40, height: novo ? 26 : 22, borderRadius: 999, border: 'none', padding: 0, cursor: 'pointer', flexShrink: 0,
      background: on ? (novo ? T.brand : T.green) : T.border, position: 'relative', transition: 'background .2s' }}>
      <span style={{ position: 'absolute', top: 3, left: on ? (novo ? 21 : 21) : 3, width: novo ? 20 : 16, height: novo ? 20 : 16, borderRadius: '50%', background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,.25)', transition: 'left .2s' }} />
    </button>
  )
  const row = (label, hint, control, last) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: last ? 'none' : `1px solid ${T.border}` }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: novo ? 14 : 13, color: T.text }}>{label}</div>
        {hint && <div style={{ fontSize: 11.5, color: T.muted, marginTop: 2 }}>{hint}</div>}
      </div>
      {control}
    </div>
  )
  return (
    <div style={s.card}>
      <div style={title}>Aparência</div>
      {row('Seguir o tema do celular', followSystem ? 'Claro ou escuro conforme o celular, mudando junto com ele.' : 'Desligado: fica sempre no tema escolhido abaixo.',
        sw(followSystem, () => onFollowSystem(!followSystem), 'Seguir o tema do celular'))}
      {row('Modo escuro', followSystem ? 'Troca agora; volta a seguir o celular quando ele mudar de tema.' : null,
        sw(theme === 'dark', onToggleTheme, 'Modo escuro'), true)}
    </div>
  )
}
