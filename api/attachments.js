// Comprovantes das transações no Google Drive do usuário (mesma conexão do backup, permissão drive.file).
//   GET  ?action=config               → se dá para anexar e se o seletor do Google Drive está configurado
//   GET  ?action=token                → chave curta do Google para abrir o seletor do Drive no app
//   POST ?action=upload {transaction_id, name, mime, data(base64), month:'YYYY-MM'} → envia para a pasta de comprovantes
//   POST ?action=upload {asset_id, title, ext, mime, data} → documento do bem em raiz/Patrimônio/Bens (tabela asset_documents)
//   POST ?action=upload {invoice: {card_id, year, month}, mime, data} → PDF da fatura em raiz/Cartões/<cartão>/<ano> (tabela card_invoice_files)
//   POST ?action=upload {invest_statement_id, data} → PDF do extrato de investimentos (ou CSV da conta corrente) em raiz/Patrimônio/Investimentos (colunas em invest_statements)
//   POST ?action=link   {transaction_id, file_id} → liga um arquivo escolhido no seletor do Drive (sem copiar)
//   POST ?action=remove {id, kind?}   → desliga (kind 'asset' = documento do bem); o arquivo enviado pelo app vai para a lixeira do Drive
//   GET  ?action=view&id=…         → o arquivo do comprovante (id 'asset:<uuid>' = documento do bem), para ver dentro do app (sem abrir o app do Drive)
//   POST ?action=set_root {name} | {folder_id} → cria (ou adota uma pasta escolhida no Drive) como pasta raiz dos comprovantes
//   POST ?action=move_all {offset}    → leva os comprovantes enviados pelo app para a pasta raiz atual (raiz/Transações/Comprovantes/ano/mês/tipo), em lotes
// Os comprovantes ficam ligados às transações pelo ID do arquivo no Drive: mover ou renomear pastas não quebra nada.
// A pasta raiz também é guardada pelo ID (user_profiles.attachments_root_id), então pode ser movida ou renomeada à vontade.
import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { googleConfigured, accessTokenFrom, drive } from './_lib/backup.js'

export const config = { runtime: 'nodejs', maxDuration: 30, api: { bodyParser: { sizeLimit: '4.4mb' } } }

const ROOT = 'FinançasPro Comprovantes'
const FOLDER = 'application/vnd.google-apps.folder'
const BATCH = 15
const VIEW_MAX = 4 * 1024 * 1024
const MAX_BYTES = 3 * 1024 * 1024
const env = k => (process.env[k] || '').trim()

// Chave de acesso do Google vale 1 hora: reaproveita enquanto a função está ativa (evita uma ida ao Google por abertura)
const tokenCache = new Map()   // refresh_token → { token, exp }
async function cachedAccessToken(refresh, { fresh = false } = {}) {
  const c = tokenCache.get(refresh)
  if (!fresh && c && c.exp > Date.now()) return c.token
  const token = await accessTokenFrom(refresh)
  tokenCache.set(refresh, { token, exp: Date.now() + 50 * 60 * 1000 })
  return token
}
// id do usuário lido do JWT só para adiantar consultas em paralelo; vale apenas se getUser confirmar o mesmo id
const jwtSub = jwt => { try { return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sub || null } catch { return null } }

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

