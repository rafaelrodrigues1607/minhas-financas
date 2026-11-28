// Lançamentos recorrentes e parcelados: regras em recurring_rules; cada mês recebe seu lançamento ao ser aberto.
import { supabase } from './supabase.js'

const idx = (y, m) => y * 12 + m
const key = (y, m) => `${y}-${String(m).padStart(2, '0')}`
const lastDay = (y, m) => new Date(y, m, 0).getDate()
export const occurrenceDate = (rule, y, m) => rule.day ? `${key(y, m)}-${String(Math.min(rule.day, lastDay(y, m))).padStart(2, '0')}` : null

// A regra gera lançamento neste mês?
export function coversMonth(rule, y, m) {
  if (rule.active === false) return false
  const i = idx(y, m), start = idx(rule.start_year, rule.start_month)
  if (i < start) return false
  if ((rule.skips || []).includes(key(y, m))) return false
  if (rule.mode === 'count' && i >= start + (rule.total_count || 0)) return false
  if (rule.end_date) {   // data final (modo "até" ou repetição encerrada antes do fim)
    const occ = occurrenceDate(rule, y, m) || `${key(y, m)}-01`
    if (occ > rule.end_date) return false
  }
  return true
}
export const indexFor = (rule, y, m) => idx(y, m) - idx(rule.start_year, rule.start_month) + 1

// Texto curto da repetição: "Todo mês", "24 vezes (até 10/2028)", "Até 15/06/2027"
export function describeRule(rule) {
  if (rule.mode === 'count') {
    if (rule.end_date) return `${rule.total_count} vezes · encerrado em ${rule.end_date.slice(5, 7)}/${rule.end_date.slice(0, 4)}`
    const endI = idx(rule.start_year, rule.start_month) + rule.total_count - 1
    const ey = Math.floor((endI - 1) / 12), em = ((endI - 1) % 12) + 1
    return `${rule.total_count} vezes (até ${String(em).padStart(2, '0')}/${ey})`
  }
  if (rule.mode === 'until' && rule.end_date) return `Até ${rule.end_date.slice(8, 10)}/${rule.end_date.slice(5, 7)}/${rule.end_date.slice(0, 4)}`
  return 'Todo mês, sem data para acabar'
}

export async function loadRules(userId) {
  const { data, error } = await supabase.from('recurring_rules').select('*').eq('user_id', userId)
  if (error) return { rules: [], ready: false }
  return { rules: data || [], ready: true }
}

const fromRule = (rule, y, m) => ({
  description: rule.description, amount_actual: rule.amount, type: rule.type, category_id: rule.category_id || null,
  payment_method: rule.payment_method, empregador: rule.empregador || null, transaction_date: occurrenceDate(rule, y, m),
})

// Cria os lançamentos das regras que cobrem o mês e ainda não existem nele. Devolve true se criou algum.
const ensuring = new Set()
export async function ensureRecurring({ userId, rules, year, month, periodId, txs, getPeriod }) {
  const k = `${userId}:${key(year, month)}`
  if (!rules.length || ensuring.has(k)) return false
  ensuring.add(k)
  try {
    const missing = rules.filter(r => coversMonth(r, year, month) && !txs.some(t => String(t.recurring_id) === String(r.id)))
    if (!missing.length) return false
    const pid = periodId || await getPeriod()
    if (!pid) return false
    await supabase.from('transactions').insert(missing.map(r => ({
      user_id: userId, period_id: pid, status: 'pending', ...fromRule(r, year, month),
      recurring_id: r.id, recurrence_index: indexFor(r, year, month),
    })))
    return true
  } finally { ensuring.delete(k) }
}

// repeat: { mode: 'forever' | 'count' | 'until', count, until }
const repeatFields = repeat => ({
  mode: repeat.mode,
  total_count: repeat.mode === 'count' ? Math.max(2, parseInt(repeat.count, 10) || 2) : null,
  end_date: repeat.mode === 'until' ? repeat.until || null : null,
})

