// Depois de importar o extrato de movimentações: compara os investimentos lançados à mão em Transações
// (mês anterior e atual do extrato) com os aportes encontrados no extrato, e troca os manuais pelos do extrato.
import { supabase } from './supabase.js'
import { PRODUCTS } from './invest.js'
import { getPeriodId } from './cards.js'
import { skipMonth } from './recurring.js'

export const EXTRATO_TAG = 'Extrato Inter · '   // marca nas notas dos lançamentos criados a partir do extrato
const isFromStatement = t => String(t.notes || '').startsWith(EXTRATO_TAG)
const ym = d => ({ year: +d.slice(0, 4), month: +d.slice(5, 7) })
const shift = ({ year, month }, k) => { const i = year * 12 + month - 1 + k; return { year: Math.floor(i / 12), month: (i % 12) + 1 } }
const pad = n => String(n).padStart(2, '0')

// Meses = o do fim do extrato e o anterior
export async function reconcileData(userId, endDate) {
  const cur = ym(endDate), prev = shift(cur, -1)
  const months = [prev, cur]
  // até o 1º dia do mês seguinte (exclusivo): "dia 31" não existe em todo mês e o banco recusa data inválida
  const next = shift(cur, 1)
  const from = `${prev.year}-${pad(prev.month)}-01`, until = `${next.year}-${pad(next.month)}-01`
  const [{ data: periods }, { data: movs, error: movErr }] = await Promise.all([
    supabase.from('monthly_periods').select('id, year, month').eq('user_id', userId),
    supabase.from('invest_movements').select('*').eq('user_id', userId).gte('date', from).lt('date', until),
  ])
  if (movErr) throw new Error('Não consegui ler as movimentações do extrato: ' + movErr.message)
  const pids = (periods || []).filter(p => months.some(m => m.year === p.year && m.month === p.month))
  const { data: txs } = pids.length ? await supabase.from('transactions').select('*').eq('user_id', userId).eq('type', 'investment').in('period_id', pids.map(p => p.id)) : { data: [] }
  return months.map(m => {
    const pid = pids.find(p => p.year === m.year && p.month === m.month)?.id
    const t = (txs || []).filter(x => x.period_id === pid)
    const mv = (movs || []).filter(x => ym(x.date).year === m.year && ym(x.date).month === m.month && (x.currency || 'BRL') === 'BRL')
    const already = new Set(t.filter(isFromStatement).map(x => String(x.notes).slice(EXTRATO_TAG.length)))
    return {
      ...m,
      manual: t.filter(x => !isFromStatement(x)),
      aportes: mv.filter(x => Number(x.amount) > 0 && !already.has(x.dedupe_key)),
      resgates: mv.filter(x => Number(x.amount) < 0),
      jaLancados: t.filter(isFromStatement),
    }
  })
}

// Categoria do aporte: pelo produto (Previdência, Tesouro…), senão a dos manuais que saíram, senão a primeira de investimento
export function categoryFor(product, invCats, fallback) {
  const n = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const re = { previdencia: /previd|aposent/, tesouro: /tesouro/, renda_variavel: /acoes|acao|variavel|bolsa/, renda_fixa: /renda fixa|cdb|reserva/, time_deposit: /dolar|exterior|time/ }[product]
  return (re && invCats.find(c => re.test(n(c.name)))?.id) || fallback || invCats[0]?.id || null
}

