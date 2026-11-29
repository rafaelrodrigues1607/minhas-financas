import { createClient } from '@supabase/supabase-js'
import webpush from 'web-push'
import { alertsFor } from '../_lib/alerts.js'
import { runBackup } from '../_lib/backup.js'
import { budgetAlertsFor } from '../_lib/budgetAlerts.js'
import { isLastDayOfMonth, monthSummaryFor } from '../_lib/monthSummary.js'

export const config = { runtime: 'nodejs', maxDuration: 60 }


export default async function handler(req, res) {
  // Vercel cron passes Authorization: Bearer CRON_SECRET
  if (req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized' })
  }

  try {
    webpush.setVapidDetails('mailto:noreply@financaspro.app', (process.env.VAPID_PUBLIC_KEY || '').trim(), (process.env.VAPID_PRIVATE_KEY || '').trim())
  } catch (e) {
    console.error('VAPID inválido:', e.message)
    return res.status(500).json({ error: 'Chaves de notificação inválidas: ' + e.message })
  }
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)

  // "Hoje" no fuso do Brasil (o cron roda em UTC)
  const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
  const shift = d => { const t = new Date(todayIso + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10) }

  // Backup diário no Google Drive de quem conectou (falha vira aviso no celular)
  const backupFailed = new Set()
  const { data: tokens } = await supabase.from('backup_tokens').select('user_id')
  let backups = 0
  for (const t of tokens || []) {
    try { await runBackup(supabase, t.user_id); backups++ } catch (e) { console.error('backup falhou', t.user_id, e.message); backupFailed.add(t.user_id) }
  }

  // Todo aparelho registrado recebe; quem nunca salvou preferências usa o padrão (tudo ligado)
  const { data: subs } = await supabase.from('push_subscriptions').select('user_id, subscription')
  if (!subs?.length) return res.json({ sent: 0, backups, reason: 'nenhum aparelho registrado' })
  const userIds = [...new Set(subs.map(s => s.user_id))]
  const { data: saved } = await supabase.from('notification_settings').select('*').in('user_id', userIds)
  const DEFAULTS = { enabled: true, alert_day_before: true, alert_overdue: true, overdue_days: 5, alert_cards: true, card_alert_days: 3, alert_month_summary: true }
  const settings = userIds.map(id => ({ ...DEFAULTS, ...((saved || []).find(s => s.user_id === id) || {}), user_id: id })).filter(s => s.enabled !== false)

  // Despesas pendentes de 5 dias atrás até 7 dias à frente (aviso de fatura pode ser até 7 dias antes)
  const { data: transactions } = await supabase
    .from('transactions')
    .select('id, user_id, description, transaction_date, type, amount_actual, card_id')
    .eq('type', 'expense')
    .eq('status', 'pending')
    .gte('transaction_date', shift(-5))
    .lte('transaction_date', shift(7))
    .in('user_id', userIds)

  // Orçamento: avisos de 80% e 100% (um por categoria e nível no mês), para quem deixou os avisos ligados
  const budgetPush = new Map()
  for (const st of settings) {
    try { budgetPush.set(st.user_id, await budgetAlertsFor(supabase, st.user_id, todayIso)) } catch (e) { console.error('orçamento', st.user_id, e.message) }
  }

  // Último dia do mês: resumo do mês seguinte (vencimentos chegando + o que já está planejado)
  const monthPush = new Map()
  if (isLastDayOfMonth(todayIso) || req.query.force_summary === '1') {
    for (const st of settings) {
      if (st.alert_month_summary === false) continue
      try { const p = await monthSummaryFor(supabase, st.user_id, todayIso); if (p) monthPush.set(st.user_id, p) } catch (e) { console.error('resumo do mês', st.user_id, e.message) }
    }
  }

  let sent = 0
  for (const sub of subs) {
    const userSettings = settings.find(s => s.user_id === sub.user_id)
    if (!userSettings) continue
    const payloads = (transactions || []).filter(t => t.user_id === sub.user_id).flatMap(tx => alertsFor(tx, userSettings, todayIso))
    payloads.push(...(budgetPush.get(sub.user_id) || []))
    if (monthPush.has(sub.user_id)) { const { summary, ...p } = monthPush.get(sub.user_id); payloads.push(p) }
    if (backupFailed.has(sub.user_id)) payloads.push({ title: '⚠️ Backup não foi feito', body: 'O backup de hoje no Google Drive falhou. Abra Configurações para ver o motivo.', tag: 'backup-' + todayIso, url: '/' })
    for (const payload of payloads) {
      try {
        await webpush.sendNotification(sub.subscription, JSON.stringify(payload))
        sent++
      } catch (e) {
        console.error('push falhou', e.statusCode, e.body || e.message)
        // Inscrição expirada — remove só a deste aparelho
        if (e.statusCode === 410 || e.statusCode === 404) await supabase.from('push_subscriptions').delete().eq('user_id', sub.user_id).eq('subscription->>endpoint', sub.subscription.endpoint)
      }
    }
  }

  res.json({ sent, backups, monthSummaries: monthPush.size })
}
