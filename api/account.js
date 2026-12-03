// Excluir a conta: apaga todos os dados do usuário logado e o próprio login.
// Segurança: a conta é SEMPRE a da sessão (token), nunca um id vindo do aparelho; exige digitar o e-mail
// da conta e ter entrado há pouco (10 min), para não apagar a conta errada nem com sessão esquecida aberta.
import { createClient } from '@supabase/supabase-js'

export const config = { runtime: 'nodejs', maxDuration: 60 }

// Ordem: primeiro o que aponta para outras tabelas, por último o perfil
const TABLES = [
  'notifications', 'pending_dismissals', 'card_invoice_files', 'payslips', 'project_items', 'projects', 'asset_documents', 'asset_costs', 'asset_values', 'assets',
  'transaction_attachments', 'subscription_overrides', 'budget_alerts_sent', 'category_budgets',
  'card_invoice_items', 'category_rules', 'invest_movements', 'invest_positions', 'invest_statements',
  'transactions', 'recurring_rules', 'credit_cards', 'investment_contributions', 'investments', 'financial_goals', 'monthly_periods',
  'categories', 'notification_settings', 'push_subscriptions', 'ai_usage', 'backup_tokens', 'backup_settings',
]
const RECENT_MIN = 10
// tabela que não existe neste banco (ou sem a coluna user_id) é pulada; qualquer outro erro interrompe antes de apagar o login
const missingTable = e => /does not exist|could not find the table|schema cache|column .*user_id/i.test(e?.message || '')

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'POST' || req.query.action !== 'delete') return res.status(400).json({ error: 'Ação desconhecida.' })

  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
  const jwt = (req.headers.authorization || '').replace('Bearer ', '')
  const { data: { user } = {} } = jwt ? await supabase.auth.getUser(jwt) : { data: {} }
  if (!user?.id) return res.status(401).json({ error: 'Faça login novamente.' })

  const typed = String(req.body?.confirm_email || '').trim().toLowerCase()
  if (!user.email || typed !== user.email.toLowerCase()) return res.status(400).json({ error: 'O e-mail digitado não é o desta conta.', code: 'EMAIL_MISMATCH' })
  const last = user.last_sign_in_at ? new Date(user.last_sign_in_at).getTime() : 0
  if (Date.now() - last > RECENT_MIN * 60000) return res.status(403).json({ error: `Por segurança, saia e entre de novo nesta conta e exclua em até ${RECENT_MIN} minutos.`, code: 'REAUTH' })

  // Google Drive: desfaz a autorização (os arquivos no seu Drive continuam lá)
  const { data: tok } = await supabase.from('backup_tokens').select('refresh_token').eq('user_id', user.id).maybeSingle()
  if (tok?.refresh_token) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tok.refresh_token)}`, { method: 'POST' }).catch(() => {})

  const done = []
  for (const t of TABLES) {
    const { error } = await supabase.from(t).delete().eq('user_id', user.id)
    if (error && !missingTable(error)) return res.status(500).json({ error: `Não consegui apagar ${t}: ${error.message}. Nada mais foi apagado depois disso; a conta continua existindo.`, done })
    if (!error) done.push(t)
  }
  const { error: pErr } = await supabase.from('user_profiles').delete().eq('id', user.id)
  if (pErr && !missingTable(pErr)) return res.status(500).json({ error: `Não consegui apagar o perfil: ${pErr.message}. A conta continua existindo.`, done })

  const { error: aErr } = await supabase.auth.admin.deleteUser(user.id)
  if (aErr) return res.status(500).json({ error: `Os dados foram apagados, mas o login não: ${aErr.message}`, done })
  return res.json({ ok: true, email: user.email })
}
