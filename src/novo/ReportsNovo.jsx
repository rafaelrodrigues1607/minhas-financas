import React, { useState, useEffect, useRef } from 'react'
import { usePageBlocks, BlocksEditor } from './PageBlocks.jsx'
import MonthPicker from './MonthPickerNovo.jsx'
import { supabase } from '../lib/supabase.js'
import { T } from '../lib/theme.js'
import { fmt, MONTHS, MONTH_NAMES, yearOptions } from '../lib/format.js'
import Chart from 'chart.js/auto'
import CategoryReport from './CategoryReportNovo.jsx'
import GroupReport from './GroupReportNovo.jsx'
import ProjectionReport from './ProjectionReportNovo.jsx'
import SavingsNovo from './SavingsNovo.jsx'
import PayslipsNovo from './PayslipsNovo.jsx'
import { ui } from './estilosNovo.jsx'

const axisFmt = v => Math.abs(v) >= 1000 ? 'R$' + (v / 1000).toFixed(0) + 'k' : 'R$' + v.toFixed(0)
// opções comuns dos gráficos no visual novo: grade suave, fonte Inter, legenda com bolinhas
const chartOptions = () => ({
  responsive: true, maintainAspectRatio: false,
  plugins: {
    legend: { position: 'bottom', labels: { color: T.muted, font: { size: 12, family: 'Inter' }, usePointStyle: true, pointStyle: 'circle', boxWidth: 8, boxHeight: 8, padding: 16 } },
    tooltip: { callbacks: { label: ctx => ' ' + ctx.dataset.label + ': ' + fmt(ctx.raw) } }
  },
  scales: {
    x: { grid: { display: false }, border: { display: false }, ticks: { color: T.muted, font: { size: 11, family: 'Inter' }, maxRotation: 0, autoSkip: true, autoSkipPadding: 6 } },
    y: { grid: { color: T.border }, border: { display: false }, ticks: { color: T.muted, font: { size: 11, family: 'Inter' }, callback: axisFmt, maxTicksLimit: 5 } }
  }
})

