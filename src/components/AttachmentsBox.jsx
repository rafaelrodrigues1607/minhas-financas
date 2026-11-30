import React, { useEffect, useRef, useState } from 'react'
import { T, makeS, isNew } from '../lib/theme.js'
import AttachmentViewer, { preloadPdf } from './AttachmentViewer.jsx'
import ImportProgress, { useImportProgress } from './ImportProgress.jsx'
import { attachmentConfig, uploadAttachment, removeAttachment, pickFromDrive, prefetchAttachments, forgetAttachments } from '../lib/attachments.js'

// Comprovantes da transação (janela de detalhe): lista, anexar foto/PDF e escolher do Google Drive
export default function AttachmentsBox({ tx, items, onChange }) {
  const s = makeS()
  const novo = isNew()
  const [cfg, setCfg] = useState(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [viewing, setViewing] = useState(null)   // comprovante aberto no visualizador do app
  const fileRef = useRef(null)
  useEffect(() => { attachmentConfig().then(setCfg) }, [])
  // já busca os comprovantes (e o leitor de PDF) ao abrir a transação, para abrirem na hora do toque
  const ids = items.map(a => a.id).join(',')
  useEffect(() => {
    if (!items.length) return
    prefetchAttachments(items)
    if (items.some(a => /pdf/.test(a.mime || ''))) preloadPdf().catch(() => {})
    const list = items
    return () => forgetAttachments(list)
  }, [ids]) // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (label, fn) => {
    setBusy(label); setErr('')
    try { const r = await fn(); if (r !== null) onChange?.() } catch (e) { setErr(e.message) }
    setBusy('')
  }
  // barra de progresso do anexo: preparar → enviar (progresso real) → gravar no Google Drive
  const prog = useImportProgress()
  const pick = async e => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    setBusy('upload'); setErr('')
    try {
      await uploadAttachment(tx, f, (step, frac) => {
        if (step === 'preparing') prog.stage(3, /^image\//.test(f.type) ? 'Preparando a foto…' : 'Preparando o arquivo…')
        else if (step === 'sending') frac == null ? prog.stage(8, 'Enviando…', 78) : prog.stage(5 + frac * 75, 'Enviando…')
        else if (step === 'saving') prog.stage(82, 'Salvando no Google Drive…', 97)
      })
      prog.done(); onChange?.()
    } catch (e2) { prog.stop(); setErr(e2.message) }
    setBusy('')
  }

  const title = novo ? { fontSize: 13, fontWeight: 600, color: T.muted } : { fontSize: 11, color: T.muted2, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1 }
  const btn = novo
    ? { background: T.bg, color: T.text, border: 'none', borderRadius: 12, padding: '9px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6 }
    : { ...s.btnS, padding: '7px 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }
  const icon = m => /pdf/.test(m || '') ? 'PDF' : /image/.test(m || '') ? 'IMG' : 'ARQ'
  const ready = cfg?.configured && cfg?.connected

  return (
    <div data-attachments style={{ padding: '12px 0 4px', borderBottom: `1px solid ${T.border}` }}>
      <div style={{ ...title, marginBottom: 8 }}>Comprovantes</div>
      {items.map(a => (
        <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0' }}>
          <span style={{ fontSize: 10, fontWeight: 700, color: T.muted2, background: novo ? T.bg : T.surface2, borderRadius: 8, width: 36, height: 30, display: 'grid', placeItems: 'center', flexShrink: 0 }}>{icon(a.mime)}</span>
          <button onClick={() => setViewing(a)} style={{ flex: 1, minWidth: 0, fontSize: 13, color: novo ? T.brand : T.blue, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left', background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit' }}>{a.name}</button>
          {a.source === 'drive' && <span style={{ fontSize: 11, color: T.muted, flexShrink: 0 }}>do Drive</span>}
          <button onClick={() => { if (confirm(a.source === 'upload' ? 'Remover este comprovante? O arquivo vai para a lixeira do Google Drive.' : 'Desligar este comprovante da transação? O arquivo continua no seu Drive.')) run('Removendo…', () => removeAttachment(a.id)) }}
            title="Remover" aria-label="Remover comprovante" style={{ background: 'none', border: 'none', color: T.muted, fontSize: 18, cursor: 'pointer', padding: '0 4px', flexShrink: 0 }}>×</button>
        </div>
      ))}
      {cfg && !ready && (
        <div style={{ fontSize: 12, color: T.muted, padding: '4px 0 8px' }}>
          {cfg.configured ? 'Para anexar comprovantes, conecte o Google Drive em Configurações → Backup. Os arquivos ficam na pasta "FinançasPro Comprovantes" do seu Drive.' : 'Comprovantes usam o Google Drive, que ainda não foi configurado no servidor.'}
        </div>
      )}
      {ready && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: '6px 0 8px' }}>
          <button onClick={() => fileRef.current?.click()} disabled={!!busy} style={btn}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" /></svg>
            Anexar foto ou PDF
          </button>
          {cfg.picker && (
            <button onClick={() => run('Abrindo o Drive…', () => pickFromDrive(tx))} disabled={!!busy} style={btn}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7.7 3h8.6l5.2 9-4.3 7.5H6.8L2.5 12z" /></svg>
              Escolher do Google Drive
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/*,application/pdf" onChange={pick} style={{ display: 'none' }} />
        </div>
      )}
      {prog.progress && <div style={{ paddingBottom: 8 }}><ImportProgress progress={prog.progress} /></div>}
      {busy && busy !== 'upload' && <div style={{ fontSize: 12, color: T.muted, paddingBottom: 6 }}>{busy}</div>}
      {err && <div style={{ fontSize: 12, color: T.red, paddingBottom: 6 }}>{err}</div>}
      <AttachmentViewer att={viewing} onClose={() => setViewing(null)} />
    </div>
  )
}
