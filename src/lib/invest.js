// Investimentos importados dos extratos do banco (Inter). Regras de nomes e chaves iguais às do script de carga inicial.
import { supabase } from './supabase.js'
import { withIncomeKeys, incomeTotal } from './proventos.js'

export const PRODUCTS = {
  tesouro: { label: 'Tesouro Direto', color: '#3b82f6' },
  renda_fixa: { label: 'Renda Fixa', color: '#10b981' },
  renda_variavel: { label: 'Renda Variável', color: '#f59e0b' },
  previdencia: { label: 'Previdência', color: '#a855f7' },
  time_deposit: { label: 'Time Deposit (US$)', color: '#64748b' },
}
export const INSTITUTIONS = { inter: 'Inter' }

const TES = /(Selic|IPCA\+?|Prefixado|Renda\+|Educa\+)/i
const cap = s => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()

// Nome padronizado do ativo (o mesmo que o script de carga usa)
export function normalizeAsset(product, raw) {
  const a = String(raw || '').replace(/\s+/g, ' ').trim()
  if (product === 'renda_variavel') {
    const t = (a.split(' ')[0] || '').toUpperCase()
    return /^[A-Z]{4}\d{1,2}F$/.test(t) ? t.slice(0, -1) : t
  }
  if (product === 'renda_fixa') return 'CDB Pós DI Liquidez Diária'
  if (product === 'previdencia') return /INFLA/i.test(a) ? 'ICATU VANGUARDA FIC RF INFLAÇÃO CURTA PREVIDENCIÁRIO' : /JUROS/i.test(a) ? 'INTER JUROS ATIVOS ICATU PREV FI MULTIMERCADO CP' : a.toUpperCase()
  if (product === 'tesouro') {
    const t = TES.exec(a), y = /20\d\d/.exec(a)
    return `Tesouro ${t ? cap(t[1].replace('+', '')).replace('Ipca', 'IPCA') : '?'} ${y ? y[0] : '?'}`
  }
  if (product === 'time_deposit') return 'Time Deposit 90 dias (US$)'
  return a
}

// Chaves para não duplicar: mesma movimentação repetida no mesmo dia ganha #2, #3…
export function movementKeys(institution, rows) {
  const seen = {}
  return rows.map(r => {
    const base = `${institution}|m|${r.date}|${r.product}|${r.asset}|${r.code || ''}|${Number(r.amount).toFixed(2)}|${r.currency || 'BRL'}`
    seen[base] = (seen[base] || 0) + 1
    return `${base}#${seen[base]}`
  })
}
export function positionKeys(institution, snapshotDate, items) {
  const seen = {}
  return items.map(it => {
    const base = `${institution}|p|${snapshotDate}|${it.product}|${it.asset}|${it.application_date || ''}`
    seen[base] = (seen[base] || 0) + 1
    return `${base}#${seen[base]}`
  })
}

export const isMissingTable = e => !!e && ['42P01', 'PGRST205', 'PGRST204', '42703'].includes(e.code)

export async function loadInvest(userId) {
  // tudo de uma vez: a posição mais recente é escolhida aqui mesmo (evita uma segunda ida ao banco)
  const [st, mv, ps, inc] = await Promise.all([
    supabase.from('invest_statements').select('*').eq('user_id', userId).order('end_date'),
    supabase.from('invest_movements').select('*').eq('user_id', userId).order('date'),
    // só as posições mais recentes (cada extrato de posição guarda um retrato; os antigos não são usados aqui)
    supabase.from('invest_positions').select('*').eq('user_id', userId).order('snapshot_date', { ascending: false }).limit(1000),
    // proventos da renda variável (supabase/2026-12-proventos.sql); sem a tabela, fica vazio
    supabase.from('invest_income').select('*').eq('user_id', userId).order('date'),
  ])
  if (isMissingTable(st.error) || isMissingTable(mv.error)) return { ready: false }
  const statements = st.data || []
  const lastPos = [...statements].filter(s => s.kind === 'posicao').sort((a, b) => a.end_date < b.end_date ? 1 : -1)[0]
  const positions = lastPos ? (ps.data || []).filter(p => p.institution === lastPos.institution && p.snapshot_date === lastPos.end_date) : []
  return { ready: true, statements, movements: mv.data || [], positions, allPositions: ps.data || [], lastPos, income: inc.error ? [] : inc.data || [], incomeReady: !inc.error }
}

