import { createClient } from '@supabase/supabase-js'
import webpush from 'web-push'
import { KIND_BY_ID, renderNotice } from '../../src/lib/notifCatalog.js'
import { realNotice } from '../_lib/realTest.js'

export const config = { runtime: 'nodejs' }

// Envia uma notificação de teste para os aparelhos do usuário e devolve um diagnóstico
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'POST') return res.status(405).end()

  const steps = []
  const token = (req.headers.authorization || '').replace('Bearer ', '')
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
  const { data: { user } } = await supabase.auth.getUser(token)
  if (!user) return res.status(401).json({ ok: false, steps: ['Sessão expirada. Faça login novamente.'] })

  const pub = (process.env.VAPID_PUBLIC_KEY || '').trim()
  const priv = (process.env.VAPID_PRIVATE_KEY || '').trim()
  if (!pub || !priv) return res.json({ ok: false, steps: ['As chaves de notificação (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY) não estão configuradas na Vercel.'] })
  try { webpush.setVapidDetails('mailto:noreply@financaspro.app', pub, priv) }
  catch (e) { return res.json({ ok: false, steps: [`As chaves de notificação na Vercel são inválidas: ${e.message}`] }) }
  steps.push('Chaves de notificação configuradas.')

  const { data: subs, error } = await supabase.from('push_subscriptions').select('subscription').eq('user_id', user.id)
  if (error) return res.json({ ok: false, steps: [...steps, `Erro ao ler os aparelhos registrados: ${error.message}`] })
  if (!subs?.length) return res.json({ ok: false, steps: [...steps, 'Nenhum aparelho registrado no servidor. Toque em "Ativar notificações neste dispositivo".'] })
  steps.push(`${subs.length} ${subs.length === 1 ? 'aparelho registrado' : 'aparelhos registrados'}.`)

  // teste de um tipo de aviso: usa o texto que está sendo editado (ou o salvo) com os DADOS REAIS do caso mais próximo
  // (sem dado real para esse tipo, usa o exemplo); guarda na central e o toque leva ao lugar do aviso
  const b = req.body || {}
  let msg = { title: '🔔 Teste do FinançasPro', body: 'As notificações estão funcionando neste aparelho.', tag: 'test', url: '/' }
  if (b.kind && KIND_BY_ID[b.kind]) {
    const { data: pref } = await supabase.from('notification_settings').select('templates').eq('user_id', user.id).maybeSingle()
    const tpl = { ...(pref?.templates || {}), ...(b.title != null || b.body != null ? { [b.kind]: { title: b.title, body: b.body } } : {}) }
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
    let real = null
    try { real = await realNotice(supabase, user.id, b.kind, today) } catch (e) { steps.push(`Não consegui montar com os dados reais (${e.message}); usei o exemplo.`) }
    if (real) steps.push(`Com os seus dados reais: ${real.note}.`)
    else if (!steps.some(x => x.startsWith('Não consegui montar'))) steps.push('Ainda não há nenhum caso real para este aviso; usei o exemplo.')
    const r = renderNotice(b.kind, real?.vars || KIND_BY_ID[b.kind].sample, tpl)
    const tag = `test-${b.kind}-${Date.now()}`
    const { data: row } = await supabase.from('notifications').insert({ user_id: user.id, kind: b.kind, tag, title: r.title, body: r.body, target: real?.target || { tab: 'notifications', params: {} } }).select('id').maybeSingle()
    msg = { title: r.title, body: r.body, tag, url: row?.id ? `/?n=${row.id}` : '/', id: row?.id || null }
  }

  // logo personalizada (Configurações → Aparência) como ícone grande, igual ao envio diário
  const { data: logoRow } = await supabase.from('user_profiles').select('id').eq('id', user.id).not('app_logo', 'is', null).maybeSingle()
  const icon = logoRow ? `/api/manifest?u=${user.id}&icon=1` : '/icons/icon-192.png'
  let delivered = 0
  for (const [i, s] of subs.entries()) {
    const host = (() => { try { return new URL(s.subscription.endpoint).host } catch { return '?' } })()
    try {
      await webpush.sendNotification(s.subscription, JSON.stringify({ icon, ...msg }))
      delivered++
      steps.push(`Aparelho ${i + 1} (${host}): enviado.`)
    } catch (e) {
      if (e.statusCode === 410 || e.statusCode === 404) {
        await supabase.from('push_subscriptions').delete().eq('user_id', user.id).eq('subscription->>endpoint', s.subscription.endpoint)
        steps.push(`Aparelho ${i + 1} (${host}): inscrição expirada, removida. Ative de novo neste aparelho.`)
      } else if (e.statusCode === 403 || e.statusCode === 401) {
        steps.push(`Aparelho ${i + 1} (${host}): recusado (${e.statusCode}). A inscrição foi feita com outra chave; ative de novo neste aparelho.`)
      } else {
        steps.push(`Aparelho ${i + 1} (${host}): erro ${e.statusCode || ''} ${e.body || e.message}`.trim())
      }
    }
  }
  const { data: pref } = await supabase.from('notification_settings').select('enabled').eq('user_id', user.id).maybeSingle()
  if (pref && pref.enabled === false) steps.push('Atenção: as notificações estão desligadas nas suas preferências; os avisos diários não serão enviados.')
  res.json({ ok: delivered > 0, delivered, steps })
}
