// Pendências no app: busca, calcula (pendingCore.js) e dispensa
import { supabase } from './supabase.js'
import { loadPendingData } from './pendingLoad.js'
import { computePending } from './pendingCore.js'

export const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

export async function loadPending(userId) {
  const today = todayLocal()
  const [{ data: st }, data] = await Promise.all([
    supabase.from('notification_settings').select('*').eq('user_id', userId).maybeSingle(),
    loadPendingData(supabase, userId, today),
  ])
  return { prefs: st?.pending_prefs || null, list: computePending(data, st?.pending_prefs, today), dismissReady: !data.dismissMissing }
}
// "Dispensar": some da lista e do resumo diário (tabela pending_dismissals)
export async function dismissPending(userId, key) {
  const { error } = await supabase.from('pending_dismissals').upsert({ user_id: userId, key }, { onConflict: 'user_id,key' })
  if (error) throw new Error(/pending_dismissals/.test(error.message) ? 'Para dispensar, rode o script supabase/2026-12-pendencias.sql no Supabase.' : error.message)
}