// Período ideal do próximo extrato: do dia seguinte à última movimentação importada até hoje
export function nextPeriod(statements, institution = 'inter') {
  const last = statements.filter(s => s.institution === institution && s.kind === 'movimentacoes').map(s => s.end_date).sort().pop()
  const today = new Date().toISOString().slice(0, 10)
  if (!last) return { from: null, to: today }
  const d = new Date(last + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)
  return { from: d.toISOString().slice(0, 10), to: today, last }
}

// Aportes líquidos por mês (entradas − saídas em R$), para comparar com os lançamentos de Transações
export function monthlyFlows(movements) {
  const out = {}
  for (const m of movements) {
    if ((m.currency || 'BRL') !== 'BRL') continue
    const k = m.date.slice(0, 7)
    const o = out[k] || (out[k] = { month: k, in: 0, out: 0 })
    if (Number(m.amount) > 0) o.in += Number(m.amount); else o.out += -Number(m.amount)
  }
  return Object.values(out).map(o => ({ ...o, net: Math.round((o.in - o.out) * 100) / 100 })).sort((a, b) => a.month.localeCompare(b.month))
}

// Rendimento de um período de movimentações: final − inicial − (entradas − saídas)
export function periodReturn(statement, movements) {
  if (statement.initial_total == null || statement.final_total == null) return null
  const flows = movements.filter(m => (m.currency || 'BRL') === 'BRL' && m.institution === statement.institution && (!statement.start_date || m.date >= statement.start_date) && m.date <= statement.end_date)
    .reduce((a, m) => a + Number(m.amount), 0)
  return Math.round((Number(statement.final_total) - Number(statement.initial_total) - flows) * 100) / 100
}

// Extrato da conta corrente (CSV) → proventos da renda variável, sem duplicar. Guarda também o período importado
// em invest_statements (kind 'conta_corrente') para o arquivo ir ao Drive e aparecer na lista de documentos.
export const PROVENTOS_SQL = 'supabase/2026-12-proventos.sql'
// extrato da conta lido pela IA (PDF/foto) → mesmo formato do CSV (mesmas chaves: não duplica com o CSV)
export function incomeFromParsed(d) {
  const rows = withIncomeKeys(d.income || [], d.institution || 'inter')
  return { start: d.start_date || null, end: d.end_date || null, rows, total: incomeTotal(rows) }
}
export async function saveIncome(userId, institution, parsed) {
  const keys = parsed.rows.map(r => r.dedupe_key)
  const { data: have, error: e0 } = await supabase.from('invest_income').select('dedupe_key').eq('user_id', userId).in('dedupe_key', keys.length ? keys : ['-'])
  if (e0) throw new Error(isMissingTable(e0) ? `Falta criar a tabela de proventos: rode ${PROVENTOS_SQL} no Supabase.` : e0.message)
  const known = new Set((have || []).map(h => h.dedupe_key))
  const fresh = parsed.rows.filter(r => !known.has(r.dedupe_key))
  if (fresh.length) {
    const { error } = await supabase.from('invest_income').upsert(fresh.map(r => ({ user_id: userId, institution, date: r.date, product: 'renda_variavel', asset: r.asset, kind: r.kind, quantity: r.quantity, amount: r.amount, dedupe_key: r.dedupe_key })), { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true })
    if (error) throw error
  }
  let statementId = null
  if (parsed.start && parsed.end) {
    const { data } = await supabase.from('invest_statements').upsert({ user_id: userId, institution, kind: 'conta_corrente', start_date: parsed.start, end_date: parsed.end, final_total: parsed.total }, { onConflict: 'user_id,institution,kind,start_date,end_date' }).select('id').maybeSingle()
    statementId = data?.id || null
  }
  return { read: parsed.rows.length, inserted: fresh.length, total: parsed.total, statementId }
}

