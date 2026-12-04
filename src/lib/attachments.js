// Comprovantes: arquivos no Google Drive do usuário, ligados às transações (tabela transaction_attachments).
import { supabase, API_BASE, IS_NATIVE } from './supabase.js'

async function call(action, method = 'GET', body) {
  const { data: { session } } = await supabase.auth.getSession()
  const res = await fetch(`${API_BASE}/api/attachments?action=${action}`, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
    body: body ? JSON.stringify(body) : undefined,
  })
  let j = null; try { j = await res.json() } catch {}
  if (!res.ok) { const e = new Error(j?.error || `Falha (${res.status})`); e.code = j?.code; throw e }
  return j
}

let cfg = null, cfgFor = null
// { configured, connected, picker } — picker = seletor do Google Drive disponível (não no APK)
export const attachmentConfig = async () => {
  const { data: { session } } = await supabase.auth.getSession()
  if (cfgFor !== session?.user?.id) { cfg = null; cfgFor = session?.user?.id }   // por conta
  return (cfg ||= call('config').then(c => ({ ...c, picker: c.picker && !IS_NATIVE })).catch(() => ({ configured: false, connected: false, picker: false })))
}

export async function listAttachments(userId, txIds) {
  const ids = [...new Set(txIds.filter(Boolean).map(String))]
  if (!ids.length) return []
  const { data, error } = await supabase.from('transaction_attachments').select('*').eq('user_id', userId).in('transaction_id', ids)
  return error ? [] : (data || [])
}

const toBase64 = blob => new Promise((resolve, reject) => {
  const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1]); r.onerror = () => reject(new Error('Não consegui ler o arquivo.')); r.readAsDataURL(blob)
})
// Foto reduzida para no máximo 1600 px (JPEG); PDF e outros vão como estão
async function prepare(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return { blob: file, mime: file.type || 'application/octet-stream', ext: (file.name.match(/\.[a-z0-9]+$/i) || [''])[0] || (file.type === 'application/pdf' ? '.pdf' : '') }
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('Não consegui abrir a imagem.')); i.src = url })
    const k = Math.min(1, 1600 / Math.max(img.width, img.height))
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.8))
    return blob && blob.size < file.size ? { blob, mime: 'image/jpeg', ext: '.jpg' } : { blob: file, mime: file.type, ext: (file.name.match(/\.[a-z0-9]+$/i) || ['.jpg'])[0] }
  } finally { URL.revokeObjectURL(url) }
}

const baseName = tx => {
  const d = tx.transaction_date ? `${tx.transaction_date.slice(8, 10)}-${tx.transaction_date.slice(5, 7)} ` : ''
  return (d + (tx.description || 'Comprovante')).replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 90)
}

// onStep(etapa, fração 0–1): 'preparing' (reduzindo a foto) → 'sending' (enviando, com a fração real) → 'saving' (servidor gravando no Drive)
export async function uploadAttachment(tx, file, onStep) {
  onStep?.('preparing', 0)
  const { blob, mime, ext } = await prepare(file)
  if (blob.size > 3 * 1024 * 1024) throw new Error('O arquivo passa de 3 MB. Reduza a foto ou envie um PDF menor.')
  const month = (tx.transaction_date || new Date().toISOString()).slice(0, 7)
  const body = JSON.stringify({ transaction_id: tx.id, name: baseName(tx) + ext, mime, month, type: tx.type, data: await toBase64(blob) })
  return (await sendUpload(body, onStep)).attachment
}

// Comprovante com nome escolhido (ex.: "Contracheque - Salário - Dezembro 2026.pdf"), na pasta do mês da transação
export async function uploadNamedAttachment(tx, name, file, onStep, ym) {
  onStep?.('preparing', 0)
  const { blob, mime } = await prepare(file)
  if (blob.size > 3 * 1024 * 1024) throw new Error('O arquivo passa de 3 MB.')
  const month = ym || (tx.transaction_date || new Date().toISOString()).slice(0, 7)
  const body = JSON.stringify({ transaction_id: tx.id, name, mime, month, type: tx.type, data: await toBase64(blob) })
  return (await sendUpload(body, onStep)).attachment
}

