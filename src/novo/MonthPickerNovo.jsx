import React, { useEffect, useRef, useState } from 'react'
import { T, makeS } from '../lib/theme.js'
import { MONTHS, MONTH_NAMES } from '../lib/format.js'

// ‹ Novembro 2026 ›  — setas trocam o mês (dez → jan do ano seguinte); tocar no nome abre a grade de meses.
// yearOnly: ‹ 2026 › (grade de anos). prefix: texto antes do mês (ex.: "Fatura de ").
// Seletor de mês do visual novo: um cartão só com as setas dentro (o clássico continua em components/MonthPicker.jsx)
export default function MonthPickerNovo({ year, month, onChange, yearOnly = false, prefix = '', style }) {
  const s = makeS()
  const [open, setOpen] = useState(false)
  const [gridYear, setGridYear] = useState(year)
  const ref = useRef(null)
  const now = new Date()
  const curY = now.getFullYear(), curM = now.getMonth() + 1
  const isCurrent = yearOnly ? year === curY : year === curY && month === curM

  useEffect(() => { if (open) setGridYear(year) }, [open])
  useEffect(() => {
    if (!open) return
    const onDoc = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    const onKey = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDoc); document.addEventListener('touchstart', onDoc)
    window.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('touchstart', onDoc); window.removeEventListener('keydown', onKey) }
  }, [open])

  const step = k => {
    if (yearOnly) return onChange(year + k, month)
    const i = year * 12 + (month - 1) + k
    onChange(Math.floor(i / 12), (i % 12) + 1)
  }
  const label = yearOnly ? String(year) : `${prefix}${MONTH_NAMES[month - 1]} ${year}`

  const chevBtn = { background: 'none', border: 'none', cursor: 'pointer', color: T.muted2, width: 40, height: 40, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, padding: 0 }
  const cell = on => ({
    border: 'none', borderRadius: 8, padding: '10px 0', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
    background: on ? T.brand : T.surface2, color: on ? '#fff' : T.text, fontWeight: on ? 700 : 400,
  })

  return (
    <div ref={ref} style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 8, ...style }}>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', background: T.surface, border: `1px solid ${T.border}`, borderRadius: 14, height: 48, padding: '0 4px' }}>
        <button aria-label={yearOnly ? 'Ano anterior' : 'Mês anterior'} onClick={() => step(-1)} style={chevBtn}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg></button>
        <button aria-label="Escolher mês" aria-expanded={open} onClick={() => setOpen(o => !o)} style={{
          flex: 1, minWidth: 0, height: '100%', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontSize: 15.5, fontWeight: 700, color: T.text, whiteSpace: 'nowrap',
        }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
        </button>
        <button aria-label={yearOnly ? 'Próximo ano' : 'Próximo mês'} onClick={() => step(1)} style={chevBtn}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6" /></svg></button>
      </div>
      {!isCurrent && (
        <button onClick={() => { onChange(curY, yearOnly ? month : curM); setOpen(false) }} style={{
          border: 'none', background: T.brand + '1a', color: T.brand, borderRadius: 999, padding: '8px 13px',
          fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0,
        }}>Hoje</button>
      )}

      {open && (
        <div role="dialog" aria-label="Escolher mês" style={{
          position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0, zIndex: 150, minWidth: 260,
          background: T.surface, border: `1px solid ${T.border}`, borderRadius: 12, padding: 12, boxShadow: '0 10px 28px rgba(0,0,0,.25)',
        }}>
          {yearOnly ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 6 }}>
              {Array.from({ length: 8 }, (_, i) => curY - 5 + i).map(y => (
                <button key={y} onClick={() => { onChange(y, month); setOpen(false) }} style={cell(y === year)}>{y}</button>
              ))}
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <button aria-label="Ano anterior" onClick={() => setGridYear(y => y - 1)} style={{ ...chevBtn, width: 36, height: 36, fontSize: 18, color: T.text }}>‹</button>
                <span style={{ fontSize: 15, fontWeight: 700, color: T.text }}>{gridYear}</span>
                <button aria-label="Próximo ano" onClick={() => setGridYear(y => y + 1)} style={{ ...chevBtn, width: 36, height: 36, fontSize: 18, color: T.text }}>›</button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 6 }}>
                {MONTHS.map((m, i) => (
                  <button key={m} onClick={() => { onChange(gridYear, i + 1); setOpen(false) }} style={cell(gridYear === year && i + 1 === month)}>{m}</button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
