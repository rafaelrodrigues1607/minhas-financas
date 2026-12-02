import React, { useEffect, useRef, useState } from 'react'
import { T } from '../lib/theme.js'
import AttachmentViewer from '../components/AttachmentViewer.jsx'
import ImportProgress, { useImportProgress } from '../components/ImportProgress.jsx'
import { attachmentConfig, loadInvoiceFile, uploadInvoicePdf, invoiceFileAsAttachment } from '../lib/attachments.js'

// Fatura do cartão → PDF guardado no Google Drive (raiz / Cartões / <cartão> / <ano>): ver no app, abrir no Drive ou guardar um PDF
export default function InvoicePdfBox({ user, card, year, month, imported, refreshKey, box }) {
  const [st, setSt] = useState(null)          // { ready, file }
  const [cfg, setCfg] = useState(null)
  const [viewing, setViewing] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef(null)
  const prog = useImportProgress()
  const load = () => loadInvoiceFile(user.id, card.id, year, month).then(setSt)
  useEffect(() => { setSt(null); setErr(''); load() }, [user.id, card.id, year, month, refreshKey]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { attachmentConfig().then(setCfg) }, [])

  if (!st || !st.ready) return null                       // tabela ainda não criada: nada a mostrar
  const driveOk = cfg?.configured && cfg?.connected
  if (!st.file && (!imported || !driveOk)) return null    // sem PDF e sem como guardar um

  const pick = async e => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    if (!/pdf/i.test(f.type || f.name)) { setErr('Escolha o PDF da fatura.'); return }
    setBusy(true); setErr('')
    try {
      await uploadInvoicePdf(card, year, month, f, (step, frac) => {
        if (step === 'sending') frac == null ? prog.stage(8, 'Enviando…', 78) : prog.stage(5 + frac * 75, 'Enviando…')
        else if (step === 'saving') prog.stage(82, 'Salvando no Google Drive…', 97)
      })
      prog.done(); await load()
    } catch (e2) { prog.stop(); setErr(e2.message) }
    setBusy(false)
  }
  const link = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, color: T.brand }

  return (
    <div style={{ ...box(14), display: 'flex', flexDirection: 'column', gap: 8 }}>
      {st.file ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ fontSize: 10, fontWeight: 700, color: T.red, background: T.red + '14', borderRadius: 8, width: 38, height: 32, display: 'grid', placeItems: 'center', flexShrink: 0 }}>PDF</span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 13.5, fontWeight: 600, color: T.text, overflowWrap: 'anywhere' }}>{st.file.name}</span>
            <span style={{ display: 'block', fontSize: 11.5, color: T.muted }}>No Google Drive: Cartões › {card.name} › {year}</span>
          </span>
          <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
            <button onClick={() => setViewing(invoiceFileAsAttachment(st.file))} style={link}>Ver PDF</button>
            {st.file.web_link && <a href={st.file.web_link} target="_blank" rel="noreferrer" style={{ ...link, fontSize: 12, fontWeight: 500, color: T.muted, textDecoration: 'none' }}>Abrir no Drive ↗</a>}
          </span>
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ flex: 1, fontSize: 12.5, color: T.muted, lineHeight: 1.4 }}>O PDF desta fatura não está guardado. Ele vai para o Google Drive em Cartões › {card.name} › {year}.</span>
          <button onClick={() => fileRef.current?.click()} disabled={busy} style={{ ...link, flexShrink: 0 }}>{busy ? 'Enviando…' : 'Guardar PDF'}</button>
        </div>
      )}
      <input ref={fileRef} type="file" accept="application/pdf" onChange={pick} style={{ display: 'none' }} aria-label="PDF da fatura" />
      {prog.progress && <ImportProgress progress={prog.progress} />}
      {err && <div style={{ fontSize: 12, color: T.red }}>{err}</div>}
      <AttachmentViewer att={viewing} onClose={() => setViewing(null)} />
    </div>
  )
}
