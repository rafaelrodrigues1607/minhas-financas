// Versão do app (número do build do GitHub Actions) e aviso de versão nova do APK.
import { IS_NATIVE } from './supabase.js'

export const APP_BUILD = Number(import.meta.env.VITE_APP_BUILD || 0)
export const APP_VERSION = APP_BUILD ? `1.0.${APP_BUILD}` : 'web (sempre a mais recente)'
const REPO = 'rafaelrodrigues1607/minhas-financas'
// Link fixo do APK mais recente (GitHub Releases)
export const APK_URL = `https://github.com/${REPO}/releases/latest/download/FinancasPro.apk`

let latestP = null
// { build, url, notes } da versão mais recente publicada, ou null
export function latestRelease() {
  return (latestP ||= fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } })
    .then(r => r.ok ? r.json() : null)
    .then(j => { const n = Number(String(j?.tag_name || '').replace(/^apk-/, '')); return n ? { build: n, url: APK_URL, notes: j.body || '' } : null })
    .catch(() => null))
}

// Só no APK: há versão mais nova que esta?
export async function apkUpdate() {
  if (!IS_NATIVE || !APP_BUILD) return null
  const r = await latestRelease()
  return r && r.build > APP_BUILD ? r : null
}
