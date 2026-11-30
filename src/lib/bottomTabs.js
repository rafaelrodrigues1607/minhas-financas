// Ordem das telas no visual novo: as 4 primeiras vão para a barra de baixo, as demais ficam no "Mais". Preferência do aparelho.
import { useEffect, useState } from 'react'
import { NAV } from './constants.js'

export const DEFAULT_TABS = ['dashboard', 'transactions', 'cards', 'budget']
export const MAX_TABS = 4
const KEY = 'bottom-tabs'
export const TAB_LABEL = { dashboard: 'Início', transactions: 'Transações', cards: 'Cartões', budget: 'Orçamento', investments: 'Investimentos', goals: 'Planejamento', reports: 'Relatórios', settings: 'Ajustes' }

// Ordem completa (todas as telas). Listas antigas, só com as 4 da barra, são completadas com o resto.
export function getOrder() {
  const all = NAV.map(n => n.id)
  let saved = []
  try { const t = JSON.parse(localStorage.getItem(KEY) || 'null'); if (Array.isArray(t)) saved = t.filter(id => all.includes(id)) } catch {}
  if (!saved.length) saved = DEFAULT_TABS
  return [...new Set([...saved, ...all])]
}
export const defaultOrder = () => [...new Set([...DEFAULT_TABS, ...NAV.map(n => n.id)])]
export const getTabs = () => getOrder().slice(0, MAX_TABS)
export function setOrder(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)) } catch {}
  window.dispatchEvent(new Event('bottom-tabs-changed'))
}
export function useBottomTabs() {
  const [order, set] = useState(getOrder)
  useEffect(() => { const on = () => set(getOrder()); window.addEventListener('bottom-tabs-changed', on); return () => window.removeEventListener('bottom-tabs-changed', on) }, [])
  return order
}
