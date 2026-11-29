// Entrar com Google (Supabase Auth). No navegador/PWA o Google volta para o próprio site;
// no APK abre o navegador do sistema (o Google não permite login dentro do app) e volta pelo link com.financaspro.app://login
import { supabase, IS_NATIVE } from './supabase.js'

export const NATIVE_REDIRECT = 'com.financaspro.app://login'

// App instalado pelo navegador (PWA): o login vai numa janela à parte e o app instalado pega a sessão ao voltar,
// senão o Google devolve para o navegador comum e o app abre "no modo site"
export const isStandalonePwa = () => !IS_NATIVE && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true)
export const isOAuthPopup = () => new URLSearchParams(location.search).get('oauth') === 'popup'

export async function signInWithGoogle() {
  if (isStandalonePwa()) {
    const { data, error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}/?oauth=popup`, skipBrowserRedirect: true } })
    if (error) throw error
    window.open(data.url, '_blank')
    return
  }
  if (!IS_NATIVE) {
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } })
    if (error) throw error
    return
  }
  const { data, error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: NATIVE_REDIRECT, skipBrowserRedirect: true } })
  if (error) throw error
  const { Browser } = await import('@capacitor/browser')
  await Browser.open({ url: data.url })
}

// APK: recebe a volta do Google e abre a sessão
let listening = false
export function listenNativeOAuth() {
  if (!IS_NATIVE || listening) return
  listening = true
  import('@capacitor/app').then(({ App }) => App.addListener('appUrlOpen', async ({ url }) => {
    if (!String(url).startsWith(NATIVE_REDIRECT)) return
    const params = new URLSearchParams(String(url).split('#')[1] || String(url).split('?')[1] || '')
    const at = params.get('access_token'), rt = params.get('refresh_token'), code = params.get('code')
    try {
      if (at && rt) await supabase.auth.setSession({ access_token: at, refresh_token: rt })
      else if (code) await supabase.auth.exchangeCodeForSession(code)
    } finally {
      import('@capacitor/browser').then(({ Browser }) => Browser.close().catch(() => {}))
    }
  }))
}