// Transforma um lançamento em recorrente a partir do mês em que ele está
export async function createRuleFromTx(userId, tx, repeat, year, month) {
  const { data: rule, error } = await supabase.from('recurring_rules').insert({
    user_id: userId, description: tx.description, type: tx.type, amount: Number(tx.amount_actual) || 0,
    category_id: tx.category_id || null, payment_method: tx.payment_method, empregador: tx.empregador || null,
    day: tx.transaction_date ? Number(tx.transaction_date.slice(8, 10)) : null,
    start_year: year, start_month: month, ...repeatFields(repeat),
  }).select().single()
  if (error) throw error
  await supabase.from('transactions').update({ recurring_id: rule.id, recurrence_index: 1 }).eq('id', tx.id)
  return rule
}

// Lançamentos já criados desta regra em meses depois de (year, month), ainda pendentes
async function futurePending(userId, ruleId, year, month) {
  const { data: txs } = await supabase.from('transactions').select('id, period_id, status, transaction_date').eq('user_id', userId).eq('recurring_id', ruleId)
  const pids = [...new Set((txs || []).map(t => t.period_id))]
  if (!pids.length) return []
  const { data: periods } = await supabase.from('monthly_periods').select('id, year, month').in('id', pids)
  const byId = new Map((periods || []).map(p => [p.id, p]))
  // o mês de cada lançamento é o da ocorrência: se foi adiantado, vale o mês do vencimento
  const occ = t => { const p = byId.get(t.period_id); if (!p) return null; const d = t.transaction_date; return d && idx(+d.slice(0, 4), +d.slice(5, 7)) > idx(p.year, p.month) ? { year: +d.slice(0, 4), month: +d.slice(5, 7) } : { year: p.year, month: p.month } }
  return (txs || []).map(t => ({ t, o: occ(t) })).filter(x => x.t.status !== 'paid' && x.o && idx(x.o.year, x.o.month) > idx(year, month))
    .map(x => ({ ...x.t, year: x.o.year, month: x.o.month }))
}

// "Este e os próximos": a regra passa a usar os novos dados, e os meses futuros já criados acompanham
export async function updateRuleFromTx(userId, rule, payload, year, month) {
  const patch = {
    description: payload.description, amount: Number(payload.amount_actual ?? rule.amount) || 0, type: payload.type,
    category_id: payload.category_id || null, payment_method: payload.payment_method, empregador: payload.empregador || null,
    day: payload.transaction_date ? Number(payload.transaction_date.slice(8, 10)) : rule.day,
  }
  await supabase.from('recurring_rules').update(patch).eq('id', rule.id)
  const next = { ...rule, ...patch }
  for (const t of await futurePending(userId, rule.id, year, month)) {
    await supabase.from('transactions').update(fromRule(next, t.year, t.month)).eq('id', t.id)
  }
}

// Muda só a forma de repetir (sempre / N vezes / até data); meses futuros que saíram da faixa são removidos
export async function changeRepeat(userId, rule, repeat, year, month) {
  const next = { ...rule, ...repeatFields(repeat) }
  await supabase.from('recurring_rules').update(repeatFields(repeat)).eq('id', rule.id)
  for (const t of await futurePending(userId, rule.id, year, month)) {
    if (!coversMonth(next, t.year, t.month)) await supabase.from('transactions').delete().eq('id', t.id)
  }
}

// Encerra a repetição no mês (year, month): os meses seguintes não são mais criados e os pendentes já criados são removidos
export async function endRuleAt(userId, rule, year, month) {
  const end = `${key(year, month)}-${String(lastDay(year, month)).padStart(2, '0')}`
  // parcelado mantém a numeração (ex.: 3/24) e só ganha a data de encerramento
  const patch = idx(year, month) < idx(rule.start_year, rule.start_month) ? { active: false }
    : rule.mode === 'count' ? { end_date: end } : { mode: 'until', total_count: null, end_date: end }
  await supabase.from('recurring_rules').update(patch).eq('id', rule.id)
  for (const t of await futurePending(userId, rule.id, year, month)) await supabase.from('transactions').delete().eq('id', t.id)
}

// Pula só um mês (ao excluir "só este mês", para não ser recriado)
export async function skipMonth(rule, year, month) {
  const skips = [...new Set([...(rule.skips || []), key(year, month)])]
  await supabase.from('recurring_rules').update({ skips }).eq('id', rule.id)
}

// Volta um mês: (y, m) - 1
export const prevMonth = (y, m) => m === 1 ? { year: y - 1, month: 12 } : { year: y, month: m - 1 }
