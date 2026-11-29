// Comprovantes das transações no Google Drive do usuário (mesma conexão do backup, permissão drive.file).
//   GET  ?action=config               → se dá para anexar e se o seletor do Google Drive está configurado
//   GET  ?action=token                → chave curta do Google para abrir o seletor do Drive no app
//   POST ?action=upload {transaction_id, name, mime, data(base64), month:'YYYY-MM'} → envia para a pasta de comprovantes
//   POST ?action=link   {transaction_id, file_id} → liga um arquivo escolhido no seletor do Drive (sem copiar)
//   POST ?action=remove {id}          → desliga; o arquivo enviado pelo app vai para a lixeira do Drive
import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { googleConfigured, accessTokenFrom, drive } from './_lib/backup.js'

export const config = { runtime: 'nodejs', maxDuration: 30, api: { bodyParser: { sizeLimit: '4.4mb' } } }

const ROOT = 'FinançasPro Comprovantes'
const MAX_BYTES = 3 * 1024 * 1024
const env = k => (process.env[k] || '').trim()

async function folder(token, name, parent) {
  const q = encodeURIComponent(`name='${name.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false${parent ? ` and '${parent}' in parents` : ''}`)
  const found = await drive(token, `/drive/v3/files?q=${q}&fields=files(id)&spaces=drive`)
  if (found.files?.length) return found.files[0].id
  const created = await drive(token, '/drive/v3/files?fields=id', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', ...(parent ? { parents: [parent] } : {}) }),
  })
  return created.id
}

async function uploadBinary(token, parent, name, mime, buf) {
  const boundary = 'fp' + crypto.randomBytes(8).toString('hex')
  const head = Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [parent] })}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`)
  const body = Buffer.concat([head, buf, Buffer.from(`\r\n--${boundary}--`)])
  return drive(token, '/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink', {
    method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body,
  })
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()
  const action = req.query.action
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
  const jwt = (req.headers.authorization || '').replace('Bearer ', '')
  const { data: { user } = {} } = jwt ? await supabase.auth.getUser(jwt) : { data: {} }
  if (!user) return res.status(401).json({ error: 'Faça login novamente.' })

  const { data: tok } = await supabase.from('backup_tokens').select('refresh_token').eq('user_id', user.id).maybeSingle()
  const picker = !!(env('GOOGLE_PICKER_API_KEY') && env('GOOGLE_PROJECT_NUMBER'))
  if (action === 'config') return res.json({ configured: googleConfigured(), connected: !!tok?.refresh_token, picker })

  if (!googleConfigured()) return res.status(503).json({ error: 'O acesso ao Google ainda não foi configurado na Vercel.' })
  if (!tok?.refresh_token) return res.status(409).json({ error: 'Conecte o Google Drive em Configurações → Backup para anexar comprovantes.', code: 'NOT_CONNECTED' })
  let token
  try { token = await accessTokenFrom(tok.refresh_token) }
  catch { return res.status(409).json({ error: 'O Google desconectou o acesso ao Drive. Conecte de novo em Configurações → Backup.', code: 'NOT_CONNECTED' }) }

  try {
    if (action === 'token') {
      if (!picker) return res.status(503).json({ error: 'O seletor do Google Drive ainda não foi configurado (GOOGLE_PICKER_API_KEY e GOOGLE_PROJECT_NUMBER na Vercel).' })
      res.setHeader('Cache-Control', 'no-store')
      return res.json({ token, apiKey: env('GOOGLE_PICKER_API_KEY'), appId: env('GOOGLE_PROJECT_NUMBER') })
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' })
    const b = req.body || {}

    if (action === 'upload') {
      const buf = Buffer.from(String(b.data || ''), 'base64')
      if (!buf.length) return res.status(400).json({ error: 'Arquivo vazio.' })
      if (buf.length > MAX_BYTES) return res.status(413).json({ error: 'O arquivo passa de 3 MB. Reduza a foto ou envie um PDF menor.' })
      const mime = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/.test(b.mime) ? b.mime : 'application/octet-stream'
      const root = await folder(token, ROOT)
      const month = /^\d{4}-\d{2}$/.test(b.month || '') ? b.month : new Date().toISOString().slice(0, 7)
      const sub = await folder(token, month, root)
      const name = String(b.name || 'comprovante').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 120)
      const f = await uploadBinary(token, sub, name, mime, buf)
      const { data: row, error } = await supabase.from('transaction_attachments').insert({
        user_id: user.id, transaction_id: String(b.transaction_id), drive_file_id: f.id, name: f.name, mime: f.mimeType || mime,
        size: Number(f.size) || buf.length, web_link: f.webViewLink, source: 'upload',
      }).select().single()
      if (error) { await drive(token, `/drive/v3/files/${f.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }).catch(() => {}); throw error }
      return res.json({ attachment: row })
    }

    if (action === 'link') {
      const f = await drive(token, `/drive/v3/files/${encodeURIComponent(String(b.file_id))}?fields=id,name,mimeType,size,webViewLink`)
      const { data: row, error } = await supabase.from('transaction_attachments').insert({
        user_id: user.id, transaction_id: String(b.transaction_id), drive_file_id: f.id, name: f.name, mime: f.mimeType,
        size: Number(f.size) || null, web_link: f.webViewLink, source: 'drive',
      }).select().single()
      if (error) throw error
      return res.json({ attachment: row })
    }

    if (action === 'remove') {
      const { data: row } = await supabase.from('transaction_attachments').select('*').eq('id', b.id).eq('user_id', user.id).maybeSingle()
      if (!row) return res.json({ ok: true })
      // só o que o app enviou vai para a lixeira; arquivo escolhido do Drive continua onde estava
      if (row.source === 'upload') await drive(token, `/drive/v3/files/${row.drive_file_id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }).catch(() => {})
      await supabase.from('transaction_attachments').delete().eq('id', row.id)
      return res.json({ ok: true })
    }
    return res.status(400).json({ error: 'Ação desconhecida.' })
  } catch (e) {
    const msg = /transaction_attachments/.test(e.message || '') ? 'Falta rodar o script supabase/2026-11-comprovantes.sql no Supabase.' : e.message
    return res.status(500).json({ error: msg })
  }
}
