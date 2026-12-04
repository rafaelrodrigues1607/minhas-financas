import React, { useState } from 'react'
import { T } from '../lib/theme.js'

// Foto do usuário logado (vem da conta Google). Sem foto → iniciais do nome/e-mail num círculo.
export function userInfo(user) {
  const m = user?.user_metadata || {}
  const name = m.full_name || m.name || ''
  const email = user?.email || ''
  const photo = m.avatar_url || m.picture || ''
  const base = name || email.split('@')[0] || '?'
  const parts = base.replace(/[._-]+/g, ' ').trim().split(/\s+/)
  const initials = ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?'
  return { name, email, photo, initials, first: (name || base).split(/\s+/)[0] }
}

export default function UserAvatar({ user, size = 36, ring = true }) {
  const { photo, initials } = userInfo(user)
  const [broken, setBroken] = useState(false)
  const box = { width: size, height: size, borderRadius: '50%', flexShrink: 0, display: 'block', boxSizing: 'border-box',
    border: ring ? `2px solid ${T.brand}` : 'none', padding: ring ? 2 : 0, background: T.bg }
  if (photo && !broken) return (
    <span style={box}><img src={photo} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)}
      style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover', display: 'block' }} /></span>
  )
  return (
    <span style={box}><span style={{ width: '100%', height: '100%', borderRadius: '50%', background: T.brand, color: '#fff',
      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.36, fontWeight: 700 }}>{initials}</span></span>
  )
}
