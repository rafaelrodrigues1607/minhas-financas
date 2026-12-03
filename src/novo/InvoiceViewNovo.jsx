import React, { useState, useEffect, useRef, useCallback } from 'react'
import { catEmoji } from '../lib/catEmoji.js'
import { pickUpload } from '../lib/docUpload.js'
import InvoicePdfBox from './InvoicePdfBox.jsx'
import { attachmentConfig, uploadInvoicePdf } from '../lib/attachments.js'
import Modal from '../components/Modal.jsx'
import MonthPicker from './MonthPickerNovo.jsx'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { fmt, fmtDM, MONTHS, MONTH_NAMES } from '../lib/format.js'
import { checkInvoice, normalizeMerchant, round2, addMonths, KIND_LABEL } from '../lib/invoice.js'
import { IconFile, IconPaste, IconRepeat, IconAlert, IconBack, Badge, newStyles } from './cartoesUi.jsx'
import { detectSubscriptions, loadSubscriptionOverrides, setSubscriptionOverride, subscriptionOverride } from '../lib/subscriptions.js'
import { importedCardIds, loadInvoiceItems, loadRules, saveRule, parseInvoice, saveImportedInvoice, dueDateFor, findInvoiceTransactions, createInvoiceTransaction, matchCardByName, futureItemsLike } from '../lib/cards.js'

const monthLabel = (y, m) => `${MONTHS[m - 1]}/${y}`

