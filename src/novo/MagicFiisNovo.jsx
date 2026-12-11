import React, { useState } from 'react'
import { T, makeS } from '../lib/theme.js'
import { fmt, MONTHS } from '../lib/format.js'
import { useBackClose } from '../lib/backstack.js'
import { magicNumbers, monthsToMagic } from '../lib/magicNumber.js'

// Bloco "Número mágico dos FIIs" (Patrimônio › Investimentos) e o detalhe de cada fundo
const RV = '#f59e0b'
const n2 = v => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const dm = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const plusMonths = n => { const d = new Date(); d.setMonth(d.getMonth() + n); return `${MONTHS[d.getMonth()].toLowerCase()}/${d.getFullYear()}` }
const spanTxt = n => n < 12 ? `${n} ${n === 1 ? 'mês' : 'meses'}` : (() => { const y = Math.floor(n / 12), m = n % 12; return `${y} ${y === 1 ? 'ano' : 'anos'}${m ? ` e ${m} ${m === 1 ? 'mês' : 'meses'}` : ''}` })()

export const magicBar = (p, ok, h = 8) => (
  <div style={{ height: h, borderRadius: 999, background: T.bg === '#f6f7f9' ? '#e5e7eb' : T.bg, overflow: 'hidden', margin: '6px 0 3px' }}>
    <div style={{ width: `${Math.max(2, p * 100)}%`, height: '100%', borderRadius: 999, background: ok ? T.green : `linear-gradient(90deg, #b45309, ${RV})` }} />
  </div>
)
// Cabeçalho do número mágico dentro de Carteira › Renda Variável
export function MagicSummary({ list, basis, onBasis }) {
  if (!list.length) return null
  const done = list.filter(f => f.reached).length
  const rest = list.filter(f => !f.reached), total = rest.reduce((a, f) => a + f.cost, 0)
  const seg = (k, l) => <button key={k} role="radio" aria-checked={basis === k} onClick={() => onBasis(k)} style={{ flex: 1, border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: 7, borderRadius: 9, fontSize: 12.5, fontWeight: 600, background: basis === k ? RV : T.surface, color: basis === k ? '#111' : T.muted2 || T.muted }}>{l}</button>
  return (
    <div style={{ padding: '12px 16px 12px 66px', borderTop: `1px solid ${T.border}` }}>
      <div style={{ fontSize: 13.5, fontWeight: 700, color: T.text }}>🎯 Número mágico dos FIIs</div>
      <div style={{ fontSize: 12, color: T.muted, lineHeight: 1.45, marginTop: 2 }}>
        Cotas para o rendimento do mês comprar uma cota nova. {done ? `${done} de ${list.length} já se ${done === 1 ? 'paga' : 'pagam'}` : 'Nenhum se paga ainda'}{rest.length ? <> · faltam <b style={{ color: T.text }}>{fmt(total)}</b></> : ''}. Toque num fundo para ver a conta e simular.
      </div>
      <div role="radiogroup" aria-label="Rendimento usado no número mágico" style={{ display: 'flex', gap: 6, marginTop: 8 }}>{seg('last', 'Último mês')}{seg('avg', 'Média 6 meses')}</div>
    </div>
  )
}