const patchJson = (token, path, body) => drive(token, path, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

// Pasta raiz pelo ID guardado; se sumiu (apagada ou lixeira), cria a padrão de novo e guarda o novo ID
async function rootFolder(supabase, userId, token, { create = true } = {}) {
  const { data: prof, error } = await supabase.from('user_profiles').select('attachments_root_id').eq('id', userId).maybeSingle()
  const noColumn = !!error
  const id = prof?.attachments_root_id
  if (id) {
    try { const f = await drive(token, `/drive/v3/files/${encodeURIComponent(id)}?fields=id,name,trashed,webViewLink`); if (f && !f.trashed) return f } catch {}
  }
  if (!create) return null
  const newId = await folder(token, ROOT)
  if (!noColumn) await supabase.from('user_profiles').upsert({ id: userId, attachments_root_id: newId, attachments_root_name: ROOT })
  return drive(token, `/drive/v3/files/${newId}?fields=id,name,webViewLink`)
}
// raiz / Transações / Comprovantes / ano / mês / tipo (Despesas, Receitas ou Investimentos)
// (documentos dos bens ficam em raiz / Patrimônio / Bens)
const TYPE_FOLDER = { expense: 'Despesas', income: 'Receitas', investment: 'Investimentos' }
async function monthFolder(token, rootId, ym, type) {
  const [y, m] = ym.split('-')
  const base = await folder(token, 'Comprovantes', await folder(token, 'Transações', rootId))
  const mf = await folder(token, m, await folder(token, y, base))
  return TYPE_FOLDER[type] ? folder(token, TYPE_FOLDER[type], mf) : mf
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
  const sub = jwt ? jwtSub(jwt) : null
  // login, conexão do Drive e (ao ver) o comprovante são buscados ao mesmo tempo
  const viewId = action === 'view' ? String(req.query.id || '') : null
  const [{ data: { user } = {} }, tokRes, viewRes] = await Promise.all([
    jwt ? supabase.auth.getUser(jwt) : Promise.resolve({ data: {} }),
    sub ? supabase.from('backup_tokens').select('refresh_token').eq('user_id', sub).maybeSingle() : Promise.resolve({ data: null }),
    sub && viewId ? supabase.from(viewId.startsWith('asset:') ? 'asset_documents' : viewId.startsWith('invoice:') ? 'card_invoice_files' : 'transaction_attachments').select('drive_file_id, name, mime, size, web_link').eq('id', viewId.replace(/^(asset|invoice):/, '')).eq('user_id', sub).maybeSingle() : Promise.resolve({ data: null }),
  ])
  if (!user || user.id !== sub) return res.status(401).json({ error: 'Faça login novamente.' })
  const tok = tokRes.data
  const picker = !!(env('GOOGLE_PICKER_API_KEY') && env('GOOGLE_PROJECT_NUMBER'))
  if (action === 'config') {
    const out = { configured: googleConfigured(), connected: !!tok?.refresh_token, picker }
    if (req.query.root && out.configured && out.connected) {
      try { const r = await rootFolder(supabase, user.id, await cachedAccessToken(tok.refresh_token), { create: false }); out.root = r ? { id: r.id, name: r.name, link: r.webViewLink } : null } catch { out.root = null }
    }
    return res.json(out)
  }

  if (!googleConfigured()) return res.status(503).json({ error: 'O acesso ao Google ainda não foi configurado na Vercel.' })
  if (!tok?.refresh_token) return res.status(409).json({ error: 'Conecte o Google Drive em Configurações → Backup para anexar comprovantes.', code: 'NOT_CONNECTED' })
  let token
  try { token = await cachedAccessToken(tok.refresh_token) }
  catch { return res.status(409).json({ error: 'O Google desconectou o acesso ao Drive. Conecte de novo em Configurações → Backup.', code: 'NOT_CONNECTED' }) }

  try {
    if (action === 'token') {
      if (!picker) return res.status(503).json({ error: 'O seletor do Google Drive ainda não foi configurado (GOOGLE_PICKER_API_KEY e GOOGLE_PROJECT_NUMBER na Vercel).' })
      res.setHeader('Cache-Control', 'no-store')
      return res.json({ token, apiKey: env('GOOGLE_PICKER_API_KEY'), appId: env('GOOGLE_PROJECT_NUMBER') })
    }
    if (action === 'view') {
      // só comprovantes do próprio usuário (consultado acima, junto com o login)
      const row = viewRes.data
      if (!row) return res.status(404).json({ error: 'Comprovante não encontrado.' })
      // a Vercel responde no máximo ~4,5 MB: arquivo maior abre no Drive
      const big = { error: 'Arquivo grande demais para ver no app.', link: row.web_link }
      if (Number(row.size) > VIEW_MAX) return res.status(413).json(big)
      const get = t => fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(row.drive_file_id)}?alt=media`, { headers: { Authorization: `Bearer ${t}` } })
      let r = await get(token)
      if (r.status === 401) r = await get(token = await cachedAccessToken(tok.refresh_token, { fresh: true }))   // chave guardada expirou antes
      if (!r.ok) return res.status(r.status === 404 ? 410 : 502).json({ error: r.status === 404 ? 'O arquivo não está mais no Google Drive.' : `O Google Drive respondeu ${r.status}.`, link: row.web_link })
      if (Number(r.headers.get('content-length')) > VIEW_MAX) { r.body?.cancel?.(); return res.status(413).json(big) }
      const buf = Buffer.from(await r.arrayBuffer())
      if (buf.length > VIEW_MAX) return res.status(413).json(big)
      res.setHeader('Content-Type', r.headers.get('content-type') || row.mime || 'application/octet-stream')
      res.setHeader('Cache-Control', 'private, max-age=300')
      return res.status(200).send(buf)
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' })
    const b = req.body || {}

    if (action === 'upload' && b.invoice) {
      // PDF da fatura: raiz / Cartões / <cartão> / <ano> / "Fatura 12 - Dezembro 2026.pdf"; importar de novo troca o arquivo
      const buf = Buffer.from(String(b.data || ''), 'base64')
      if (!buf.length) return res.status(400).json({ error: 'Arquivo vazio.' })
      if (buf.length > MAX_BYTES) return res.status(413).json({ error: 'O arquivo passa de 3 MB.' })
      const y = Number(b.invoice.year), m = Number(b.invoice.month)
      if (!(y > 2000 && m >= 1 && m <= 12)) return res.status(400).json({ error: 'Mês da fatura inválido.' })
      const { data: card } = await supabase.from('credit_cards').select('id, name').eq('id', String(b.invoice.card_id)).eq('user_id', user.id).maybeSingle()
      if (!card) return res.status(404).json({ error: 'Cartão não encontrado.' })
      const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
      const clean = x => String(x || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()
      const root = await rootFolder(supabase, user.id, token)
      const dir = await folder(token, String(y), await folder(token, clean(card.name).slice(0, 80) || 'Cartão', await folder(token, 'Cartões', root.id)))
      const f = await uploadBinary(token, dir, `Fatura ${String(m).padStart(2, '0')} - ${MESES[m - 1]} ${y}.pdf`, 'application/pdf', buf)
      const { data: old } = await supabase.from('card_invoice_files').select('id, drive_file_id').eq('user_id', user.id).eq('card_id', card.id).eq('year', y).eq('month', m).maybeSingle()
      const { data: row, error } = await supabase.from('card_invoice_files').upsert({
        user_id: user.id, card_id: card.id, year: y, month: m, drive_file_id: f.id, name: f.name, mime: f.mimeType || 'application/pdf', size: Number(f.size) || buf.length, web_link: f.webViewLink, created_at: new Date().toISOString(),
      }, { onConflict: 'user_id,card_id,year,month' }).select().single()
      if (error) { await patchJson(token, `/drive/v3/files/${f.id}`, { trashed: true }).catch(() => {}); throw error }
      // o PDF anterior desta fatura vai para a lixeira do Drive (dá para recuperar por lá)
      if (old?.drive_file_id && old.drive_file_id !== f.id) await patchJson(token, `/drive/v3/files/${old.drive_file_id}`, { trashed: true }).catch(() => {})
      return res.json({ file: row })
    }
    if (action === 'upload' && b.invest_statement_id) {
      // extrato de investimentos: raiz / Patrimônio / Investimentos / "Inter - Movimentações 01.11.2026 a 29.11.2026.pdf"
      const buf = Buffer.from(String(b.data || ''), 'base64')
      if (!buf.length) return res.status(400).json({ error: 'Arquivo vazio.' })
      if (buf.length > MAX_BYTES) return res.status(413).json({ error: 'O arquivo passa de 3 MB.' })
      const { data: stmt, error: e1 } = await supabase.from('invest_statements').select('id, institution, kind, start_date, end_date, drive_file_id').eq('id', String(b.invest_statement_id)).eq('user_id', user.id).maybeSingle()
      if (e1) throw e1
      if (!stmt) return res.status(404).json({ error: 'Extrato não encontrado.' })
      const br = d => d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : ''
      const inst = { inter: 'Inter' }[stmt.institution] || String(stmt.institution || 'Banco').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 40)
      const name = stmt.kind === 'posicao' ? `${inst} - Posição ${br(stmt.end_date)}.pdf`
        : stmt.kind === 'conta_corrente' ? `${inst} - Conta corrente ${br(stmt.start_date)} a ${br(stmt.end_date)}.${b.mime === 'text/csv' ? 'csv' : 'pdf'}`
        : `${inst} - Movimentações ${br(stmt.start_date)} a ${br(stmt.end_date)}.pdf`
      const root = await rootFolder(supabase, user.id, token)
      const dir = await folder(token, 'Investimentos', await folder(token, 'Patrimônio', root.id))
      const f = await uploadBinary(token, dir, name, b.mime === 'text/csv' ? 'text/csv' : 'application/pdf', buf)
      const { data: row, error } = await supabase.from('invest_statements').update({ drive_file_id: f.id, file_name: f.name, web_link: f.webViewLink }).eq('id', stmt.id).eq('user_id', user.id).select('id, drive_file_id, file_name, web_link').single()
      if (error) { await patchJson(token, `/drive/v3/files/${f.id}`, { trashed: true }).catch(() => {}); throw error }
      // importou o mesmo extrato de novo: o PDF anterior vai para a lixeira do Drive
      if (stmt.drive_file_id && stmt.drive_file_id !== f.id) await patchJson(token, `/drive/v3/files/${stmt.drive_file_id}`, { trashed: true }).catch(() => {})
      return res.json({ file: row })
    }
    if (action === 'upload' && b.asset_id) {
      // documento do bem: raiz / Patrimônio / Bens, com o nome "Bem - Documento"
      const buf = Buffer.from(String(b.data || ''), 'base64')
      if (!buf.length) return res.status(400).json({ error: 'Arquivo vazio.' })
      if (buf.length > MAX_BYTES) return res.status(413).json({ error: 'O arquivo passa de 3 MB. Reduza a foto ou envie um PDF menor.' })
      const { data: asset } = await supabase.from('assets').select('id, name').eq('id', String(b.asset_id)).eq('user_id', user.id).maybeSingle()
      if (!asset) return res.status(404).json({ error: 'Bem não encontrado.' })
      const mime = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/.test(b.mime) ? b.mime : 'application/octet-stream'
      const clean = x => String(x || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()
      const title = clean(b.title).slice(0, 80) || 'Documento'
      const ext = /^\.[a-z0-9]{1,5}$/i.test(b.ext || '') ? b.ext : ''
      const root = await rootFolder(supabase, user.id, token)
      const dir = await folder(token, 'Bens', await folder(token, 'Patrimônio', root.id))
      const f = await uploadBinary(token, dir, `${clean(asset.name).slice(0, 60)} - ${title}${ext}`, mime, buf)
      const { data: row, error } = await supabase.from('asset_documents').insert({
        user_id: user.id, asset_id: asset.id, title, drive_file_id: f.id, name: f.name, mime: f.mimeType || mime, size: Number(f.size) || buf.length, web_link: f.webViewLink, source: 'upload',
      }).select().single()
      if (error) { await patchJson(token, `/drive/v3/files/${f.id}`, { trashed: true }).catch(() => {}); throw error }
      return res.json({ document: row })
    }
    if (action === 'upload') {
      const buf = Buffer.from(String(b.data || ''), 'base64')
      if (!buf.length) return res.status(400).json({ error: 'Arquivo vazio.' })
      if (buf.length > MAX_BYTES) return res.status(413).json({ error: 'O arquivo passa de 3 MB. Reduza a foto ou envie um PDF menor.' })
      const mime = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/.test(b.mime) ? b.mime : 'application/octet-stream'
      const root = await rootFolder(supabase, user.id, token)
      const month = /^\d{4}-\d{2}$/.test(b.month || '') ? b.month : new Date().toISOString().slice(0, 7)
      const sub = await monthFolder(token, root.id, month, b.type)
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
      const table = b.kind === 'asset' ? 'asset_documents' : 'transaction_attachments'
      const { data: row } = await supabase.from(table).select('*').eq('id', b.id).eq('user_id', user.id).maybeSingle()
      if (!row) return res.json({ ok: true })
      // só o que o app enviou vai para a lixeira; arquivo escolhido do Drive continua onde estava
      if (row.source === 'upload') await drive(token, `/drive/v3/files/${row.drive_file_id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }).catch(() => {})
      await supabase.from(table).delete().eq('id', row.id)
      return res.json({ ok: true })
    }
    if (action === 'set_root') {
      let f
      if (b.folder_id) {
        // pasta escolhida no seletor do Drive (o seletor dá ao app acesso a ela)
        f = await drive(token, `/drive/v3/files/${encodeURIComponent(String(b.folder_id))}?fields=id,name,mimeType,trashed,webViewLink`)
        if (f.mimeType !== FOLDER || f.trashed) return res.status(400).json({ error: 'Escolha uma pasta (não um arquivo).' })
      } else {
        const name = String(b.name || '').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 100) || ROOT
        f = await drive(token, '/drive/v3/files?fields=id,name,webViewLink', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: FOLDER }) })
      }
      const { error } = await supabase.from('user_profiles').upsert({ id: user.id, attachments_root_id: f.id, attachments_root_name: f.name })
      if (error) return res.status(500).json({ error: 'Falta rodar o script supabase/2026-11-pasta-comprovantes.sql no Supabase.' })
      const { count } = await supabase.from('transaction_attachments').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('source', 'upload')
      return res.json({ root: { id: f.id, name: f.name, link: f.webViewLink }, uploads: count || 0 })
    }

    if (action === 'move_all') {
      // só o que o app enviou; arquivos ligados a partir do Drive ficam onde o usuário deixou
      const root = await rootFolder(supabase, user.id, token)
      const offset = Math.max(0, Number(b.offset) || 0)
      const { data: rows, count, error } = await supabase.from('transaction_attachments').select('id, transaction_id, drive_file_id, created_at', { count: 'exact' })
        .eq('user_id', user.id).eq('source', 'upload').order('created_at').range(offset, offset + BATCH - 1)
      if (error) throw error
      const uuids = (rows || []).map(r => r.transaction_id).filter(id => /^[0-9a-f-]{36}$/i.test(id))
      const { data: txs } = uuids.length ? await supabase.from('transactions').select('id, transaction_date, type').eq('user_id', user.id).in('id', uuids) : { data: [] }
      const dateOf = new Map((txs || []).map(t => [String(t.id), t.transaction_date]))
      const typeOf = new Map((txs || []).map(t => [String(t.id), t.type]))
      const folders = new Map()
      let moved = 0, missing = 0
      for (const r of rows || []) {
        const d = dateOf.get(String(r.transaction_id)) || r.created_at
        const ym = String(d).slice(0, 7), ty = typeOf.get(String(r.transaction_id)) || null, fk = ym + '|' + ty
        if (!folders.has(fk)) folders.set(fk, await monthFolder(token, root.id, ym, ty))
        const target = folders.get(fk)
        try {
          const f = await drive(token, `/drive/v3/files/${encodeURIComponent(r.drive_file_id)}?fields=id,parents,trashed`)
          if (f.trashed) { missing++; continue }
          const parents = f.parents || []
          if (parents.length === 1 && parents[0] === target) continue
          const remove = parents.filter(x => x !== target).join(',')
          await patchJson(token, `/drive/v3/files/${encodeURIComponent(r.drive_file_id)}?addParents=${target}${remove ? `&removeParents=${remove}` : ''}&fields=id`, {})
          moved++
        } catch { missing++ }
      }
      const next = offset + (rows || []).length
      return res.json({ moved, missing, next, total: count || 0, done: next >= (count || 0) })
    }
    return res.status(400).json({ error: 'Ação desconhecida.' })
  } catch (e) {
    const msg = /invest_statements.*(drive_file_id|file_name|web_link)|(drive_file_id|file_name|web_link).*invest_statements/.test(e.message || '') ? 'Falta rodar o script supabase/2026-12-investimentos-pdf.sql no Supabase (PDF dos extratos de investimentos).' : /card_invoice_files/.test(e.message || '') ? 'Falta rodar o script supabase/2026-12-faturas-pdf.sql no Supabase (PDF das faturas).' : /asset_documents/.test(e.message || '') ? 'Falta rodar a parte mais recente do script supabase/2026-11-patrimonio.sql no Supabase (documentos dos bens).' : /transaction_attachments/.test(e.message || '') ? 'Falta rodar o script supabase/2026-11-comprovantes.sql no Supabase.' : e.message
    return res.status(500).json({ error: msg })
  }
}