// Documento do bem (CRLV, escritura…): vai para raiz/Patrimônio/Bens com o nome "Bem - Documento"
export async function uploadAssetDocument(asset, title, file, onStep) {
  onStep?.('preparing', 0)
  const { blob, mime, ext } = await prepare(file)
  if (blob.size > 3 * 1024 * 1024) throw new Error('O arquivo passa de 3 MB. Reduza a foto ou envie um PDF menor.')
  const body = JSON.stringify({ asset_id: asset.id, title, ext, mime, data: await toBase64(blob) })
  return (await sendUpload(body, onStep)).document
}
export const removeAssetDocument = id => call('remove', 'POST', { id, kind: 'asset' })

// PDF da fatura do cartão: raiz / Cartões / <cartão> / <ano> / "Fatura 12 - Dezembro 2026.pdf" (tabela card_invoice_files)
export async function uploadInvoicePdf(card, year, month, file, onStep) {
  onStep?.('preparing', 0)
  if (file.size > 3 * 1024 * 1024) throw new Error('O PDF passa de 3 MB.')
  const body = JSON.stringify({ invoice: { card_id: card.id, year, month }, mime: 'application/pdf', data: await toBase64(file) })
  return (await sendUpload(body, onStep)).file
}
// PDF do extrato de investimentos já salvo (invest_statements.id): raiz / Patrimônio / Investimentos
export async function uploadInvestPdf(statementId, file, onStep, mime = 'application/pdf') {
  onStep?.('preparing', 0)
  if (file.size > 3 * 1024 * 1024) throw new Error(mime === 'text/csv' ? 'O arquivo passa de 3 MB.' : 'O PDF passa de 3 MB.')
  const body = JSON.stringify({ invest_statement_id: statementId, mime, data: await toBase64(file) })
  return (await sendUpload(body, onStep)).file
}
export async function loadInvoiceFile(userId, cardId, year, month) {
  const { data, error } = await supabase.from('card_invoice_files').select('*').eq('user_id', userId).eq('card_id', cardId).eq('year', year).eq('month', month).maybeSingle()
  return error ? { ready: false, file: null } : { ready: true, file: data }
}
export const invoiceFileAsAttachment = f => ({ ...f, id: 'invoice:' + f.id })
// para o visualizador (AttachmentViewer usa o id): 'asset:<uuid>' busca na tabela de documentos dos bens
export const assetDocAsAttachment = d => ({ ...d, id: 'asset:' + d.id })

async function sendUpload(body, onStep) {
  const { data: { session } } = await supabase.auth.getSession()
  // XMLHttpRequest para acompanhar o envio (fetch não informa o progresso do upload)
  const j = await new Promise((resolve, reject) => {
    const x = new XMLHttpRequest()
    x.open('POST', `${API_BASE}/api/attachments?action=upload`)
    x.setRequestHeader('Content-Type', 'application/json')
    x.setRequestHeader('Authorization', `Bearer ${session?.access_token}`)
    x.upload.onprogress = e => { if (e.lengthComputable) onStep?.('sending', e.loaded / e.total) }
    x.upload.onload = () => onStep?.('saving', 1)
    x.onload = () => {
      let r = null; try { r = JSON.parse(x.responseText) } catch {}
      if (x.status >= 200 && x.status < 300) resolve(r)
      else { const e = new Error(r?.error || `Falha (${x.status})`); e.code = r?.code; reject(e) }
    }
    x.onerror = () => reject(new Error('Sem conexão. Tente de novo.'))
    x.send(body)
    onStep?.('sending', null)   // começou a enviar (se o navegador não informar o progresso, a barra avança sozinha)
  })
  return j
}

// Baixa o arquivo pelo servidor (com a conexão do Drive já feita) para mostrar dentro do app.
// Erro com .link = abrir no Drive (arquivo grande ou indisponível).
export async function fetchAttachment(id) {
  const { data: { session } } = await supabase.auth.getSession()
  const res = await fetch(`${API_BASE}/api/attachments?action=view&id=${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${session?.access_token}` } })
  if (!res.ok) { let j = null; try { j = await res.json() } catch {} const e = new Error(j?.error || `Falha (${res.status})`); e.link = j?.link; throw e }
  return res.blob()
}