export default function MagicFiisNovo({ positions = [], income = [], box, head }) {
  const s = makeS()
  const [basis, setBasis] = useState(() => { try { return localStorage.getItem('magic-basis') || 'last' } catch { return 'last' } })
  const [sel, setSel] = useState(null)
  const list = magicNumbers(positions, income, { basis })
  if (!list.length) return null
  const pick = b => { setBasis(b); try { localStorage.setItem('magic-basis', b) } catch {} }
  const done = list.filter(f => f.reached).length
  const rest = list.filter(f => !f.reached)
  const total = rest.reduce((a, f) => a + f.cost, 0)
  const bar = (p, ok, h = 8) => (
    <div style={{ height: h, borderRadius: 999, background: T.bg, overflow: 'hidden', margin: '7px 0 4px' }}>
      <div style={{ width: `${Math.max(2, p * 100)}%`, height: '100%', borderRadius: 999, background: ok ? T.green : `linear-gradient(90deg, #b45309, ${RV})` }} />
    </div>
  )
  const segBtn = (k, l) => <button key={k} role="radio" aria-checked={basis === k} onClick={() => pick(k)} style={{ flex: 1, border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: 8, borderRadius: 10, fontSize: 13, fontWeight: 600, background: basis === k ? RV : T.bg, color: basis === k ? '#111' : T.muted2 || T.muted }}>{l}</button>
  const cur = sel && list.find(f => f.ticker === sel)

  return (
    <div style={{ ...box(), padding: 16 }}>
      <div style={head}>Número mágico dos FIIs</div>
      <div style={{ fontSize: 18, fontWeight: 700, color: T.text, margin: '4px 0 2px' }}>
        {done === list.length ? `Todos os ${list.length} fundos já se pagam 🎯` : done ? `${done} de ${list.length} ${list.length === 1 ? 'fundo já se paga' : 'fundos já se pagam'} 🎯` : `Nenhum fundo se paga ainda`}
      </div>
      <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45 }}>Quando o rendimento do mês compra uma cota nova.{rest.length ? <> Faltam <b style={{ color: T.text }}>{fmt(total)}</b> para {rest.length === 1 ? 'o outro' : `os outros ${rest.length}`}.</> : ''}</div>
      <div role="radiogroup" aria-label="Rendimento usado no cálculo" style={{ display: 'flex', gap: 6, margin: '10px 0 2px' }}>{segBtn('last', 'Último mês')}{segBtn('avg', 'Média 6 meses')}</div>
      {list.map(f => (
        <button key={f.ticker} onClick={() => setSel(f.ticker)} aria-label={`Detalhes do número mágico de ${f.ticker}`} style={{ all: 'unset', cursor: 'pointer', display: 'block', width: '100%', padding: '11px 0', borderTop: `1px solid ${T.border}`, boxSizing: 'border-box' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span style={{ flex: 1, fontWeight: 700, fontSize: 14.5, color: T.text }}>{f.ticker}</span>
            {f.reached && <span style={{ fontSize: 11, fontWeight: 700, borderRadius: 999, padding: '1px 8px', background: T.green + '22', color: T.green }}>🎯 mágico</span>}
            <span style={{ ...s.mono, fontSize: 13, color: T.text }}>{f.qty}/{f.magic}</span>
          </div>
          {bar(f.progress, f.reached)}
          <div style={{ fontSize: 11.5, color: T.muted }}>{f.reached ? `rende ${fmt(f.monthly)}/mês · uma cota custa ${fmt(f.price)}` : `faltam ${f.missing} ${f.missing === 1 ? 'cota' : 'cotas'} · ${fmt(f.cost)}`}</div>
        </button>
      ))}
      <div style={{ fontSize: 11.5, color: T.muted, marginTop: 6, lineHeight: 1.45 }}>Cotação do último extrato de posição e rendimento por cota dos proventos importados. Toque num fundo para ver a conta e simular.</div>
      {cur && <MagicSheet f={cur} basis={basis} onClose={() => setSel(null)} bar={bar} />}
    </div>
  )
}

