// Backup dos dados do usuário no Google Drive (servidor). Usa a chave de serviço do Supabase e OAuth do Google.
import crypto from 'node:crypto'

// Tabelas com dados do usuário (ordem = ordem de restauração, respeitando as ligações entre elas)
export const BACKUP_TABLES = [
  { name: 'user_profiles', key: 'id' },
  { name: 'categories' },
  { name: 'monthly_periods' },
  { name: 'credit_cards' },
  { name: 'recurring_rules' },
  { name: 'transactions' },
  { name: 'card_invoice_items' },
  { name: 'category_rules' },
  { name: 'investments' },
  { name: 'investment_contributions' },
  { name: 'financial_goals' },
  { name: 'invest_statements' },
  { name: 'invest_movements' },
  { name: 'invest_positions' },
  { name: 'notification_settings' },
  { name: 'ai_usage' },
  { name: 'category_budgets' },
  { name: 'subscription_overrides' },
  { name: 'transaction_attachments' },
  { name: 'notifications' },
  { name: 'projects' },
  { name: 'project_items' },
  { name: 'assets' },
  { name: 'asset_costs' },
  { name: 'asset_values' },
  { name: 'asset_documents' },
  { name: 'pending_dismissals' },
  { name: 'card_invoice_files' },
  { name: 'payslips' },
]

const KEEP = 30
export const SCOPE = 'https://www.googleapis.com/auth/drive.file openid email'

const env = k => (process.env[k] || '').trim()
export const googleConfigured = () => !!(env('GOOGLE_CLIENT_ID') && env('GOOGLE_CLIENT_SECRET'))
export const redirectUri = req => `https://${req.headers['x-forwarded-host'] || req.headers.host}/api/google-callback`

// "state" assinado: liga a volta do Google ao usuário que pediu a conexão (vale 15 minutos)
const sign = s => crypto.createHmac('sha256', env('GOOGLE_CLIENT_SECRET') + env('SUPABASE_SERVICE_ROLE_KEY')).update(s).digest('base64url')
export function makeState(userId) {
  const body = Buffer.from(JSON.stringify({ u: userId, t: Date.now() })).toString('base64url')
  return `${body}.${sign(body)}`
}
export function readState(state) {
  const [body, mac] = String(state || '').split('.')
  if (!body || !mac || sign(body) !== mac) return null
  const { u, t } = JSON.parse(Buffer.from(body, 'base64url').toString())
  return Date.now() - t < 15 * 60000 ? u : null
}

