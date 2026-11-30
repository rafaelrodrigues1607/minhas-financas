// Pendências: o que vale a pena resolver no app (comprovante faltando, fatura sem importar, backup parado…).
// Puro: as mesmas regras servem ao app (lista em Notificações → Pendências) e ao servidor (resumo diário das 8h).
import { detectSubscriptions } from './subscriptions.js'
import { effectiveLimits } from './budgetCore.js'

// Tipos de pendência: ligados por padrão, exceto "sem data do pagamento" (as transações antigas não têm essa data)
export const PENDING_TYPES = [
  { id: 'receipt', group: 'Transações', label: 'Conta paga sem comprovante', hint: 'Despesas pagas nos últimos 60 dias, a partir do valor mínimo, sem foto ou PDF anexado.', one: 'conta paga sem comprovante', many: 'contas pagas sem comprovante' },
  { id: 'overdue', group: 'Transações', label: 'Despesa atrasada', hint: 'Pendente e com o vencimento já passado.', one: 'despesa atrasada', many: 'despesas atrasadas' },
  { id: 'no_category', group: 'Transações', label: 'Despesa sem categoria', hint: 'Lançamentos dos últimos 60 dias sem categoria (somem dos relatórios e do orçamento).', one: 'despesa sem categoria', many: 'despesas sem categoria' },
  { id: 'no_paid_at', group: 'Transações', label: 'Paga sem data do pagamento', hint: 'Despesas pagas nos últimos 30 dias sem a data em que foram pagas.', off: true, one: 'despesa sem data do pagamento', many: 'despesas sem data do pagamento' },
  { id: 'invoice_missing', group: 'Cartões', label: 'Fatura não importada', hint: 'A fatura já venceu e o PDF ainda não foi importado.', one: 'fatura para importar', many: 'faturas para importar' },
  { id: 'card_no_category', group: 'Cartões', label: 'Compras da fatura sem categoria', hint: 'Compras das duas últimas faturas importadas sem categoria.', one: 'fatura com compras sem categoria', many: 'faturas com compras sem categoria' },
  { id: 'sub_price', group: 'Cartões', label: 'Assinatura mudou de preço', hint: 'Na última fatura, uma assinatura veio com valor diferente do mês anterior.', one: 'assinatura com preço novo', many: 'assinaturas com preço novo' },
  { id: 'budget_over', group: 'Orçamento e metas', label: 'Orçamento estourado', hint: 'Categoria que passou do limite neste mês.', one: 'categoria acima do orçamento', many: 'categorias acima do orçamento' },
  { id: 'goal_behind', group: 'Orçamento e metas', label: 'Meta atrasada no ritmo', hint: 'No ritmo atual, a meta não chega ao valor no prazo.', one: 'meta atrasada', many: 'metas atrasadas' },
  { id: 'invest_stale', group: 'Investimentos', label: 'Extrato de investimentos desatualizado', hint: 'O último extrato importado tem mais de 30 dias.', one: 'extrato para atualizar', many: 'extratos para atualizar' },
  { id: 'asset_value_stale', group: 'Patrimônio', label: 'Imóvel sem valor atualizado', hint: 'Imóvel ou terreno com o valor estimado de mais de 6 meses atrás.', one: 'imóvel com valor antigo', many: 'imóveis com valor antigo' },
  { id: 'asset_cost_links', group: 'Patrimônio', label: 'Custo do bem sem lançamentos', hint: 'IPVA, IPTU, seguro… sem nenhum lançamento marcado nos últimos 12 meses.', one: 'custo de bem sem lançamentos', many: 'custos de bens sem lançamentos' },
  { id: 'vehicle_doc', group: 'Patrimônio', label: 'Veículo sem documento', hint: 'Veículo sem nenhum documento guardado (ex.: CRLV).', one: 'veículo sem documento', many: 'veículos sem documento' },
  { id: 'backup', group: 'Segurança dos dados', label: 'Backup parado', hint: 'Backup no Google Drive desligado, com falha ou sem rodar há mais de 2 dias.', one: 'backup parado', many: 'backups parados' },
]
export const PENDING_BY_ID = Object.fromEntries(PENDING_TYPES.map(t => [t.id, t]))
export const PENDING_DEFAULTS = { off: PENDING_TYPES.filter(t => t.off).map(t => t.id), receiptMin: 100 }
export const pendingPrefs = p => ({ ...PENDING_DEFAULTS, ...(p || {}), off: Array.isArray(p?.off) ? p.off : PENDING_DEFAULTS.off })

