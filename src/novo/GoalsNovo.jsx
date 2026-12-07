import React, { useState, useEffect } from 'react'
import { usePageBlocks, BlocksEditor } from './PageBlocks.jsx'
import { catEmoji } from '../lib/catEmoji.js'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { fmt } from '../lib/format.js'
import Modal from '../components/Modal.jsx'
import { groupOf } from '../lib/incomeGroups.js'
import { describeRule, endRuleAt } from '../lib/recurring.js'
import { loadGoalPlan } from '../lib/goalPlan.js'
import { isSyncedInvestment } from '../lib/invest.js'
import { GROUP_LABEL, groupOfInv, sourcesOf, resolveSources, claimedByOthers, sourcesConflict } from '../lib/goalSources.js'

const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const ymIdx = (y, m) => y * 12 + m
const nowIdx = () => { const d = new Date(); return ymIdx(d.getFullYear(), d.getMonth() + 1) }
const idxLabel = i => `${MES[(i - 1) % 12]}/${Math.floor((i - 1) / 12)}`
// meses de aporte até o prazo (do mês que vem até o mês do prazo; no mínimo 1)
const monthsUntil = deadline => { if (!deadline) return null; const [y, m] = deadline.split('-').map(Number); return Math.max(1, ymIdx(y, m) - nowIdx()) }

