import { createClient } from '@supabase/supabase-js'
import * as Sentry from '@sentry/react'
import { countingFetch, startEgressFlush } from './egress.js'

export const IS_NATIVE = !!(window.Capacitor?.isNativePlatform?.())
export const API_BASE = IS_NATIVE ? 'https://minhas-financas-wine-sigma.vercel.app' : ''

export let supabase = null
let _vapidPublicKey = ''
let _aiMonthlyLimit = 30
// limite de usos da IA por mês (somando faturas, extratos e análise do mês) — AI_MONTHLY_LIMIT na Vercel
export const getAiMonthlyLimit = () => _aiMonthlyLimit

export async function initSupabase() {
  const cfg = await fetch(API_BASE + '/api/config').then(r => {
    if (!r.ok) throw new Error('config failed')
    return r.json()
  })
  // tráfego medido: cada resposta do banco é somada (Configurações → Plano gratuito do Supabase)
  supabase = createClient(cfg.url, cfg.key, { global: { fetch: countingFetch(cfg.url) } })
  startEgressFlush(supabase)
  _vapidPublicKey = cfg.vapidPublicKey || ''
  if (cfg.aiMonthlyLimit > 0) _aiMonthlyLimit = cfg.aiMonthlyLimit
  if (cfg.sentryDsn) {
    Sentry.init({ dsn: cfg.sentryDsn, environment: 'production', tracesSampleRate: 0.1 })
  }

  // Push notifications (native only — Capacitor)
  if (IS_NATIVE && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.PushNotifications) {
    const PN = window.Capacitor.Plugins.PushNotifications
    PN.requestPermissions().then(r => { if (r.receive === 'granted') PN.register() }).catch(() => {})
    PN.addListener('registration', t => { localStorage.setItem('fcm_token', t.value) }).catch(() => {})
    PN.addListener('pushNotificationReceived', n => { console.log('[Push]', n.title) }).catch(() => {})
    PN.addListener('pushNotificationActionPerformed', a => { console.log('[Push action]', a.actionId) }).catch(() => {})
  }
}

// Último erro ao ativar as notificações (para mostrar na tela)
export let lastPushError = ''

// Inscreve este aparelho e SEMPRE envia a inscrição ao servidor (um envio que falhou antes é refeito).
// askPermission=false: não abre o pedido de permissão (uso automático ao abrir o app).
export async function registerPush(vapidPublicKey, { askPermission = true } = {}) {
  lastPushError = ''
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) { lastPushError = 'Este navegador não suporta notificações.'; return false }
  try {
    const reg = await navigator.serviceWorker.ready
    let sub = await reg.pushManager.getSubscription()
    if (sub) {
      // Se a chave VAPID foi trocada, a inscrição antiga não funciona mais: refaz com a nova.
      const oldKey = sub.options?.applicationServerKey
      const newKey = urlBase64ToUint8Array(vapidPublicKey)
      const same = oldKey && oldKey.byteLength === newKey.length && new Uint8Array(oldKey).every((b, i) => b === newKey[i])
      if (!same) { await sub.unsubscribe(); sub = null }
    }
    if (!sub) {
      if (Notification.permission === 'denied') { lastPushError = 'As notificações estão bloqueadas para este site. Libere nas configurações do navegador (ícone de cadeado ao lado do endereço → Notificações → Permitir).'; return false }
      if (Notification.permission !== 'granted') {
        if (!askPermission) return false
        const permission = await Notification.requestPermission()
        if (permission !== 'granted') { lastPushError = 'Permissão de notificação não concedida.'; return false }
      }
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) })
    }

    const { data: { session } } = await supabase.auth.getSession()
    const res = await fetch(API_BASE + '/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session?.access_token}` },
      body: JSON.stringify({ subscription: sub })
    })
    if (!res.ok) {
      let msg = ''
      try { msg = (await res.json()).error } catch {}
      lastPushError = `O servidor não registrou este aparelho (${res.status}${msg ? ': ' + msg : ''}).`
      return false
    }
    return true
  } catch (e) {
    lastPushError = `Falha ao ativar: ${e?.message || e}`
    return false
  }
}

// Pede ao servidor uma notificação de teste para os aparelhos registrados
// sample: { kind, title, body } para testar um tipo de aviso com o texto em edição
export async function sendTestPush(sample = null) {
  const { data: { session } } = await supabase.auth.getSession()
  const res = await fetch(API_BASE + '/api/push/test', { method: 'POST', headers: { Authorization: `Bearer ${session?.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(sample || {}) })
  try { return await res.json() } catch { return { ok: false, steps: [`Erro ${res.status} ao chamar o teste.`] } }
}

export function getVapidPublicKey() {
  return _vapidPublicKey
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = atob(base64)
  return Uint8Array.from([...rawData].map(c => c.charCodeAt(0)))
}
