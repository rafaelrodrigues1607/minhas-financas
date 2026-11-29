// Último dia do mês, pela manhã: avisa que os vencimentos do mês seguinte estão chegando e resume o que já está planejado.
// Usa o mesmo cálculo do "Saldo futuro" do app (lançamentos + recorrentes ainda não lançados + faturas previstas).
import { loadProjectionData, computeProjection } from '../../src/lib/projectionCore.js'

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const brl = v => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// todayIso = 'AAAA-MM-DD' no fuso do Brasil
export function isLastDayOfMonth(todayIso) {
  const t = new Date(todayIso + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + 1)
  return t.getUTCDate() === 1
}

export async function monthSummaryFor(supabase, userId, todayIso) {
  let y = +todayIso.slice(0, 4), m = +todayIso.slice(5, 7) + 1
  if (m === 13) { m = 1; y++ }
  const start = y * 12 + m
  const data = await loadProjectionData(supabase, userId, start, 1)
  const mo = computeProjection(data, start, 1)[0]
  if (!mo || !mo.lines.length) return null
  // contas a vencer no mês: despesas ainda não pagas, das mais próximas para as mais distantes
  const dues = mo.lines.filter(l => l.type === 'expense' && !l.paid && l.amount > 0)
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || b.amount - a.amount)
  const dueTotal = dues.reduce((a, l) => a + l.amount, 0)
  const dm = d => d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : ''
  const first = dues.slice(0, 3).map(l => `${l.label}${l.date ? ' ' + dm(l.date) : ''} (${brl(l.amount)})`).join(', ')
  const lines = [
    `Receitas ${brl(mo.income)} · Despesas ${brl(mo.expense)}${mo.investment ? ` · Investir ${brl(mo.investment)}` : ''}`,
    `${mo.leftover >= 0 ? 'Sobra prevista' : 'Falta prevista'}: ${brl(Math.abs(mo.leftover))}`,
    dues.length ? `${dues.length} ${dues.length === 1 ? 'conta' : 'contas'} a vencer (${brl(dueTotal)}). Primeiras: ${first}${dues.length > 3 ? '…' : ''}` : 'Nenhuma conta a vencer lançada ainda.',
  ]
  return {
    title: `📅 Amanhã começa ${MONTHS[m - 1]}: vencimentos chegando`,
    body: lines.join('\n'),
    tag: `month-summary-${y}-${String(m).padStart(2, '0')}`,
    url: '/',
    summary: { income: mo.income, expense: mo.expense, investment: mo.investment, leftover: mo.leftover, dues: dues.length, dueTotal },
  }
}
