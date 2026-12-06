import React, { useEffect, useMemo, useState } from 'react'
import { T, makeS } from '../lib/theme.js'
import { fmt } from '../lib/format.js'
import { PRODUCTS } from '../lib/invest.js'
import { useBackClose } from '../lib/backstack.js'
import { loadOpenFinance, openFinanceStatus, loadDecisions, saveDecisions, clearDecisions, loadCardMap, saveCardMap, getMode, setModePref } from '../lib/openFinance.js'
import { matchAccount, matchCard, comparePositions, matchInvestMovements, matchIncome, planFor, needsChoice } from '../lib/openFinanceCore.js'

// Open Finance (visual novo): área separada de conferência. O que vem do banco fica aqui;
// só entra no app o que for enviado. Fonte: dados reais da Pluggy (só leitura) ou demonstração. Enviar ainda não grava nada.
const dm = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : ''
const signedN = v => (v > 0 ? '+ ' : v < 0 ? '− ' : '') + Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const daysTo = iso => !iso ? null : Math.round((new Date(iso + 'T12:00:00') - new Date(new Date().toISOString().slice(0, 10) + 'T12:00:00')) / 86400000)

export default function OpenFinanceNovo({ user, onClose }) {
  const s = makeS()
  const uid = user?.id
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [view, setView] = useState('hub')        // hub | account | card:<id> | invest
  const [status, setStatus] = useState(undefined) // situação da integração real (undefined = consultando)
  const [mode, setMode] = useState(null)          // 'real' | 'demo'
  const [dec, setDec] = useState({})
  const [toast, setToast] = useState('')
  const [test, setTest] = useState(null)          // resultado do "Testar conexão"
  const [reload, setReload] = useState(0)
  useBackClose(true, onClose)
  useBackClose(view !== 'hub', () => setView('hub'))
  const canReal = !!(status?.configured && status?.allowed)
  // descobre se a integração real está liberada e escolhe a fonte (a última escolhida, ou real quando houver)
  useEffect(() => { let on = true; openFinanceStatus().catch(e => ({ error: e.message })).then(st => { if (!on) return; setStatus(st); const ok = st?.configured && st?.allowed; const pref = getMode(uid); setMode(pref === 'demo' || !ok ? 'demo' : 'real') }); return () => { on = false } }, [uid])
  useEffect(() => {
    if (!mode) return
    let on = true; setData(null); setErr(''); setDec(loadDecisions(uid, mode))
    loadOpenFinance(uid, mode).then(d => on && setData(d)).catch(e => on && setErr(e.message || 'Erro ao carregar'))
    return () => { on = false }
  }, [uid, mode, reload])
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 3500); return () => clearTimeout(t) }, [toast])
  const update = patch => setDec(d => { const n = { ...d, ...patch }; saveDecisions(uid, n, mode); return n })
  const switchMode = m => { setModePref(uid, m); setView('hub'); setMode(m) }
  const runTest = () => { setTest({ loading: true }); openFinanceStatus().then(setTest).catch(e => setTest({ error: e.message })) }

  const ctx = data ? { cats: data.cats, rules: data.rules } : null
  const account = useMemo(() => data ? matchAccount(data.bank.account, data.txs, ctx) : [], [data])           // eslint-disable-line react-hooks/exhaustive-deps
  const cards = useMemo(() => data ? data.bank.cards.map(c => ({ ...c, rows: matchCard(c.items, c.appItems, ctx) })) : [], [data]) // eslint-disable-line react-hooks/exhaustive-deps
  const pos = useMemo(() => data ? comparePositions(data.bank.invest.positions, data.appPositions) : null, [data])
  const mv = useMemo(() => data ? matchInvestMovements(data.bank.invest.movements, data.txs) : [], [data])
  const inc = useMemo(() => data ? matchIncome(data.bank.invest.income, data.appIncome) : [], [data])
  const pending = rows => rows.filter(r => r.status === 'new' && !dec[r.id]).length
  const posKey = data ? 'pos-' + data.bank.invest.date : ''

  const box = { ...s.card, padding: 16 }
  const back = (label, onBack) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <button onClick={onBack} aria-label="Voltar" style={{ width: 38, height: 38, borderRadius: 12, border: 'none', background: T.surface, boxShadow: s.shadow, color: T.text, cursor: 'pointer', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
      </button>
      <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', color: T.text, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</h2>
    </div>
  )
  const demo = mode === 'real'
    ? <div style={{ fontSize: 12, fontWeight: 600, color: T.brand, background: T.brand + '14', borderRadius: 10, padding: '8px 10px', lineHeight: 1.4 }}>Dados reais da Pluggy, só leitura. Enviar ainda é simulado: nada é gravado no app.</div>
    : <div style={{ fontSize: 12, fontWeight: 600, color: T.yellow, background: T.yellow + '1a', borderRadius: 10, padding: '8px 10px', lineHeight: 1.4 }}>Demonstração: os dados do banco são fictícios (com parte dos seus lançamentos para mostrar o "já no app"). Enviar não grava nada.</div>
  const accLabel = data?.bank.accountLabel || 'Inter · Conta corrente'
  const invLabel = data?.bank.investLabel || 'Inter · Investimentos'
  const seg = canReal && (
    <div role="tablist" aria-label="Fonte dos dados" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', background: T.surface, borderRadius: 14, padding: 4, boxShadow: s.shadow }}>
      {[['real', 'Dados reais'], ['demo', 'Demonstração']].map(([k, l]) => <button key={k} role="tab" aria-selected={mode === k} onClick={() => switchMode(k)} style={{ border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: 9, borderRadius: 10, fontSize: 14, fontWeight: 600, background: mode === k ? T.brand : 'transparent', color: mode === k ? '#fff' : T.text }}>{l}</button>)}
    </div>)
  const logo = (c, txt) => <div style={{ width: 40, height: 40, borderRadius: 12, background: c, color: '#fff', fontWeight: 800, fontSize: 13, display: 'grid', placeItems: 'center', flexShrink: 0 }}>{txt}</div>
  const count = n => <span style={{ minWidth: 26, height: 26, borderRadius: 99, padding: '0 8px', display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 700, background: n ? T.yellow + '1a' : T.bg, color: n ? T.yellow : T.muted }}>{n}</span>

  let content
  if (err) content = (<>{back('Open Finance', onClose)}{seg}
    <div style={{ ...box, color: T.red, fontSize: 14 }}>{err}</div>
    <button onClick={() => setReload(x => x + 1)} style={{ ...s.btnS, alignSelf: 'flex-start' }}>Tentar de novo</button></>)
  else if (!data) content = <>{back('Open Finance', onClose)}{seg}<div style={{ ...box, color: T.muted }}>{mode === 'real' ? 'Buscando os dados na Pluggy…' : 'Carregando…'}</div></>
  else if (view === 'hub') {
    const inter = data.bank.connections[0]
    const src = (key, lg, title, sub, n, onClick) => (
      <button key={key} onClick={onClick} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', border: 'none', borderTop: `1px solid ${T.border}`, background: 'none', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', color: T.text }}>
        {lg}<div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 14.5, fontWeight: 600 }}>{title}</div><div style={{ fontSize: 12, color: T.muted }}>{sub}</div></div>{count(n)}
      </button>
    )
    const invPending = pending(mv) + pending(inc) + (dec[posKey] ? 0 : 1)
    content = (<>
      {back('Open Finance', onClose)}
      {seg}
      <div style={{ fontSize: 12.5, color: '#065f46', background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 14, padding: 12, lineHeight: 1.45 }}>📥 Área de conferência. As telas do app continuam iguais: só recebem o que você enviar daqui, como se tivesse digitado ou importado.</div>
      {demo}
      <div style={box}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}><span style={{ fontSize: 13, fontWeight: 600, color: T.muted }}>Para conferir</span><span style={{ fontSize: 12, color: T.muted }}>Lido em {dm(data.bank.syncedAt)}</span></div>
        <div style={{ marginTop: -1 }}>
          {(!data.bank.real || data.bank.hasBank) && src('acc', logo(inter.color, inter.short), accLabel, `${account.length} movimentações · ${account.filter(r => r.status === 'linked').length} já estão no app`, pending(account), () => setView('account'))}
          {cards.map((c, i) => { const cn = data.bank.real ? (data.bank.connections.find(x => c.account && x.name && c.account.label.startsWith(x.name)) || inter) : data.bank.connections[i + 1]; return src('c' + c.card.id, logo(cn.color, cn.short), data.bank.real ? `${c.account.label} · cartão` : `${c.card.name} · fatura`, `${c.rows.length} compras · ${c.rows.filter(r => r.status === 'linked').length} já na fatura do app`, pending(c.rows), () => setView('card:' + c.card.id)) })}
          {(!data.bank.real || pos.rows.length > 0 || mv.length > 0 || inc.length > 0) && src('inv', logo(inter.color, inter.short), invLabel, `Posição de ${dm(data.bank.invest.date)} · ${inc.filter(r => r.status === 'new').length} proventos`, invPending, () => setView('invest'))}
        </div>
      </div>
      <div style={box}>
        <div style={{ fontSize: 13, fontWeight: 600, color: T.muted, marginBottom: 6 }}>Conexões · via Meu Pluggy</div>
        {data.bank.connections.map(c => { const left = daysTo(c.consentUntil) ?? 999; return (
          <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: `1px solid ${T.border}` }}>
            {logo(c.color, c.short)}
            <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 14, fontWeight: 600, color: T.text }}>{c.name}</div><div style={{ fontSize: 12, color: T.muted }}>{c.products.join(' · ')} · {left <= 30 ? <b style={{ color: T.yellow }}>consentimento vence em {left} dias</b> : c.consentUntil ? `consentimento até ${dm(c.consentUntil)}/${c.consentUntil.slice(0, 4)}` : c.updatedAt ? `atualizado em ${dm(c.updatedAt)}` : (c.status || '')}</div></div>
            {left <= 30 ? <button onClick={() => setToast('Na integração real, Renovar abre o Meu Pluggy.')} style={{ ...s.btnS, padding: '7px 12px' }}>Renovar</button> : <span style={{ fontSize: 11, fontWeight: 600, color: T.green, background: T.green + '1a', borderRadius: 99, padding: '2px 8px' }}>Ativa</span>}
          </div>) })}
      </div>
      {data.bank.errors?.length > 0 && <div style={{ ...box, fontSize: 13, color: T.red }}>{data.bank.errors.map((e, i) => <div key={i}>Não consegui ler {e.step === 'item' ? 'um banco' : e.step} ({e.itemId?.slice(0, 8)}…): {e.message}</div>)}</div>}
      {canReal && <div style={box}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><span style={{ flex: 1, fontSize: 13, fontWeight: 600, color: T.muted }}>Integração com a Pluggy</span><button onClick={runTest} style={{ ...s.btnS, padding: '7px 12px' }}>Testar conexão</button></div>
        {test && <div style={{ marginTop: 10, fontSize: 13, color: T.text, lineHeight: 1.5 }}>
          {test.loading ? 'Testando…' : test.error ? <span style={{ color: T.red }}>{test.error}</span> : <>
            <div style={{ color: T.green, fontWeight: 600 }}>✓ Conectado. {test.items?.length || 0} banco(s) encontrado(s).</div>
            {(test.items || []).map(i => <div key={i.id}>• <b>{i.connector?.name}</b> · {i.status}{i.lastUpdatedAt ? ' · atualizado ' + dm(String(i.lastUpdatedAt).slice(0, 10)) : ''} · {(test.accounts || []).filter(a => a.itemId === i.id).map(a => (a.type === 'CREDIT' ? 'cartão' : 'conta') + (a.name ? ' "' + a.name + '"' : '') + (a.number ? ' ····' + a.number : '')).join(', ') || 'sem contas'}</div>)}
            {(test.errors || []).map((e, k) => <div key={k} style={{ color: T.red }}>• {e.itemId?.slice(0, 8)}…: {e.message}</div>)}
          </>}
        </div>}
      </div>}
      {status && !canReal && !status.error && <div style={{ ...box, fontSize: 12.5, color: T.muted, lineHeight: 1.5 }}>
        <b style={{ color: T.text }}>Por que estou vendo a demonstração? </b>
        {status.unavailable ? 'O servidor ainda não tem a integração com a Pluggy (deploy antigo).'
          : status.missing?.length ? `Falta configurar na Vercel: ${status.missing.join(', ')}. Depois de salvar, faça um Redeploy.`
          : status.configured && !status.allowed ? 'A integração está configurada, mas liberada para outra conta: confira se OPENFINANCE_USER_EMAIL é o e-mail com que você entra no app.'
          : 'A integração ainda não está configurada.'}
      </div>}
      {status?.error && <div style={{ ...box, fontSize: 12.5, color: T.muted }}>Integração real indisponível agora: {status.error}</div>}
      <div style={{ fontSize: 12, color: T.muted, lineHeight: 1.5 }}>Se a integração parar ou for desligada, só esta área deixa de receber dados. Tudo o que já foi enviado continua no app normalmente.</div>
      <button onClick={() => { clearDecisions(uid, mode); setDec({}); setToast(mode === 'real' ? 'Escolhas da conferência apagadas.' : 'Demonstração reiniciada.') }} style={{ ...s.btnS, alignSelf: 'flex-start' }}>{mode === 'real' ? 'Limpar escolhas da conferência' : 'Reiniciar demonstração'}</button>
    </>)
  } else if (view === 'account') {
    content = (<>{back(accLabel, () => setView('hub'))}{demo}
      <Review source="account" rows={account} dec={dec} update={update} cats={data.cats} setToast={setToast} box={box} s={s} sendLabel="para o app" /></>)
  } else if (view.startsWith('card:')) {
    const c = cards.find(x => 'card:' + x.card.id === view)
    const bankT = c.rows.reduce((a, r) => a + r.amount, 0), appT = c.appItems.filter(i => !i.projected).reduce((a, i) => a + Number(i.amount), 0)
    const diffN = c.rows.filter(r => r.status === 'new').length
    content = (<>{back(data.bank.real ? c.account.label : `${c.card.name} · fatura`, () => setView('hub'))}{demo}
      {data.bank.real && <div style={{ ...box, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13, color: T.muted, flex: 1, minWidth: 160 }}>{c.mapped ? 'Comparando com a fatura do app de' : 'Qual cartão do app é este?'}</span>
        <select aria-label="Cartão do app" value={c.mapped ? String(c.card.id) : ''} onChange={e => { const m = loadCardMap(uid); m[c.account.id] = e.target.value; saveCardMap(uid, m); setReload(x => x + 1); setView('hub') }} style={{ ...s.input, width: 'auto', padding: '8px 12px' }}>
          <option value="">Escolha…</option>{data.cards.map(k => <option key={k.id} value={k.id}>{k.name}</option>)}
        </select>
      </div>}
      <div style={box}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ fontSize: 13, fontWeight: 600, color: T.muted }}>Banco × app</span>{diffN ? <span style={{ fontSize: 11, fontWeight: 600, color: T.yellow, background: T.yellow + '1a', borderRadius: 99, padding: '2px 8px' }}>{diffN} {diffN === 1 ? 'diferença' : 'diferenças'}</span> : null}</div>
        <Line l="Compras no banco" v={fmt(bankT)} /><Line l="Na fatura do app" v={fmt(appT)} />
        <div style={{ height: 8, borderRadius: 99, background: T.bg, overflow: 'hidden', marginTop: 10 }}><i style={{ display: 'block', height: '100%', width: `${Math.max(0, Math.min(100, bankT ? appT / bankT * 100 : 100))}%`, background: diffN ? T.yellow : T.green }} /></div>
      </div>
      <Review source="card" rows={c.rows} dec={dec} update={update} cats={data.cats} setToast={setToast} box={box} s={s} sendLabel="para a fatura" /></>)
  } else {
    content = <Invest pos={pos} mv={mv} inc={inc} date={data.bank.invest.date} lastPos={data.lastPos} posKey={posKey} dec={dec} update={update} cats={data.cats} setToast={setToast} box={box} s={s} head={<>{back(invLabel, () => setView('hub'))}{demo}</>} />
  }

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 250, background: T.bg, overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>
      <div style={{ maxWidth: 640, margin: '0 auto', padding: 'calc(env(safe-area-inset-top, 0px) + 14px) 14px 110px', display: 'flex', flexDirection: 'column', gap: 12 }}>{content}</div>
      {toast && <div role="status" style={{ position: 'fixed', left: '50%', bottom: 90, transform: 'translateX(-50%)', background: T.text, color: T.surface, borderRadius: 12, padding: '10px 14px', fontSize: 13, fontWeight: 500, zIndex: 270, maxWidth: '90vw', textAlign: 'center' }}>{toast}</div>}
    </div>
  )
}

