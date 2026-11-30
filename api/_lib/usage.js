// Tráfego do banco gerado pelas rotinas do servidor (envio diário, backup): soma o tamanho das respostas
export function countingFetch(baseUrl, counter) {
  return async (input, init) => {
    const res = await fetch(input, init)
    try {
      const url = typeof input === 'string' ? input : input?.url || ''
      if (url.startsWith(baseUrl)) {
        const len = Number(res.headers.get('content-length'))
        if (len > 0) counter.bytes += len
        else counter.wait.push(res.clone().arrayBuffer().then(b => { counter.bytes += b.byteLength }).catch(() => {}))
      }
    } catch {}
    return res
  }
}
// grava a execução do envio diário e o tráfego medido (ignora se o SQL de uso ainda não foi rodado)
export async function recordRun(supabase, counter, info) {
  await Promise.all(counter.wait)
  await supabase.from('app_status').upsert({ key: 'cron', at: new Date().toISOString(), info }).then(() => {}, () => {})
  if (counter.bytes > 0) await supabase.rpc('app_add_egress', { bytes: Math.round(counter.bytes) }).then(() => {}, () => {})
}