// Converte o resultado da leitura (IA) em linhas do banco e grava, sem duplicar
export async function saveInvestStatement(userId, institution, parsed) {
  if (parsed.kind === 'conta_corrente') return saveIncome(userId, institution, incomeFromParsed(parsed))
  const res = { movements: 0, positions: 0 }
  if (parsed.kind === 'movimentacoes') {
    const rows = (parsed.movements || []).map(m => ({ ...m, asset: normalizeAsset(m.product, m.asset), currency: m.currency || 'BRL' }))
    const keys = movementKeys(institution, rows)
    const { data: stRow } = await supabase.from('invest_statements').upsert({ user_id: userId, institution, kind: 'movimentacoes', start_date: parsed.start_date, end_date: parsed.end_date, initial_total: parsed.initial_total, final_total: parsed.final_total }, { onConflict: 'user_id,institution,kind,start_date,end_date' }).select('id').maybeSingle()
    res.statementId = stRow?.id || null
    if (rows.length) {
      const { error } = await supabase.from('invest_movements').upsert(rows.map((r, i) => ({
        user_id: userId, institution, date: r.date, product: r.product, asset: r.asset, code: r.code || null, quantity: r.quantity,
        amount: r.amount, currency: r.currency, iof_pct: r.iof_pct, ir_pct: r.ir_pct, net_amount: r.net_amount, dedupe_key: keys[i],
      })), { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true })
      if (error) throw error
      res.movements = rows.length
    }
  } else {
    const date = parsed.end_date
    const items = (parsed.positions || []).map(it => {
      const group = it.product === 'renda_fixa' ? 'CDB Pós DI Liquidez Diária' : normalizeAsset(it.product, it.asset_group || it.asset)
      return { ...it, asset_group: group, asset: it.product === 'renda_fixa' ? (it.code || it.asset) : group }
    })
    const keys = positionKeys(institution, date, items)
    const { data: stRow } = await supabase.from('invest_statements').upsert({ user_id: userId, institution, kind: 'posicao', start_date: date, end_date: date, final_total: parsed.final_total }, { onConflict: 'user_id,institution,kind,start_date,end_date' }).select('id').maybeSingle()
    res.statementId = stRow?.id || null
    await supabase.from('invest_positions').delete().eq('user_id', userId).eq('institution', institution).eq('snapshot_date', date)
    if (items.length) {
      const { error } = await supabase.from('invest_positions').insert(items.map((it, i) => ({
        user_id: userId, institution, snapshot_date: date, product: it.product, asset_group: it.asset_group, asset: it.asset, code: it.code || null,
        application_date: it.application_date || null, maturity_date: it.maturity_date || null, quantity: it.quantity, invested: it.invested,
        gross: it.gross, net: it.net, rate: it.rate || null, dedupe_key: keys[i],
      })))
      if (error) throw error
      res.positions = items.length
    }
  }
  return res
}

const r2 = v => Math.round(Number(v || 0) * 100) / 100

// Confere a leitura com os totais impressos no extrato
export function checkInvestStatement(d) {
  // extrato da conta: não há totais impressos para conferir; vale se achou proventos
  if (d.kind === 'conta_corrente') return { ok: (d.income || []).length > 0, lines: [], periodYield: null }
  const lines = []
  const sum = (arr, f) => r2(arr.reduce((a, x) => a + f(x), 0))
  for (const t of d.class_totals || []) {
    const label = `${PRODUCTS[t.product]?.label || t.product} · ${t.direction === 'entrada' ? 'entradas' : t.direction === 'saida' ? 'saídas' : 'total'}`
    let computed
    if (t.direction === 'posicao') computed = sum((d.positions || []).filter(p => p.product === t.product), p => Number(p.gross))
    else computed = sum((d.movements || []).filter(m => m.product === t.product && (m.currency || 'BRL') === t.currency && (t.direction === 'entrada' ? m.amount > 0 : m.amount < 0)), m => Math.abs(m.amount))
    lines.push({ label, currency: t.currency, printed: r2(t.amount), computed, ok: Math.abs(computed - r2(t.amount)) < 0.01 })
  }
  if (d.kind === 'posicao' && d.final_total != null) {
    const computed = sum(d.positions || [], p => Number(p.gross))
    lines.push({ label: 'Total da posição', currency: 'BRL', printed: r2(d.final_total), computed, ok: Math.abs(computed - r2(d.final_total)) < 0.01 })
  }
  let periodYield = null
  if (d.kind === 'movimentacoes' && d.initial_total != null && d.final_total != null) {
    const flows = sum((d.movements || []).filter(m => (m.currency || 'BRL') === 'BRL'), m => Number(m.amount))
    periodYield = r2(d.final_total - d.initial_total - flows)
  }
  return { ok: lines.length > 0 && lines.every(l => l.ok), lines, periodYield }
}

