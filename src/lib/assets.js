// Patrimônio → Bens: imóvel, veículo… com valor estimado, financiamento e custos que se repetem.
// Custos: ligados a um lançamento recorrente (condomínio, garagem), anuais (IPVA, IPTU, seguro) ou mensais informados.
import { supabase } from './supabase.js'
import { coversMonth, occurrenceDate } from './recurringCore.js'

export const ASSET_KINDS = {
  imovel: { label: 'Imóvel', icon: '🏠', costs: ['Condomínio', 'IPTU', 'Seguro residencial'] },
  veiculo: { label: 'Veículo', icon: '🚗', costs: ['IPVA', 'Seguro', 'Licenciamento'] },
  terreno: { label: 'Terreno', icon: '🌳', costs: ['IPTU'] },
  outro: { label: 'Outro', icon: '📦', costs: [] },
}
export const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const missing = e => !!e && ['42P01', 'PGRST205', 'PGRST204', '42703'].includes(e.code)
const r2 = v => Math.round(Number(v || 0) * 100) / 100
const ymi = (y, m) => y * 12 + m
const fromI = i => ({ y: Math.floor((i - 1) / 12), m: ((i - 1) % 12) + 1 })
const nowI = () => { const d = new Date(); return ymi(d.getFullYear(), d.getMonth() + 1) }
const pad = n => String(n).padStart(2, '0')

export async function loadAssets(userId) {
  const [a, c, r] = await Promise.all([
    supabase.from('assets').select('*').eq('user_id', userId).order('created_at'),
    supabase.from('asset_costs').select('*').eq('user_id', userId).order('sort_order'),
    supabase.from('recurring_rules').select('*').eq('user_id', userId),
  ])
  if (a.error) return { ready: !missing(a.error), assets: [], rules: [], error: a.error }
  const costs = c.data || []
  return { ready: true, rules: (r.data || []).filter(x => x.active !== false), assets: (a.data || []).map(x => ({ ...x, costs: costs.filter(k => String(k.asset_id) === String(x.id)) })) }
}

// ── cálculos (puros) ───────────────────────────────────────────────
// valor de um lançamento recorrente nos próximos 12 meses
export function ruleNext12(rule, from = nowI()) {
  let t = 0
  for (let i = from; i < from + 12; i++) { const { y, m } = fromI(i); if (coversMonth(rule, y, m)) t += Number(rule.amount || 0) }
  return r2(t)
}
// próxima data de um lançamento recorrente a partir de hoje (datas que já passaram no mês não contam)
export function ruleNextDate(rule, from = nowI()) {
  const today = new Date().toISOString().slice(0, 10)
  for (let i = from; i < from + 24; i++) {
    const { y, m } = fromI(i)
    if (!coversMonth(rule, y, m)) continue
    const d = occurrenceDate(rule, y, m) || `${y}-${pad(m)}-01`
    if (d >= today) return d
  }
  return null
}
// custo por ano de um item
export function costAnnual(cost, rules) {
  if (cost.mode === 'rule') { const r = rules.find(x => String(x.id) === String(cost.recurring_rule_id)); return r ? ruleNext12(r) : 0 }
  if (cost.mode === 'monthly') return r2(Number(cost.amount || 0) * 12)
  return r2(cost.amount)
}
// próximo pagamento de um custo: { date: 'AAAA-MM-DD', amount }
export function costNextDue(cost, rules, today = new Date()) {
  if (cost.mode === 'rule') {
    const r = rules.find(x => String(x.id) === String(cost.recurring_rule_id)); if (!r) return null
    const d = ruleNextDate(r); return d ? { date: d, amount: Number(r.amount || 0) } : null
  }
  if (cost.mode === 'monthly') {
    const day = Math.min(cost.due_day || 10, 28); const y = today.getFullYear(), m = today.getMonth() + 1
    const pastDay = today.getDate() > day
    const i = ymi(y, m) + (pastDay ? 1 : 0), { y: yy, m: mm } = fromI(i)
    return { date: `${yy}-${pad(mm)}-${pad(day)}`, amount: Number(cost.amount || 0) }
  }
  if (!cost.due_month) return null
  // anual em N vezes a partir do mês (ex.: IPTU 10x de fevereiro a novembro)
  const n = Math.max(1, cost.installments || 1), day = Math.min(cost.due_day || 10, 28)
  const ti = ymi(today.getFullYear(), today.getMonth() + 1), td = today.getDate()
  for (const y of [today.getFullYear(), today.getFullYear() + 1]) {
    for (let k = 0; k < n; k++) {
      const i = ymi(y, cost.due_month) + k
      if (i > ti || (i === ti && day >= td)) { const { y: yy, m: mm } = fromI(i); return { date: `${yy}-${pad(mm)}-${pad(day)}`, amount: r2(Number(cost.amount || 0) / n), part: n > 1 ? `${k + 1}/${n}` : null } }
    }
  }
  return null
}
// financiamento pelo lançamento parcelado: parcela atual, quantas faltam e o valor das que faltam
export function loanInfo(asset, rules) {
  const r = asset.loan_rule_id ? rules.find(x => String(x.id) === String(asset.loan_rule_id)) : null
  if (!r) return asset.loan_balance != null ? { balance: r2(asset.loan_balance), manual: true } : null
  const amt = Number(r.amount || 0), cur = nowI(), start = ymi(r.start_year, r.start_month)
  if (r.mode === 'count' && r.total_count) {
    const k = Math.min(Math.max(cur - start + 1, 0), r.total_count), left = r.total_count - k
    return { rule: r, current: k, total: r.total_count, left, amount: amt, remaining: r2(left * amt), balance: asset.loan_balance != null ? r2(asset.loan_balance) : r2(left * amt), manual: asset.loan_balance != null }
  }
  let left = 0
  if (r.end_date) { const e = ymi(+r.end_date.slice(0, 4), +r.end_date.slice(5, 7)); left = Math.max(0, e - cur) }
  return { rule: r, current: null, total: null, left, amount: amt, remaining: r2(left * amt), balance: asset.loan_balance != null ? r2(asset.loan_balance) : r2(left * amt), manual: asset.loan_balance != null }
}

