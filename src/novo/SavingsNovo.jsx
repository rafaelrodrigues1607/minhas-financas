import React, { useEffect, useState } from 'react'
import { usePageBlocks, BlocksEditor } from './PageBlocks.jsx'
import { catEmoji } from '../lib/catEmoji.js'
import { T } from '../lib/theme.js'
import { fmt, MONTH_NAMES } from '../lib/format.js'
import MonthPicker from './MonthPickerNovo.jsx'
import { ui } from './estilosNovo.jsx'
import { loadSavings } from '../lib/savings.js'
import { simulate } from '../lib/savingsCore.js'

// Relatórios → Onde economizar: assinaturas, categorias acima da sua média e gastos formiga, com simulador
const SAVE_BLOCKS = [{ id: 'assinaturas', label: 'Assinaturas e contas que se repetem' }, { id: 'categorias', label: 'Categorias acima da sua média' }, { id: 'formiga', label: 'Gastos formiga' }]
export default function SavingsNovo({ user }) {
  const blocks = usePageBlocks('economizar', SAVE_BLOCKS)
  const { s, box, title } = ui()
  const now = new Date()
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() + 1 })
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const storeKey = `savings-picks-${user.id}`
  // o que você marcou no simulador (fica neste aparelho): { chave: economia por mês }
  const [picks, setPicks] = useState(() => { try { return JSON.parse(localStorage.getItem(storeKey) || '{}') } catch { return {} } })
  const [goalId, setGoalId] = useState(null)
  useEffect(() => { try { localStorage.setItem(storeKey, JSON.stringify(picks)) } catch {} }, [picks, storeKey])
  useEffect(() => {
    let alive = true
    setData(null); setErr('')
    loadSavings(user.id, ym.y, ym.m).then(d => alive && setData(d)).catch(e => alive && setErr(e.message))
    return () => { alive = false }
  }, [user.id, ym.y, ym.m])

  const toggle = (key, value) => setPicks(p => { const n = { ...p }; if (n[key] != null) delete n[key]; else n[key] = value; return n })
  const goal = data?.goals?.find(g => String(g.id) === String(goalId)) || data?.goals?.[0] || null
  const sim = simulate(picks, goal)
  // formiga dentro de uma categoria também marcada (ex.: iFood dentro de Delivery): a economia se sobrepõe
  const overlap = data ? data.ants.filter(a => picks[`ant-${a.key}`] != null && a.catId && picks[`cat-${a.catId}`] != null)
    .map(a => ({ ant: a.name, cat: data.categories.find(c => c.id === a.catId)?.name || 'a categoria' })) : []
  const mName = k => { const [yy, mm] = k.split('-'); return `${MONTH_NAMES[+mm - 1].slice(0, 3).toLowerCase()}/${yy.slice(2)}` }
  const isCurrent = ym.y === now.getFullYear() && ym.m === now.getMonth() + 1

  const Check = ({ on }) => (
    <span aria-hidden="true" style={{ width: 22, height: 22, borderRadius: 7, border: `2px solid ${on ? T.brand : T.border}`, background: on ? T.brand : 'transparent', color: '#fff', display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 700, flexShrink: 0 }}>{on ? '✓' : ''}</span>
  )
  const Row = ({ k, value, main, sub, right, rightSub, action }) => {
    const on = picks[k] != null
    return (
      <button role="checkbox" aria-checked={on} onClick={() => toggle(k, value)} style={{ width: '100%', display: 'flex', gap: 12, alignItems: 'center', padding: '11px 16px', background: on ? T.brand + '0d' : 'none', border: 'none', borderTop: `1px solid ${T.border}`, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
        <Check on={on} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 14, fontWeight: 500, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{main}</span>
          <span style={{ display: 'block', fontSize: 12, color: T.muted, marginTop: 2, lineHeight: 1.4 }}>{sub}</span>
          {on && <span style={{ display: 'block', fontSize: 11.5, color: T.brand, fontWeight: 600, marginTop: 3 }}>{action}: economiza {fmt(value)}/mês</span>}
        </span>
        <span style={{ textAlign: 'right', flexShrink: 0 }}>
          <span style={{ ...s.mono, display: 'block', fontSize: 14, fontWeight: 600, color: T.text }}>{right}</span>
          {rightSub && <span style={{ display: 'block', fontSize: 11.5, color: T.muted, marginTop: 2 }}>{rightSub}</span>}
        </span>
      </button>
    )
  }
  const Block = ({ icon, head, hint, children, empty }) => (
    <div style={{ ...box(), overflow: 'hidden' }}>
      <div style={{ padding: '14px 16px 10px' }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: T.text }}><span aria-hidden="true">{icon}</span> {head}</div>
        <div style={{ fontSize: 12.5, color: T.muted, marginTop: 3, lineHeight: 1.45 }}>{hint}</div>
      </div>
      {children}
      {empty && <div style={{ padding: '14px 16px', borderTop: `1px solid ${T.border}`, fontSize: 13, color: T.muted }}>{empty}</div>}
    </div>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 680 }}>
      <MonthPicker year={ym.y} month={ym.m} onChange={(y, m) => setYm({ y, m })} />

      {/* simulador: o total do que você marcou */}
      <div style={{ ...box(20), padding: 18, position: 'sticky', top: 8, zIndex: 2 }}>
        <div style={{ fontSize: 13, color: T.muted, fontWeight: 500 }}>Se você fizer o que marcou</div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', margin: '4px 0 2px' }}>
          <span style={{ ...s.mono, fontSize: 28, fontWeight: 700, letterSpacing: '-0.03em', color: sim.monthly > 0 ? T.green : T.text }}>{fmt(sim.monthly)}<span style={{ fontSize: 14, color: T.muted, fontWeight: 600 }}>/mês</span></span>
          <span style={{ ...s.mono, fontSize: 15, fontWeight: 600, color: T.muted }}>{fmt(sim.yearly)}/ano</span>
        </div>
        {sim.monthly === 0
          ? <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45 }}>Toque nos itens abaixo para simular o que cortar ou reduzir.</div>
          : goal && sim.goalMonths && (
            <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45 }}>
              Guardando essa diferença, a meta{' '}
              {data.goals.length > 1
                ? <select value={goal.id} onChange={e => setGoalId(e.target.value)} aria-label="Meta" style={{ border: 'none', background: T.bg, borderRadius: 8, padding: '2px 6px', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 600, color: T.text }}>{data.goals.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}</select>
                : <b style={{ color: T.text }}>{goal.title}</b>}
              {' '}(faltam {fmt(sim.remaining)}) seria alcançada em <b style={{ color: T.green }}>{sim.goalMonths} {sim.goalMonths === 1 ? 'mês' : 'meses'}</b> só com ela.
            </div>
          )}
        {overlap.length > 0 && <div style={{ fontSize: 12, color: T.warn || '#b45309', marginTop: 6, lineHeight: 1.4 }}>⚠️ {overlap.map(o => `${o.ant} já está dentro de ${o.cat}`).join('; ')}: marcar os dois conta a mesma economia duas vezes.</div>}
        {sim.monthly > 0 && <button onClick={() => setPicks({})} style={{ marginTop: 8, background: 'none', border: 'none', padding: 0, color: T.muted, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'underline' }}>Limpar simulação</button>}
      </div>

      {err && <div style={{ ...box(), padding: 16, color: T.red, fontSize: 13 }}>{err}</div>}
      {!data && !err && <div style={{ ...box(), padding: 28, textAlign: 'center', color: T.muted, fontSize: 13 }}>Analisando seus gastos…</div>}

      {data && <>
        {blocks.render({
          assinaturas: (
        <Block icon="🔁" head="Assinaturas e contas que se repetem"
          hint={<>O que cobra todo mês, no cartão e em Transações. Olhe o <b style={{ color: T.text }}>valor por ano</b>: é ele que mostra o tamanho real.</>}
          empty={!data.subscriptions.length && 'Nenhuma assinatura encontrada nas faturas importadas.'}>
          {data.subscriptions.length > 0 && (
            <div style={{ padding: '0 16px 10px', fontSize: 12.5, color: T.muted }}>Total: <b style={{ ...s.mono, color: T.text }}>{fmt(data.subscriptions.reduce((a, x) => a + x.monthly, 0))}/mês</b> · {fmt(data.subscriptions.reduce((a, x) => a + x.monthly, 0) * 12)}/ano</div>
          )}
          {data.subscriptions.map(x => <Row key={x.key} k={x.key} value={x.monthly} main={x.name} sub={x.source} right={`${fmt(x.monthly)}/mês`} rightSub={`${fmt(x.monthly * 12)}/ano`} action="Cancelando" />)}
        </Block>
          ),
          categorias: (
        <Block icon="📈" head="Categorias acima da sua média"
          hint={<>{MONTH_NAMES[ym.m - 1]}{isCurrent ? ' (até hoje)' : ''} comparado com a sua média de {mName(data.history[0])} a {mName(data.history[data.history.length - 1])}. Marque para simular voltar à média.</>}
          empty={!data.hasHistory ? 'Ainda não há meses anteriores suficientes para comparar.' : !data.categories.length && `Nenhuma categoria passou da sua média em ${MONTH_NAMES[ym.m - 1].toLowerCase()}. 👏`}>
          {data.categories.map(c => (
            <Row key={c.id} k={`cat-${c.id}`} value={c.diff} main={<><span aria-hidden="true">{catEmoji(c)}</span> {c.name}</>}
              sub={<>{fmt(c.amount)} este mês · média {fmt(c.avg)}</>}
              right={<span style={{ color: T.red }}>+{c.pct}%</span>} rightSub={`+${fmt(c.diff)}`} action="Voltando à média" />
          ))}
        </Block>
          ),
          formiga: (
        <Block icon="🐜" head="Gastos formiga"
          hint={<>Compras de até R$ 80 que se repetem no mesmo lugar, de {mName(data.antKeys[0])} a {mName(data.antKeys[data.antKeys.length - 1])}. Sozinhas parecem pouco; juntas, não. Marque para simular <b style={{ color: T.text }}>cortar pela metade</b>.</>}
          empty={!data.ants.length && 'Nenhum gasto pequeno e repetido encontrado.'}>
          {data.ants.slice(0, 12).map(a => (
            <Row key={a.key} k={`ant-${a.key}`} value={Math.round(a.monthly / 2 * 100) / 100} main={a.name}
              sub={`${a.count} compras · em média ${fmt(a.avgTicket)} cada`} right={fmt(a.total)} rightSub={`≈ ${fmt(a.monthly)}/mês`} action="Pela metade" />
          ))}
        </Block>
          ),
        })}

        <div style={{ fontSize: 11.5, color: T.muted, lineHeight: 1.45, padding: '0 4px' }}>
          A análise usa as faturas importadas (cada compra na sua categoria) e os lançamentos de Transações. O que você marca fica guardado neste aparelho e não muda nenhum lançamento.
        </div>
        <BlocksEditor layout={blocks} />
      </>}
    </div>
  )
}
