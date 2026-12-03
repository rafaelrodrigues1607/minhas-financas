// Contracheques (Relatórios → Salário e IR). A IA lê o PDF; o app liga à receita do mês (pela categoria
// Salário / Salário 13º / PLR e pelo valor líquido) e guarda o PDF como comprovante dessa receita no Drive
// (Transações/Comprovantes/ano/mês/Receitas). Tabela payslips (supabase/2026-12-contracheques.sql).
import { supabase, API_BASE } from './supabase.js'
import { MONTH_NAMES, MONTHS } from './format.js'
import { getPeriodId } from './cards.js'
import { attachmentConfig, uploadNamedAttachment, removeAttachment } from './attachments.js'
import { loadEmployers } from './catalog.js'

export const KINDS = ['salario', 'decimo1', 'decimo2', 'plr', 'ferias', 'outro']
export const KIND_LABEL = { salario: 'Salário', decimo1: '13º · 1ª parcela', decimo2: '13º · 2ª parcela', plr: 'PLR', ferias: 'Férias', outro: 'Outro' }
const KIND_FILE = { salario: 'Salário', decimo1: '13º 1ª parcela', decimo2: '13º 2ª parcela', plr: 'PLR', ferias: 'Férias', outro: 'Outro' }
const KIND_ORDER = Object.fromEntries(KINDS.map((k, i) => [k, i]))
// 13º e PLR: tributação exclusiva na fonte (ficam fora da base do IR anual, como no informe de rendimentos)
export const EXCLUSIVE = new Set(['decimo1', 'decimo2', 'plr'])

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204'])
const notReady = e => e && (MISSING.has(e.code) || /payslips/.test(e.message || ''))
export const SQL_HINT = 'Falta rodar o script supabase/2026-12-contracheques.sql no Supabase.'

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
const r2 = v => Math.round((Number(v) || 0) * 100) / 100
const pad = n => String(n).padStart(2, '0')

// A categoria de receita combina com o tipo do contracheque? (Salário, Salário 13º, PLR — férias entram no Salário)
export function catMatches(kind, catName) {
  const n = norm(catName)
  const decimo = /13|decimo/.test(n)
  if (kind === 'salario' || kind === 'ferias') return /salario|ferias/.test(n) && !decimo
  if (kind === 'decimo1' || kind === 'decimo2') return decimo
  if (kind === 'plr') return /\bplr\b|particip|\bppr\b/.test(n)
  return false
}

// Mês em que o dinheiro entrou (o mesmo mês da receita); sem data de pagamento, vale a competência
// (na importação, p.recv = mês do recebimento escolhido na tela, que manda sobre os outros)
export const payYm = p => p.recv ? p.recv : p.pay_date ? { year: +p.pay_date.slice(0, 4), month: +p.pay_date.slice(5, 7) } : { year: p.ref_year, month: p.ref_month }
const shiftYm = (y, m, d) => { const i = y * 12 + (m - 1) + d; return { year: Math.floor(i / 12), month: (i % 12) + 1 } }

// Mês do recebimento sugerido: a data de pagamento do contracheque; sem ela, o mesmo jeito dos anteriores do mesmo tipo
// (ex.: salário de outubro recebido em novembro); sem histórico, salário no mês seguinte e 13º/PLR no próprio mês.
export async function suggestRecv(userId, parsed) {
  if (parsed.pay_date) return { ...payYm({ pay_date: parsed.pay_date }), why: 'pela data de pagamento do contracheque' }
  const { data } = await supabase.from('payslips').select('year, month, ref_year, ref_month').eq('user_id', userId).eq('kind', parsed.kind).not('ref_year', 'is', null).order('created_at', { ascending: false }).limit(1)
  const last = data?.[0]
  if (last) {
    const off = (last.year * 12 + last.month) - (last.ref_year * 12 + last.ref_month)
    return { ...shiftYm(parsed.ref_year, parsed.ref_month, off), why: off ? 'como nos contracheques anteriores' : 'como nos contracheques anteriores (mesmo mês)' }
  }
  const off = parsed.kind === 'salario' || parsed.kind === 'ferias' ? 1 : 0
  return { ...shiftYm(parsed.ref_year, parsed.ref_month, off), why: off ? 'salário costuma entrar no mês seguinte' : 'no próprio mês de referência' }
}
export const moveYm = shiftYm
export const refLabel = p => `${MONTH_NAMES[(p.ref_month || p.month) - 1]} ${p.ref_year || p.year}`
export const fileName = p => `Contracheque - ${KIND_FILE[p.kind] || 'Outro'} - ${refLabel(p)}.pdf`

// Leitura pela IA (mesmo endereço da leitura de extratos de investimento)
export async function parsePayslip(file) {
  const { uploadPayload } = await import('./docUpload.js')
  const doc = await uploadPayload(file)
  const { data: { session } } = await supabase.auth.getSession()
  const res = await fetch(API_BASE + '/api/invest/parse', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
    body: JSON.stringify({ ...doc, doc: 'payslip' }),
  })
  let body = null; try { body = await res.json() } catch {}
  if (!res.ok) throw new Error(body?.error || `Falha na leitura (${res.status}).`)
  const d = body.data
  return { ...d, gross: r2(d.gross), deductions: r2(d.deductions), net: r2(d.net), lines: (d.lines || []).map(l => ({ ...l, amount: r2(l.amount) })) }
}

