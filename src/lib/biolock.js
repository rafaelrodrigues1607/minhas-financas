// Bloqueio do app com digital (ou outra biometria do aparelho).
// Navegador / PWA: WebAuthn com o autenticador do próprio aparelho.
// APK (Capacitor): plugin nativo de biometria do Android.
// A preferência é guardada por aparelho (localStorage).
import { BiometricAuth } from '@aparajita/capacitor-biometric-auth'

const KEY = 'bio-lock'
const isNative = () => !!window.Capacitor?.isNativePlatform?.()

export function getLockPrefs() {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null') || { enabled: false, afterMin: 1 } } catch { return { enabled: false, afterMin: 1 } }
}
function setLockPrefs(p) { try { localStorage.setItem(KEY, JSON.stringify(p)) } catch {} }

const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0))
const randomBytes = n => crypto.getRandomValues(new Uint8Array(n))

// { available, reason }
export async function biometryAvailable() {
  try {
    if (isNative()) {
      const r = await BiometricAuth.checkBiometry()
      return { available: !!r.isAvailable, reason: r.isAvailable ? '' : (r.reason || 'Este aparelho não tem digital cadastrada.') }
    }
    if (!window.PublicKeyCredential || !window.isSecureContext) return { available: false, reason: 'Este navegador não permite desbloqueio por digital.' }
    const ok = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
    return { available: ok, reason: ok ? '' : 'Este aparelho não tem digital ou bloqueio de tela configurado.' }
  } catch (e) {
    return { available: false, reason: e?.message || 'Biometria indisponível.' }
  }
}

const friendly = e => {
  const code = e?.code || e?.name
  if (['userCancel', 'appCancel', 'systemCancel', 'NotAllowedError', 'AbortError'].includes(code)) return 'Cancelado.'
  if (code === 'biometryLockout') return 'Muitas tentativas. Desbloqueie o aparelho e tente de novo.'
  if (code === 'biometryNotEnrolled') return 'Nenhuma digital cadastrada no aparelho.'
  if (code === 'InvalidStateError') return 'Este aparelho já está registrado.'
  return e?.message || 'Não foi possível confirmar a digital.'
}

// Ativa: pede a digital uma vez para confirmar (e, no navegador, registra a credencial do aparelho)
export async function enableLock(user, afterMin = 1) {
  try {
    if (isNative()) {
      await BiometricAuth.authenticate({ reason: 'Confirme sua digital para ativar o bloqueio', androidTitle: 'FinançasPro', androidSubtitle: 'Ativar desbloqueio por digital', cancelTitle: 'Cancelar', allowDeviceCredential: true })
      setLockPrefs({ enabled: true, afterMin })
      return { ok: true }
    }
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: randomBytes(32),
        rp: { name: 'FinançasPro', id: location.hostname },
        user: { id: new TextEncoder().encode(String(user.id)).slice(0, 64), name: user.email || 'usuario', displayName: user.email || 'FinançasPro' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        timeout: 60000,
        attestation: 'none',
      },
    })
    setLockPrefs({ enabled: true, afterMin, credId: b64(cred.rawId) })
    return { ok: true }
  } catch (e) {
    return { ok: false, error: friendly(e) }
  }
}

export function disableLock() { setLockPrefs({ ...getLockPrefs(), enabled: false, credId: undefined }) }
export function setLockAfter(afterMin) { setLockPrefs({ ...getLockPrefs(), afterMin }) }

// Pede a digital para desbloquear
export async function unlock() {
  const prefs = getLockPrefs()
  try {
    if (isNative()) {
      await BiometricAuth.authenticate({ reason: 'Desbloquear o FinançasPro', androidTitle: 'FinançasPro', androidSubtitle: 'Use sua digital para entrar', cancelTitle: 'Cancelar', allowDeviceCredential: true })
      return { ok: true }
    }
    await navigator.credentials.get({
      publicKey: {
        challenge: randomBytes(32),
        rpId: location.hostname,
        allowCredentials: prefs.credId ? [{ type: 'public-key', id: unb64(prefs.credId), transports: ['internal'] }] : [],
        userVerification: 'required',
        timeout: 60000,
      },
    })
    return { ok: true }
  } catch (e) {
    return { ok: false, error: friendly(e) }
  }
}
