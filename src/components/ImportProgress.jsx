import { useEffect, useRef, useState } from 'react'
import React from 'react'
import { T, isNew } from '../lib/theme.js'

// Barra de progresso de importação (mesma ideia da fatura): etapas reais + avanço gradual enquanto a IA responde
export function useImportProgress() {
  const [progress, setProgress] = useState(null)   // { pct, label }
  const tick = useRef(null)
  const stage = (pct, label, cap) => {
    clearInterval(tick.current)
    setProgress({ pct, label })
    if (cap) tick.current = setInterval(() => setProgress(p => p && ({ ...p, pct: p.pct + (cap - p.pct) * 0.05 })), 300)
  }
  const done = () => { clearInterval(tick.current); setProgress(p => p && { ...p, pct: 100 }); setTimeout(() => setProgress(null), 400) }
  const stop = () => { clearInterval(tick.current); setProgress(null) }
  useEffect(() => () => clearInterval(tick.current), [])
  return { progress, stage, done, stop }
}

export default function ImportProgress({ progress, hint }) {
  if (!progress) return null
  const novo = isNew()
  return (
    <div role="progressbar" aria-valuenow={Math.round(progress.pct)} aria-valuemin={0} aria-valuemax={100} style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: T.text }}>
        <span>{progress.label}</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>{Math.round(progress.pct)}%</span>
      </div>
      <div style={{ background: novo ? T.bg : T.border, borderRadius: 999, height: 8, overflow: 'hidden' }}>
        <div style={{ width: `${progress.pct}%`, height: '100%', background: novo ? T.brand : T.green, borderRadius: 999, transition: 'width .3s ease' }} />
      </div>
      {hint && <div style={{ fontSize: 11, color: T.muted }}>{hint}</div>}
    </div>
  )
}
