import React, { useMemo, useState } from 'react'
import { T, makeS } from '../lib/theme.js'
import { fmt, MONTHS } from '../lib/format.js'
import { PRODUCTS } from '../lib/invest.js'
import MonthPicker from './MonthPickerNovo.jsx'
import { snapshotsOf, withNet, groupSplit, patrimonyPoints, patrimonyAt, nextMilestone, crossedIn, monthSeries, averages, forecast, addMonths, ymOf, MILESTONES } from '../lib/investMonthly.js'

// Aba "Por mês" de Rendimentos: seletor de mês, rendimento por grupo, próximo marco e aportes x rendimento
const SHOW_PRODUCTS = Object.keys(PRODUCTS)
const MONTHS_FULL = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const mName = ym => MONTHS_FULL[+ym.slice(5, 7) - 1]
const mShort = ym => `${MONTHS[+ym.slice(5, 7) - 1].toLowerCase()}/${ym.slice(0, 4)}`
const dm = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v))
const pct = v => `${(v * 100).toFixed(1).replace('.', ',').replace('-', '−')}%`
const short = v => v >= 1000000 ? `${(v / 1000000).toLocaleString('pt-BR')} mi` : `${v / 1000} mil`
const bigLabel = v => v >= 1000000 ? `R$ ${(v / 1000000).toLocaleString('pt-BR')} ${v === 1000000 ? 'milhão' : 'milhões'}` : `R$ ${(v / 1000).toLocaleString('pt-BR')} mil`
const spanTxt = n => n < 12 ? `${n} ${n === 1 ? 'mês' : 'meses'}` : (() => { const y = Math.floor(n / 12), m = n % 12; return `${y} ${y === 1 ? 'ano' : 'anos'}${m ? ` e ${m} ${m === 1 ? 'mês' : 'meses'}` : ''}` })()

