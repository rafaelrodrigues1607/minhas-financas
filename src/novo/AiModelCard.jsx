import React, { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'

// Configurações → Modelo da IA: qual Claude lê faturas e extratos e faz a análise do mês (user_profiles.ai_model)
// Preços em US$ por milhão de tokens (entrada, saída) — os mesmos de api/_lib/ai.js
const MODELS = [
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', tag: 'padrão', price: [0.10, 0.50], desc: 'Rápido e o mais barato. Dá conta da maioria das faturas e extratos.' },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', price: [2, 10], desc: 'Mais preciso em faturas longas, fotos tortas ou layouts difíceis. Um pouco mais lento.' },
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', price: [4, 20], desc: 'O mais capaz e o mais lento. Em documentos muito grandes pode passar do tempo máximo de 60 s da leitura.' },
]
const usd = v => 'US$ ' + (v < 0.01 ? v.toFixed(4) : v.toFixed(v >= 1 ? 2 : 3)).replace('.', ',')

export default function AiModelCard({ user }) {
  const s = makeS()
  const [model, setModel] = useState(null)
  const [avg, setAvg] = useState(null)         // tokens médios por uso, do histórico (ai_usage)
  const [msg, setMsg] = useState(null)
  useEffect(() => {
    supabase.from('user_profiles').select('ai_model').eq('id', user.id).maybeSingle()
      .then(({ data, error }) => setModel(error ? 'missing' : data?.ai_model || MODELS[0].id))
    supabase.from('ai_usage').select('input_tokens, output_tokens').eq('user_id', user.id).order('created_at', { ascending: false }).limit(30)
      .then(({ data }) => { const r = data || []; if (r.length) setAvg({ in: r.reduce((a, x) => a + (x.input_tokens || 0), 0) / r.length, out: r.reduce((a, x) => a + (x.output_tokens || 0), 0) / r.length, n: r.length }) })
  }, [user.id])

  const choose = async id => {
    const prev = model
    setModel(id); setMsg(null)
    const { error } = await supabase.from('user_profiles').upsert({ id: user.id, ai_model: id })
    if (error) { setModel(prev); setMsg({ err: true, text: /ai_model/.test(error.message) ? 'Para escolher o modelo, rode o script supabase/2026-12-modelo-ia.sql no Supabase.' : 'Não consegui salvar: ' + error.message }) }
    else setMsg({ text: `Pronto: as próximas leituras usam o ${MODELS.find(m => m.id === id).name}.` })
  }
  const cost = m => avg ? (avg.in * m.price[0] + avg.out * m.price[1]) / 1e6 : null

  return (
    <div style={s.card}>
      <div style={{ fontSize: 13, fontWeight: 600, color: T.muted, marginBottom: 4 }}>Modelo da IA</div>
      <div style={{ fontSize: 12, color: T.muted, lineHeight: 1.45, marginBottom: 8 }}>Usado na leitura de faturas e extratos e na análise do mês. Vale para as próximas leituras.</div>
      {model === 'missing' && <div style={{ fontSize: 12.5, color: T.muted, marginBottom: 8 }}>Para escolher o modelo, rode o script <b style={{ color: T.text }}>supabase/2026-12-modelo-ia.sql</b> no Supabase. Até lá, vale o Claude Haiku 5.5.</div>}
      <div role="radiogroup" aria-label="Modelo da IA" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {MODELS.map(m => {
          const on = model === m.id || (model === 'missing' && m.id === MODELS[0].id), c = cost(m)
          return (
            <button key={m.id} role="radio" aria-checked={on} disabled={model === null || model === 'missing'} onClick={() => !on && choose(m.id)}
              style={{ display: 'flex', gap: 12, alignItems: 'flex-start', textAlign: 'left', padding: '11px 12px', borderRadius: 14, cursor: 'pointer', fontFamily: 'inherit',
                border: `2px solid ${on ? T.brand : T.border}`, background: on ? T.brand + '0d' : T.surface }}>
              <span aria-hidden="true" style={{ width: 18, height: 18, borderRadius: '50%', border: `2px solid ${on ? T.brand : T.border}`, display: 'grid', placeItems: 'center', flexShrink: 0, marginTop: 1 }}>
                {on && <span style={{ width: 8, height: 8, borderRadius: '50%', background: T.brand }} />}
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 600, color: T.text }}>{m.name}{m.tag && <span style={{ fontSize: 10.5, fontWeight: 700, color: T.brand, background: T.brand + '1a', borderRadius: 999, padding: '1px 7px' }}>{m.tag}</span>}</span>
                <span style={{ display: 'block', fontSize: 12, color: T.muted, lineHeight: 1.4, marginTop: 2 }}>{m.desc}</span>
                <span style={{ display: 'block', fontSize: 11.5, color: T.muted, marginTop: 4 }}>
                  {c != null ? <>≈ <b style={{ color: T.text }}>{usd(c)}</b> por leitura · ≈ {usd(c * 30)} em 30 leituras</> : `US$ ${String(m.price[0]).replace('.', ',')} / ${String(m.price[1]).replace('.', ',')} por milhão de tokens (entrada / saída)`}
                </span>
              </span>
            </button>
          )
        })}
      </div>
      {avg && <div style={{ fontSize: 11, color: T.muted, marginTop: 8, lineHeight: 1.4 }}>Estimativa pelo tamanho médio das suas últimas {avg.n} leituras. No Sonnet e no Opus o custo real costuma ser um pouco maior, porque eles “pensam” antes de responder.</div>}
      {msg && <div style={{ fontSize: 12.5, color: msg.err ? T.red : T.green, marginTop: 8 }}>{msg.text}</div>}
    </div>
  )
}