export async function loadPayslips(userId, year) {
  const { data, error } = await supabase.from('payslips').select('*').eq('user_id', userId).eq('year', year)
  if (error) return { ready: !notReady(error), list: [], error: notReady(error) ? SQL_HINT : error.message }
  return { ready: true, list: sortPayslips(data || []) }
}
export const sortPayslips = list => [...list].sort((a, b) => b.month - a.month || KIND_ORDER[a.kind] - KIND_ORDER[b.kind])

export async function payslipsForTx(userId, txId) {
  const { data, error } = await supabase.from('payslips').select('*').eq('user_id', userId).eq('transaction_id', String(txId))
  return error ? { ready: !notReady(error), list: [] } : { ready: true, list: data || [] }
}

// Receitas do mês do pagamento que podem ser deste contracheque: primeiro as da categoria certa e com o valor que confere
export async function incomeCandidates(userId, parsed, cats) {
  const { year, month } = payYm(parsed)
  const from = `${year}-${pad(month)}-01`, to = `${year}-${pad(month)}-${pad(new Date(year, month, 0).getDate())}`
  const pid = await getPeriodId(userId, year, month)
  const [{ data: a }, { data: b }, { data: used }] = await Promise.all([
    pid ? supabase.from('transactions').select('*').eq('user_id', userId).eq('period_id', pid).eq('type', 'income') : Promise.resolve({ data: [] }),
    supabase.from('transactions').select('*').eq('user_id', userId).eq('type', 'income').gte('transaction_date', from).lte('transaction_date', to),
    supabase.from('payslips').select('transaction_id, kind, ref_year, ref_month').eq('user_id', userId).eq('year', year).eq('month', month),
  ])
  const byId = new Map([...(a || []), ...(b || [])].map(t => [String(t.id), t]))
  const catName = id => (cats || []).find(c => String(c.id) === String(id))?.name || ''
  const sameDoc = u => u.kind === parsed.kind && u.ref_year === parsed.ref_year && u.ref_month === parsed.ref_month
  const taken = new Set((used || []).filter(u => !sameDoc(u)).map(u => String(u.transaction_id)))
  return [...byId.values()].filter(t => !taken.has(String(t.id))).map(t => {
    const catOk = catMatches(parsed.kind, catName(t.category_id)), amountOk = Math.abs(Number(t.amount_actual) - parsed.net) < 0.05
    return { tx: t, catOk, amountOk, catName: catName(t.category_id), score: (amountOk ? 4 : 0) + (catOk ? 2 : 0) }
  }).filter(c => c.catOk || c.amountOk).sort((x, y) => y.score - x.score)
}

// Já existe este contracheque (mesmo tipo e competência)? Importar de novo substitui.
export async function existingPayslip(userId, parsed) {
  const { data } = await supabase.from('payslips').select('*').eq('user_id', userId).eq('kind', parsed.kind).eq('ref_year', parsed.ref_year).eq('ref_month', parsed.ref_month).maybeSingle()
  return data || null
}

// Liga (ou cria a receita), guarda o PDF no Drive e grava o contracheque. Devolve { payslip, tx, pdfNote }
export async function savePayslip({ userId, parsed, choice, cats, file, replace, onStep }) {
  const { year, month } = payYm(parsed)
  let tx = choice && choice !== 'new' ? choice : null
  if (!tx) {
    const cat = (cats || []).filter(c => c.type === 'income').find(c => catMatches(parsed.kind, c.name))
    const { list: emps } = await loadEmployers(userId).catch(() => ({ list: [] }))
    const emp = parsed.employer ? emps.find(e => norm(e).split(/\s+/)[0] === norm(parsed.employer).split(/\s+/)[0]) : null
    const period_id = await getPeriodId(userId, year, month, true)
    // data do pagamento só se cair no mês do recebimento escolhido
    const date = parsed.pay_date && +parsed.pay_date.slice(0, 4) === year && +parsed.pay_date.slice(5, 7) === month ? parsed.pay_date : null
    const { data, error } = await supabase.from('transactions').insert({
      user_id: userId, period_id, type: 'income', description: KIND_LABEL[parsed.kind].replace(' · ', ' '), amount_actual: parsed.net,
      category_id: cat?.id || null, payment_method: 'bank_transfer', status: 'paid', transaction_date: date, paid_at: date, empregador: emp || null,
    }).select().single()
    if (error) throw new Error(error.message)
    tx = data
  }
  // PDF como comprovante da receita (se o Google Drive estiver ligado)
  let attachment = null, pdfNote = ''
  if (file && !file.images && /pdf/i.test(file.type || file.name || '')) {
    const cfg = await attachmentConfig()
    if (cfg?.configured && cfg?.connected) {
      try { attachment = await uploadNamedAttachment(tx, fileName(parsed), file, onStep, `${year}-${pad(month)}`) } catch (e) { pdfNote = 'O PDF não foi guardado no Drive: ' + e.message }
    } else pdfNote = 'O PDF não foi guardado: ligue o Google Drive em Configurações → Comprovantes.'
  }
  const row = {
    user_id: userId, kind: parsed.kind, year, month, ref_year: parsed.ref_year, ref_month: parsed.ref_month, pay_date: parsed.pay_date || null,
    employer: parsed.employer || null, gross: parsed.gross, deductions: parsed.deductions, net: parsed.net, inss: parsed.inss, irrf: parsed.irrf,
    has_vacation: !!parsed.has_vacation, lines: parsed.lines || [], transaction_id: String(tx.id), attachment_id: attachment?.id || null,
  }
  const { data: saved, error } = await supabase.from('payslips').insert(row).select().single()
  if (error) throw new Error(notReady(error) ? SQL_HINT : error.message)
  if (replace) await deletePayslip(replace, { keepPdf: !attachment })
  return { payslip: saved, tx, pdfNote }
}

