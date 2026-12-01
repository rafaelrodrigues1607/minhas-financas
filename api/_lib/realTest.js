// "Enviar teste" com dados reais: para cada tipo de aviso, monta a notificação com o caso real mais próximo
// (a próxima conta, a categoria mais perto do limite, o próximo IPVA…), sem esperar a data do envio diário.
// Devolve { vars, target, note } — ou null quando não há nenhum dado real para esse tipo (aí o teste usa o exemplo).
import { daysFromDue } from './alerts.js'
import { monthSummaryFor } from './monthSummary.js'
import { effectiveLimits } from '../../src/lib/budgetCore.js'
import { costNextDue, cardInstDate, nextDueLabel } from '../../src/lib/assetsCore.js'
import { loadPendingData } from '../../src/lib/pendingLoad.js'
import { computePending, pendingSummary } from '../../src/lib/pendingCore.js'

const brl = v => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0)
const dm = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : ''
const quando = d => d === 0 ? 'hoje' : d === 1 ? 'amanhã' : `em ${d} dias`
const shift = (iso, d) => { const t = new Date(iso + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10) }
const txTarget = t => { const [y, m] = t.transaction_date.split('-').map(Number); return t.card_id ? { tab: 'cards', params: { cardId: t.card_id, year: y, month: m } } : { tab: 'transactions', params: { year: y, month: m, txId: t.id } } }

