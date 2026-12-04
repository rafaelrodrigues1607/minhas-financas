import React, { useEffect, useRef, useState } from 'react'
import { T } from '../lib/theme.js'
import AttachmentViewer from '../components/AttachmentViewer.jsx'
import ImportProgress, { useImportProgress } from '../components/ImportProgress.jsx'
import { attachmentConfig, loadInvoiceFile, uploadInvoicePdf, invoiceFileAsAttachment } from '../lib/attachments.js'
import { supabase } from '../lib/supabase.js'

const PWD_SQL = 'Para guardar a senha, rode no Supabase o script supabase/2026-12-faturas-pdf-senha.sql.'
const noColumn = e => /pdf_password|42703|PGRST204/.test(`${e?.code} ${e?.message}`)

// Fatura do cartão → PDF guardado no Google Drive (raiz / Cartões / <cartão> / <ano>): ver no app, abrir no Drive ou guardar um PDF.
// Ao guardar manualmente dá para marcar "O PDF tem senha" e anotar a senha, que fica visível neste bloco (coluna pdf_password).
export default function InvoicePdfBox({ user, card, year, month, imported, refreshKey, box }) {
  const [st, setSt] = useState(null)          // { ready, file }
  const [cfg, setCfg] = useState(null)
  const [viewing, setViewing] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef(null)
  const [hasPwd, setHasPwd] = useState(false)   // checkbox "O PDF tem senha" (antes de escolher o arquivo)
  const [pwd, setPwd] = useState('')
  const [editPwd, setEditPwd] = useState(null)  // editando a senha de um PDF já guardado (texto) ou null
  const [copied, setCopied] = useState(false)
  const prog = useImportProgress()
  const load = () => loadInvoiceFile(user.id, card.id, year, month).then(setSt)
  useEffect(() => { setSt(null); setErr(''); setHasPwd(false); setPwd(''); setEditPwd(null); load() }, [user.id, card.id, year, month, refreshKey]) // eslint-disable-line react-hooks/exhaustive-deps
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
      prog.done()
      const p = hasPwd ? pwd.trim() : ''
      if (p) { try { await savePwd(p) } catch (e3) { setErr(noColumn(e3) ? 'O PDF foi guardado, mas a senha não. ' + PWD_SQL : e3.message) } }
      setHasPwd(false); setPwd(''); await load()
    } catch (e2) { prog.stop(); setErr(e2.message) }
    setBusy(false)
  }
  const savePwd = async p => {
    const { error } = await supabase.from('card_invoice_files').update({ pdf_password: p || null }).eq('user_id', user.id).eq('card_id', card.id).eq('year', year).eq('month', month)
    if (error) throw error
  }
  const saveEdit = async () => {
    setErr('')
    try { await savePwd(editPwd.trim()); setEditPwd(null); await load() }
    catch (e) { setErr(noColumn(e) ? PWD_SQL : e.message) }
  }
  const copy = async () => { try { await navigator.clipboard.writeText(st.file.pdf_password); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch {} }
  const chooseFile = () => {
    if (hasPwd && !pwd.trim()) { setErr('Informe a senha do PDF (ou desmarque a opção).'); return }
    setErr(''); fileRef.current?.click()
  }
  const input = { flex: 1, minWidth: 0, height: 38, borderRadius: 10, border: `1px solid ${T.border}`, background: T.bg, color: T.text, padding: '0 12px', fontSize: 14, fontFamily: 'inherit' }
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
      ) : null}
      {st.file && editPwd == null && (st.file.pdf_password ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: T.bg, borderRadius: 10, padding: '8px 10px' }}>
          <span style={{ fontSize: 14 }}>🔑</span>
          <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: T.muted }}>Senha do PDF: <b style={{ color: T.text, fontSize: 14, letterSpacing: '.02em', overflowWrap: 'anywhere', userSelect: 'all' }}>{st.file.pdf_password}</b></span>
          <button onClick={copy} style={{ ...link, fontSize: 12 }}>{copied ? 'Copiada ✓' : 'Copiar'}</button>
          <button onClick={() => setEditPwd(st.file.pdf_password)} style={{ ...link, fontSize: 12, color: T.muted }}>Editar</button>
        </div>
      ) : (
        <button onClick={() => setEditPwd('')} style={{ ...link, alignSelf: 'flex-start', fontSize: 12, fontWeight: 500, color: T.muted }}>🔑 Este PDF tem senha? Anotar a senha</button>
      ))}
      {st.file && editPwd != null && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input value={editPwd} onChange={e => setEditPwd(e.target.value)} placeholder="Senha do PDF" aria-label="Senha do PDF" autoFocus style={input} />
          <button onClick={saveEdit} style={link}>Salvar</button>
          <button onClick={() => setEditPwd(null)} style={{ ...link, color: T.muted }}>Cancelar</button>
        </div>
      )}
      {!st.file && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ flex: 1, fontSize: 12.5, color: T.muted, lineHeight: 1.4 }}>O PDF desta fatura não está guardado. Ele vai para o Google Drive em Cartões › {card.name} › {year}.</span>
          <button onClick={chooseFile} disabled={busy} style={{ ...link, flexShrink: 0 }}>{busy ? 'Enviando…' : 'Guardar PDF'}</button>
        </div>
      )}
      {!st.file && (
        <>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: T.text, cursor: 'pointer', alignSelf: 'flex-start' }}>
            <input type="checkbox" checked={hasPwd} onChange={e => { setHasPwd(e.target.checked); setErr('') }} style={{ width: 18, height: 18, accentColor: T.brand }} />
            O PDF tem senha
          </label>
          {hasPwd && <input value={pwd} onChange={e => { setPwd(e.target.value); setErr('') }} placeholder="Senha do PDF" aria-label="Senha do PDF" style={{ ...input, flex: 'none' }} />}
          {hasPwd && <div style={{ fontSize: 11.5, color: T.muted, marginTop: -2 }}>A senha fica visível aqui junto do PDF, para você consultar quando abrir o arquivo.</div>}
        </>
      )}
      <input ref={fileRef} type="file" accept="application/pdf" onChange={pick} style={{ display: 'none' }} aria-label="PDF da fatura" />
      {prog.progress && <ImportProgress progress={prog.progress} />}
      {err && <div style={{ fontSize: 12, color: T.red }}>{err}</div>}
      <AttachmentViewer att={viewing} onClose={() => setViewing(null)} />
    </div>
  )
}
