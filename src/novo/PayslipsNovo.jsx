import React, { useEffect, useRef, useState } from 'react'
import { usePageBlocks, BlocksEditor } from './PageBlocks.jsx'
import { supabase } from '../lib/supabase.js'
import { T } from '../lib/theme.js'
import { fmt, MONTHS, MONTH_NAMES } from '../lib/format.js'
import Modal from '../components/Modal.jsx'
import AttachmentViewer from '../components/AttachmentViewer.jsx'
import ImportProgress, { useImportProgress } from '../components/ImportProgress.jsx'
import { ui } from './estilosNovo.jsx'
import {
  KINDS, KIND_LABEL, EXCLUSIVE, loadPayslips, payslipsForTx, parsePayslip, incomeCandidates, existingPayslip, savePayslip, deletePayslip,
  suggestRecv, moveYm, matchState, yearSummary, byMonth, lineChanges, payYm, refLabel, fileName,
} from '../lib/payslips.js'

const money = v => fmt(v)
const short = v => fmt(v).replace('R$ ', '').replace('R$ ', '')
const stateColor = k => k === 'ok' ? T.green : k === 'diff' ? T.red : '#b45309'
const useCats = userId => {
  const [cats, setCats] = useState([])
  useEffect(() => { supabase.from('categories').select('id, name, icon, type').eq('user_id', userId).then(({ data }) => setCats(data || [])) }, [userId])
  return cats
}
async function txMap(userId, list) {
  const ids = [...new Set(list.map(p => p.transaction_id).filter(Boolean))]
  if (!ids.length) return new Map()
  const { data } = await supabase.from('transactions').select('id, amount_actual, description, transaction_date, type').eq('user_id', userId).in('id', ids)
  return new Map((data || []).map(t => [String(t.id), t]))
}
async function attachmentOf(id) {
  if (!id) return null
  const { data } = await supabase.from('transaction_attachments').select('*').eq('id', id).maybeSingle()
  return data || null
}