// Envia o PDF ou o texto do extrato ao servidor (leitura pela IA)
export async function parseInvestDoc({ file, text }, onStage = () => {}) {
  const { API_BASE } = await import('./supabase.js')
  onStage('reading')
  const { uploadPayload } = await import('./docUpload.js')
  const doc = file ? await uploadPayload(file) : null   // PDF ou imagens
  const { data: { session } } = await supabase.auth.getSession()
  onStage('sending')
  const res = await fetch(API_BASE + '/api/invest/parse', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
    body: JSON.stringify(file ? doc : { text }),
  })
  let body = null; try { body = await res.json() } catch {}
  if (!res.ok) throw new Error(body?.error || `Falha na leitura (${res.status}).`)
  return body.data
}

// ── Integração com o cadastro de investimentos (tabela investments, usada também pelas Metas) ──
// Cada ativo do extrato vira uma linha em investments com esta instituição; o nome do ativo identifica a linha.
export const SYNC_INSTITUTION = { inter: 'Inter · extrato' }
export const isSyncedInvestment = inv => Object.values(SYNC_INSTITUTION).includes(inv.institution)

function investmentType(product, asset, snapshotDate) {
  if (product === 'renda_variavel') return 'stocks'
  if (product === 'previdencia') return 'long_term'
  if (product === 'tesouro') {
    const y = +(/20\d\d/.exec(asset) || [])[0], now = +String(snapshotDate).slice(0, 4)
    if (!y) return 'mid_term'
    return y - now <= 1 ? 'short_term' : y - now <= 5 ? 'mid_term' : 'long_term'
  }
  return 'short_term' // CDB de liquidez diária e time deposit
}

// Linhas que o cadastro deve ter, a partir da última posição e do histórico de movimentações
export function syncedRows(institution, positions, movements, snapshotDate) {
  const groups = new Map()
  for (const p of positions.filter(p => p.institution === institution)) {
    const k = p.asset_group || p.asset
    const g = groups.get(k) || { name: k, product: p.product, invested: 0, hasInvested: true, gross: 0, start: null }
    if (p.invested == null || Number(p.invested) === 0) g.hasInvested = false; else g.invested += Number(p.invested)
    g.gross += Number(p.gross || 0)
    if (p.application_date && (!g.start || p.application_date < g.start)) g.start = p.application_date
    groups.set(k, g)
  }
  return [...groups.values()].map(g => {
    const mv = movements.filter(m => m.institution === institution && m.product === g.product && m.asset === g.name && (m.currency || 'BRL') === 'BRL')
    // sem valor aplicado na posição (ações, previdência): usa aportes − resgates do histórico
    const invested = g.hasInvested ? g.invested : Math.max(0, mv.reduce((a, m) => a + Number(m.amount), 0))
    const start = g.start || mv.map(m => m.date).sort()[0] || null
    return { name: g.name, type: investmentType(g.product, g.name, snapshotDate), institution: SYNC_INSTITUTION[institution] || INSTITUTIONS[institution] || institution, initial_amount: r2(invested), current_amount: r2(g.gross), start_date: start, status: 'active' }
  })
}

// Extrato de movimentações mais novo que a última posição: o patrimônio final dele é o valor mais atual.
// A carteira detalhada continua vindo da posição; a diferença entra como uma linha de ajuste até chegar uma posição nova.
export function newerMovement(institution, statements, positions, snapshotDate) {
  if (!snapshotDate || !statements?.length) return null
  const pos = r2(positions.filter(p => p.institution === institution).reduce((a, p) => a + Number(p.gross || 0), 0))
  if (!(pos > 0)) return null
  // só vale um extrato que COBRE a data da posição (começa antes dela e termina depois): aí o patrimônio final dele é da carteira toda.
  // Extrato curto, só dos dias seguintes, pode trazer um "patrimônio" parcial. Valor muito diferente da posição (±25%) também fica de fora.
  const mv = statements.filter(x => x.institution === institution && x.kind === 'movimentacoes' && x.end_date > snapshotDate && x.start_date && x.start_date <= snapshotDate
      && Number(x.final_total) > 0 && Math.abs(Number(x.final_total) - pos) / pos <= 0.25)
    .sort((a, b) => a.end_date < b.end_date ? 1 : -1)[0]
  if (!mv) return null
  const final = r2(Number(mv.final_total))
  return { date: mv.end_date, final, pos, diff: r2(final - pos) }
}
export const ADJUST_PREFIX = 'Atualização pelo extrato de movimentações'

