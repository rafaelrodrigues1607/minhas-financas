import React, { useEffect, useState } from 'react'
import { useListOrder, BlocksEditor } from './PageBlocks.jsx'
import { T } from '../lib/theme.js'
import { fmt } from '../lib/format.js'
import Modal from '../components/Modal.jsx'
import { ui } from './estilosNovo.jsx'
import FipeField from './FipeField.jsx'
import AssetDocs from './AssetDocs.jsx'
import { fipePriceOf, fipeRefShort } from '../lib/fipe.js'
import { ASSET_KINDS, MES, nextDueLabel, costAnnual, costNextDue, loanInfo, saveAsset, deleteAsset, updateAssetValue, deleteAssetValue, valueChange, loadAssetSpend, loadAssetCandidates, linkTxAsset, linkCardAsset, linkTxCost, linkCardCost, saveFipeValue, updateAssetPriceM2 } from '../lib/assets.js'

// Patrimônio → aba Bens (visual novo): cada bem com valor, financiamento e custos que se repetem
const dm = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : ''
const BY_M2 = ['imovel', 'terreno']                                  // tipos com área × valor do m²
const numBR = v => { const n = parseFloat(String(v ?? '').replace(/\./g, '').replace(',', '.')); return n > 0 ? n : 0 }
// aceita 9500, 9.500, 9.500,50 e 9500.5 (ponto de milhar quando vem em grupos de 3)
const numIn = v => { const t = String(v ?? '').trim(); if (/,/.test(t) || /^\d{1,3}(\.\d{3})+$/.test(t)) return numBR(t); const n = parseFloat(t); return n > 0 ? n : 0 }
const fmtN = n => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 2 })
const dmy = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : ''
const newCost = (name = '', mode = 'tx') => ({ key: Math.random().toString(36).slice(2), name, mode, amount: '', due_month: '', due_day: '', installments: '1', recurring_rule_id: '' })