const pad = n => String(n).padStart(2, '0')
const brl = v => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0)
const dm = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : ''
const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const addDays = (iso, d) => { const t = new Date(iso + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10) }
const ymi = (y, m) => y * 12 + m - 1
const fromI = i => ({ y: Math.floor(i / 12), m: (i % 12) + 1 })

// d: dados já buscados (pendingLoad.js); today: 'AAAA-MM-DD' (fuso do Brasil)
export function computePending(d, prefsRaw, today) {
  const prefs = pendingPrefs(prefsRaw)
  const on = id => !prefs.off.includes(id)
  const dismissed = new Set(d.dismissed || [])
  const out = []
  const push = (type, key, title, detail, target) => { if (on(type) && !dismissed.has(key)) out.push({ type, key, title, detail, target }) }
  const [ty, tm] = today.split('-').map(Number)
  const perYm = new Map((d.periods || []).map(p => [String(p.id), { y: p.year, m: p.month }]))
  const txYm = t => perYm.get(String(t.period_id)) || null
  const txDay = t => t.transaction_date || t.paid_at || (txYm(t) ? `${txYm(t).y}-${pad(txYm(t).m)}-01` : null)
  const txTarget = t => ({ tab: 'transactions', params: { txId: t.id, ...(txYm(t) ? { year: txYm(t).y, month: txYm(t).m } : {}) } })
  const exp = (d.transactions || []).filter(t => (t.type || 'expense') === 'expense')
  const withAtt = new Set((d.attachments || []).map(String))
  const since60 = addDays(today, -60), since30 = addDays(today, -30)

  // ── Transações ──
  for (const t of exp) {
    const day = txDay(t), amount = Number(t.amount_actual || 0)
    if (t.status === 'paid' && day && day >= since60 && day <= today && amount >= prefs.receiptMin && !withAtt.has(String(t.id)))
      push('receipt', `receipt:${t.id}`, `${t.description} sem comprovante`, `${brl(amount)} · pago${t.paid_at ? ` em ${dm(t.paid_at)}` : day ? ` (${dm(day)})` : ''}`, { ...txTarget(t), params: { ...txTarget(t).params, attach: true } })
    if (t.status !== 'paid' && t.transaction_date && t.transaction_date < today)
      push('overdue', `overdue:${t.id}`, `${t.description} está atrasada`, `${brl(amount)} · venceu em ${dm(t.transaction_date)}`, txTarget(t))
    if (!t.category_id && !t.card_id && day && day >= since60 && day <= addDays(today, 31))
      push('no_category', `nocat:${t.id}`, `${t.description} sem categoria`, `${brl(amount)}${day ? ` · ${dm(day)}` : ''}`, { ...txTarget(t), params: { ...txTarget(t).params, edit: true } })
    if (d.hasPaidAt && t.status === 'paid' && !t.paid_at && day && day >= since30 && day <= today)
      push('no_paid_at', `nopaid:${t.id}`, `${t.description} sem data do pagamento`, brl(amount), { ...txTarget(t), params: { ...txTarget(t).params, edit: true } })
  }

  // ── Cartões ──
  const items = d.cardItems || []
  const byCardYm = new Map()   // `${card}|${y}-${m}` → itens importados
  for (const it of items) if (!it.projected) { const k = `${it.card_id}|${it.due_year}-${it.due_month}`; if (!byCardYm.has(k)) byCardYm.set(k, []); byCardYm.get(k).push(it) }
  for (const c of d.cards || []) {
    const imported = [...byCardYm.keys()].filter(k => k.startsWith(c.id + '|'))
    if (!imported.length) continue   // cartão que nunca teve fatura importada: o app não cobra
    // faturas vencidas (mês atual e anterior) sem importar
    for (const back of [1, 0]) {
      const { y, m } = fromI(ymi(ty, tm) - back)
      const due = `${y}-${pad(m)}-${pad(Math.min(Number(c.due_day) || 10, new Date(y, m, 0).getDate()))}`
      if (due > today || byCardYm.has(`${c.id}|${y}-${m}`)) continue
      push('invoice_missing', `inv:${c.id}:${y}-${m}`, `Fatura ${c.name} de ${MES[m - 1]}/${y} não importada`, `Venceu em ${dm(due)}`, { tab: 'cards', params: { cardId: c.id, year: y, month: m } })
    }
    // as duas últimas faturas importadas deste cartão
    const lastTwo = imported.map(k => k.split('|')[1]).sort((a, b) => ymi(...b.split('-').map(Number)) - ymi(...a.split('-').map(Number))).slice(0, 2)
    for (const ymk of lastTwo) {
      const [y, m] = ymk.split('-').map(Number)
      const list = byCardYm.get(`${c.id}|${ymk}`).filter(i => !i.kind || i.kind === 'purchase')
      const noCat = list.filter(i => !i.category_id)
      if (noCat.length) push('card_no_category', `cardnocat:${c.id}:${ymk}`, `${noCat.length} ${noCat.length === 1 ? 'compra' : 'compras'} sem categoria na fatura ${c.name}`, `Fatura de ${MES[m - 1]}/${y}`, { tab: 'cards', params: { cardId: c.id, year: y, month: m } })
    }
    // assinatura com preço novo na fatura mais recente
    if (lastTwo[0]) {
      const [y, m] = lastTwo[0].split('-').map(Number)
      const prev = [1, 2, 3].map(k => { const p = fromI(ymi(y, m) - k); return byCardYm.get(`${c.id}|${p.y}-${p.m}`) || [] })
      const det = detectSubscriptions(byCardYm.get(`${c.id}|${lastTwo[0]}`) || [], prev)
      for (const it of det.subs) {
        const f = det.flags.get(it.id)
        if (f?.prevAmount != null && Math.abs(f.prevAmount - Number(it.amount)) >= 0.01)
          push('sub_price', `subprice:${c.id}:${it.description}:${it.amount}`, `${it.description} mudou de preço`, `${brl(f.prevAmount)} → ${brl(it.amount)} na fatura ${c.name}`, { tab: 'cards', params: { cardId: c.id, year: y, month: m } })
      }
    }
  }

  // ── Orçamento do mês ──
  const limits = effectiveLimits(d.budgets || [], ty, tm)
  if (limits.size) {
    const spend = new Map()
    const add = (cat, v) => { const k = cat == null ? 'none' : String(cat); spend.set(k, (spend.get(k) || 0) + v) }
    const monthTx = exp.filter(t => { const p = txYm(t); return p && p.y === ty && p.m === tm })
    const cardsWithItems = new Set(items.filter(i => !i.projected && i.due_year === ty && i.due_month === tm).map(i => String(i.card_id)))
    for (const t of monthTx) if (!(t.card_id && cardsWithItems.has(String(t.card_id)))) add(t.category_id, Number(t.amount_actual || 0))
    for (const i of items) if (!i.projected && i.due_year === ty && i.due_month === tm && i.kind !== 'credit') add(i.category_id, Number(i.amount || 0))
    const name = id => (d.categories || []).find(c => String(c.id) === String(id))?.name || 'Categoria'
    for (const [cat, lim] of limits) {
      const s = spend.get(cat) || 0
      if (s > lim.amount) push('budget_over', `budget:${cat}:${ty}-${tm}`, `${name(cat)} passou do orçamento`, `${brl(s)} de ${brl(lim.amount)} em ${MES[tm - 1]}`, { tab: 'budget', params: { year: ty, month: tm } })
    }
  }

  // ── Metas: valor atual abaixo de 85% do esperado para o tempo já passado ──
  for (const g of d.goals || []) {
    if (g.status === 'completed' || !g.deadline) continue
    const target = Number(g.target_amount || 0), cur = Number(g.current_amount || 0)
    const start = new Date(g.created_at || today), end = new Date(g.deadline + 'T12:00:00'), now = new Date(today + 'T12:00:00')
    if (!(target > cur) || end <= start) continue
    const frac = Math.min(1, Math.max(0, (now - start) / (end - start)))
    if (frac < 0.1) continue
    if (cur < target * frac * 0.85) push('goal_behind', `goal:${g.id}:${ty}-${tm}`, `${g.title} está atrasada`, `${brl(cur)} de ${brl(target)} · prazo ${dm(g.deadline)}/${g.deadline.slice(2, 4)}`, { tab: 'goals', params: { tab: 'metas' } })
  }

  // ── Investimentos: último extrato importado ──
  const lastSt = (d.investStatements || []).map(s => s.end_date).filter(Boolean).sort().pop()
  if (lastSt && lastSt < addDays(today, -30))
    push('invest_stale', `invest:${lastSt}`, 'Extrato de investimentos desatualizado', `O último é de ${dm(lastSt)}/${lastSt.slice(2, 4)}`, { tab: 'investments', params: { tab: 'investimentos' } })

  // ── Patrimônio ──
  const owned = (d.assets || []).filter(a => a.status !== 'sold' && !a.sold_at)
  const since180 = addDays(today, -180), since365 = addDays(today, -365)
  const assetTarget = a => ({ tab: 'investments', params: { tab: 'bens', assetId: a.id } })
  for (const a of owned) {
    if (['imovel', 'terreno'].includes(a.kind) && (!a.value_date || a.value_date < since180))
      push('asset_value_stale', `assetval:${a.id}:${a.value_date || 'nunca'}`, `${a.name}: valor sem atualizar`, a.value_date ? `Último valor de ${dm(a.value_date)}/${a.value_date.slice(2, 4)}` : 'Valor nunca atualizado', assetTarget(a))
    if (a.kind === 'veiculo' && d.docsReady && !(d.assetDocs || []).some(x => String(x.asset_id) === String(a.id)))
      push('vehicle_doc', `vehdoc:${a.id}`, `${a.name} sem documento`, 'Guarde o CRLV e a apólice do seguro', assetTarget(a))
    for (const c of (d.assetCosts || []).filter(c => String(c.asset_id) === String(a.id) && c.mode === 'tx')) {
      const has = (d.costLinkDates || []).some(l => String(l.cost_id) === String(c.id) && (!l.date || l.date >= since365))
      if (!has) push('asset_cost_links', `costlinks:${c.id}:${ty}`, `${c.name} de ${a.name} sem lançamentos`, 'Nenhum lançamento marcado nos últimos 12 meses', assetTarget(a))
    }
  }

  // ── Backup ──
  const b = d.backup
  if (d.backupReady) {
    if (!b || !b.last_backup_at) push('backup', 'backup:nunca', 'Backup no Google Drive não ligado', 'Sem backup, uma perda de dados não tem volta', { tab: 'settings', params: { section: 'dados' } })
    else if (b.last_status === 'erro' || b.last_backup_at.slice(0, 10) < addDays(today, -2))
      push('backup', `backup:${b.last_backup_at.slice(0, 10)}`, b.last_status === 'erro' ? 'O último backup falhou' : 'Backup parado', `Último backup em ${dm(b.last_backup_at.slice(0, 10))}`, { tab: 'settings', params: { section: 'dados' } })
  }
  return out
}

// Resumo de uma linha para a notificação: "3 contas pagas sem comprovante · 1 fatura para importar"
export function pendingSummary(list) {
  const count = new Map()
  for (const p of list) count.set(p.type, (count.get(p.type) || 0) + 1)
  return PENDING_TYPES.filter(t => count.has(t.id)).map(t => { const n = count.get(t.id); return `${n} ${n === 1 ? t.one : t.many}` }).join(' · ')
}
