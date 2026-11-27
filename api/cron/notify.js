import { createClient } from '@supabase/supabase-js'
import webpush from 'web-push'
import { alertsFor } from '../_lib/alerts.js'

export const config = { runtime: 'nodejs' }

webpush.setVapidDetails(
  'mailto:rafael.rodrigues1607@gmail.com',
  process.env.VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY
)

export default async function handler(req, res) {
  // Vercel cron passes Authorization: Bearer CRON_SECRET
  if (req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized' })
  }

  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)

  // "Hoje" no fuso do Brasil (o cron roda em UTC)
  const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
  const shift = d => { const t = new Date(todayIso + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10) }

  // Usuários com notificações ligadas ('*' para funcionar mesmo antes das colunas novas existirem)
  const { data: settings } = await supabase.from('notification_settings').select('*').eq('enabled', true)
  if (!settings?.length) return res.json({ sent: 0 })
  const userIds = settings.map(s => s.user_id)

  const { data: subs } = await supabase.from('push_subscriptions').select('user_id, subscription').in('user_id', userIds)
  if (!subs?.length) return res.json({ sent: 0 })

  // Despesas pendentes de 5 dias atrás até 7 dias à frente (aviso de fatura pode ser até 7 dias antes)
  const { data: transactions } = await supabase
    .from('transactions')
    .select('id, user_id, description, transaction_date, type, amount_actual, card_id')
    .eq('type', 'expense')
    .eq('status', 'pending')
    .gte('transaction_date', shift(-5))
    .lte('transaction_date', shift(7))
    .in('user_id', userIds)

  let sent = 0
  for (const sub of subs) {
    const userSettings = settings.find(s => s.user_id === sub.user_id)
    if (!userSettings) continue
    const payloads = (transactions || []).filter(t => t.user_id === sub.user_id).flatMap(tx => alertsFor(tx, userSettings, todayIso))
    for (const payload of payloads) {
      try {
        await webpush.sendNotification(sub.subscription, JSON.stringify(payload))
        sent++
      } catch (e) {
        // Inscrição inválida — remove
        if (e.statusCode === 410) await supabase.from('push_subscriptions').delete().eq('user_id', sub.user_id)
      }
    }
  }

  res.json({ sent })
}
