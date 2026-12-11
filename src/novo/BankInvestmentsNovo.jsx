import React, { useCallback, useEffect, useRef, useState } from 'react'
import { totals } from '../lib/overview.js'
import ImportProgress, { useImportProgress } from '../components/ImportProgress.jsx'
import { pickUpload } from '../lib/docUpload.js'
import { attachmentConfig, uploadInvestPdf } from '../lib/attachments.js'
import InvestReconcileModal from '../components/InvestReconcileModal.jsx'
import RendimentosNovo from './RendimentosNovo.jsx'
import { snapshotsOf, patrimonyPoints, monthSeries, milestoneAlerts } from '../lib/investMonthly.js'
import InvestMovementsNovo from './InvestMovementsNovo.jsx'
import { MagicSheet, MagicSummary, magicBar } from './MagicFiisNovo.jsx'
import { magicNumbers, tickerKey } from '../lib/magicNumber.js'
import { usePageBlocks, BlocksEditor } from './PageBlocks.jsx'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { fmt, MONTHS } from '../lib/format.js'
import { splitContribution } from '../lib/rebalance.js'
import { parseInterAccountCsv } from '../lib/proventos.js'
import { PRODUCTS, INSTITUTIONS, saveIncome, loadInvest, nextPeriod, monthlyFlows, periodReturn, checkInvestStatement, parseInvestDoc, saveInvestStatement, syncInvestments, newerMovement } from '../lib/invest.js'

const dmy = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—'
const r2 = v => Math.round(Number(v || 0) * 100) / 100
const pct = (a, b) => b ? `${((a / b - 1) * 100).toFixed(2).replace('.', ',')}%` : ''

