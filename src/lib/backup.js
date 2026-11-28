// Backup: situação do backup no Google Drive, ações no servidor e cópia manual ("Baixar meus dados")
import { supabase, API_BASE } from './supabase.js'

// Mesma lista do servidor (api/_lib/backup.js)
export const BACKUP_TABLES = ['user_profiles', 'categories', 'monthly_periods', 'credit_cards', 'recurring_rules', 'transactions', 'card_invoice_items',
  'category_rules', 'investments', 'financial_goals', 'invest_statements', 'invest_movements', 'invest_positions', 'notification_settings', 'ai_usage']

async function call(action, method = 'GET') {
  const { data: { session } } = await supabase.auth.getSession()
  const res = await fetch(`${API_BASE}/api/backup?action=${action}`, { method, headers: { Authorization: `Bearer ${session?.access_token}` } })
  let body = null; try { body = await res.json() } catch {}
  if (!res.ok) throw new Error(body?.error || `Falha (${res.status})`)
  return body
}
export const backupConfigured = () => call('status').then(r => r.configured).catch(() => false)
export const connectUrl = () => call('connect').then(r => r.url)
export const backupNow = () => call('run', 'POST')
export const disconnectDrive = () => call('disconnect', 'POST')

export async function loadBackupStatus(userId) {
  const { data, error } = await supabase.from('backup_settings').select('*').eq('user_id', userId).maybeSingle()
  if (error) return { ready: !['42P01', 'PGRST205'].includes(error.code), status: null }
  return { ready: true, status: data }
}

// Cópia manual de todos os dados (mesmo formato do backup do Drive)
export async function downloadMyData(user) {
  const tables = {}
  await Promise.all(BACKUP_TABLES.map(async name => {
    const rows = []
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from(name).select('*').eq(name === 'user_profiles' ? 'id' : 'user_id', user.id).range(from, from + 999)
      if (error) break
      rows.push(...(data || []))
      if (!data || data.length < 1000) break
    }
    tables[name] = rows
  }))
  const payload = { app: 'FinançasPro', format: 1, exported_at: new Date().toISOString(), user_id: user.id, tables }
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
  const blob = new Blob([JSON.stringify(payload, null, 1)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = `financaspro-meus-dados-${day}.json`; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
  return Object.values(tables).reduce((n, r) => n + r.length, 0)
}