// Pré-carregamento: ao abrir a transação, os comprovantes já começam a vir (só na memória; some ao fechar a transação)
const blobCache = new Map()   // id → Promise<Blob>
const viewable = a => /^(image\/|application\/pdf)/.test(a.mime || '') && !(Number(a.size) > 4 * 1024 * 1024)
export function getAttachmentBlob(id) {
  if (!blobCache.has(id)) blobCache.set(id, fetchAttachment(id).catch(e => { blobCache.delete(id); throw e }))
  return blobCache.get(id)
}
export function prefetchAttachments(items) {
  for (const a of items) if (viewable(a)) getAttachmentBlob(a.id).catch(() => {})
}
export function forgetAttachments(items) { for (const a of items) blobCache.delete(a.id) }

export const removeAttachment = id => call('remove', 'POST', { id })

// Seletor do Google Drive (Google Picker): escolhe um arquivo que já está no Drive e só liga, sem copiar
let gapiP = null
const loadPicker = () => (gapiP ||= new Promise((ok, bad) => {
  const done = () => window.gapi.load('picker', { callback: ok, onerror: () => bad(new Error('Não consegui abrir o Google Drive.')) })
  if (window.gapi) return done()
  const s = document.createElement('script'); s.src = 'https://apis.google.com/js/api.js'; s.async = true
  s.onload = done; s.onerror = () => { gapiP = null; bad(new Error('Não consegui carregar o Google Drive.')) }
  document.head.appendChild(s)
}))
// Pasta raiz dos comprovantes (guardada pelo ID): { configured, connected, picker, root: {id, name, link} | null }
export const attachmentRoot = async () => { const c = await call('config&root=1'); return { ...c, picker: c.picker && !IS_NATIVE } }
export const setAttachmentRoot = body => call('set_root', 'POST', body)
// Leva os comprovantes enviados pelo app para raiz/ano/mês, em lotes; onProgress(feitos, total)
export async function moveAllAttachments(onProgress) {
  let offset = 0, moved = 0, missing = 0
  for (;;) {
    const r = await call('move_all', 'POST', { offset })
    moved += r.moved; missing += r.missing; offset = r.next
    onProgress?.(Math.min(offset, r.total), r.total)
    if (r.done) return { moved, missing, total: r.total }
  }
}
// Seletor do Drive só de pastas: o escolhido vira a pasta raiz.
// setParent('root'): abre no "Meu Drive" e navega pela hierarquia (pai → filhos), em lista, em vez de todas as pastas soltas
export async function pickDriveFolder() {
  const [{ token, apiKey, appId }] = await Promise.all([call('token'), loadPicker()])
  const g = window.google.picker
  return new Promise(resolve => {
    const view = new g.DocsView(g.ViewId.DOCS).setParent('root').setMode(g.DocsViewMode.LIST).setIncludeFolders(true).setSelectFolderEnabled(true).setMimeTypes('application/vnd.google-apps.folder')
    new g.PickerBuilder().addView(view).setOAuthToken(token).setDeveloperKey(apiKey).setAppId(appId).setLocale('pt-BR')
      .setTitle('Escolha a pasta raiz dos comprovantes').setCallback(d => {
        if (d.action === g.Action.PICKED) resolve(d.docs?.[0] ? { id: d.docs[0].id, name: d.docs[0].name } : null)
        else if (d.action === g.Action.CANCEL) resolve(null)
      }).build().setVisible(true)
  })
}

export async function pickFromDrive(tx) {
  const [{ token, apiKey, appId }] = await Promise.all([call('token'), loadPicker()])
  const g = window.google.picker
  const fileId = await new Promise(resolve => {
    const view = new g.DocsView(g.ViewId.DOCS).setParent('root').setMode(g.DocsViewMode.LIST).setIncludeFolders(true).setMimeTypes('image/jpeg,image/png,image/webp,image/heic,application/pdf')
    new g.PickerBuilder().addView(view).setOAuthToken(token).setDeveloperKey(apiKey).setAppId(appId).setLocale('pt-BR')
      .setTitle('Escolha o comprovante').setCallback(d => {
        if (d.action === g.Action.PICKED) resolve(d.docs?.[0]?.id || null)
        else if (d.action === g.Action.CANCEL) resolve(null)
      }).build().setVisible(true)
  })
  if (!fileId) return null
  return (await call('link', 'POST', { transaction_id: tx.id, file_id: fileId })).attachment
}
