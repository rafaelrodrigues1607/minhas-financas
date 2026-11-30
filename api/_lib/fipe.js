// Tabela FIPE pela API pública parallelum (não oficial, gratuita; ~500 consultas/dia sem chave).
// Chave opcional na Vercel: FIPE_TOKEN (aumenta o limite). Só sai daqui o código do modelo e o ano.
const BASE = 'https://parallelum.com.br/fipe/api/v2'
export const FIPE_TYPES = ['cars', 'motorcycles', 'trucks']

async function get(path) {
  const headers = { Accept: 'application/json' }
  if (process.env.FIPE_TOKEN) headers['X-Subscription-Token'] = process.env.FIPE_TOKEN
  const r = await fetch(BASE + path, { headers })
  if (r.status === 429) throw Object.assign(new Error('Limite diário da consulta FIPE atingido. Tente amanhã.'), { status: 429 })
  if (!r.ok) throw Object.assign(new Error(`FIPE respondeu ${r.status}`), { status: r.status })
  return r.json()
}
const seg = v => encodeURIComponent(String(v || ''))
const list = data => (Array.isArray(data) ? data : data?.models || []).map(x => ({ code: String(x.code ?? x.codigo), name: String(x.name ?? x.nome) }))

export const fipeBrands = type => get(`/${seg(type)}/brands`).then(list)
export const fipeModels = (type, brand) => get(`/${seg(type)}/brands/${seg(brand)}/models`).then(list)
export const fipeYears = (type, brand, model) => get(`/${seg(type)}/brands/${seg(brand)}/models/${seg(model)}/years`).then(list)

// "R$ 78.168,00" → 78168
export const parsePrice = p => Number(String(p || '').replace(/[^\d,]/g, '').replace(',', '.')) || 0

// preço do veículo: pelo código FIPE (mais estável) ou pela marca/modelo
export async function fipePrice({ type, brand, model, year, code }) {
  const d = code
    ? await get(`/${seg(type)}/${seg(code)}/years/${seg(year)}`).catch(e => (brand && model ? null : Promise.reject(e)))
    : null
  const r = d || await get(`/${seg(type)}/brands/${seg(brand)}/models/${seg(model)}/years/${seg(year)}`)
  return { value: parsePrice(r.price), ref: String(r.referenceMonth || '').trim(), code: r.codeFipe || code || null,
    label: [r.brand, r.model].filter(Boolean).join(' ') + (r.modelYear ? ` · ${r.modelYear === 32000 ? '0 km' : r.modelYear}${r.fuel ? ' ' + r.fuel : ''}` : '') }
}

// ── Atualização mensal (envio diário das 8h) ───────────────────────
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const norm = s => String(s || '').trim().toLowerCase()
const short = ref => { const m = norm(ref).match(/^(\p{L}{3})\p{L}*\s+de\s+(\d{4})/u); return m ? `${m[1]}/${m[2]}` : ref }
// Veículos ligados à FIPE: enquanto a tabela do mês atual não foi usada, consulta (1 por veículo por dia, até sair a do mês).
// Quando sai uma tabela nova, grava o valor no histórico e devolve a mudança para o aviso.
export async function updateFipeValues(supabase, todayIso) {
  const [y, m] = todayIso.split('-').map(Number)
  const current = `${MESES[m - 1]} de ${y}`
  const { data, error } = await supabase.from('assets').select('id, user_id, name, value, value_date, status, sold_at, fipe_type, fipe_brand, fipe_model, fipe_year, fipe_code, fipe_ref').not('fipe_year', 'is', null)
  if (error) return []   // colunas da FIPE ainda não criadas
  const changes = []
  for (const a of (data || []).filter(a => a.status !== 'sold' && !a.sold_at && norm(a.fipe_ref) !== current)) {
    try {
      const p = await fipePrice({ type: a.fipe_type, brand: a.fipe_brand, model: a.fipe_model, year: a.fipe_year, code: a.fipe_code })
      if (!p.value || !p.ref || norm(p.ref) === norm(a.fipe_ref)) continue   // tabela do mês ainda não saiu
      await supabase.from('asset_values').upsert({ user_id: a.user_id, asset_id: a.id, value_date: todayIso, value: p.value, note: `FIPE ${short(p.ref)}` }, { onConflict: 'asset_id,value_date' })
      const upd = { fipe_ref: p.ref }
      if (!a.value_date || todayIso >= a.value_date) Object.assign(upd, { value: p.value, value_date: todayIso })
      await supabase.from('assets').update(upd).eq('id', a.id)
      changes.push({ user_id: a.user_id, asset: a, old: Number(a.value || 0), value: p.value, ref: p.ref })
    } catch (e) {
      console.error('fipe', a.id, e.message)
      if (e.status === 429) break   // limite do dia: tenta amanhã
    }
  }
  return changes
}