export function MagicSheet({ f, basis, onClose, bar = magicBar }) {
  const s = makeS()
  useBackClose(true, onClose)
  const [amt, setAmt] = useState(1000)
  const [custom, setCustom] = useState('')
  const val = custom !== '' ? Number(String(custom).replace(/\./g, '').replace(',', '.')) || 0 : amt
  const mR = monthsToMagic(f, val, true), mN = monthsToMagic(f, val, false)
  const row = (l, v, top) => <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12.5, color: T.muted, padding: '3px 0', ...(top ? { borderTop: `1px solid ${T.border}`, marginTop: 4, paddingTop: 6 } : {}) }}><span>{l}</span><b style={{ ...s.mono, color: T.text, fontWeight: 600, textAlign: 'right' }}>{v}</b></div>
  const chip = (v, l) => <button key={l} onClick={() => { setAmt(v); setCustom('') }} style={{ flex: 1, border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: 8, borderRadius: 10, fontSize: 13, fontWeight: 600, background: custom === '' && amt === v ? RV : T.bg, color: custom === '' && amt === v ? '#111' : T.muted2 || T.muted }}>{l}</button>
  const res = (label, m, hi) => (
    <div style={{ flex: 1, background: T.bg, borderRadius: 12, padding: '9px 10px' }}>
      <div style={{ fontSize: 11.5, color: T.muted }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 700, color: hi ? T.green : T.text, marginTop: 2 }}>{f.reached ? 'já chegou' : m == null ? 'mais de 50 anos' : spanTxt(m)}</div>
      {!f.reached && m != null && <div style={{ fontSize: 11.5, color: T.muted }}>{plusMonths(m)}</div>}
    </div>
  )
  return (<>
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.45)', zIndex: 300 }} />
    <div role="dialog" aria-label={`Número mágico de ${f.ticker}`} style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 301, background: T.surface, borderRadius: '22px 22px 0 0', padding: '10px 18px calc(18px + env(safe-area-inset-bottom))', maxHeight: '92vh', overflowY: 'auto', maxWidth: 560, margin: '0 auto' }}>
      <div style={{ width: 40, height: 4, borderRadius: 9, background: T.border, margin: '0 auto 12px' }} />
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <div style={{ fontSize: 20, fontWeight: 800, color: T.text }}>{f.ticker}</div>
        <div style={{ fontSize: 12.5, color: T.muted }}>Fundo imobiliário</div>
        {f.reached && <span style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 700, borderRadius: 999, padding: '1px 8px', background: T.green + '22', color: T.green }}>🎯 mágico</span>}
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 8 }}>
        <span style={{ ...s.mono, fontSize: 30, fontWeight: 700, color: f.reached ? T.green : RV }}>{f.qty}</span>
        <span style={{ fontSize: 12.5, color: T.muted }}>de</span>
        <span style={{ ...s.mono, fontSize: 22, fontWeight: 700, color: T.text }}>{f.magic} cotas</span>
      </div>
      {bar(f.progress, f.reached, 10)}
      <div style={{ background: T.bg, borderRadius: 12, padding: '10px 12px', margin: '10px 0' }}>
        {row(`Cotação (extrato de ${dm(f.date)})`, `R$ ${n2(f.price)}`)}
        {row(basis === 'avg' ? `Rendimento por cota (média de ${f.payments} ${f.payments === 1 ? 'mês' : 'meses'})` : `Rendimento por cota (${dm(f.lastPay.date)})`, `R$ ${f.perCota.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`)}
        {row(`${n2(f.price)} ÷ ${f.perCota.toLocaleString('pt-BR', { maximumFractionDigits: 4 })} = ${n2(f.price / f.perCota)} →`, `${f.magic} cotas`, true)}
        {row('Hoje rende por mês', `${fmt(f.monthly)} · ${Math.round(f.shareOfCota * 100)}% de uma cota`)}
        {!f.reached && row('Faltam', `${f.missing} ${f.missing === 1 ? 'cota' : 'cotas'} · ${fmt(f.cost)}`)}
      </div>
      {!f.reached && (<>
        <div style={{ fontSize: 13, color: T.muted, fontWeight: 500, marginTop: 6 }}>Simular aporte mensal neste fundo</div>
        <div style={{ display: 'flex', gap: 6, margin: '8px 0' }}>
          {chip(300, 'R$ 300')}{chip(500, 'R$ 500')}{chip(1000, 'R$ 1.000')}
          <input inputMode="decimal" placeholder="Outro" aria-label="Outro valor mensal" value={custom} onChange={e => setCustom(e.target.value.replace(/[^\d.,]/g, ''))}
            style={{ flex: 1, minWidth: 0, border: `1.5px solid ${custom !== '' ? RV : 'transparent'}`, borderRadius: 10, background: T.bg, color: T.text, fontSize: 13, fontWeight: 600, textAlign: 'center', fontFamily: 'inherit', outline: 'none' }} />
        </div>
        <div style={{ display: 'flex', gap: 8 }}>{res('reinvestindo os rendimentos', mR, true)}{res('sem reinvestir', mN)}</div>
      </>)}
      <div style={{ fontSize: 11.5, color: T.muted, marginTop: 10, lineHeight: 1.45 }}>
        O número muda quando a cotação ou o rendimento mudam: cota mais barata ou rendimento maior deixam a meta mais perto. {basis === 'avg' ? `Pelo último mês: ${f.magicLast} cotas.` : `Pela média de 6 meses: ${f.magicAvg} cotas.`}
      </div>
      <button onClick={onClose} style={{ width: '100%', marginTop: 14, height: 44, borderRadius: 12, border: 'none', background: T.bg, color: T.text, fontWeight: 600, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}>Fechar</button>
    </div>
  </>)
}