// Página da fatura de um cartão em um mês: compras, conferência e importação do PDF com IA
// Fatura no visual novo (a clássica continua em components/InvoiceView.jsx)
export default function InvoiceViewNovo({ user, card, cats, year, month, setMonth, onBack, pendingFile, onPendingConsumed, pendingPaste, onPasteConsumed, onChanged }) {
  const s = makeS()
  const n = newStyles(s)
  const box = (pad = 16) => ({ ...n.box(), padding: pad })
  const [tx, setTx] = useState(null)
  const [candidates, setCandidates] = useState([])
  const [items, setItems] = useState([])
  const [prevItems, setPrevItems] = useState([])   // compras das 3 faturas anteriores (para achar assinaturas)
  const [showSubs, setShowSubs] = useState(false)
  const [loading, setLoading] = useState(true)
  const [preview, setPreview] = useState(null)
  const [pdfKey, setPdfKey] = useState(0)          // recarrega o bloco do PDF depois de importar
  const [pdfNote, setPdfNote] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [linkId, setLinkId] = useState('')
  const [acceptDiff, setAcceptDiff] = useState(false)
  const fileRef = useRef(null)
  const [selected, setSelected] = useState(null)   // PDF escolhido, aguardando confirmação
  const [pasting, setPasting] = useState(false)     // caixa para colar o texto da fatura
  const [pasted, setPasted] = useState('')
  const [progress, setProgress] = useState(null)   // { pct, label }
  const tickRef = useRef(null)

  // Barra de progresso: etapas reais + avanço gradual enquanto espera a resposta da IA
  const stage = (pct, label, cap) => {
    clearInterval(tickRef.current)
    setProgress({ pct, label })
    if (cap) tickRef.current = setInterval(() => setProgress(p => p && ({ ...p, pct: p.pct + (cap - p.pct) * 0.05 })), 300)
  }
  const endProgress = () => { clearInterval(tickRef.current); setProgress(p => p && { ...p, pct: 100 }); setTimeout(() => setProgress(null), 400) }
  useEffect(() => () => clearInterval(tickRef.current), [])
  const expenseCats = cats.filter(c => c.type === 'expense')

  const reload = useCallback(async () => {
    setLoading(true)
    const prevMonths = [1, 2, 3].map(k => addMonths(year, month, -k))
    const [{ items }, found, , ...prev] = await Promise.all([
      loadInvoiceItems(user.id, card.id, year, month),
      findInvoiceTransactions(user.id, card, year, month, cats),
      loadSubscriptionOverrides(supabase, user.id),
      ...prevMonths.map(p => loadInvoiceItems(user.id, card.id, p.year, p.month)),
    ])
    setPrevItems(prev.map(r => (r.items || []).filter(i => !i.projected)))
    setItems(items); setTx(found.linked); setCandidates(found.candidates)
    setLinkId(found.candidates[0]?.id || '')
    setLoading(false)
  }, [user.id, card.id, year, month, cats.length])
  useEffect(() => { reload() }, [reload])

  // source: { file } (PDF) ou { text } (texto colado)
  const handleSource = async source => {
    if (!source?.file && !source?.text?.trim()) return
    setSelected(null); setPasting(false); setError(''); setPreview(null); setBusy('lendo')
    try {
      const res = await parseInvoice(source, expenseCats.map(c => c.name), st => {
        if (st === 'reading') stage(5, 'Preparando o arquivo…')
        if (st === 'sending') stage(15, 'A IA está lendo a fatura…', 88)
      })
      stage(92, 'Conferindo os totais…')
      const data = res.data
      const check = checkInvoice(data)
      const dueMissing = !data.due_date
      // texto colado pode vir sem vencimento ou sem total: usa o mês aberto e a soma lida
      if (!data.due_date) data.due_date = dueDateFor(card, year, month) || `${year}-${String(month).padStart(2, '0')}-10`
      if (data.statement_total == null) data.statement_total = check.computed
      const rules = await loadRules(user.id)
      const chosen = {}
      data.items.forEach((it, i) => {
        if (!['purchase', 'fee'].includes(it.kind)) return
        chosen[i] = rules.get(normalizeMerchant(it.description)) ?? expenseCats.find(c => c.name === it.category)?.id ?? ''
      })
      // Onde salvar: lançamento do cartão no mês do vencimento (ou no mês anterior), um lançamento de cartão sem vínculo, ou um novo
      const [ty, tm] = data.due_date.split('-').map(Number)
      const prev = addMonths(ty, tm, -1)
      const options = []
      for (const { year: y, month: m } of [{ year: ty, month: tm }, prev]) {
        const f = await findInvoiceTransactions(user.id, card, y, m, cats)
        if (f.linked) options.push({ key: 'tx:' + f.linked.id, tx: f.linked, year: y, month: m, score: 3 })
        f.candidates.forEach(c => options.push({ key: 'tx:' + c.id, tx: c, year: y, month: m, score: matchCardByName(c, [card], cats) ? 2 : 0 }))
      }
      options.push({ key: 'new', year: ty, month: tm, score: 1 })
      const best = [...options].sort((a, b) => b.score - a.score)[0]
      // fatura em PDF: o arquivo vai para o Google Drive depois de salvar (Cartões › cartão › ano)
      const pdf = source.file && !source.file.images && /pdf/i.test(source.file.type || source.file.name || '') ? source.file : null
      setPreview({ data, check, cats: chosen, options, target: best.key, fromText: !!source.text, dueMissing, pdf })
      if (source.text) setPasted('')
      setAcceptDiff(false)
      endProgress()
    } catch (err) {
      setError(err.message)
      clearInterval(tickRef.current); setProgress(null)
    }
    setBusy('')
  }

  useEffect(() => {
    if (pendingFile) { setSelected(pendingFile); setPasting(false); setError(''); onPendingConsumed?.() }
  }, [pendingFile])
  useEffect(() => {
    if (pendingPaste) { setPasting(true); setSelected(null); onPasteConsumed?.() }
  }, [pendingPaste])

  const confirmImport = async () => {
    const target = preview.options.find(o => o.key === preview.target)
    // fatura do mês escolhido já importada antes: avisar que as compras serão substituídas
    try {
      if ((await importedCardIds(user.id, target.year, target.month)).has(String(card.id)) &&
        !confirm(`A fatura de ${String(target.month).padStart(2, '0')}/${target.year} deste cartão já foi importada. As compras serão substituídas pelas desta importação (as categorias já escolhidas são mantidas). Continuar?`)) return
    } catch {}
    setBusy('salvando'); setError(''); stage(10, 'Salvando os lançamentos…', 90)
    try {
      let targetTx = target.tx
      if (!targetTx) {
        const cardCat = expenseCats.find(c => /cart[aã]o/i.test(c.name))
        targetTx = await createInvoiceTransaction(user.id, card, target.year, target.month, { amount: preview.data.statement_total, dueDate: preview.data.due_date, categoryId: cardCat?.id })
      }
      const idxOf = new Map(preview.data.items.map((it, i) => [it, i]))
      await saveImportedInvoice({
        userId: user.id, cardId: card.id, period: { year: target.year, month: target.month }, data: preview.data,
        tx: targetTx,
        categoryFor: it => preview.cats[idxOf.get(it)] || null,
      })
      // PDF da fatura no Google Drive (se conectado): falhar aqui não desfaz a importação
      setPdfNote('')
      if (preview.pdf) {
        const cfgD = await attachmentConfig()
        if (cfgD.configured && cfgD.connected) {
          stage(92, 'Guardando o PDF no Google Drive…', 98)
          try { await uploadInvoicePdf(card, target.year, target.month, preview.pdf) }
          catch (e) { setPdfNote(`A fatura foi importada, mas o PDF não foi guardado no Drive: ${e.message}`) }
        }
      }
      setPreview(null)
      onChanged?.()
      setPdfKey(k => k + 1)
      if (target.year !== year || target.month !== month) setMonth(target.year, target.month)
      else await reload()
      endProgress()
    } catch (err) {
      setError(err.message || 'Erro ao salvar.')
      clearInterval(tickRef.current); setProgress(null)
    }
    setBusy('')
  }

  const linkExisting = async () => {
    if (!linkId) return
    const { error } = await supabase.from('transactions').update({ card_id: card.id }).eq('id', linkId)
    if (error) { setError(error.message); return }
    onChanged?.(); reload()
  }

  // Trocar a categoria de uma compra: pergunta se vale só para ela ou também para as próximas do mesmo estabelecimento
  const [catAsk, setCatAsk] = useState(null)   // { item, categoryId, future: [] }
  const setItemCategory = async (item, categoryId) => {
    if (!categoryId) {
      setItems(list => list.map(i => i.id === item.id ? { ...i, category_id: null } : i))
      await supabase.from('card_invoice_items').update({ category_id: null }).eq('id', item.id)
      return
    }
    setCatAsk({ item, categoryId, future: await futureItemsLike(user.id, item) })
  }
  const applyItemCategory = async future => {
    const { item, categoryId, future: list } = catAsk
    setCatAsk(null)
    setItems(xs => xs.map(i => i.id === item.id || (future && list.some(f => f.id === i.id)) ? { ...i, category_id: categoryId } : i))
    await supabase.from('card_invoice_items').update({ category_id: categoryId }).eq('id', item.id)
    if (future) {
      if (list.length) await supabase.from('card_invoice_items').update({ category_id: categoryId }).in('id', list.map(f => f.id))
      await saveRule(user.id, item.description, categoryId)   // próximas importações já vêm nesta categoria
    }
    onChanged?.()
  }

  const catSelect = (value, onChange) => (
    <select value={value || ''} onChange={e => onChange(e.target.value)} style={{ ...s.input, padding: '4px 8px', fontSize: 12, width: 'auto', maxWidth: '100%', marginTop: 6, borderRadius: 999, background: T.bg, border: 'none', color: T.muted2 }}>
      <option value="">Sem categoria</option>
      {expenseCats.map(c => <option key={c.id} value={c.id}>{catEmoji(c)} {c.name}</option>)}
    </select>
  )
  const badge = (k, N) => k && N ? <span style={{ ...n.pill(T.brand), marginLeft: 6 }}>{k}/{N}</span> : null
  const row = (key, { date, desc, n, N, amount, kind, right, dim, sub, subCtl }) => (
    <div key={key} style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '11px 16px', borderTop: `1px solid ${T.border}`, opacity: dim ? 0.55 : 1 }}>
      <span style={{ fontSize: 12, color: T.muted, width: 38, flexShrink: 0, paddingTop: 2, fontWeight: 600 }}>{date}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 500, color: T.text, overflowWrap: 'anywhere' }}>{desc}{badge(n, N)}</div>
        {sub && <div title="Assinatura: cobrada todo mês com o mesmo valor" style={{ fontSize: 12, color: T.brand, marginTop: 2, display: 'flex', alignItems: 'center', gap: 4 }}><IconRepeat /> {sub.projected ? 'assinatura prevista' : 'assinatura'}{sub.manual ? ' · marcada por você' : ''}</div>}
        {sub?.prevAmount != null && <div style={{ marginTop: 3 }}><span style={n.pill(T.yellow)}>preço mudou: era {fmt(sub.prevAmount)}</span></div>}
        {subCtl}
        {kind && kind !== 'purchase' && <div style={{ fontSize: 12, color: T.muted, marginTop: 2 }}>{KIND_LABEL[kind]}{dim ? ' · não entra como gasto' : ''}</div>}
        {right}
      </div>
      <span style={{ ...s.mono, fontSize: 14, fontWeight: 600, color: amount < 0 ? T.green : T.text, flexShrink: 0, paddingTop: 1 }}>{amount < 0 ? '−' : ''}{fmt(Math.abs(amount))}</span>
    </div>
  )
  const statusLine = (ok, text) => <div style={{ fontSize: 12.5, color: T.text, display: 'flex', gap: 8, alignItems: 'flex-start' }}><span style={{ ...n.pill(ok ? T.green : T.yellow), flexShrink: 0 }}>{ok ? 'confere' : 'atenção'}</span><span>{text}</span></div>

  // Marcar/desmarcar assinatura à mão (vale para este estabelecimento neste cartão, nesta e nas próximas faturas)
  const [, bumpSubs] = useState(0)
  const toggleSub = async (it, value) => {
    try { await setSubscriptionOverride(supabase, user.id, it, value); bumpSubs(x => x + 1); onChanged?.() }
    catch (e) { alert(/subscription_overrides|relation|schema cache/i.test(e.message || '') ? 'Falta rodar o script supabase/2026-11-assinaturas-manuais.sql no Supabase.' : 'Não consegui salvar: ' + e.message) }
  }
  const subLink = { background: 'none', border: 'none', padding: 0, color: T.muted, fontSize: 11.5, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit' }
  const subControl = (it, flag) => {
    if ((it.kind && it.kind !== 'purchase') || Number(it.installment_total) > 1 || Number(it.amount) <= 0 || (it.projected && !it.virtual)) return null
    const o = subscriptionOverride(it)
    return (
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', rowGap: 2, marginTop: 2 }}>
        {flag ? <button onClick={() => toggleSub(it, false)} style={subLink}>não é assinatura</button>
          : <button onClick={() => toggleSub(it, true)} style={subLink} title="Marcar como assinatura: entra no total de assinaturas e na previsão das próximas faturas">+ assinatura</button>}
        {o !== undefined && <button onClick={() => toggleSub(it, null)} style={subLink} title="Voltar à detecção automática">desfazer</button>}
      </div>
    )
  }

  const subs = detectSubscriptions(items.filter(i => !i.projected), prevItems)
  // Fatura ainda não importada: assinaturas da última fatura importada entram como previstas (só na tela, nada é gravado)
  const realImported = items.some(i => !i.projected)
  const projectedSubs = (() => {
    if (loading || realImported) return []
    const i = prevItems.findIndex(p => p.length > 0)
    if (i < 0) return []
    const det = detectSubscriptions(prevItems[i], prevItems.slice(i + 1))
    const target = addMonths(year, month, -1)   // compras desta fatura são do mês anterior ao vencimento
    return det.subs.map(it => {
      const d = it.purchase_date ? Math.min(+String(it.purchase_date).slice(8, 10), new Date(target.year, target.month, 0).getDate()) : null
      return { ...it, id: 'sub-' + it.id, projected: true, virtual: true, installment_number: null, installment_total: null,
        purchase_date: d ? `${target.year}-${String(target.month).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null,
        virtualSub: { prevAmount: null, projected: true } }
    })
  })()
  const shownItems = [...items, ...projectedSubs]
  const groups = shownItems.reduce((acc, it) => { const k = it.card_digits || ''; (acc[k] = acc[k] || []).push(it); return acc }, {})
  const itemsTotal = round2(shownItems.reduce((a, i) => a + Number(i.amount), 0))
  const allProjected = shownItems.length > 0 && shownItems.every(i => i.projected)
  // Fatura não importada com previsão: o lançamento do cartão em Transações acompanha o valor previsto
  const predictedTotal = !loading && !realImported && shownItems.length ? itemsTotal : null
  useEffect(() => {
    if (predictedTotal == null || !tx || tx.amount_manual || Math.abs(Number(tx.amount_actual || 0) - predictedTotal) < 0.01) return
    supabase.from('transactions').update({ amount_actual: predictedTotal }).eq('id', tx.id)
      .then(() => { setTx(t => t && t.id === tx.id ? { ...t, amount_actual: predictedTotal } : t); onChanged?.() })
  }, [predictedTotal, tx?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // Fatura de qualquer mês (passado, atual ou futuro) ainda sem importação: aviso em vermelho
  const notImported = !loading && !items.some(i => !i.projected)
  const txAmount = tx ? Number(tx.amount_actual) || 0 : null
  const diff = tx ? round2(txAmount - itemsTotal) : 0
  const goMonth = k => { const r = addMonths(year, month, k); setMonth(r.year, r.month) }

  const header = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <button onClick={onBack} style={{ ...n.link, alignSelf: 'flex-start', fontSize: 13.5, gap: 2 }}><IconBack />Cartões</button>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h2 style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em', color: T.text, display: 'flex', alignItems: 'center', gap: 12 }}><Badge card={card} size={38} /> {card.name}</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', width: '100%' }}>
          <button onClick={() => fileRef.current?.click()} disabled={!!busy} style={{ ...n.btnP, flex: 1 }}><IconFile />Importar PDF/foto</button>
          <button onClick={() => { setPasting(true); setSelected(null); setError('') }} disabled={!!busy} style={{ ...n.btnS, flex: 1 }}><IconPaste />Colar texto</button>
        </div>
        <input ref={fileRef} type="file" accept="application/pdf,image/*" multiple onChange={e => { const f = pickUpload(e.target.files); e.target.value = ''; if (f) { setSelected(f); setPasting(false); setError('') } }} style={{ display: 'none' }} />
      </div>
      {!preview && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <MonthPicker year={year} month={month} prefix="Fatura de " onChange={(y, m) => setMonth(y, m)} style={{ flex: 1 }} />
        </div>
      )}
      {selected && !busy && (
        <div style={{ ...box(), display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 13, color: T.text }}><b style={{ overflowWrap: 'anywhere' }}>{selected.name}</b> <span style={{ color: T.muted }}>· {Math.max(1, Math.round(selected.size / 1024))} KB</span></div>
          <div style={{ fontSize: 12, color: T.muted2 }}>Ler esta fatura do cartão {card.name} com IA? Você confere tudo antes de salvar.</div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button onClick={() => setSelected(null)} style={n.btnS}>Cancelar</button>
            <button onClick={() => handleSource({ file: selected })} style={n.btnP}>Confirmar e ler</button>
          </div>
        </div>
      )}
      {pasting && !busy && (
        <div style={{ ...box(), display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 13, color: T.text, fontWeight: 600 }}>Colar o texto da fatura do cartão {card.name}</div>
          <div style={{ fontSize: 12, color: T.muted2 }}>Abra a fatura no app do banco ou no leitor de PDF (inclusive as protegidas por senha), selecione todo o texto, copie e cole aqui.</div>
          <textarea value={pasted} onChange={e => setPasted(e.target.value)} rows={8} placeholder="Cole aqui o texto da fatura…" style={{ ...s.input, fontFamily: 'monospace', fontSize: 12, resize: 'vertical', minHeight: 140 }} />
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button onClick={async () => { try { const t = await navigator.clipboard.readText(); if (t) setPasted(t) } catch { setError('Não consegui ler a área de transferência. Toque e segure na caixa e escolha "Colar".') } }} style={{ ...n.btnS, height: 36, padding: '0 12px', fontSize: 12.5 }}>Colar da área de transferência</button>
            <span style={{ fontSize: 11, color: T.muted, marginLeft: 'auto' }}>{pasted.length.toLocaleString('pt-BR')} caracteres</span>
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button onClick={() => { setPasting(false); setPasted('') }} style={n.btnS}>Cancelar</button>
            <button disabled={pasted.trim().length < 20} onClick={() => handleSource({ text: pasted })} style={{ ...n.btnP, opacity: pasted.trim().length < 20 ? 0.5 : 1 }}>Ler texto com IA</button>
          </div>
        </div>
      )}
      {progress && (
        <div style={{ ...box(), display: 'flex', flexDirection: 'column', gap: 8 }} role="progressbar" aria-valuenow={Math.round(progress.pct)} aria-valuemin={0} aria-valuemax={100}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: T.text }}>
            <span>{progress.label}</span><span style={s.mono}>{Math.round(progress.pct)}%</span>
          </div>
          <div style={n.bar}>
            <div style={{ width: `${progress.pct}%`, height: '100%', background: T.brand, borderRadius: 999, transition: 'width .3s ease' }} />
          </div>
          {busy === 'lendo' && <div style={{ fontSize: 11, color: T.muted }}>Costuma levar de 10 a 30 segundos.</div>}
        </div>
      )}
      {error && <div style={{ color: T.red, fontSize: 12.5, background: T.red + '1a', padding: '10px 12px', borderRadius: 12 }}>{error}</div>}
    </div>
  )

  if (preview) {
    const { data, check, options } = preview
    const [dy, dm] = data.due_date.split('-').map(Number)
    const target = options.find(o => o.key === preview.target)
    const counted = data.items.filter(i => ['purchase', 'fee', 'credit'].includes(i.kind)).length
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {header}
        <div style={{ ...box(), display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 14, color: T.text, fontWeight: 600 }}>{data.bank} · vence {fmtDM(data.due_date)}/{dy}{preview.dueMissing ? ' (estimado)' : ''} · {check.missingTotal ? `soma lida ${fmt(data.statement_total)}` : fmt(data.statement_total)}</div>
          {check.missingTotal
            ? statusLine(false, `O texto não traz o total da fatura, então não deu para conferir. Soma das linhas lidas: ${fmt(check.computed)}.`)
            : statusLine(check.ok, check.ok ? `Leitura confere com o total da fatura (${fmt(check.printed)})` : `A soma lida (${fmt(check.computed)}) não bate com o total impresso (${fmt(check.printed)}). Diferença: ${fmt(check.diff)}`)}
          {preview.dueMissing && statusLine(false, `O texto não traz o vencimento; considerei a fatura de ${MONTH_NAMES[month - 1]}/${year}.`)}
          {check.nextInvoice && statusLine(check.nextInvoice.ok, `Próxima fatura (parcelas): ${fmt(check.nextInvoice.computed)}${check.nextInvoice.ok ? ' — igual ao previsto pelo banco' : ` — banco prevê ${fmt(check.nextInvoice.printed)}`}`)}
          {check.remaining && statusLine(check.remaining.ok, `Parcelas a vencer: ${fmt(check.remaining.computed)}${check.remaining.ok ? ' — igual ao informado pelo banco' : ` — banco informa ${fmt(check.remaining.printed)}`}`)}
        </div>
        <div style={{ ...box(), display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label style={s.label}>Lançamento em Transações</label>
          <select style={s.input} value={preview.target} onChange={e => setPreview(p => ({ ...p, target: e.target.value }))}>
            {options.map(o => (
              <option key={o.key} value={o.key}>
                {o.tx ? `${o.tx.description} · ${fmt(o.tx.amount_actual)} · ${monthLabel(o.year, o.month)}` : `Criar "${card.name}" em ${monthLabel(o.year, o.month)}`}
              </option>
            ))}
          </select>
          {target?.tx && Math.abs((Number(target.tx.amount_actual) || 0) - data.statement_total) >= 0.01 && (
            <div style={{ fontSize: 12, color: T.muted2 }}>O valor em Transações passa de {fmt(target.tx.amount_actual)} para {fmt(data.statement_total)} ({check.missingTotal ? 'soma das linhas lidas' : 'total da fatura'}).</div>
          )}
          {target && (target.year !== dy || target.month !== dm) && <div style={{ fontSize: 12, color: T.muted }}>A fatura vence em {MONTH_NAMES[dm - 1]}, mas o lançamento escolhido é de {MONTH_NAMES[target.month - 1]}. As compras ficam junto com ele.</div>}
        </div>
        <div style={{ ...n.box(), overflow: 'hidden' }}>
          {data.items.map((it, i) => row(i, {
            date: it.date, desc: it.description, n: it.installment_number, N: it.installment_total,
            amount: it.kind === 'credit' ? -it.amount : it.amount, kind: it.kind,
            dim: !['purchase', 'fee', 'credit'].includes(it.kind),
            right: ['purchase', 'fee'].includes(it.kind) ? catSelect(preview.cats[i], v => setPreview(p => ({ ...p, cats: { ...p.cats, [i]: v } }))) : null,
          }))}
        </div>
        {!check.ok && (
          <label style={{ fontSize: 12, color: T.yellow, display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={acceptDiff} onChange={e => setAcceptDiff(e.target.checked)} />
            Salvar mesmo com a diferença (confira as linhas acima)
          </label>
        )}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button onClick={() => setPreview(null)} disabled={!!busy} style={n.btnS}>Descartar</button>
          <button disabled={!!busy || (!check.ok && !acceptDiff)} onClick={confirmImport} style={{ ...n.btnP, opacity: check.ok || acceptDiff ? 1 : 0.5 }}>Salvar {counted} lançamentos</button>
        </div>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {header}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div style={box(14)}>
          <div style={{ fontSize: 12.5, color: T.muted, fontWeight: 500 }}>Valor da fatura</div>
          <div style={{ ...s.mono, fontSize: 18, fontWeight: 700, letterSpacing: '-0.02em', color: T.text, margin: '2px 0 6px' }}>{tx ? fmt(txAmount) : '—'}</div>
          {tx ? <span style={n.pill(tx.status === 'paid' ? T.green : T.yellow)}>{tx.status === 'paid' ? 'Paga' : 'Pendente'}</span> : <span style={n.pill(T.muted)}>Sem lançamento</span>}
          {tx && <div style={{ fontSize: 11.5, color: T.muted, marginTop: 6 }}>{realImported ? 'fatura importada' : predictedTotal != null ? 'previsto (parcelas + assinaturas)' : 'informado manualmente'}</div>}
        </div>
        <div style={box(14)}>
          <div style={{ fontSize: 12.5, color: T.muted, fontWeight: 500 }}>Soma das compras</div>
          <div style={{ ...s.mono, fontSize: 18, fontWeight: 700, letterSpacing: '-0.02em', color: T.text, margin: '2px 0 6px' }}>{shownItems.length ? fmt(itemsTotal) : '—'}</div>
          <div style={{ fontSize: 11.5, color: T.muted }}>{shownItems.length} {shownItems.length === 1 ? 'lançamento' : 'lançamentos'}{allProjected ? (shownItems.length === 1 ? ' previsto' : ' previstos') : ''}</div>
        </div>
      </div>
      {tx && realImported && Math.abs(diff) >= 0.01 && <div style={{ fontSize: 12.5, color: T.yellow }}>Diferença de {fmt(diff)} entre o valor da fatura e a soma das compras.</div>}
      {!tx && !loading && candidates.length > 0 && (
        <div style={{ ...box(14), display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, color: T.muted2 }}>Vincular ao lançamento:</span>
          <select style={{ ...s.input, flex: 1, minWidth: 160 }} value={linkId} onChange={e => setLinkId(e.target.value)}>
            {candidates.map(c => <option key={c.id} value={c.id}>{c.description} · {fmt(c.amount_actual)}</option>)}
          </select>
          <button onClick={linkExisting} style={n.btnS}>Vincular</button>
        </div>
      )}
      {notImported ? (
        <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', background: T.red + '14', borderRadius: 16, padding: '12px 14px' }}>
          <span style={{ color: T.red, display: 'inline-flex' }}><IconAlert /></span>
          <span style={{ flex: 1, minWidth: 180, fontSize: 13, color: T.red, fontWeight: 600 }}>
            Fatura de {MONTH_NAMES[month - 1]} ainda não importada
            <span style={{ display: 'block', fontSize: 12, fontWeight: 400, color: T.muted2, marginTop: 2 }}>{allProjected ? (projectedSubs.length ? 'Por enquanto: parcelas e assinaturas previstas a partir das faturas anteriores.' : 'Só há parcelas previstas de faturas anteriores.') : 'As compras deste mês ainda não foram detalhadas.'}</span>
          </span>
          <button onClick={() => fileRef.current?.click()} disabled={!!busy} style={{ ...n.btnS, height: 34, padding: '0 12px', fontSize: 12.5, color: T.red }}>Importar PDF</button>
        </div>
      ) : allProjected && <div style={{ fontSize: 12.5, color: T.brand }}>Parcelas previstas a partir de faturas anteriores. Importe o PDF quando esta fatura fechar.</div>}
      {!loading && <InvoicePdfBox user={user} card={card} year={year} month={month} imported={!notImported} refreshKey={pdfKey} box={box} />}
      {pdfNote && <div style={{ fontSize: 12.5, color: T.yellow }}>{pdfNote}</div>}
      {!loading && !allProjected && (subs.subs.length > 0 || subs.missing.length > 0) && (() => {
        const changed = subs.subs.filter(i => subs.flags.get(i.id)?.prevAmount != null)
        return (
          <div style={box(14)}>
            <button onClick={() => setShowSubs(v => !v)} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
              <span style={{ fontSize: 13.5, color: T.text, display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}><span style={{ color: T.brand, display: 'inline-flex' }}><IconRepeat size={15} /></span> Assinaturas: <b style={{ ...s.mono, fontWeight: 600 }}>{fmt(subs.total)}</b><span style={{ color: T.muted }}> · {subs.subs.length} {subs.subs.length === 1 ? 'item' : 'itens'}</span></span>
              <span style={{ fontSize: 12, color: T.muted2 }}>{showSubs ? '▴' : '▾'}</span>
            </button>
            {changed.length > 0 && <div style={{ fontSize: 12.5, color: T.yellow, marginTop: 6 }}>Preço mudou: {changed.map(i => `${i.description}: ${fmt(subs.flags.get(i.id).prevAmount)} → ${fmt(i.amount)}`).join(' · ')}</div>}
            {subs.missing.length > 0 && <div style={{ fontSize: 12, color: T.muted2, marginTop: 6 }}>Não vieram nesta fatura: {subs.missing.map(m => `${m.description} (${fmt(m.amount)})`).join(', ')}</div>}
            {showSubs && (
              <div style={{ marginTop: 8, borderTop: `1px solid ${T.border}` }}>
                {subs.subs.map(i => (
                  <div key={i.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 0', fontSize: 12 }}>
                    <span style={{ color: T.text, overflowWrap: 'anywhere' }}>{i.description}</span>
                    <span style={{ ...s.mono, color: T.text, flexShrink: 0 }}>{fmt(i.amount)}</span>
                  </div>
                ))}
                <div style={{ fontSize: 11, color: T.muted, marginTop: 4 }}>Reconhecidas pelas faturas anteriores: mesma cobrança, uma vez por mês, com valor e dia parecidos.</div>
              </div>
            )}
          </div>
        )
      })()}
      <div style={{ ...n.box(), overflow: 'hidden' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '14px 16px 6px' }}><span style={n.section}>Compras</span>{shownItems.length > 0 && <span style={{ ...s.mono, fontSize: 13, fontWeight: 600, color: T.text }}>{fmt(itemsTotal)}</span>}</div>
        {loading ? <p style={{ fontSize: 13, color: T.muted, padding: '12px 16px' }}>Carregando…</p> : shownItems.length === 0 ? (
          <p style={{ fontSize: 13, color: T.muted, padding: '12px 16px', borderTop: `1px solid ${T.border}` }}>Nenhuma compra detalhada nesta fatura. Toque em "Importar PDF/foto" e escolha a fatura baixada no app do banco (ou fotos/prints dela).</p>
        ) : Object.entries(groups).map(([digits, list]) => (
          <div key={digits}>
            {Object.keys(groups).length > 1 && <div style={{ ...n.section, padding: '12px 16px 6px', borderTop: `1px solid ${T.border}` }}>{digits ? `Cartão final ${digits}` : 'Outros'} · {fmt(list.reduce((a, i) => a + Number(i.amount), 0))}</div>}
            {list.map(it => row(it.id, {
              date: fmtDM(it.purchase_date), desc: it.description, n: it.installment_number, N: it.installment_total,
              amount: Number(it.amount), kind: it.kind, sub: it.virtualSub || subs.flags.get(it.id), subCtl: subControl(it, it.virtualSub || subs.flags.get(it.id)),
              right: it.kind === 'credit' || it.virtual ? null : catSelect(it.category_id, v => setItemCategory(it, v)),
            }))}
          </div>
        ))}
      </div>
      {catAsk && (() => {
        const cat = expenseCats.find(c => String(c.id) === String(catAsk.categoryId))
        const n = catAsk.future.length
        return (
          <Modal title="Alterar categoria" onClose={() => setCatAsk(null)}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p style={{ fontSize: 14, color: T.muted2, lineHeight: 1.5, margin: 0 }}>Colocar <b style={{ color: T.text }}>{catAsk.item.description}</b> em <b style={{ color: T.text }}>{cat ? `${catEmoji(cat)} ${cat.name}` : 'esta categoria'}</b>:</p>
              <button onClick={() => applyItemCategory(false)} style={s.btnS}>Só esta compra</button>
              <button onClick={() => applyItemCategory(true)} style={s.btnP}>Esta e as próximas</button>
              <p style={{ fontSize: 12, color: T.muted, margin: 0 }}>"Esta e as próximas" também muda {n ? `${n} ${n === 1 ? 'compra/parcela já lançada' : 'compras/parcelas já lançadas'} nas próximas faturas e ` : ''}as próximas importações desse estabelecimento neste cartão.</p>
              <button onClick={() => setCatAsk(null)} style={{ ...s.btnS, border: 'none' }}>Cancelar</button>
            </div>
          </Modal>
        )
      })()}
    </div>
  )
}
