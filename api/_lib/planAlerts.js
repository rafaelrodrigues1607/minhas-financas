// Avisos dos planos gratuitos (Supabase e Vercel): perto do limite (≥70%) ou em risco (≥90%).
// Cada situação avisa uma vez por mês e por nível (a central guarda pelo tag), para não repetir todo dia.
const MB = 1024 ** 2, GB = 1024 ** 3
const LIMITS = { db: 500 * MB, egress: 5 * GB, users: 50000, cronMs: 60000 }
const size = b => b >= GB ? `${(b / GB).toFixed(2).replace('.', ',')} GB` : `${(b / MB).toFixed(1).replace('.', ',')} MB`
const pctTxt = p => `${p.toFixed(0)}%`
const level = p => p >= 90 ? 'bad' : p >= 70 ? 'warn' : null
const SIT = { warn: 'perto do limite', bad: 'em risco' }

// itens do projeto inteiro (valem para todos os usuários); prevInfo = execução anterior do envio diário
export async function projectPlanAlerts(supabase, todayIso, prevInfo) {
  const ym = todayIso.slice(0, 7), out = []
  const add = (key, item, lv, detalhe) => lv && out.push({ kind: 'plan', tag: `plan-${key}-${lv}-${ym}`, target: { tab: 'settings', params: { section: 'plano' } }, vars: { item, situacao: SIT[lv], detalhe } })
  const { data: u, error } = await supabase.rpc('app_usage')
  if (!error && u) {
    const pDb = u.db_bytes / LIMITS.db * 100, pEg = u.egress_month / LIMITS.egress * 100, pUs = u.users_active_30d / LIMITS.users * 100
    add('db', 'Espaço do banco (Supabase)', level(pDb), `${size(u.db_bytes)} de 500 MB (${pctTxt(pDb)}).`)
    add('egress', 'Tráfego do mês (Supabase)', level(pEg), `${size(u.egress_month)} de 5 GB neste mês (${pctTxt(pEg)}).`)
    add('users', 'Usuários ativos (Supabase)', level(pUs), `${u.users_active_30d} de 50.000 (${pctTxt(pUs)}).`)
  }
  // duração do envio diário (Vercel): acima de 50% do tempo máximo já é sinal de alerta
  if (prevInfo?.ms != null) {
    const p = prevInfo.ms / LIMITS.cronMs * 100
    const lv = p >= 80 ? 'bad' : p >= 50 ? 'warn' : null
    add('cron', 'Tempo do envio diário (Vercel)', lv, `A última execução levou ${Math.round(prevInfo.ms / 1000)} s de 60 s. Se passar do limite, o backup pode não terminar.`)
  }
  return out
}

// backup de quem conectou o Drive: sem backup novo há mais de 2 dias (a falha do dia já tem o aviso "backup")
export function backupStaleAlert(b, todayIso) {
  if (!b?.last_backup_at) return null
  const days = Math.floor((new Date(todayIso + 'T12:00:00Z') - new Date(b.last_backup_at)) / 86400000)
  if (days <= 2) return null
  const d = b.last_backup_at.slice(0, 10)
  return { kind: 'plan', tag: `plan-backup-stale-${d}`, target: { tab: 'settings', params: { section: 'dados' } },
    vars: { item: 'Backup no Google Drive', situacao: 'em risco', detalhe: `O último backup é de ${d.slice(8, 10)}/${d.slice(5, 7)} (há ${days} dias). Sem backup, uma perda de dados no plano gratuito não tem volta.` } }
}
