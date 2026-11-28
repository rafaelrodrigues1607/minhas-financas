// Restaura um backup do FinançasPro (arquivo .json do Google Drive ou do "Baixar meus dados") num projeto Supabase.
//
// Uso:
//   SUPABASE_URL=https://xxxx.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
//   TARGET_EMAIL=seu@email (opcional: usuário de destino, se for outro login) \
//   node scripts/restore-backup.mjs caminho/do/backup.json
//
// Antes: rode no banco de destino o financaspro-estrutura-….sql do mesmo backup (pasta FinançasPro Backups do Drive).
// Pode rodar de novo: registros com o mesmo id são atualizados, nada é duplicado.
import fs from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const ORDER = ['user_profiles', 'categories', 'monthly_periods', 'credit_cards', 'recurring_rules', 'transactions', 'card_invoice_items',
  'category_rules', 'investments', 'financial_goals', 'invest_statements', 'invest_movements', 'invest_positions', 'notification_settings', 'ai_usage']
const CONFLICT = { user_profiles: 'id', notification_settings: 'user_id' }

const file = process.argv[2]
if (!file || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Uso: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... [TARGET_EMAIL=...] node scripts/restore-backup.mjs backup.json')
  process.exit(1)
}
const backup = JSON.parse(fs.readFileSync(file, 'utf8'))
if (backup.app !== 'FinançasPro' || !backup.tables) { console.error('Arquivo não parece um backup do FinançasPro.'); process.exit(1) }
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

let target = backup.user_id
if (process.env.TARGET_EMAIL) {
  const { data, error } = await supabase.auth.admin.listUsers({ perPage: 1000 })
  if (error) throw error
  const u = data.users.find(x => x.email?.toLowerCase() === process.env.TARGET_EMAIL.toLowerCase())
  if (!u) { console.error('Usuário não encontrado:', process.env.TARGET_EMAIL, '(crie a conta no app antes)'); process.exit(1) }
  target = u.id
}
console.log(`Backup de ${backup.exported_at} → usuário ${target}`)

for (const name of ORDER) {
  const rows = (backup.tables[name] || []).map(r => {
    const x = { ...r }
    if (name === 'user_profiles') x.id = target; else if ('user_id' in x) x.user_id = target
    return x
  })
  if (!rows.length) { console.log(`  ${name}: vazio`); continue }
  let done = 0
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from(name).upsert(rows.slice(i, i + 500), { onConflict: CONFLICT[name] || 'id' })
    if (error) { console.error(`  ${name}: ERRO`, error.message); break }
    done += Math.min(500, rows.length - i)
  }
  console.log(`  ${name}: ${done}/${rows.length}`)
}
console.log('Pronto.')