// categoria da meta → [rótulo, ícone de linha, cor]
const CATS = {
  emergency_fund: ['Reserva de emergência', <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />, '#0f766e'],
  property: ['Imóvel', <><path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M9 22V12h6v10" /></>, '#2563eb'],
  vehicle: ['Veículo', <><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9L18 10l-2.7-3.6A2 2 0 0 0 13.7 6H7.2a2 2 0 0 0-1.7.9L3 10l-.7 1.1c-.2.3-.3.6-.3.9v4c0 .6.4 1 1 1h2" /><circle cx="7" cy="17" r="2" /><circle cx="17" cy="17" r="2" /><path d="M9 17h6" /></>, '#ea580c'],
  travel: ['Viagem', <path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z" />, '#0284c7'],
  education: ['Educação', <><path d="M22 10 12 5 2 10l10 5 10-5z" /><path d="M6 12v5c3 3 9 3 12 0v-5" /></>, '#7c3aed'],
  retirement: ['Aposentadoria', <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>, '#d97706'],
  other: ['Outro', <><circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" /></>, '#db2777'],
}
const Tile = ({ cat, size = 40 }) => {
  const [, d, color] = CATS[cat] || CATS.other
  return (
    <span style={{ width: size, height: size, borderRadius: 12, background: color + '1f', color, display: 'inline-grid', placeItems: 'center', flexShrink: 0 }}>
      <svg width={Math.round(size * 0.52)} height={Math.round(size * 0.52)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
    </span>
  )
}

// Metas no visual novo (o clássico continua em components/Goals.jsx, sem mudanças)
const GOAL_BLOCKS = [{ id: 'summary', label: 'Guardado para as metas' }, { id: 'mensal', label: 'Por mês para as metas' }, { id: 'reserva', label: 'Sugestão de reserva de emergência' }, { id: 'metas', label: 'Metas' }, { id: 'concluidas', label: 'Concluídas' }]
export default function GoalsNovo({ user, visible, focusId, onOpenProject }) {
  const blocks = usePageBlocks('metas', GOAL_BLOCKS)
  const s = makeS()
  const box = (r = 18) => ({ background: T.surface, borderRadius: r, boxShadow: s.shadow, border: 'none' })
  const btnP = { height: 42, borderRadius: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '0 16px', fontWeight: 600, fontSize: 14, border: 'none', background: T.brand, color: '#fff', cursor: 'pointer', fontFamily: 'inherit' }
  const btnS = { ...box(12), height: 42, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '0 16px', fontWeight: 600, fontSize: 14, color: T.text, cursor: 'pointer', fontFamily: 'inherit' }
  const [list, setList] = useState([])
  const [invList, setInvList] = useState([])
  const [prodByName, setProdByName] = useState(new Map())   // nome da aplicação → produto do extrato (grupo)
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editId, setEditId] = useState(null)   // meta em edição (null = nova)
  const [rules, setRules] = useState([])       // lançamentos recorrentes de investimento (aportes)
  const [invCats, setInvCats] = useState([])   // categorias de investimento
  const [ap, setAp] = useState(null)           // janela do aporte mensal: { goal, mode, amount, day, start, category_id, rule_id }
  const [apBusy, setApBusy] = useState(false)
  const [plan, setPlan] = useState(null)       // renda e gastos essenciais médios (para o resumo e a reserva)
  const [showDone, setShowDone] = useState(false)
  const [projOf, setProjOf] = useState(new Map())   // meta → projeto ligado (o projeto define valor alvo e prazo)
  useEffect(() => { if (focusId) setTimeout(() => document.getElementById('goal-' + focusId)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250) }, [focusId])
  const emptyForm = { title: '', target_amount: '', current_amount: '0', deadline: '', category: 'other', investment_id: '', sources: [] }
  const [form, setForm] = useState(emptyForm)

  const load = async () => {
    setLoading(true)
    const [{ data: d }, { data: inv }] = await Promise.all([
      supabase.from('financial_goals').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
      supabase.from('investments').select('id,name,institution,status,current_amount').eq('user_id', user.id),
    ]).then(([a, b]) => [a, { ...b, data: (b.data || []).filter(isSyncedInvestment) }])   // metas usam só as aplicações importadas do extrato
    const [{ data: rr }, { data: cc }, { data: pos }] = await Promise.all([
      supabase.from('recurring_rules').select('*').eq('user_id', user.id).eq('type', 'investment'),
      supabase.from('categories').select('id,name,icon,type,income_group').eq('user_id', user.id).eq('type', 'investment'),
      supabase.from('invest_positions').select('asset, asset_group, product').eq('user_id', user.id),
    ])
    const pbn = new Map((pos || []).map(p => [p.asset_group || p.asset, p.product]))
    setProdByName(pbn)
    setRules((rr || []).filter(r => r.active !== false))
    supabase.from('projects').select('id, name, goal_id').eq('user_id', user.id).then(({ data, error }) => { if (!error) setProjOf(new Map((data || []).filter(p => p.goal_id).map(p => [String(p.goal_id), p]))) })
    setInvCats(cc || [])
    // Meta ligada a uma aplicação: o "já tenho" é o saldo atual da aplicação (extrato importado ou valor manual).
    // Guarda o valor também na meta, para o clássico e o backup verem o mesmo número.
    // várias aplicações ou grupos: soma os saldos
    const goals = (d || []).map(g => {
      const src = sourcesOf(g)
      if (!src.length || g.status === 'completed') return g   // concluída: o valor fica congelado
      const { total } = resolveSources(src, inv || [], pbn)
      if (Math.abs(total - Number(g.current_amount || 0)) >= 0.01) {
        supabase.from('financial_goals').update({ current_amount: total }).eq('id', g.id).then(() => {})
        return { ...g, current_amount: total }
      }
      return g
    })
    setList(goals)
    setInvList(inv || [])
    setLoading(false)
  }

  // a tela fica montada em segundo plano: recarrega ao voltar para ela (o saldo da aplicação pode ter mudado)
  useEffect(() => { if (visible !== false) { load(); loadGoalPlan(user.id).then(setPlan).catch(() => setPlan(null)) } }, [visible]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const ch = supabase.channel('goals-live-novo-' + user.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'financial_goals', filter: `user_id=eq.${user.id}` }, () => load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'investments', filter: `user_id=eq.${user.id}` }, () => load())
      .subscribe()
    return () => supabase.removeChannel(ch)
  }, [user.id])

  const formRes = () => form.sources.length ? resolveSources(form.sources, invList, prodByName) : null
  const save = async () => {
    if (!form.title) return
    const conflict = sourcesConflict(form.sources, list, editId, invList, prodByName)
    if (conflict) { alert(conflict + ' Cada aplicação ou grupo só pode estar em uma meta.'); return }
    const res = formRes()
    const onlyInvs = form.sources.filter(x => x.startsWith('inv:'))
    const row = {
      title: form.title,
      category: form.category,
      target_amount: parseFloat(form.target_amount) || 0,
      current_amount: res ? res.total : parseFloat(form.current_amount) || 0,
      deadline: form.deadline || null,
      // uma aplicação só: também em investment_id (o clássico entende); várias ou grupo: investment_sources
      investment_id: form.sources.length === 1 && onlyInvs.length === 1 ? onlyInvs[0].slice(4) : null,
      investment_sources: form.sources.length ? form.sources : null,
    }
    const q = editId ? supabase.from('financial_goals').update(row).eq('id', editId).eq('user_id', user.id) : supabase.from('financial_goals').insert({ user_id: user.id, ...row, status: 'active' })
    let { error } = await q
    if (error && /investment_sources/.test(error.message || '')) {
      if (form.sources.length > 1 || form.sources.some(x => x.startsWith('grp:'))) { alert('Para ligar várias aplicações ou um grupo, falta rodar o script supabase/2026-11-metas-grupos.sql no Supabase.'); return }
      const { investment_sources, ...old } = row
      ;({ error } = await (editId ? supabase.from('financial_goals').update(old).eq('id', editId).eq('user_id', user.id) : supabase.from('financial_goals').insert({ user_id: user.id, ...old, status: 'active' })))
    }
    if (error) { alert('Não consegui salvar a meta: ' + error.message); return }
    closeModal()
    load()
  }
  const toggleSrc = key => setForm(f => ({ ...f, sources: f.sources.includes(key) ? f.sources.filter(x => x !== key) : [...f.sources, key] }))
  const openNew = () => { setEditId(null); setForm(emptyForm); setShowModal(true) }
  const openEdit = g => {
    setEditId(g.id)
    setForm({ title: g.title || '', target_amount: String(g.target_amount ?? ''), current_amount: String(g.current_amount ?? '0'), deadline: g.deadline || '', category: g.category || 'other', investment_id: g.investment_id || '', sources: sourcesOf(g) })
    setShowModal(true)
  }
  const closeModal = () => { setShowModal(false); setEditId(null); setForm(emptyForm) }

  // Aporte mensal da meta: um lançamento recorrente de investimento (entra em Transações, no Saldo futuro e no resumo do mês)
  const ruleOf = g => g.recurring_rule_id ? rules.find(r => String(r.id) === String(g.recurring_rule_id)) || null : null
  const perMonth = g => { const n = monthsUntil(g.deadline), rest = Number(g.target_amount || 0) - Number(g.current_amount || 0); return n && rest > 0 ? Math.ceil(rest / n * 100) / 100 : null }
  const openAporte = g => {
    const want = g.category === 'retirement' ? 'aposentadoria' : 'objetivos'
    const cat = invCats.find(c => groupOf(c) === want) || invCats[0]
    setAp({ goal: g, mode: 'new', amount: String(perMonth(g) ? Math.ceil(perMonth(g)) : ''), day: '5', start: 'next', category_id: cat?.id || '', rule_id: '' })
  }
  const saveAporte = async () => {
    const g = ap.goal
    setApBusy(true)
    try {
      let ruleId = ap.rule_id
      if (ap.mode === 'new') {
        const amount = parseFloat(ap.amount) || 0
        if (amount <= 0) { alert('Informe o valor do aporte.'); return }
        const d = new Date(); let y = d.getFullYear(), m = d.getMonth() + 1
        if (ap.start === 'next') { m++; if (m === 13) { m = 1; y++ } }
        const { data: rule, error } = await supabase.from('recurring_rules').insert({
          user_id: user.id, description: `Aporte: ${g.title}`, type: 'investment', amount,
          category_id: ap.category_id || null, payment_method: 'bank_transfer', day: Math.min(31, Math.max(1, parseInt(ap.day, 10) || 5)),
          start_year: y, start_month: m, mode: g.deadline ? 'until' : 'forever', total_count: null, end_date: g.deadline || null,
        }).select().single()
        if (error) throw error
        ruleId = rule.id
      }
      if (!ruleId) { alert('Escolha o aporte.'); return }
      const { error } = await supabase.from('financial_goals').update({ recurring_rule_id: ruleId }).eq('id', g.id).eq('user_id', user.id)
      if (error) throw new Error(/recurring_rule_id/.test(error.message) ? 'Falta rodar o script supabase/2026-11-metas-aporte.sql no Supabase.' : error.message)
      setAp(null); load()
    } catch (e) { alert('Não consegui salvar o aporte: ' + e.message) }
    finally { setApBusy(false) }
  }
  const unlinkAporte = async g => {
    if (!confirm('Desligar o aporte desta meta? O lançamento recorrente continua em Transações (pare por lá, se quiser).')) return
    await supabase.from('financial_goals').update({ recurring_rule_id: null }).eq('id', g.id).eq('user_id', user.id)
    load()
  }

  // Concluir: a meta sai da lista ativa, o valor congela e as aplicações ficam livres para outras metas
  const conclude = async g => {
    const rule = ruleOf(g)
    if (!confirm(`Marcar "${g.title}" como concluída?`)) return
    if (rule && confirm('Parar também o aporte mensal desta meta? (os meses seguintes deixam de ser lançados)')) {
      const d = new Date(); await endRuleAt(user.id, rule, d.getFullYear(), d.getMonth() + 1)
    }
    const { error } = await supabase.from('financial_goals').update({ status: 'completed' }).eq('id', g.id).eq('user_id', user.id)
    if (error) alert('Não consegui concluir a meta: ' + error.message)
    load()
  }
  const reopen = async g => {
    const c = sourcesConflict(sourcesOf(g), list, g.id, invList, prodByName)
    if (c) { alert(c + ' Tire a aplicação da outra meta antes de reabrir.'); return }
    await supabase.from('financial_goals').update({ status: 'active' }).eq('id', g.id).eq('user_id', user.id)
    load()
  }
  // Reserva de emergência sugerida: 6 meses dos gastos essenciais médios
  const reserveSuggestion = plan && plan.essentialAvg > 0 ? Math.ceil(plan.essentialAvg * 6 / 100) * 100 : null
  const newReserve = () => { setEditId(null); setForm({ ...emptyForm, title: 'Reserva de emergência', category: 'emergency_fund', target_amount: String(reserveSuggestion || '') }); setShowModal(true) }

  const remove = async id => {
    if (!confirm('Excluir esta meta? A aplicação ligada a ela não é afetada.')) return
    await supabase.from('financial_goals').delete().eq('id', id)
    load()
  }

  const active = list.filter(g => g.status !== 'completed'), doneList = list.filter(g => g.status === 'completed')
  const target = active.reduce((a, g) => a + Number(g.target_amount || 0), 0)
  const saved = active.reduce((a, g) => a + Number(g.current_amount || 0), 0)
  const done = active.filter(g => g.target_amount > 0 && g.current_amount >= g.target_amount).length
  const totalPct = target > 0 ? Math.min(saved / target * 100, 100) : 0
  const plus = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2 className="page-title" style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', color: T.text }}>Metas</h2>

      {blocks.render({
        summary: (<>
      {!loading && list.length > 0 && (
        <div style={{ ...box(20), padding: 18 }}>
          <div style={{ fontSize: 13, color: T.muted, fontWeight: 500 }}>Guardado para as metas</div>
          <div style={{ ...s.mono, fontSize: 32, fontWeight: 700, letterSpacing: '-0.03em', color: T.green, margin: '4px 0 2px' }}>{fmt(saved)}</div>
          <div style={{ fontSize: 13, color: T.muted, marginBottom: 12 }}>de <b style={{ color: T.text, fontWeight: 600 }}>{fmt(target)}</b> · {active.length} {active.length === 1 ? 'meta ativa' : 'metas ativas'}{done ? ` · ${done} já ${done === 1 ? 'alcançou' : 'alcançaram'} o valor` : ''}</div>
          <div style={{ background: T.bg, borderRadius: 999, height: 6 }}>
            <div style={{ width: totalPct + '%', background: T.brand, borderRadius: 999, height: '100%', transition: 'width .5s' }} />
          </div>
        </div>
      )}
        </>),
        mensal: (<>
      {!loading && active.length > 0 && (() => {
        // Por mês: quanto as metas pedem e quanto já está em aportes, comparado com a distribuição da renda
        const isRet = g => g.category === 'retirement'
        const sumNeed = f => active.filter(f).reduce((a, g) => a + (perMonth(g) || 0), 0)
        const usedRules = new Set()
        const sumAp = f => active.filter(f).reduce((a, g) => { const r = ruleOf(g); if (!r || usedRules.has(r.id)) return a; usedRules.add(r.id); return a + Number(r.amount || 0) }, 0)
        const rows = [
          { id: 'objetivos', label: 'Objetivos', need: sumNeed(g => !isRet(g)), ap: sumAp(g => !isRet(g)) },
          { id: 'aposentadoria', label: 'Aposentadoria', need: sumNeed(isRet), ap: sumAp(isRet) },
        ].filter(r => r.need > 0 || r.ap > 0)
        if (!rows.length) return null
        const inc = plan?.incomeAvg || 0
        return (
          <div style={{ ...box(20), padding: 18 }}>
            <div style={{ fontSize: 13, color: T.muted, fontWeight: 500, marginBottom: 10 }}>Por mês para as metas</div>
            {rows.map(r => {
              const pct = plan?.targets?.[r.id] ?? (r.id === 'objetivos' ? 20 : 10), cap = inc * pct / 100
              const fill = cap > 0 ? Math.min(100, r.ap / cap * 100) : 0
              const msg = cap <= 0 ? null : r.need > cap + 0.5 ? { c: '#d97706', t: `As metas pedem ${fmt(r.need)}/mês, mais que os ${pct}% da renda (${fmt(cap)}). Estique um prazo ou reveja o valor.` }
                : r.ap + 0.5 < r.need ? { c: '#d97706', t: `Os aportes (${fmt(r.ap)}) ainda não cobrem o que as metas pedem (${fmt(r.need)}).` }
                : r.ap + 0.5 < cap ? { c: T.muted, t: `Cabe na renda. Sobram ${fmt(cap - r.ap)}/mês até os ${pct}%.` } : { c: T.green, t: `✓ Você está aportando os ${pct}% da renda.` }
              return (
                <div key={r.id} style={{ padding: '8px 0', borderTop: `1px solid ${T.border}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                    <span style={{ fontSize: 14, fontWeight: 600, color: T.text }}>{r.label}</span>
                    <span style={{ ...s.mono, fontSize: 13, color: T.muted }}><b style={{ color: T.text }}>{fmt(r.ap)}</b>{cap > 0 ? ` de ${fmt(cap)} (${pct}%)` : ''}</span>
                  </div>
                  {cap > 0 && <div style={{ background: T.bg, borderRadius: 999, height: 6, margin: '6px 0' }}><div style={{ width: fill + '%', background: T.brand, borderRadius: 999, height: '100%' }} /></div>}
                  <div style={{ fontSize: 12, color: T.muted }}>Metas pedem <b style={{ color: T.text, fontWeight: 600 }}>{fmt(r.need)}/mês</b> · aportes <b style={{ color: T.text, fontWeight: 600 }}>{fmt(r.ap)}/mês</b></div>
                  {msg && <div style={{ fontSize: 12, color: msg.c, marginTop: 3, lineHeight: 1.4 }}>{msg.t}</div>}
                </div>
              )
            })}
            <div style={{ fontSize: 11.5, color: T.muted, marginTop: 6, lineHeight: 1.45 }}>{inc > 0 ? `Renda considerada: ${fmt(inc)}/mês (${plan.incomeFromProfile ? 'renda base das Configurações' : `média de ${plan.monthsUsed} ${plan.monthsUsed === 1 ? 'mês' : 'meses'}`}). Percentuais das Metas da renda.` : 'Sem renda registrada nos últimos meses para comparar com os percentuais.'}</div>
          </div>
        )
      })()}
        </>),
        reserva: (<>
      {!loading && reserveSuggestion && !active.some(g => g.category === 'emergency_fund') && (
        <div style={{ ...box(18), padding: 16, display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <Tile cat="emergency_fund" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: T.text }}>Sugestão: reserva de emergência de {fmt(reserveSuggestion)}</div>
            <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2, lineHeight: 1.45 }}>6 meses dos seus gastos essenciais ({fmt(plan.essentialAvg)}/mês, média dos últimos {plan.monthsUsed} {plan.monthsUsed === 1 ? 'mês' : 'meses'}). É a primeira meta recomendada.</div>
            <button onClick={newReserve} style={{ background: 'none', border: 'none', padding: 0, marginTop: 8, color: T.brand, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>+ Criar esta meta</button>
          </div>
        </div>
      )}
        </>),
        metas: (<>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button onClick={openNew} style={btnP}>{plus}Nova meta</button>
      </div>

      {loading ? <div style={{ ...box(), padding: 28, textAlign: 'center', color: T.muted, fontSize: 13 }}>Carregando…</div> : active.length === 0 ? (
        <div style={{ ...box(), padding: '28px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, textAlign: 'center' }}>
          <Tile cat="other" size={44} />
          <div style={{ fontSize: 14.5, fontWeight: 600, color: T.text }}>Nenhuma meta cadastrada</div>
          <div style={{ fontSize: 13, color: T.muted, maxWidth: 260 }}>Crie uma meta (reserva, viagem, imóvel…) e acompanhe quanto falta.</div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))', gap: 14 }}>
          {active.map(goal => {
            const pct = goal.target_amount > 0 ? Math.min(goal.current_amount / goal.target_amount * 100, 100).toFixed(0) : 0
            const reached = +pct >= 100
            const src = sourcesOf(goal), res = src.length ? resolveSources(src, invList, prodByName) : null
            // metas antigas que já dividiam aplicação: avisa (o dinheiro estaria contando duas vezes)
            const others = res ? claimedByOthers(list, goal.id, invList, prodByName) : null
            const shared = res ? [...new Set(res.list.map(i => others.invs.get(String(i.id))).filter(Boolean))] : []
            return (
              <div key={goal.id} id={'goal-' + goal.id} style={{ ...box(), padding: 16, outline: String(focusId) === String(goal.id) ? `2px solid ${T.brand}` : 'none' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                  <Tile cat={goal.category} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 500, color: T.text, overflowWrap: 'anywhere' }}>{goal.title}</div>
                    <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2 }}>{(CATS[goal.category] || CATS.other)[0]}{goal.deadline ? <> · <span style={{ whiteSpace: 'nowrap' }}>até <b style={{ color: T.text, fontWeight: 600 }}>{new Date(goal.deadline).toLocaleDateString('pt-BR')}</b></span></> : ''}</div>
                  </div>
                  <button onClick={() => openEdit(goal)} aria-label="Editar meta" title="Editar meta" style={{ color: T.muted, cursor: 'pointer', background: 'none', border: 'none', padding: 4, display: 'inline-flex' }}>
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
                  </button>
                  <button onClick={() => remove(goal.id)} aria-label="Remover meta" title="Remover meta" style={{ color: T.muted, cursor: 'pointer', background: 'none', border: 'none', padding: 4, display: 'inline-flex' }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
                  </button>
                </div>
                {projOf.get(String(goal.id)) && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: T.muted, margin: '-6px 0 8px' }}>
                    <span aria-hidden="true">📌</span>
                    <span style={{ flex: 1, minWidth: 0 }}>Ligada ao projeto <b style={{ color: T.text, fontWeight: 600 }}>{projOf.get(String(goal.id)).name}</b> · valor alvo e prazo vêm dele</span>
                    {onOpenProject && <button onClick={() => onOpenProject(projOf.get(String(goal.id)).id)} style={{ background: 'none', border: 'none', padding: 0, color: T.brand, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 }}>Ver projeto →</button>}
                  </div>
                )}
                {res && (
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 12, color: res.missing || res.closed.length ? '#d97706' : T.muted, margin: '-6px 0 10px', lineHeight: 1.4 }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }}><path d="m22 7-8.5 8.5-5-5L2 17" /><path d="M16 7h6v6" /></svg>
                    <span style={{ minWidth: 0 }}>
                      Saldo de <b style={{ color: T.text, fontWeight: 600 }}>{res.labels.join(' + ') || '—'}</b>{res.list.length > 1 ? ` · ${res.list.length} aplicações` : ''} · atualiza sozinho
                      {res.missing > 0 && <span style={{ display: 'block' }}>Uma aplicação ligada não é importada do extrato (ou não existe mais) e não conta. Edite a meta.</span>}
                      {res.closed.length > 0 && <span style={{ display: 'block' }}>Encerrada: {res.closed.map(i => i.name).join(', ')}. Edite a meta se quiser tirar.</span>}
                      {shared.length > 0 && <span style={{ display: 'block', color: '#d97706' }}>Divide aplicação com {shared.map(t => `"${t}"`).join(', ')}: o mesmo dinheiro está contando duas vezes. Edite uma das metas.</span>}
                    </span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
                  <span style={{ ...s.mono, fontSize: 18, fontWeight: 700, color: T.text }}>{fmt(goal.current_amount)}</span>
                  <span style={{ ...s.mono, fontSize: 13, color: T.muted }}>de {fmt(goal.target_amount)}</span>
                </div>
                <div style={{ background: T.bg, borderRadius: 999, height: 6 }}>
                  <div style={{ width: pct + '%', background: reached ? T.green : T.brand, borderRadius: 999, height: '100%', transition: 'width .5s' }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999, color: reached ? T.green : T.brand, background: (reached ? T.green : T.brand) + '1a' }}>{reached ? 'Concluída' : `${pct}%`}</span>
                  <span style={{ fontSize: 12.5, color: T.muted }}>{reached ? 'Meta alcançada' : <>Faltam <b style={{ color: T.text, fontWeight: 600 }}>{fmt(goal.target_amount - goal.current_amount)}</b></>}</span>
                </div>
                {!reached && (() => {
                  const need = perMonth(goal), rule = ruleOf(goal), n = monthsUntil(goal.deadline)
                  const rest = Number(goal.target_amount || 0) - Number(goal.current_amount || 0)
                  const amt = rule ? Number(rule.amount || 0) : 0
                  const eta = amt > 0 ? nowIdx() + Math.ceil(rest / amt) : null
                  const ok = need != null && amt >= need - 0.005
                  const link = { background: 'none', border: 'none', padding: 0, color: T.brand, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }
                  return (
                    <div style={{ marginTop: 12, paddingTop: 12, borderTop: `1px solid ${T.border}`, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5, color: T.muted, lineHeight: 1.45 }}>
                      {need != null
                        ? <div>Para chegar até <b style={{ color: T.text, fontWeight: 600 }}>{idxLabel(nowIdx() + n)}</b>: guardar <b style={{ color: T.text, fontWeight: 600 }}>{fmt(need)}/mês</b> ({n} {n === 1 ? 'mês' : 'meses'})</div>
                        : !goal.deadline && <div>Defina um prazo (no lápis) para saber quanto guardar por mês.</div>}
                      {rule ? (
                        <div>
                          Aporte mensal: <b style={{ color: T.text, fontWeight: 600 }}>{fmt(amt)}</b>{rule.day ? ` todo dia ${rule.day}` : ''} · {describeRule(rule).toLowerCase()}
                          {need != null && <span style={{ display: 'block', color: ok ? T.green : '#d97706', fontWeight: 600 }}>{ok ? '✓ No ritmo para o prazo' : `Abaixo do necessário: faltam ${fmt(need - amt)}/mês`}</span>}
                          {eta && <span style={{ display: 'block' }}>Nesse ritmo, chega em <b style={{ color: T.text, fontWeight: 600 }}>{idxLabel(eta)}</b> (sem contar rendimentos).</span>}
                          <button onClick={() => unlinkAporte(goal)} style={{ ...link, color: T.muted, fontWeight: 500, marginTop: 2 }}>Desligar aporte</button>
                        </div>
                      ) : (
                        <div><button onClick={() => openAporte(goal)} style={link}>+ Criar aporte mensal</button><span> · vira um lançamento recorrente em Transações</span></div>
                      )}
                    </div>
                  )
                })()}
                <div style={{ marginTop: 10, display: 'flex', justifyContent: 'flex-end' }}>
                  <button onClick={() => conclude(goal)} style={reached
                    ? { ...btnP, height: 36, fontSize: 13, width: '100%' }
                    : { background: 'none', border: 'none', padding: 0, color: T.muted, fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>{reached ? '🎉 Concluir meta' : 'Marcar como concluída'}</button>
                </div>
              </div>
            )
          })}
        </div>
      )}
        </>),
        concluidas: (<>
      {!loading && doneList.length > 0 && (
        <div style={{ ...box(18), padding: '12px 16px' }}>
          <button onClick={() => setShowDone(v => !v)} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', color: T.text, fontSize: 14, fontWeight: 600 }}>
            <span>Concluídas ({doneList.length})</span><span style={{ color: T.muted, fontSize: 12 }}>{showDone ? 'ocultar ▴' : 'ver ▾'}</span>
          </button>
          {showDone && doneList.map(g => (
            <div key={g.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: `1px solid ${T.border}`, marginTop: 8 }}>
              <Tile cat={g.category} size={32} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, color: T.text }}>{g.title}</div>
                <div style={{ fontSize: 12, color: T.muted }}>{fmt(g.current_amount)} de {fmt(g.target_amount)}</div>
              </div>
              <button onClick={() => reopen(g)} style={{ background: 'none', border: 'none', color: T.brand, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Reabrir</button>
              <button onClick={() => remove(g.id)} aria-label="Excluir meta" style={{ background: 'none', border: 'none', color: T.muted, cursor: 'pointer', fontSize: 16 }}>×</button>
            </div>
          ))}
        </div>
      )}
        </>),
      })}
      <BlocksEditor layout={blocks} />

      {showModal && (
        <Modal title={editId ? 'Editar meta' : 'Nova meta'} onClose={closeModal}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label style={s.label}>Título</label>
              <input style={s.input} placeholder="Ex: Entrada da casa" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} />
            </div>
            <div>
              <label style={s.label}>Categoria</label>
              <select style={s.input} value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>
                {Object.entries(CATS).map(([v, [label]]) => <option key={v} value={v}>{label}</option>)}
              </select>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={s.label}>Valor alvo (R$)</label>
                {editId && projOf.get(String(editId))
                  ? <div style={{ ...s.input, display: 'flex', alignItems: 'center', color: T.muted, ...s.mono }} title="Vem do projeto">{fmt(form.target_amount)}</div>
                  : <input style={s.input} type="number" value={form.target_amount} onChange={e => setForm({ ...form, target_amount: e.target.value })} />}
                {form.category === 'emergency_fund' && reserveSuggestion && String(reserveSuggestion) !== String(form.target_amount) && (
                  <button type="button" onClick={() => setForm({ ...form, target_amount: String(reserveSuggestion) })} style={{ background: 'none', border: 'none', padding: 0, marginTop: 4, color: T.brand, fontSize: 11.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>Usar sugestão: {fmt(reserveSuggestion)} (6× essenciais)</button>
                )}
              </div>
              <div>
                <label style={s.label}>Já tenho (R$)</label>
                {formRes()
                  ? <div style={{ ...s.input, display: 'flex', alignItems: 'center', color: T.muted, ...s.mono }} title="Soma das aplicações ligadas">{fmt(formRes().total)}</div>
                  : <input style={s.input} type="number" value={form.current_amount} onChange={e => setForm({ ...form, current_amount: e.target.value })} />}
              </div>
            </div>
            <div>
              <label style={s.label}>Prazo</label>
              {editId && projOf.get(String(editId))
                ? <div style={{ ...s.input, display: 'flex', alignItems: 'center', color: T.muted }} title="Vem do projeto">{form.deadline ? new Date(form.deadline + 'T12:00:00').toLocaleDateString('pt-BR') : 'sem data'}</div>
                : <input style={s.input} type="date" value={form.deadline} onChange={e => setForm({ ...form, deadline: e.target.value })} />}
              {editId && projOf.get(String(editId)) && <div style={{ fontSize: 11.5, color: T.muted, marginTop: 4 }}>Valor alvo e prazo vêm do projeto "{projOf.get(String(editId)).name}". Para mudar, edite o projeto.</div>}
            </div>
            {invList.length > 0 && (() => {
              // aplicações agrupadas (Previdência, Renda variável…): marque o grupo inteiro ou só algumas
              const byGroup = new Map()
              for (const i of invList) { if (i.status === 'closed' && !form.sources.includes('inv:' + i.id)) continue; const g = groupOfInv(i, prodByName); if (!byGroup.has(g)) byGroup.set(g, []); byGroup.get(g).push(i) }
              const order = Object.keys(GROUP_LABEL).filter(g => byGroup.has(g))
              const chk = on => ({ width: 20, height: 20, borderRadius: 6, border: `2px solid ${on ? T.brand : T.border}`, background: on ? T.brand : 'transparent', color: '#fff', display: 'grid', placeItems: 'center', flexShrink: 0, fontSize: 12, fontWeight: 700 })
              const res = formRes()
              const taken = claimedByOthers(list, editId, invList, prodByName)   // o que já está em outras metas
              return (
                <div>
                  <label style={s.label}>Aplicações desta meta</label>
                  <div style={{ border: `1px solid ${T.border}`, borderRadius: 12, padding: '4px 12px', maxHeight: 260, overflowY: 'auto' }}>
                    {order.map(g => {
                      const items = byGroup.get(g), gOn = form.sources.includes('grp:' + g)
                      // grupo bloqueado se outra meta tem o grupo ou alguma aplicação dele
                      const gBy = taken.groups.get(g) || items.filter(i => i.status !== 'closed').map(i => taken.invs.get(String(i.id))).find(Boolean)
                      const gLocked = !gOn && !!gBy
                      const gSum = items.filter(i => i.status !== 'closed').reduce((a, i) => a + Number(i.current_amount || 0), 0)
                      return (
                        <div key={g} style={{ padding: '8px 0', borderBottom: `1px solid ${T.border}` }}>
                          <div role="checkbox" aria-checked={gOn} aria-disabled={gLocked} aria-label={`Grupo ${GROUP_LABEL[g]}`} onClick={() => !gLocked && toggleSrc('grp:' + g)} style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: gLocked ? 'not-allowed' : 'pointer', opacity: gLocked ? 0.5 : 1 }}>
                            <span style={chk(gOn)}>{gOn ? '✓' : ''}</span>
                            <span style={{ flex: 1, fontSize: 13.5, fontWeight: 600, color: T.text }}>{GROUP_LABEL[g]} <span style={{ fontWeight: 400, color: T.muted, fontSize: 12 }}>· grupo inteiro ({items.length}){gLocked ? ` · em "${gBy}"` : ''}</span></span>
                            <span style={{ ...s.mono, fontSize: 12.5, color: T.muted }}>{fmt(gSum)}</span>
                          </div>
                          {items.map(i => {
                            const on = gOn || form.sources.includes('inv:' + i.id)
                            const by = !on && (taken.invs.get(String(i.id)) || (taken.groups.get(g) && i.status !== 'closed' ? taken.groups.get(g) : null))
                            return (
                              <div key={i.id} role="checkbox" aria-checked={on} aria-disabled={!!by} aria-label={i.name} onClick={() => !gOn && !by && toggleSrc('inv:' + i.id)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0 0 28px', cursor: gOn ? 'default' : by ? 'not-allowed' : 'pointer', opacity: gOn ? 0.6 : by ? 0.45 : 1 }}>
                                <span style={chk(on)}>{on ? '✓' : ''}</span>
                                <span style={{ flex: 1, minWidth: 0, fontSize: 13, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.name}{i.status === 'closed' ? ' (encerrada)' : ''}{by ? <span style={{ color: T.muted, fontSize: 11.5 }}> · em "{by}"</span> : null}</span>
                                <span style={{ ...s.mono, fontSize: 12, color: T.muted }}>{fmt(i.current_amount)}</span>
                              </div>
                            )
                          })}
                        </div>
                      )
                    })}
                  </div>
                  <div style={{ fontSize: 11.5, color: T.muted, marginTop: 6, lineHeight: 1.45 }}>{res ? <>Somando <b style={{ color: T.text }}>{fmt(res.total)}</b> de {res.list.length} {res.list.length === 1 ? 'aplicação' : 'aplicações'}. O grupo inteiro inclui também as aplicações que entrarem nele depois.</> : 'Marque a aplicação, várias, ou o grupo inteiro (ex.: Previdência privada). O "Já tenho" vira a soma e atualiza sozinho.'} Cada aplicação ou grupo só pode estar em uma meta.</div>
                </div>
              )
            })()}
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={closeModal} style={{ ...btnS, flex: 1 }}>Cancelar</button>
              <button onClick={save} style={{ ...btnP, flex: 1 }}>Salvar</button>
            </div>
          </div>
        </Modal>
      )}
      {ap && (
        <Modal title={`Aporte mensal · ${ap.goal.title}`} onClose={() => setAp(null)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {rules.length > 0 && (
              <div style={{ display: 'flex', gap: 6 }}>
                {[['new', 'Criar novo'], ['existing', 'Usar um que já existe']].map(([v, l]) => (
                  <button key={v} onClick={() => setAp({ ...ap, mode: v })} style={{ flex: 1, height: 38, borderRadius: 10, border: 'none', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, cursor: 'pointer', background: ap.mode === v ? T.brand : T.bg, color: ap.mode === v ? '#fff' : T.text }}>{l}</button>
                ))}
              </div>
            )}
            {ap.mode === 'existing' ? (
              <div>
                <label style={s.label}>Lançamento recorrente de investimento</label>
                <select style={s.input} value={ap.rule_id} onChange={e => setAp({ ...ap, rule_id: e.target.value })}>
                  <option value="">Escolha…</option>
                  {rules.map(r => <option key={r.id} value={r.id}>{r.description} · {fmt(r.amount)}</option>)}
                </select>
              </div>
            ) : <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={s.label}>Valor por mês (R$)</label>
                  <input style={s.input} type="number" value={ap.amount} onChange={e => setAp({ ...ap, amount: e.target.value })} />
                </div>
                <div>
                  <label style={s.label}>Dia do aporte</label>
                  <input style={s.input} type="number" min="1" max="31" value={ap.day} onChange={e => setAp({ ...ap, day: e.target.value })} />
                </div>
              </div>
              {perMonth(ap.goal) != null && <div style={{ fontSize: 12, color: T.muted, marginTop: -4 }}>Para o prazo: {fmt(perMonth(ap.goal))}/mês</div>}
              <div>
                <label style={s.label}>Começar</label>
                <select style={s.input} value={ap.start} onChange={e => setAp({ ...ap, start: e.target.value })}>
                  <option value="this">Este mês</option>
                  <option value="next">No mês que vem</option>
                </select>
              </div>
              {invCats.length > 0 && (
                <div>
                  <label style={s.label}>Categoria</label>
                  <select style={s.input} value={ap.category_id} onChange={e => setAp({ ...ap, category_id: e.target.value })}>
                    {invCats.map(c => <option key={c.id} value={c.id}>{catEmoji(c)} {c.name}</option>)}
                  </select>
                </div>
              )}
              <div style={{ fontSize: 11.5, color: T.muted, lineHeight: 1.45 }}>Cria o lançamento "Aporte: {ap.goal.title}" como investimento, {ap.goal.deadline ? `todo mês até ${new Date(ap.goal.deadline + 'T12:00:00').toLocaleDateString('pt-BR')}` : 'todo mês'}. Ele aparece em Transações, no Saldo futuro e no resumo do fim do mês.</div>
            </>}
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => setAp(null)} style={{ ...btnS, flex: 1 }}>Cancelar</button>
              <button onClick={saveAporte} disabled={apBusy} style={{ ...btnP, flex: 1, opacity: apBusy ? 0.6 : 1 }}>{apBusy ? 'Salvando…' : 'Salvar'}</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
