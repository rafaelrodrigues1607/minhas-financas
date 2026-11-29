import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { T } from '../lib/theme.js'
import { getAttachmentBlob } from '../lib/attachments.js'
import { useBackClose } from '../lib/backstack.js'

// Ver o comprovante dentro do app (foto ou PDF), sem passar pelo app do Google Drive — que pede a conta toda vez
// quando há mais de uma conta Google no celular. "Abrir no Drive" continua disponível.
// Leitor de PDF carregado uma vez só; a transação com PDF já chama isso ao abrir, antes do toque
let pdfP = null
export function preloadPdf() {
  return (pdfP ||= (async () => {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    // worker empacotado como .js (o servidor local do APK não conhece .mjs)
    if (!pdfjs.GlobalWorkerOptions.workerPort) { const W = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker')).default; pdfjs.GlobalWorkerOptions.workerPort = new W() }
    return pdfjs
  })().catch(e => { pdfP = null; throw e }))
}
async function renderPdf(blob, box, zoom, alive) {
  const pdfjs = await preloadPdf()
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise
  box.innerHTML = ''
  const width = (box.clientWidth || 360) * zoom, dpr = Math.min(window.devicePixelRatio || 1, 2)
  for (let n = 1; n <= doc.numPages && alive(); n++) {
    const page = await doc.getPage(n)
    const vp = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width })
    const c = document.createElement('canvas')
    c.width = Math.round(vp.width * dpr); c.height = Math.round(vp.height * dpr)
    c.style.cssText = `width:${Math.round(vp.width)}px;height:${Math.round(vp.height)}px;display:block;margin:0 auto 10px;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.3)`
    box.appendChild(c)
    await page.render({ canvasContext: c.getContext('2d'), viewport: page.getViewport({ scale: vp.scale * dpr }) }).promise
  }
}

export default function AttachmentViewer({ att, onClose }) {
  const [blob, setBlob] = useState(null)
  const [url, setUrl] = useState(null)
  const [err, setErr] = useState(null)
  const [zoom, setZoom] = useState(1)
  const pdfBox = useRef(null)
  useBackClose(!!att, onClose)

  useEffect(() => {
    // ao fechar limpa tudo: reabrir o mesmo comprovante desenha de novo (antes ficava a tela preta)
    setBlob(null); setUrl(null); setErr(null); setZoom(1)
    if (!att) return
    let alive = true, u = null
    getAttachmentBlob(att.id).then(b => { if (!alive) return; u = URL.createObjectURL(b); setBlob(b); setUrl(u) }).catch(e => alive && setErr(e))
    return () => { alive = false; if (u) URL.revokeObjectURL(u) }
  }, [att?.id])

  const isPdf = blob && /pdf/.test(blob.type || att?.mime || '')
  useEffect(() => {
    if (!isPdf || !pdfBox.current) return
    let alive = true
    renderPdf(blob, pdfBox.current, zoom, () => alive).catch(e => alive && setErr(new Error('Não consegui abrir o PDF: ' + e.message)))
    return () => { alive = false }
  }, [isPdf, blob, zoom, url])   // url muda a cada abertura: garante desenhar na tela nova

  if (!att) return null
  const link = err?.link || att.web_link
  const bar = { background: 'rgba(255,255,255,.14)', color: '#fff', border: 'none', borderRadius: 10, height: 36, minWidth: 36, padding: '0 10px', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', display: 'grid', placeItems: 'center' }
  return createPortal(
    <div role="dialog" aria-label="Comprovante" style={{ position: 'fixed', inset: 0, zIndex: 3000, background: '#0b0d12', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 'calc(env(safe-area-inset-top, 0px) + 10px) 12px 10px' }}>
        <button onClick={onClose} aria-label="Fechar" style={bar}>✕</button>
        <div style={{ flex: 1, minWidth: 0, color: '#fff', fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{att.name}</div>
        {url && <>
          <button onClick={() => setZoom(z => Math.max(1, +(z - 0.5).toFixed(1)))} disabled={zoom <= 1} aria-label="Diminuir" style={{ ...bar, opacity: zoom <= 1 ? 0.4 : 1 }}>−</button>
          <button onClick={() => setZoom(z => Math.min(4, z + 0.5))} disabled={zoom >= 4} aria-label="Aumentar" style={{ ...bar, opacity: zoom >= 4 ? 0.4 : 1 }}>+</button>
        </>}
      </div>
      <div style={{ flex: 1, overflow: 'auto', padding: '4px 10px 16px', WebkitOverflowScrolling: 'touch' }}>
        {!url && !err && <div style={{ color: '#cbd5e1', textAlign: 'center', marginTop: '30vh', fontSize: 14 }}>Carregando o comprovante…</div>}
        {err && (
          <div style={{ color: '#e2e8f0', textAlign: 'center', marginTop: '25vh', fontSize: 14, lineHeight: 1.5, padding: '0 20px' }}>
            {err.message}
            {link && <div style={{ marginTop: 14 }}><a href={link} target="_blank" rel="noreferrer" style={{ color: '#5eead4', fontWeight: 600 }}>Abrir no Google Drive</a></div>}
          </div>
        )}
        {url && !err && (isPdf
          ? <div ref={pdfBox} style={{ width: `${zoom * 100}%`, minHeight: 200 }} />
          : /image/.test(blob.type || att.mime || '')
            ? <img src={url} alt={att.name} style={{ display: 'block', width: `${zoom * 100}%`, maxWidth: zoom > 1 ? 'none' : '100%', margin: '0 auto', borderRadius: 6 }} />
            : <div style={{ color: '#e2e8f0', textAlign: 'center', marginTop: '25vh', fontSize: 14 }}>Este tipo de arquivo não dá para ver no app.<div style={{ marginTop: 14 }}><a href={att.web_link} target="_blank" rel="noreferrer" style={{ color: '#5eead4', fontWeight: 600 }}>Abrir no Google Drive</a></div></div>)}
      </div>
      {url && !err && att.web_link && <div style={{ padding: '8px 12px calc(env(safe-area-inset-bottom, 0px) + 10px)', textAlign: 'center' }}><a href={att.web_link} target="_blank" rel="noreferrer" style={{ color: '#94a3b8', fontSize: 12.5 }}>Abrir no Google Drive</a></div>}
    </div>,
    document.body
  )
}
