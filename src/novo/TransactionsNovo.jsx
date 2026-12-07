import React, { useState, useEffect, useCallback, useRef } from 'react'
import { usePageBlocks, BlocksEditor } from './PageBlocks.jsx'
import { markTxPaid, paidAtPatch, todayLocal } from '../lib/paidAt.js'
import ProjectItemSelect from './ProjectItemSelect.jsx'
import AssetSelect from './AssetSelect.jsx'
import { hasManualColumn } from '../lib/cardAmount.js'
import MonthPicker from './MonthPickerNovo.jsx'
import { supabase, IS_NATIVE } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { fmt, fmtDM, MONTHS, MONTH_NAMES, TYPE, PAY, yearOptions } from '../lib/format.js'
import Modal from '../components/Modal.jsx'
import { loadCards, cardForTransaction, ensureCardInvoices, importedCardIds, dueDateFor, getPeriodId, rememberPeriods, knownPeriodId, futureTxsLike } from '../lib/cards.js'
import { predictInvoice, loadSubscriptionOverrides } from '../lib/subscriptions.js'
import TransactionSearch from './TransactionSearchNovo.jsx'
import CardBadge from '../components/CardBadge.jsx'
import CategoryIcon from './CategoryIcon.jsx'
import { catEmoji } from '../lib/catEmoji.js'
import { useBackClose } from '../lib/backstack.js'
import AttachmentsBox from '../components/AttachmentsBox.jsx'
import { PayslipTxBox } from './PayslipsNovo.jsx'
import { listAttachments, removeAttachment } from '../lib/attachments.js'
import { loadEmployers } from '../lib/catalog.js'
import { effectiveLimits, spendFromLines, budgetLevel } from '../lib/budget.js'
import { expenseLines } from '../lib/overview.js'
import { isAdvanced, occurrenceOf, dueInMonth, pickAdvanced, ymKey, parseYm, shiftYm, ymIdx, dateIdx } from '../lib/advance.js'
import { loadRules as loadRecurring, ensureRecurring, createRuleFromTx, updateRuleFromTx, changeRepeat, endRuleAt, skipMonth, prevMonth, describeRule } from '../lib/recurring.js'

function Loader() {
  return <div style={{ display: 'flex', justifyContent: 'center', padding: 32, color: T.muted, fontSize: 13 }}>⏳ Carregando...</div>
}

const byName = (a, b) => (a.description || '').localeCompare(b.description || '', 'pt-BR', { sensitivity: 'base' })

// Ordem de exibição de um grupo: primeiro os itens com posição definida manualmente (sort_order),
// depois os demais — despesas em ordem alfabética, receitas e investimentos na ordem de lançamento.
function sortGroup(items, type) {
  return [...items].sort((a, b) => {
    const ao = a.sort_order ?? null, bo = b.sort_order ?? null
    if (ao !== null && bo !== null) return ao - bo
    if (ao !== null) return -1
    if (bo !== null) return 1
    return type === 'expense' ? byName(a, b) : 0
  })
}

// Transações no visual novo (o clássico continua em components/Transactions.jsx, sem mudanças)
// Última versão de cada mês guardada neste aparelho (só os 4 meses abertos por último), para a tela abrir na hora
const SNAP_MAX = 4
const snapKey = (uid, k) => `tx-cache:${uid}:${k}`
function readTxSnap(uid, k) { try { const v = JSON.parse(localStorage.getItem(snapKey(uid, k)) || 'null'); return v && Array.isArray(v.rows) ? v : null } catch { return null } }
function writeTxSnap(uid, k, rows, cats) {
  try {
    localStorage.setItem(snapKey(uid, k), JSON.stringify({ rows, cats }))
    const idx = `tx-cache-keys:${uid}`, keys = [k, ...JSON.parse(localStorage.getItem(idx) || '[]').filter(x => x !== k)]
    for (const old of keys.slice(SNAP_MAX)) localStorage.removeItem(snapKey(uid, old))
    localStorage.setItem(idx, JSON.stringify(keys.slice(0, SNAP_MAX)))
  } catch {}
}

