import React, { useState, useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { fmt, fmtDM, MONTH_NAMES } from '../lib/format.js'
import { checkInvoice, normalizeMerchant, round2, KIND_LABEL } from '../lib/invoice.js'
import { loadInvoiceItems, loadRules, saveRule, parseInvoicePdf, saveImportedInvoice, SQL_FILE } from '../lib/cards.js'
import Modal from './Modal.jsx'

const sameId = (a, b) => a != null && b != null && String(a) === String(b)

// Detalhe da fatura de um lançamento de cartão + importação do PDF
export default function InvoiceModal({ user, tx, year, month, cards, cardsReady, cats, onClose, onChanged }) {
  const s = makeS()
  const [cardId, setCardId] = useState(tx.card_id || '')
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(false)
  const [preview, setPreview] = useState(null)   // { data, check, cats: {idx: categoryId} }
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [newCardName, setNewCardName] = useState('')
  const [updateAmount, setUpdateAmount] = useState(true)
  const [acceptDiff, setAcceptDiff] = useState(false)
  const fileRef = useRef(null)
  const expenseCats = cats.filter(c => c.type === 'expense')
  const card = cards.find(c => sameId(c.id, cardId))

  const reload = async () => {
    if (!tx.card_id) return
    setLoading(true)
    const { items } = await loadInvoiceItems(user.id, tx.card_id, year, month)
    setItems(items)
    setLoading(false)
  }
  useEffect(() => { reload() }, [tx.card_id, year, month])

  const linkCard = async id => {
    setError('')
    const { error } = await supabase.from('transactions').update({ card_id: id }).eq('id', tx.id)
    if (error) { setError(error.message); return }
    tx.card_id = id
    setCardId(id)
    onChanged()
    reload()
  }

  const createAndLink = async () => {
    if (!newCardName.trim()) return
    const { data, error } = await supabase.from('credit_cards').insert({ user_id: user.id, name: newCardName.trim() }).select().single()
    if (error) { setError(error.message); return }
    setNewCardName('')
    await linkCard(data.id)
  }

  const onFile = async e => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError(''); setBusy('Lendo a fatura com IA… isso leva alguns segundos.')
    try {
      const res = await parseInvoicePdf(file, expenseCats.map(c => c.name))
      const rules = await loadRules(user.id)
      const chosen = {}
      res.data.items.forEach((it, i) => {
        if (!['purchase', 'fee'].includes(it.kind)) return
        const ruled = rules.get(normalizeMerchant(it.description))
        const byName = expenseCats.find(c => c.name === it.category)
        chosen[i] = ruled ?? byName?.id ?? ''
      })
      setPreview({ data: res.data, check: res.check || checkInvoice(res.data), cats: chosen, usage: res.usage })
      setUpdateAmount(Math.abs((Number(tx.amount_actual) || 0) - res.data.statement_total) >= 0.01)
      setAcceptDiff(false)
    } catch (err) {
      setError(err.message)
    }
    setBusy('')
  }

  const confirmImport = async () => {
    setBusy('Salvando…'); setError('')
    try {
      const idxOf = new Map(preview.data.items.map((it, i) => [it, i]))
      await saveImportedInvoice({
        userId: user.id, cardId: tx.card_id, period: { year, month }, data: preview.data, tx, updateAmount,
        categoryFor: it => preview.cats[idxOf.get(it)] || null,
      })
      setPreview(null)
      onChanged()
      await reload()
    } catch (err) {
      setError(err.message || 'Erro ao salvar.')
    }
    setBusy('')
  }

  const setItemCategory = async (item, categoryId) => {
    setItems(list => list.map(i => i.id === item.id ? { ...i, category_id: categoryId || null } : i))
    await supabase.from('card_invoice_items').update({ category_id: categoryId || null }).eq('id', item.id)
    if (categoryId) await saveRule(user.id, item.description, categoryId)
  }

  const catSelect = (value, onChange) => (
    <select value={value || ''} onChange={e => onChange(e.target.value)} style={{ ...s.input, padding: '3px 6px', fontSize: 11, width: 'auto', maxWidth: '100%', marginTop: 4 }}>
      <option value="">Sem categoria</option>
      {expenseCats.map(c => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
    </select>
  )

  const installmentBadge = (n, N) => n && N ? <span style={{ fontSize: 10, color: T.blue, background: T.blue + '1a', borderRadius: 4, padding: '1px 5px', marginLeft: 6, whiteSpace: 'nowrap' }}>{n}/{N}</span> : null

  const row = (key, { date, desc, n, N, amount, kind, right, dim }) => (
    <div key={key} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '8px 0', borderBottom: `1px solid ${T.border}`, opacity: dim ? 0.55 : 1 }}>
      <span style={{ fontSize: 11, color: T.muted, width: 36, flexShrink: 0, paddingTop: 2 }}>{date}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, color: T.text, overflowWrap: 'anywhere' }}>{desc}{installmentBadge(n, N)}</div>
        {kind && kind !== 'purchase' && <div style={{ fontSize: 10, color: T.muted }}>{KIND_LABEL[kind]}{dim ? ' · não entra como gasto' : ''}</div>}
        {right}
      </div>
      <span style={{ ...s.mono, fontSize: 12, color: amount < 0 ? T.green : T.text, flexShrink: 0, paddingTop: 2 }}>{amount < 0 ? '−' : ''}{fmt(Math.abs(amount))}</span>
    </div>
  )

  const statusLine = (ok, text) => (
    <div style={{ fontSize: 12, color: ok ? T.green : T.yellow, display: 'flex', gap: 6 }}><span>{ok ? '✅' : '⚠️'}</span><span>{text}</span></div>
  )

  const groups = items.reduce((acc, it) => { const k = it.card_digits || ''; (acc[k] = acc[k] || []).push(it); return acc }, {})
  const itemsTotal = round2(items.reduce((a, i) => a + Number(i.amount), 0))
  const allProjected = items.length > 0 && items.every(i => i.projected)
  const diff = round2((Number(tx.amount_actual) || 0) - itemsTotal)

  let body
  if (!cardsReady) {
    body = <p style={{ fontSize: 13, color: T.muted2 }}>Para detalhar faturas, rode antes o arquivo <code>{SQL_FILE}</code> no SQL Editor do Supabase.</p>
  } else if (!tx.card_id) {
    body = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <p style={{ fontSize: 13, color: T.muted2 }}>De qual cartão é esta fatura?</p>
        {cards.length > 0 && (
          <div style={{ display: 'flex', gap: 8 }}>
            <select style={s.input} value={cardId} onChange={e => setCardId(e.target.value)}>
              <option value="">Selecionar cartão…</option>
              {cards.map(c => <option key={c.id} value={c.id}>💳 {c.name}</option>)}
            </select>
            <button disabled={!cardId} onClick={() => linkCard(cardId)} style={{ ...s.btnP, opacity: cardId ? 1 : 0.5 }}>Vincular</button>
          </div>
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          <input style={s.input} placeholder={cards.length ? 'Ou cadastre um novo: ex. Caixa' : 'Nome do cartão: ex. Caixa'} value={newCardName} onChange={e => setNewCardName(e.target.value)} />
          <button onClick={createAndLink} style={s.btnS}>Criar</button>
        </div>
      </div>
    )
  } else if (preview) {
    const { data, check } = preview
    const [dy, dm] = data.due_date.split('-').map(Number)
    const otherMonth = dy !== year || dm !== month
    body = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ ...s.card, padding: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: 13, color: T.text, fontWeight: 600 }}>{data.bank} · vence {fmtDM(data.due_date)}/{dy} · {fmt(data.statement_total)}</div>
          {statusLine(check.ok, check.ok ? `Leitura confere com o total da fatura (${fmt(check.printed)})` : `A soma lida (${fmt(check.computed)}) não bate com o total impresso (${fmt(check.printed)}). Diferença: ${fmt(check.diff)}`)}
          {check.nextInvoice && statusLine(check.nextInvoice.ok, `Próxima fatura (parcelas): ${fmt(check.nextInvoice.computed)}${check.nextInvoice.ok ? ' — igual ao previsto pelo banco' : ` — banco prevê ${fmt(check.nextInvoice.printed)}`}`)}
          {check.remaining && statusLine(check.remaining.ok, `Parcelas a vencer: ${fmt(check.remaining.computed)}${check.remaining.ok ? ' — igual ao informado pelo banco' : ` — banco informa ${fmt(check.remaining.printed)}`}`)}
          {otherMonth && statusLine(false, `A fatura vence em ${MONTH_NAMES[dm - 1]}/${dy}, mas este lançamento é de ${MONTH_NAMES[month - 1]}/${year}. As compras serão salvas neste lançamento.`)}
        </div>
        <div>
          {data.items.map((it, i) => {
            const counts = ['purchase', 'fee', 'credit'].includes(it.kind)
            return row(i, {
              date: it.date, desc: it.description, n: it.installment_number, N: it.installment_total,
              amount: it.kind === 'credit' ? -it.amount : it.amount, kind: it.kind, dim: !counts,
              right: ['purchase', 'fee'].includes(it.kind) ? catSelect(preview.cats[i], v => setPreview(p => ({ ...p, cats: { ...p.cats, [i]: v } }))) : null,
            })
          })}
        </div>
        {Math.abs((Number(tx.amount_actual) || 0) - data.statement_total) >= 0.01 && (
          <label style={{ fontSize: 12, color: T.muted2, display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={updateAmount} onChange={e => setUpdateAmount(e.target.checked)} />
            Atualizar o valor do lançamento de {fmt(tx.amount_actual)} para {fmt(data.statement_total)}
          </label>
        )}
        {!check.ok && (
          <label style={{ fontSize: 12, color: T.yellow, display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={acceptDiff} onChange={e => setAcceptDiff(e.target.checked)} />
            Salvar mesmo com a diferença (confira as linhas acima)
          </label>
        )}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button onClick={() => setPreview(null)} style={s.btnS}>Descartar</button>
          <button disabled={!check.ok && !acceptDiff} onClick={confirmImport} style={{ ...s.btnP, opacity: check.ok || acceptDiff ? 1 : 0.5 }}>Salvar {data.items.filter(i => ['purchase', 'fee', 'credit'].includes(i.kind)).length} lançamentos</button>
        </div>
      </div>
    )
  } else {
    body = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 13, color: T.muted2 }}>💳 {card?.name || 'Cartão'} · {MONTH_NAMES[month - 1]}/{year}</div>
          <button onClick={() => fileRef.current?.click()} style={s.btnP}>📄 Importar PDF</button>
          <input ref={fileRef} type="file" accept="application/pdf" onChange={onFile} style={{ display: 'none' }} />
        </div>
        {loading ? <p style={{ fontSize: 13, color: T.muted }}>Carregando…</p> : items.length === 0 ? (
          <p style={{ fontSize: 13, color: T.muted }}>Nenhuma compra detalhada nesta fatura. Importe o PDF baixado no app do banco.</p>
        ) : (
          <>
            {allProjected && <div style={{ fontSize: 12, color: T.blue }}>Parcelas previstas a partir de faturas anteriores. Importe o PDF quando a fatura fechar.</div>}
            {Object.entries(groups).map(([digits, list]) => (
              <div key={digits}>
                {Object.keys(groups).length > 1 && <div style={{ fontSize: 11, color: T.muted, textTransform: 'uppercase', letterSpacing: 1, marginTop: 4 }}>{digits ? `Cartão final ${digits}` : 'Outros'} · {fmt(list.reduce((a, i) => a + Number(i.amount), 0))}</div>}
                {list.map(it => row(it.id, {
                  date: fmtDM(it.purchase_date), desc: it.description, n: it.installment_number, N: it.installment_total,
                  amount: Number(it.amount), kind: it.kind,
                  right: it.kind === 'credit' ? null : catSelect(it.category_id, v => setItemCategory(it, v)),
                }))}
              </div>
            ))}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: T.muted2 }}>
              <div>Soma das compras: <b style={{ color: T.text }}>{fmt(itemsTotal)}</b> · Valor do lançamento: <b style={{ color: T.text }}>{fmt(tx.amount_actual)}</b></div>
              {Math.abs(diff) >= 0.01 && <div style={{ color: T.yellow }}>⚠️ Diferença de {fmt(diff)} entre o lançamento e as compras.</div>}
            </div>
          </>
        )}
      </div>
    )
  }

  return (
    <Modal title={`Fatura · ${tx.description}`} onClose={onClose} maxWidth={620}>
      {busy && <div style={{ fontSize: 13, color: T.blue, marginBottom: 10 }}>⏳ {busy}</div>}
      {error && <div style={{ color: T.red, fontSize: 12, background: T.red + '1a', padding: '8px 12px', borderRadius: 6, marginBottom: 10 }}>{error}</div>}
      {body}
    </Modal>
  )
}