// ───────────── Relatórios → Salário e IR ─────────────
const PAY_BLOCKS = [{ id: 'resumo', label: 'Resumo do ano' }, { id: 'pgbl', label: 'Dica de previdência (PGBL)' }, { id: 'contracheques', label: 'Contracheques' }]
export default function PayslipsNovo({ user, year }) {
  const blocks = usePageBlocks('salario', PAY_BLOCKS)
  const { s, box, primary, pill } = ui()
  const [st, setSt] = useState(null)              // { ready, list, error }
  const [txs, setTxs] = useState(new Map())
  const [open, setOpen] = useState({})            // mês → aberto
  const [showAll, setShowAll] = useState(false)
  const [queue, setQueue] = useState([])          // arquivos a importar (um por vez)
  const [detail, setDetail] = useState(null)
  const [reload, setReload] = useState(0)
  const fileRef = useRef(null)
  const cats = useCats(user.id)

  useEffect(() => {
    let alive = true
    setOpen({}); setShowAll(false)
    loadPayslips(user.id, year).then(async r => { const m = await txMap(user.id, r.list); if (alive) { setSt(r); setTxs(m) } })
    return () => { alive = false }
  }, [user.id, year, reload])

  const pick = e => { const fs = [...(e.target.files || [])]; e.target.value = ''; if (fs.length) setQueue(fs) }
  const list = st?.list || []
  const sum = yearSummary(list)
  const months = byMonth(list)
  const visible = showAll ? months : months.slice(0, 6)
  const who = sum.employers.length === 1 ? `Recebido da ${sum.employers[0].replace(/\s+(tecnologia|ltda|s\/?a|s\.a\.|eireli|me)\b.*$/i, '').replace(/\b\w+/g, w => w[0] + w.slice(1).toLowerCase())}` : 'Recebido'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <button onClick={() => fileRef.current?.click()} style={{ ...primary, height: 46, borderRadius: 14, fontSize: 15 }}>📄 Importar contracheque</button>
      <input ref={fileRef} type="file" multiple accept="application/pdf,image/*" onChange={pick} style={{ display: 'none' }} aria-label="Contracheques" />

      {!st ? <div style={{ ...box(), padding: 28, textAlign: 'center', color: T.muted, fontSize: 13 }}>Carregando…</div>
        : st.error ? <div style={{ ...box(), padding: 18, color: T.muted, fontSize: 13, lineHeight: 1.5 }}>{st.error}</div>
        : !list.length ? (
          <div style={{ ...box(), padding: 20, color: T.muted, fontSize: 13.5, lineHeight: 1.55 }}>
            <div style={{ fontSize: 15, fontWeight: 600, color: T.text, marginBottom: 6 }}>Nenhum contracheque em {year}</div>
            Importe o PDF do contracheque (salário, 13º ou PLR). A IA lê proventos e descontos, o app liga à receita do mês
            pela categoria e pelo valor líquido e guarda o PDF no Google Drive em Transações › Comprovantes › ano › mês › Receitas.
            Pode escolher vários PDFs de uma vez.
          </div>
        ) : <>
          {blocks.render({
            resumo: (
          <div style={{ ...box(), padding: 16 }}>
            <div style={{ fontSize: 13, color: T.muted, fontWeight: 500 }}>{who} em {year}</div>
            <div style={{ ...s.mono, fontSize: 26, fontWeight: 700, letterSpacing: '-0.03em', color: T.text, margin: '4px 0 2px' }}>{money(sum.gross)} <span style={{ fontSize: 13, color: T.muted, fontWeight: 500 }}>bruto</span></div>
            <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.5 }}>bruto → <b style={{ color: T.red }}>−{money(sum.deductions)}</b> descontos ({sum.pct}%) → <b style={{ color: T.green }}>{money(sum.net)}</b> líquido</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8, marginTop: 12 }}>
              {[['INSS', sum.inss], ['Imposto retido', sum.irrf], ['Outros', sum.other]].map(([l, v]) => (
                <div key={l} style={{ background: T.bg, borderRadius: 12, padding: '9px 10px', minWidth: 0 }}>
                  <div style={{ fontSize: 11, color: T.muted }}>{l}</div>
                  <div style={{ ...s.mono, fontSize: 13.5, fontWeight: 600, color: T.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{short(v)}</div>
                </div>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10 }}>
              {[['Tributáveis', 'Salário + férias', sum.trib], ['Tributação exclusiva', '13º + PLR', sum.excl]].map(([l, w, v]) => (
                <div key={l} style={{ border: `1px solid ${T.border}`, borderRadius: 12, padding: '9px 10px', fontSize: 12, color: T.muted, lineHeight: 1.45, minWidth: 0 }}>
                  {l}<br /><b style={{ color: T.text }}>{w}</b><br /><b style={{ ...s.mono, color: T.text }}>{money(v.gross)}</b> · IR {short(v.irrf)}
                </div>
              ))}
            </div>
            <div style={{ fontSize: 11.5, color: T.muted, lineHeight: 1.45, marginTop: 8 }}>
              {sum.vacation > 0 ? `Férias no ano: ${money(sum.vacation)} (dentro do salário). ` : ''}Mesmos blocos do informe de rendimentos. Pelo mês em que o dinheiro entrou.
            </div>
          </div>
            ),
            pgbl: (<>
          {sum.trib.gross > 0 && (
            <div style={{ display: 'flex', gap: 10, background: T.green + '12', border: `1px solid ${T.green}40`, borderRadius: 14, padding: 12, fontSize: 12.5, color: T.text, lineHeight: 1.45 }}>
              <span style={{ fontSize: 18 }}>💡</span>
              <span><b>PGBL:</b> com {money(sum.trib.gross)} tributáveis, aportes em PGBL até <b>{money(sum.pgbl)}</b> (12%) podem ser deduzidos no IR — só na declaração completa e para quem contribui ao INSS.</span>
            </div>
          )}
            </>),
            contracheques: (
          <div style={{ ...box(), overflow: 'hidden' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: T.muted, padding: '14px 16px 8px' }}>Contracheques <span style={{ fontWeight: 400, fontSize: 12 }}>· pelo mês do recebimento</span></div>
            {visible.map(g => {
              const states = g.items.map(p => matchState(p, txs.get(String(p.transaction_id))))
              const bad = states.filter(x => x.key !== 'ok')
              const isOpen = !!open[g.month]
              return (
                <div key={g.month} style={{ borderTop: `1px solid ${T.border}` }}>
                  <button onClick={() => setOpen(o => ({ ...o, [g.month]: !o[g.month] }))} aria-expanded={isOpen}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '12px 16px', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left', color: T.text }}>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <b style={{ display: 'block', fontSize: 14.5 }}>{MONTH_NAMES[g.month - 1]}{g.vacation && <span style={{ ...pill('#0369a1'), marginLeft: 6 }}>férias</span>}</b>
                      <span style={{ fontSize: 12, color: T.muted }}>{g.items.map(p => KIND_LABEL[p.kind].replace(' · ', ' ') + (p.ref_month && (p.ref_month !== p.month || p.ref_year !== p.year) ? ` (competência ${MONTHS[p.ref_month - 1].toLowerCase()}${p.ref_year !== p.year ? ' ' + p.ref_year : ''})` : '')).join(' · ')}</span>
                    </span>
                    <span style={{ textAlign: 'right', flexShrink: 0 }}>
                      <b style={{ ...s.mono, display: 'block', fontSize: 14 }}>{money(g.net)}</b>
                      <span style={{ fontSize: 11.5, fontWeight: 600, color: bad.length ? stateColor(bad[0].key) : T.green }}>
                        {bad.length ? `${bad[0].key === 'none' ? '⚠' : '≠'} ${bad.length} ${bad[0].key === 'none' ? 'sem receita' : 'com valor diferente'}` : g.items.length > 1 ? `✓ ${g.items.length} conferem` : '✓ confere'}
                      </span>
                    </span>
                    <span style={{ color: T.muted, fontSize: 12, transform: isOpen ? 'rotate(90deg)' : 'none', transition: 'transform .2s' }}>▶</span>
                  </button>
                  {isOpen && g.items.map((p, i) => (
                    <button key={p.id} onClick={() => setDetail(p)} style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '9px 16px 9px 28px', background: T.bg, border: 'none', borderTop: `1px solid ${T.border}`, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left', color: T.text }}>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <b style={{ display: 'block', fontSize: 13.5 }}>{KIND_LABEL[p.kind]}{p.has_vacation && <span style={{ ...pill('#0369a1'), marginLeft: 6 }}>+ férias</span>}</b>
                        <span style={{ fontSize: 11.5, color: T.muted }}>bruto {money(p.gross)}{p.ref_month && (p.ref_month !== p.month || p.ref_year !== p.year) ? ` · competência ${MONTH_NAMES[p.ref_month - 1].toLowerCase()}${p.ref_year !== p.year ? ' ' + p.ref_year : ''}` : ''}</span>
                      </span>
                      <span style={{ textAlign: 'right' }}>
                        <b style={{ ...s.mono, display: 'block', fontSize: 13.5 }}>{money(p.net)}</b>
                        <span style={{ fontSize: 11, fontWeight: 600, color: stateColor(states[i].key) }}>{states[i].label}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )
            })}
            {months.length > 6 && (
              <button onClick={() => setShowAll(v => !v)} style={{ width: '100%', padding: 12, background: 'none', border: 'none', borderTop: `1px solid ${T.border}`, color: T.muted, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit' }}>
                {showAll ? 'Mostrar menos ▴' : `Ver ${MONTHS[months[months.length - 1].month - 1].toLowerCase()} a ${MONTHS[months[6].month - 1].toLowerCase()} ▾`}
              </button>
            )}
          </div>
            ),
          })}
          <BlocksEditor layout={blocks} />
        </>}

      {queue.length > 0 && (
        <PayslipImport key={queue.length + ':' + queue[0].name} user={user} cats={cats} file={queue[0]} remaining={queue.length - 1}
          onDone={() => { setQueue(q => q.slice(1)); setReload(x => x + 1) }} onClose={() => { setQueue([]); setReload(x => x + 1) }} />
      )}
      {detail && <PayslipDetail user={user} payslip={detail} all={list} tx={txs.get(String(detail.transaction_id))} onClose={() => setDetail(null)} onDeleted={() => { setDetail(null); setReload(x => x + 1) }} />}
    </div>
  )
}

// ───────────── Importar: ler → confirmar → ligar e guardar ─────────────
export function PayslipImport({ user, cats, file, presetTx, remaining = 0, onDone, onClose }) {
  const { s, primary, pill, chip } = ui()
  const prog = useImportProgress()
  const [parsed, setParsed] = useState(null)
  const [cands, setCands] = useState(null)
  const [choice, setChoice] = useState(null)        // tx | 'new'
  const [existing, setExisting] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)

  useEffect(() => {
    let alive = true
    prog.stage(10, 'Lendo o contracheque com a IA…', 90)
    parsePayslip(file).then(async d => { const r = await suggestRecv(user.id, d).catch(() => null); if (!alive) return; prog.done(); setParsed(r ? { ...d, recv: { year: r.year, month: r.month }, recvWhy: r.why } : d) }).catch(e => { prog.stop(); alive && setErr(e.message) })
    return () => { alive = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // receitas candidatas (refaz se o tipo for corrigido)
  useEffect(() => {
    if (!parsed) return
    let alive = true
    Promise.all([incomeCandidates(user.id, parsed, cats), existingPayslip(user.id, parsed)]).then(([c, ex]) => {
      if (!alive) return
      const list = presetTx && !c.some(x => String(x.tx.id) === String(presetTx.id))
        ? [{ tx: presetTx, catOk: true, amountOk: Math.abs(Number(presetTx.amount_actual) - parsed.net) < 0.05, catName: '' }, ...c] : c
      setCands(list); setExisting(ex)
      setChoice(presetTx ? list.find(x => String(x.tx.id) === String(presetTx.id))?.tx : list[0]?.tx || 'new')
    })
    return () => { alive = false }
  }, [parsed?.kind, parsed?.recv?.year, parsed?.recv?.month, parsed?.ref_year, parsed?.ref_month, cats.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setBusy(true); setErr('')
    try {
      const r = await savePayslip({ userId: user.id, parsed, choice, cats, file, replace: existing, onStep: (step, frac) => {
        if (step === 'sending') frac == null ? prog.stage(8, 'Guardando o PDF no Drive…', 78) : prog.stage(5 + frac * 75, 'Guardando o PDF no Drive…')
        else if (step === 'saving') prog.stage(82, 'Salvando no Google Drive…', 97)
      } })
      prog.done()
      if (r.pdfNote) setResult(r); else onDone()
    } catch (e) { prog.stop(); setErr(e.message) }
    setBusy(false)
  }

  const { year, month } = parsed ? payYm(parsed) : {}
  const opt = on => ({ display: 'flex', gap: 10, alignItems: 'flex-start', width: '100%', textAlign: 'left', border: `2px solid ${on ? T.brand : T.border}`, background: on ? T.brand + '0d' : 'transparent', borderRadius: 14, padding: '10px 12px', cursor: 'pointer', fontFamily: 'inherit', color: T.text })
  const radio = on => <span style={{ width: 18, height: 18, borderRadius: '50%', border: `2px solid ${on ? T.brand : T.border}`, flexShrink: 0, marginTop: 2, display: 'grid', placeItems: 'center' }}>{on && <span style={{ width: 8, height: 8, borderRadius: '50%', background: T.brand }} />}</span>
  const line = (l, v, o = {}) => <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '3px 0', ...o }}><span style={{ color: o.fontWeight ? T.text : T.muted }}>{l}</span><span style={s.mono}>{v}</span></div>

  return (
    <Modal title={result ? 'Contracheque guardado' : parsed ? 'Contracheque lido' : 'Importar contracheque'} onClose={onClose}>
      {result ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13.5, lineHeight: 1.5 }}>
          <div>✓ Ligado à receita <b>{result.tx.description}</b>.</div>
          <div style={{ color: '#b45309' }}>{result.pdfNote}</div>
          <button onClick={onDone} style={primary}>{remaining ? `Próximo (${remaining})` : 'Ok'}</button>
        </div>
      ) : !parsed ? (
        <div>
          <div style={{ fontSize: 13, color: T.muted, overflowWrap: 'anywhere' }}>{file.name}</div>
          <ImportProgress progress={prog.progress} />
          {err && <div style={{ fontSize: 13, color: T.red, marginTop: 10 }}>{err}</div>}
          {err && <button onClick={remaining ? onDone : onClose} style={{ ...primary, marginTop: 12, width: '100%' }}>{remaining ? `Pular para o próximo (${remaining})` : 'Fechar'}</button>}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ background: T.bg, borderRadius: 14, padding: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 14, fontWeight: 600, gap: 8 }}>
              <span>{KIND_LABEL[parsed.kind]} · {refLabel(parsed)}</span>{parsed.has_vacation && <span style={pill('#0369a1')}>+ férias</span>}
            </div>
            <div style={{ marginTop: 6 }}>
              {line('Bruto', money(parsed.gross))}
              {line('Descontos', <span style={{ color: T.red }}>−{money(parsed.deductions)}</span>)}
              {line('Líquido', money(parsed.net), { fontWeight: 700 })}
            </div>
            <div style={{ fontSize: 11.5, color: T.muted, marginTop: 2 }}>
              {parsed.pay_date ? `Pago em ${parsed.pay_date.split('-').reverse().join('/')}` : 'Referência ' + refLabel(parsed).toLowerCase()}{parsed.employer ? ` · ${parsed.employer}` : ''}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: T.muted, textTransform: 'uppercase', letterSpacing: '.04em', marginBottom: 6 }}>Mês do recebimento</div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: T.bg, borderRadius: 12, padding: '4px 6px' }}>
              <button aria-label="Mês anterior" onClick={() => setParsed(p => ({ ...p, recv: moveYm(year, month, -1), recvWhy: null }))} style={{ background: 'none', border: 'none', fontSize: 20, color: T.text, cursor: 'pointer', width: 36, height: 36 }}>‹</button>
              <b style={{ fontSize: 14.5, color: T.text }}>{MONTH_NAMES[month - 1]} {year}</b>
              <button aria-label="Próximo mês" onClick={() => setParsed(p => ({ ...p, recv: moveYm(year, month, 1), recvWhy: null }))} style={{ background: 'none', border: 'none', fontSize: 20, color: T.text, cursor: 'pointer', width: 36, height: 36 }}>›</button>
            </div>
            <div style={{ fontSize: 11.5, color: T.muted, marginTop: 4, lineHeight: 1.4 }}>
              A receita e o contracheque ficam neste mês{parsed.recvWhy ? ` (${parsed.recvWhy})` : ''}.
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, fontSize: 12.5, color: T.muted }}>
              Competência:
              <button aria-label="Competência anterior" onClick={() => setParsed(p => { const r = moveYm(p.ref_year, p.ref_month, -1); return { ...p, ref_year: r.year, ref_month: r.month } })} style={{ background: T.bg, border: 'none', borderRadius: 8, width: 28, height: 28, cursor: 'pointer', color: T.text }}>‹</button>
              <b style={{ color: T.text, whiteSpace: 'nowrap' }}>{refLabel(parsed).toLowerCase()}</b>
              <button aria-label="Próxima competência" onClick={() => setParsed(p => { const r = moveYm(p.ref_year, p.ref_month, 1); return { ...p, ref_year: r.year, ref_month: r.month } })} style={{ background: T.bg, border: 'none', borderRadius: 8, width: 28, height: 28, cursor: 'pointer', color: T.text }}>›</button>
            </div>
          </div>

          <div>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: T.muted, textTransform: 'uppercase', letterSpacing: '.04em', marginBottom: 6 }}>Tipo</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {KINDS.filter(k => k !== 'outro' || parsed.kind === 'outro').map(k => <button key={k} onClick={() => setParsed(p => ({ ...p, kind: k }))} aria-pressed={parsed.kind === k} style={{ ...chip(parsed.kind === k), padding: '6px 10px', fontSize: 12 }}>{KIND_LABEL[k]}</button>)}
            </div>
          </div>

          {existing && <div style={{ fontSize: 12, color: '#b45309', lineHeight: 1.45 }}>Este contracheque já foi importado ({KIND_LABEL[existing.kind]} · {refLabel(existing)}). Guardar de novo substitui o anterior.</div>}

          <div style={{ fontSize: 11.5, fontWeight: 700, color: T.muted, textTransform: 'uppercase', letterSpacing: '.04em' }}>Ligar à receita de {MONTH_NAMES[month - 1].toLowerCase()}</div>
          {!cands ? <div style={{ fontSize: 13, color: T.muted }}>Procurando a receita…</div> : <>
            {cands.slice(0, 3).map(c => {
              const on = choice && choice !== 'new' && String(choice.id) === String(c.tx.id)
              return (
                <button key={c.tx.id} onClick={() => setChoice(c.tx)} style={opt(on)}>{radio(on)}
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <b style={{ fontSize: 14 }}>{c.tx.description}</b>
                    <span style={{ display: 'block', fontSize: 11.5, color: T.muted }}>
                      {c.catName ? `${c.catName} · ` : ''}{money(c.tx.amount_actual)}{c.tx.transaction_date ? ` · ${c.tx.transaction_date.slice(8)}/${c.tx.transaction_date.slice(5, 7)}` : ''} · {c.amountOk ? <b style={{ color: T.green }}>✓ o valor confere</b> : <b style={{ color: '#b45309' }}>valor diferente ({money(parsed.net - Number(c.tx.amount_actual))})</b>}
                    </span>
                  </span>
                </button>
              )
            })}
            <button onClick={() => setChoice('new')} style={opt(choice === 'new')}>{radio(choice === 'new')}
              <span style={{ flex: 1 }}><b style={{ fontSize: 14 }}>Criar receita nova</b>
                <span style={{ display: 'block', fontSize: 11.5, color: T.muted }}>{KIND_LABEL[parsed.kind].replace(' · ', ' ')} · {money(parsed.net)}{parsed.pay_date ? ` · ${parsed.pay_date.slice(8)}/${parsed.pay_date.slice(5, 7)}` : ''} · recebida</span>
              </span>
            </button>
          </>}

          {!file.images && <div style={{ fontSize: 11.5, color: T.muted, lineHeight: 1.45 }}>O PDF vai para o Google Drive em <b style={{ color: T.text }}>Transações › Comprovantes › {year} › {String(month).padStart(2, '0')} › Receitas</b> como “{fileName(parsed)}”.</div>}
          <ImportProgress progress={prog.progress} />
          {err && <div style={{ fontSize: 13, color: T.red }}>{err}</div>}
          <button onClick={save} disabled={busy || !cands} style={{ ...primary, height: 46, opacity: busy ? .6 : 1 }}>{busy ? 'Guardando…' : 'Ligar e guardar'}</button>
          {remaining > 0 && <div style={{ fontSize: 11.5, color: T.muted, textAlign: 'center' }}>Depois deste: mais {remaining}</div>}
        </div>
      )}
    </Modal>
  )
}

