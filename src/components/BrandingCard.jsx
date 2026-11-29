import React, { useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { T, makeS, isNew } from '../lib/theme.js'
import { resizeLogo } from './CardBadge.jsx'
import { useBranding, saveBranding, DEFAULT_BRAND } from '../lib/branding.js'

// Configurações → Nome e logo do app (usado no clássico e no visual novo)
export default function BrandingCard({ user }) {
  const s = makeS()
  const b = useBranding()
  const [name, setName] = useState(b.customName ? b.name : '')
  const [logo, setLogo] = useState(b.customLogo ? b.logo : '')
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef(null)
  const novo = isNew()

  const pick = async e => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    try { setLogo(await resizeLogo(f, 192)); setMsg(null) } catch (err) { setMsg({ err: true, text: err.message }) }
  }
  const save = async (n = name, l = logo) => {
    setBusy(true); setMsg(null)
    try { await saveBranding(supabase, user.id, { name: n, logo: l }); setMsg({ text: 'Salvo.' }) }
    catch (err) {
      setMsg({ err: true, text: /app_name|app_logo|column/i.test(err.message || '') ? 'Falta rodar o script supabase/2026-11-nome-logo-app.sql no Supabase.' : 'Não consegui salvar: ' + err.message })
    }
    setBusy(false)
  }
  const reset = () => { setName(''); setLogo(''); save('', '') }

  const title = novo ? { fontSize: 13, fontWeight: 600, color: T.muted, marginBottom: 12 } : { fontSize: 11, color: T.muted2, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 14 }
  const btn2 = novo ? { background: T.bg, color: T.text, border: 'none', borderRadius: 12, padding: '10px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' } : s.btnS
  const btn1 = novo ? { background: T.brand, color: '#fff', border: 'none', borderRadius: 12, height: 42, padding: '0 18px', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' } : s.btnP

  return (
    <div style={s.card}>
      <div style={title}>Nome e logo do app</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <img src={logo || DEFAULT_BRAND.logo} alt="Logo do app" style={{ width: 64, height: 64, borderRadius: 16, objectFit: 'cover', flexShrink: 0, boxShadow: '0 1px 4px rgba(0,0,0,.15)' }} />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button onClick={() => fileRef.current?.click()} style={btn2}>Enviar logo</button>
          {logo && <button onClick={() => setLogo('')} style={{ ...btn2, color: T.muted2 }}>Usar a padrão</button>}
          <input ref={fileRef} type="file" accept="image/*" onChange={pick} style={{ display: 'none' }} />
        </div>
      </div>
      <label style={{ ...s.label, marginTop: 14, display: 'block' }}>Nome do app</label>
      <input style={s.input} value={name} maxLength={30} placeholder={DEFAULT_BRAND.name} onChange={e => setName(e.target.value)} />
      <div style={{ fontSize: 11.5, color: T.muted, marginTop: 8, lineHeight: 1.45 }}>
        Aparece no menu, na tela de entrada e de desbloqueio e na aba do navegador. O ícone e o nome na tela inicial do celular são definidos na instalação e não mudam por aqui.
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
        <button onClick={() => save()} disabled={busy} style={{ ...btn1, opacity: busy ? 0.6 : 1 }}>{busy ? 'Salvando…' : 'Salvar nome e logo'}</button>
        {(b.customName || b.customLogo) && <button onClick={reset} disabled={busy} style={{ background: 'none', border: 'none', color: T.muted2, fontSize: 13, cursor: 'pointer', fontFamily: 'inherit' }}>Restaurar padrão</button>}
        {msg && <span style={{ fontSize: 12.5, color: msg.err ? T.red : T.green }}>{msg.text}</span>}
      </div>
    </div>
  )
}