export function authUrl(req, userId) {
  const p = new URLSearchParams({
    client_id: env('GOOGLE_CLIENT_ID'), redirect_uri: redirectUri(req), response_type: 'code', scope: SCOPE,
    access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state: makeState(userId),
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`
}

async function tokenRequest(params) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), ...params }),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error_description || j.error || `Google recusou (${r.status})`)
  return j
}
export const exchangeCode = (req, code) => tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: redirectUri(req) })
export const accessTokenFrom = async refresh => (await tokenRequest({ refresh_token: refresh, grant_type: 'refresh_token' })).access_token

export function emailFromIdToken(idToken) {
  try { return JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString()).email || null } catch { return null }
}

export async function drive(token, path, opts = {}) {
  const r = await fetch(`https://www.googleapis.com${path}`, { ...opts, headers: { Authorization: `Bearer ${token}`, ...(opts.headers || {}) } })
  if (r.status === 204) return null
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error?.message || `Google Drive respondeu ${r.status}`)
  return j
}

// Pasta dos backups: "Backups", dentro da pasta raiz escolhida em Configurações (a mesma dos comprovantes).
// Com a permissão drive.file o app só enxerga o que ele mesmo criou ou o que foi escolhido no seletor.
const FOLDER_NAME = 'Backups'
const ROOT_DEFAULT = 'FinançasPro Comprovantes'
const FOLDER_MIME = 'application/vnd.google-apps.folder'
const q = s => encodeURIComponent(s)
async function findOrCreate(token, name, parent) {
  const found = await drive(token, `/drive/v3/files?q=${q(`name='${name.replace(/'/g, "\\'")}' and mimeType='${FOLDER_MIME}' and trashed=false${parent ? ` and '${parent}' in parents` : ''}`)}&fields=files(id)&spaces=drive`)
  if (found.files?.length) return found.files[0].id
  const created = await drive(token, '/drive/v3/files?fields=id', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parent ? { parents: [parent] } : {}) }),
  })
  return created.id
}
// Pasta raiz pelo ID guardado em user_profiles; sem ela, cria a padrão e guarda (como os comprovantes fazem)
async function rootFolderId(supabase, userId, token) {
  const { data: prof, error } = await supabase.from('user_profiles').select('attachments_root_id').eq('id', userId).maybeSingle()
  if (prof?.attachments_root_id) {
    try { const f = await drive(token, `/drive/v3/files/${encodeURIComponent(prof.attachments_root_id)}?fields=id,trashed`); if (f && !f.trashed) return f.id } catch {}
  }
  const id = await findOrCreate(token, ROOT_DEFAULT)
  if (!error) await supabase.from('user_profiles').upsert({ id: userId, attachments_root_id: id, attachments_root_name: ROOT_DEFAULT })
  return id
}
// A pasta de backups já existente (com os backups antigos) é movida para dentro da raiz e renomeada para "Backups"
export async function ensureFolder(token, knownId, supabase, userId) {
  let rootId = null
  try { rootId = await rootFolderId(supabase, userId, token) } catch { rootId = null }
  if (knownId) {
    try {
      const f = await drive(token, `/drive/v3/files/${encodeURIComponent(knownId)}?fields=id,name,parents,trashed`)
      if (f && !f.trashed) {
        const parents = f.parents || []
        const move = rootId && !parents.includes(rootId)
        if (move || f.name !== FOLDER_NAME) {
          const qs = move ? `?addParents=${rootId}${parents.length ? `&removeParents=${parents.join(',')}` : ''}&fields=id` : '?fields=id'
          await drive(token, `/drive/v3/files/${encodeURIComponent(knownId)}${qs}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: FOLDER_NAME }) })
        }
        return knownId
      }
    } catch {}
  }
  return findOrCreate(token, FOLDER_NAME, rootId)
}

async function upload(token, folderId, name, content, mime = 'application/json') {
  const boundary = 'fp' + crypto.randomBytes(8).toString('hex')
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folderId], mimeType: mime })}\r\n` +
    `--${boundary}\r\nContent-Type: ${mime}; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`
  return drive(token, '/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink', {
    method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body,
  })
}

// Mantém só os últimos KEEP backups da pasta
async function prune(token, folderId, prefix = 'financaspro-backup-') {
  const q = encodeURIComponent(`'${folderId}' in parents and trashed=false and name contains '${prefix}'`)
  const list = await drive(token, `/drive/v3/files?q=${q}&orderBy=createdTime desc&pageSize=100&fields=files(id,name)`)
  for (const f of (list.files || []).slice(KEEP)) await drive(token, `/drive/v3/files/${f.id}`, { method: 'DELETE' })
}

// Todos os dados do usuário, tabela por tabela (tabela que ainda não existe no banco é ignorada)
export async function exportUserData(supabase, userId, onTable = () => {}) {
  const tables = {}
  for (const t of BACKUP_TABLES) {
    const rows = []
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from(t.name).select('*').eq(t.key || 'user_id', userId).range(from, from + 999)
      if (error) break
      rows.push(...(data || []))
      if (!data || data.length < 1000) break
    }
    tables[t.name] = rows
    onTable(t.name, BACKUP_TABLES.indexOf(t) + 1, BACKUP_TABLES.length)
  }
  return { app: 'FinançasPro', format: 1, exported_at: new Date().toISOString(), user_id: userId, tables }
}

// Faz o backup de um usuário e registra o resultado em backup_settings
// onStep(pct, texto): andamento para a barra de progresso (opcional)
export async function runBackup(supabase, userId, onStep = () => {}) {
  const { data: tok } = await supabase.from('backup_tokens').select('refresh_token').eq('user_id', userId).maybeSingle()
  const { data: st } = await supabase.from('backup_settings').select('folder_id').eq('user_id', userId).maybeSingle()
  if (!tok?.refresh_token) throw new Error('Google Drive não conectado.')
  try {
    onStep(5, 'Autorizando no Google Drive…')
    const token = await accessTokenFrom(tok.refresh_token)
    onStep(10, 'Abrindo a pasta Backups…')
    const folderId = await ensureFolder(token, st?.folder_id, supabase, userId)
    const data = await exportUserData(supabase, userId, (name, i, n) => onStep(15 + Math.round(i / n * 50), `Lendo seus dados (${i} de ${n})…`))
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
    const stamp = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date()).replace(':', 'h')
    onStep(70, 'Enviando os dados para o Drive…')
    const file = await upload(token, folderId, `financaspro-backup-${day}-${stamp}.json`, JSON.stringify(data))
    onStep(80, 'Removendo backups antigos…')
    await prune(token, folderId)
    onStep(85, 'Gerando a estrutura do banco…')
    // estrutura do banco (tabelas, visões, regras de segurança), sem dados — função criada por supabase/2026-11-backup-estrutura.sql
    const { data: ddl, error: ddlErr } = await supabase.rpc('backup_schema_ddl')
    let schemaFile = null
    if (!ddlErr && ddl) {
      onStep(92, 'Enviando a estrutura para o Drive…')
      schemaFile = (await upload(token, folderId, `financaspro-estrutura-${day}-${stamp}.sql`, ddl, 'text/plain')).name
      await prune(token, folderId, 'financaspro-estrutura-')
    }
    const rows = Object.values(data.tables).reduce((a, r) => a + r.length, 0)
    await supabase.from('backup_settings').upsert({ user_id: userId, connected: true, folder_id: folderId, last_backup_at: new Date().toISOString(), last_status: 'ok', last_error: null, last_file_name: file.name, last_file_link: file.webViewLink || null, updated_at: new Date().toISOString() })
    return { ok: true, file: file.name, link: file.webViewLink, rows, schemaFile, schemaError: ddlErr ? 'Rode supabase/2026-11-backup-estrutura.sql para incluir a estrutura.' : null }
  } catch (e) {
    const revoked = /invalid_grant|revoked|expired/i.test(e.message)
    await supabase.from('backup_settings').upsert({ user_id: userId, connected: !revoked, last_status: 'erro', last_error: revoked ? 'O Google desconectou o acesso ao Drive. Conecte de novo em Configurações.' : e.message, updated_at: new Date().toISOString() })
    throw e
  }
}