// ── gravação ───────────────────────────────────────────────────────
export async function saveAsset(userId, asset, costs) {
  const row = { name: asset.name.trim(), kind: asset.kind, value: r2(asset.value), value_date: asset.value_date || new Date().toISOString().slice(0, 10),
    loan_rule_id: asset.loan_rule_id || null, loan_balance: asset.loan_balance === '' || asset.loan_balance == null ? null : r2(asset.loan_balance), notes: asset.notes || null }
  let id = asset.id
  if (id) { const { error } = await supabase.from('assets').update(row).eq('id', id).eq('user_id', userId); if (error) throw error }
  else { const { data, error } = await supabase.from('assets').insert({ user_id: userId, ...row, status: 'active' }).select('id').single(); if (error) throw error; id = data.id }
  const clean = costs.filter(c => String(c.name || '').trim() && (c.mode !== 'rule' || c.recurring_rule_id)).map((c, n) => ({
    id: c.id || null, user_id: userId, asset_id: id, name: c.name.trim(), mode: c.mode, recurring_rule_id: c.mode === 'rule' ? c.recurring_rule_id : null,
    amount: c.mode === 'rule' ? 0 : r2(String(c.amount).replace(',', '.')), due_month: c.mode === 'annual' ? (+c.due_month || null) : null,
    due_day: +c.due_day || null, installments: c.mode === 'annual' ? Math.max(1, +c.installments || 1) : 1, sort_order: n,
  }))
  const { data: prev } = await supabase.from('asset_costs').select('id').eq('asset_id', id).eq('user_id', userId)
  const keep = new Set(clean.filter(c => c.id).map(c => String(c.id)))
  const gone = (prev || []).map(c => c.id).filter(x => !keep.has(String(x)))
  if (gone.length) await supabase.from('asset_costs').delete().in('id', gone).eq('user_id', userId)
  for (const c of clean.filter(c => c.id)) { const { id: cid, ...rest } = c; const { error } = await supabase.from('asset_costs').update(rest).eq('id', cid).eq('user_id', userId); if (error) throw error }
  const fresh = clean.filter(c => !c.id).map(({ id: _, ...rest }) => rest)
  if (fresh.length) { const { error } = await supabase.from('asset_costs').insert(fresh); if (error) throw error }
  return id
}
export async function deleteAsset(userId, id) {
  await supabase.from('asset_costs').delete().eq('asset_id', id).eq('user_id', userId)
  await supabase.from('assets').delete().eq('id', id).eq('user_id', userId)
}
