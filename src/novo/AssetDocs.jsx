import React, { useEffect, useRef, useState } from 'react'
import { T } from '../lib/theme.js'
import AttachmentViewer from '../components/AttachmentViewer.jsx'
import ImportProgress, { useImportProgress } from '../components/ImportProgress.jsx'
import { attachmentConfig, uploadAssetDocument, removeAssetDocument, assetDocAsAttachment } from '../lib/attachments.js'

// Documentos do bem (CRLV, escritura, apólice…) no Google Drive: pasta raiz / Patrimônio / Bens
export default function AssetDocs({ asset, ready, onChange }) {
  const docs = asset.docs || []
  const [open, setOpen] = useState(false)
  const [cfg, setCfg] = useState(null)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [viewing, setViewing] = useState(null)
  const fileRef = useRef(null)
  const prog = useImportProgress()
  useEffect(() => { if (open && !cfg) attachmentConfig().then(setCfg) }, [open, cfg])

  const choose = () => {
    if (!title.trim()) { setErr('Escreva o nome do documento (ex.: CRLV 2026) antes de escolher o arquivo.'); return }
    setErr(''); fileRef.current?.click()
  }
  const pick = async e => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    setBusy(true); setErr('')
    try {
      await uploadAssetDocument(asset, title.trim(), f, (step, frac) => {
        if (step === 'preparing') prog.stage(3, /^image\//.test(f.type) ? 'Preparando a foto…' : 'Preparando o arquivo…')
        else if (step === 'sending') frac == null ? prog.stage(8, 'Enviando…', 78) : prog.stage(5 + frac * 75, 'Enviando…')
        else if (step === 'saving') prog.stage(82, 'Salvando no Google Drive…', 97)
      })
      prog.done(); setTitle(''); onChange?.()
    } catch (e2) { prog.stop(); setErr(e2.message) }
    setBusy(false)
  }
  const remove = async d => {
    if (!confirm(`Remover "${d.title}"? O arquivo vai para a lixeira do Google Drive.`)) return
    try { await removeAssetDocument(d.id); onChange?.() } catch (e) { setErr(e.message) }
  }
  const icon = m => /pdf/.test(m || '') ? 'PDF' : /image/.test(m || '') ? 'IMG' : 'ARQ'
  const linkBtn = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit' }
  const driveOk = cfg?.configured && cfg?.connected

  return (
    <div style={{ borderTop: `1px solid ${T.border}`, paddingTop: 10 }}>
      <button onClick={() => setOpen(o => !o)} aria-expanded={open} style={{ ...linkBtn, width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 14, fontWeight: 600, color: T.text }}>
        <span>Documentos <span style={{ fontWeight: 500, color: T.muted, fontSize: 12.5 }}>· {docs.length} {open ? '▴' : '▾'}</span></span>
      </button>
      {open && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
          {!ready && <div style={{ fontSize: 12.5, color: T.muted }}>Para guardar documentos, rode a parte mais recente do script <b style={{ color: T.text }}>supabase/2026-11-patrimonio.sql</b> no Supabase.</div>}
          {docs.map(d => (
            <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: T.muted, background: T.bg, borderRadius: 8, width: 36, height: 30, display: 'grid', placeItems: 'center', flexShrink: 0 }}>{icon(d.mime)}</span>
              <button onClick={() => setViewing(assetDocAsAttachment(d))} style={{ ...linkBtn, flex: 1, minWidth: 0, textAlign: 'left' }}>
                <span style={{ display: 'block', fontSize: 13.5, color: T.brand, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.title}</span>
                <span style={{ display: 'block', fontSize: 11.5, color: T.muted }}>{new Date(d.created_at).toLocaleDateString('pt-BR')}</span>
              </button>
              <button onClick={() => remove(d)} aria-label={`Remover ${d.title}`} style={{ ...linkBtn, color: T.muted, fontSize: 18, padding: '0 4px' }}>×</button>
            </div>
          ))}
          {ready && cfg && !driveOk && (
            <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45 }}>{cfg.configured ? 'Para guardar documentos, conecte o Google Drive em Configurações → Backup. Eles ficam na pasta Patrimônio › Bens, dentro da pasta raiz dos comprovantes.' : 'Documentos usam o Google Drive, que ainda não foi configurado no servidor.'}</div>
          )}
          {ready && driveOk && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, background: T.bg, borderRadius: 12, padding: 10 }}>
              <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Nome do documento (ex.: CRLV 2026, Escritura)" aria-label="Nome do documento" maxLength={80}
                style={{ border: `1px solid ${T.border}`, borderRadius: 10, padding: '9px 10px', fontSize: 13.5, fontFamily: 'inherit', background: T.surface, color: T.text, outline: 'none' }} />
              <button onClick={choose} disabled={busy} style={{ alignSelf: 'flex-start', background: T.surface, color: T.text, border: `1px solid ${T.border}`, borderRadius: 10, padding: '8px 12px', fontSize: 13, fontWeight: 600, cursor: busy ? 'default' : 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" /></svg>
                {busy ? 'Enviando…' : 'Escolher arquivo (foto ou PDF)'}
              </button>
              <input ref={fileRef} type="file" accept="image/*,application/pdf" onChange={pick} style={{ display: 'none' }} aria-label="Arquivo do documento" />
              <div style={{ fontSize: 11.5, color: T.muted }}>Vai para o Google Drive em Patrimônio › Bens, com o nome “{asset.name} - {title.trim() || 'documento'}”.</div>
            </div>
          )}
          {prog.progress && <ImportProgress progress={prog.progress} />}
          {err && <div style={{ fontSize: 12, color: T.red }}>{err}</div>}
        </div>
      )}
      <AttachmentViewer att={viewing} onClose={() => setViewing(null)} />
    </div>
  )
}