export async function deletePayslip(p, { keepPdf = false } = {}) {
  await supabase.from('payslips').delete().eq('id', p.id)
  if (p.attachment_id && !keepPdf) await removeAttachment(p.attachment_id).catch(() => {})
}

// Situação do contracheque frente à receita ligada
export function matchState(p, tx) {
  if (!tx) return { key: 'none', label: '⚠ sem receita' }
  return Math.abs(Number(tx.amount_actual) - Number(p.net)) < 0.05 ? { key: 'ok', label: '✓ confere' } : { key: 'diff', label: '≠ valor diferente' }
}

const isVacationLine = l => l.type === 'provento' && /f[eé]rias|abono pecuni/i.test(l.name)
const sum = (xs, f) => r2(xs.reduce((a, x) => a + (Number(f(x)) || 0), 0))

// Resumo do ano (pelo mês do pagamento, como o informe de rendimentos)
export function yearSummary(list) {
  const trib = list.filter(p => !EXCLUSIVE.has(p.kind)), excl = list.filter(p => EXCLUSIVE.has(p.kind))
  const gross = sum(list, p => p.gross), deductions = sum(list, p => p.deductions), inss = sum(list, p => p.inss), irrf = sum(list, p => p.irrf)
  return {
    gross, deductions, net: sum(list, p => p.net), inss, irrf, other: r2(deductions - inss - irrf),
    pct: gross ? Math.round(deductions / gross * 100) : 0,
    trib: { gross: sum(trib, p => p.gross), irrf: sum(trib, p => p.irrf) },
    excl: { gross: sum(excl, p => p.gross), irrf: sum(excl, p => p.irrf) },
    vacation: sum(list.flatMap(p => p.lines || []).filter(isVacationLine), l => l.amount),
    employers: [...new Set(list.map(p => p.employer).filter(Boolean))],
    pgbl: r2(sum(trib, p => p.gross) * 0.12),
  }
}

// Meses (do pagamento) com os contracheques de cada um, do mais recente para o mais antigo
export function byMonth(list) {
  const m = new Map()
  for (const p of sortPayslips(list)) { if (!m.has(p.month)) m.set(p.month, []); m.get(p.month).push(p) }
  return [...m.entries()].map(([month, items]) => ({ month, items, net: sum(items, p => p.net), vacation: items.some(p => p.has_vacation) }))
}

// Linhas novas (que não existiam nos contracheques anteriores do mesmo tipo neste ano) e mudanças no salário
export function lineChanges(p, all) {
  const same = sortPayslips(all.filter(x => x.kind === p.kind)).reverse()   // do mais antigo para o mais recente
  const idx = same.findIndex(x => x.id === p.id)
  const key = l => `${l.type}|${norm(l.name)}`
  const since = {}
  if (idx > 0) for (const l of p.lines || []) {
    if (isVacationLine(l)) continue
    let i = idx; while (i > 0 && (same[i - 1].lines || []).some(x => key(x) === key(l))) i--
    if (i > 0) since[key(l)] = MONTHS[same[i].month - 1].toLowerCase()
  }
  const notes = []
  const base = x => (x.lines || []).filter(l => l.type === 'provento' && /sal[aá]rio/i.test(l.name) && !isVacationLine(l)).sort((a, b) => b.amount - a.amount)[0]?.amount
  for (let i = 1; i < same.length; i++) {
    const a = base(same[i - 1]), b = base(same[i])
    if (a && b && Math.abs(b - a) / a > 0.005) notes.push(`${b > a ? '▲ Aumento' : '▼ Redução'} de ${Math.abs(Math.round((b - a) / a * 100))}% no salário em ${MONTH_NAMES[same[i].month - 1].toLowerCase()}`)
  }
  return { since: l => since[key(l)] || null, notes }
}
