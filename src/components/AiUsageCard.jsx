import React, { useEffect, useState } from 'react'
import { supabase, getAiMonthlyLimit } from '../lib/supabase.js'
import { T, makeS, isNew } from '../lib/theme.js'
import { MONTHS } from '../lib/format.js'

// Configurações → Uso da IA: tudo que passa pela IA (o modelo escolhido em Modelo da IA), registrado na tabela ai_usage
const KINDS = {
  invoice_pdf: { label: 'Leitura de faturas do cartão', where: 'Cartões → Importar PDF / colar texto', color: '#2563eb' },
  invest_pdf: { label: 'Leitura de extratos de investimento', where: 'Investimentos → Importar extrato', color: '#7c3aed' },
  payslip_pdf: { label: 'Leitura de contracheques', where: 'Relatórios → Salário e IR', color: '#d97706' },
  month_summary: { label: 'Análise do mês', where: 'Visão geral → Analisar com IA', color: '#0f766e' },
}
const usd = v => 'US$ ' + v.toFixed(v >= 1 ? 2 : 4).replace('.', ',')
const tok = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' mi' : n >= 1e3 ? Math.round(n / 1e3) + ' mil' : String(n)

export default function AiUsageCard({ user }) {
  const s = makeS()
  const novo = isNew()
  const [rows, setRows] = useState(null) // null = carregando/tabela ausente
  const [failed, setFailed] = useState(false)
  const limit = getAiMonthlyLimit()

  useEffect(() => {
    const start = new Date(); start.setDate(1); start.setHours(0, 0, 0, 0); start.setMonth(start.getMonth() - 5)
    supabase.from('ai_usage').select('kind, cost_usd, input_tokens, output_tokens, created_at').eq('user_id', user.id).gte('created_at', start.toISOString())
      .then(({ data, error }) => { if (error) setFailed(true); else setRows(data || []) })
  }, [user.id])

  if (failed) return null
  const title = novo ? { fontSize: 13, fontWeight: 600, color: T.muted, marginBottom: 10 } : { fontSize: 11, color: T.muted2, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10 }
  if (!rows) return <div style={s.card}><div style={title}>Uso da IA</div><div style={{ fontSize: 13, color: T.muted }}>Carregando…</div></div>

  // limite conta pelo mês em UTC no servidor; aqui o mês local (diferença só nas primeiras horas do dia 1)
  const now = new Date(), key = d => d.getFullYear() * 12 + d.getMonth()
  const cur = rows.filter(r => key(new Date(r.created_at)) === key(now))
  const cost = list => list.reduce((a, r) => a + Number(r.cost_usd || 0), 0)
  const byKind = Object.entries(cur.reduce((g, r) => { (g[r.kind] = g[r.kind] || []).push(r); return g }, {}))
    .sort((a, b) => b[1].length - a[1].length)
  const pct = Math.min(1, cur.length / limit)
  const barColor = pct >= 1 ? T.red : pct >= 0.8 ? T.yellow : (novo ? T.brand : T.green)
  const months = Array.from({ length: 6 }, (_, k) => { const d = new Date(now.getFullYear(), now.getMonth() - 5 + k, 1); const l = rows.filter(r => key(new Date(r.created_at)) === key(d)); return { d, n: l.length, c: cost(l) } })
  const maxN = Math.max(1, ...months.map(m => m.n))
  const tokensIn = cur.reduce((a, r) => a + (r.input_tokens || 0), 0), tokensOut = cur.reduce((a, r) => a + (r.output_tokens || 0), 0)

  return (
    <div style={s.card}>
      <div style={title}>Uso da IA</div>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 14, color: T.text }}>Este mês: <b>{cur.length}</b> de {limit} usos</div>
        <div style={{ ...s.mono, fontSize: 14, fontWeight: 600, color: T.text }}>{usd(cost(cur))}</div>
      </div>
      <div style={{ background: novo ? T.bg : T.border, borderRadius: 999, height: 6, marginTop: 8, overflow: 'hidden' }}>
        <div style={{ width: `${pct * 100}%`, height: '100%', background: barColor, borderRadius: 999 }} />
      </div>
      <div style={{ fontSize: 11.5, color: pct >= 1 ? T.red : T.muted, marginTop: 6 }}>
        {pct >= 1 ? 'Limite atingido: a IA volta a funcionar no mês que vem (ou aumente AI_MONTHLY_LIMIT na Vercel).'
          : `O limite vale para todos os usos somados. ${limit - cur.length} restante${limit - cur.length === 1 ? '' : 's'} neste mês.`}
      </div>

      <div style={{ marginTop: 12 }}>
        {byKind.length === 0 && <div style={{ fontSize: 13, color: T.muted, padding: '6px 0' }}>Nenhum uso da IA neste mês.</div>}
        {byKind.map(([k, list]) => {
          const info = KINDS[k] || { label: k, where: '', color: T.muted2 }
          return (
            <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: `1px solid ${T.border}` }}>
              <span style={{ width: 8, height: 8, borderRadius: 999, background: info.color, flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, color: T.text }}>{info.label}</div>
                {info.where && <div style={{ fontSize: 11.5, color: T.muted }}>{info.where}</div>}
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div style={{ fontSize: 13.5, color: T.text, fontWeight: 600 }}>{list.length}×</div>
                <div style={{ ...s.mono, fontSize: 11.5, color: T.muted }}>{usd(cost(list))}</div>
              </div>
            </div>
          )
        })}
        {/* tipos que ainda não foram usados no mês, para mostrar onde a IA aparece */}
        {Object.entries(KINDS).filter(([k]) => !byKind.some(([b]) => b === k)).map(([k, info]) => (
          <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: `1px solid ${T.border}`, opacity: 0.6 }}>
            <span style={{ width: 8, height: 8, borderRadius: 999, background: info.color, flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13.5, color: T.text }}>{info.label}</div>
              <div style={{ fontSize: 11.5, color: T.muted }}>{info.where}</div>
            </div>
            <div style={{ fontSize: 13, color: T.muted, flexShrink: 0 }}>0×</div>
          </div>
        ))}
      </div>

      <div style={{ fontSize: 12, fontWeight: 600, color: T.muted, marginTop: 14, marginBottom: 6 }}>Últimos 6 meses</div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 64 }}>
        {months.map(m => (
          <div key={m.d.getTime()} title={`${MONTHS[m.d.getMonth()]}/${String(m.d.getFullYear()).slice(2)}: ${m.n} usos · ${usd(m.c)}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, height: '100%', justifyContent: 'flex-end' }}>
            <span style={{ fontSize: 10, color: T.muted }}>{m.n || ''}</span>
            <div style={{ width: '70%', height: `${Math.max(m.n ? 8 : 2, (m.n / maxN) * 40)}px`, background: m.n ? (novo ? T.brand : T.green) : T.border, borderRadius: 4, opacity: key(m.d) === key(now) ? 1 : 0.55 }} />
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 6, marginTop: 3 }}>
        {months.map(m => <span key={m.d.getTime()} style={{ flex: 1, textAlign: 'center', fontSize: 10, color: T.muted }}>{MONTHS[m.d.getMonth()]}</span>)}
      </div>
      <div style={{ fontSize: 11, color: T.muted, marginTop: 10 }}>
        Total dos 6 meses: {usd(cost(rows))} · este mês {tok(tokensIn)} tokens lidos e {tok(tokensOut)} escritos. O valor é cobrado na sua conta da Anthropic.
      </div>
    </div>
  )
}