// ───────────── Detalhamento ─────────────
export function PayslipDetail({ user, payslip: p, all, tx, onClose, onDeleted }) {
  const { s, pill } = ui()
  const [list, setList] = useState(all || null)
  const [att, setAtt] = useState(null)
  const [viewing, setViewing] = useState(null)
  const [confirmDel, setConfirmDel] = useState(false)
  useEffect(() => { if (!all) loadPayslips(user.id, p.year).then(r => setList(r.list)) }, [p.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { attachmentOf(p.attachment_id).then(setAtt) }, [p.attachment_id])
  const yearList = list || [p]
  const ch = lineChanges(p, yearList)
  const prov = (p.lines || []).filter(l => l.type === 'provento'), desc = (p.lines || []).filter(l => l.type === 'desconto')
  const perMonth = Array.from({ length: 12 }, (_, i) => yearList.filter(x => x.month === i + 1).reduce((a, x) => a + Number(x.net), 0))
  const max = Math.max(...perMonth, 1)
  const ms = matchState(p, tx)
  const sec = t => <div style={{ fontSize: 11.5, fontWeight: 700, color: T.muted, textTransform: 'uppercase', letterSpacing: '.04em', margin: '12px 0 4px' }}>{t}</div>
  const row = (n, v, o = {}, key) => <div key={key} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 13, padding: '4px 0', ...o }}><span style={{ minWidth: 0 }}>{n}</span><span style={{ ...s.mono, flexShrink: 0, color: o.color }}>{v}</span></div>
  const total = (n, v, color) => row(<b>{n}</b>, <b>{v}</b>, { borderTop: `1px solid ${T.border}`, marginTop: 4, paddingTop: 6, color })
  const btn = { flex: 1, height: 42, borderRadius: 12, border: 'none', background: T.bg, color: T.text, fontWeight: 600, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit', display: 'grid', placeItems: 'center', textDecoration: 'none' }

  return (
    <Modal title={`Contracheque · ${KIND_LABEL[p.kind]}`} onClose={onClose}>
      <div style={{ fontSize: 12, color: T.muted, marginTop: -10, lineHeight: 1.5 }}>
        {refLabel(p)}{p.employer ? ` · ${p.employer}` : ''}{p.pay_date ? ` · pago em ${p.pay_date.split('-').reverse().join('/')}` : ''}<br />
        {tx ? <>ligado à receita {tx.description} </> : null}<b style={{ color: stateColor(ms.key) }}>{ms.label}</b>
        {EXCLUSIVE.has(p.kind) && <> · <span style={pill(T.muted)}>tributação exclusiva</span></>}
      </div>
      {sec('Proventos')}
      {prov.map((l, i) => row(<>{l.name}{l.reference ? <span style={{ color: T.muted }}> ({l.reference})</span> : null}</>, money(l.amount), {}, 'p' + i))}
      {total('Bruto', money(p.gross))}
      {sec('Descontos')}
      {desc.map((l, i) => row(<>{l.name}{ch.since(l) && <span style={{ ...pill('#b45309'), marginLeft: 6 }}>novo desde {ch.since(l)}</span>}</>, '−' + money(l.amount), {}, 'd' + i))}
      {total('Líquido', money(p.net), T.green)}
      {sec(`Líquido em ${p.year}`)}
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 5, height: 70, marginTop: 8 }} aria-label="Líquido por mês">
        {perMonth.map((v, i) => <div key={i} title={`${MONTHS[i]}: ${money(v)}`} style={{ flex: 1, height: `${Math.max(v ? 6 : 2, v / max * 100)}%`, borderRadius: '4px 4px 0 0', background: i + 1 === p.month ? T.brand : v ? T.brand + '55' : T.border }} />)}
      </div>
      <div style={{ display: 'flex', gap: 5, fontSize: 9.5, color: T.muted, marginTop: 3 }}>{MONTHS.map(m => <span key={m} style={{ flex: 1, textAlign: 'center' }}>{m[0]}</span>)}</div>
      {ch.notes.length > 0 && <div style={{ fontSize: 11.5, color: T.muted, marginTop: 8, lineHeight: 1.45 }}>{ch.notes.join(' · ')}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        {att ? <button onClick={() => setViewing(att)} style={btn}>Ver PDF</button> : <span style={{ ...btn, color: T.muted, fontWeight: 500, fontSize: 12.5, cursor: 'default' }}>PDF não guardado</span>}
        {att?.web_link && <a href={att.web_link} target="_blank" rel="noreferrer" style={{ ...btn, color: T.muted, fontWeight: 500 }}>Abrir no Drive ↗</a>}
      </div>
      <div style={{ marginTop: 12, textAlign: 'right' }}>
        {confirmDel ? (
          <span style={{ fontSize: 12.5, color: T.text }}>Excluir este contracheque{att ? ' e o PDF' : ''}? A receita continua.{' '}
            <button onClick={async () => { await deletePayslip(p); onDeleted() }} style={{ background: 'none', border: 'none', color: T.red, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5 }}>Excluir</button>
            <button onClick={() => setConfirmDel(false)} style={{ background: 'none', border: 'none', color: T.muted, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5 }}>Cancelar</button>
          </span>
        ) : <button onClick={() => setConfirmDel(true)} style={{ background: 'none', border: 'none', color: T.red, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5 }}>🗑 Excluir contracheque</button>}
      </div>
      <AttachmentViewer att={viewing} onClose={() => setViewing(null)} />
    </Modal>
  )
}

