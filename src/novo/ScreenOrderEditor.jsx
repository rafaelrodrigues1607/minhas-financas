import React, { useState } from 'react'
import { T } from '../lib/theme.js'
import { getOrder, setOrder, defaultOrder, MAX_TABS, TAB_LABEL } from '../lib/bottomTabs.js'
import { ICON } from './navIcons.jsx'

// Ordem das telas: as 4 primeiras vão para a barra de baixo, as outras ficam no Mais.
// Usado no menu Mais e em Configurações → Aparência.
export default function ScreenOrderEditor({ onClose, inMenu = false, scroll = true }) {
  const [editing, setEditing] = useState(getOrder)
  const close = () => onClose?.()
          const move = (i, d) => setEditing(l => { const a = [...l], j = i + d; if (j < 0 || j >= a.length) return l; [a[i], a[j]] = [a[j], a[i]]; return a })
          const btn = { width: 34, height: 34, borderRadius: 10, border: 'none', background: T.bg, color: T.text, cursor: 'pointer', display: 'grid', placeItems: 'center', padding: 0 }
          const arrow = d => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d={d} /></svg>
          return (
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, color: T.text }}>Ordem das telas</div>
              <div style={{ fontSize: 12.5, color: T.muted, margin: '2px 0 10px' }}>As {MAX_TABS} primeiras ficam na barra de baixo; as outras, {inMenu ? 'aqui no Mais' : 'no menu Mais'}. Use as setas para mudar a ordem.</div>
              <div style={scroll ? { maxHeight: '52vh', overflowY: 'auto' } : undefined}>
                {editing.map((id, i) => {
                  const top = i < MAX_TABS
                  return (
                    <React.Fragment key={id}>
                      {i === 0 && <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase', color: T.brand, padding: '6px 0' }}>Na barra de baixo</div>}
                      {i === MAX_TABS && <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase', color: T.muted, padding: '14px 0 6px' }}>No menu Mais</div>}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', borderTop: `1px solid ${T.border}` }}>
                        <span style={{ width: 24, height: 24, borderRadius: 7, display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 700, flexShrink: 0, background: top ? T.brand : T.bg, color: top ? '#fff' : T.muted }}>{i + 1}</span>
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={top ? T.brand : T.muted} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICON[id]}</svg>
                        <span style={{ flex: 1, fontSize: 14, color: T.text, fontWeight: top ? 600 : 400 }}>{TAB_LABEL[id]}</span>
                        <button onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Subir ${TAB_LABEL[id]}`} style={{ ...btn, opacity: i === 0 ? 0.35 : 1 }}>{arrow('m18 15-6-6-6 6')}</button>
                        <button onClick={() => move(i, 1)} disabled={i === editing.length - 1} aria-label={`Descer ${TAB_LABEL[id]}`} style={{ ...btn, opacity: i === editing.length - 1 ? 0.35 : 1 }}>{arrow('m6 9 6 6 6-6')}</button>
                      </div>
                    </React.Fragment>
                  )
                })}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button onClick={() => { setOrder(editing); close() }} style={{ flex: 1, padding: 12, borderRadius: 14, border: 'none', background: T.brand, color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', }}>Salvar</button>
                <button onClick={close} style={{ flex: 1, padding: 12, borderRadius: 14, border: `1px solid ${T.border}`, background: 'none', color: T.text, fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Cancelar</button>
              </div>
              <button onClick={() => setEditing(defaultOrder())} style={{ marginTop: 8, background: 'none', border: 'none', color: T.muted, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit', padding: '4px 0' }}>Voltar ao padrão (Início, Transações, Cartões, Orçamento)</button>
            </div>
          )
}
