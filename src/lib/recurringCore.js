// Regras de repetição: funções puras (usadas no app e no servidor, sem depender do Supabase do app)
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