function Line({ l, v, c }) {
  return <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 14, color: T.text }}><span>{l}</span><b style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', paddingLeft: 10, color: c || T.text }}>{v}</b></div>
}
const chip = on => ({ padding: '7px 12px', borderRadius: 999, fontSize: 13, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap', border: 'none', background: on ? T.text : T.surface, color: on ? T.surface : T.muted, boxShadow: '0 1px 3px rgba(0,0,0,.06)' })

// Lista de conferência: Novas / Já no app / Ignoradas / Enviadas, com marcação e barra de envio
function Review({ source, rows, dec, update, cats, setToast, box, s, sendLabel }) {
  const [tab, setTab] = useState('new')
  const [edit, setEdit] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const fresh = rows.filter(r => r.status === 'new' && !dec[r.id])
  const [sel, setSel] = useState(() => new Set(fresh.filter(r => !needsChoice(source, r, {})).map(r => r.id)))
  const groups = { new: fresh, linked: rows.filter(r => r.status === 'linked'), ignored: rows.filter(r => dec[r.id]?.state === 'ignored'), sent: rows.filter(r => dec[r.id]?.state === 'sent') }
  const list = groups[tab]
  const marked = fresh.filter(r => sel.has(r.id))
  const editOf = r => dec['edit:' + r.id] || {}
  const toggle = r => setSel(p => { const n = new Set(p); n.has(r.id) ? n.delete(r.id) : n.add(r.id); return n })
  const act = (items, state) => {
    const patch = {}
    for (const r of items) patch[r.id] = { state, plan: state === 'sent' ? planFor(source, r, editOf(r)) : '' }
    update(patch); setSel(new Set()); setConfirm(null)
    setToast(state === 'sent' ? `Demonstração: ${items.length} ${items.length === 1 ? 'item seria enviado' : 'itens seriam enviados'}. Nada foi gravado.` : `${items.length} ignorado${items.length === 1 ? '' : 's'}.`)
  }
  const total = marked.reduce((a, r) => a + r.amount, 0)
  const blocked = marked.filter(r => needsChoice(source, r, editOf(r)))
  return (<>
    <div style={{ display: 'flex', gap: 6, overflowX: 'auto' }}>
      {[['new', 'Novas'], ['linked', source === 'card' ? 'Já na fatura' : 'Já no app'], ['ignored', 'Ignoradas'], ['sent', 'Enviadas']].map(([k, l]) => <button key={k} onClick={() => setTab(k)} style={chip(tab === k)}>{l} · {groups[k].length}</button>)}
    </div>
    <div style={{ ...box, padding: '4px 16px' }}>
      {!list.length && <div style={{ padding: '14px 0', fontSize: 13, color: T.muted }}>{tab === 'new' ? 'Tudo conferido por aqui.' : 'Nada aqui.'}</div>}
      {list.map((r, i) => <Row key={r.id} r={r} i={i} source={source} tab={tab} on={sel.has(r.id)} onToggle={() => toggle(r)} onOpen={() => tab === 'new' && setEdit(r)} e={editOf(r)} d={dec[r.id]} />)}
    </div>
    {tab === 'new' && fresh.length > 0 && (
      <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 255, background: T.surface, boxShadow: '0 -4px 14px rgba(0,0,0,.08)', padding: '12px 16px calc(12px + env(safe-area-inset-bottom, 0px))' }}>
        <div style={{ maxWidth: 612, margin: '0 auto', display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ flex: 1, fontSize: 12.5, color: T.muted }}>{marked.length} marcada{marked.length === 1 ? '' : 's'}{marked.length ? ' · ' + (source === 'card' ? fmt(total) : signedN(total)) : ''}</span>
          <button disabled={!marked.length} onClick={() => act(marked, 'ignored')} style={{ ...s.btnS, opacity: marked.length ? 1 : .5 }}>Ignorar</button>
          <button disabled={!marked.length} onClick={() => blocked.length ? setToast(`Escolha a categoria de ${blocked.length === 1 ? '"' + blocked[0].description + '"' : blocked.length + ' itens'} antes de enviar.`) : setConfirm(marked)}
            style={{ height: 40, borderRadius: 12, border: 'none', padding: '0 14px', background: T.brand, color: '#fff', fontWeight: 600, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit', opacity: marked.length ? 1 : .5 }}>Enviar {marked.length || ''} {sendLabel}</button>
        </div>
      </div>)}
    {edit && <EditSheet r={edit} source={source} cats={cats} e={editOf(edit)} onClose={() => setEdit(null)}
      onSave={e => { update({ ['edit:' + edit.id]: e }); setSel(p => new Set(p).add(edit.id)); setEdit(null) }}
      onIgnore={() => { act([edit], 'ignored'); setEdit(null) }} />}
    {confirm && <Confirm items={confirm} source={source} editOf={editOf} onCancel={() => setConfirm(null)} onOk={() => act(confirm, 'sent')} s={s} />}
  </>)
}

function Row({ r, i, source, tab, on, onToggle, onOpen, e, d }) {
  const sign = r.amount
  const color = source === 'card' ? (sign < 0 ? T.green : T.text) : sign < 0 ? T.red : T.green
  const cat = e.cat !== undefined ? e.cat : r.suggestCat
  let dest
  if (tab === 'linked') dest = <>✓ {source === 'card' ? 'Já está na fatura' : 'Ligado a'} "{r.app?.description}"{r.app?.transaction_date ? ` de ${dm(r.app.transaction_date)}` : ''}</>
  else if (tab === 'sent') dest = <>Enviado (demonstração): {d?.plan}</>
  else if (tab === 'ignored') dest = <>Ignorado</>
  else if (needsChoice(source, r, e)) dest = <b style={{ color: T.yellow }}>→ escolher {source === 'account' ? 'destino' : 'categoria'}</b>
  else dest = <>→ {planFor(source, r, e)}{!e.cat && !e.kind && r.suggestWhy ? <span style={{ color: T.muted }}> ({r.suggestWhy})</span> : null}</>
  const label = source === 'card' && r.installment ? `${r.description} · ${r.installment}/${r.installmentTotal}` : r.description
  return (
    <div style={{ padding: '12px 0', borderTop: i ? `1px solid ${T.border}` : 'none', opacity: tab === 'new' ? 1 : .6 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        {tab === 'new' ? <button role="checkbox" aria-checked={on} aria-label={'Marcar ' + r.description} onClick={onToggle} style={{ width: 22, height: 22, borderRadius: 7, border: `2px solid ${on ? T.brand : '#cbd5e1'}`, background: on ? T.brand : 'transparent', color: '#fff', fontSize: 13, display: 'grid', placeItems: 'center', cursor: 'pointer', padding: 0, marginTop: 2, flexShrink: 0 }}>{on ? '✓' : ''}</button> : <span style={{ width: 22, flexShrink: 0 }} />}
        <button onClick={onOpen} style={{ flex: 1, minWidth: 0, display: 'flex', gap: 10, border: 'none', background: 'none', padding: 0, textAlign: 'left', cursor: tab === 'new' ? 'pointer' : 'default', fontFamily: 'inherit', color: T.text }}>
          <span style={{ flex: 1, minWidth: 0 }}>
            <b style={{ display: 'block', fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</b>
            <span style={{ fontSize: 11.5, color: T.muted }}>{dm(r.date)}{r.via ? ' · ' + r.via : ''}{cat && tab === 'new' ? ' · ' + (cat.icon ? cat.icon + ' ' : '') + cat.name : ''}</span>
          </span>
          <b style={{ fontSize: 14, color, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{source === 'card' ? (sign < 0 ? '− ' : '') + Math.abs(sign).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : signedN(sign)}</b>
        </button>
      </div>
      <div style={{ fontSize: 11.5, color: T.muted2 || T.text, background: T.bg, borderRadius: 8, padding: '5px 8px', margin: '6px 0 0 32px', lineHeight: 1.4 }}>{dest}</div>
    </div>
  )
}

// Ajustar antes de enviar: tipo, descrição, categoria e "lembrar"
function EditSheet({ r, source, cats, e, onClose, onSave, onIgnore }) {
  const s = makeS()
  useBackClose(true, onClose)
  const defKind = source === 'card' ? 'expense' : r.suggestLink ? 'link' : r.amount > 0 ? 'income' : 'expense'
  const [kind, setKind] = useState(e.kind || defKind)
  const [desc, setDesc] = useState(e.description || r.description)
  const [catId, setCatId] = useState(String((e.cat !== undefined ? e.cat : r.suggestCat)?.id ?? ''))
  const [remember, setRemember] = useState(e.remember ?? true)
  const pool = cats.filter(c => !c.type || c.type === (kind === 'income' ? 'income' : 'expense'))
  const kinds = source === 'card' ? [] : [['expense', 'Despesa'], ['income', 'Receita'], ['transfer', 'Transferência'], ...(r.suggestLink ? [['link', 'Ligar']] : [])]
  const needCat = kind === 'expense' || kind === 'income'
  return (<>
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 280, background: 'rgba(0,0,0,.4)' }} />
    <div role="dialog" aria-label="Antes de enviar" style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 281, background: T.surface, borderRadius: '22px 22px 0 0', padding: '10px 16px calc(18px + env(safe-area-inset-bottom, 0px))', maxHeight: '88vh', overflowY: 'auto' }}>
      <div style={{ maxWidth: 612, margin: '0 auto' }}>
        <div style={{ width: 40, height: 4, borderRadius: 4, background: T.border, margin: '0 auto 12px' }} />
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><b style={{ fontSize: 17, color: T.text }}>{r.description}</b><b style={{ fontVariantNumeric: 'tabular-nums', color: r.amount < 0 && source !== 'card' ? T.red : T.text, whiteSpace: 'nowrap' }}>{signedN(source === 'card' ? -r.amount : r.amount)}</b></div>
        <div style={{ fontSize: 12, color: T.muted, marginTop: 2 }}>{dm(r.date)}{r.via ? ' · ' + r.via : ''} · descrição do banco: "{r.description}"</div>
        {kinds.length > 0 && <Field label="Enviar como"><div style={{ display: 'flex', background: T.bg, borderRadius: 12, padding: 3 }}>{kinds.map(([k, l]) => <button key={k} onClick={() => setKind(k)} style={{ flex: 1, border: 'none', borderRadius: 9, padding: '8px 0', fontSize: 13, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', background: kind === k ? T.surface : 'transparent', color: kind === k ? T.text : T.muted, boxShadow: kind === k ? '0 1px 3px rgba(0,0,0,.08)' : 'none' }}>{l}</button>)}</div></Field>}
        {kind === 'link' && r.suggestLink && <div style={{ fontSize: 13, color: T.text, background: T.brand + '12', borderRadius: 10, padding: 10, marginTop: 10 }}>Marca <b>{r.suggestLink.description}</b> (prevista {fmt(r.suggestLink.amount_actual)}, vence {dm(r.suggestLink.transaction_date)}) como paga com o valor do banco.</div>}
        {needCat && <>
          <Field label="Descrição no app"><input value={desc} onChange={ev => setDesc(ev.target.value)} style={{ ...s.input }} aria-label="Descrição no app" /></Field>
          <Field label="Categoria"><select value={catId} onChange={ev => setCatId(ev.target.value)} style={{ ...s.input }} aria-label="Categoria"><option value="">Escolha…</option>{pool.map(c => <option key={c.id} value={c.id}>{c.icon ? c.icon + ' ' : ''}{c.name}</option>)}</select></Field>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12, fontSize: 14, color: T.text }}><input type="checkbox" checked={remember} onChange={ev => setRemember(ev.target.checked)} /> Lembrar para as próximas deste estabelecimento</label>
        </>}
        <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
          <button onClick={onIgnore} style={{ ...s.btnS, flex: 1, height: 46 }}>Ignorar</button>
          <button onClick={() => onSave({ kind: source === 'card' ? undefined : kind, description: desc, cat: needCat ? (pool.find(c => String(c.id) === catId) || null) : undefined, remember })}
            disabled={needCat && !catId} style={{ flex: 2, height: 46, borderRadius: 14, border: 'none', background: T.brand, color: '#fff', fontWeight: 600, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit', opacity: needCat && !catId ? .5 : 1 }}>Salvar escolha</button>
        </div>
      </div>
    </div>
  </>)
}
const Field = ({ label, children }) => <div style={{ marginTop: 12 }}><div style={{ fontSize: 12, fontWeight: 600, color: T.muted, marginBottom: 5 }}>{label}</div>{children}</div>

function Confirm({ items, source, editOf, onCancel, onOk, s }) {
  useBackClose(true, onCancel)
  return (<>
    <div onClick={onCancel} style={{ position: 'fixed', inset: 0, zIndex: 290, background: 'rgba(0,0,0,.4)' }} />
    <div role="dialog" aria-label="Confirmar envio" style={{ position: 'fixed', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', zIndex: 291, width: 'min(92vw, 420px)', maxHeight: '80vh', overflowY: 'auto', background: T.surface, borderRadius: 18, padding: 18 }}>
      <b style={{ fontSize: 17, color: T.text }}>Enviar {items.length} para o app?</b>
      <div style={{ fontSize: 12.5, color: T.muted, margin: '4px 0 10px' }}>Isto é o que seria feito no app:</div>
      {items.map(r => <div key={r.id} style={{ fontSize: 13, color: T.text, padding: '7px 0', borderTop: `1px solid ${T.border}` }}><b>{r.description || r.asset}</b><div style={{ color: T.muted, fontSize: 12 }}>{planFor(source, r, editOf(r))}</div></div>)}
      <div style={{ fontSize: 12, fontWeight: 600, color: T.yellow, background: T.yellow + '1a', borderRadius: 10, padding: '8px 10px', marginTop: 10 }}>Demonstração: nada será gravado.</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        <button onClick={onCancel} style={{ ...s.btnS, flex: 1 }}>Voltar</button>
        <button onClick={onOk} style={{ flex: 1, height: 42, borderRadius: 12, border: 'none', background: T.brand, color: '#fff', fontWeight: 600, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}>Enviar</button>
      </div>
    </div>
  </>)
}

const n2 = v => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
function Invest({ pos, mv, inc, date, lastPos, posKey, dec, update, cats, setToast, box, s, head }) {
  const [tab, setTab] = useState('pos')
  const byClass = {}
  for (const r of pos.rows) (byClass[r.product] ||= []).push(r)
  const posSent = dec[posKey]?.state === 'sent'
  const newMv = mv.filter(r => !dec[r.id]).length, newInc = inc.filter(r => r.status === 'new' && !dec[r.id]).length
  return (<>
    {head}
    <div style={{ display: 'flex', gap: 6, overflowX: 'auto' }}>
      <button onClick={() => setTab('pos')} style={chip(tab === 'pos')}>Posição</button>
      <button onClick={() => setTab('mv')} style={chip(tab === 'mv')}>Movimentações · {newMv}</button>
      <button onClick={() => setTab('inc')} style={chip(tab === 'inc')}>Proventos · {newInc}</button>
    </div>
    {tab === 'pos' && <>
      <div style={box}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ fontSize: 13, fontWeight: 600, color: T.muted }}>Banco ({dm(date)}) × app{lastPos ? ` (${dm(lastPos.end_date)})` : ''}</span>{posSent ? <span style={{ fontSize: 11, fontWeight: 600, color: T.green, background: T.green + '1a', borderRadius: 99, padding: '2px 8px' }}>Enviada</span> : null}</div>
        <Line l="Posição no banco" v={fmt(pos.bankTotal)} /><Line l="Última no app" v={fmt(pos.appTotal)} />
        <Line l="Diferença" v={signedN(pos.diff)} c={pos.diff >= 0 ? T.green : T.red} />
        {pos.outsideTotal || pos.missingTotal || pos.newTotal ? <div style={{ marginTop: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: T.muted, textTransform: 'uppercase', letterSpacing: '.04em', marginBottom: 2 }}>De onde vem a diferença</div>
          <Line l="Variação dos ativos que batem" v={signedN(pos.priceDiff)} c={pos.priceDiff >= 0 ? T.green : T.red} />
          {pos.outsideTotal ? <Line l="Previdência (fora do Open Finance)" v={signedN(-pos.outsideTotal)} c={T.muted} /> : null}
          {pos.missingTotal ? <Line l="No app, sem par no banco" v={signedN(-pos.missingTotal)} c={T.red} /> : null}
          {pos.newTotal ? <Line l="No banco, sem par no app" v={signedN(pos.newTotal)} c={T.green} /> : null}
        </div> : null}
      </div>
      <div style={box}>
        {Object.entries(byClass).map(([k, rows], ci) => (
          <div key={k} style={{ marginTop: ci ? 12 : 0 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: T.muted, textTransform: 'uppercase', letterSpacing: '.04em' }}>{PRODUCTS[k]?.label || PRODUCTS[k] || k}</div>
            {rows.map((r, i) => (
              <div key={r.id} style={{ display: 'flex', gap: 10, padding: '10px 0', borderTop: i ? `1px solid ${T.border}` : 'none' }}>
                <div style={{ flex: 1, minWidth: 0 }}><b style={{ fontSize: 14, color: T.text }}>{r.asset}</b><div style={{ fontSize: 11.5, color: T.muted }}>{[
                  r.lots > 1 ? `${r.lots} aplicações somadas` : '',
                  r.status === 'missing' ? (r.outside ? 'Previdência não vem pelo Open Finance' : 'Não veio do banco') : r.status === 'new' ? 'Novo · não existe no app' : '',
                  r.app != null ? (r.appName ? `no app (${r.appName}): ` : 'no app: ') + n2(r.app) : '',
                  r.taxes > 0 ? 'IR/IOF previsto ' + n2(r.taxes) : ''].filter(Boolean).join(' · ')}</div></div>
                <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}><b style={{ fontSize: 13.5, color: r.status === 'missing' ? T.muted : T.text }}>{r.status === 'missing' ? '—' : n2(r.gross)}</b>
                  <div style={{ fontSize: 11.5, fontWeight: 600, color: r.status === 'missing' ? T.muted : r.diff == null ? T.muted : r.diff >= 0 ? T.green : T.red }}>{r.status === 'missing' ? (r.outside ? 'fora' : 'resgatado?') : r.diff == null ? 'novo' : signedN(r.diff)}</div></div>
              </div>))}
          </div>))}
      </div>
      <div style={{ fontSize: 12, color: T.muted, lineHeight: 1.5 }}>Enviar grava como uma nova posição, igual a importar o PDF de posição. Os nomes do banco são ligados aos ativos do app; se algum não bater, você escolhe uma vez.</div>
      <button disabled={posSent} onClick={() => { update({ [posKey]: { state: 'sent', plan: 'Posição gravada' } }); setToast('Demonstração: a posição seria gravada. Nada foi gravado.') }}
        style={{ height: 46, borderRadius: 14, border: 'none', background: T.brand, color: '#fff', fontWeight: 600, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit', opacity: posSent ? .5 : 1 }}>{posSent ? 'Posição enviada' : `Gravar posição de ${dm(date)}`}</button>
    </>}
    {tab === 'mv' && <Review key="mv" source="invest-mv" rows={mv} dec={dec} update={update} cats={cats} setToast={setToast} box={box} s={s} sendLabel="para o app" />}
    {tab === 'inc' && <Review key="inc" source="invest-inc" rows={inc.map(r => ({ ...r, description: `${r.kind === 'dividendos' ? 'Dividendos' : r.kind === 'jcp' ? 'JCP' : 'Rendimento'} · ${r.asset}` }))} dec={dec} update={update} cats={cats} setToast={setToast} box={box} s={s} sendLabel="para Proventos" />}
  </>)
}
