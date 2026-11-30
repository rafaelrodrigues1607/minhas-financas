// Tráfego do Supabase medido pelo app: soma o tamanho de cada resposta do banco e envia o total de tempos em tempos
// (função app_add_egress, supabase/2026-12-uso-supabase.sql). É uma estimativa: não conta o painel da Supabase nem o tempo real.
const KEY = 'egress-pending'
let pending = 0
try { pending = Number(localStorage.getItem(KEY)) || 0 } catch {}
const save = () => { try { localStorage.setItem(KEY, String(pending)) } catch {} }
let client = null, timer = null, missing = false

export function countingFetch(baseUrl) {
  return async (input, init) => {
    const res = await fetch(input, init)
    try {
      const url = typeof input === 'string' ? input : input?.url || ''
      if (url.startsWith(baseUrl) && !url.includes('/rpc/app_add_egress') && !url.includes('/rpc/app_usage')) {
        const len = Number(res.headers.get('content-length'))
        if (len > 0) { pending += len; save() }
        else res.clone().blob().then(b => { pending += b.size; save() }).catch(() => {})
      }
    } catch {}
    return res
  }
}
async function flush() {
  if (!client || missing || pending < 1) return
  const bytes = Math.round(pending)
  pending = 0; save()
  const { error } = await client.rpc('app_add_egress', { bytes })
  if (error) { pending += bytes; save(); if (/app_add_egress|PGRST202|42883/.test(error.message + (error.code || ''))) missing = true }
}
export function startEgressFlush(sb) {
  client = sb
  if (timer) return
  timer = setInterval(flush, 2 * 60 * 1000)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush() })
  setTimeout(flush, 15000)
}
