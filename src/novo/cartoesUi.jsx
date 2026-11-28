import React from 'react'
import { T } from '../lib/theme.js'
import CardBadge from '../components/CardBadge.jsx'

// Peças usadas por CardsNovo, InvoiceViewNovo e BudgetNovo (ícones de linha, selo com contorno, botões e pills)
export const IconEdit = ({ size = 17 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
export const IconTrash = ({ size = 17 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /></svg>
export const IconPlus = ({ size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
export const IconFile = ({ size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /><path d="M12 18v-6M9 15l3 3 3-3" /></svg>
export const IconChev = ({ size = 12 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="m9 18 6-6-6-6" /></svg>
export const IconPaste = ({ size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="8" y="2" width="8" height="4" rx="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /></svg>
export const IconRepeat = ({ size = 12 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>
export const IconAlert = ({ size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4M12 17h.01" /></svg>
export const IconBack = ({ size = 16 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="m15 18-6-6 6-6" /></svg>
export const Badge = ({ card, size = 38 }) => <span style={{ position: 'relative', display: 'inline-flex', flexShrink: 0 }}><CardBadge card={card} size={size} /><span style={{ position: 'absolute', inset: 0, borderRadius: Math.round(size * 0.29), boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.14)', pointerEvents: 'none' }} /></span>
export const newStyles = s => ({
  box: (r = 18) => ({ background: T.surface, borderRadius: r, boxShadow: s.shadow, border: 'none' }),
  btnP: { height: 42, borderRadius: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '0 16px', fontWeight: 600, fontSize: 14, border: 'none', background: T.brand, color: '#fff', cursor: 'pointer', fontFamily: 'inherit' },
  btnS: { height: 42, borderRadius: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '0 16px', fontWeight: 600, fontSize: 14, border: 'none', background: T.surface, color: T.text, boxShadow: s.shadow, cursor: 'pointer', fontFamily: 'inherit' },
  section: { fontSize: 13, fontWeight: 600, color: T.muted },
  link: { background: 'none', border: 'none', color: T.brand, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', padding: 0, fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 4 },
  iconBtn: { background: 'none', border: 'none', color: T.muted, cursor: 'pointer', width: 34, height: 34, borderRadius: 10, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0 },
  pill: c => ({ display: 'inline-block', fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999, color: c, background: c + '1a', whiteSpace: 'nowrap' }),
  bar: { height: 6, background: T.bg, borderRadius: 999, overflow: 'hidden' },
})
