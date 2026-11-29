import React, { useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { useBranding } from '../lib/branding.js'
import { signInWithGoogle } from '../lib/googleAuth.js'

export default function AuthScreen({ onAuth }) {
  const s = makeS()
  const brand = useBranding()
  const [tab, setTab] = useState('login')
  const [form, setForm] = useState({ email: '', password: '', name: '' })
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')

  const handleGoogle = async () => {
    setLoading(true); setErr('')
    try { await signInWithGoogle() }
    catch (e) { setErr(/provider is not enabled|Unsupported provider/i.test(e?.message || '') ? 'O login com Google ainda não foi ativado no Supabase.' : (e?.message || 'Não consegui abrir o Google.')) }
    setLoading(false)
  }

  const handleReset = async () => {
    if (!form.email) { setErr('Informe seu e-mail.'); return }
    setLoading(true); setErr('')
    const { error } = await supabase.auth.resetPasswordForEmail(form.email, {
      redirectTo: 'https://minhas-financas-wine-sigma.vercel.app'
    })
    if (error) { setErr(error.message) } else {
      setErr('✅ Link de recuperação enviado! Verifique seu e-mail.')
    }
    setLoading(false)
  }

  const handle = async () => {
    if (!form.email || !form.password) { setErr('Preencha e-mail e senha.'); return }
    setLoading(true); setErr('')
    try {
      let error, data
      if (tab === 'login') {
        ({ data, error } = await supabase.auth.signInWithPassword({ email: form.email, password: form.password }))
      } else {
        ({ data, error } = await supabase.auth.signUp({ email: form.email, password: form.password, options: { data: { full_name: form.name } } }))
      }
      if (error) throw error
      if (tab === 'register') {
        if (data?.user && !data?.session) {
          setErr('✅ Conta criada! Verifique seu e-mail para confirmar e depois faça login.')
          setLoading(false)
          return
        }
      }
      if (data?.user) onAuth(data.user)
    } catch (e) {
      var msg = e?.message || e?.error_description || e?.msg
      if (!msg || msg === '{}' || msg === 'undefined') {
        msg = 'Erro ao conectar. Verifique sua conexão e tente novamente.'
      }
      setErr(msg)
    }
    setLoading(false)
  }

  return (
    <div style={{ ...s.page, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ width: '100%', maxWidth: 400 }}>
        <div style={{ textAlign: 'center', marginBottom: 28 }}>
          {brand.customLogo ? <img src={brand.logo} alt="" style={{ width: 64, height: 64, borderRadius: 16, objectFit: 'cover', marginBottom: 8 }} /> : <div style={{ fontSize: 40, marginBottom: 8 }}>💰</div>}
          <h1 style={{ fontSize: 24, fontWeight: 700, color: '#fff' }}>{brand.name}</h1>
          <p style={{ color: T.muted2, fontSize: 13, marginTop: 4 }}>Gestão financeira pessoal</p>
        </div>
        <div style={s.card}>
          <div style={{ display: 'flex', background: T.surface2, borderRadius: 8, padding: 4, marginBottom: 20 }}>
            {tab !== 'reset' && ['login', 'register'].map(t => (
              <button
                key={t}
                onClick={() => { setTab(t); setErr('') }}
                style={{
                  flex: 1, padding: '8px 0', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer',
                  background: tab === t ? T.green : 'transparent',
                  color: tab === t ? '#0f1117' : T.muted2,
                  border: 'none'
                }}
              >
                {t === 'login' ? 'Entrar' : 'Criar conta'}
              </button>
            ))}
          </div>

          {tab !== 'reset' && (
            <>
              <button onClick={handleGoogle} disabled={loading} style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '11px 14px', borderRadius: 8, border: `1px solid ${T.border}`, background: '#fff', color: '#1f1f1f', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', opacity: loading ? .6 : 1 }}>
                <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
                Continuar com Google
              </button>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '14px 0', color: T.muted, fontSize: 12 }}>
                <span style={{ flex: 1, height: 1, background: T.border }} />ou com e-mail e senha<span style={{ flex: 1, height: 1, background: T.border }} />
              </div>
            </>
          )}

          {tab === 'reset' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p style={{ fontSize: 13, color: T.muted2, marginBottom: 4 }}>Informe seu e-mail e enviaremos um link para redefinir sua senha.</p>
              <div>
                <label style={s.label}>E-mail</label>
                <input
                  style={{ ...s.input, boxSizing: 'border-box' }} type="email" placeholder="seu@email.com"
                  value={form.email} onChange={e => setForm({ ...form, email: e.target.value })}
                  onKeyDown={e => e.key === 'Enter' && handleReset()}
                />
              </div>
              {err && (
                <div style={{ color: err.startsWith('✅') ? T.green : T.red, fontSize: 12, background: err.startsWith('✅') ? 'rgba(62,207,142,.1)' : 'rgba(248,113,113,.1)', padding: '8px 12px', borderRadius: 6 }}>
                  {err}
                </div>
              )}
              <button onClick={handleReset} disabled={loading} style={{ ...s.btnP, width: '100%', opacity: loading ? .6 : 1 }}>
                {loading ? 'Enviando...' : 'Enviar link de recuperação'}
              </button>
              <button onClick={() => { setTab('login'); setErr('') }} style={{ background: 'none', border: 'none', color: T.muted2, fontSize: 12, cursor: 'pointer', textAlign: 'center', textDecoration: 'underline' }}>
                ← Voltar ao login
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {tab === 'register' && (
                <div>
                  <label style={s.label}>Nome</label>
                  <input style={{ ...s.input, boxSizing: 'border-box' }} placeholder="Seu nome" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
                </div>
              )}
              <div>
                <label style={s.label}>E-mail</label>
                <input style={{ ...s.input, boxSizing: 'border-box' }} type="email" placeholder="seu@email.com" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} />
              </div>
              <div>
                <label style={s.label}>Senha</label>
                <input
                  style={{ ...s.input, boxSizing: 'border-box' }} type="password" placeholder="••••••••"
                  value={form.password} onChange={e => setForm({ ...form, password: e.target.value })}
                  onKeyDown={e => e.key === 'Enter' && handle()}
                />
              </div>
              {tab === 'login' && (
                <div style={{ textAlign: 'right', marginTop: -4 }}>
                  <button onClick={() => { setTab('reset'); setErr('') }} style={{ background: 'none', border: 'none', color: T.muted2, fontSize: 12, cursor: 'pointer', textDecoration: 'underline' }}>
                    Esqueceu a senha?
                  </button>
                </div>
              )}
              {err && (
                <div style={{ color: err.startsWith('✅') ? T.green : T.red, fontSize: 12, background: err.startsWith('✅') ? 'rgba(62,207,142,.1)' : 'rgba(248,113,113,.1)', padding: '8px 12px', borderRadius: 6 }}>
                  {err}
                </div>
              )}
              <button onClick={handle} disabled={loading} style={{ ...s.btnP, width: '100%', opacity: loading ? .6 : 1 }}>
                {loading ? 'Aguarde...' : tab === 'login' ? 'Entrar' : 'Criar conta'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