export default function RendMesNovo({ net = false, allPositions = [], movements = [], statements = [], income = [] }) {
  const s = makeS()
  const box = { background: T.surface, borderRadius: 18, boxShadow: s.shadow, padding: 14 }
  const party = { ...box, background: `linear-gradient(135deg, ${T.brand}33, ${T.green}1a)`, border: `1.5px solid ${T.green}` }
  const gainColor = v => v > 0 ? T.green : v < 0 ? T.red : T.muted
  const lbl = { fontSize: 13, color: T.muted, fontWeight: 500 }

  const snaps = useMemo(() => snapshotsOf(allPositions), [allPositions])
  const points = useMemo(() => patrimonyPoints(snaps, statements, movements), [snaps, statements, movements])
  // líquido: os rendimentos pela base usam os retratos com o valor líquido; patrimônio e marcos ficam no bruto
  const netSnaps = useMemo(() => snapshotsOf(withNet(allPositions)), [allPositions])
  const ySnaps = net ? netSnaps : snaps
  const series = useMemo(() => monthSeries(statements, movements, snaps, income, ySnaps), [statements, movements, snaps, income, ySnaps])
  const lastYm = points.length ? ymOf(points[points.length - 1].date) : new Date().toISOString().slice(0, 7)
  const [ym, setYm] = useState(lastYm)
  const [openG, setOpenG] = useState(null)

  const split = groupSplit(ym, ySnaps, movements, income, { partial: true })
  const monthSnap = [...snaps].reverse().find(x => ymOf(x.date) <= ym)
  const yld = series.yieldOf(ym)
  const inc = series.incomeOf(ym)
  const stm = series.statementOf(ym)
  const src = series.sourceOf(ym)
  const lastDayOf = k => new Date(+k.slice(0, 4), +k.slice(5, 7), 0).getDate()
  const upTo = src === 'base' ? split.end : src === 'extrato' ? stm.end : null
  const pat = patrimonyAt(ym, points)
  const avg = averages(ym, series)
  const avgYearAgo = averages(addMonths(ym, -12), series)
  const crossed = crossedIn(ym, points)
  const fc = pat ? forecast(pat.value, avg, ym) : null
  const target = pat ? nextMilestone(pat.value) : MILESTONES[0]
  const prevMs = pat ? [0, ...MILESTONES].filter(m => m <= pat.value).pop() : 0
  const firstYm = points.length ? ymOf(points[0].date) : null
  const magic = yld != null && avg && avgPrevAporte(ym) > 0 && yld >= avgPrevAporte(ym)
  function avgPrevAporte(k) { const a = averages(addMonths(k, -1), series); return a?.aporte || 0 }
  const startBal = split ? split.groups.reduce((a, g) => a + g.start, 0) : null

  // gráfico: 6 meses até o escolhido
  const axis = Array.from({ length: 6 }, (_, i) => addMonths(ym, i - 5))
  const bars = axis.map(k => ({ k, ap: series.aporteOf(k), y: series.yieldOf(k) }))
  const maxBar = Math.max(1, ...bars.map(b => Math.max(b.ap > 0 ? b.ap : 0, Math.abs(b.y || 0))))
  const cov = avg?.coverage

  const msTrack = (reachedAll) => (
    <div style={{ display: 'flex', marginTop: 12 }}>
      {MILESTONES.map((m, i) => {
        const ok = pat && pat.value >= m, next = !ok && m === target
        return (
          <div key={m} style={{ flex: 1, textAlign: 'center', fontSize: 11, color: T.muted }}>
            <div style={{ width: 26, height: 26, borderRadius: '50%', margin: '0 auto 4px', display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 700, border: `2px solid ${ok ? T.green : next ? T.brand : T.border}`, background: ok ? T.green : 'transparent', color: ok ? '#06281d' : next ? T.brand : T.muted }}>{ok ? '✓' : i + 1}</div>
            {short(m)}
          </div>
        )
      })}
    </div>
  )
  const progress = (v, color) => (
    <div style={{ height: 12, borderRadius: 999, background: T.surface2 || T.bg, overflow: 'hidden', margin: '12px 0 6px' }}>
      <div style={{ width: `${Math.max(2, Math.min(100, v * 100))}%`, height: '100%', borderRadius: 999, background: color || `linear-gradient(90deg, #0f766e, ${T.brand})` }} />
    </div>
  )

  return (<>
    <MonthPicker year={+ym.slice(0, 4)} month={+ym.slice(5, 7)} onChange={(y, m) => { setYm(`${y}-${String(m).padStart(2, '0')}`); setOpenG(null) }} />

    {/* Rendimento do mês, por grupo */}
    <div style={box}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={lbl}>Rendimento em {mName(ym)}{upTo && +upTo.slice(8, 10) < lastDayOf(ym) ? ` (até ${dm(upTo)})` : ''}</div>
        {src === 'extrato' && <span style={{ fontSize: 11, fontWeight: 700, borderRadius: 999, padding: '1px 8px', background: T.yellow + '22', color: T.yellow }}>{net ? 'estimado pelo extrato · bruto' : 'estimado pelo extrato'}</span>}
      </div>
      {yld != null ? (<>
        <div style={{ ...s.mono, fontSize: 28, fontWeight: 700, color: gainColor(yld), letterSpacing: '-0.03em', margin: '2px 0' }}>{signed(yld)}</div>
        <div style={{ fontSize: 12.5, color: T.muted }}>
          {src === 'base' && startBal ? `${pct(yld / startBal)} sobre ${fmt(startBal)} do começo do mês` : stm?.initial ? `${pct(yld / stm.initial)} sobre ${fmt(stm.initial)} do começo do mês` : ''}{inc ? ` · inclui ${fmt(inc)} de proventos` : ''}
        </div>
        {src === 'base' && (() => {
          const end = split.groups.reduce((a, g) => a + g.end, 0), fl = split.groups.reduce((a, g) => a + g.flows, 0)
          const row = (l, v, strong) => <div style={{ display: 'flex', justifyContent: 'space-between', ...(strong ? { borderTop: `1px solid ${T.border}`, marginTop: 3, paddingTop: 3, color: T.text, fontWeight: 600 } : {}) }}><span>{l}</span>{v}</div>
          return (
            <div style={{ marginTop: 8, background: T.bg, borderRadius: 12, padding: '8px 10px', fontSize: 12, color: T.muted, lineHeight: 1.6 }}>
              {row(`Carteira em ${dm(split.start)} (posição${net ? ', líquido' : ''})`, <span style={s.mono}>{fmt(startBal)}</span>)}
              {row(`Carteira em ${dm(split.end)} (posição${net ? ', líquido' : ''})`, <span style={s.mono}>{fmt(end)}</span>)}
              {row('− aplicações + resgates (todas as movimentações)', <span style={s.mono}>{signed(-fl)}</span>)}
              {inc > 0 && row('+ proventos na conta corrente', <span style={s.mono}>+{fmt(inc)}</span>)}
              {row('= rendimento', <span style={{ ...s.mono, color: gainColor(yld) }}>{signed(yld)}</span>, true)}
            </div>
          )
        })()}
        {src === 'extrato' && stm.parts === 1 && (
          <div style={{ marginTop: 8, background: T.bg, borderRadius: 12, padding: '8px 10px', fontSize: 12, color: T.muted, lineHeight: 1.6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Patrimônio em {dm(stm.start)} (extrato)</span><span style={s.mono}>{fmt(stm.initial)}</span></div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Patrimônio em {dm(stm.end)} (extrato)</span><span style={s.mono}>{fmt(stm.final)}</span></div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>− aplicações + resgates no período</span><span style={s.mono}>{signed(-stm.flows)}</span></div>
            {inc > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>+ proventos na conta corrente</span><span style={s.mono}>+{fmt(inc)}</span></div>}
            <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: `1px solid ${T.border}`, marginTop: 3, paddingTop: 3, color: T.text, fontWeight: 600 }}><span>= rendimento</span><span style={{ ...s.mono, color: gainColor(yld) }}>{signed(yld)}</span></div>
          </div>
        )}
      </>) : <div style={{ fontSize: 13, color: T.muted, marginTop: 4 }}>Sem extrato de movimentações deste mês.</div>}
      {split ? (
        <div style={{ marginTop: 10 }}>
          {split.groups.map(g => {
            const share = split.groups.some(x => x.ret) ? Math.abs(g.ret) / Math.max(1, split.groups.reduce((a, x) => a + Math.abs(x.ret), 0)) : 0
            const color = PRODUCTS[g.product]?.color || T.muted
            const isOpen = openG === g.product
            return (
              <div key={g.product} style={{ borderTop: `1px solid ${T.border}`, padding: '10px 0' }}>
                <button onClick={() => setOpenG(isOpen ? null : g.product)} aria-expanded={isOpen} aria-label={`Ativos de ${PRODUCTS[g.product]?.label}`} style={{ all: 'unset', cursor: 'pointer', display: 'block', width: '100%' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ width: 10, height: 10, borderRadius: '50%', background: color, flexShrink: 0 }} />
                    <span style={{ flex: 1, fontSize: 14, fontWeight: 600, color: T.text }}>{PRODUCTS[g.product]?.label}</span>
                    <span style={{ ...s.mono, fontSize: 14, fontWeight: 700, color: gainColor(g.ret) }}>{signed(g.ret)}</span>
                    <span style={{ color: T.muted, fontSize: 12, transform: isOpen ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>›</span>
                  </div>
                  <div style={{ height: 6, borderRadius: 999, background: T.surface2 || T.bg, margin: '7px 0 3px 18px', overflow: 'hidden' }}><div style={{ width: `${share * 100}%`, height: '100%', background: color, borderRadius: 999 }} /></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, color: T.muted, paddingLeft: 18 }}>
                    <span>{g.product === 'renda_variavel' && g.income ? <>preço <span style={{ color: gainColor(g.price) }}>{signed(g.price)}</span> · proventos <span style={{ color: T.green }}>+{fmt(g.income)}</span></> : `${Math.round(share * 100)}% do rendimento`}</span>
                    {g.pct != null && <span>{g.pct >= 0 ? '+' : ''}{pct(g.pct)} {split.partial ? 'no período' : 'no mês'}</span>}
                  </div>
                </button>
                {isOpen && (
                  <div style={{ margin: '8px 0 0 18px', background: T.bg, borderRadius: 12, padding: '4px 10px' }}>
                    {g.items.map((it, i) => (
                      <div key={it.name} style={{ display: 'flex', gap: 8, padding: '7px 0', borderTop: i ? `1px solid ${T.border}` : 'none', fontSize: 12.5 }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ color: it.loose ? T.muted : T.text, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.name}</div>
                          {!it.loose && <div style={{ color: T.muted, fontSize: 11.5 }}>{fmt(it.start)} → {fmt(it.end)}{it.flows ? ` · ${it.flows > 0 ? 'aplicou' : 'resgatou'} ${fmt(Math.abs(it.flows))}` : ''}</div>}
                        </div>
                        <span style={{ ...s.mono, fontWeight: 600, color: gainColor(it.ret), flexShrink: 0 }}>{signed(it.ret)}</span>
                      </div>
                    ))}
                    {g.product === 'renda_variavel' && g.income > 0 && <div style={{ fontSize: 11.5, color: T.muted, padding: '6px 0', borderTop: `1px solid ${T.border}` }}>+ {fmt(g.income)} de proventos recebidos na conta corrente</div>}
                  </div>
                )}
              </div>
            )
          })}
          <div style={{ fontSize: 11.5, color: T.muted, marginTop: 4, lineHeight: 1.45 }}>
            {split.partial
              ? <>Por grupo: <b style={{ color: T.text, fontWeight: 600 }}>só de {dm(split.start)} a {dm(split.end)}</b> (entre os dois extratos de posição de {mName(ym)}), pela base toda — os grupos somam {signed(split.total)} nesse trecho. Para o mês inteiro, importe o extrato de posição do fim de {mName(addMonths(ym, -1))}.</>
              : <>Calculado pela base toda: posições de {dm(split.start)} e {dm(split.end)} e todas as movimentações entre elas.</>} O Time Deposit (US$) fica de fora. Toque num grupo para ver os ativos.
          </div>
        </div>
      ) : yld != null || pat?.exact ? (
        <div style={{ fontSize: 12, color: T.muted, marginTop: 10, lineHeight: 1.45, borderTop: `1px solid ${T.border}`, paddingTop: 8 }}>
          {monthSnap && (
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 12.5, color: T.text, fontWeight: 600, marginBottom: 4 }}>Onde está a carteira em {dm(monthSnap.date)}</div>
              {SHOW_PRODUCTS.filter(p => monthSnap.byProduct[p]).map(p => (
                <div key={p} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
                  <span style={{ width: 9, height: 9, borderRadius: '50%', background: PRODUCTS[p].color }} />
                  <span style={{ flex: 1, color: T.text }}>{PRODUCTS[p].label}</span>
                  <span style={{ ...s.mono, color: T.text }}>{fmt(monthSnap.byProduct[p])}</span>
                  <span style={{ width: 44, textAlign: 'right' }}>{Math.round(monthSnap.byProduct[p] / monthSnap.total * 100)}%</span>
                </div>
              ))}
            </div>
          )}
          {src === 'extrato' ? 'Este valor usa só os totais do extrato de movimentações. Para o valor exato, pela base toda e separado por grupo,' : 'Para calcular pela base toda e separar por grupo,'} importe o <b style={{ color: T.text, fontWeight: 600 }}>extrato de posição</b> do fim de {[!snaps.some(x => ymOf(x.date) === ym) && mName(ym), !snaps.some(x => ymOf(x.date) === addMonths(ym, -1)) && mName(addMonths(ym, -1))].filter(Boolean).join(' e do fim de ')}.
        </div>
      ) : null}
    </div>

    {/* Próximo marco */}
    {pat && (crossed ? (
      <div style={party}>
        <div style={{ fontSize: 32 }} aria-hidden="true">🎉</div>
        <div style={{ fontSize: 19, fontWeight: 700, color: T.text, margin: '4px 0' }}>Você passou dos {bigLabel(crossed)}!</div>
        <div style={{ fontSize: 12.5, color: T.muted2 || T.muted }}>Chegou em <b style={{ color: T.text }}>{mShort(ym)}</b>{firstYm && firstYm < ym ? `, ${spanTxt((+ym.slice(0, 4) - +firstYm.slice(0, 4)) * 12 + (+ym.slice(5, 7) - +firstYm.slice(5, 7)))} depois do primeiro extrato` : ''}. Agora são <b style={{ ...s.mono, color: T.text }}>{fmt(pat.value)}</b>.</div>
        {progress(1, T.green)}
        <div style={{ fontSize: 12.5, color: T.muted }}>Próximo marco: <b style={{ color: T.text }}>{bigLabel(target)}</b>{fc?.months ? <> · no ritmo atual, <b style={{ color: T.brand }}>~{spanTxt(fc.months)}</b></> : ''}.</div>
        {msTrack()}
      </div>
    ) : (
      <div style={box}>
        <div style={lbl}>A caminho dos {bigLabel(target)}</div>
        <div style={{ ...s.mono, fontSize: 26, fontWeight: 700, color: T.text, letterSpacing: '-0.03em', margin: '2px 0' }}>{fmt(pat.value)}</div>
        <div style={{ fontSize: 12.5, color: T.muted }}>{pat.exact ? `no fim de ${mName(ym)}` : `em ${dm(pat.date)}/${pat.date.slice(0, 4)} (último extrato até ${mName(ym)})`} · faltam <b style={{ color: T.text }}>{fmt(target - pat.value)}</b></div>
        {progress((pat.value - prevMs) / (target - prevMs))}
        {fc?.months ? <div style={{ fontSize: 12.5, color: T.muted }}>No seu ritmo, chega em <b style={{ color: T.brand }}>{mShort(fc.ym)}</b> 🎯</div>
          : avg ? <div style={{ fontSize: 12.5, color: T.muted }}>Nos últimos meses os resgates superaram aportes e rendimento.</div> : null}
        {avg && (
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <div style={{ flex: 1, background: T.bg, borderRadius: 12, padding: '8px 10px' }}><div style={{ fontSize: 11.5, color: T.muted }}>aporte médio</div><div style={{ ...s.mono, fontSize: 14, fontWeight: 700, color: T.blue }}>{fmt(avg.aporte)}</div></div>
            <div style={{ flex: 1, background: T.bg, borderRadius: 12, padding: '8px 10px' }}><div style={{ fontSize: 11.5, color: T.muted }}>rendimento médio</div><div style={{ ...s.mono, fontSize: 14, fontWeight: 700, color: T.brand }}>{fmt(avg.yield)}</div></div>
          </div>
        )}
        {msTrack()}
        {avg && <div style={{ fontSize: 11, color: T.muted, marginTop: 8 }}>Médias de {avg.months.length} {avg.months.length === 1 ? 'mês' : 'meses'} com extrato.</div>}
      </div>
    ))}

    {/* Mês da mágica */}
    {magic && (
      <div style={party}>
        <div style={{ fontSize: 13, fontWeight: 600, color: T.green }}>✨ Mês da mágica: {mName(ym)}</div>
        <div style={{ fontSize: 13, color: T.text, marginTop: 6, lineHeight: 1.45 }}>Seus investimentos renderam <b style={{ ...s.mono, color: T.brand }}>{fmt(yld)}</b>, mais que o seu aporte médio de <b style={{ ...s.mono, color: T.blue }}>{fmt(avgPrevAporte(ym))}</b>.</div>
        <div style={{ fontSize: 11.5, color: T.muted, marginTop: 6 }}>A partir daqui o dinheiro trabalha mais que você 💪</div>
      </div>
    )}

    {/* Aportes x rendimento */}
    <div style={box}>
      <div style={lbl}>Quem trabalhou mais em cada mês</div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 130, marginTop: 14 }}>
        {bars.map(b => {
          const sel = b.k === ym, none = b.y == null && !b.ap
          return (
            <button key={b.k} onClick={() => { setYm(b.k); setOpenG(null) }} aria-label={`${mName(b.k)}: aportou ${fmt(b.ap)}, rendeu ${b.y == null ? 'sem extrato' : fmt(b.y)}`} aria-pressed={sel}
              style={{ all: 'unset', cursor: 'pointer', flex: 1, height: '100%', display: 'flex', gap: 3, alignItems: 'flex-end', borderRadius: 6, outline: sel ? `2px solid ${T.brand}` : 'none', outlineOffset: 3 }}>
              {none ? <span style={{ flex: 1, height: '30%', borderRadius: '5px 5px 2px 2px', background: `repeating-linear-gradient(45deg, ${T.border}, ${T.border} 4px, transparent 4px, transparent 8px)` }} /> : (<>
                <span style={{ flex: 1, height: `${b.ap > 0 ? Math.max(3, b.ap / maxBar * 100) : 2}%`, borderRadius: '5px 5px 2px 2px', background: T.blue + '66' }} />
                <span style={{ flex: 1, height: `${b.y == null ? 2 : Math.max(3, Math.abs(b.y) / maxBar * 100)}%`, borderRadius: '5px 5px 2px 2px', background: b.y == null ? T.border : b.y < 0 ? T.red : T.brand }} />
              </>)}
            </button>
          )
        })}
      </div>
      <div style={{ display: 'flex', gap: 10, marginTop: 5 }}>
        {axis.map(k => <span key={k} style={{ flex: 1, textAlign: 'center', fontSize: 11, color: k === ym ? T.brand : T.muted, fontWeight: k === ym ? 700 : 400 }}>{MONTHS[+k.slice(5, 7) - 1].toLowerCase()}</span>)}
      </div>
      <div style={{ display: 'flex', gap: 14, fontSize: 12, color: T.muted2 || T.muted, marginTop: 10 }}>
        <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: T.blue + '66', marginRight: 5, verticalAlign: -1 }} />você aportou</span>
        <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: T.brand, marginRight: 5, verticalAlign: -1 }} />o dinheiro rendeu</span>
      </div>
      {cov != null && (
        <div style={{ marginTop: 14, background: T.bg, borderRadius: 14, padding: 12 }}>
          <div style={{ fontSize: 12.5, color: T.text }}>O rendimento já cobre <b style={{ color: T.green }}>{Math.round(cov * 100)}%</b> do seu aporte médio</div>
          <div style={{ height: 8, background: T.surface2 || T.surface, borderRadius: 999, position: 'relative', margin: '8px 0 4px' }}>
            <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.min(100, cov * 100)}%`, borderRadius: 999, background: T.green }} />
            <div style={{ position: 'absolute', right: 0, top: -4, height: 16, borderLeft: `2px dashed ${T.yellow}` }} />
          </div>
          <div style={{ fontSize: 11.5, color: T.muted, lineHeight: 1.45 }}>
            {cov >= 1 ? 'Passou de 100% ✨ seu dinheiro já rende, sozinho, mais que um aporte por mês.' : 'Em 100% ✨ seu dinheiro passa a render, sozinho, um aporte por mês.'}
            {avgYearAgo?.coverage != null ? ` Era ${Math.round(avgYearAgo.coverage * 100)}% há um ano.` : ''}
          </div>
        </div>
      )}
    </div>
  </>)
}