const TX_BLOCKS = [{ id: 'saldo', label: 'Saldo do mês' }, { id: 'income', label: 'Receitas' }, { id: 'expense', label: 'Despesas' }, { id: 'investment', label: 'Investimentos' }, { id: 'adiantadas', label: 'Adiantadas para outro mês' }]
export default function TransactionsNovo({ user, navigate, navAt, navParams }) {
  const blocks = usePageBlocks('transacoes', TX_BLOCKS)
  const s = makeS()
  const iconAct = { background: 'none', border: 'none', color: T.muted, width: 32, height: 32, borderRadius: 8, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0 }
  const box = (r = 18) => ({ background: T.surface, borderRadius: r, boxShadow: s.shadow, border: 'none' })
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [allTx, setAllTx] = useState([])
  // comprovantes (Google Drive) das transações do mês: id da transação → lista
  const [attMap, setAttMap] = useState({})
  const loadAtt = useCallback(() => {
    const ids = allTx.map(t => t.id)
    listAttachments(user.id, ids).then(list => setAttMap(list.reduce((m, a) => { (m[a.transaction_id] = m[a.transaction_id] || []).push(a); return m }, {})))
  }, [allTx, user.id])
  useEffect(() => { loadAtt() }, [loadAtt])
  const attOf = tx => attMap[String(tx.id)] || []
  // ao excluir a transação, os comprovantes enviados pelo app vão para a lixeira do Drive
  const dropAtt = id => { for (const a of attMap[String(id)] || []) removeAttachment(a.id).catch(() => {}) }
  const [cats, setCats] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [filter, setFilter] = useState('all')
  const [onlyPending, setOnlyPending] = useState(false) // filtro Pendentes: combina com Receitas/Despesas/Investimentos
  // empregadores vêm de Configurações → Categorias e empregadores (campo aparece nas receitas)
  const [EMPLOYERS, setEmployers] = useState([])
  useEffect(() => {
    const loadE = () => loadEmployers(user.id).then(r => setEmployers(r.list))
    const loadC = () => supabase.from('categories').select('*').eq('user_id', user.id).then(({ data }) => { if (data) setCats(data) })
    loadE(); window.addEventListener('employers-changed', loadE); window.addEventListener('categories-changed', loadC)
    return () => { window.removeEventListener('employers-changed', loadE); window.removeEventListener('categories-changed', loadC) }
  }, [user.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const emptyForm = { description: '', amount_actual: '', type: 'expense', category_id: '', payment_method: 'credit_card', status: 'pending', transaction_date: '', empregador: '', card_id: '', repeat: { mode: 'none', count: '', until: '' } }
  const [form, setForm] = useState(emptyForm)
  const [editId, setEditId] = useState(null)
  const [detailTx, setDetailTx] = useState(null)
  const [showCopyModal, setShowCopyModal] = useState(false)
  const [copyForm, setCopyForm] = useState({ srcMonth: month === 1 ? 12 : month - 1, srcYear: month === 1 ? year - 1 : year, types: ['income', 'expense', 'investment'] })
  const [copying, setCopying] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  // Recorrentes e parcelados (regras em recurring_rules)
  const [rules, setRules] = useState([])
  const [recurringReady, setRecurringReady] = useState(false)
  const [catFutAsk, setCatFutAsk] = useState(null)   // { payload, tx, txId, fut, repeat }: mudar a categoria também nos próximos meses?
  const [scopeAsk, setScopeAsk] = useState(null)   // { payload, rule, txId }: só este mês ou este e os próximos
  const ruleOf = tx => tx?.recurring_id ? rules.find(r => String(r.id) === String(tx.recurring_id)) || null : null
  const [organizing, setOrganizing] = useState(false)
  // Cartões (só disponíveis depois de rodar o SQL de cartões)
  const [cards, setCards] = useState([])
  const [cardsReady, setCardsReady] = useState(false)
  const [importedCards, setImportedCards] = useState(new Set())   // cartões com fatura importada neste mês
  const [searching, setSearching] = useState(false)   // modo busca (todos os meses)
  useBackClose(searching, () => setSearching(false))
  useEffect(() => { const on = () => setSearching(true); window.addEventListener('novo:buscar', on); return () => window.removeEventListener('novo:buscar', on) }, [])
  const [budgetRows, setBudgetRows] = useState([])   // limites do orçamento (para a dica ao escolher a categoria)
  const [monthItems, setMonthItems] = useState([])   // compras das faturas importadas deste mês
  const [predicted, setPredicted] = useState(new Map())   // cartão → previsão da fatura não importada (parcelas + assinaturas)
  const [advIn, setAdvIn] = useState([])   // vencem neste mês, mas foram adiantados para um mês anterior
  // Fatura de um cartão cadastrado: vínculo gravado ou reconhecido pelo nome (gravado no primeiro acesso)
  const invoiceCard = tx => cardsReady ? cardForTransaction(tx, cards, cats) : null
  const openInvoice = async tx => {
    const card = invoiceCard(tx)
    if (!card) return
    if (!tx.card_id) { await supabase.from('transactions').update({ card_id: card.id }).eq('id', tx.id); load() }
    const o = occurrenceOf(tx, year, month)  // fatura adiantada abre a do mês do vencimento
    navigate?.('cards', { cardId: card.id, year: o.year, month: o.month })
  }
  const reloadCards = useCallback(() => loadCards(user.id).then(r => { setCards(r.cards); setCardsReady(r.ready) }), [user.id])
  useEffect(() => { reloadCards() }, [reloadCards])
  // Ao voltar para esta aba: cartões e valores podem ter mudado em Cartões
  const _firstNav = useRef(true)
  const pendingTx = useRef(null)
  const pendingAct = useRef(null)   // 'edit' | 'attach' (pendências)
  // abre o detalhe da transação da notificação assim que o mês dela estiver carregado
  useEffect(() => {
    if (!pendingTx.current) return
    const tx = allTx.find(t => String(t.id) === pendingTx.current)
    if (tx) {
      pendingTx.current = null
      const act = pendingAct.current; pendingAct.current = null
      // vindo de uma pendência: "sem categoria" abre a edição; "sem comprovante" abre a transação já nos comprovantes
      if (act === 'edit') startEdit(tx)
      else { setDetailTx(tx); if (act === 'attach') setTimeout(() => document.querySelector('[data-attachments]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 350) }
    }
  }, [allTx]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const first = _firstNav.current
    _firstNav.current = false
    if (!navAt) return
    if (navParams?.txId) pendingTx.current = String(navParams.txId)   // vindo de uma notificação: abrir esta transação
    pendingAct.current = navParams?.edit ? 'edit' : navParams?.attach ? 'attach' : null
    // vindo de um aviso do sininho: abre o mês do lançamento (também no primeiro acesso à aba)
    if (navParams?.year && navParams?.month && (navParams.year !== year || navParams.month !== month)) { setYear(navParams.year); setMonth(navParams.month) }
    else if (!first) { reloadCards(); _txLoadRef.current?.() }
  }, [navAt])
  // Layout empilhado no app Android e em telas estreitas (PWA no celular)
  const [narrow, setNarrow] = useState(() => IS_NATIVE || window.innerWidth < 768)
  useEffect(() => {
    if (IS_NATIVE) return
    const onResize = () => setNarrow(window.innerWidth < 768)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const [dragId, setDragId] = useState(null)
  const allTxRef = useRef([])
  useEffect(() => { allTxRef.current = allTx }, [allTx])
  // Se a coluna sort_order ainda não existir no banco, a ordem manual fica salva só neste dispositivo.
  const dbOrderOk = useRef(true)
  const skipReloadUntil = useRef(0)
  const LS_KEY = 'tx-order:' + user.id
  const readLocalOrder = () => { try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}') } catch { return {} } }
  const writeLocalOrder = m => { try { localStorage.setItem(LS_KEY, JSON.stringify(m)) } catch {} }
  const [years, setYears] = useState(() => yearOptions())

  useEffect(() => {
    supabase.from('monthly_periods').select('year').eq('user_id', user.id).order('year')
      .then(({ data: ys }) => setYears(yearOptions((ys || []).map(r => r.year))))
  }, [user.id])

  const getOrCreatePeriod = async () => {
    let { data: p } = await supabase.from('monthly_periods').select('id').eq('user_id', user.id).eq('year', year).eq('month', month).single()
    if (!p) {
      const { data: created } = await supabase.from('monthly_periods').insert({ user_id: user.id, year, month }).select().single()
      p = created
    }
    return p?.id
  }

  // Lançamentos já vistos, por mês: ao trocar de mês aparecem na hora e são atualizados em seguida
  const monthCache = useRef(new Map())
  const advCache = useRef(new Map())   // adiantados de cada mês, para aparecerem na hora
  const shownKey = useRef(null)
  const withOrder = rows => {
    if (rows.length && !('sort_order' in rows[0])) {
      dbOrderOk.current = false
      const local = readLocalOrder()
      return rows.map(t => ({ ...t, sort_order: local[t.id] ?? null }))
    }
    return rows
  }
  const fetchTx = async pid => pid ? ((await supabase.from('transactions').select('*').eq('user_id', user.id).eq('period_id', pid).order('created_at', { ascending: false })).data || []) : []

  const load = useCallback(async () => {
    const key = `${year}-${month}`
    // primeira vez neste mês desde que o app abriu: mostra na hora a última versão guardada neste aparelho e atualiza em seguida
    let cached = monthCache.current.get(key)
    if (!cached) { const snap = readTxSnap(user.id, key); if (snap) { cached = snap.rows; monthCache.current.set(key, snap.rows); if (snap.cats?.length) setCats(c => c.length ? c : snap.cats) } }
    if (shownKey.current !== key) {
      // outro mês: mostra o que já se conhece dele (ou o carregando) enquanto busca
      if (cached) { setAllTx(cached); setLoading(false) } else setLoading(true)
      shownKey.current = key
      setAdvIn(advCache.current.get(key) || [])
    }
    // tudo que não depende do mês, de uma vez só
    // os lançamentos do mês já saem aqui quando o id do mês é conhecido; os que vencem no mês (adiantados) não dependem dele
    const knownPid = knownPeriodId(user.id, year, month)
    const [{ data: c }, { data: periods }, cr, rr, imported, due, knownRows, { data: cardItems }, { data: bRows }] = await Promise.all([
      supabase.from('categories').select('*').eq('user_id', user.id),
      supabase.from('monthly_periods').select('id, year, month').eq('user_id', user.id),
      loadCards(user.id),
      loadRecurring(user.id),
      importedCardIds(user.id, year, month),
      dueInMonth(user.id, year, month),
      knownPid ? fetchTx(knownPid) : Promise.resolve(null),
      // compras dos cartões deste mês e dos 3 anteriores (para prever a fatura ainda não importada)
      supabase.from('card_invoice_items').select('id, card_id, description, amount, purchase_date, installment_number, installment_total, kind, projected, due_year, due_month')
        .eq('user_id', user.id).gte('due_year', month <= 3 ? year - 1 : year).lte('due_year', year),
      supabase.from('category_budgets').select('category_id, year, month, amount, only_month').eq('user_id', user.id),
    ])
    setBudgetRows(bRows || [])
    setMonthItems((cardItems || []).filter(i => i.due_year === year && i.due_month === month && !i.projected))
    setCats(c || [])
    setCards(cr.cards); setCardsReady(cr.ready)
    setRules(rr.rules); setRecurringReady(rr.ready)
    rememberPeriods(user.id, periods)
    let pid = (periods || []).find(p => p.year === year && p.month === month)?.id || null
    let rows = knownRows && knownPid === pid ? knownRows : await fetchTx(pid)
    const adv = pickAdvanced(due, year, month, periods)
    advCache.current.set(key, adv)
    if (shownKey.current === key) setAdvIn(adv)
    // para criar linhas de cartão e recorrentes: o que é deste mês (inclui o que foi adiantado daqui), sem o que foi adiantado de meses seguintes
    const ownOf = r => [...r.filter(t => !isAdvanced(t, year, month)), ...adv]
    // mostra logo o que já existe; linhas de cartão e recorrentes que faltarem entram logo em seguida
    if (shownKey.current === key) { setAllTx(withOrder(rows)); setLoading(false); setImportedCards(cr.ready && cr.cards.length ? imported : new Set()) }
    // Cartões cadastrados: garante a linha de fatura de cada um neste mês
    let changed = cr.ready && cr.cards.length ? await ensureCardInvoices({ userId: user.id, cards: cr.cards, cats: c || [], year, month, periodId: pid, txs: ownOf(rows) }) : false
    if (changed && !pid) pid = await getPeriodId(user.id, year, month)
    if (changed) rows = await fetchTx(pid)
    // Recorrentes e parcelados: cria os lançamentos deste mês que ainda não existem
    if (rr.ready && rr.rules.length && await ensureRecurring({ userId: user.id, rules: rr.rules, year, month, periodId: pid, txs: ownOf(rows), getPeriod: getOrCreatePeriod })) {
      pid = pid || await getPeriodId(user.id, year, month)
      rows = await fetchTx(pid)
    }
    setImportedCards(cr.ready && cr.cards.length ? imported : new Set())
    // Fatura não importada: a linha do cartão passa a mostrar o valor previsto (parcelas + assinaturas)
    const preds = new Map()
    if (cr.ready && cr.cards.length) {
      await loadSubscriptionOverrides(supabase, user.id) // assinaturas marcadas/desmarcadas à mão
      const idxNow = ymIdx(year, month)
      const at = (cid, k) => (cardItems || []).filter(i => String(i.card_id) === String(cid) && ymIdx(i.due_year, i.due_month) === idxNow - k)
      let changedAmt = false
      for (const card of cr.cards) {
        const pr = predictInvoice(at(card.id, 0), [1, 2, 3].map(k => at(card.id, k).filter(i => !i.projected)))
        if (!pr) continue
        preds.set(String(card.id), pr)
        const line = ownOf(rows).find(t => String(t.card_id) === String(card.id))
        if (line && !line.amount_manual && Math.abs(Number(line.amount_actual || 0) - pr.total) >= 0.01) {
          await supabase.from('transactions').update({ amount_actual: pr.total }).eq('id', line.id); changedAmt = true
        }
      }
      if (changedAmt) rows = await fetchTx(pid)
    }
    setPredicted(preds)
    rows = withOrder(rows)
    monthCache.current.set(key, rows)
    writeTxSnap(user.id, key, rows, c || [])
    if (shownKey.current !== key) return // o usuário já trocou de mês
    setAllTx(rows)
    setLoading(false)
    // adianta os meses vizinhos (só leitura) para a troca de mês ser instantânea
    for (const [y, m] of [month === 1 ? [year - 1, 12] : [year, month - 1], month === 12 ? [year + 1, 1] : [year, month + 1]]) {
      const k = `${y}-${m}`, p = (periods || []).find(x => x.year === y && x.month === m)
      if (p && !monthCache.current.has(k)) fetchTx(p.id).then(r => { if (!monthCache.current.has(k)) monthCache.current.set(k, withOrder(r)) })
      if (!advCache.current.has(k)) dueInMonth(user.id, y, m).then(r => { if (!advCache.current.has(k)) advCache.current.set(k, pickAdvanced(r, y, m, periods)) })
    }
  }, [user.id, year, month])

  // Os cards do topo sempre consideram todas as transações do mês; o filtro afeta só a lista.
  const pendingCount = allTx.filter(t => t.status !== 'paid' && (filter === 'all' || t.type === filter)).length
  const list = allTx.filter(t => (filter === 'all' || t.type === filter) && (!onlyPending || t.status !== 'paid'))

  const _txLoadRef = useRef(load)
  useEffect(() => { _txLoadRef.current = load }, [load])
  useEffect(() => { load() }, [load])

  useEffect(() => {
    const ch = supabase.channel('tx-live-' + user.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions', filter: `user_id=eq.${user.id}` }, () => { if (Date.now() > skipReloadUntil.current) _txLoadRef.current() })
      .subscribe()
    return () => supabase.removeChannel(ch)
  }, [user.id])

  const save = async () => {
    const card = formCard()
    const editing = editId ? allTx.find(t => t.id === editId) : null
    const occ = editing ? occurrenceOf(editing, year, month) : { year, month }  // mês do vencimento
    if (!form.description && !card) return
    const payload = {
      description: card ? card.name : form.description,
      amount_actual: parseFloat(form.amount_actual) || 0,
      type: form.type,
      category_id: form.category_id || null,
      payment_method: form.payment_method,
      status: form.status,
      transaction_date: (card && dueDateFor(card, occ.year, occ.month)) || form.transaction_date || null,
      empregador: form.empregador || null,
      ...(cardsReady ? { card_id: card ? card.id : null } : {})
    }
    // data do pagamento: guardada quando fica "Pago" (mantém a que já existia), apagada se volta a pendente
    Object.assign(payload, await paidAtPatch(form.status, editing?.paid_at, editing?.status, form.paid_at ?? undefined))
    if (card && amountLocked()) delete payload.amount_actual
    // previsto manual × estimado: o manual não é sobrescrito pela estimativa até importar a fatura
    if (card && !amountLocked() && await hasManualColumn()) payload.amount_manual = !!form.amount_manual
    // mês em que entra no saldo (adiantar): só muda o período, o vencimento continua o mesmo
    const payKey = form.pay_month || ymKey(year, month)
    // sem vencimento não dá para saber que foi adiantada (o mês do vencimento recriaria o lançamento)
    if (payKey !== ymKey(year, month) && !payload.transaction_date) { alert('Para adiantar, informe a data de vencimento.'); return }
    if (payKey !== ymKey(year, month)) {
      const pm = parseYm(payKey)
      const pid = await getPeriodId(user.id, pm.year, pm.month, true)
      if (pid) payload.period_id = pid
    }
    const repeat = form.repeat || { mode: 'none' }
    const canRepeat = recurringReady && !card
    try {
      if (editId) {
        const tx = allTx.find(t => t.id === editId)
        const rule = ruleOf(tx)
        if (rule && canRepeat) {
          if (repeat.mode === 'none') {
            // parou de repetir: este mês fica, os próximos deixam de ser criados
            await supabase.from('transactions').update(payload).eq('id', editId)
            await endRuleAt(user.id, rule, occ.year, occ.month)
          } else {
            const repeatChanged = repeat.mode !== rule.mode || (repeat.mode === 'count' && +repeat.count !== rule.total_count) || (repeat.mode === 'until' && repeat.until !== rule.end_date)
            if (repeatChanged) await changeRepeat(user.id, rule, repeat, occ.year, occ.month)
            const fields = ['description', 'amount_actual', 'type', 'category_id', 'payment_method', 'transaction_date', 'empregador']
            const dataChanged = fields.some(f => f in payload && String(payload[f] ?? '') !== String(tx[f] ?? ''))
            if (dataChanged) { setScopeAsk({ payload, rule, txId: editId, occ }); return }
            await supabase.from('transactions').update(payload).eq('id', editId)
          }
        } else {
          // categoria trocada: se houver o mesmo lançamento nos próximos meses, pergunta se muda também
          if (payload.category_id && String(payload.category_id) !== String(tx.category_id ?? '')) {
            const fut = await futureTxsLike(user.id, tx, year, month)
            if (fut.length) { setCatFutAsk({ payload, tx, txId: editId, fut, repeat: canRepeat ? repeat : { mode: 'none' } }); return }
          }
          await supabase.from('transactions').update(payload).eq('id', editId)
          if (canRepeat && repeat.mode !== 'none') await createRuleFromTx(user.id, { ...tx, ...payload, id: editId }, repeat, year, month)
        }
      } else {
        const period_id = payload.period_id || await getOrCreatePeriod()
        if (!period_id) return
        const { data: row } = await supabase.from('transactions').insert({ user_id: user.id, ...payload, period_id }).select().single()
        if (row && canRepeat && repeat.mode !== 'none') await createRuleFromTx(user.id, row, repeat, year, month)
      }
    } catch (e) {
      alert('Erro ao salvar a repetição: ' + (e.message || e))
    }
    setShowModal(false)
    setEditId(null)
    setForm(emptyForm)
    load()
  }

  // Desfaz o adiantamento: o lançamento volta para o mês do vencimento
  const undoAdvance = async tx => {
    const pid = await getOrCreatePeriod()
    if (!pid) return
    await supabase.from('transactions').update({ period_id: pid }).eq('id', tx.id)
    load()
  }

  // Resposta do "só este / este e os próximos" ao trocar a categoria de um lançamento não recorrente
  const applyCatFuture = async future => {
    const { payload, tx, txId, fut, repeat } = catFutAsk
    await supabase.from('transactions').update(payload).eq('id', txId)
    if (future) await supabase.from('transactions').update({ category_id: payload.category_id }).in('id', fut.map(t => t.id))
    if (repeat.mode !== 'none') await createRuleFromTx(user.id, { ...tx, ...payload, id: txId }, repeat, year, month)
    setCatFutAsk(null); setShowModal(false); setEditId(null); setForm(emptyForm)
    load()
  }

  // Resposta do "só este mês / este e os próximos" ao editar um lançamento recorrente
  const applyScope = async future => {
    const { payload, rule, txId, occ } = scopeAsk
    await supabase.from('transactions').update(payload).eq('id', txId)
    if (future) await updateRuleFromTx(user.id, rule, payload, occ?.year ?? year, occ?.month ?? month)
    setScopeAsk(null); setShowModal(false); setEditId(null); setForm(emptyForm)
    load()
  }

  // Excluir lançamento recorrente: só este mês (pula o mês) ou este e os próximos (encerra a repetição)
  const removeRecurring = async (tx, future) => {
    const rule = ruleOf(tx)
    const o = occurrenceOf(tx, year, month)
    dropAtt(tx.id)
    await supabase.from('transactions').delete().eq('id', tx.id)
    if (rule) {
      if (future) { const pm = prevMonth(o.year, o.month); await endRuleAt(user.id, rule, pm.year, pm.month) }
      else await skipMonth(rule, o.year, o.month)
    }
    setConfirmDeleteId(null)
    load()
  }

  // Linha de fatura de cartão no formulário: nome e vencimento vêm de Cartões; valor travado se a fatura foi importada
  // O vínculo com cartão só vale para despesas da categoria de cartão de crédito
  const isCardCategory = () => form.type === 'expense' && /cart[aã]o/i.test(cats.find(c => String(c.id) === String(form.category_id))?.name || '')
  const formCard = () => isCardCategory() && form.card_id ? cards.find(c => String(c.id) === String(form.card_id)) || null : null
  const amountLocked = () => !!formCard() && importedCards.has(String(form.card_id))
  // previsão estimada pelas faturas (só enquanto a fatura do mês não foi importada)
  const formPred = () => formCard() && !amountLocked() ? predicted.get(String(form.card_id)) || null : null

  // 🔁 nos recorrentes; "3/24" nos que têm número de vezes
  const recLabel = tx => {
    if (!tx.recurring_id) return null
    const r = ruleOf(tx)
    const label = r?.mode === 'count' && tx.recurrence_index ? `${tx.recurrence_index}/${r.total_count}` : 'mensal'
    return <>{'\u00a0· '}<b title={r ? describeRule(r) : 'Recorrente'} style={{ color: T.brand, fontWeight: 700, whiteSpace: 'nowrap' }}>↻ {label}</b></>
  }


  const downloadCSV = () => {
    const headers = ['Data', 'Descrição', 'Tipo', 'Categoria', 'Valor', 'Status', 'Pagamento']
    const rows = list.map(tx => [
      tx.transaction_date ? new Date(tx.transaction_date + 'T12:00:00').toLocaleDateString('pt-BR') : '',
      '"' + (tx.description || '').replace(/"/g, '""') + '"',
      TYPE[tx.type] || tx.type,
      cats.find(c => c.id === tx.category_id)?.name || '',
      (tx.amount_actual || 0).toFixed(2).replace('.', ','),
      tx.status === 'paid' ? 'Pago' : 'Pendente',
      PAY[tx.payment_method] || tx.payment_method
    ])
    const csv = [headers.join(';'), ...rows.map(r => r.join(';'))].join('\n')
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `transacoes-${MONTH_NAMES[month - 1]}-${year}.csv`; a.click()
    URL.revokeObjectURL(url)
  }

  const startEdit = tx => {
    setForm({
      description: tx.description || '',
      amount_actual: tx.amount_actual || '',
      type: tx.type || 'expense',
      category_id: tx.category_id || '',
      payment_method: tx.payment_method || 'credit_card',
      status: tx.status || 'pending',
      paid_at: tx.paid_at || '',
      transaction_date: tx.transaction_date || '',
      empregador: tx.empregador || '',
      card_id: tx.card_id || '',
      amount_manual: !!tx.amount_manual,
      repeat: (() => { const r = ruleOf(tx); return r ? { mode: r.mode, count: r.total_count || '', until: r.end_date || '' } : { mode: 'none', count: '', until: '' } })(),
      pay_month: ymKey(year, month),
    })
    setEditId(tx.id)
    setShowModal(true)
  }

  const remove = async id => {
    dropAtt(id)
    await supabase.from('transactions').delete().eq('id', id)
    load()
  }

  const markPaid = async tx => {
    await markTxPaid(tx)   // guarda também a data do pagamento
    load()
  }

  const copyFromMonth = async () => {
    if (!copyForm.types.length) return
    setCopying(true)
    const { data: srcPeriod } = await supabase.from('monthly_periods').select('id').eq('user_id', user.id).eq('year', copyForm.srcYear).eq('month', copyForm.srcMonth).single()
    if (!srcPeriod) { alert('Nenhuma transação encontrada no mês de origem.'); setCopying(false); return }
    let q = supabase.from('transactions').select('*').eq('user_id', user.id).eq('period_id', srcPeriod.id)
    if (copyForm.types.length < 3) q = q.in('type', copyForm.types)
    const { data: srcTx } = await q
    if (!srcTx || !srcTx.length) { alert('Nenhuma transação encontrada no mês de origem.'); setCopying(false); return }
    const destPeriodId = await getOrCreatePeriod()
    if (!destPeriodId) { setCopying(false); return }
    const lastDay = new Date(year, month, 0).getDate()
    const { data: destTx } = await supabase.from('transactions').select('card_id').eq('user_id', user.id).eq('period_id', destPeriodId)
    const destCards = new Set((destTx || []).filter(t => t.card_id).map(t => String(t.card_id)))
    // recorrentes não são copiados: a repetição cria o lançamento do mês sozinha
    const inserts = srcTx.filter(tx => !tx.recurring_id && !(tx.card_id && destCards.has(String(tx.card_id)))).map(tx => {
      let newDate = null
      if (tx.transaction_date) {
        const d = new Date(tx.transaction_date + 'T12:00:00')
        const day = Math.min(d.getDate(), lastDay)
        newDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      }
      return { user_id: user.id, period_id: destPeriodId, description: tx.description, amount_actual: tx.amount_actual, type: tx.type, category_id: tx.category_id || null, payment_method: tx.payment_method, status: 'pending', transaction_date: newDate, notes: tx.notes || null, card_name: tx.card_name || null, ...('card_id' in tx ? { card_id: tx.card_id ?? null } : {}), ...('sort_order' in tx ? { sort_order: tx.sort_order ?? null } : {}) }
    })
    if (inserts.length) await supabase.from('transactions').insert(inserts)
    setCopying(false)
    setShowCopyModal(false)
    load()
  }

  const persistOrder = async changes => {
    if (!changes.length) return
    skipReloadUntil.current = Date.now() + 4000
    if (dbOrderOk.current) {
      const results = await Promise.all(changes.map(c => supabase.from('transactions').update({ sort_order: c.sort_order }).eq('id', c.id)))
      if (!results.some(r => r.error)) return
      dbOrderOk.current = false
    }
    const local = readLocalOrder()
    changes.forEach(c => { if (c.sort_order === null) delete local[c.id]; else local[c.id] = c.sort_order })
    writeLocalOrder(local)
  }

  const dragRef = useRef(null)
  const startDrag = (e, tx) => {
    e.preventDefault()
    dragRef.current = { id: String(tx.id), type: tx.type }
    setDragId(String(tx.id))
  }

  useEffect(() => {
    if (!dragId) return
    const onMove = e => {
      const d = dragRef.current
      if (!d) return
      if (e.clientY < 70) window.scrollBy(0, -14)
      else if (e.clientY > window.innerHeight - 90) window.scrollBy(0, 14)
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-txid]')
      if (!el || el.dataset.txid === d.id || el.dataset.txtype !== d.type) return
      const targetId = el.dataset.txid
      setAllTx(prev => {
        const group = sortGroup(prev.filter(t => t.type === d.type), d.type)
        const from = group.findIndex(t => String(t.id) === d.id)
        const to = group.findIndex(t => String(t.id) === targetId)
        if (from < 0 || to < 0) return prev
        const [moved] = group.splice(from, 1)
        group.splice(to, 0, moved)
        const order = new Map(group.map((t, i) => [String(t.id), i]))
        return prev.map(t => order.has(String(t.id)) ? { ...t, sort_order: order.get(String(t.id)) } : t)
      })
    }
    const onUp = () => {
      const d = dragRef.current
      dragRef.current = null
      setDragId(null)
      if (!d) return
      const group = allTxRef.current.filter(t => t.type === d.type)
      persistOrder(group.map(t => ({ id: t.id, sort_order: t.sort_order })))
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [dragId])

  const resetOrder = () => {
    if (!confirm('Restaurar a ordem padrão deste mês? (despesas em ordem alfabética)')) return
    const changed = allTx.filter(t => t.sort_order !== null && t.sort_order !== undefined)
    setAllTx(prev => prev.map(t => ({ ...t, sort_order: null })))
    persistOrder(changed.map(t => ({ id: t.id, sort_order: null })))
  }

  const sumType = type => allTx.filter(t => t.type === type).reduce((a, t) => a + (Number(t.amount_actual) || 0), 0)
  const income = sumType('income')
  const expense = sumType('expense')
  const investments = sumType('investment')
  const balance = income - expense - investments

  // ordem dos blocos (Saldo, Receitas, Despesas, Investimentos, Adiantadas): os grupos seguem a ordem escolhida;
  // Saldo e Adiantadas ficam acima da lista se vierem antes do primeiro grupo, senão abaixo
  const firstGroup = Math.min(...['income', 'expense', 'investment'].map(id => blocks.order.indexOf(id)))
  const saldoTop = blocks.order.indexOf('saldo') < firstGroup, advTop = blocks.order.indexOf('adiantadas') < firstGroup
  const saldoEl = (
      <div style={{ ...box(20), padding: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ fontSize: 13, color: T.muted, fontWeight: 500 }}>Saldo do mês</div>
          {/* Exportar o mês como planilha (abre no Excel) — ícone discreto no canto do cartão */}
          <button onClick={downloadCSV} disabled={!list.length} title="Exportar planilha (abre no Excel)" aria-label="Exportar planilha"
            style={{ background: T.bg, border: 'none', borderRadius: 10, height: 32, padding: '0 10px', display: 'inline-flex', alignItems: 'center', gap: 6, color: T.muted2, fontSize: 12.5, fontWeight: 600, cursor: list.length ? 'pointer' : 'default', fontFamily: 'inherit', opacity: list.length ? 1 : 0.4, margin: '-6px -6px 0 0' }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#1D6F42" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="3" /><path d="M3 9h18M9 21V9" /></svg>Exportar
          </button>
        </div>
        <div style={{ ...s.mono, fontSize: 32, fontWeight: 700, letterSpacing: '-0.03em', color: balance >= 0 ? T.green : T.red, margin: '4px 0 14px' }}>{fmt(balance)}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8 }}>
          {[['Receitas', income, T.green], ['Despesas', expense, T.text], ['Investido', investments, T.text]].map(([l, v, c]) => (
            <div key={l} style={{ background: T.bg, borderRadius: 12, padding: 10, minWidth: 0 }}>
              <div style={{ fontSize: 11.5, color: T.muted, fontWeight: 500 }}>{l}</div>
              <div style={{ ...s.mono, fontSize: 14, fontWeight: 600, color: c, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{fmt(v).replace('R$\u00a0', '')}</div>
            </div>
          ))}
        </div>
      </div>
  )
  const advEl = (!loading && advIn.length > 0) ? (
        <div style={{ ...s.card, padding: 0, overflow: 'hidden', borderStyle: 'dashed' }}>
          <div style={{ padding: '10px 14px', fontSize: 11, fontWeight: 700, color: T.muted2, textTransform: 'uppercase', letterSpacing: 1, borderBottom: `1px solid ${T.border}` }}>⏩ Vencem neste mês, mas foram adiantadas</div>
          {advIn.map(tx => (
            <div key={tx.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderBottom: `1px solid ${T.border}`, opacity: 0.75 }}>
              <div style={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => { setYear(tx.from_year); setMonth(tx.from_month) }}>
                <div style={{ fontSize: 13, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tx.description}</div>
                <div style={{ fontSize: 11, color: T.muted }}>vence <b style={{ color: T.text }}>{fmtDM(tx.transaction_date)}</b> · está em {MONTH_NAMES[tx.from_month - 1]}/{tx.from_year} · {fmt(tx.amount_actual)}{tx.status === 'paid' ? ' · ✓ pago' : ''}</div>
              </div>
              <button onClick={() => undoAdvance(tx)} style={{ ...s.btnS, padding: '5px 10px', fontSize: 12, flexShrink: 0 }}>Trazer de volta</button>
            </div>
          ))}
          <div style={{ padding: '8px 14px', fontSize: 11, color: T.muted }}>Não entram no saldo deste mês.</div>
        </div>
      ) : null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {searching ? (
        <TransactionSearch user={user} cats={cats} cards={cards} rules={rules} navigate={navigate} stamp={allTx}
          onOpenTx={tx => { const y = Math.floor((tx._m - 1) / 12), m = ((tx._m - 1) % 12) + 1; if (tx._m && (y !== year || m !== month)) { setYear(y); setMonth(m) } setDetailTx(tx) }}
          onClose={() => setSearching(false)} />
      ) : (<>
      {/* Mês (um cartão só, setas dentro) → saldo (com Exportar no canto) → filtros; Lançar é o botão + flutuante */}
      <MonthPicker year={year} month={month} onChange={(y, m) => { setYear(y); setMonth(m) }} />

      {saldoTop && saldoEl}

      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: 6, overflowX: 'auto', flex: 1, minWidth: 0, scrollbarWidth: 'none', padding: 2, margin: -2 }}>
          {[['all', 'Todos'], ['income', 'Receitas'], ['expense', 'Despesas'], ['investment', 'Investimentos']].map(([v, l]) => (
            <button key={v} onClick={() => setFilter(v)} style={{
              padding: '7px 12px', borderRadius: 999, fontSize: 13, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap', flexShrink: 0,
              background: filter === v ? T.text : T.surface, color: filter === v ? T.surface : T.muted, border: 'none', boxShadow: s.shadow
            }}>{l}</button>
          )).flatMap((el, k) => k === 0 ? [el, (
            <button key="pend" onClick={() => setOnlyPending(o => !o)} aria-pressed={onlyPending} title="Mostrar só o que falta pagar/receber" style={{
              padding: '7px 12px', borderRadius: 999, fontSize: 13, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap', flexShrink: 0,
              display: 'inline-flex', alignItems: 'center', gap: 6,
              background: onlyPending ? T.yellow : T.surface, color: onlyPending ? '#fff' : T.muted, border: 'none', boxShadow: s.shadow
            }}>Pendentes{pendingCount > 0 && <span style={{ fontSize: 11, fontWeight: 700, minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              background: onlyPending ? 'rgba(255,255,255,.25)' : T.yellow + '22', color: onlyPending ? '#fff' : T.yellow }}>{pendingCount}</span>}</button>
          )] : [el])}
        </div>
      </div>
      {organizing && (
        <p style={{ fontSize: 12, color: T.muted }}>Segure o ⠿ e arraste para mudar a posição dentro de Receitas, Despesas ou Investimentos.</p>
      )}

      {advTop && advEl}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {loading ? <div style={box()}><Loader /></div> : list.length === 0 ? (
          <p style={{ ...box(), color: T.muted, textAlign: 'center', padding: 28, fontSize: 13 }}>{onlyPending && allTx.length ? 'Nada pendente aqui. Tudo pago! 🎉' : 'Nenhuma transação encontrada.'}</p>
        ) : (
          [['income', 'Receitas', T.green], ['expense', 'Despesas', T.red], ['investment', 'Investimentos', T.blue]].sort((a, b) => blocks.order.indexOf(a[0]) - blocks.order.indexOf(b[0])).map(([gType, gLabel, gColor]) => {
            const rawItems = list.filter(t => t.type === gType)
            const gItems = sortGroup(rawItems, gType)
            if (!gItems.length) return null
            const gTotal = gItems.reduce((a, t) => a + (t.amount_actual || 0), 0)
            return (
              <div key={gType} style={{ ...box(), overflow: 'hidden' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 16px 6px' }}>
                  <span style={{ fontSize: 13, fontWeight: 600, color: T.muted }}>{gLabel}</span>
                  <span style={{ ...s.mono, fontSize: 13, fontWeight: 600, color: gType !== 'income' ? T.text : gColor }}>{fmt(gTotal)}</span>
                </div>
                {gItems.map(tx => {
                  const cat = cats.find(c => c.id === tx.category_id)
                  const isDragging = dragId !== null && String(tx.id) === dragId
                  const handle = organizing ? (
                    <span onPointerDown={e => startDrag(e, tx)} title="Arraste para reordenar" style={{ cursor: isDragging ? 'grabbing' : 'grab', touchAction: 'none', userSelect: 'none', color: T.muted, fontSize: 18, lineHeight: 1, padding: '6px 2px', flexShrink: 0 }}>⠿</span>
                  ) : null
                  {
                    // Mesma linha no celular e no computador: texto à esquerda, valor e situação à direita; tocar abre o detalhe.
                    // No computador aparecem também os atalhos de editar e excluir.
                    return (
                      <div key={tx.id} data-txid={tx.id} data-txtype={tx.type} onClick={() => { if (!organizing) setDetailTx(tx) }} style={{ display: 'flex', alignItems: 'center', padding: '11px 16px', borderTop: `1px solid ${T.border}`, gap: 12, cursor: organizing ? 'default' : 'pointer', background: isDragging ? T.blue + '22' : 'transparent', outline: isDragging ? `1px dashed ${T.blue}` : 'none', userSelect: organizing ? 'none' : 'auto' }}>
                        {handle}
                        {invoiceCard(tx) ? <span style={{ position: 'relative', display: 'inline-flex', flexShrink: 0 }}><CardBadge card={invoiceCard(tx)} size={38} /><span style={{ position: 'absolute', inset: 0, borderRadius: 11, boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.14)', pointerEvents: 'none' }} /></span> : <CategoryIcon cat={cat} size={38} />}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 14.5, fontWeight: 500, color: T.text, lineHeight: 1.3, overflowWrap: 'anywhere' }}>
                            {tx.description}{attOf(tx).length > 0 && <svg aria-label="tem comprovante" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: 6, verticalAlign: '-2px', color: T.muted }}><path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" /></svg>}
                          </div>
                          <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2, lineHeight: 1.4 }}>{invoiceCard(tx) ? 'Cartão' : (cat?.name || TYPE[tx.type])}{tx.empregador ? ` · ${tx.empregador}` : ''}{tx.transaction_date && !isAdvanced(tx, year, month) ? <>{'\u00a0· '}<span style={{ whiteSpace: 'nowrap' }}>{tx.type === 'expense' ? 'vence' : 'dia'} <b style={{ color: T.text, fontWeight: 600 }}>{fmtDM(tx.transaction_date)}</b></span></> : null}{recLabel(tx)}</div>
                          {isAdvanced(tx, year, month) && <div style={{ fontSize: 11, color: T.blue, marginTop: 2 }}>⏩ Adiantada · vence <b style={{ fontWeight: 700 }}>{fmtDM(tx.transaction_date)}</b></div>}
                          {invoiceCard(tx) && (
                            <button onClick={e => { e.stopPropagation(); openInvoice(tx) }} title="Ver fatura" style={{ marginTop: 4, color: T.brand, background: 'none', border: 'none', fontSize: 12, fontWeight: 600, cursor: 'pointer', padding: 0, whiteSpace: 'nowrap', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 4 }}>Ver fatura <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="m9 18 6-6-6-6" /></svg></button>
                          )}
                        </div>
                        <div style={{ flexShrink: 0, minWidth: 96, textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 3 }}>
                          <div style={{ ...s.mono, fontSize: 14.5, fontWeight: 600, color: tx.type === 'income' ? T.green : T.text, whiteSpace: 'nowrap' }}>{fmt(tx.amount_actual)}</div>
                          {tx.card_id && !isAdvanced(tx, year, month) && !importedCards.has(String(tx.card_id)) && (tx.amount_manual || predicted.has(String(tx.card_id))) && <div style={{ fontSize: 10, color: T.muted }}>{tx.amount_manual ? 'previsto · manual' : 'previsto · estimado'}</div>}
                          {(() => {
                            const late = tx.status !== 'paid' && tx.transaction_date && tx.transaction_date < new Date().toISOString().slice(0, 10)
                            const pill = (txt, c) => <span style={{ fontSize: 11, fontWeight: 600, color: c, background: c + '1a', borderRadius: 999, padding: '2px 8px' }}>{txt}</span>
                            return tx.status === 'paid' ? pill(tx.type === 'income' ? 'Recebido' : 'Pago', T.green) : <>
                              {pill(late ? 'Atrasado' : 'Pendente', late ? T.red : T.yellow)}
                              <button onClick={e => { e.stopPropagation(); markPaid(tx) }} style={{ fontSize: 11.5, fontWeight: 600, color: '#fff', background: T.brand, border: 'none', borderRadius: 999, padding: '3px 11px', cursor: 'pointer', fontFamily: 'inherit' }}>{tx.type === 'income' ? 'Receber' : 'Pagar'}</button>
                            </>
                          })()}
                        </div>
                        {!narrow && !organizing && (
                          <div style={{ display: 'flex', gap: 2, flexShrink: 0, marginLeft: 4 }}>
                            <button onClick={e => { e.stopPropagation(); startEdit(tx) }} title="Editar" aria-label="Editar" style={iconAct}>
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
                            </button>
                            <button onClick={e => { e.stopPropagation(); setConfirmDeleteId(tx.id) }} title="Excluir" aria-label="Excluir" style={iconAct}>
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /></svg>
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  }
                })}
              </div>
            )
          })
        )}
      </div>

      {!loading && list.length > 0 && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: 16, marginTop: -4 }}>
          <button onClick={() => setOrganizing(o => !o)} style={{ background: 'none', border: 'none', color: organizing ? T.brand : T.muted, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', padding: '6px 4px' }}>{organizing ? '✓ Concluir' : '↕ Organizar a ordem'}</button>
          {organizing && <button onClick={resetOrder} title="Voltar à ordem padrão (despesas A→Z)" style={{ background: 'none', border: 'none', color: T.muted, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', padding: '6px 4px' }}>Ordem A→Z</button>}
        </div>
      )}

      {!advTop && advEl}
      {!saldoTop && saldoEl}
      {!loading && <BlocksEditor layout={blocks} />}
      <div aria-hidden="true" style={{ height: 56 }} />{/* espaço para o botão + não cobrir a última linha */}
      {/* Lançar: botão + flutuante no canto (acima das abas no celular) */}
      {!showModal && (
        <button onClick={() => { setEditId(null); setForm(emptyForm); setShowModal(true) }} aria-label="Lançar transação" title="Lançar transação"
          style={{ position: 'fixed', right: 20, bottom: narrow ? 'calc(64px + 16px + env(safe-area-inset-bottom, 0px))' : 28, zIndex: 150,
            width: 56, height: 56, borderRadius: 18, border: 'none', background: T.brand, color: '#fff', cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 8px 20px rgba(15,118,110,.35), 0 2px 6px rgba(0,0,0,.15)' }}>
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
        </button>
      )}
      </>)}

      {showModal && (
        <Modal title={editId ? 'Editar Transação' : 'Nova Transação'} onClose={() => { setShowModal(false); setEditId(null); setForm(emptyForm) }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label style={s.label}>Tipo</label>
              <div style={{ display: 'flex', gap: 6 }}>
                {[['income', 'Receita', T.green], ['expense', 'Despesa', T.red], ['investment', 'Investimento', T.blue]].map(([v, l, c]) => (
                  <button key={v} onClick={() => setForm({ ...form, type: v })} style={{ flex: 1, padding: '7px 0', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer', background: form.type === v ? c + '22' : T.surface2, color: form.type === v ? c : T.muted2, border: `1px solid ${form.type === v ? c + '44' : T.border}` }}>{l}</button>
                ))}
              </div>
            </div>
            {formCard() ? (
              <div style={{ background: T.surface2, border: `1px solid ${T.border}`, borderRadius: 8, padding: '10px 12px', fontSize: 13, color: T.text }}>
                <CardBadge card={formCard()} size={18} /> <b>{formCard().name}</b>{formCard().due_day ? ` · vence dia ${formCard().due_day}` : ''}
                <div style={{ fontSize: 11, color: T.muted, marginTop: 2 }}>Nome e vencimento vêm do cadastro em Cartões.</div>
              </div>
            ) : (
              <>
                <div>
                  <label style={s.label}>Descrição</label>
                  <input style={s.input} placeholder="Ex: Aluguel" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
                </div>
                <div>
                  <label style={s.label}>{form.type === 'income' ? 'Recebimento' : form.type === 'investment' ? 'Data do investimento' : 'Vencimento'}</label>
                  <input style={s.input} type="date" value={form.transaction_date} onChange={e => setForm({ ...form, transaction_date: e.target.value })} />
                </div>
              </>
            )}
            <div>
              <label style={s.label}>Valor (R$)</label>
              <input style={{ ...s.input, opacity: amountLocked() ? 0.6 : 1 }} type="number" placeholder="0.00" disabled={amountLocked()} value={form.amount_actual} onChange={e => setForm({ ...form, amount_actual: e.target.value, amount_manual: !!formCard() })} />
              {amountLocked() && <div style={{ fontSize: 11, color: T.muted, marginTop: 4 }}>Valor da fatura importada. Para mudar, importe o PDF de novo em "Ver fatura".</div>}
              {formCard() && !amountLocked() && (form.amount_manual
                ? <div style={{ fontSize: 11, color: T.muted, marginTop: 4 }}>Previsto <b>manual</b>: fica com este valor até você importar a fatura em "Ver fatura".{formPred() && <> <button type="button" onClick={() => setForm({ ...form, amount_actual: formPred().total.toFixed(2), amount_manual: false })} style={{ background: 'none', border: 'none', padding: 0, color: T.brand, fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'underline' }}>Usar o estimado ({fmt(formPred().total)})</button></>}</div>
                : formPred() ? <div style={{ fontSize: 11, color: T.muted, marginTop: 4 }}>Previsto <b>estimado</b> pelas faturas (parcelas + assinaturas). Se quiser, digite o seu valor previsto; ele vale até você importar a fatura.</div>
                : <div style={{ fontSize: 11, color: T.muted, marginTop: 4 }}>Digite o valor previsto; ele vale até você importar a fatura em "Ver fatura".</div>)}
            </div>
            <div>
              <label style={s.label}>Categoria</label>
              <select style={s.input} value={form.category_id} onChange={e => setForm({ ...form, category_id: e.target.value })}>
                <option value="">Selecionar...</option>
                {cats.filter(c => c.type === form.type).map(c => <option key={c.id} value={c.id}>{catEmoji(c)} {c.name}</option>)}
              </select>
              {form.type === 'expense' && form.category_id && (() => {
                // Orçamento: quanto já foi gasto nesta categoria no mês
                const lim = effectiveLimits(budgetRows, year, month).get(String(form.category_id))
                if (!lim) return null
                const spent = spendFromLines(expenseLines(allTx, monthItems)).get(String(form.category_id)) || 0
                const lv = budgetLevel(spent, lim.amount)
                const cat = cats.find(c => String(c.id) === String(form.category_id))
                return <div style={{ fontSize: 11, marginTop: 5, color: lv === 'over' ? T.red : lv === 'warn' ? T.yellow : T.muted2 }}>🧮 {cat?.name}: {fmt(spent)} de {fmt(lim.amount)} este mês ({Math.round(spent / lim.amount * 100)}%)</div>
              })()}
            </div>
            {cardsReady && isCardCategory() && cards.length > 0 && (
              <div>
                <label style={s.label}>É a fatura de qual cartão?</label>
                <select style={s.input} value={form.card_id} onChange={e => setForm({ ...form, card_id: e.target.value })}>
                  <option value="">Nenhum</option>
                  {cards.map(c => <option key={c.id} value={c.id}>💳 {c.name}</option>)}
                </select>
              </div>
            )}
            {form.type === 'income' && (EMPLOYERS.length > 0 || form.empregador) && (
              <div>
                <label style={s.label}>Empregador</label>
                <select style={s.input} value={form.empregador} onChange={e => setForm({ ...form, empregador: e.target.value })}>
                  <option value="">Selecionar...</option>
                  {[...new Set([...EMPLOYERS, ...(form.empregador ? [form.empregador] : [])])].map(e => <option key={e} value={e}>{e}</option>)}
                </select>
              </div>
            )}
            <div className="fmg" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={s.label}>Pagamento</label>
                <select style={s.input} value={form.payment_method} onChange={e => setForm({ ...form, payment_method: e.target.value })}>
                  {[['credit_card', 'Crédito'], ['debit_card', 'Débito'], ['pix', 'Pix'], ['cash', 'Dinheiro'], ['bank_transfer', 'TED/DOC'], ['other', 'Outro']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              <div>
                <label style={s.label}>Status</label>
                <select style={s.input} value={form.status} onChange={e => setForm({ ...form, status: e.target.value, ...(e.target.value === 'paid' && !form.paid_at && (editing?.status !== 'paid') ? { paid_at: todayLocal() } : {}) })}>
                  <option value="pending">Pendente</option>
                  <option value="paid">Pago</option>
                </select>
              </div>
            </div>
            {form.status === 'paid' && (
              <div>
                <label style={s.label}>{form.type === 'income' ? 'Data do recebimento' : 'Data do pagamento'}</label>
                <input style={s.input} type="date" value={form.paid_at || ''} onChange={e => setForm({ ...form, paid_at: e.target.value })} aria-label="Data do pagamento" />
                {!form.paid_at && <div style={{ fontSize: 11, color: T.muted, marginTop: 4 }}>Opcional. Em branco, fica sem data de pagamento.</div>}
              </div>
            )}
            {recurringReady && !formCard() && (
              <div>
                <label style={s.label}>Repetir</label>
                <select style={s.input} value={form.repeat?.mode || 'none'} onChange={e => setForm({ ...form, repeat: { ...form.repeat, mode: e.target.value } })}>
                  <option value="none">Não repetir</option>
                  <option value="forever">Todo mês, sem data para acabar</option>
                  <option value="count">Por um número de vezes (parcelado)</option>
                  <option value="until">Todo mês até uma data</option>
                </select>
                {form.repeat?.mode === 'count' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                    <input style={{ ...s.input, width: 100 }} type="number" min="2" max="360" placeholder="24" value={form.repeat.count} onChange={e => setForm({ ...form, repeat: { ...form.repeat, count: e.target.value } })} />
                    <span style={{ fontSize: 12, color: T.muted2 }}>vezes, contando este mês</span>
                  </div>
                )}
                {form.repeat?.mode === 'until' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                    <span style={{ fontSize: 12, color: T.muted2 }}>até</span>
                    <input style={{ ...s.input, width: 170 }} type="date" value={form.repeat.until} onChange={e => setForm({ ...form, repeat: { ...form.repeat, until: e.target.value } })} />
                  </div>
                )}
                {editId && (() => {
                  const tx = allTx.find(t => t.id === editId); const r = ruleOf(tx)
                  return r ? <div style={{ fontSize: 11, color: T.muted, marginTop: 6 }}>🔁 {r.mode === 'count' && tx.recurrence_index ? `Lançamento ${tx.recurrence_index} de ${r.total_count} · ` : ''}{describeRule(r)}</div> : null
                })()}
              </div>
            )}
            {(() => {
              // Adiantar: em que mês o lançamento entra no saldo (o vencimento não muda)
              const editing = editId ? allTx.find(t => t.id === editId) : null
              const occ = editing ? occurrenceOf(editing, year, month) : { year, month }
              const card = formCard()
              const dueDate = (card && dueDateFor(card, occ.year, occ.month)) || form.transaction_date || null
              const due = dueDate ? { year: +dueDate.slice(0, 4), month: +dueDate.slice(5, 7) } : occ
              const cur = form.pay_month || ymKey(year, month)
              const opts = []
              for (let n = 0; n <= 3; n++) { const m = shiftYm(due.year, due.month, -n); opts.push(ymKey(m.year, m.month)) }
              if (!opts.includes(cur)) opts.push(cur)
              opts.sort().reverse()
              const label = k => { const m = parseYm(k); return `${MONTH_NAMES[m.month - 1]}/${m.year}` }
              const advanced = dueDate && ymIdx(parseYm(cur).year, parseYm(cur).month) < dateIdx(dueDate)
              return (
                <div>
                  <label style={s.label}>⏩ Adiantar pagamento</label>
                  <select style={{ ...s.input, opacity: dueDate ? 1 : 0.6 }} disabled={!dueDate} value={cur} onChange={e => setForm({ ...form, pay_month: e.target.value })}>
                    {opts.map(k => <option key={k} value={k}>{k === ymKey(due.year, due.month) ? `Não adiantar (pagar em ${label(k)})` : `Pagar em ${label(k)}`}</option>)}
                  </select>
                  <div style={{ fontSize: 11, color: advanced ? T.blue : T.muted, marginTop: 4 }}>
                    {!dueDate ? 'Para adiantar, informe a data de vencimento acima.' : advanced ? `Pagamento adiantado para ${label(cur)}: entra no saldo desse mês e continua vencendo em ${fmtDM(dueDate)}.` : 'Escolha um mês anterior se for pagar antes do vencimento.'}
                  </div>
                </div>
              )
            })()}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => { setShowModal(false); setEditId(null); setForm(emptyForm) }} style={s.btnS}>Cancelar</button>
              <button onClick={save} style={s.btnP}>Salvar</button>
            </div>
          </div>
        </Modal>
      )}

      {showCopyModal && (
        <Modal title="Copiar transações para este mês" onClose={() => setShowCopyModal(false)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <label style={s.label}>Copiar de</label>
              <div className="fmg" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <select style={s.input} value={copyForm.srcMonth} onChange={e => setCopyForm({ ...copyForm, srcMonth: +e.target.value })}>
                  {MONTHS.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}
                </select>
                <select style={s.input} value={copyForm.srcYear} onChange={e => setCopyForm({ ...copyForm, srcYear: +e.target.value })}>
                  {years.map(y => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label style={s.label}>Para</label>
              <div style={{ ...s.input, color: T.muted2 }}>{MONTHS[month - 1]} {year}</div>
            </div>
            <div>
              <label style={s.label}>Tipos</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {[['income', 'Receitas', T.green], ['expense', 'Despesas', T.red], ['investment', 'Investimentos', T.blue]].map(([v, l, c]) => {
                  const checked = copyForm.types.includes(v)
                  return (
                    <button key={v} onClick={() => setCopyForm({ ...copyForm, types: checked ? copyForm.types.filter(t => t !== v) : [...copyForm.types, v] })} style={{ padding: '7px 14px', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer', background: checked ? c + '22' : T.surface2, color: checked ? c : T.muted2, border: `1px solid ${checked ? c + '44' : T.border}` }}>{l}</button>
                  )
                })}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => setShowCopyModal(false)} style={s.btnS}>Cancelar</button>
              <button onClick={copyFromMonth} disabled={copying || !copyForm.types.length} style={{ ...s.btnP, opacity: copying || !copyForm.types.length ? 0.6 : 1 }}>
                {copying ? 'Copiando...' : 'Copiar'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {catFutAsk && (
        <Modal title="Alterar categoria" onClose={() => setCatFutAsk(null)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ fontSize: 14, color: T.muted2, lineHeight: 1.5 }}>"{catFutAsk.tx.description}" também aparece em {catFutAsk.fut.length} {catFutAsk.fut.length === 1 ? 'mês seguinte' : 'meses seguintes'}. Mudar a categoria em quais?</p>
            <button onClick={() => applyCatFuture(false)} style={s.btnS}>Só este mês</button>
            <button onClick={() => applyCatFuture(true)} style={s.btnP}>Este e os próximos</button>
            <button onClick={() => setCatFutAsk(null)} style={{ ...s.btnS, border: 'none' }}>Cancelar</button>
          </div>
        </Modal>
      )}

      {scopeAsk && (
        <Modal title="Alterar lançamento recorrente" onClose={() => setScopeAsk(null)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ fontSize: 14, color: T.muted2, lineHeight: 1.5 }}>Aplicar a alteração a quais meses?</p>
            <button onClick={() => applyScope(false)} style={s.btnS}>Só este mês</button>
            <button onClick={() => applyScope(true)} style={s.btnP}>Este e os próximos</button>
            <button onClick={() => setScopeAsk(null)} style={{ ...s.btnS, border: 'none' }}>Cancelar</button>
          </div>
        </Modal>
      )}

      {confirmDeleteId && (
        <Modal title="Excluir transação" onClose={() => setConfirmDeleteId(null)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            {(() => {
              const tx = allTx.find(t => t.id === confirmDeleteId)
              if (tx?.recurring_id && ruleOf(tx)) return (
                <>
                  <p style={{ fontSize: 14, color: T.muted2, lineHeight: 1.5 }}>"{tx.description}" é um lançamento recorrente. O que deseja excluir?</p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <button onClick={() => removeRecurring(tx, false)} style={{ ...s.btnS, color: T.red, borderColor: T.red + '55' }}>Só este mês</button>
                    <button onClick={() => removeRecurring(tx, true)} style={{ ...s.btnP, background: T.red }}>Este e os próximos (encerra a repetição)</button>
                    <button onClick={() => setConfirmDeleteId(null)} style={s.btnS}>Cancelar</button>
                  </div>
                </>
              )
              return (
                <>
                  <p style={{ fontSize: 14, color: T.muted2, lineHeight: 1.5 }}>Tem certeza que deseja excluir esta transação? Esta ação não pode ser desfeita.</p>
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                    <button onClick={() => setConfirmDeleteId(null)} style={s.btnS}>Cancelar</button>
                    <button onClick={() => { remove(confirmDeleteId); setConfirmDeleteId(null) }} style={{ ...s.btnP, background: T.red }}>Excluir</button>
                  </div>
                </>
              )
            })()}
          </div>
        </Modal>
      )}

      {detailTx && (() => {
        const dc = cats.find(c => c.id === detailTx.category_id)
        const row = (label, value) => value != null && value !== '' ? (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '9px 0', borderBottom: `1px solid ${T.border}`, gap: 12 }}>
            <span style={{ fontSize: 12, color: T.muted, flexShrink: 0 }}>{label}</span>
            <span style={{ fontSize: 13, color: T.text, textAlign: 'right' }}>{value}</span>
          </div>
        ) : null
        return (
          <Modal title={detailTx.description} onClose={() => setDetailTx(null)}>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ textAlign: 'center', padding: '8px 0 16px' }}>
                <div style={{ fontSize: 36, marginBottom: 6 }}>{dc ? catEmoji(dc) : '💸'}</div>
                <div style={{ ...s.mono, fontSize: 24, fontWeight: 700, color: detailTx.type === 'income' ? T.green : detailTx.type === 'investment' ? T.blue : T.red }}>
                  {fmt(detailTx.amount_actual)}
                </div>
                <div style={{ fontSize: 11, color: detailTx.status === 'paid' ? T.green : T.yellow, marginTop: 4 }}>
                  {detailTx.status === 'paid' ? '✓ Pago' : '⏳ Pendente'}
                </div>
              </div>
              {row('Tipo', TYPE[detailTx.type])}
              {row('Categoria', dc ? `${catEmoji(dc)} ${dc.name}` : '—')}
              {detailTx.empregador ? row('Empregador', detailTx.empregador) : null}
              {row('Valor', fmt(detailTx.amount_actual))}
              {row('Pagamento', PAY[detailTx.payment_method] || detailTx.payment_method)}
              {detailTx.card_name ? row('Cartão', detailTx.card_name) : null}
              {row(detailTx.type === 'income' ? 'Recebimento' : detailTx.type === 'investment' ? 'Data do investimento' : 'Vencimento', detailTx.transaction_date ? new Date(detailTx.transaction_date + 'T12:00:00').toLocaleDateString('pt-BR') : '—')}
              {detailTx.paid_at ? row(detailTx.type === 'income' ? 'Recebido em' : 'Pago em', new Date(detailTx.paid_at + 'T12:00:00').toLocaleDateString('pt-BR')) : null}
              {(() => {
                // Cartão: fechamento desta fatura e melhor dia de compra (dia seguinte ao fechamento)
                const card = invoiceCard(detailTx)
                const isCardLine = detailTx.type === 'expense' && /cart[aã]o/i.test(dc?.name || '')
                if (!card) return isCardLine ? row('Fechamento', <span style={{ color: T.muted }}>cadastre o cartão em Cartões para ver</span>) : null
                if (!card.closing_day) return row('Fechamento', <span style={{ color: T.muted }}>não informado (preencha em Cartões)</span>)
                const o = occurrenceOf(detailTx, year, month)
                const due = detailTx.transaction_date || dueDateFor(card, o.year, o.month)
                const dy = due ? +due.slice(0, 4) : o.year, dm = due ? +due.slice(5, 7) : o.month
                // fecha no mesmo mês do vencimento se o dia de fechamento vem antes; senão, no mês anterior
                const cm = card.due_day && card.closing_day < card.due_day ? { year: dy, month: dm } : shiftYm(dy, dm, -1)
                const close = new Date(cm.year, cm.month - 1, Math.min(card.closing_day, new Date(cm.year, cm.month, 0).getDate()))
                const best = new Date(close); best.setDate(best.getDate() + 1)
                const f = d => d.toLocaleDateString('pt-BR')
                return <>{row('Fechamento', f(close))}{row('Melhor dia de compra', `${f(best)} em diante`)}</>
              })()}
              {row('Criado em', new Date(detailTx.created_at).toLocaleString('pt-BR'))}
              {detailTx.notes ? row('Notas', detailTx.notes) : null}
              <ProjectItemSelect user={user} tx={detailTx} onChanged={v => { setDetailTx(d => d && { ...d, project_item_id: v }); setAllTx(l => l.map(t => t.id === detailTx.id ? { ...t, project_item_id: v } : t)) }} />
              <AssetSelect user={user} tx={detailTx} onChanged={v => { setDetailTx(d => d && { ...d, asset_id: v }); setAllTx(l => l.map(t => t.id === detailTx.id ? { ...t, asset_id: v } : t)) }} />
              <AttachmentsBox tx={detailTx} items={attOf(detailTx)} onChange={loadAtt} />
              {detailTx.type === 'income' && <PayslipTxBox user={user} tx={detailTx} onChanged={() => { loadAtt(); load() }} />}
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16, flexWrap: 'wrap' }}>
                <button onClick={() => { const id = detailTx.id; setDetailTx(null); setConfirmDeleteId(id) }} style={{ ...s.btnS, color: T.red, borderColor: T.red + '55', marginRight: 'auto' }}>🗑 Excluir</button>
                {detailTx.status !== 'paid' && <button onClick={() => { markPaid(detailTx); setDetailTx(null) }} style={{ ...s.btnS, color: T.green, borderColor: T.green + '66' }}>✓ Pagar</button>}
                <button onClick={() => { setDetailTx(null); startEdit(detailTx) }} style={s.btnP}>✏ Editar</button>
              </div>
            </div>
          </Modal>
        )
      })()}
    </div>
  )
}
