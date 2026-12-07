import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useListOrder, BlocksEditor } from './PageBlocks.jsx'
import { pickUpload } from '../lib/docUpload.js'
import { supabase } from '../lib/supabase.js'
import { isAdvanced } from '../lib/advance.js'
import CardBadge, { CARD_COLORS, resizeLogo } from '../components/CardBadge.jsx'
import { T, makeS } from '../lib/theme.js'
import { fmt, MONTHS } from '../lib/format.js'
import { round2 } from '../lib/invoice.js'
import { loadCards, SQL_FILE, dueDateFor, getPeriodId, knownPeriodId } from '../lib/cards.js'
import Modal from '../components/Modal.jsx'
import InvoiceView from './InvoiceViewNovo.jsx'
import { useBackClose } from '../lib/backstack.js'
import { IconEdit, IconTrash, IconPlus, IconFile, IconChev, Badge, newStyles } from './cartoesUi.jsx'

const emptyCard = { name: '', closing_day: '', due_day: '', credit_limit: '', logo: null, color: null }

// Cartões no visual novo (o clássico continua em components/Cards.jsx)
export default function CardsNovo({ user, navParams }) {
  const s = makeS()
  const n = newStyles(s)
  const now = new Date()
  const curIdx = now.getFullYear() * 12 + now.getMonth() + 1
  const [cards, setCards] = useState([])
  const cardOrder = useListOrder('cartoes', cards)
  const [ready, setReady] = useState(true)
  const [items, setItems] = useState([])
  const [monthTx, setMonthTx] = useState([])   // linhas dos cartões em Transações no mês atual
  const [loading, setLoading] = useState(true)
  const [logoMissing, setLogoMissing] = useState(false)
  const [form, setForm] = useState(null)   // null = fechado
  const [editId, setEditId] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [cats, setCats] = useState([])
  const [view, setView] = useState(null)          // { cardId, year, month } = página da fatura
  useBackClose(!!view, () => { setView(null); load() })
  const [pendingFile, setPendingFile] = useState(null)
  const [pendingPaste, setPendingPaste] = useState(false)
  const curYear = now.getFullYear(), curMonth = now.getMonth() + 1

  // Vindo de Transações ("Ver fatura") ou do menu
  useEffect(() => {
    if (!navParams) return
    if (navParams.cardId) {
      setView({ cardId: navParams.cardId, year: navParams.year, month: navParams.month })
      // cartão criado agora em Transações ainda não está na lista
      if (!cards.some(c => String(c.id) === String(navParams.cardId))) load()
    } else { setView(null); load() }
  }, [navParams?.at])

  useEffect(() => {
    supabase.from('categories').select('*').eq('user_id', user.id).then(({ data }) => setCats(data || []))
  }, [user.id])

  const loadedOnce = useRef(false)
  const load = useCallback(async () => {
    if (!loadedOnce.current) setLoading(true) // ao recarregar, mantém a lista na tela
    // cartões, compras e lançamentos do mês saem juntos (o id do mês costuma já ser conhecido)
    const txOf = pid => pid ? supabase.from('transactions').select('card_id, amount_actual, status, transaction_date').eq('user_id', user.id).eq('period_id', pid) : Promise.resolve({ data: [] })
    const known = knownPeriodId(user.id, curYear, curMonth)
    const [r, { data: its }, txRes] = await Promise.all([
      loadCards(user.id),
      supabase.from('card_invoice_items').select('card_id, due_year, due_month, description, amount, installment_number, installment_total, purchase_key, projected')
        .eq('user_id', user.id).gte('due_year', curYear - 2),
      known ? txOf(known) : getPeriodId(user.id, curYear, curMonth).then(txOf),
    ])
    setCards(r.cards); setReady(r.ready)
    setItems(r.ready && r.cards.length ? its || [] : [])
    setMonthTx(r.ready && r.cards.length ? (txRes.data || []).filter(t => t.card_id && !isAdvanced(t, curYear, curMonth)) : [])
    setLoading(false); loadedOnce.current = true
  }, [user.id])
  useEffect(() => { load() }, [load])

  const save = async () => {
    if (!form.name.trim()) return
    const num = v => v === '' || v == null ? null : Number(v)
    const payload = { name: form.name.trim(), closing_day: num(form.closing_day), due_day: num(form.due_day), credit_limit: num(form.credit_limit) }
    // logo e cor: só se os campos existirem no banco (script 2026-11-logos-cartoes.sql)
    const look = { logo: form.logo || null, color: form.color || null }
    const write = async q => { let r = await q({ ...payload, ...look }); if (r.error && ['42703', 'PGRST204'].includes(r.error.code)) { setLogoMissing(true); r = await q(payload) } return r }
    if (editId) {
      const old = cards.find(c => c.id === editId)
      await write(p => supabase.from('credit_cards').update(p).eq('id', editId))
      // as linhas do cartão em Transações acompanham o nome e o vencimento do cadastro
      if (old && old.name !== payload.name) {
        await supabase.from('transactions').update({ description: payload.name }).eq('user_id', user.id).eq('card_id', editId)
      }
      if (old && payload.due_day && old.due_day !== payload.due_day) {
        const { data: lines } = await supabase.from('transactions').select('id, period_id').eq('user_id', user.id).eq('card_id', editId)
        const ids = [...new Set((lines || []).map(l => l.period_id))]
        const { data: periods } = ids.length ? await supabase.from('monthly_periods').select('id, year, month').in('id', ids) : { data: [] }
        const byId = new Map((periods || []).map(pr => [pr.id, pr]))
        for (const l of lines || []) {
          const pr = byId.get(l.period_id)
          const due = pr && dueDateFor({ due_day: payload.due_day }, pr.year, pr.month)
          if (due) await supabase.from('transactions').update({ transaction_date: due }).eq('id', l.id)
        }
      }
    }
    else await write(p => supabase.from('credit_cards').insert({ user_id: user.id, ...p }))
    setForm(null); setEditId(null); load()
  }

  const askDelete = async card => {
    const { count } = await supabase.from('transactions').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('card_id', card.id)
    setConfirmDelete({ ...card, txCount: count || 0, removeTx: true })
  }
  const remove = async () => {
    const { id, removeTx } = confirmDelete
    if (removeTx) await supabase.from('transactions').delete().eq('user_id', user.id).eq('card_id', id)
    await supabase.from('credit_cards').delete().eq('id', id)
    setConfirmDelete(null); load()
  }

  if (!ready) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h2 className="page-title" style={{ fontSize: 20, fontWeight: 700, color: T.text }}>Cartões</h2>
        <div style={{ ...n.box(), padding: 18 }}><p style={{ fontSize: 13, color: T.muted2 }}>Falta criar as tabelas de cartões no banco. Rode o arquivo <code>{SQL_FILE}</code> no SQL Editor do Supabase e recarregue a página.</p></div>
      </div>
    )
  }

  const viewCard = view && cards.find(c => String(c.id) === String(view.cardId))
  if (viewCard) {
    return (
      <InvoiceView
        key={viewCard.id}
        user={user} card={viewCard} cats={cats} year={view.year} month={view.month}
        setMonth={(year, month) => setView(v => ({ ...v, year, month }))}
        onBack={() => { setView(null); load() }}
        pendingFile={pendingFile} onPendingConsumed={() => setPendingFile(null)}
        pendingPaste={pendingPaste} onPasteConsumed={() => setPendingPaste(false)}
        onChanged={load}
      />
    )
  }
  if (view && loading) return <p style={{ color: T.muted, fontSize: 13 }}>⏳ Carregando...</p>
  const openInvoice = (card, k) => setView({ cardId: card.id, year: Math.floor((k - 1) / 12), month: ((k - 1) % 12) + 1 })
  const monthBtn = { background: T.bg, border: 'none', borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="page-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <h2 className="page-title" style={{ fontSize: 20, fontWeight: 700, color: T.text }}>Cartões</h2>
        <button onClick={() => { setForm(emptyCard); setEditId(null) }} style={{ ...n.btnP, marginLeft: 'auto' }}><IconPlus />Cartão</button>
      </div>

      {loading ? <p style={{ color: T.muted, fontSize: 13 }}>⏳ Carregando...</p> : cards.length === 0 ? (
        <div style={{ ...n.box(), padding: 18 }}><p style={{ fontSize: 13, color: T.muted }}>Nenhum cartão cadastrado. Toque em "+ Cartão" para cadastrar e depois importe o PDF da fatura.</p></div>
      ) : cardOrder.sorted.map(card => {
        const mine = items.filter(i => i.card_id === card.id)
        const months = {}
        mine.forEach(i => { const k = i.due_year * 12 + i.due_month; months[k] = round2((months[k] || 0) + Number(i.amount)) })
        const line = monthTx.find(t => String(t.card_id) === String(card.id))
        const imported = mine.some(i => i.due_year * 12 + i.due_month === curIdx && !i.projected)
        // mesmo valor da linha em Transações; sem linha, a soma das compras
        const current = line ? Number(line.amount_actual) : months[curIdx]
        const currentNote = !line && current == null ? '' : imported ? 'fatura importada' : months[curIdx] != null ? 'parcelas previstas' : 'informado manualmente'
        const future = Object.entries(months).map(([k, v]) => [+k, v]).filter(([k]) => k > curIdx).sort((a, b) => a[0] - b[0]).slice(0, 12)
        const past = Object.entries(months).map(([k, v]) => [+k, v]).filter(([k]) => k < curIdx).sort((a, b) => b[0] - a[0]).slice(0, 6)
        const committed = round2(future.reduce((a, [, v]) => a + v, 0))
        const maxFuture = Math.max(1, ...future.map(([, v]) => v))
        // parcelamentos em andamento: compras com parcelas nos próximos meses (como o "a vencer" do banco)
        const plans = {}
        mine.filter(i => i.installment_total > 1 && i.due_year * 12 + i.due_month > curIdx).forEach(i => {
          const p = plans[i.purchase_key] || (plans[i.purchase_key] = { description: i.description, amount: Number(i.amount), total: i.installment_total, next: Infinity, left: 0 })
          p.left = round2(p.left + Number(i.amount))
          p.next = Math.min(p.next, i.installment_number)
        })
        const planList = Object.values(plans).sort((a, b) => b.left - a.left)
        return (
          <div key={card.id} style={{ ...n.box(), padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                <Badge card={card} size={38} />
                <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 600, color: T.text, overflowWrap: 'anywhere' }}>{card.name}</div>
                <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2 }}>
                  {card.closing_day ? `Fecha dia ${card.closing_day}` : 'Fechamento não informado'} · {card.due_day ? `vence dia ${card.due_day}` : 'vencimento não informado'}
                  {card.credit_limit ? ` · limite ${fmt(card.credit_limit)}` : ''}
                </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
                <button aria-label="Editar cartão" title="Editar" onClick={() => { setForm({ name: card.name, closing_day: card.closing_day ?? '', due_day: card.due_day ?? '', credit_limit: card.credit_limit ?? '', logo: card.logo || null, color: card.color || null }); setEditId(card.id) }} style={n.iconBtn}><IconEdit /></button>
                <button aria-label="Excluir cartão" title="Excluir" onClick={() => askDelete(card)} style={n.iconBtn}><IconTrash /></button>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <label style={{ ...n.btnP, flex: 1, minWidth: 140 }}>
                <IconFile />Importar PDF/foto
                <input type="file" accept="application/pdf,image/*" multiple style={{ display: 'none' }} onChange={e => {
                  const f = pickUpload(e.target.files); e.target.value = ''
                  if (f) { setPendingFile(f); setView({ cardId: card.id, year: curYear, month: curMonth }) }
                }} />
              </label>
              <button onClick={() => openInvoice(card, curIdx)} style={{ ...n.btnS, flex: 1, minWidth: 140, boxShadow: 'none', background: T.bg }}>Ver fatura <IconChev size={13} /></button>
            </div>
            <button onClick={() => { setPendingPaste(true); openInvoice(card, curIdx) }} style={{ ...n.link, alignSelf: 'flex-start', marginTop: -6, fontSize: 12 }}>ou cole o texto da fatura (PDF com senha) <IconChev /></button>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 10 }}>
              <button onClick={() => openInvoice(card, curIdx)} style={{ ...monthBtn, padding: 12 }}>
                <div style={{ fontSize: 12, color: T.muted, fontWeight: 500 }}>Fatura de {MONTHS[now.getMonth()].toLowerCase()} ›</div>
                <div style={{ ...s.mono, fontSize: 16, color: T.text, fontWeight: 600, margin: '2px 0 4px' }}>{current != null ? fmt(current) : '—'}</div>
                {imported ? <span style={n.pill(T.green)}>Importada</span> : <span style={n.pill(T.red)}>Não importada</span>}
                {currentNote && !imported && <div style={{ fontSize: 11, color: T.muted, marginTop: 4 }}>{currentNote}</div>}
              </button>
              <div style={{ background: T.bg, borderRadius: 12, padding: 12 }}>
                <div style={{ fontSize: 12, color: T.muted, fontWeight: 500 }}>Parcelas a vencer</div>
                <div style={{ ...s.mono, fontSize: 16, color: T.text, fontWeight: 600, marginTop: 2 }}>{fmt(committed)}</div>
              </div>
            </div>

            {future.length > 0 && (
              <div>
                <div style={{ ...n.section, marginBottom: 8 }}>Comprometido nos próximos meses</div>
                {future.map(([k, v]) => (
                  <div key={k} onClick={() => openInvoice(card, k)} role="button" style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 5, cursor: 'pointer' }}>
                    <span style={{ fontSize: 12, color: T.muted, width: 52 }}>{MONTHS[(k - 1) % 12]}/{String(Math.floor((k - 1) / 12)).slice(2)}</span>
                    <div style={{ ...n.bar, flex: 1 }}>
                      <div style={{ width: `${(v / maxFuture) * 100}%`, height: '100%', background: T.brand, borderRadius: 999 }} />
                    </div>
                    <span style={{ ...s.mono, fontSize: 12, fontWeight: 600, color: T.text, width: 90, textAlign: 'right' }}>{fmt(v)}</span>
                  </div>
                ))}
              </div>
            )}

            {planList.length > 0 && (
              <div>
                <div style={{ ...n.section, marginBottom: 6 }}>Parcelamentos em andamento</div>
                {planList.map((p, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '8px 0', borderTop: `1px solid ${T.border}`, fontSize: 12.5 }}>
                    <span style={{ color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.description} <span style={{ color: T.muted }}>· {p.next}/{p.total} de {fmt(p.amount)}</span></span>
                    <span style={{ ...s.mono, color: T.muted2, whiteSpace: 'nowrap' }}>falta {fmt(p.left)}</span>
                  </div>
                ))}
              </div>
            )}

            {past.length > 0 && (
              <div>
                <div style={{ ...n.section, marginBottom: 8 }}>Faturas anteriores</div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {past.map(([k, v]) => (
                    <button key={k} onClick={() => openInvoice(card, k)} style={{ ...monthBtn, padding: '6px 12px', borderRadius: 999, fontSize: 12.5, color: T.text }}>
                      {MONTHS[(k - 1) % 12]}/{String(Math.floor((k - 1) / 12)).slice(2)} · <span style={s.mono}>{fmt(v)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {mine.length === 0 && <p style={{ fontSize: 12, color: T.muted }}>Sem compras detalhadas ainda. Toque em "Importar PDF/foto" e escolha a fatura baixada no app do banco (ou fotos/prints dela).</p>}
          </div>
        )
      })}
      {!loading && cards.length > 1 && <BlocksEditor layout={cardOrder.layout} title="Organizar os cartões" />}

      {form && (
        <Modal title={editId ? 'Editar cartão' : 'Novo cartão'} onClose={() => { setForm(null); setEditId(null) }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label style={s.label}>Nome</label>
              <input style={s.input} placeholder="Ex: Caixa, Nubank, Itaú" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="fmg" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={s.label}>Dia de fechamento</label>
                <input style={s.input} type="number" placeholder="Ex: 30" value={form.closing_day} onChange={e => setForm({ ...form, closing_day: e.target.value })} />
              </div>
              <div>
                <label style={s.label}>Dia de vencimento</label>
                <input style={s.input} type="number" placeholder="Ex: 11" value={form.due_day} onChange={e => setForm({ ...form, due_day: e.target.value })} />
              </div>
            </div>
            <div>
              <label style={s.label}>Logo do cartão</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <Badge card={{ name: form.name || '?', logo: form.logo, color: form.color }} size={48} />
                <label style={{ ...s.btnS, padding: '7px 12px', fontSize: 12, cursor: 'pointer' }}>
                  {form.logo ? 'Trocar imagem' : 'Escolher imagem'}
                  <input type="file" accept="image/*" style={{ display: 'none' }} onChange={async e => { const f = pickUpload(e.target.files); e.target.value = ''; if (!f) return; try { setForm({ ...form, logo: await resizeLogo(f) }) } catch (err) { alert(err.message) } }} />
                </label>
                {form.logo && <button onClick={() => setForm({ ...form, logo: null })} style={{ background: 'none', border: 'none', color: T.red, fontSize: 12, cursor: 'pointer' }}>Remover</button>}
              </div>
              <div style={{ fontSize: 11, color: T.muted, marginTop: 4 }}>Print do app do banco, foto ou arquivo do site. O app recorta em quadrado e reduz sozinho.</div>
              {!form.logo && (
                <div style={{ marginTop: 8 }}>
                  <div style={{ fontSize: 11, color: T.muted, marginBottom: 4 }}>Sem imagem: cor do selo</div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {CARD_COLORS.map(c => (
                      <button key={c} aria-label={`Cor ${c}`} onClick={() => setForm({ ...form, color: c })}
                        style={{ width: 26, height: 26, borderRadius: 7, background: c, border: form.color === c ? `3px solid ${T.text}` : `1px solid ${T.border}`, cursor: 'pointer' }} />
                    ))}
                  </div>
                </div>
              )}
              {logoMissing && <div style={{ fontSize: 11, color: T.yellow, marginTop: 6 }}>Para guardar logo e cor, rode o script supabase/2026-11-logos-cartoes.sql no Supabase.</div>}
            </div>
            <div>
              <label style={s.label}>Limite (R$)</label>
              <input style={s.input} type="number" placeholder="Opcional" value={form.credit_limit} onChange={e => setForm({ ...form, credit_limit: e.target.value })} />
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => { setForm(null); setEditId(null) }} style={n.btnS}>Cancelar</button>
              <button onClick={save} style={n.btnP}>Salvar</button>
            </div>
          </div>
        </Modal>
      )}

      {confirmDelete && (
        <Modal title="Excluir cartão" onClose={() => setConfirmDelete(null)}>
          <p style={{ fontSize: 13, color: T.muted2, marginBottom: 12 }}>Excluir o cartão {confirmDelete.name}? As compras detalhadas das faturas dele também serão apagadas.</p>
          {confirmDelete.txCount > 0 && (
            <label style={{ fontSize: 13, color: T.text, display: 'flex', gap: 8, alignItems: 'center', marginBottom: 16 }}>
              <input type="checkbox" checked={confirmDelete.removeTx} onChange={e => setConfirmDelete(c => ({ ...c, removeTx: e.target.checked }))} />
              Apagar também {confirmDelete.txCount === 1 ? 'a linha de fatura' : `as ${confirmDelete.txCount} linhas de fatura`} deste cartão em Transações
            </label>
          )}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button onClick={() => setConfirmDelete(null)} style={n.btnS}>Cancelar</button>
            <button onClick={remove} style={{ ...n.btnP, background: T.red }}>Excluir</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
