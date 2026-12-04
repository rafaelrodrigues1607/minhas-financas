import React, { useCallback, useEffect, useRef, useState } from 'react'
import ImportProgress, { useImportProgress } from './ImportProgress.jsx'
import { pickUpload } from '../lib/docUpload.js'
import InvestReconcileModal from './InvestReconcileModal.jsx'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { fmt, MONTHS } from '../lib/format.js'
import { PRODUCTS, INSTITUTIONS, loadInvest, nextPeriod, monthlyFlows, periodReturn, checkInvestStatement, parseInvestDoc, saveInvestStatement, syncInvestments } from '../lib/invest.js'

const dmy = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—'
const r2 = v => Math.round(Number(v || 0) * 100) / 100
const pct = (a, b) => b ? `${((a / b - 1) * 100).toFixed(2).replace('.', ',')}%` : ''

// Investimentos vindos dos extratos do banco: classe → ativo → aplicação, movimentações, conferência com Transações e importação mensal
export default function BankInvestments({ user, onSynced }) {
  const s = makeS()
  const [st, setSt] = useState({ loading: true })
  const [open, setOpen] = useState({})
  const [showAllMov, setShowAllMov] = useState(false)
  const [txByMonth, setTxByMonth] = useState({})
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(null)
  const fileRef = useRef(null)

  const load = useCallback(async () => {
    // extratos, posição, cadastro de investimentos e aportes de Transações, tudo de uma vez
    const [r, { data: periods }, { data: txs }, invRes] = await Promise.all([
      loadInvest(user.id),
      supabase.from('monthly_periods').select('id, year, month').eq('user_id', user.id),
      supabase.from('transactions').select('period_id, amount_actual').eq('user_id', user.id).eq('type', 'investment'),
      supabase.from('investments').select('*').eq('user_id', user.id),
    ])
    setSt({ loading: false, ...r })
    if (!r.ready) return
    const pm = new Map((periods || []).map(p => [p.id, `${p.year}-${String(p.month).padStart(2, '0')}`]))
    const acc = {}
    for (const t of txs || []) { const k = pm.get(t.period_id); if (k) acc[k] = r2((acc[k] || 0) + Number(t.amount_actual || 0)) }
    setTxByMonth(acc)
    if (r.lastPos) {
      // mantém o cadastro de investimentos (usado no total da página e nas Metas) igual à última posição
      const res = await syncInvestments(user.id, r.lastPos.institution, r.positions, r.movements, r.lastPos.end_date, invRes.error ? null : invRes.data || [], r.statements)
      if (res.inserted || res.updated) onSynced?.()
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
      setPreview({ data, check: checkInvestStatement(data) })
      setFile(null)
      prog.done()
    } catch (e) { setError(e.message); prog.stop() }
    setBusy('')
  }
  const [reconcile, setReconcile] = useState(null)   // data final do extrato importado → abre a conferência com Transações
  const confirmSave = async () => {
    setBusy('salvando'); setError(''); prog.stage(20, 'Salvando as movimentações…', 85)
    try {
      await saveInvestStatement(user.id, preview.data.institution || 'inter', preview.data)
      prog.stage(90, 'Atualizando a carteira…')
      // extrato de movimentações: confere os investimentos lançados à mão com os aportes encontrados
      if (preview.data.kind === 'movimentacoes' && preview.data.end_date) setReconcile(preview.data.end_date)
      setPreview(null); await load(); prog.done()
    } catch (e) { setError(e.message || 'Erro ao salvar.'); prog.stop() }
    setBusy('')
  }

  if (st.loading) return null
  if (!st.ready) return (
    <div style={{ ...s.card, fontSize: 13, color: T.muted2 }}>Para ver os investimentos dos extratos do banco, rode o arquivo <code>supabase/2026-11-investimentos.sql</code> no SQL Editor do Supabase.</div>
  )

  const { statements, movements, positions, lastPos } = st
  const next = nextPeriod(statements, 'inter')
  const total = r2(positions.reduce((a, p) => a + Number(p.gross), 0))
  const byClass = Object.keys(PRODUCTS).map(k => ({ k, items: positions.filter(p => p.product === k) })).filter(c => c.items.length)
  const known = positions.filter(p => p.invested != null)
  const knownInv = r2(known.reduce((a, p) => a + Number(p.invested), 0)), knownGross = r2(known.reduce((a, p) => a + Number(p.gross), 0))
  const movStatements = statements.filter(x => x.kind === 'movimentacoes').sort((a, b) => a.start_date < b.start_date ? -1 : 1)
  const histYield = movStatements.reduce((a, x) => a + (periodReturn(x, movements) || 0), 0)
  const firstStart = movStatements[0]?.start_date
  const flows = monthlyFlows(movements).slice(-12).reverse()
  const contrib = asset => r2(movements.filter(m => m.asset === asset && Number(m.amount) > 0).reduce((a, m) => a + Number(m.amount), 0))
  const toggle = k => setOpen(o => ({ ...o, [k]: !o[k] }))

  const kpi = (label, value, sub, color) => (
    <div style={{ ...s.card, padding: 14 }}>
      <div style={{ fontSize: 10, color: T.muted, textTransform: 'uppercase', letterSpacing: 1 }}>{label}</div>
      <div style={{ ...s.mono, fontSize: 18, fontWeight: 700, color: color || T.text, marginTop: 4 }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: T.muted, marginTop: 2 }}>{sub}</div>}
    </div>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Importação */}
      <div style={{ ...s.card, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: T.text }}>🏦 {INSTITUTIONS.inter}</div>
          <button onClick={() => fileRef.current?.click()} disabled={!!busy} style={s.btnP}>📄 Importar extrato (PDF ou foto)</button>
          <input ref={fileRef} type="file" accept="application/pdf,image/*" multiple style={{ display: 'none' }} onChange={e => { const f = pickUpload(e.target.files); e.target.value = ''; if (f) { setFile(f); setPreview(null); setError('') } }} />
        </div>
        <div style={{ fontSize: 12, color: T.muted2, background: T.surface2, borderRadius: 8, padding: '10px 12px', lineHeight: 1.5 }}>
          📅 <b style={{ color: T.text }}>Próxima importação — peça ao Inter:</b><br />
          1. <b>Extrato de movimentações</b> de <b style={{ color: T.text }}>{next.from ? dmy(next.from) : 'início dos investimentos'}</b> até <b style={{ color: T.text }}>{dmy(next.to)}</b><br />
          2. <b>Extrato de posição</b> (posição consolidada) de <b style={{ color: T.text }}>{dmy(next.to)}</b><br />
          <span style={{ color: T.muted }}>Importe os dois, um de cada vez. Dias repetidos não duplicam.{next.last ? ` Último período importado até ${dmy(next.last)}.` : ''}</span>
        </div>
        {file && !busy && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ flex: 1, fontSize: 13, color: T.text, overflowWrap: 'anywhere' }}>📄 {file.name} <span style={{ color: T.muted }}>· {Math.max(1, Math.round(file.size / 1024))} KB</span></span>
            <button onClick={() => setFile(null)} style={s.btnS}>Cancelar</button>
            <button onClick={readFile} style={s.btnP}>Confirmar e ler</button>
          </div>
        )}
        <ImportProgress progress={prog.progress} hint={busy === 'lendo' ? 'Costuma levar de 10 a 40 segundos.' : null} />
        {error && <div style={{ fontSize: 12, color: T.red, background: T.red + '1a', padding: '8px 12px', borderRadius: 6 }}>{error}</div>}
        {preview && (
          <div style={{ border: `1px solid ${T.border}`, borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: T.text }}>
              {preview.data.kind === 'movimentacoes' ? `Movimentações de ${dmy(preview.data.start_date)} a ${dmy(preview.data.end_date)} · ${preview.data.movements.length} lançamentos` : `Posição em ${dmy(preview.data.end_date)} · ${preview.data.positions.length} aplicações · ${fmt(preview.data.final_total)}`}
            </div>
            {preview.check.lines.map((l, i) => (
              <div key={i} style={{ fontSize: 12, color: l.ok ? T.green : T.yellow }}>{l.ok ? '✅' : '⚠️'} {l.label}: {l.currency === 'USD' ? `US$ ${l.computed.toFixed(2)}` : fmt(l.computed)}{l.ok ? '' : ` (extrato: ${fmt(l.printed)})`}</div>
            ))}
            {preview.check.periodYield != null && <div style={{ fontSize: 12, color: T.muted2 }}>Rendimento no período: <b style={{ color: T.text }}>{fmt(preview.check.periodYield)}</b></div>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
              <button onClick={() => setPreview(null)} style={s.btnS}>Descartar</button>
              <button onClick={confirmSave} disabled={!!busy} style={s.btnP}>{preview.check.ok ? 'Salvar' : 'Salvar mesmo assim'}</button>
            </div>
          </div>
        )}
      </div>

      {!lastPos ? (
        <div style={{ ...s.card, fontSize: 13, color: T.muted }}>Nenhum extrato de posição importado ainda.</div>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 10 }}>
            {kpi('Patrimônio', fmt(total), `posição em ${dmy(lastPos.end_date)}`, T.green)}
            {kpi('Rendimento (Tesouro e CDB)', fmt(knownGross - knownInv), `${pct(knownGross, knownInv)} sobre ${fmt(knownInv)} aplicados`, T.blue)}
            {movStatements.length > 0 && kpi('Rendimento no histórico', fmt(histYield), firstStart ? `desde ${MONTHS[+firstStart.slice(5, 7) - 1]}/${firstStart.slice(0, 4)}, já descontados os aportes` : '', T.yellow)}
          </div>

          {/* distribuição por classe */}
          <div style={{ ...s.card, padding: 14 }}>
            <div style={{ display: 'flex', height: 10, borderRadius: 5, overflow: 'hidden', marginBottom: 10 }}>
              {byClass.map(c => <div key={c.k} style={{ width: `${(c.items.reduce((a, p) => a + Number(p.gross), 0) / total) * 100}%`, background: PRODUCTS[c.k].color }} />)}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px' }}>
              {byClass.map(c => { const v = c.items.reduce((a, p) => a + Number(p.gross), 0); return (
                <span key={c.k} style={{ fontSize: 12, color: T.muted2 }}><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: PRODUCTS[c.k].color, marginRight: 5 }} />{PRODUCTS[c.k].label} {((v / total) * 100).toFixed(1).replace('.', ',')}%</span>
              ) })}
            </div>
          </div>

          {/* classe → ativo → aplicação */}
          <div style={{ ...s.card, padding: 0, overflow: 'hidden' }}>
            {byClass.map(c => {
              const cv = r2(c.items.reduce((a, p) => a + Number(p.gross), 0))
              const groups = [...new Set(c.items.map(p => p.asset_group))].map(g => ({ g, items: c.items.filter(p => p.asset_group === g) }))
              return (
                <div key={c.k} style={{ borderBottom: `1px solid ${T.border}` }}>
                  <button onClick={() => toggle(c.k)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px', background: PRODUCTS[c.k].color + '14', border: 'none', cursor: 'pointer', fontFamily: 'inherit' }}>
                    <span style={{ color: T.muted, width: 12 }}>{open[c.k] ? '▾' : '▸'}</span>
                    <span style={{ flex: 1, textAlign: 'left', fontSize: 13, fontWeight: 700, color: PRODUCTS[c.k].color, textTransform: 'uppercase', letterSpacing: 0.5 }}>{PRODUCTS[c.k].label}</span>
                    <span style={{ ...s.mono, fontSize: 13, color: T.text }}>{fmt(cv)}</span>
                  </button>
                  {open[c.k] && groups.map(({ g, items }) => {
                    const gv = r2(items.reduce((a, p) => a + Number(p.gross), 0))
                    const gi = items.every(p => p.invested != null) ? r2(items.reduce((a, p) => a + Number(p.invested), 0)) : null
                    const gk = c.k + '|' + g
                    const qty = c.k === 'renda_variavel' ? items.reduce((a, p) => a + Number(p.quantity || 0), 0) : null
                    return (
                      <div key={gk}>
                        <button onClick={() => toggle(gk)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px 10px 30px', background: 'transparent', border: 'none', borderTop: `1px solid ${T.border}`, cursor: 'pointer', fontFamily: 'inherit' }}>
                          <span style={{ color: T.muted, width: 12 }}>{items.length > 1 || c.k === 'previdencia' ? (open[gk] ? '▾' : '▸') : ''}</span>
                          <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                            <span style={{ display: 'block', fontSize: 13, color: T.text, overflowWrap: 'anywhere' }}>{g}</span>
                            <span style={{ display: 'block', fontSize: 11, color: T.muted }}>
                              {qty != null ? `${qty} cotas` : `${items.length} ${items.length === 1 ? 'aplicação' : 'aplicações'}`}
                              {gi != null ? ` · aplicado ${fmt(gi)} · ${pct(gv, gi)}` : ''}
                              {c.k === 'previdencia' ? ` · contribuições no histórico ${fmt(contrib(g))}` : ''}
                            </span>
                          </span>
                          <span style={{ ...s.mono, fontSize: 13, color: T.text }}>{fmt(gv)}</span>
                        </button>
                        {open[gk] && items.length > 0 && c.k !== 'renda_variavel' && items.map(p => (
                          <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px 8px 50px', borderTop: `1px dashed ${T.border}`, fontSize: 12 }}>
                            <span style={{ flex: 1, minWidth: 0, color: T.muted2 }}>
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
          </div>
        </>
      )}

      {/* conferência com Transações */}
      {flows.length > 0 && (
        <div style={{ ...s.card, padding: 14 }}>
          <div style={{ fontSize: 11, color: T.muted2, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 }}>Aportes: extrato x Transações</div>
          <div style={{ fontSize: 11, color: T.muted, marginBottom: 8 }}>Aporte líquido do mês no extrato (aplicações − resgates) comparado com os lançamentos de investimento em Transações.</div>
          {flows.map(f => {
            const lanc = txByMonth[f.month] || 0
            const ok = Math.abs(lanc - f.net) < 1
            return (
              <div key={f.month} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderTop: `1px solid ${T.border}`, fontSize: 12 }}>
                <span style={{ width: 62, color: T.muted }}>{MONTHS[+f.month.slice(5) - 1]}/{f.month.slice(2, 4)}</span>
                <span style={{ flex: 1, color: T.muted2 }}>extrato <b style={{ ...s.mono, color: T.text }}>{fmt(f.net)}</b> · Transações <b style={{ ...s.mono, color: T.text }}>{fmt(lanc)}</b></span>
                <span>{ok ? '✅' : '⚠️'}</span>
              </div>
            )
          })}
        </div>
      )}

      {/* movimentações */}
      {movements.length > 0 && (
        <div style={{ ...s.card, padding: 14 }}>
          <div style={{ fontSize: 11, color: T.muted2, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 8 }}>Movimentações ({movements.length})</div>
          {[...movements].reverse().slice(0, showAllMov ? undefined : 15).map(m => (
            <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderTop: `1px solid ${T.border}`, fontSize: 12 }}>
              <span style={{ width: 70, color: T.muted }}>{dmy(m.date)}</span>
              <span style={{ flex: 1, minWidth: 0, color: T.text, overflowWrap: 'anywhere' }}>{m.asset}<span style={{ color: T.muted }}> · {PRODUCTS[m.product]?.label}</span></span>
              <span style={{ ...s.mono, color: Number(m.amount) < 0 ? T.red : T.green, whiteSpace: 'nowrap' }}>{Number(m.amount) < 0 ? '−' : '+'}{m.currency === 'USD' ? `US$ ${Math.abs(m.amount).toFixed(2)}` : fmt(Math.abs(m.amount))}</span>
            </div>
          ))}
          {movements.length > 15 && <button onClick={() => setShowAllMov(v => !v)} style={{ ...s.btnS, marginTop: 8, padding: '6px 12px', fontSize: 12 }}>{showAllMov ? 'Mostrar menos' : `Ver todas (${movements.length})`}</button>}
        </div>
      )}
      {reconcile && <InvestReconcileModal user={user} endDate={reconcile} onClose={() => setReconcile(null)} onDone={() => onSynced?.()} />}
    </div>
  )
}