export default function AssetsNovo({ user, data, reload, focusId }) {
  const { s, box, primary, ghost, input } = ui()
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [spend, setSpend] = useState({ ready: true, byAsset: {} })   // gastos avulsos marcados (12 meses)
  const [openSpend, setOpenSpend] = useState(null)
  const [openHist, setOpenHist] = useState(null)
  const [valForm, setValForm] = useState(null)                       // { asset, value, date, note }
  const [picker, setPicker] = useState(null)                         // { asset, cost?, list, q }
  const [openIds, setOpenIds] = useState(() => new Set())               // cards abertos (começam fechados)
  const [fipeBusy, setFipeBusy] = useState(null)                     // bem consultando a FIPE
  const [showSold, setShowSold] = useState(false)                   // bens vendidos (fora do patrimônio)
  const [openCost, setOpenCost] = useState(null)                     // custo com a lista de lançamentos aberta
  const ids = (data.assets || []).map(a => a.id).join(',')
  useEffect(() => { if (data.spend) setSpend(data.spend) }, [data.spend])   // gastos avulsos já vêm com os bens
  useEffect(() => { if (focusId) setOpenIds(o => new Set(o).add(String(focusId))) }, [focusId])
  useEffect(() => { if (focusId) setTimeout(() => document.getElementById('asset-' + focusId)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250) }, [focusId])
  const { ready, assets, rules } = data

  // carregando pela primeira vez: esqueleto no lugar de "Nenhum bem cadastrado"
  const assetOrder = useListOrder('bens', data.assets || [])
  if (data.loaded === false) return [0, 1].map(i => (
    <div key={i} aria-hidden="true" style={{ ...box(), padding: 16, display: 'flex', gap: 12, alignItems: 'center', opacity: 0.6 }}>
      <span style={{ width: 42, height: 42, borderRadius: 12, background: T.bg }} />
      <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}><span style={{ height: 12, width: '55%', borderRadius: 6, background: T.bg }} /><span style={{ height: 10, width: '35%', borderRadius: 6, background: T.bg }} /></span>
      <span style={{ height: 14, width: 80, borderRadius: 6, background: T.bg }} />
    </div>
  ))
  if (!ready) return (
    <div style={{ ...box(), padding: 18, fontSize: 13, color: T.muted, lineHeight: 1.5 }}>
      Os bens ainda não foram criados no banco. Rode o script <b style={{ color: T.text }}>supabase/2026-11-patrimonio.sql</b> no Supabase (SQL Editor).
    </div>
  )
  const expRules = rules.filter(r => (r.type || 'expense') === 'expense')
  const ruleName = id => rules.find(r => String(r.id) === String(id))?.description || 'lançamento'
  const openNew = () => setForm({ name: '', kind: 'imovel', value: '', value_date: new Date().toISOString().slice(0, 10), loan_rule_id: '', loan_balance: '', acquired_at: '', acquired_value: '', sold_at: '', sold_value: '', area_m2: '', price_m2: '', costs: ASSET_KINDS.imovel.costs.map(n => newCost(n, n === 'Condomínio' ? 'rule' : 'tx')), touched: false })
  const openEdit = a => setForm({ id: a.id, name: a.name, kind: a.kind, value: String(a.value ?? ''), value_date: a.value_date || '', loan_rule_id: a.loan_rule_id || '', loan_balance: a.loan_balance != null ? String(a.loan_balance) : '',
    acquired_at: a.acquired_at || '', acquired_value: a.acquired_value != null ? String(a.acquired_value) : '', sold_at: a.sold_at || '', sold_value: a.sold_value != null ? String(a.sold_value) : '',
    area_m2: a.area_m2 != null ? String(a.area_m2) : '', price_m2: a.price_m2 != null ? String(a.price_m2) : '',
    fipe_type: a.fipe_type || null, fipe_brand: a.fipe_brand || null, fipe_model: a.fipe_model || null, fipe_year: a.fipe_year || null, fipe_code: a.fipe_code || null, fipe_label: a.fipe_label || null, fipe_ref: a.fipe_ref || null,
    costs: a.costs.map(c => ({ key: c.id, id: c.id, name: c.name, mode: c.mode, amount: c.mode === 'rule' ? '' : String(c.amount), due_month: c.due_month ? String(c.due_month) : '', due_day: c.due_day ? String(c.due_day) : '', installments: String(c.installments || 1), recurring_rule_id: c.recurring_rule_id || '' })), touched: true })
  const submit = async () => {
    if (!form.name.trim()) { alert('Dê um nome ao bem (ex.: Apartamento, Carro).'); return }
    setBusy(true)
    try { await saveAsset(user.id, { ...form, area_m2: numIn(form.area_m2) || null, price_m2: numIn(form.price_m2) || null, value: parseFloat(String(form.value).replace(',', '.')) || 0, loan_balance: form.loan_balance === '' ? null : parseFloat(String(form.loan_balance).replace(',', '.')) }, form.costs); setForm(null); reload() }
    catch (e) { alert(/assets|asset_costs/.test(e.message || '') ? 'Falta rodar o script supabase/2026-11-patrimonio.sql no Supabase.' : 'Não consegui salvar: ' + e.message) }
    setBusy(false)
  }
  const saveValue = async () => {
    const v = parseFloat(String(valForm.value).replace(',', '.'))
    if (!(v > 0) || !valForm.date) { alert('Informe o valor e a data.'); return }
    try { await updateAssetValue(user.id, valForm.asset, v, valForm.date, valForm.note); if (numIn(valForm.pm2)) await updateAssetPriceM2(user.id, valForm.asset, numIn(valForm.pm2)); setValForm(null); reload() }
    catch (e) { alert(/asset_values/.test(e.message || '') ? 'Falta rodar a parte 2 do script supabase/2026-11-patrimonio.sql no Supabase.' : 'Não consegui salvar: ' + e.message) }
  }
  // picker: marcar gastos avulsos no bem ou lançamentos num custo do bem (cost)
  // custos (IPVA, IPTU…) abrem com todo o histórico; gastos avulsos com os últimos 12 meses e o botão para ver os antigos
  const openPicker = async (a, cost = null, all = !!cost, q = '') => { setPicker({ asset: a, cost, list: null, q, all }); const list = await loadAssetCandidates(user.id, all, !!cost); setPicker(pk => pk && { ...pk, list }) }
  const nameOf = id => data.assets.find(x => String(x.id) === String(id))?.name || 'outro bem'
  const costLabel = id => { for (const x of data.assets) { const c = x.costs.find(k => String(k.id) === String(id)); if (c) return `${x.name} › ${c.name}` } return 'outro custo' }
  const pkField = c => picker?.cost ? c.costLinked : c.linked
  const pkTarget = () => picker.cost ? picker.cost.id : picker.asset.id
  const pkLabel = () => picker.cost ? `${picker.asset.name} › ${picker.cost.name}` : picker.asset.name
  const toggleLink = async c => {
    const cur = pkField(c), mine = String(cur) === String(pkTarget())
    if (!mine && cur && !confirm(`Este lançamento está em "${picker.cost ? costLabel(cur) : nameOf(cur)}". Mover para "${pkLabel()}"?`)) return
    const to = mine ? null : pkTarget()
    try {
      if (picker.cost) c.type === 'tx' ? await linkTxCost(user.id, c.id, to) : await linkCardCost(user.id, c, to)
      else c.type === 'tx' ? await linkTxAsset(user.id, c.id, to) : await linkCardAsset(user.id, c, to)
    } catch (e) { alert(/asset_cost_id|asset_id/.test(e.message || '') ? 'Falta rodar a parte mais recente do script supabase/2026-11-patrimonio.sql no Supabase.' : 'Não consegui marcar: ' + e.message); return }
    setPicker(pk => pk && { ...pk, list: pk.list.map(x => x.key === c.key ? (pk.cost ? { ...x, costLinked: to } : { ...x, linked: to }) : x) })
    if (!picker.cost) loadAssetSpend(user.id, ids.split(',')).then(setSpend)
  }
  // botão "Atualizar pela FIPE": busca o valor do mês e guarda no histórico
  const updateFipe = async a => {
    setFipeBusy(a.id)
    try {
      const p = await fipePriceOf(a)
      if (!p.value) { alert('A FIPE não trouxe valor para este veículo.'); return }
      if (p.ref && p.ref === a.fipe_ref && Math.abs(p.value - Number(a.value || 0)) < 0.01) { alert(`Já está com o valor da tabela FIPE de ${p.ref}: ${fmt(p.value)}.`); return }
      await saveFipeValue(user.id, a, p.value, p.ref, `FIPE ${fipeRefShort(p.ref)}`)
      reload()
    } catch (e) { alert(e.message) } finally { setFipeBusy(null) }
  }
  const unlinkCost = async l => { l.type === 'tx' ? await linkTxCost(user.id, l.id, null) : await linkCardCost(user.id, l, null); reload() }
  const unlinkSpend = async (kind, obj) => { kind === 'tx' ? await linkTxAsset(user.id, obj.id, null) : await linkCardAsset(user.id, obj, null); loadAssetSpend(user.id, ids.split(',')).then(setSpend) }
  const remove = async a => { if (!confirm(`Excluir o bem "${a.name}" e os custos dele? Os lançamentos ligados continuam em Transações.`)) return; await deleteAsset(user.id, a.id); reload() }
  const link = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 600 }

  const linksOf = c => (data.links || {})[String(c.id)] || []
  const freq = c => {
    if (c.mode === 'tx') { const n = linksOf(c).length; return n ? `${n} ${n === 1 ? 'lançamento marcado' : 'lançamentos marcados'}` : 'nenhum lançamento marcado ainda' }
    if (c.mode === 'rule') { const r = rules.find(x => String(x.id) === String(c.recurring_rule_id)); return r ? `${fmt(r.amount)}/mês · recorrente` : 'lançamento recorrente removido' }
    if (c.mode === 'monthly') return `${fmt(c.amount)}/mês`
    return `${fmt(c.amount)}/ano${c.due_month ? ` · ${MES[c.due_month - 1]}` : ''}${c.installments > 1 ? ` · em ${c.installments}x` : ''}`
  }

  return (
    <>
      <div><button onClick={openNew} style={primary}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>Novo bem</button></div>

      {!assets.length ? (
        <div style={{ ...box(), padding: '28px 16px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
          <div style={{ fontSize: 30 }} aria-hidden="true">🏠🚗</div>
          <div style={{ fontSize: 14.5, fontWeight: 600, color: T.text }}>Nenhum bem cadastrado</div>
          <div style={{ fontSize: 13, color: T.muted, maxWidth: 320, lineHeight: 1.45 }}>Cadastre o imóvel e o carro com o valor estimado, o financiamento e os custos (condomínio, IPTU, IPVA, seguro…) para ver quanto cada um custa por ano.</div>
        </div>
      ) : [...assetOrder.sorted.filter(a => !a.sold_at), ...(showSold ? assetOrder.sorted.filter(a => a.sold_at) : [])].map(a => {
        const k = ASSET_KINDS[a.kind] || ASSET_KINDS.outro, loan = loanInfo(a, rules)
        const annual = a.costs.reduce((t, c) => t + costAnnual(c, rules, linksOf(c)), 0)
        const dues = a.sold_at ? [] : a.costs.map(c => ({ c, d: costNextDue(c, rules, new Date(), linksOf(c)) })).filter(x => x.d).sort((x, y) => x.d.date.localeCompare(y.d.date))
        // compra e venda: resultado = (venda ou valor atual) − valor pago
        const paid = a.acquired_value != null ? Number(a.acquired_value) : null
        const endV = a.sold_at ? (a.sold_value != null ? Number(a.sold_value) : null) : Number(a.value || 0)
        const res = paid > 0 && endV != null ? { diff: endV - paid, pct: (endV - paid) / paid * 100 } : null
        const isOpen = openIds.has(String(a.id))
        const toggleCard = () => setOpenIds(o => { const n = new Set(o); n.has(String(a.id)) ? n.delete(String(a.id)) : n.add(String(a.id)); return n })
        const pctTxt = r => `${r.diff >= 0 ? '▲' : '▼'} ${Math.abs(r.pct).toFixed(1).replace('.', ',')}% (${r.diff >= 0 ? '+' : '−'}${fmt(Math.abs(r.diff))})`
        return (
          <div key={a.id} id={'asset-' + a.id} style={{ ...box(), padding: 16, display: 'flex', flexDirection: 'column', gap: 12, opacity: a.sold_at ? 0.85 : 1, outline: String(focusId) === String(a.id) ? `2px solid ${T.brand}` : 'none' }}>
            <div role="button" tabIndex={0} aria-expanded={isOpen} aria-label={`${a.name}: ${isOpen ? 'recolher' : 'ver detalhes'}`} onClick={toggleCard} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleCard() } }} style={{ display: 'flex', gap: 12, alignItems: 'center', cursor: 'pointer' }}>
              <span style={{ width: 42, height: 42, borderRadius: 12, background: T.brand + '1a', display: 'grid', placeItems: 'center', fontSize: 20, flexShrink: 0 }} aria-hidden="true">{k.icon}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 600, color: T.text, overflowWrap: 'anywhere' }}>{a.name}</div>
                <div style={{ fontSize: 12.5, color: T.muted }}>{k.label}{a.sold_at ? '' : a.value_date ? ` · valor de ${dmy(a.value_date)}` : ''}</div>
                {BY_M2.includes(a.kind) && Number(a.area_m2) > 0 && !a.sold_at && <div style={{ fontSize: 11.5, color: T.muted }}>{fmtN(a.area_m2)} m²{Number(a.price_m2) > 0 ? ` × R$ ${fmtN(a.price_m2)}/m²` : ''}</div>}
                {isOpen && a.fipe_label && !a.sold_at && <div style={{ fontSize: 11.5, color: T.muted }}>FIPE: {a.fipe_label}{a.fipe_ref ? ` · tabela ${fipeRefShort(a.fipe_ref)}` : ''}</div>}
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div style={{ ...s.mono, fontSize: 15.5, fontWeight: 700, color: T.text }}>{fmt(a.sold_at && a.sold_value != null ? a.sold_value : a.value)}</div>
                <div style={{ fontSize: 11.5, color: T.muted }}>{a.sold_at ? (a.sold_value != null ? 'valor de venda' : 'vendido') : 'valor estimado'}</div>
              </div>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={T.muted} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }}><path d="m6 9 6 6 6-6" /></svg>
            </div>
            {!isOpen && (
              // fechado: só o resumo (custos por ano e o próximo vencimento)
              <div onClick={toggleCard} style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 12px', fontSize: 12.5, color: T.muted, marginTop: -4, cursor: 'pointer' }}>
                {a.sold_at ? <span><b style={{ fontWeight: 700 }}>VENDIDO</b> em {dmy(a.sold_at)}</span> : <>
                  {annual > 0 && <span>Custos <b style={{ color: T.text, fontWeight: 600 }}>{fmt(annual)}</b>/ano</span>}
                  {dues[0] && <span>Próximo: <b style={{ color: T.text, fontWeight: 600 }}>{dues[0].c.name}</b> {nextDueLabel(dues[0].d)}{dues[0].d.estimated ? ' (previsto)' : ''}</span>}
                  {!annual && !dues[0] && <span>Toque para ver custos, gastos e documentos</span>}
                </>}
              </div>
            )}
            {isOpen && (<>
            {(a.acquired_at || paid != null || a.sold_at) && (
              <div style={{ marginTop: -4, display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12.5, color: T.muted }}>
                {(a.acquired_at || paid != null) && <div>Comprado{a.acquired_at ? ` em ${dmy(a.acquired_at)}` : ''}{paid != null ? ` por ${fmt(paid)}` : ''}{res && !a.sold_at ? <> · <span style={{ color: res.diff >= 0 ? T.green : T.red, fontWeight: 600 }}>{pctTxt(res)}</span> até hoje</> : null}</div>}
                {a.sold_at && <div><span style={{ fontSize: 11, fontWeight: 700, color: T.muted, background: T.bg, border: `1px solid ${T.border}`, borderRadius: 999, padding: '1px 8px', marginRight: 6 }}>VENDIDO</span>em {dmy(a.sold_at)}{a.sold_value != null ? ` por ${fmt(a.sold_value)}` : ''}{res ? <> · <span style={{ color: res.diff >= 0 ? T.green : T.red, fontWeight: 600 }}>{pctTxt(res)}</span></> : null}</div>}
              </div>
            )}
            {!a.sold_at && (() => {
              // histórico do valor: variação desde o primeiro valor guardado
              const ch = valueChange(a), hist = (a.values || []).slice().sort((x, y) => y.value_date.localeCompare(x.value_date)), hOpen = openHist === a.id
              return (
                <div style={{ marginTop: -4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 12.5 }}>
                    {ch && <span style={{ color: ch.diff >= 0 ? T.green : T.red, fontWeight: 600 }}>{ch.diff >= 0 ? '▲' : '▼'} {Math.abs(ch.pct).toFixed(1).replace('.', ',')}% ({ch.diff >= 0 ? '+' : '−'}{fmt(Math.abs(ch.diff))}) desde {dmy(ch.from)}</span>}
                    <button onClick={() => setValForm({ asset: a, value: '', date: new Date().toISOString().slice(0, 10), note: '' })} style={{ ...link, color: T.brand, fontSize: 12.5 }}>Atualizar valor</button>
                    {a.fipe_year && <button onClick={() => updateFipe(a)} disabled={fipeBusy === a.id} style={{ ...link, color: T.brand, fontSize: 12.5 }}>{fipeBusy === a.id ? 'Consultando FIPE…' : 'Atualizar pela FIPE'}</button>}
                    {hist.length > 0 && <button onClick={() => setOpenHist(hOpen ? null : a.id)} aria-expanded={hOpen} style={{ ...link, color: T.muted, fontSize: 12.5, fontWeight: 500 }}>Histórico ({hist.length}) {hOpen ? '▴' : '▾'}</button>}
                  </div>
                  {hOpen && (
                    <div style={{ marginTop: 6, background: T.bg, borderRadius: 12, padding: '6px 12px' }}>
                      {hist.map((h, i) => {
                        const prev = hist[i + 1], d = prev ? Number(h.value) - Number(prev.value) : null
                        return (
                          <div key={h.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', borderTop: i ? `1px solid ${T.border}` : 'none', fontSize: 12.5 }}>
                            <span style={{ color: T.muted, width: 78, flexShrink: 0 }}>{dmy(h.value_date)}</span>
                            <span style={{ flex: 1, minWidth: 0, color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.note || ''}</span>
                            {d != null && <span style={{ color: d >= 0 ? T.green : T.red, fontSize: 11.5 }}>{d >= 0 ? '+' : '−'}{fmt(Math.abs(d))}</span>}
                            <span style={{ ...s.mono, color: T.text }}>{fmt(h.value)}</span>
                            {hist.length > 1 && <button onClick={async () => { if (confirm(`Apagar o valor de ${dmy(h.value_date)} do histórico?`)) { await deleteAssetValue(user.id, a, h); reload() } }} aria-label={`Apagar valor de ${dmy(h.value_date)}`} style={{ background: 'none', border: 'none', color: T.muted, cursor: 'pointer', fontSize: 15, padding: 0 }}>×</button>}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })()}

            {loan && (
              <div style={{ background: T.bg, borderRadius: 12, padding: '10px 12px', fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ color: T.muted }}>Financiamento{loan.rule ? ` · ${loan.rule.description}` : ''}</span>
                  <span style={{ ...s.mono, color: T.red }}>−{fmt(loan.balance)}</span>
                </div>
                {loan.total && <>
                  <div style={{ background: T.surface, borderRadius: 999, height: 6, margin: '7px 0' }}><div style={{ width: `${loan.current / loan.total * 100}%`, height: '100%', borderRadius: 999, background: T.brand }} /></div>
                  <div style={{ fontSize: 12, color: T.muted }}>Parcela {loan.current} de {loan.total} · {fmt(loan.amount)}/mês · faltam {loan.left}</div>
                </>}
                <div style={{ fontSize: 11.5, color: T.muted, marginTop: 3 }}>{loan.manual ? 'Saldo devedor informado por você.' : 'Saldo estimado pelas parcelas que faltam (sem juros).'}</div>
              </div>
            )}

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: T.text }}>Custos por ano</span>
                <span style={{ ...s.mono, fontSize: 13.5, color: T.text }}><b>{fmt(annual)}</b> <span style={{ color: T.muted }}>≈ {fmt(annual / 12)}/mês</span></span>
              </div>
              {a.costs.length ? a.costs.map(c => {
                const ls = linksOf(c), nd = costNextDue(c, rules, new Date(), ls), cOpen = openCost === c.id, isTx = c.mode === 'tx'
                return (
                  <div key={c.id} style={{ padding: '6px 0', borderBottom: `1px solid ${T.border}`, fontSize: 13 }}>
                    <button onClick={() => isTx && setOpenCost(cOpen ? null : c.id)} aria-expanded={isTx ? cOpen : undefined} style={{ width: '100%', display: 'flex', gap: 8, alignItems: 'baseline', background: 'none', border: 'none', padding: 0, cursor: isTx ? 'pointer' : 'default', fontFamily: 'inherit', textAlign: 'left', fontSize: 13 }}>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ color: T.text }}>{c.name}{isTx ? <span style={{ color: T.muted, fontSize: 11 }}> {cOpen ? '▴' : '▾'}</span> : null}</span>
                        <span style={{ display: 'block', fontSize: 11.5, color: T.muted }}>{freq(c)}{nd ? ` · próximo ${nextDueLabel(nd)}${nd.part ? ` (${nd.part})` : ''}${nd.estimated ? ' (previsto)' : ''}` : ''}</span>
                      </span>
                      <span style={{ ...s.mono, color: T.text, whiteSpace: 'nowrap' }}>{fmt(costAnnual(c, rules, ls))}<span style={{ color: T.muted, fontSize: 11 }}>/ano</span></span>
                    </button>
                    {isTx && cOpen && (
                      <div style={{ padding: '6px 0 2px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {ls.slice().sort((x, y) => String(y.date).localeCompare(String(x.date))).map(l => (
                          <div key={l.type + l.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
                            <span style={{ flex: 1, minWidth: 0, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.type === 'card' ? '💳 ' : ''}{l.description}{l.of > 1 ? <span style={{ color: T.muted }}> · {l.of}x</span> : null} <span style={{ color: T.muted }}>· {l.dates || (l.date ? dmy(l.date) : '')}</span></span>
                            <span style={{ ...s.mono, color: T.text }}>{fmt(l.amount)}</span>
                            <button onClick={() => unlinkCost(l)} aria-label={`Tirar ${l.description} de ${c.name}`} style={{ background: 'none', border: 'none', color: T.muted, cursor: 'pointer', fontSize: 16, padding: '0 2px' }}>×</button>
                          </div>
                        ))}
                        {!ls.length && <div style={{ fontSize: 12, color: T.muted }}>Marque as transações deste custo (ex.: as parcelas do IPVA deste ano). O valor do ano e o próximo vencimento saem delas.</div>}
                        <button onClick={() => openPicker(a, c)} style={{ ...link, color: T.brand, alignSelf: 'flex-start', fontSize: 12.5 }}>+ Marcar lançamentos de {c.name}</button>
                      </div>
                    )}
                  </div>
                )
              }) : <div style={{ fontSize: 12.5, color: T.muted, padding: '6px 0' }}>Nenhum custo cadastrado.</div>}
            </div>

            {(() => {
              // gastos avulsos marcados no bem (manutenção, reforma…), últimos 12 meses
              const sp = spend.byAsset[String(a.id)] || { total: 0, txs: [], purchases: [] }, sOpen = openSpend === a.id, n = sp.txs.length + sp.purchases.length
              return (
                <div>
                  <button onClick={() => setOpenSpend(sOpen ? null : a.id)} aria-expanded={sOpen} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
                    <span style={{ fontSize: 13, fontWeight: 600, color: T.text }}>Gastos avulsos <span style={{ fontWeight: 400, color: T.muted, fontSize: 12 }}>· 12 meses{n ? ` · ${n}` : ''} {sOpen ? '▴' : '▾'}</span></span>
                    <span style={{ ...s.mono, fontSize: 13.5, color: T.text }}><b>{fmt(sp.total)}</b></span>
                  </button>
                  {sOpen && (
                    <div style={{ padding: '6px 0 0', display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {sp.txs.map(tx => (
                        <div key={'t' + tx.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
                          <span style={{ flex: 1, minWidth: 0, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tx.description} <span style={{ color: T.muted }}>· {dm(tx.transaction_date)}</span></span>
                          <span style={{ ...s.mono, color: T.text }}>{fmt(tx.amount_actual)}</span>
                          <button onClick={() => unlinkSpend('tx', tx)} aria-label={`Tirar ${tx.description} do bem`} style={{ background: 'none', border: 'none', color: T.muted, cursor: 'pointer', fontSize: 16, padding: '0 2px' }}>×</button>
                        </div>
                      ))}
                      {sp.purchases.map(g => (
                        <div key={g.key} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
                          <span style={{ flex: 1, minWidth: 0, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>💳 {g.description}{g.of > 1 ? <span style={{ color: T.muted }}> · {g.of}x</span> : null} <span style={{ color: T.muted }}>· {dm(g.purchase_date)}</span></span>
                          <span style={{ ...s.mono, color: T.text }}>{fmt(g.total)}</span>
                          <button onClick={() => unlinkSpend('card', g)} aria-label={`Tirar ${g.description} do bem`} style={{ background: 'none', border: 'none', color: T.muted, cursor: 'pointer', fontSize: 16, padding: '0 2px' }}>×</button>
                        </div>
                      ))}
                      {!n && <div style={{ fontSize: 12.5, color: T.muted }}>Nada marcado ainda. Marque manutenções, revisões, peças, reformas…</div>}
                      <button onClick={() => openPicker(a)} style={{ ...link, color: T.brand, alignSelf: 'flex-start', fontSize: 12.5 }}>+ Marcar gastos em {a.name}</button>
                      {!spend.ready && <div style={{ fontSize: 11.5, color: T.red }}>Para marcar gastos, rode a parte 2 do script supabase/2026-11-patrimonio.sql no Supabase.</div>}
                    </div>
                  )}
                </div>
              )
            })()}

            {dues.length > 0 && (
              <div style={{ fontSize: 12.5, color: T.muted }}>Próximos: {dues.slice(0, 3).map(({ c, d }) => <span key={c.id} style={{ whiteSpace: 'nowrap' }}><b style={{ color: T.text, fontWeight: 600 }}>{c.name}</b> {nextDueLabel(d)}{d.estimated ? ' previsto' : ''} ({fmt(d.amount)})</span>).reduce((acc, el, i) => i ? [...acc, ' · ', el] : [el], [])}</div>
            )}

            <AssetDocs asset={a} ready={data.docsReady !== false} onChange={reload} />
            <div style={{ display: 'flex', gap: 14 }}>
              <button onClick={() => openEdit(a)} style={{ ...link, color: T.brand }}>Editar</button>
              <button onClick={() => remove(a)} style={{ ...link, color: T.red }}>Excluir</button>
            </div>
            </>)}
          </div>
        )
      })}
      {assets.some(a => a.sold_at) && (
        <button onClick={() => setShowSold(v => !v)} aria-expanded={showSold} style={{ ...link, color: T.muted, alignSelf: 'flex-start', fontSize: 13 }}>
          {showSold ? 'Ocultar vendidos ▴' : `Vendidos (${assets.filter(a => a.sold_at).length}) ▾`}
        </button>
      )}
      {(assets || []).length > 1 && <BlocksEditor layout={assetOrder.layout} title="Organizar os bens" />}

      {valForm && (
        <Modal title={`Atualizar valor · ${valForm.asset.name}`} onClose={() => setValForm(null)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 12.5, color: T.muted }}>Valor atual: <b style={{ color: T.text }}>{fmt(valForm.asset.value)}</b>{valForm.asset.value_date ? ` (de ${dmy(valForm.asset.value_date)})` : ''}. O valor anterior fica guardado no histórico.</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {Number(valForm.asset.area_m2) > 0 && (
                <div style={{ gridColumn: '1 / -1' }}><label style={s.label}>Novo valor do m² (R$) · {fmtN(valForm.asset.area_m2)} m²</label>
                  <input style={input} inputMode="decimal" autoFocus value={valForm.pm2 || ''} placeholder={Number(valForm.asset.price_m2) > 0 ? `Atual: R$ ${fmtN(valForm.asset.price_m2)}` : 'Média da região'} aria-label="Novo valor do m²"
                    onChange={e => { const pm = numIn(e.target.value), ar = Number(valForm.asset.area_m2); setValForm({ ...valForm, pm2: e.target.value, ...(pm ? { value: String(Math.round(ar * pm * 100) / 100), note: `${fmtN(ar)} m² × R$ ${fmtN(pm)}/m²` } : {}) }) }} />
                </div>
              )}
              <div><label style={s.label}>Novo valor (R$)</label><input style={input} inputMode="decimal" autoFocus={!(Number(valForm.asset.area_m2) > 0)} value={valForm.value} placeholder={valForm.asset.kind === 'veiculo' ? 'Tabela FIPE' : '0,00'} onChange={e => setValForm({ ...valForm, value: e.target.value })} /></div>
              <div><label style={s.label}>Data</label><input type="date" style={input} value={valForm.date} onChange={e => setValForm({ ...valForm, date: e.target.value })} /></div>
            </div>
            <div><label style={s.label}>Observação (opcional)</label><input style={input} value={valForm.note} placeholder="Ex: FIPE dez/2026, avaliação do banco" onChange={e => setValForm({ ...valForm, note: e.target.value })} /></div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => setValForm(null)} style={{ ...ghost, flex: 1 }}>Cancelar</button>
              <button onClick={saveValue} style={{ ...primary, flex: 1 }}>Salvar</button>
            </div>
          </div>
        </Modal>
      )}

      {picker && (
        <Modal title={picker.cost ? `Lançamentos · ${picker.cost.name}` : `Marcar gastos · ${picker.asset.name}`} onClose={() => setPicker(null)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45 }}>Despesas e compras do cartão {picker.all ? 'de todo o histórico' : 'dos últimos 12 meses e as já lançadas nos próximos meses'}. Toque para marcar em <b style={{ color: T.text }}>{pkLabel()}</b>{picker.cost ? '' : ' (manutenção, revisão, peças, reforma…)'}. {picker.cost ? 'Cada parcela do cartão aparece separada.' : 'Compra parcelada entra inteira.'}</div>
            <input style={input} placeholder={picker.cost ? `Buscar (ex.: ${picker.cost.name})` : 'Buscar (ex.: oficina, pneu, Leroy)'} value={picker.q} onChange={e => setPicker({ ...picker, q: e.target.value })} aria-label="Buscar gastos" />
            {!picker.list ? <div style={{ fontSize: 13, color: T.muted, padding: 12, textAlign: 'center' }}>Carregando…</div> : (() => {
              const norm = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
              const q = norm(picker.q)
              const rows = picker.list.filter(c => !q || norm(c.description).includes(q))
              const mine = rows.filter(c => String(pkField(c)) === String(pkTarget())), rest = rows.filter(c => String(pkField(c)) !== String(pkTarget()))
              return (
                <div style={{ maxHeight: '55vh', overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
                  {[...mine, ...rest].slice(0, 150).map(c => {
                    const on = String(pkField(c)) === String(pkTarget())
                    return (
                      <button key={c.key} role="checkbox" aria-checked={on} onClick={() => toggleLink(c)} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '9px 2px', background: 'none', border: 'none', borderBottom: `1px solid ${T.border}`, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
                        <span style={{ width: 20, height: 20, borderRadius: 6, border: `2px solid ${on ? T.brand : T.border}`, background: on ? T.brand : 'transparent', color: '#fff', display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 700, flexShrink: 0 }}>{on ? '✓' : ''}</span>
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ display: 'block', fontSize: 13.5, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.type === 'card' ? '💳 ' : ''}{c.description}</span>
                          <span style={{ display: 'block', fontSize: 11.5, color: T.muted }}>{c.dates || (c.date ? dmy(c.date) : 'sem data')}{c.type === 'card' && c.of > 1 && !c.single ? ` · ${c.of}x` : ''}{pkField(c) && !on ? ` · em ${picker.cost ? costLabel(pkField(c)) : nameOf(pkField(c))}` : ''}</span>
                        </span>
                        <span style={{ ...s.mono, fontSize: 13, color: T.text, flexShrink: 0 }}>{fmt(c.amount)}</span>
                      </button>
                    )
                  })}
                  {!rows.length && <div style={{ fontSize: 13, color: T.muted, padding: 12, textAlign: 'center' }}>Nada encontrado.</div>}
                  {!picker.all && <button onClick={() => openPicker(picker.asset, picker.cost, true, picker.q)} style={{ background: 'none', border: 'none', color: T.brand, fontWeight: 600, fontSize: 13, padding: 12, cursor: 'pointer', fontFamily: 'inherit' }}>Mostrar lançamentos mais antigos</button>}
                </div>
              )
            })()}
            <button onClick={() => { setPicker(null); reload() }} style={primary}>Pronto</button>
          </div>
        </Modal>
      )}

      {form && (() => {
        const setCost = (key, patch) => setForm(f => ({ ...f, touched: true, costs: f.costs.map(c => c.key === key ? { ...c, ...patch } : c) }))
        const usedRules = new Set(form.costs.filter(c => c.mode === 'rule').map(c => String(c.recurring_rule_id)))
        const sm = { ...input, padding: '8px 10px', fontSize: 13 }
        return (
          <Modal title={form.id ? 'Editar bem' : 'Novo bem'} onClose={() => setForm(null)}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div><label style={s.label}>Nome</label><input style={input} value={form.name} placeholder="Ex: Apartamento Corumbá, Carro" onChange={e => setForm({ ...form, name: e.target.value })} /></div>
              <div><label style={s.label}>Tipo</label>
                <select style={input} value={form.kind} onChange={e => { const kind = e.target.value; setForm(f => ({ ...f, kind, costs: !f.id && !f.touched ? ASSET_KINDS[kind].costs.map(n => newCost(n, n === 'Condomínio' ? 'rule' : 'tx')) : f.costs })) }}>
                  {Object.entries(ASSET_KINDS).map(([id, k]) => <option key={id} value={id}>{k.icon} {k.label}</option>)}
                </select>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div><label style={s.label}>Valor estimado (R$)</label><input style={input} inputMode="decimal" value={form.value} placeholder={form.kind === 'veiculo' ? 'Ex: tabela FIPE' : '0,00'} onChange={e => setForm({ ...form, value: e.target.value, value_note: null })} /></div>
                <div><label style={s.label}>Valor de</label><input type="date" style={input} value={form.value_date} onChange={e => setForm({ ...form, value_date: e.target.value })} /></div>
              </div>
              {BY_M2.includes(form.kind) && (() => {
                // área × valor do m² na região → valor estimado (o usuário informa o m²)
                const setM2 = patch => setForm(f => {
                  const n = { ...f, ...patch }, ar = numIn(n.area_m2), pm = numIn(n.price_m2)
                  return ar && pm ? { ...n, value: String(Math.round(ar * pm * 100) / 100), value_note: `${fmtN(ar)} m² × R$ ${fmtN(pm)}/m²` } : n
                })
                const ar = numIn(form.area_m2), pm = numIn(form.price_m2)
                return (
                  <div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div><label style={s.label}>Área (m²)</label><input style={input} inputMode="decimal" value={form.area_m2} placeholder="Ex: 85" onChange={e => setM2({ area_m2: e.target.value })} aria-label="Área em m²" /></div>
                      <div><label style={s.label}>Valor do m² (R$)</label><input style={input} inputMode="decimal" value={form.price_m2} placeholder="Média da região" onChange={e => setM2({ price_m2: e.target.value })} aria-label="Valor do m²" /></div>
                    </div>
                    <div style={{ fontSize: 11.5, color: T.muted, marginTop: 4 }}>{ar && pm ? <>Valor estimado = {fmtN(ar)} m² × R$ {fmtN(pm)} = <b style={{ color: T.text }}>{fmt(ar * pm)}</b></> : 'Opcional: com a área e o valor médio do m² na sua região, o app calcula o valor estimado.'}</div>
                  </div>
                )
              })()}
              {form.kind === 'veiculo' && <FipeField form={form} setForm={setForm} input={input} />}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div><label style={s.label}>Data de aquisição</label><input type="date" style={input} value={form.acquired_at} onChange={e => setForm({ ...form, acquired_at: e.target.value })} aria-label="Data de aquisição" /></div>
                <div><label style={s.label}>Valor pago (R$)</label><input style={input} inputMode="decimal" value={form.acquired_value} placeholder="Opcional" onChange={e => setForm({ ...form, acquired_value: e.target.value })} aria-label="Valor pago" /></div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div><label style={s.label}>Data da venda</label><input type="date" style={input} value={form.sold_at} onChange={e => setForm({ ...form, sold_at: e.target.value })} aria-label="Data da venda" /></div>
                <div><label style={s.label}>Valor de venda (R$)</label><input style={input} inputMode="decimal" value={form.sold_value} placeholder="Opcional" onChange={e => setForm({ ...form, sold_value: e.target.value })} aria-label="Valor de venda" /></div>
              </div>
              <div style={{ fontSize: 11.5, color: T.muted, marginTop: -4, lineHeight: 1.4 }}>{form.sold_at ? 'Vendido: o bem sai do patrimônio e os avisos de IPVA/IPTU param. O histórico continua guardado em "Vendidos".' : 'Só preencha a venda quando vender: o bem sai do patrimônio e os avisos param.'}</div>

              <div style={{ borderTop: `1px solid ${T.border}`, paddingTop: 10 }}>
                <label style={s.label}>Financiamento (opcional)</label>
                <select style={input} value={form.loan_rule_id} onChange={e => setForm({ ...form, loan_rule_id: e.target.value })} aria-label="Lançamento das parcelas do financiamento">
                  <option value="">Sem financiamento ligado</option>
                  {expRules.map(r => <option key={r.id} value={r.id}>{r.description} · {fmt(r.amount)}{r.mode === 'count' ? ` · ${r.total_count}x` : ''}</option>)}
                </select>
                <div style={{ fontSize: 11.5, color: T.muted, marginTop: 4 }}>Escolha o lançamento parcelado das prestações. O app mostra em que parcela está e quanto falta.</div>
                <label style={{ ...s.label, marginTop: 8, display: 'block' }}>Saldo devedor (opcional)</label>
                <input style={input} inputMode="decimal" value={form.loan_balance} placeholder="Do extrato do banco (senão: parcelas que faltam)" onChange={e => setForm({ ...form, loan_balance: e.target.value })} />
              </div>

              <div style={{ borderTop: `1px solid ${T.border}`, paddingTop: 10 }}>
                <label style={s.label}>Custos</label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {form.costs.map(c => (
                    <div key={c.key} style={{ background: T.bg, borderRadius: 12, padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input aria-label="Nome do custo" placeholder="Ex: IPVA" value={c.name} onChange={e => setCost(c.key, { name: e.target.value })} style={{ ...sm, flex: 1, minWidth: 0, background: T.surface }} />
                        <select aria-label={`Como é o custo ${c.name}`} value={c.mode} onChange={e => setCost(c.key, { mode: e.target.value })} style={{ ...sm, width: 'auto', background: T.surface }}>
                          <option value="tx">Lançamentos marcados</option><option value="rule">Recorrente</option>
                          {(c.mode === 'annual' || c.mode === 'monthly') && <option value={c.mode}>Valor informado (antigo)</option>}
                        </select>
                        <button onClick={() => setForm(f => ({ ...f, touched: true, costs: f.costs.filter(x => x.key !== c.key) }))} aria-label={`Remover ${c.name || 'custo'}`} style={{ background: 'none', border: 'none', color: T.muted, fontSize: 20, cursor: 'pointer', padding: '0 4px' }}>×</button>
                      </div>
                      {c.mode === 'rule' ? (
                        <select aria-label={`Lançamento de ${c.name}`} value={c.recurring_rule_id} onChange={e => setCost(c.key, { recurring_rule_id: e.target.value })} style={{ ...sm, background: T.surface }}>
                          <option value="">Escolha o lançamento recorrente…</option>
                          {expRules.filter(r => !usedRules.has(String(r.id)) || String(r.id) === String(c.recurring_rule_id)).map(r => <option key={r.id} value={r.id}>{r.description} · {fmt(r.amount)}</option>)}
                        </select>
                      ) : c.mode === 'tx' ? (
                        <div style={{ fontSize: 11.5, color: T.muted, lineHeight: 1.4 }}>{c.id ? 'Marque as transações no card do bem (toque no custo).' : 'Depois de salvar, toque no custo no card do bem para marcar as transações.'}</div>
                      ) : (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <input aria-label={`Valor de ${c.name}`} inputMode="decimal" placeholder={c.mode === 'annual' ? 'Valor no ano' : 'Valor por mês'} value={c.amount} onChange={e => setCost(c.key, { amount: e.target.value })} style={{ ...sm, flex: '1 1 110px', background: T.surface, ...s.mono }} />
                          {c.mode === 'annual' && <>
                            <select aria-label={`Mês de ${c.name}`} value={c.due_month} onChange={e => setCost(c.key, { due_month: e.target.value })} style={{ ...sm, width: 'auto', background: T.surface }}>
                              <option value="">Mês</option>{MES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                            </select>
                            <select aria-label={`Vezes de ${c.name}`} value={c.installments} onChange={e => setCost(c.key, { installments: e.target.value })} style={{ ...sm, width: 'auto', background: T.surface }}>
                              {[1, 2, 3, 4, 5, 6, 10, 12].map(n => <option key={n} value={n}>{n === 1 ? 'à vista' : `${n}x`}</option>)}
                            </select>
                          </>}
                          <input aria-label={`Dia de ${c.name}`} inputMode="numeric" placeholder="Dia" value={c.due_day} onChange={e => setCost(c.key, { due_day: e.target.value.replace(/\D/g, '').slice(0, 2) })} style={{ ...sm, width: 58, background: T.surface }} />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <button onClick={() => setForm(f => ({ ...f, touched: true, costs: [...f.costs, newCost()] }))} style={{ ...link, color: T.brand, marginTop: 8 }}>+ Adicionar custo</button>
                <div style={{ fontSize: 11.5, color: T.muted, marginTop: 6, lineHeight: 1.45 }}><b>Lançamentos marcados</b>: você marca as transações do custo (ex.: as parcelas do IPVA) e o app calcula o valor do ano e o próximo vencimento. <b>Recorrente</b>: usa um lançamento que já se repete em Transações (ex.: condomínio).</div>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => setForm(null)} style={{ ...ghost, flex: 1 }}>Cancelar</button>
                <button onClick={submit} disabled={busy} style={{ ...primary, flex: 1, opacity: busy ? 0.6 : 1 }}>{busy ? 'Salvando…' : 'Salvar'}</button>
              </div>
            </div>
          </Modal>
        )
      })()}
    </>
  )
}
