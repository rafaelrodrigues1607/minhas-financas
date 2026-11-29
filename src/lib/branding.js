import { useEffect, useState } from 'react'

// Nome e logo do app escolhidos em Configurações. Ficam no perfil (user_profiles.app_name / app_logo)
// e numa cópia no aparelho, para aparecer já na tela de login/desbloqueio, antes de carregar o perfil.
export const DEFAULT_BRAND = { name: 'FinançasPro', logo: '/icons/icon.png' }
const KEY = 'branding'

export function getBranding() {
  let b = {}
  try { b = JSON.parse(localStorage.getItem(KEY) || '{}') || {} } catch {}
  return { name: b.name || DEFAULT_BRAND.name, logo: b.logo || DEFAULT_BRAND.logo, customName: !!b.name, customLogo: !!b.logo }
}

// título da aba e ícone (favicon) do navegador
export function applyBrandingToDocument() {
  const b = getBranding()
  document.title = b.name
  document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]').forEach(l => { l.href = b.logo })
}

function cacheBranding(name, logo) {
  try { localStorage.setItem(KEY, JSON.stringify({ name: name || '', logo: logo || '' })) } catch {}
  applyBrandingToDocument()
  window.dispatchEvent(new Event('branding'))
}

export async function loadBranding(supabase, userId) {
  const { data, error } = await supabase.from('user_profiles').select('app_name, app_logo').eq('id', userId)
  if (error) return // coluna ainda não criada: fica o padrão / o que está no aparelho
  const row = Array.isArray(data) ? data[0] : data
  cacheBranding(row?.app_name, row?.app_logo)
}

export async function saveBranding(supabase, userId, { name, logo }) {
  const { error } = await supabase.from('user_profiles').upsert({ id: userId, app_name: name?.trim() || null, app_logo: logo || null })
  if (error) throw error
  cacheBranding(name?.trim(), logo)
}

export function useBranding() {
  const [b, setB] = useState(getBranding)
  useEffect(() => {
    const on = () => setB(getBranding())
    window.addEventListener('branding', on)
    return () => window.removeEventListener('branding', on)
  }, [])
  return b
}
