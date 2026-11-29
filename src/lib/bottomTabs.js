// Quais telas ficam na barra de baixo do celular (visual novo): 4 escolhidas + "Mais". Preferência do aparelho.
import { useEffect, useState } from 'react'
import { NAV } from './constants.js'

export const DEFAULT_TABS = ['dashboard', 'transactions', 'cards', 'budget']
export const MAX_TABS = 4
const KEY = 'bottom-tabs'
export const TAB_LABEL = { dashboard: 'Início', transactions: 'Transações', cards: 'Cartões', budget: 'Orçamento', investments: 'Investimentos', goals: 'Metas', reports: 'Relatórios', settings: 'Ajustes' }

export function getTabs() {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) || 'null')
    if (Array.isArray(t)) { const ok = t.filter(id => NAV.some(n => n.id === id)).slice(0, MAX_TABS); if (ok.length) return ok }
  } catch {}
  return DEFAULT_TABS
}
export function setTabs(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_TABS))) } catch {}
  window.dispatchEvent(new Event('bottom-tabs-changed'))
}
export function useBottomTabs() {
  const [tabs, set] = useState(getTabs)
  useEffect(() => { const on = () => set(getTabs()); window.addEventListener('bottom-tabs-changed', on); return () => window.removeEventListener('bottom-tabs-changed', on) }, [])
  return tabs
}
