import React, { useEffect, useState } from 'react'
import { T } from '../lib/theme.js'
import { apkUpdate } from '../lib/appVersion.js'

// Aviso no APK quando sai versão nova (some ao tocar em "Agora não", até a próxima versão)
export default function UpdateBanner({ bottom = 16 }) {
  const [upd, setUpd] = useState(null)
  useEffect(() => {
    apkUpdate().then(u => {
      let skip = 0; try { skip = Number(localStorage.getItem('update-skip') || 0) } catch {}
      if (u && u.build > skip) setUpd(u)
    })
  }, [])
  if (!upd) return null
  const later = () => { try { localStorage.setItem('update-skip', String(upd.build)) } catch {} ; setUpd(null) }
  return (
    <div role="status" style={{ position: 'fixed', left: 16, right: 16, bottom, zIndex: 250, background: T.surface, borderRadius: 16, boxShadow: '0 10px 30px rgba(0,0,0,.25)', padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: T.text }}>Versão nova do app: 1.0.{upd.build}</div>
        <div style={{ fontSize: 12, color: T.muted }}>Baixe e toque em Atualizar; seus dados continuam.</div>
      </div>
      <button onClick={later} style={{ background: 'none', border: 'none', color: T.muted, fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', padding: '6px 4px' }}>Agora não</button>
      <a href={upd.url} target="_blank" rel="noreferrer" onClick={later} style={{ background: T.brand || T.green, color: '#fff', borderRadius: 12, padding: '9px 12px', fontSize: 13, fontWeight: 600, textDecoration: 'none' }}>Baixar</a>
    </div>
  )
}
