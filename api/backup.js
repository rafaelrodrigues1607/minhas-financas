// Backup no Google Drive: conectar, voltar do Google, fazer backup agora e desconectar (uma função só, várias ações)
import { createClient } from '@supabase/supabase-js'
import { googleConfigured, authUrl, readState, exchangeCode, emailFromIdToken, runBackup } from './_lib/backup.js'

export const config = { runtime: 'nodejs', maxDuration: 60 }

const page = (title, text, ok) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;background:#f1f5f9;color:#0f172a;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:16px}
.c{background:#fff;border-radius:14px;padding:28px;max-width:420px;text-align:center;box-shadow:0 4px 20px #0001}h1{font-size:20px;margin:8px 0}p{color:#475569;font-size:15px;line-height:1.5}
a{display:inline-block;margin-top:12px;background:#10b981;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:700}</style></head>
<body><div class="c"><div style="font-size:42px">${ok ? '✅' : '⚠️'}</div><h1>${title}</h1><p>${text}</p><a href="/">Voltar ao FinançasPro</a></div></body></html>`

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()
  const action = req.query.action
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)

  if (action === 'status') return res.json({ configured: googleConfigured() })

  // Volta do Google (aberta no navegador): guarda a chave e já faz o primeiro backup
  if (action === 'callback') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    if (req.query.error) return res.status(400).send(page('Conexão cancelada', 'O acesso ao Google Drive não foi autorizado. Você pode tentar de novo em Configurações.', false))
    const userId = readState(req.query.state)
    if (!userId) return res.status(400).send(page('Link expirado', 'Volte ao app e toque em "Conectar Google Drive" de novo.', false))
    try {
      const t = await exchangeCode(req, req.query.code)
      if (!t.refresh_token) throw new Error('O Google não enviou a autorização permanente. Remova o acesso do FinançasPro em myaccount.google.com/permissions e conecte de novo.')
      await supabase.from('backup_tokens').upsert({ user_id: userId, refresh_token: t.refresh_token, updated_at: new Date().toISOString() })
      await supabase.from('backup_settings').upsert({ user_id: userId, connected: true, account_email: emailFromIdToken(t.id_token), last_error: null, updated_at: new Date().toISOString() })
      let first = ''
      try { const r = await runBackup(supabase, userId); first = ` O primeiro backup já foi salvo (${r.file}).` } catch (e) { first = ` O primeiro backup falhou: ${e.message}` }
      return res.send(page('Google Drive conectado', `A partir de agora o backup é feito todo dia, sozinho, na pasta "Backups", dentro da pasta raiz do app no seu Drive.${first}`, true))
    } catch (e) {
      return res.status(400).send(page('Não foi possível conectar', e.message, false))
    }
  }

  // As demais ações exigem o usuário logado
  const token = (req.headers.authorization || '').replace('Bearer ', '')
  const { data: { user } = {} } = token ? await supabase.auth.getUser(token) : { data: {} }
  if (!user) return res.status(401).json({ error: 'Faça login novamente.' })

  if (action === 'connect') {
    if (!googleConfigured()) return res.status(503).json({ error: 'O acesso ao Google ainda não foi configurado na Vercel (GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET).' })
    return res.json({ url: authUrl(req, user.id) })
  }
  if (action === 'run' && req.method === 'POST') {
    // resposta em partes (uma linha JSON por etapa) para o app mostrar a barra de progresso
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' })
    const send = o => res.write(JSON.stringify(o) + '\n')
    try {
      const result = await runBackup(supabase, user.id, (pct, label) => send({ pct, label }))
      send({ pct: 100, label: 'Backup concluído', done: true, result })
    } catch (e) { send({ error: e.message }) }
    return res.end()
  }
  if (action === 'disconnect' && req.method === 'POST') {
    const { data: tok } = await supabase.from('backup_tokens').select('refresh_token').eq('user_id', user.id).maybeSingle()
    if (tok?.refresh_token) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tok.refresh_token)}`, { method: 'POST' }).catch(() => {})
    await supabase.from('backup_tokens').delete().eq('user_id', user.id)
    await supabase.from('backup_settings').upsert({ user_id: user.id, connected: false, updated_at: new Date().toISOString() })
    return res.json({ ok: true })
  }
  return res.status(400).json({ error: 'Ação desconhecida.' })
}