// ───────────── Dentro da receita (Transações → detalhe) ─────────────
export function PayslipTxBox({ user, tx, onChanged }) {
  const [st, setSt] = useState(null)
  const [file, setFile] = useState(null)
  const [detail, setDetail] = useState(null)
  const [cats, setCats] = useState([])
  const ref = useRef(null)
  const load = () => payslipsForTx(user.id, tx.id).then(setSt)
  useEffect(() => { load() }, [tx.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (file && !cats.length) supabase.from('categories').select('id, name, icon, type').eq('user_id', user.id).then(({ data }) => setCats(data || [])) }, [file]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!st?.ready || tx.type !== 'income') return null
  const link = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, color: T.brand }
  return (
    <div style={{ borderTop: `1px solid ${T.border}`, padding: '10px 0', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 }}>
        <span style={{ color: T.muted }}>Contracheque</span>
        <button onClick={() => ref.current?.click()} style={link}>📄 Importar contracheque</button>
      </div>
      {st.list.map(p => (
        <button key={p.id} onClick={() => setDetail(p)} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, background: T.bg, border: 'none', borderRadius: 10, padding: '8px 10px', cursor: 'pointer', fontFamily: 'inherit', color: T.text, fontSize: 13 }}>
          <span>{KIND_LABEL[p.kind]} · {refLabel(p)}</span><span style={{ color: T.brand, fontWeight: 600 }}>Ver detalhes ›</span>
        </button>
      ))}
      <input ref={ref} type="file" accept="application/pdf,image/*" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setFile(f) }} style={{ display: 'none' }} aria-label="Contracheque da receita" />
      {file && <PayslipImport user={user} cats={cats} file={file} presetTx={tx} onDone={() => { setFile(null); load(); onChanged?.() }} onClose={() => { setFile(null); load(); onChanged?.() }} />}
      {detail && <PayslipDetail user={user} payslip={detail} tx={tx} onClose={() => setDetail(null)} onDeleted={() => { setDetail(null); load() }} />}
    </div>
  )
}