// Cria/atualiza as linhas em investments; ativo que saiu da carteira fica encerrado (nunca é apagado, pode estar ligado a uma meta)
// evita duas sincronizações ao mesmo tempo (a segunda inseriria as mesmas linhas de novo)
let syncing = null
export async function syncInvestments(...args) {
  let waited = false
  while (syncing) { waited = true; await syncing.catch(() => {}) }
  if (waited) args[5] = null   // a lista passada já está velha: busca de novo
  syncing = syncInvestmentsNow(...args)
  try { return await syncing } finally { syncing = null }
}
async function syncInvestmentsNow(userId, institution, positions, movements, snapshotDate, allInvestments = null, statements = null) {
  const inst = SYNC_INSTITUTION[institution]
  if (!inst || !snapshotDate) return { inserted: 0, updated: 0 }
  // allInvestments: linhas de investments já buscadas pela página (evita consultar de novo)
  let existing = allInvestments ? allInvestments.filter(i => i.institution === inst) : null
  if (!existing) {
    const { data, error } = await supabase.from('investments').select('*').eq('user_id', userId).eq('institution', inst)
    if (error) return { inserted: 0, updated: 0 }
    existing = data
  }
  const want = syncedRows(institution, positions, movements, snapshotDate)
  // movimentações depois da posição: uma linha com a diferença (aportes e rendimento ainda sem posição detalhada)
  const nm = newerMovement(institution, statements, positions, snapshotDate)
  if (nm && Math.abs(nm.diff) >= 0.01) {
    const net = r2(movements.filter(m => m.institution === institution && m.date > snapshotDate && m.date <= nm.date && (m.currency || 'BRL') === 'BRL').reduce((a, m) => a + Number(m.amount), 0))
    want.push({ name: ADJUST_PREFIX, type: 'short_term', institution: inst, initial_amount: Math.max(0, net), current_amount: nm.diff, start_date: snapshotDate, status: 'active' })
  }
  // uma linha por nome; cópias repetidas (de sincronizações antigas simultâneas) são zeradas e encerradas
  const byName = new Map(), extras = []
  for (const e of existing || []) {
    const cur = byName.get(e.name)
    if (!cur) { byName.set(e.name, e); continue }
    const keepNew = cur.status === 'closed' && e.status !== 'closed'
    extras.push(keepNew ? cur : e); if (keepNew) byName.set(e.name, e)
  }
  let inserted = 0, updated = 0
  const errors = []
  for (const w of want) {
    const e = byName.get(w.name); byName.delete(w.name)
    if (!e) { const { error } = await supabase.from('investments').insert({ user_id: userId, ...w }); if (error) errors.push(error.message); else inserted++; continue }
    const diff = ['type', 'initial_amount', 'current_amount', 'start_date', 'status'].some(k => String(e[k] ?? '') !== String(w[k] ?? '') && !(typeof w[k] === 'number' && Math.abs(Number(e[k]) - w[k]) < 0.005))
    if (diff) { const { error } = await supabase.from('investments').update({ type: w.type, initial_amount: w.initial_amount, current_amount: w.current_amount, start_date: w.start_date, status: 'active' }).eq('id', e.id); if (error) errors.push(error.message); else updated++ }
  }
  for (const e of [...byName.values(), ...extras]) {
    if (e.status !== 'closed' || Number(e.current_amount) !== 0) {
      let { error } = await supabase.from('investments').update({ current_amount: 0, status: 'closed' }).eq('id', e.id)
      // se o banco recusar o status, ao menos zera o valor (não conta mais no total)
      if (error) ({ error } = await supabase.from('investments').update({ current_amount: 0 }).eq('id', e.id))
      if (error) errors.push(error.message); else updated++
    }
  }
  return { inserted, updated, errors }
}
