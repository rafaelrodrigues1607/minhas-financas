import React, { useEffect, useState } from 'react'
import { T, makeS, isNew } from '../lib/theme.js'
import { IS_NATIVE } from '../lib/supabase.js'
import { APP_VERSION, APP_BUILD, APK_URL, BUILD_TIME, fmtDateTime, latestRelease } from '../lib/appVersion.js'

// Configurações → Sobre o app: versão e link fixo para baixar o APK
export default function AppVersionCard() {
  const s = makeS()
  const novo = isNew()
  const [latest, setLatest] = useState(null)
  useEffect(() => { latestRelease().then(setLatest) }, [])
  const newer = IS_NATIVE && latest && APP_BUILD && latest.build > APP_BUILD
  const title = novo ? { fontSize: 13, fontWeight: 600, color: T.muted, marginBottom: 10 } : { fontSize: 11, color: T.muted2, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10 }
  const btn = novo ? { display: 'inline-flex', alignItems: 'center', gap: 8, background: newer ? T.brand : T.bg, color: newer ? '#fff' : T.text, borderRadius: 12, padding: '10px 14px', fontSize: 13.5, fontWeight: 600, textDecoration: 'none' }
    : { ...(newer ? s.btnP : s.btnS), display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none' }
  return (
    <div style={s.card}>
      <div style={title}>Sobre o app</div>
      {/* uma data só: a da versão que você está usando (navegador = publicação na Vercel; APK = build do app) */}
      <div style={{ fontSize: 14, color: T.text, lineHeight: 1.5 }}>
        {IS_NATIVE ? <>App Android · versão <b>{APP_VERSION}</b></> : <>Versão do navegador</>}
        {BUILD_TIME && <>, publicada em <b>{fmtDateTime(BUILD_TIME)}</b></>}
      </div>
      {newer && <div style={{ fontSize: 12.5, color: T.brand || T.green, marginTop: 4 }}>Tem versão nova do app: 1.0.{latest.build}{latest.publishedAt ? `, de ${fmtDateTime(latest.publishedAt)}` : ''}.</div>}
      <div style={{ marginTop: 12 }}>
        <a href={APK_URL} target="_blank" rel="noreferrer" style={btn}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></svg>
          {newer ? 'Baixar a versão nova' : `Baixar o app Android${latest ? ` (1.0.${latest.build})` : ' (APK)'}`}
        </a>
      </div>
      <div style={{ fontSize: 11.5, color: T.muted, marginTop: 8 }}>Link fixo, sempre com a versão mais recente. No celular, abra o arquivo baixado e toque em Atualizar.</div>
    </div>
  )
}