function useChart(build, deps) {
  const canvasRef = useRef(null), chartRef = useRef(null)
  useEffect(() => {
    if (!canvasRef.current) return
    if (chartRef.current) chartRef.current.destroy()
    const cfg = build()
    chartRef.current = cfg ? new Chart(canvasRef.current, cfg) : null
    return () => { if (chartRef.current) { chartRef.current.destroy(); chartRef.current = null } }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  return canvasRef
}

function ChartCard({ title, children }) {
  const { box, title: t } = ui()
  return (
    <div style={{ ...box(), padding: 18 }}>
      <div style={{ ...t, marginBottom: 12 }}>{title}</div>
      <div style={{ height: 220, position: 'relative' }}>{children}</div>
    </div>
  )
}

function CumulativeChart({ data }) {
  const ref = useChart(() => {
    let accI = 0, accE = 0
    const labels = [], inc = [], exp = []
    ;[...data].sort((a, b) => a.month - b.month).forEach(r => { accI += r.total_income || 0; accE += r.total_expenses || 0; labels.push(MONTHS[r.month - 1]); inc.push(accI); exp.push(accE) })
    return { type: 'line', data: { labels, datasets: [
      { label: 'Receitas', data: inc, borderColor: T.green, backgroundColor: T.green + '1a', fill: true, tension: 0.35, pointRadius: 0, pointHoverRadius: 5, borderWidth: 2.5 },
      { label: 'Despesas', data: exp, borderColor: T.text, backgroundColor: T.text, fill: false, tension: 0.35, pointRadius: 0, pointHoverRadius: 5, borderWidth: 2.5 },
    ] }, options: chartOptions() }
  }, [data, T.bg])
  return <ChartCard title="Evolução acumulada no ano"><canvas ref={ref} /></ChartCard>
}

function MonthlyBarChart({ data }) {
  const ref = useChart(() => {
    const sorted = [...data].sort((a, b) => a.month - b.month)
    return { type: 'bar', data: { labels: sorted.map(r => MONTHS[r.month - 1]), datasets: [
      { label: 'Receitas', data: sorted.map(r => r.total_income || 0), backgroundColor: T.green, borderRadius: 6, borderSkipped: false, maxBarThickness: 14 },
      { label: 'Despesas', data: sorted.map(r => r.total_expenses || 0), backgroundColor: T.muted + '88', borderRadius: 6, borderSkipped: false, maxBarThickness: 14 },
    ] }, options: chartOptions() }
  }, [data, T.bg])
  return <ChartCard title="Receitas e despesas por mês"><canvas ref={ref} /></ChartCard>
}

// Relatórios no visual novo (o clássico continua em components/Reports.jsx)
const MONTH_BLOCKS = [{ id: 'saldo', label: 'Saldo do ano' }, { id: 'acumulado', label: 'Gráfico acumulado' }, { id: 'barras', label: 'Gráfico mês a mês' }, { id: 'meses', label: 'Mês a mês' }]
export default function ReportsNovo({ user, navParams }) {
  const blocks = usePageBlocks('relatorios-mes', MONTH_BLOCKS)
  const { s, box, title, chip } = ui()
  const [year, setYear] = useState(new Date().getFullYear())
  const [tab, setTab] = useState('month')   // 'month' · 'savings' · 'payslips' · 'category' · 'groups' · 'projection'
  useEffect(() => { if (navParams?.tab) setTab(navParams.tab) }, [navParams?.at]) // eslint-disable-line react-hooks/exhaustive-deps
  const [data, setData] = useState([])
  const [loading, setLoading] = useState(true)
  const [_repRt, _setRepRt] = useState(0)
  const [years, setYears] = useState(() => yearOptions())

  useEffect(() => {
    supabase.from('monthly_periods').select('year').eq('user_id', user.id).order('year')
      .then(({ data: ys }) => setYears(yearOptions((ys || []).map(r => r.year))))
  }, [user.id])

  const yearCache = useRef(new Map())
  const shownYear = useRef(year)
  useEffect(() => {
    shownYear.current = year
    const cached = yearCache.current.get(year)
    if (cached) { setData(cached); setLoading(false) } else setLoading(true)
    supabase.from('monthly_balance').select('*').eq('user_id', user.id).eq('year', year).order('month').then(({ data: d }) => {
      yearCache.current.set(year, d || [])
      if (shownYear.current !== year) return
      setData(d || [])
      setLoading(false)
    })
  }, [user.id, year, _repRt])

  useEffect(() => {
    const ch = supabase.channel('rep-live-' + user.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions', filter: `user_id=eq.${user.id}` }, () => _setRepRt(x => x + 1))
      .subscribe()
    return () => supabase.removeChannel(ch)
  }, [user.id])

  const totalI = data.reduce((a, r) => a + (r.total_income || 0), 0)
  const totalE = data.reduce((a, r) => a + (r.total_expenses || 0), 0)
  const totalInv = data.reduce((a, r) => a + (r.total_investments || 0), 0)
  const totalB = data.reduce((a, r) => a + (r.balance || 0), 0)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2 className="page-title" style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', color: T.text }}>Relatórios</h2>

      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', padding: 2, margin: -2, scrollbarWidth: 'none' }}>
        {[['month', 'Por mês'], ['savings', 'Onde economizar'], ['payslips', 'Salário e IR'], ['category', 'Por categoria'], ['groups', 'Por grupo'], ['projection', 'Projeção']].map(([v, l]) => (
          <button key={v} onClick={() => setTab(v)} aria-pressed={tab === v} style={chip(tab === v)}>{l}</button>
        ))}
      </div>

      {tab !== 'projection' && tab !== 'savings' && <MonthPicker yearOnly year={year} month={1} onChange={y => setYear(y)} />}

      {tab === 'savings' ? <SavingsNovo user={user} /> : tab === 'payslips' ? <PayslipsNovo user={user} year={year} /> : tab === 'projection' ? <ProjectionReport user={user} /> : tab === 'category' ? <CategoryReport user={user} year={year} /> : tab === 'groups' ? <GroupReport user={user} year={year} /> : (<>

      {blocks.render({
        saldo: (
      <div style={{ ...box(20), padding: 18 }}>
        <div style={{ fontSize: 13, color: T.muted, fontWeight: 500 }}>Saldo de {year}</div>
        <div style={{ ...s.mono, fontSize: 32, fontWeight: 700, letterSpacing: '-0.03em', color: totalB >= 0 ? T.green : T.red, margin: '4px 0 14px' }}>{fmt(totalB)}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8 }}>
          {[['Receitas', totalI, T.green], ['Despesas', totalE, T.text], ['Investido', totalInv, T.text]].map(([l, v, c]) => (
            <div key={l} style={{ background: T.bg, borderRadius: 12, padding: 10, minWidth: 0 }}>
              <div style={{ fontSize: 11.5, color: T.muted, fontWeight: 500 }}>{l}</div>
              <div style={{ ...s.mono, fontSize: 14, fontWeight: 600, color: c, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{fmt(v).replace('R$ ', '')}</div>
            </div>
          ))}
        </div>
      </div>
        ),
        acumulado: (<>
      {!loading && data.length > 0 && <CumulativeChart data={data} />}
        </>),
        barras: (<>
      {!loading && data.length > 0 && <MonthlyBarChart data={data} />}
        </>),
        meses: (
      <div style={{ ...box(), overflow: 'hidden' }}>
        <div style={{ ...title, padding: '14px 16px 6px' }}>Mês a mês</div>
        {loading ? <div style={{ padding: 28, textAlign: 'center', color: T.muted, fontSize: 13 }}>Carregando…</div>
          : data.length === 0 ? <div style={{ padding: 28, textAlign: 'center', color: T.muted, fontSize: 13, borderTop: `1px solid ${T.border}` }}>Nenhum dado para {year}.</div>
          : data.map(row => {
            const ePct = row.total_income > 0 ? (row.total_expenses / row.total_income * 100) : null
            return (
              <div key={row.month} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 16px', borderTop: `1px solid ${T.border}` }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14.5, fontWeight: 500, color: T.text }}>{MONTH_NAMES[row.month - 1]}</div>
                  <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2, lineHeight: 1.45 }}>
                    <span style={{ color: T.green }}>+{fmt(row.total_income)}</span> · −{fmt(row.total_expenses)}{row.total_investments ? ` · invest. ${fmt(row.total_investments)}` : ''}
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ ...s.mono, fontSize: 14.5, fontWeight: 600, color: row.balance >= 0 ? T.green : T.red }}>{fmt(row.balance)}</div>
                  {ePct != null && <div title="Despesas sobre a receita (meta: até 55%)" style={{ fontSize: 11.5, color: ePct > 100 ? T.red : T.muted, marginTop: 2 }}>gastou {ePct.toFixed(0)}% da receita</div>}
                </div>
              </div>
            )
          })}
      </div>
        ),
      })}
      <BlocksEditor layout={blocks} />
      </>)}
    </div>
  )
}
