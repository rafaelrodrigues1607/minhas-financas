import React, { useEffect, useRef, useState } from 'react'
import { T, makeS } from '../lib/theme.js'
import { useBranding } from '../lib/branding.js'
import { unlock } from '../lib/biolock.js'

// Tela de bloqueio: pede a digital para entrar; alternativa é sair e entrar com e-mail e senha
export default function LockScreen({ onUnlocked, onUsePassword }) {
  const s = makeS()
  const brand = useBranding()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const tried = useRef(false)

  const tryUnlock = async () => {
    setBusy(true); setError('')
    const r = await unlock()
    setBusy(false)
    if (r.ok) onUnlocked()
    else if (r.error !== 'Cancelado.') setError(r.error)
  }

  // Abre o pedido da digital sozinho uma vez (alguns navegadores exigem o toque no botão)
  useEffect(() => {
    if (tried.current) return
    tried.current = true
    tryUnlock()
  }, [])

  return (
    <div style={{ ...s.page, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ width: '100%', maxWidth: 340, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18, textAlign: 'center' }}>
        <img src={brand.logo} alt="" style={{ width: 72, height: 72, borderRadius: 18 }} />
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: T.text }}>{brand.name}</h1>
          <p style={{ fontSize: 13, color: T.muted2, marginTop: 4 }}>App bloqueado</p>
        </div>
        <button onClick={tryUnlock} disabled={busy} aria-label="Desbloquear com digital" style={{
          width: 96, height: 96, borderRadius: '50%', border: `2px solid ${T.green}`, background: T.green + '1a',
          color: T.green, fontSize: 44, cursor: 'pointer', opacity: busy ? 0.6 : 1,
        }}>👆</button>
        <button onClick={tryUnlock} disabled={busy} style={{ ...s.btnP, width: '100%' }}>{busy ? 'Aguardando a digital…' : 'Desbloquear com digital'}</button>
        {error && <div style={{ fontSize: 12, color: T.red }}>{error}</div>}
        <button onClick={onUsePassword} style={{ background: 'none', border: 'none', color: T.muted2, fontSize: 13, cursor: 'pointer', textDecoration: 'underline', fontFamily: 'inherit' }}>
          Entrar com e-mail e senha
        </button>
      </div>
    </div>
  )
}