export async function realNotice(supabase, userId, kind, today) {
  const pendingTx = async () => (await supabase.from('transactions').select('id, description, amount_actual, transaction_date, card_id, status, type')
    .eq('user_id', userId).eq('type', 'expense').neq('status', 'paid').gte('transaction_date', shift(today, -60)).lte('transaction_date', shift(today, 60))
    .order('transaction_date')).data || []
  const cardName = async id => (await supabase.from('credit_cards').select('name').eq('id', id).maybeSingle()).data?.name

  if (kind === 'due') {
    const t = (await pendingTx()).find(t => !t.card_id && t.transaction_date >= today)
    if (!t) return null
    const d = -daysFromDue(today, t.transaction_date)
    return { target: txTarget(t), vars: { descricao: t.description, valor: brl(t.amount_actual), vencimento: dm(t.transaction_date), quando: quando(d), dias: String(d) }, note: `próxima despesa pendente: ${t.description}` }
  }
  if (kind === 'overdue') {
    const t = (await pendingTx()).filter(t => t.transaction_date < today).pop()
    if (!t) return null
    const late = daysFromDue(today, t.transaction_date), nome = t.card_id ? `Fatura ${(await cardName(t.card_id)) || t.description}` : t.description
    return { target: txTarget(t), vars: { descricao: nome, valor: brl(t.amount_actual), vencimento: dm(t.transaction_date), atraso: `há ${late} ${late === 1 ? 'dia' : 'dias'}`, dias: String(late) }, note: `despesa atrasada: ${nome}` }
  }
  if (kind === 'card' || kind === 'card_import') {
    const lines = (await pendingTx()).filter(t => t.card_id && t.transaction_date >= today)
    let t = lines[0]
    if (kind === 'card_import') {
      const { data: its } = await supabase.from('card_invoice_items').select('card_id, due_year, due_month').eq('user_id', userId).eq('projected', false).gte('due_year', +today.slice(0, 4) - 1)
      const imported = new Set((its || []).map(i => `${i.card_id}@${i.due_year}-${i.due_month}`))
      t = lines.find(l => { const [y, m] = l.transaction_date.split('-').map(Number); return !imported.has(`${l.card_id}@${y}-${m}`) }) || null
    }
    if (!t) return null
    const nome = (await cardName(t.card_id)) || t.description, d = -daysFromDue(today, t.transaction_date)
    return kind === 'card'
      ? { target: txTarget(t), vars: { cartao: nome, valor: Number(t.amount_actual) > 0 ? brl(t.amount_actual) : 'valor ainda não informado', vencimento: dm(t.transaction_date), quando: quando(d), dias: String(d) }, note: `próxima fatura: ${nome}` }
      : { target: txTarget(t), vars: { cartao: nome, vencimento: dm(t.transaction_date) }, note: `fatura ainda não importada: ${nome}` }
  }
  if (kind === 'budget') {
    const [y, m] = today.split('-').map(Number)
    const { data: rows } = await supabase.from('category_budgets').select('category_id, year, month, amount, only_month').eq('user_id', userId)
    const limits = effectiveLimits(rows || [], y, m)
    if (!limits.size) return null
    const { data: period } = await supabase.from('monthly_periods').select('id').eq('user_id', userId).eq('year', y).eq('month', m).maybeSingle()
    const [{ data: txs }, { data: items }, { data: cats }] = await Promise.all([
      period ? supabase.from('transactions').select('type, amount_actual, category_id, card_id').eq('user_id', userId).eq('period_id', period.id) : Promise.resolve({ data: [] }),
      supabase.from('card_invoice_items').select('card_id, amount, category_id, kind').eq('user_id', userId).eq('projected', false).eq('due_year', y).eq('due_month', m),
      supabase.from('categories').select('id, name').eq('user_id', userId),
    ])
    const withItems = new Set((items || []).map(i => String(i.card_id))), spend = new Map()
    const add = (c, v) => { const k = c == null ? 'none' : String(c); spend.set(k, (spend.get(k) || 0) + Number(v || 0)) }
    for (const t of txs || []) if (t.type === 'expense' && !(t.card_id && withItems.has(String(t.card_id)))) add(t.category_id, t.amount_actual)
    for (const i of items || []) if (i.kind !== 'credit') add(i.category_id, i.amount)
    const best = [...limits].map(([k, l]) => ({ k, limit: l.amount, spent: spend.get(k) || 0 })).sort((a, b) => b.spent / b.limit - a.spent / a.limit)[0]
    const pct = Math.round(best.spent / best.limit * 100), name = (cats || []).find(c => String(c.id) === best.k)?.name || 'Categoria'
    return { target: { tab: 'budget', params: { year: y, month: m } }, vars: { categoria: name, gasto: brl(best.spent), limite: brl(best.limit), percentual: `${pct}%`, situacao: pct > 100 ? 'estourou' : `chegou a ${pct}%` }, note: `categoria mais perto do limite: ${name}` }
  }
  if (kind === 'asset_cost') {
    const [{ data: assets }, { data: costs }, { data: lt }, { data: lc }, { data: cards }] = await Promise.all([
      supabase.from('assets').select('id, name, status, sold_at').eq('user_id', userId),
      supabase.from('asset_costs').select('*').eq('user_id', userId).in('mode', ['annual', 'monthly', 'tx']),
      supabase.from('transactions').select('asset_cost_id, transaction_date, paid_at, status').eq('user_id', userId).not('asset_cost_id', 'is', null),
      supabase.from('card_invoice_items').select('asset_cost_id, amount, card_id, due_year, due_month, purchase_date').eq('user_id', userId).not('asset_cost_id', 'is', null),
      supabase.from('credit_cards').select('id, due_day').eq('user_id', userId),
    ])
    const links = {}, dueDay = new Map((cards || []).map(c => [String(c.id), c.due_day]))
    for (const t of lt || []) (links[t.asset_cost_id] ||= []).push({ date: t.transaction_date || t.paid_at, noDay: !t.transaction_date, status: t.status, amount: 0 })
    for (const i of lc || []) (links[i.asset_cost_id] ||= []).push({ date: cardInstDate(i, dueDay.get(String(i.card_id))), amount: Number(i.amount || 0) })
    const todayDate = new Date(today + 'T12:00:00'), owned = new Map((assets || []).filter(a => a.status !== 'sold' && !a.sold_at).map(a => [String(a.id), a]))
    const next = (costs || []).map(c => ({ c, a: owned.get(String(c.asset_id)), nd: costNextDue(c, [], todayDate, links[c.id] || []) })).filter(x => x.a && x.nd).sort((x, y) => x.nd.date.localeCompare(y.nd.date))[0]
    if (!next) return null
    const d = -daysFromDue(today, next.nd.date)
    return { target: { tab: 'investments', params: { tab: 'bens', assetId: next.a.id } },
      vars: { custo: next.c.name, bem: next.a.name, valor: brl(next.nd.amount), vencimento: nextDueLabel(next.nd), quando: next.nd.noDay ? `em ${nextDueLabel(next.nd)}` : quando(d), parcela: next.nd.part ? `(${next.nd.part})` : next.nd.estimated ? '(previsto pelo ano passado)' : '' },
      note: `próximo custo de bem: ${next.c.name} de ${next.a.name}` }
  }
  if (kind === 'fipe') {
    const { data: a } = await supabase.from('assets').select('id, name, fipe_ref').eq('user_id', userId).not('fipe_year', 'is', null).limit(1).maybeSingle()
    if (!a) return null
    const { data: vals } = await supabase.from('asset_values').select('value, value_date').eq('asset_id', a.id).order('value_date', { ascending: false }).limit(2)
    if (!vals?.length) return null
    const [cur, prev] = vals, diff = prev ? cur.value - prev.value : 0, pct = prev ? diff / prev.value * 100 : 0
    return { target: { tab: 'investments', params: { tab: 'bens', assetId: a.id } },
      vars: { bem: a.name, valor: brl(cur.value), anterior: prev ? brl(prev.value) : brl(cur.value), variacao: prev ? `${diff >= 0 ? 'subiu' : 'caiu'} ${Math.abs(pct).toFixed(1).replace('.', ',')}% (${diff >= 0 ? '+' : '−'}${brl(Math.abs(diff))})` : 'sem variação ainda', mes: a.fipe_ref || '' },
      note: `último valor FIPE de ${a.name}` }
  }
  if (kind === 'month_summary') {
    const n = await monthSummaryFor(supabase, userId, today)
    return n ? { target: n.target, vars: n.vars, note: 'previsão do mês que vem' } : null
  }
  if (kind === 'plan') {
    const { data: u } = await supabase.rpc('app_usage')
    if (!u) return null
    const items = [['Espaço do banco (Supabase)', u.db_bytes / (500 * 1024 ** 2), `${(u.db_bytes / 1024 ** 2).toFixed(1).replace('.', ',')} MB de 500 MB`],
      ['Tráfego do mês (Supabase)', u.egress_month / (5 * 1024 ** 3), `${(u.egress_month / 1024 ** 2).toFixed(1).replace('.', ',')} MB de 5 GB neste mês`]]
    const [item, p, txt] = items.sort((a, b) => b[1] - a[1])[0]
    return { target: { tab: 'settings', params: { section: 'plano' } }, vars: { item, situacao: p >= 0.9 ? 'em risco' : p >= 0.7 ? 'perto do limite' : 'tudo certo', detalhe: `${txt} (${Math.round(p * 100)}%).` }, note: 'item dos planos mais perto do limite' }
  }
  if (kind === 'backup') {
    // o aviso é de falha: só é "real" se o último backup falhou de verdade (senão o teste usa o exemplo)
    const { data: b } = await supabase.from('backup_settings').select('last_backup_at, last_status, updated_at').eq('user_id', userId).maybeSingle()
    return b?.last_status === 'erro' ? { target: { tab: 'settings', params: { section: 'dados' } }, vars: { data: dm((b.updated_at || b.last_backup_at || today).slice(0, 10)) }, note: 'o último backup falhou de verdade' } : null
  }
  if (kind === 'pending') {
    const { data: st } = await supabase.from('notification_settings').select('pending_prefs').eq('user_id', userId).maybeSingle()
    const list = computePending(await loadPendingData(supabase, userId, today), st?.pending_prefs, today)
    return { target: { tab: 'notifications', params: { tab: 'pendencias' } },
      vars: { total: `${list.length} ${list.length === 1 ? 'pendência' : 'pendências'}`, resumo: list.length ? pendingSummary(list) : 'Nenhuma pendência hoje. Está tudo em dia.', primeira: list[0]?.title || '' },
      note: `${list.length} pendências reais` }
  }
  return null
}
