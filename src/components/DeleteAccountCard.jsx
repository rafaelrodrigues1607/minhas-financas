import React, { useEffect, useState } from 'react'
import { supabase, API_BASE } from '../lib/supabase.js'
import { T, makeS, isNew } from '../lib/theme.js'

// Configurações → Excluir conta (no fim da página). Mostra qual conta está logada, pede o e-mail dela
// digitado e a confirmação; o servidor confere de novo e só apaga a conta da sessão.
export default function DeleteAccountCard({ user, onLogout }) {
  const s = makeS()
  const novo = isNew()
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [ok, setOk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [recent, setRecent] = useState(true)
  const account = user?.email || ''
  const matches = email.trim().toLowerCase() === account.toLowerCase() && !!account

  useEffect(() => {
    if (!open) return
    supabase.auth.getUser().then(({ data }) => {
      const t = data?.user?.last_sign_in_at ? new Date(data.user.last_sign_in_at).getTime() : 0
      setRecent(Date.now() - t < 10 * 60000)
    })
  }, [open])

  const run = async () => {
    if (!matches || !ok || busy) return
    setBusy(true); setErr(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (session?.user?.id !== user.id) throw Object.assign(new Error('A conta logada mudou. Recarregue o app.'), {})
      const r = await fetch(`${API_BASE}/api/account?action=delete`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ confirm_email: email.trim() }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setErr({ text: j.error || `Falha (${r.status})`, reauth: j.code === 'REAUTH' }); setBusy(false); return }
      // limpa o que ficou guardado neste aparelho sobre a conta
      try { for (const k of Object.keys(localStorage)) if (k.includes(user.id) || ['branding', 'branding-uid', 'update-skip'].includes(k)) localStorage.removeItem(k) } catch {}
      await supabase.auth.signOut().catch(() => {})
      alert('Sua conta foi excluída.')
      window.location.replace(window.location.pathname)
    } catch (e) { setErr({ text: e.message }); setBusy(false) }
  }

  const title = novo ? { fontSize: 13, fontWeight: 600, color: T.red } : { fontSize: 11, color: T.red, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1 }
  const btn2 = novo ? { background: T.bg, color: T.text, border: 'none', borderRadius: 12, padding: '9px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' } : s.btnS

  return (
    <div style={{ ...s.card, border: `1px solid ${T.red}33` }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <div>
          <div style={title}>Excluir conta</div>
          {!open && <div style={{ fontSize: 12, color: T.muted, marginTop: 4 }}>Apaga todos os seus dados do FinançasPro e o seu login. Não dá para desfazer.</div>}
        </div>
        <button onClick={() => { setOpen(o => !o); setErr(null) }} style={btn2}>{open ? 'Cancelar' : 'Excluir…'}</button>
      </div>

      {open && (
        <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ background: T.red + '12', borderRadius: 12, padding: '10px 12px', fontSize: 13, color: T.text, lineHeight: 1.5 }}>
            Conta que será excluída: <b>{account}</b>
            <div style={{ fontSize: 12, color: T.muted2, marginTop: 4 }}>
              Some tudo desta conta: lançamentos, cartões e faturas, recorrentes, orçamento, investimentos, metas e projetos, patrimônio (bens, custos, histórico do valor e a lista de documentos), notificações e pendências, categorias, configurações e o login.
              Os arquivos no seu Google Drive (backups, comprovantes e documentos dos bens) continuam lá; o acesso do app ao Drive é desfeito.
            </div>
          </div>
          <div style={{ fontSize: 12.5, color: T.muted2 }}>Antes, se quiser guardar uma cópia, use <b>Baixar meus dados</b> no cartão de Backup.</div>
          {!recent && <div style={{ fontSize: 12.5, color: T.yellow }}>Por segurança, a exclusão só vale até 10 minutos depois de entrar. Saia e entre de novo nesta conta antes de excluir.</div>}
          <label style={{ fontSize: 12.5, color: T.muted2 }}>Digite o e-mail desta conta para confirmar</label>
          <input value={email} onChange={e => setEmail(e.target.value)} placeholder={account} autoComplete="off" autoCapitalize="none" style={{ ...s.input, boxSizing: 'border-box' }} />
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, color: T.text, cursor: 'pointer' }}>
            <input type="checkbox" checked={ok} onChange={e => setOk(e.target.checked)} style={{ marginTop: 3 }} />
            Entendo que todos os dados desta conta serão apagados para sempre.
          </label>
          {err && <div style={{ fontSize: 12.5, color: T.red }}>{err.text}</div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button onClick={run} disabled={!matches || !ok || busy} style={{ background: T.red, color: '#fff', border: 'none', borderRadius: 12, padding: '10px 16px', fontSize: 14, fontWeight: 600, cursor: matches && ok ? 'pointer' : 'not-allowed', opacity: matches && ok && !busy ? 1 : 0.45, fontFamily: 'inherit' }}>
              {busy ? 'Excluindo…' : 'Excluir minha conta para sempre'}
            </button>
            {(err?.reauth || !recent) && onLogout && <button onClick={onLogout} style={btn2}>Sair para entrar de novo</button>}
          </div>
        </div>
      )}
    </div>
  )
}
