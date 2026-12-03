import { createClient } from '@supabase/supabase-js'
import webpush from 'web-push'
import { alertsFor } from '../_lib/alerts.js'
import { runBackup } from '../_lib/backup.js'
import { budgetAlertsFor } from '../_lib/budgetAlerts.js'
import { isLastDayOfMonth, monthSummaryFor } from '../_lib/monthSummary.js'
import { renderNotice, NOTIF_DEFAULTS } from '../../src/lib/notifCatalog.js'
import { costNextDue, cardInstDate, nextDueLabel } from '../../src/lib/assetsCore.js'
import { daysFromDue } from '../_lib/alerts.js'
import { updateFipeValues } from '../_lib/fipe.js'
import { countingFetch, recordRun } from '../_lib/usage.js'
import { projectPlanAlerts, backupStaleAlert } from '../_lib/planAlerts.js'
import { loadPendingData } from '../../src/lib/pendingLoad.js'
import { computePending, pendingSummary } from '../../src/lib/pendingCore.js'

export const config = { runtime: 'nodejs', maxDuration: 60 }

// Envio diário (8h): monta os avisos de cada usuário, aplica os textos dele, guarda na central de notificações
// e manda o push só do que é novo (o mesmo aviso nunca chega duas vezes).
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
  const t0 = Date.now()   // duração da execução (Configurações → Planos gratuitos)
  // tráfego do banco medido durante a execução (Configurações → Plano gratuito do Supabase)
  const usage = { bytes: 0, wait: [] }
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { global: { fetch: countingFetch(process.env.SUPABASE_URL, usage) } })
  // marca o início: se a execução passar do tempo e for cortada, Configurações → Planos mostra que não terminou
  try {
    const { data: prevRun } = await supabase.from('app_status').select('at, info').eq('key', 'cron').maybeSingle()
    await supabase.from('app_status').upsert({ key: 'cron', at: prevRun?.at || new Date().toISOString(), info: { ...(prevRun?.info || {}), running_since: new Date().toISOString() } })
  } catch {}
  const push = { ok: 0, fail: 0, codes: {} }

  // "Hoje" no fuso do Brasil (o cron roda em UTC)
  const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
  const shift = d => { const t = new Date(todayIso + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10) }
  const [ty, tm] = todayIso.split('-').map(Number)

  // Backup diário no Google Drive de quem conectou (falha vira aviso)
  const backupFailed = new Set()
  const { data: tokens } = await supabase.from('backup_tokens').select('user_id')
  let backups = 0
  for (const t of tokens || []) {
    try { await runBackup(supabase, t.user_id); backups++ } catch (e) { console.error('backup falhou', t.user_id, e.message); backupFailed.add(t.user_id) }
  }

  // Veículos na tabela FIPE: valor do mês (vale para todos, com ou sem aviso)
  let fipeChanges = []
  try { fipeChanges = await updateFipeValues(supabase, todayIso) } catch (e) { console.error('fipe', e.message) }

  // Usuários: quem tem perfil ou aparelho registrado (a central guarda os avisos mesmo sem push)
  const [{ data: subs }, { data: profiles }] = await Promise.all([
    supabase.from('push_subscriptions').select('user_id, subscription'),
    supabase.from('user_profiles').select('id'),
  ])
  const userIds = [...new Set([...(subs || []).map(s => s.user_id), ...(profiles || []).map(p => p.id)])]
  // logo personalizada (Configurações → Aparência): vira o ícone grande da notificação, como no app instalado
  const { data: withLogo } = await supabase.from('user_profiles').select('id').not('app_logo', 'is', null)   // só os ids (sem baixar a imagem)
  const customLogo = new Set((withLogo || []).map(p => p.id))
  if (!userIds.length) { await recordRun(supabase, usage, { sent: 0, backups, ms: Date.now() - t0 }); return res.json({ fipe: fipeChanges.length, sent: 0, backups, reason: 'nenhum usuário' }) }
  // planos gratuitos: situação do projeto (antes de gravar esta execução, para usar a duração da anterior)
  let planNotices = [], backupRows = []
  try {
    const { data: prev } = await supabase.from('app_status').select('info').eq('key', 'cron').maybeSingle()
    planNotices = await projectPlanAlerts(supabase, todayIso, prev?.info)
    backupRows = (await supabase.from('backup_settings').select('user_id, last_backup_at').in('user_id', userIds)).data || []
  } catch (e) { console.error('planos', e.message) }
  const { data: saved } = await supabase.from('notification_settings').select('*').in('user_id', userIds)
  const settings = userIds.map(id => ({ ...NOTIF_DEFAULTS, ...((saved || []).find(s => s.user_id === id) || {}), user_id: id })).filter(s => s.enabled !== false)

  // Despesas pendentes de 15 dias atrás até 7 dias à frente
  const [{ data: transactions }, { data: cards }, { data: realItems }] = await Promise.all([
    supabase.from('transactions').select('id, user_id, description, transaction_date, type, amount_actual, card_id')
      .eq('type', 'expense').eq('status', 'pending').gte('transaction_date', shift(-15)).lte('transaction_date', shift(7)).in('user_id', userIds),
    supabase.from('credit_cards').select('id, user_id, name').in('user_id', userIds),
    supabase.from('card_invoice_items').select('user_id, card_id, due_year, due_month').eq('projected', false).gte('due_year', ty - 1).in('user_id', userIds),
  ])
  // Bens: custos por ano e por mês (IPVA, IPTU, seguro…) — os ligados a recorrentes já avisam como despesa
  const [{ data: assets }, { data: assetCosts }] = await Promise.all([
    supabase.from('assets').select('id, user_id, name, status').in('user_id', userIds),
    supabase.from('asset_costs').select('*').in('user_id', userIds).in('mode', ['annual', 'monthly', 'tx']),
  ])
  // custos pelos lançamentos marcados: datas e valores das transações e compras ligadas
  const [{ data: costTx }, { data: costCard }] = await Promise.all([
    supabase.from('transactions').select('*').in('user_id', userIds).not('asset_cost_id', 'is', null),
    supabase.from('card_invoice_items').select('asset_cost_id, purchase_date, amount, card_id, due_year, due_month').in('user_id', userIds).not('asset_cost_id', 'is', null),
  ])
  const costLinks = {}
  // sem vencimento: data do pagamento; sem as duas: o mês da transação
  const pids = [...new Set((costTx || []).filter(t => !t.transaction_date).map(t => t.period_id))]
  const { data: pers } = pids.length ? await supabase.from('monthly_periods').select('id, year, month').in('id', pids) : { data: [] }
  const perDate = new Map((pers || []).map(p => [String(p.id), `${p.year}-${String(p.month).padStart(2, '0')}-01`]))
  for (const t of costTx || []) (costLinks[t.asset_cost_id] ||= []).push({ date: t.transaction_date || perDate.get(String(t.period_id)) || t.paid_at || null, noDay: !t.transaction_date, status: t.status, amount: Number(t.amount_actual || 0) })
  // parcelas do cartão: cada uma no vencimento da fatura em que cai
  const { data: dueCards } = await supabase.from('credit_cards').select('id, due_day').in('user_id', userIds)
  const dueDay = new Map((dueCards || []).map(c => [String(c.id), c.due_day]))
  for (const it of costCard || []) (costLinks[it.asset_cost_id] ||= []).push({ date: cardInstDate(it, dueDay.get(String(it.card_id))), amount: Number(it.amount || 0) })
  const todayDate = new Date(todayIso + 'T12:00:00')
  const imported = new Set((realItems || []).map(i => `${i.card_id}@${i.due_year}-${i.due_month}`))
  const cardName = id => (cards || []).find(c => String(c.id) === String(id))?.name || null
  const lastDay = isLastDayOfMonth(todayIso) || req.query.force_summary === '1'

  let sent = 0, stored = 0
  for (const st of settings) {
    const notices = (transactions || []).filter(t => t.user_id === st.user_id)
      .flatMap(tx => alertsFor(tx, st, todayIso, { imported, cardName: tx.card_id ? cardName(tx.card_id) : null }))
    if (st.alert_assets !== false) {
      const days = Number(st.asset_days) || 7
      const brl = v => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0)
      for (const c of (assetCosts || []).filter(c => c.user_id === st.user_id)) {
        const a = (assets || []).find(x => String(x.id) === String(c.asset_id))
        if (!a || a.status === 'sold') continue
        const nd = costNextDue(c, [], todayDate, costLinks[c.id] || [])
        if (!nd) continue
        // já lançado em Transações: o aviso de vencimento da despesa cobre; aqui só a previsão pelo ano passado
        if (c.mode === 'tx' && !nd.estimated) continue
        const d = -daysFromDue(todayIso, nd.date)
        if (d !== days && d !== 0) continue
        notices.push({ kind: 'asset_cost', tag: `asset-${c.id}-${nd.date}-${d === 0 ? 'today' : 'before'}`, target: { tab: 'investments', params: { tab: 'bens', assetId: a.id } },
          vars: { custo: c.name, bem: a.name, valor: brl(nd.amount), vencimento: nextDueLabel(nd), quando: nd.noDay ? (d === 0 ? 'neste mês' : `em ${nextDueLabel(nd)}`) : d === 0 ? 'hoje' : d === 1 ? 'amanhã' : `em ${d} dias`, parcela: nd.part ? `(${nd.part})` : nd.estimated ? '(previsto pelo ano passado)' : '' } })
      }
    }
    // variação do valor FIPE (desligado por padrão)
    if (st.alert_fipe === true) {
      const brl = v => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0)
      for (const c of fipeChanges.filter(c => c.user_id === st.user_id && c.old > 0)) {
        const diff = c.value - c.old, pct = diff / c.old * 100
        notices.push({ kind: 'fipe', tag: `fipe-${c.asset.id}-${c.ref}`, target: { tab: 'investments', params: { tab: 'bens', assetId: c.asset.id } },
          vars: { bem: c.asset.name, valor: brl(c.value), anterior: brl(c.old), variacao: `${diff >= 0 ? 'subiu' : 'caiu'} ${Math.abs(pct).toFixed(1).replace('.', ',')}% (${diff >= 0 ? '+' : '−'}${brl(Math.abs(diff))})`, mes: c.ref } })
      }
    }
    if (st.alert_budget !== false) {
      try { notices.push(...await budgetAlertsFor(supabase, st.user_id, todayIso, st.budget_warn_pct)) } catch (e) { console.error('orçamento', st.user_id, e.message) }
    }
    if (lastDay && st.alert_month_summary !== false) {
      try { const p = await monthSummaryFor(supabase, st.user_id, todayIso); if (p) notices.push(p) } catch (e) { console.error('resumo do mês', st.user_id, e.message) }
    }
    // pendências: um resumo por dia, só quando há alguma (toque abre Notificações → Pendências)
    if (st.alert_pending !== false) {
      try {
        const list = computePending(await loadPendingData(supabase, st.user_id, todayIso), st.pending_prefs, todayIso)
        if (list.length) notices.push({ kind: 'pending', tag: `pending-${todayIso}`, target: { tab: 'notifications', params: { tab: 'pendencias' } },
          vars: { total: `${list.length} ${list.length === 1 ? 'pendência' : 'pendências'}`, resumo: pendingSummary(list), primeira: list[0].title } })
      } catch (e) { console.error('pendências', st.user_id, e.message) }
    }
    if (st.alert_plan !== false) {
      notices.push(...planNotices)
      const stale = backupStaleAlert(backupRows.find(b => b.user_id === st.user_id), todayIso)
      if (stale && !backupFailed.has(st.user_id)) notices.push(stale)
    }
    if (backupFailed.has(st.user_id) && st.alert_backup !== false) {
      notices.push({ kind: 'backup', tag: 'backup-' + todayIso, target: { tab: 'settings', params: { section: 'dados' } }, vars: { data: `${todayIso.slice(8, 10)}/${todayIso.slice(5, 7)}` } })
    }
    if (!notices.length) continue

    const rows = notices.map(n => ({ user_id: st.user_id, kind: n.kind, tag: n.tag, target: n.target || null, ...renderNotice(n.kind, n.vars, st.templates) }))
    // guarda na central; só os que ainda não existiam voltam (os outros já foram avisados antes)
    let fresh
    const ins = await supabase.from('notifications').upsert(rows, { onConflict: 'user_id,tag', ignoreDuplicates: true }).select('id, tag, title, body')
    if (ins.error) {
      // central ainda não criada no banco: manda como antes, evitando repetir os avisos de orçamento
      console.error('central de notificações', ins.error.message)
      fresh = []
      for (const r of rows) {
        if (r.kind === 'budget') {
          const [, id, level, y, m] = r.tag.split('-')
          const { error: dup } = await supabase.from('budget_alerts_sent').insert({ user_id: st.user_id, category_id: id, year: +y, month: +m, level: +level })
          if (dup) continue
        }
        fresh.push(r)
      }
    } else { fresh = ins.data || []; stored += fresh.length }

    const mySubs = (subs || []).filter(s => s.user_id === st.user_id)
    // todos os avisos e aparelhos ao mesmo tempo (um por um podia passar do tempo da função e os últimos não saíam);
    // prioridade alta: o Android entrega na hora mesmo com o celular em repouso; vale por 1 dia se o aparelho estiver desligado
    await Promise.all(fresh.flatMap(n => {
      const payload = JSON.stringify({ title: n.title, body: n.body, tag: n.tag, url: n.id ? `/?n=${n.id}` : '/', id: n.id || null, ...(customLogo.has(st.user_id) ? { icon: `/api/manifest?u=${st.user_id}&icon=1` } : {}) })
      return mySubs.map(async sub => {
        try { await webpush.sendNotification(sub.subscription, payload, { TTL: 86400, urgency: 'high', timeout: 10000 }); sent++; push.ok++ }
        catch (e) {
          push.fail++; const c = String(e.statusCode || 'rede'); push.codes[c] = (push.codes[c] || 0) + 1
          console.error('push falhou', e.statusCode, e.body || e.message)
          // Inscrição expirada — remove só a deste aparelho
          if (e.statusCode === 410 || e.statusCode === 404) await supabase.from('push_subscriptions').delete().eq('user_id', sub.user_id).eq('subscription->>endpoint', sub.subscription.endpoint)
        }
      })
    }))
  }

  await recordRun(supabase, usage, { sent, stored, backups, fipe: fipeChanges.length, ms: Date.now() - t0, push, devices: (subs || []).length })
  res.json({ sent, stored, backups, egress: Math.round(usage.bytes) })
}