const Svg = ({ d, size = 18, w = 2 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const ICON = {
  bank: <><path d="M3 22h18" /><path d="M6 18v-7M10 18v-7M14 18v-7M18 18v-7" /><path d="m12 2 8 5H4z" /></>,
  file: <><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z" /><path d="M14 2v4a2 2 0 0 0 2 2h4" /><path d="M12 18v-6M9 15l3-3 3 3" /></>,
  cal: <><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></>,
  chev: <path d="m9 18 6-6-6-6" />,
  down: <path d="m6 9 6 6 6-6" />,
  check: <path d="M20 6 9 17l-5-5" />,
  alert: <><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /><path d="M12 9v4M12 17h.01" /></>,
  trend: <><path d="m22 7-8.5 8.5-5-5L2 17" /><path d="M16 7h6v6" /></>,
}
export const tile = (d, color, size = 38) => (
  <span style={{ width: size, height: size, borderRadius: 12, background: color + '1f', color, display: 'inline-grid', placeItems: 'center', flexShrink: 0 }}><Svg d={d} size={Math.round(size * 0.52)} /></span>
)

// Investimentos vindos dos extratos do banco — visual novo (o clássico continua em components/BankInvestments.jsx)
const INV_BLOCKS = [
  { id: 'total', label: 'Total em investimentos' }, { id: 'import', label: 'Banco e importação de extratos' },
  { id: 'rendimento', label: 'Rendimento' }, { id: 'carteira', label: 'Carteira' },
  { id: 'aportes', label: 'Aportes: extrato x Transações' }, { id: 'movimentacoes', label: 'Movimentações' },
]
// top: bloco "Total em investimentos" (vem de InvestmentsNovo) para entrar na mesma ordem
// Marco do patrimônio (50 mil, 100 mil…) e "mês da mágica": grava o aviso no sininho uma vez só (tag única)
async function notifyMilestones(userId, r) {
  try {
    const snaps = snapshotsOf(r.allPositions || [])
    const alerts = milestoneAlerts(patrimonyPoints(snaps, r.statements, r.movements), monthSeries(r.statements, r.movements, snaps, r.income || []))
    for (const f of magicNumbers(r.positions || [], r.income || []).filter(f => f.reached))
      alerts.push({ kind: 'invest_milestone', tag: `fii-magico-${f.ticker}`, title: `🎯 ${f.ticker} chegou no número mágico!`, body: `Com ${f.qty} cotas, o rendimento do mês (${f.monthly.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}) já compra uma cota nova (${f.price.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}).` })
    if (!alerts.length) return
    const rows = alerts.map(a => ({ user_id: userId, created_at: new Date().toISOString(), ...a, target: { tab: 'investments', params: a.tag.startsWith('fii-') ? { tab: 'investimentos' } : { tab: 'investimentos', rend: 'mes' } } }))
    const { data } = await supabase.from('notifications').upsert(rows, { onConflict: 'user_id,tag', ignoreDuplicates: true }).select('id')
    if (data?.length) window.dispatchEvent(new Event('notif-changed'))
  } catch { /* central de notificações ainda não criada: sem aviso */ }
}

export default function BankInvestmentsNovo({ user, onSynced, top = null, openRend = null }) {
  const s = makeS()
  const blocks = usePageBlocks('investimentos', INV_BLOCKS)
  const box = (r = 18) => ({ background: T.surface, borderRadius: r, boxShadow: s.shadow, border: 'none' })
  const head = { fontSize: 13, fontWeight: 600, color: T.muted }
  const btnP = { height: 42, borderRadius: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '0 16px', fontWeight: 600, fontSize: 14, border: 'none', background: T.brand, color: '#fff', cursor: 'pointer', fontFamily: 'inherit' }
  const btnS = { ...box(12), height: 42, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '0 16px', fontWeight: 600, fontSize: 14, color: T.text, cursor: 'pointer', fontFamily: 'inherit' }
  const [st, setSt] = useState({ loading: true })
  const [open, setOpen] = useState({})
  const [syncErr, setSyncErr] = useState('')
  // número mágico dos FIIs (Carteira › Renda Variável)
  const [magicBasis, setMagicBasis] = useState(() => { try { return localStorage.getItem('magic-basis') === 'avg' ? 'avg' : 'last' } catch { return 'last' } })
  const pickMagicBasis = b => { setMagicBasis(b); try { localStorage.setItem('magic-basis', b) } catch {} }
  const [magicSel, setMagicSel] = useState(null)
  const [showRend, setShowRend] = useState(false)   // false | 'inv' | 'mes'
  // aviso do sininho leva direto à aba "Por mês" de Rendimentos
  useEffect(() => { if (openRend) setShowRend('mes') }, [openRend])
  const [txByMonth, setTxByMonth] = useState({})
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')           // aviso depois de salvar (PDF guardado no Drive ou não)
  const [driveCfg, setDriveCfg] = useState(null)
  useEffect(() => { attachmentConfig().then(setDriveCfg).catch(() => setDriveCfg(null)) }, [])
  const [preview, setPreview] = useState(null)
  const [showHelp, setShowHelp] = useState(false)
  const fileRef = useRef(null)
  // proporção alvo por classe (user_profiles.invest_targets) e o aporte do mês para a sugestão de onde aportar
  const [targets, setTargets] = useState(null)        // { classe: % } ou null
  const [editT, setEditT] = useState(null)            // edição dos percentuais
  const [aporte, setAporte] = useState(null)          // null = usa a sobra prevista do mês; '' = campo apagado (aporte 0)
  const [month, setMonth] = useState(null)            // { leftover, invested: [lançamentos de investimento do mês] }
  const [showInv, setShowInv] = useState(false)
  const [tMsg, setTMsg] = useState('')

  const load = useCallback(async () => {
    const [r, { data: periods }, { data: txs }, invRes] = await Promise.all([
      loadInvest(user.id),
      supabase.from('monthly_periods').select('id, year, month').eq('user_id', user.id),
      supabase.from('transactions').select('period_id, amount_actual').eq('user_id', user.id).eq('type', 'investment'),
      supabase.from('investments').select('*').eq('user_id', user.id),
    ])
    supabase.from('user_profiles').select('invest_targets').eq('id', user.id).maybeSingle().then(({ data, error }) => { if (!error && data?.invest_targets) setTargets(data.invest_targets) })
    setSt({ loading: false, ...r })
    if (!r.ready) return
    notifyMilestones(user.id, r)
    const pm = new Map((periods || []).map(p => [p.id, `${p.year}-${String(p.month).padStart(2, '0')}`]))
    // sobra prevista do mês atual (receitas − despesas − investimentos, com os pendentes), como "Quanto sobra" na Visão geral
    const now = new Date(), cur = (periods || []).find(p => p.year === now.getFullYear() && p.month === now.getMonth() + 1)
    if (cur) supabase.from('transactions').select('id, description, type, amount_actual, status').eq('user_id', user.id).eq('period_id', cur.id)
      .then(({ data }) => { const list = data || []; setMonth({ leftover: totals(list).leftover, invested: list.filter(t => t.type === 'investment') }) })
    else setMonth({ leftover: 0, invested: [] })
    const acc = {}
    for (const t of txs || []) { const k = pm.get(t.period_id); if (k) acc[k] = r2((acc[k] || 0) + Number(t.amount_actual || 0)) }
    setTxByMonth(acc)
    if (r.lastPos) {
      const res = await syncInvestments(user.id, r.lastPos.institution, r.positions, r.movements, r.lastPos.end_date, invRes.error ? null : invRes.data || [], r.statements)
      if (res.inserted || res.updated) onSynced?.()
      setSyncErr(res.errors?.length ? res.errors[0] : '')
    }
  }, [user.id, onSynced])
  useEffect(() => { load() }, [load])

  const prog = useImportProgress()
  const readFile = async () => {
    setError(''); setBusy('lendo')
    try {
      const data = await parseInvestDoc({ file }, st => {
        if (st === 'reading') prog.stage(5, file?.images ? 'Preparando as imagens…' : 'Preparando o arquivo…')
        if (st === 'sending') prog.stage(15, 'A IA está lendo o extrato…', 88)
      })
      prog.stage(93, 'Conferindo os totais…')
      // guarda o arquivo original para mandar o PDF ao Google Drive depois de salvar
      setPreview({ data, check: checkInvestStatement(data), file: file && !file.images && /pdf/i.test(file.type || file.name) ? file : null })
      setFile(null)
      prog.done()
    } catch (e) { setError(e.message); prog.stop() }
    setBusy('')
  }
  const incomeMsg = r => `Conta corrente: ${r.read} proventos de renda variável no extrato (${fmt(r.total)}) · ${r.inserted ? `${r.inserted} ${r.inserted === 1 ? 'novo salvo' : 'novos salvos'}` : 'todos já estavam salvos'}.`
  // extrato da conta corrente (CSV): só os proventos da renda variável entram; o arquivo vai ao Drive como os outros extratos
  const importIncome = async f => {
    setError(''); setNote(''); setPreview(null); setFile(null); setBusy('proventos'); prog.stage(10, 'Lendo o extrato da conta corrente…', 40)
    try {
      const parsed = parseInterAccountCsv(await f.text())
      if (!parsed.rows.length) throw new Error('Nenhum provento de renda variável (Crédito Evento B3) neste extrato.')
      prog.stage(45, 'Salvando os proventos…', 75)
      const r = await saveIncome(user.id, 'inter', parsed)
      let msg = incomeMsg(r)
      if (r.statementId && driveCfg?.configured && driveCfg?.connected) {
        prog.stage(80, 'Guardando o CSV no Google Drive…', 90)
        try { await uploadInvestPdf(r.statementId, f, null, 'text/csv'); msg += ' CSV guardado no Google Drive em Patrimônio › Investimentos.' }
        catch (e2) { msg += ' O CSV não foi guardado no Drive: ' + e2.message }
      }
      setNote(msg); await load(); prog.done()
    } catch (e) { setError(e.message || 'Erro ao importar os proventos.'); prog.stop() }
    setBusy('')
  }
  const [reconcile, setReconcile] = useState(null)   // data final do extrato importado → abre a conferência com Transações
  const confirmSave = async () => {
    setBusy('salvando'); setError(''); prog.stage(20, 'Salvando as movimentações…', 85)
    try {
      const saved = await saveInvestStatement(user.id, preview.data.institution || 'inter', preview.data)
      const conta = preview.data.kind === 'conta_corrente'
      setNote(conta ? incomeMsg(saved) : '')
      // PDF do extrato → Google Drive em Patrimônio › Investimentos (se o Drive estiver ligado); falha aqui não desfaz a importação
      if (preview.file && saved.statementId && driveCfg?.configured && driveCfg?.connected) {
        prog.stage(80, 'Guardando o PDF no Google Drive…', 88)
        try { await uploadInvestPdf(saved.statementId, preview.file); setNote(n => (n ? n + ' ' : '') + 'PDF guardado no Google Drive em Patrimônio › Investimentos.') }
        catch (e2) { setNote(n => (n ? n + ' ' : '') + 'O extrato foi importado, mas o PDF não foi guardado no Drive: ' + e2.message) }
      }
      prog.stage(90, 'Atualizando a carteira…')
      // extrato de movimentações: confere os investimentos lançados à mão com os aportes encontrados
      if (preview.data.kind === 'movimentacoes' && preview.data.end_date) setReconcile(preview.data.end_date)
      setPreview(null); await load(); prog.done()
    } catch (e) { setError(e.message || 'Erro ao salvar.'); prog.stop() }
    setBusy('')
  }

  if (st.loading) return top
  if (!st.ready) return (<div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>{top}
    <div style={{ ...box(), padding: 16, fontSize: 13, color: T.muted2 }}>Para ver os investimentos dos extratos do banco, rode o arquivo <code>supabase/2026-11-investimentos.sql</code> no SQL Editor do Supabase.</div></div>
  )

  const { statements, movements, positions, lastPos } = st
  const next = nextPeriod(statements, 'inter')
  const upToDate = !!next.from && next.from > next.to          // já importou as movimentações até hoje
  const dm = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`
  const total = r2(positions.reduce((a, p) => a + Number(p.gross), 0))
  const nm = lastPos ? newerMovement(lastPos.institution, statements, positions, lastPos.end_date) : null   // movimentações mais novas que a posição
  const byClass = Object.keys(PRODUCTS).map(k => ({ k, items: positions.filter(p => p.product === k) })).filter(c => c.items.length)
  // Onde aportar: aporte do mês (planejado em Transações, ou o valor digitado) dividido para chegar perto do alvo
  const ymNow = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` })()
  const planned = txByMonth[ymNow] || 0   // investimentos já lançados (já têm destino: ficam fora da sugestão)
  // o que dá para aportar: a sobra prevista do mês (pode ser ajustada); valores aceitos: 2400, 2.400,50, 2400.5
  const parseBR = v => { const t = String(v).trim(); const n = /,/.test(t) || /^\d{1,3}(\.\d{3})+$/.test(t) ? parseFloat(t.replace(/\./g, '').replace(',', '.')) : parseFloat(t); return n > 0 ? n : 0 }
  const brNum = v => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const leftover = Math.max(0, month?.leftover || 0)
  const aporteVal = aporte === null ? leftover : parseBR(aporte)
  // com movimentações mais novas que a posição: soma em cada classe o que entrou/saiu depois dela; o resto (rendimento) fica numa linha à parte
  const mvAfter = nm ? movements.filter(m => m.date > lastPos.end_date && m.date <= nm.date && (m.currency || 'BRL') === 'BRL') : []
  const classDelta = k => r2(mvAfter.filter(m => m.product === k).reduce((a, m) => a + Number(m.amount || 0), 0))
  const magicList = magicNumbers(positions, st.income || [], { basis: magicBasis })
  const magicBy = Object.fromEntries(magicList.map(f => [f.ticker, f]))
  const classVal = Object.fromEntries(byClass.map(c => [c.k, Math.max(0, r2(c.items.reduce((a, p) => a + Number(p.gross), 0) + classDelta(c.k)))]))
  const cTotal = nm ? nm.final : total
  const cRest = nm ? r2(cTotal - Object.values(classVal).reduce((a, v) => a + v, 0)) : 0
  const tSum = targets ? Object.values(targets).reduce((a, v) => a + Number(v || 0), 0) : 0
  const split = targets && tSum > 0 ? splitContribution(classVal, targets, aporteVal) : null
  const saveTargets = async () => {
    const t = Object.fromEntries(Object.entries(editT).map(([k, v]) => [k, Math.max(0, parseFloat(String(v).replace(',', '.')) || 0)]).filter(([, v]) => v > 0))
    const sum = Object.values(t).reduce((a, v) => a + v, 0)
    if (sum && Math.abs(sum - 100) > 0.01 && !confirm(`Os percentuais somam ${sum.toFixed(1).replace('.', ',')}%, não 100%. Salvar assim mesmo? (o cálculo usa a proporção entre eles)`)) return
    const { error } = await supabase.from('user_profiles').upsert({ id: user.id, invest_targets: sum ? t : null })
    if (error) { setTMsg(/invest_targets/.test(error.message) ? 'Falta rodar no Supabase: alter table user_profiles add column if not exists invest_targets jsonb;' : 'Não consegui salvar: ' + error.message); return }
    setTargets(sum ? t : null); setEditT(null); setTMsg('')
  }
  const known = positions.filter(p => p.invested != null)
  const knownInv = r2(known.reduce((a, p) => a + Number(p.invested), 0)), knownGross = r2(known.reduce((a, p) => a + Number(p.gross), 0))
  // último arquivo guardado de cada documento (posição, movimentações, conta corrente)
  const DOCS = [['posicao', 'Posição'], ['movimentacoes', 'Movimentações'], ['conta_corrente', 'Conta corrente · proventos']]
  const lastDocs = DOCS.map(([k, label]) => ({ label, doc: statements.filter(x => x.kind === k && x.web_link).sort((a, b) => String(a.created_at || '') < String(b.created_at || '') ? 1 : -1)[0] })).filter(d => d.doc)
  const movStatements = statements.filter(x => x.kind === 'movimentacoes').sort((a, b) => a.start_date < b.start_date ? -1 : 1)
  const histYield = movStatements.reduce((a, x) => a + (periodReturn(x, movements) || 0), 0)
  const firstStart = movStatements[0]?.start_date
  const flows = monthlyFlows(movements).slice(-12).reverse()
  const contrib = asset => r2(movements.filter(m => m.asset === asset && Number(m.amount) > 0).reduce((a, m) => a + Number(m.amount), 0))
  const toggle = k => setOpen(o => ({ ...o, [k]: !o[k] }))

  const stat = (label, value, sub, color) => (
    <div style={{ background: T.bg, borderRadius: 12, padding: 10, minWidth: 0 }}>
      <div style={{ fontSize: 11.5, color: T.muted, fontWeight: 500 }}>{label}</div>
      <div style={{ ...s.mono, fontSize: 14, fontWeight: 600, color: color || T.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: T.muted, marginTop: 2, lineHeight: 1.35 }}>{sub}</div>}
    </div>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {blocks.render({
        total: top,
        import: (
      <div style={{ ...box(), padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {tile(ICON.bank, '#ea580c')}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14.5, fontWeight: 600, color: T.text }}>{INSTITUTIONS.inter}</div>
            <div style={{ fontSize: 12.5, color: T.muted }}>{nm ? <>movimentações até <b style={{ color: T.text, fontWeight: 600 }}>{dmy(nm.date)}</b></> : lastPos ? <>posição em <b style={{ color: T.text, fontWeight: 600 }}>{dmy(lastPos.end_date)}</b></> : 'nenhum extrato ainda'}</div>
          </div>
          <span style={{ ...s.mono, fontSize: 14.5, fontWeight: 600, color: T.text }}>{lastPos ? fmt(nm ? nm.final : total) : ''}</span>
        </div>
        {syncErr && (
          <div style={{ fontSize: 12, color: T.red, lineHeight: 1.45, background: T.red + '14', borderRadius: 12, padding: '9px 12px' }}>
            Não consegui atualizar o total em investimentos com este extrato: {syncErr}
          </div>
        )}
        {nm && (
          <div style={{ fontSize: 12, color: T.muted2, lineHeight: 1.45, background: T.bg, borderRadius: 12, padding: '9px 12px' }}>
            Total atualizado pelo extrato de movimentações de <b style={{ color: T.text, fontWeight: 600 }}>{dmy(nm.date)}</b>. A carteira detalhada (classes e aplicações) ainda é da posição de <b style={{ color: T.text, fontWeight: 600 }}>{dmy(lastPos.end_date)}</b>: importe o <b style={{ color: T.text, fontWeight: 600 }}>extrato de posição</b> para atualizá-la.
          </div>
        )}
        {lastDocs.length > 0 && (
          <div style={{ background: T.bg, borderRadius: 12, padding: '4px 12px' }}>
            <div style={{ fontSize: 11.5, color: T.muted, padding: '6px 0 2px' }}>Últimos documentos guardados · Google Drive › Patrimônio › Investimentos</div>
            {lastDocs.map(({ label, doc }, i) => { const csv = /\.csv$/i.test(doc.file_name || ''); return (
              <a key={doc.id} href={doc.web_link} target="_blank" rel="noreferrer" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', padding: '8px 0', borderTop: i ? `1px solid ${T.border}` : 'none' }}>
                <span style={{ fontSize: 10, fontWeight: 700, color: csv ? T.green : T.red, background: (csv ? T.green : T.red) + '14', borderRadius: 7, width: 34, height: 28, display: 'grid', placeItems: 'center', flexShrink: 0 }}>{csv ? 'CSV' : 'PDF'}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 11.5, color: T.muted }}>{label}</span>
                  <span style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: T.text, overflowWrap: 'anywhere' }}>{doc.file_name}</span>
                </span>
                <span style={{ fontSize: 12, fontWeight: 600, color: T.brand, flexShrink: 0 }}>Abrir ↗</span>
              </a>
            ) })}
          </div>
        )}
        <button onClick={() => fileRef.current?.click()} disabled={!!busy} style={{ ...btnP, width: '100%', opacity: busy ? 0.6 : 1 }}><Svg d={ICON.file} />Importar extrato</button>
        {/* posição, movimentações ou conta corrente (proventos): PDF, foto ou o CSV da conta, que é lido aqui mesmo, sem IA */}
        <input ref={fileRef} type="file" accept="application/pdf,image/*,.csv,text/csv" multiple aria-label="Arquivo do extrato" style={{ display: 'none' }} onChange={e => {
          const list = [...(e.target.files || [])]; const csv = list.find(x => /\.csv$/i.test(x.name) || /csv/i.test(x.type))
          if (csv) { e.target.value = ''; importIncome(csv); return }
          const f = pickUpload(e.target.files); e.target.value = ''; if (f) { setFile(f); setPreview(null); setError(''); setNote('') }
        }} />
        <button onClick={() => setShowHelp(v => !v)} style={{ display: 'flex', alignItems: 'center', gap: 10, background: T.bg, border: 'none', borderRadius: 12, padding: '10px 12px', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left', color: T.text }}>
          <span style={{ color: T.brand, display: 'inline-flex' }}><Svg d={ICON.cal} size={17} /></span>
          <span style={{ flex: 1, fontSize: 13 }}>{upToDate ? <>Movimentações em dia <span style={{ color: T.muted }}>(até hoje)</span></> : <>Próximo extrato: <b style={{ fontWeight: 600 }}>{next.from ? dm(next.from) : 'início'}</b> até <b style={{ fontWeight: 600 }}>hoje</b></>}</span>
          <span style={{ color: T.muted, display: 'inline-flex', transform: showHelp ? 'rotate(180deg)' : 'none' }}><Svg d={ICON.down} size={16} /></span>
        </button>
        {showHelp && (
          <div style={{ fontSize: 12.5, color: T.muted2, lineHeight: 1.55, padding: '0 4px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {upToDate ? <span>Você já importou as movimentações até hoje. Amanhã aparece o próximo período.</span> : <>
            <span>Peça ao Inter estes 2 extratos e importe um de cada vez:</span>
            <span>1. <b style={{ color: T.text, fontWeight: 600 }}>Extrato de movimentações</b><br />
              Data inicial: <b style={{ color: T.text, fontWeight: 600 }}>{next.from ? dmy(next.from) : 'o início dos seus investimentos'}</b><br />
              Data final: <b style={{ color: T.text, fontWeight: 600 }}>{dmy(next.to)}</b> (hoje)</span>
            <span>2. <b style={{ color: T.text, fontWeight: 600 }}>Extrato de posição</b> (posição consolidada)<br />
              Data: <b style={{ color: T.text, fontWeight: 600 }}>{dmy(next.to)}</b> (hoje)</span>
            </>}
            <span style={{ color: T.muted }}>{next.last ? `Você já importou as movimentações até ${dmy(next.last)}, por isso o próximo começa no dia seguinte. ` : ''}Não tem prazo: se importar em outro dia, a data final é sempre o dia em que você pedir o extrato. Dias repetidos não duplicam.</span>
          </div>
        )}
        {file && !busy && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span style={{ fontSize: 13, color: T.text, overflowWrap: 'anywhere' }}>{file.name} <span style={{ color: T.muted }}>· {Math.max(1, Math.round(file.size / 1024))} KB</span></span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => setFile(null)} style={{ ...btnS, flex: 1 }}>Cancelar</button>
              <button onClick={readFile} style={{ ...btnP, flex: 1 }}>Confirmar e ler</button>
            </div>
          </div>
        )}
        <ImportProgress progress={prog.progress} hint={busy === 'lendo' ? 'Costuma levar de 10 a 40 segundos.' : null} />
        {error && <div style={{ fontSize: 12.5, color: T.red, background: T.red + '1a', padding: '9px 12px', borderRadius: 12 }}>{error}</div>}
        {note && <div style={{ fontSize: 12.5, color: /não foi/.test(note) ? '#b45309' : T.muted2, background: T.bg, padding: '9px 12px', borderRadius: 12 }}>{note}</div>}
        {preview && (
          <div style={{ background: T.bg, borderRadius: 14, padding: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 13.5, fontWeight: 600, color: T.text }}>
              {preview.data.kind === 'conta_corrente' ? `Conta corrente de ${dmy(preview.data.start_date)} a ${dmy(preview.data.end_date)} · ${(preview.data.income || []).length} proventos de renda variável · ${fmt((preview.data.income || []).reduce((a, i) => a + Number(i.amount || 0), 0))}`
                : preview.data.kind === 'movimentacoes' ? `Movimentações de ${dmy(preview.data.start_date)} a ${dmy(preview.data.end_date)} · ${preview.data.movements.length} lançamentos` : `Posição em ${dmy(preview.data.end_date)} · ${preview.data.positions.length} aplicações · ${fmt(preview.data.final_total)}`}
            </div>
            {preview.check.lines.map((l, i) => (
              <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'flex-start', fontSize: 12.5, color: l.ok ? T.green : T.yellow }}>
                <span style={{ display: 'inline-flex', marginTop: 1 }}><Svg d={l.ok ? ICON.check : ICON.alert} size={14} w={2.4} /></span>
                <span>{l.label}: {l.currency === 'USD' ? `US$ ${l.computed.toFixed(2)}` : fmt(l.computed)}{l.ok ? '' : ` (extrato: ${fmt(l.printed)})`}</span>
              </div>
            ))}
            {preview.data.kind === 'conta_corrente' && (() => {
              const by = {}; for (const i of preview.data.income || []) { const k = String(i.asset).toUpperCase().replace(/^([A-Z]{4}\d{1,2})F$/, '$1'); by[k] = (by[k] || 0) + Number(i.amount || 0) }
              const list = Object.entries(by).sort((a, b) => b[1] - a[1])
              return list.length ? <div style={{ fontSize: 12.5, color: T.muted2, lineHeight: 1.5 }}>{list.map(([k, v]) => `${k} ${fmt(v)}`).join(' · ')}</div>
                : <div style={{ fontSize: 12.5, color: T.yellow }}>Nenhum provento de renda variável encontrado neste extrato.</div>
            })()}
            {preview.check.periodYield != null && <div style={{ fontSize: 12.5, color: T.muted2 }}>Rendimento no período: <b style={{ color: T.text, fontWeight: 600 }}>{fmt(preview.check.periodYield)}</b></div>}
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <button onClick={() => setPreview(null)} style={{ ...btnS, flex: 1 }}>Descartar</button>
              <button onClick={confirmSave} disabled={!!busy} style={{ ...btnP, flex: 1 }}>{preview.check.ok ? 'Salvar' : 'Salvar mesmo assim'}</button>
            </div>
          </div>
        )}
      </div>
        ),
        rendimento: !lastPos ? (
        <div style={{ ...box(), padding: '24px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, textAlign: 'center' }}>
          {tile(ICON.trend, T.muted)}
          <div style={{ fontSize: 13, color: T.muted }}>Nenhum extrato de posição importado ainda.</div>
        </div>
        ) : (
          <div style={{ ...box(), padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={head}>Rendimento</div>
            <div style={{ display: 'grid', gridTemplateColumns: movStatements.length > 0 ? 'repeat(2, minmax(0,1fr))' : '1fr', gap: 8 }}>
              {stat('Tesouro e CDB', fmt(knownGross - knownInv), `${pct(knownGross, knownInv)} sobre ${fmt(knownInv)}`, knownGross - knownInv >= 0 ? T.green : T.red)}
              {movStatements.length > 0 && stat('No histórico', fmt(histYield), firstStart ? `desde ${MONTHS[+firstStart.slice(5, 7) - 1]}/${firstStart.slice(0, 4)}, sem os aportes` : '', histYield >= 0 ? T.green : T.red)}
            </div>
            {/* distribuição por classe */}
            <div>
              <div style={{ display: 'flex', height: 8, borderRadius: 999, overflow: 'hidden', gap: 2, marginBottom: 10 }}>
                {byClass.map(c => <div key={c.k} style={{ width: `${(classVal[c.k] / cTotal) * 100}%`, background: PRODUCTS[c.k].color }} />)}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px' }}>
                {byClass.map(c => { const v = classVal[c.k]; return (
                  <span key={c.k} style={{ fontSize: 12, color: T.muted2 }}><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: PRODUCTS[c.k].color, marginRight: 5 }} />{PRODUCTS[c.k].label} <b style={{ color: T.text, fontWeight: 600 }}>{((v / cTotal) * 100).toFixed(1).replace('.', ',')}%</b></span>
                ) })}
              </div>
            </div>
            <button onClick={() => setShowRend('inv')} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%', border: 'none', borderRadius: 12, padding: '11px 12px', background: T.brand + '1f', color: T.brand, fontSize: 13.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
              Ver rendimentos por investimento e por mês <Svg d={ICON.chev} size={16} />
            </button>
          </div>
        ),
        carteira: lastPos ? (
          <div style={{ ...box(), overflow: 'hidden' }}>
            <div style={{ ...head, padding: '14px 16px 6px', display: 'flex', justifyContent: 'space-between' }}><span>Carteira</span><span style={{ ...s.mono, color: T.text }}>{fmt(cTotal)}</span></div>
            {nm && <div style={{ padding: '0 16px 8px', fontSize: 12, color: T.muted, lineHeight: 1.45 }}>Posição de {dmy(lastPos.end_date)} + movimentações até {dmy(nm.date)}. O detalhe de cada aplicação ainda é o da posição.</div>}
            {/* proporção alvo e quanto aportar em cada classe no mês */}
            <div style={{ padding: '4px 16px 12px' }}>
              {editT ? (
                <div style={{ background: T.bg, borderRadius: 12, padding: 12 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: T.text, marginBottom: 8 }}>Proporção alvo da carteira</div>
                  {byClass.map(c => (
                    <div key={c.k} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '5px 0' }}>
                      <span style={{ width: 8, height: 8, borderRadius: 4, background: PRODUCTS[c.k].color, flexShrink: 0 }} />
                      <span style={{ flex: 1, fontSize: 13.5, color: T.text }}>{PRODUCTS[c.k].label} <span style={{ color: T.muted, fontSize: 12 }}>· hoje {cTotal ? ((classVal[c.k] / cTotal) * 100).toFixed(1).replace('.', ',') : 0}%</span></span>
                      <input aria-label={`Alvo ${PRODUCTS[c.k].label}`} inputMode="decimal" value={editT[c.k] ?? ''} onChange={e => setEditT({ ...editT, [c.k]: e.target.value })} placeholder="0" style={{ ...s.input, width: 70, textAlign: 'right', padding: '8px 10px' }} />
                      <span style={{ fontSize: 13, color: T.muted }}>%</span>
                    </div>
                  ))}
                  {(() => { const sum = Object.values(editT).reduce((a, v) => a + (parseFloat(String(v).replace(',', '.')) || 0), 0); return <div style={{ fontSize: 12, color: Math.abs(sum - 100) < 0.01 ? T.green : '#d97706', marginTop: 6 }}>Soma: {sum.toFixed(1).replace('.', ',')}%{Math.abs(sum - 100) < 0.01 ? ' ✓' : ' (o ideal é 100%)'}</div> })()}
                  {tMsg && <div style={{ fontSize: 12, color: T.red, marginTop: 6 }}>{tMsg}</div>}
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    <button onClick={saveTargets} style={{ ...btnP, height: 38, flex: 1 }}>Salvar</button>
                    <button onClick={() => { setEditT(null); setTMsg('') }} style={{ ...btnS, height: 38, flex: 1 }}>Cancelar</button>
                  </div>
                  <div style={{ fontSize: 11.5, color: T.muted, marginTop: 8, lineHeight: 1.45 }}>Os percentuais são escolha sua; o app só calcula onde aportar para chegar mais perto deles, sem vender nada.</div>
                </div>
              ) : targets ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 13, color: T.muted }}>Aporte do mês</span>
                  <input aria-label="Aporte do mês" inputMode="decimal" value={aporte === null ? (leftover ? brNum(leftover) : '') : aporte} placeholder="0,00" onChange={e => setAporte(e.target.value)} style={{ ...s.input, width: 120, padding: '8px 10px', ...s.mono }} />
                  <button onClick={() => setEditT(Object.fromEntries(byClass.map(c => [c.k, targets[c.k] != null ? String(targets[c.k]) : ''])))} style={{ background: 'none', border: 'none', color: T.brand, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', padding: 0, marginLeft: 'auto' }}>Proporção alvo</button>
                  <div style={{ flexBasis: '100%', fontSize: 11.5, color: T.muted, lineHeight: 1.4 }}>{aporte === null ? (leftover ? 'Sobra prevista do mês (receitas − despesas − investimentos já lançados). É uma previsão: ajuste se for guardar parte.' : month ? 'Sem sobra prevista neste mês. Digite quanto vai aportar.' : 'Calculando a sobra do mês…') : <button onClick={() => setAporte(null)} style={{ background: 'none', border: 'none', padding: 0, color: T.muted, fontSize: 11.5, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'underline' }}>Voltar à sobra prevista ({fmt(leftover)})</button>}</div>
                  {month?.invested?.length > 0 && (
                    <div style={{ flexBasis: '100%', fontSize: 11.5, color: T.muted, lineHeight: 1.4 }}>
                      <button onClick={() => setShowInv(v => !v)} aria-expanded={showInv} style={{ background: 'none', border: 'none', padding: 0, color: T.muted, fontSize: 11.5, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
                        Já direcionado em Transações neste mês: <b style={{ color: T.text }}>{fmt(planned)}</b> em {month.invested.length} {month.invested.length === 1 ? 'investimento' : 'investimentos'} (fora da sugestão) {showInv ? '▴' : '▾'}
                      </button>
                      {showInv && <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>{month.invested.map(t => <span key={t.id}>• {t.description} · {fmt(Number(t.amount_actual || 0))}{t.status === 'paid' ? ' ✓' : ''}</span>)}</div>}
                    </div>
                  )}
                </div>
              ) : (
                <button onClick={() => setEditT(Object.fromEntries(byClass.map(c => [c.k, ''])))} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, background: T.bg, border: 'none', borderRadius: 12, padding: '10px 12px', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left', color: T.text }}>
                  <span style={{ flex: 1, fontSize: 13 }}><b style={{ fontWeight: 600 }}>Definir proporção alvo</b><span style={{ display: 'block', fontSize: 12, color: T.muted }}>e ver quanto aportar em cada classe no mês</span></span>
                  <span style={{ color: T.muted, display: 'inline-flex' }}><Svg d={ICON.chev} size={16} /></span>
                </button>
              )}
            </div>
            {byClass.map(c => {
              const cv = classVal[c.k]
              const color = PRODUCTS[c.k].color
              const groups = [...new Set(c.items.map(p => p.asset_group))].map(g => ({ g, items: c.items.filter(p => p.asset_group === g) }))
              return (
                <div key={c.k} style={{ borderTop: `1px solid ${T.border}` }}>
                  <button onClick={() => toggle(c.k)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '11px 16px', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
                    {tile(ICON.trend, color)}
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 14.5, fontWeight: 500, color: T.text }}>{PRODUCTS[c.k].label}</span>
                      <span style={{ display: 'block', fontSize: 12.5, color: T.muted }}>{groups.length} {groups.length === 1 ? 'ativo' : 'ativos'} · {((cv / cTotal) * 100).toFixed(1).replace('.', ',')}%{targets && !editT ? <> de <b style={{ color: T.text, fontWeight: 600 }}>{String(Number(targets[c.k] || 0)).replace('.', ',')}%</b> alvo</> : ''}</span>
                      {split && !editT && aporteVal > 0 && <span style={{ display: 'inline-block', marginTop: 3, fontSize: 11.5, fontWeight: 600, borderRadius: 999, padding: '1px 8px', color: split[c.k] > 0 ? T.brand : T.muted, background: (split[c.k] > 0 ? T.brand : T.muted) + '1a' }}>{split[c.k] > 0 ? `aportar ${fmt(split[c.k])}` : (targets[c.k] ? 'acima do alvo' : 'sem alvo')}</span>}
                    </span>
                    <span style={{ ...s.mono, fontSize: 14.5, fontWeight: 600, color: T.text }}>{fmt(cv)}</span>
                    <span style={{ color: T.muted, display: 'inline-flex', transform: open[c.k] ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}><Svg d={ICON.chev} size={16} /></span>
                  </button>
                  {open[c.k] && c.k === 'renda_variavel' && <div style={{ background: T.bg }}><MagicSummary list={magicList} basis={magicBasis} onBasis={pickMagicBasis} /></div>}
                  {open[c.k] && groups.map(({ g, items }) => {
                    const gv = r2(items.reduce((a, p) => a + Number(p.gross), 0))
                    const gi = items.every(p => p.invested != null) ? r2(items.reduce((a, p) => a + Number(p.invested), 0)) : null
                    const gk = c.k + '|' + g
                    const qty = c.k === 'renda_variavel' ? items.reduce((a, p) => a + Number(p.quantity || 0), 0) : null
                    const expandable = (items.length > 1 || c.k === 'previdencia') && c.k !== 'renda_variavel'
                    const mf = c.k === 'renda_variavel' ? magicBy[tickerKey(g)] : null
                    return (
                      <div key={gk} style={{ background: T.bg }}>
                        <button onClick={() => mf ? setMagicSel(mf.ticker) : toggle(gk)} aria-label={mf ? `Número mágico de ${g}` : undefined} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px 10px 66px', background: 'none', border: 'none', borderTop: `1px solid ${T.border}`, cursor: expandable || mf ? 'pointer' : 'default', fontFamily: 'inherit', textAlign: 'left' }}>
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <span style={{ display: 'block', fontSize: 13.5, color: T.text, overflowWrap: 'anywhere' }}>{g}</span>
                            <span style={{ display: 'block', fontSize: 12, color: T.muted, lineHeight: 1.4 }}>
                              {qty != null ? `${qty} cotas` : `${items.length} ${items.length === 1 ? 'aplicação' : 'aplicações'}`}
                              {gi != null ? ` · aplicado ${fmt(gi)} · ${pct(gv, gi)}` : ''}
                              {c.k === 'previdencia' ? ` · contribuições ${fmt(contrib(g))}` : ''}
                              {mf ? <span style={{ color: mf.reached ? T.green : '#f59e0b' }}> · {mf.reached ? '🎯 ' : ''}mágico {mf.qty}/{mf.magic}</span> : ''}
                              {mf && <span style={{ display: 'block' }}>{magicBar(mf.progress, mf.reached, 6)}<span style={{ fontSize: 11.5 }}>{mf.reached ? `rende ${fmt(mf.monthly)}/mês · uma cota custa ${fmt(mf.price)}` : `faltam ${mf.missing} ${mf.missing === 1 ? 'cota' : 'cotas'} · ${fmt(mf.cost)}`}</span></span>}
                            </span>
                          </span>
                          <span style={{ ...s.mono, fontSize: 13.5, fontWeight: 600, color: T.text }}>{fmt(gv)}</span>
                          {expandable && <span style={{ color: T.muted, display: 'inline-flex', transform: open[gk] ? 'rotate(90deg)' : 'none' }}><Svg d={ICON.chev} size={14} /></span>}
                        </button>
                        {open[gk] && items.length > 0 && c.k !== 'renda_variavel' && items.map(p => (
                          <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px 8px 80px', borderTop: `1px dashed ${T.border}`, fontSize: 12 }}>
                            <span style={{ flex: 1, minWidth: 0, color: T.muted2, lineHeight: 1.45 }}>
                              {p.code && c.k === 'renda_fixa' ? <span style={{ color: T.text }}>{p.code} · </span> : null}
                              {p.application_date ? `aplicado em ${dmy(p.application_date)}` : ''}{p.maturity_date ? ` · vence ${dmy(p.maturity_date)}` : ''}
                              {p.invested != null ? <span style={{ display: 'block' }}>aplicado {fmt(p.invested)} · {pct(p.gross, p.invested)}{p.net != null ? ` · líquido ${fmt(p.net)}` : ''}</span> : null}
                            </span>
                            <span style={{ ...s.mono, color: T.text }}>{fmt(p.gross)}</span>
                          </div>
                        ))}
                      </div>
                    )
                  })}
                </div>
              )
            })}
            {Math.abs(cRest) >= 0.01 && (
              <div style={{ borderTop: `1px solid ${T.border}`, display: 'flex', alignItems: 'center', gap: 12, padding: '11px 16px' }}>
                {tile(ICON.trend, T.muted)}
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 14.5, fontWeight: 500, color: T.text }}>{cRest > 0 ? 'Rendimento' : 'Ajuste'} até {dm(nm.date)}</span>
                  <span style={{ display: 'block', fontSize: 12.5, color: T.muted }}>pelo extrato de movimentações</span>
                </span>
                <span style={{ ...s.mono, fontSize: 14.5, fontWeight: 600, color: T.text }}>{fmt(cRest)}</span>
                <span style={{ width: 16 }} />
              </div>
            )}
          </div>
        ) : null,
        aportes: flows.length > 0 ? (
        <div style={{ ...box(), overflow: 'hidden' }}>
          <div style={{ padding: '14px 16px 8px' }}>
            <div style={head}>Aportes: extrato x Transações</div>
            <div style={{ fontSize: 12, color: T.muted, marginTop: 3, lineHeight: 1.45 }}>Aporte líquido do mês no extrato (aplicações − resgates) comparado com os lançamentos de investimento em Transações.</div>
          </div>
          {flows.map(f => {
            const lanc = txByMonth[f.month] || 0
            const ok = Math.abs(lanc - f.net) < 1
            return (
              <div key={f.month} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderTop: `1px solid ${T.border}`, fontSize: 12.5 }}>
                <span style={{ width: 52, color: T.text, fontWeight: 600 }}>{MONTHS[+f.month.slice(5) - 1]}/{f.month.slice(2, 4)}</span>
                <span style={{ flex: 1, color: T.muted, lineHeight: 1.45 }}>extrato <b style={{ ...s.mono, color: T.text, fontWeight: 600 }}>{fmt(f.net)}</b> · Transações <b style={{ ...s.mono, color: T.text, fontWeight: 600 }}>{fmt(lanc)}</b></span>
                <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999, color: ok ? T.green : T.yellow, background: (ok ? T.green : T.yellow) + '1a' }}>{ok ? 'Confere' : 'Diferente'}</span>
              </div>
            )
          })}
        </div>
        ) : null,
        movimentacoes: movements.length > 0 ? <InvestMovementsNovo user={user} movements={movements} statements={statements} box={box} head={head} onChanged={() => { load(); onSynced?.() }} /> : null,
      })}
      <BlocksEditor layout={blocks} />
          {magicSel && magicBy[magicSel] && <MagicSheet f={magicBy[magicSel]} basis={magicBasis} onClose={() => setMagicSel(null)} />}
          {showRend && <RendimentosNovo initialTab={showRend} positions={positions} allPositions={st.allPositions || positions} movements={movements} statements={statements} lastPos={lastPos} income={st.income || []} incomeReady={st.incomeReady} onClose={() => setShowRend(false)} />}
      {reconcile && <InvestReconcileModal user={user} endDate={reconcile} onClose={() => setReconcile(null)} onDone={() => onSynced?.()} />}
    </div>
  )
}