// plan: [{ year, month, deleteIds: [], aportes: [] }]
export async function applyReconcile(userId, plan, cats, manualAll) {
  const invCats = (cats || []).filter(c => c.type === 'investment')
  let removed = 0, added = 0
  for (const m of plan) {
    const del = manualAll.filter(t => m.deleteIds.includes(t.id))
    const fallback = del.map(t => t.category_id).filter(Boolean)[0]
    for (const t of del) {
      // recorrente: pula este mês na regra, senão o lançamento seria criado de novo
      if (t.recurring_id) {
        const { data: rule } = await supabase.from('recurring_rules').select('*').eq('id', t.recurring_id).maybeSingle()
        if (rule) await skipMonth(rule, m.year, m.month)
      }
      await supabase.from('transactions').delete().eq('id', t.id).eq('user_id', userId)
      removed++
    }
    if (m.aportes.length) {
      const pid = await getPeriodId(userId, m.year, m.month, true)
      const rows = m.aportes.map(a => ({
        user_id: userId, period_id: pid, type: 'investment', status: 'paid', payment_method: 'bank_transfer',
        description: `${PRODUCTS[a.product]?.label || 'Investimento'} · ${a.asset}`, amount_actual: Math.round(Number(a.amount) * 100) / 100,
        transaction_date: a.date, category_id: categoryFor(a.product, invCats, fallback), notes: EXTRATO_TAG + a.dedupe_key,
      }))
      const { error } = await supabase.from('transactions').insert(rows)
      if (error) throw error
      added += rows.length
    }
  }
  return { removed, added }
}

// ---------- Movimentações por mês (Patrimônio › Investimentos) ----------
// Investimentos já lançados em Transações num mês (manuais e os vindos do extrato)
export async function loadMonthInvestTx(userId, year, month) {
  const pid = await getPeriodId(userId, year, month)
  if (!pid) return []
  const { data, error } = await supabase.from('transactions').select('*').eq('user_id', userId).eq('type', 'investment').eq('period_id', pid)
  if (error) throw error
  return data || []
}
// Lançamento de Transações que veio desta movimentação (marcado nas notas com a chave do extrato)
export const linkedTx = (mv, txs) => (txs || []).find(t => isFromStatement(t) && String(t.notes).slice(EXTRATO_TAG.length) === mv.dedupe_key) || null
export const isManualTx = t => !isFromStatement(t)
// Possível duplicado: lançado à mão no mesmo mês com valor parecido (até 10% ou R$ 5 de diferença)
export const maybeDuplicate = (mv, t) => isManualTx(t) && Math.abs(Number(t.amount_actual) - Math.abs(Number(mv.amount))) <= Math.max(5, Math.abs(Number(mv.amount)) * 0.1)

// Salva o que foi escolhido no modal: mostrar (ou tirar) a aplicação em Transações e excluir duplicados.
// Recorrente excluído: só este mês (a regra pula o mês e continua nos outros).
export async function applyMovement(userId, { mv, show, categoryId, txs, deleteIds = [] }) {
  const [year, month] = [+mv.date.slice(0, 4), +mv.date.slice(5, 7)]
  const linked = linkedTx(mv, txs)
  let added = 0, removed = 0, updated = 0
  for (const t of (txs || []).filter(x => deleteIds.includes(x.id))) {
    if (t.recurring_id) {
      const { data: rule } = await supabase.from('recurring_rules').select('*').eq('id', t.recurring_id).maybeSingle()
      if (rule) await skipMonth(rule, year, month)
    }
    const { error } = await supabase.from('transactions').delete().eq('id', t.id).eq('user_id', userId)
    if (error) throw error
    removed++
  }
  if (show && !linked) {
    const pid = await getPeriodId(userId, year, month, true)
    const { error } = await supabase.from('transactions').insert({
      user_id: userId, period_id: pid, type: 'investment', status: 'paid', payment_method: 'bank_transfer',
      description: `${PRODUCTS[mv.product]?.label || 'Investimento'} · ${mv.asset}`, amount_actual: Math.round(Number(mv.amount) * 100) / 100,
      transaction_date: mv.date, category_id: categoryId || null, notes: EXTRATO_TAG + mv.dedupe_key,
    })
    if (error) throw error
    added++
  } else if (!show && linked && !deleteIds.includes(linked.id)) {
    const { error } = await supabase.from('transactions').delete().eq('id', linked.id).eq('user_id', userId)
    if (error) throw error
    removed++
  } else if (show && linked && categoryId && linked.category_id !== categoryId) {
    const { error } = await supabase.from('transactions').update({ category_id: categoryId }).eq('id', linked.id)
    if (error) throw error
    updated++
  }
  return { added, removed, updated }
}
