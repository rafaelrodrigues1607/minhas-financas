// Central de notificações: histórico guardado no banco (tabela notifications), lido/não lido e para onde cada aviso leva.
import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'

const missing = e => !!e && ['42P01', 'PGRST205', 'PGRST204', '42703'].includes(e.code)

export async function loadNotifications(userId, limit = 200) {
  const { data, error } = await supabase.from('notifications').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(limit)
  if (error) return { ready: !missing(error), items: [], error }
  return { ready: true, items: data || [] }
}
const changed = () => window.dispatchEvent(new Event('notif-changed'))
export async function markRead(userId, ids, read = true) {
  if (!ids.length) return
  await supabase.from('notifications').update({ read_at: read ? new Date().toISOString() : null }).eq('user_id', userId).in('id', ids)
  changed()
}
export async function removeNotifications(userId, ids) {
  if (!ids.length) return
  await supabase.from('notifications').delete().eq('user_id', userId).in('id', ids)
  changed()
}
// Toque na notificação do celular: marca como lida e devolve para onde ir ({ tab, params }) ou null
export async function openNotification(userId, id) {
  const { data } = await supabase.from('notifications').select('id, target, read_at').eq('user_id', userId).eq('id', id).maybeSingle()
  if (!data) return null
  if (!data.read_at) await markRead(userId, [id])
  return data.target || { tab: 'notifications', params: {} }
}

// Contador de não lidas (null = central ainda não criada no banco)
export function useUnreadCount(userId) {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!userId) return
    let alive = true
    const load = () => supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', userId).is('read_at', null)
      .then(({ count, error }) => { if (alive) setN(error ? (missing(error) ? null : 0) : count || 0) })
    load()
    window.addEventListener('notif-changed', load)
    const ch = supabase.channel('notif-count-' + userId).on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, load).subscribe()
    const t = setInterval(load, 5 * 60000)
    return () => { alive = false; window.removeEventListener('notif-changed', load); supabase.removeChannel(ch); clearInterval(t) }
  }, [userId])
  return n
}
