import React, { useState, useEffect } from 'react'
import { supabase, IS_NATIVE, registerPush, getVapidPublicKey, sendTestPush, lastPushError } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import BackupCard from './BackupCard.jsx'
import AttachmentsRootCard from './AttachmentsRootCard.jsx'
import BrandingCard from './BrandingCard.jsx'
import ThemeCard from './ThemeCard.jsx'
import CategoriesCard from './CategoriesCard.jsx'
import AppVersionCard from './AppVersionCard.jsx'
import DeleteAccountCard from './DeleteAccountCard.jsx'
import AiUsageCard from './AiUsageCard.jsx'
import { biometryAvailable, enableLock, disableLock, getLockPrefs, setLockAfter } from '../lib/biolock.js'

export default function Settings({ user, onLogout, theme: settingsTheme, onToggleTheme: settingsToggleTheme, followSystem = true, onFollowSystem }) {
  const s = makeS()
  const [form, setForm] = useState({
    full_name: '',
    monthly_income_base: '',
    essential_target_pct: 55,
    investment_target_pct: 30,
    leisure_target_pct: 10,
    education_target_pct: 5
  })
  const [saved, setSaved] = useState(false)

  // Notification settings
  const [notif, setNotif] = useState({
    enabled: true,
    alert_day_before: true,
    alert_overdue: true,
    overdue_days: 5,
    alert_cards: true,
    alert_month_summary: true,
    card_alert_days: 3
  })
  const [cardColsMissing, setCardColsMissing] = useState(false)
  const [pushRegistered, setPushRegistered] = useState(false)
  const [pushLoading, setPushLoading] = useState(false)
  const [pushMsg, setPushMsg] = useState('')
  const [testResult, setTestResult] = useState(null)
  const [testing, setTesting] = useState(false)
  const runTest = async () => {
    setTesting(true); setTestResult(null)
    setTestResult(await sendTestPush())
    setTesting(false)
  }
  const [notifSaving, setNotifSaving] = useState(false)
  // Desbloqueio por digital (preferência deste aparelho)
  const [lock, setLock] = useState(() => getLockPrefs())
  const [bio, setBio] = useState({ available: null, reason: '' })
  const [lockMsg, setLockMsg] = useState('')
  const [lockBusy, setLockBusy] = useState(false)
  useEffect(() => { biometryAvailable().then(setBio) }, [])
  const toggleLock = async () => {
    setLockMsg('')
    if (lock.enabled) { disableLock(); setLock(getLockPrefs()); return }
    setLockBusy(true)
    const r = await enableLock(user, lock.afterMin ?? 1)
    setLockBusy(false)
    setLock(getLockPrefs())
    setLockMsg(r.ok ? 'Desbloqueio por digital ativado neste aparelho.' : r.error)
  }


  useEffect(() => {
    supabase.from('user_profiles').select('*').eq('id', user.id).single().then(({ data }) => {
      if (data) setForm(f => ({ ...f, ...data }))
    })

    // Load notification settings
    supabase.from('notification_settings').select('*').eq('user_id', user.id).single().then(({ data }) => {
      if (data) {
        setNotif({ enabled: data.enabled, alert_day_before: data.alert_day_before, alert_overdue: data.alert_overdue, overdue_days: data.overdue_days, alert_cards: data.alert_cards ?? true, card_alert_days: data.card_alert_days ?? 3, alert_month_summary: data.alert_month_summary ?? true })
        if (!('alert_cards' in data)) setCardColsMissing(true)
      }
    })

    // Check if push is already registered on this device
    if ('serviceWorker' in navigator && 'PushManager' in window) {
      navigator.serviceWorker.ready.then(reg => {
        reg.pushManager.getSubscription().then(sub => {
          setPushRegistered(!!sub)
        }).catch(() => {})
      }).catch(() => {})
    }
  }, [user.id])

  const save = async () => {
    await supabase.from('user_profiles').upsert({
      id: user.id,
      full_name: form.full_name,
      monthly_income_base: parseFloat(form.monthly_income_base) || null,
      essential_target_pct: +form.essential_target_pct,
      investment_target_pct: +form.investment_target_pct,
      leisure_target_pct: +form.leisure_target_pct,
      education_target_pct: +form.education_target_pct
    })
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
  }

  const saveNotif = async (updated) => {
    setNotifSaving(true)
    const row = { user_id: user.id, ...updated, updated_at: new Date().toISOString() }
    let { error } = await supabase.from('notification_settings').upsert(row, { onConflict: 'user_id' })
    const missingCol = e => e && (e.code === 'PGRST204' || e.code === '42703')
    if (missingCol(error)) {
      // coluna do resumo do fim do mês ainda não criada: tenta sem ela
      const { alert_month_summary, ...noSummary } = row
      ;({ error } = await supabase.from('notification_settings').upsert(noSummary, { onConflict: 'user_id' }))
      if (missingCol(error)) {
        // colunas dos avisos de fatura ainda não criadas: salva o resto
        const { alert_cards, card_alert_days, ...rest } = noSummary
        await supabase.from('notification_settings').upsert(rest, { onConflict: 'user_id' })
        setCardColsMissing(true)
      }
    }
    setNotifSaving(false)
  }

  const handleNotifChange = (field, value) => {
    const updated = { ...notif, [field]: value }
    setNotif(updated)
    saveNotif(updated)
  }

  const handleRegisterPush = async () => {
    setPushLoading(true)
    const vapidKey = getVapidPublicKey()
    if (!vapidKey) {
      alert('Chave VAPID não configurada. Adicione VAPID_PUBLIC_KEY nas variáveis de ambiente do Vercel.')
      setPushLoading(false)
      return
    }
    const ok = await registerPush(vapidKey)
    setPushRegistered(ok)
    setPushLoading(false)
    setPushMsg(ok ? 'Este aparelho foi registrado no servidor.' : (lastPushError || 'Não foi possível ativar as notificações.'))
  }

  const total = +form.essential_target_pct + +form.investment_target_pct + +form.leisure_target_pct + +form.education_target_pct

  const toggleRow = (label, field, value) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, paddingBottom: 10, borderBottom: `1px solid ${T.border}` }}>
      <span style={{ fontSize: 13, color: T.text }}>{label}</span>
      <label style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', gap: 8 }}>
        <div
          onClick={() => handleNotifChange(field, !value)}
          style={{
            width: 40, height: 22, borderRadius: 11, cursor: 'pointer',
            background: value ? T.green : T.border,
            position: 'relative', transition: 'background .2s'
          }}
        >
          <div style={{
            position: 'absolute', top: 3, left: value ? 21 : 3,
            width: 16, height: 16, borderRadius: '50%',
            background: '#fff', transition: 'left .2s'
          }} />
        </div>
      </label>
    </div>
  )

  const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 520 }}>
      <h2 className="page-title" style={{ fontSize: 20, fontWeight: 700, color: T.text }}>Configurações</h2>

      <div style={s.card}>
        <div style={{ fontSize: 11, color: T.muted2, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 14 }}>Perfil</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <label style={s.label}>Nome</label>
            <input style={s.input} value={form.full_name || ''} onChange={e => setForm({ ...form, full_name: e.target.value })} />
          </div>
          <div>
            <label style={s.label}>Renda base mensal (R$)</label>
            <input style={s.input} type="number" value={form.monthly_income_base || ''} onChange={e => setForm({ ...form, monthly_income_base: e.target.value })} />
          </div>
        </div>
      </div>

      <BrandingCard user={user} />

      {settingsToggleTheme && <ThemeCard theme={settingsTheme} onToggleTheme={settingsToggleTheme} followSystem={followSystem} onFollowSystem={onFollowSystem} />}

      <CategoriesCard user={user} />

      <AppVersionCard />

      <div style={s.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div style={{ fontSize: 11, color: T.muted2, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1 }}>Distribuição %</div>
          <span style={{ ...s.mono, fontSize: 12, color: total === 100 ? T.green : T.red }}>{total}% {total !== 100 ? '⚠️ deve ser 100%' : '✓'}</span>
        </div>
        {[
          ['essential_target_pct', '🏠 Essencial'],
          ['investment_target_pct', '📈 Investimentos'],
          ['leisure_target_pct', '🎉 Lazer'],
          ['education_target_pct', '📚 Educação']
        ].map(([k, l]) => (
          <div key={k} style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
              <label style={{ ...s.label, marginBottom: 0 }}>{l}</label>
              <span style={{ ...s.mono, fontSize: 13, color: T.green }}>{form[k]}%</span>
            </div>
            <input
              type="range" min={0} max={100} value={form[k]}
              onChange={e => setForm({ ...form, [k]: +e.target.value })}
              style={{ width: '100%', accentColor: T.green }}
            />
          </div>
        ))}
      </div>

      <button onClick={save} style={{ ...s.btnP, alignSelf: 'flex-start' }}>
        {saved ? '✓ Salvo!' : 'Salvar configurações'}
      </button>

      {/* Push Notifications section */}
      <div style={s.card}>
        <div style={{ fontSize: 11, color: T.muted2, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 14 }}>
          Notificações Push {notifSaving && <span style={{ color: T.muted, fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}> — salvando...</span>}
        </div>

        {!pushSupported && (
          <div style={{ fontSize: 12, color: T.muted2, background: T.surface2, borderRadius: 8, padding: '10px 12px', marginBottom: 12 }}>
            Seu navegador não suporta notificações push.
          </div>
        )}

        {pushSupported && (
          <>
            {toggleRow('Notificações ativas', 'enabled', notif.enabled)}

            {notif.enabled && (
              <>
                {toggleRow('Avisar 1 dia antes do vencimento (outras despesas)', 'alert_day_before', notif.alert_day_before)}
                {toggleRow('Avisar sobre despesas atrasadas', 'alert_overdue', notif.alert_overdue)}

                {notif.alert_overdue && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, paddingBottom: 10, borderBottom: `1px solid ${T.border}` }}>
                    <span style={{ fontSize: 13, color: T.text }}>Por quantos dias avisar atraso</span>
                    <select
                      value={notif.overdue_days}
                      onChange={e => handleNotifChange('overdue_days', +e.target.value)}
                      style={{ ...s.input, width: 'auto', padding: '6px 10px' }}
                    >
                      {[1, 2, 3, 4, 5].map(d => (
                        <option key={d} value={d}>{d} {d === 1 ? 'dia' : 'dias'}</option>
                      ))}
                    </select>
                  </div>
                )}

                {toggleRow('Avisar vencimento das faturas de cartão', 'alert_cards', notif.alert_cards)}
                {notif.alert_cards && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, paddingTop: 10, paddingBottom: 10, borderBottom: `1px solid ${T.border}` }}>
                    <span style={{ fontSize: 13, color: T.text }}>Quantos dias antes<span style={{ display: 'block', fontSize: 11, color: T.muted }}>e outro aviso no dia, com o valor da fatura</span></span>
                    <select
                      value={notif.card_alert_days}
                      onChange={e => handleNotifChange('card_alert_days', +e.target.value)}
                      style={{ ...s.input, width: 'auto', padding: '6px 10px' }}
                    >
                      {[1, 2, 3, 5, 7].map(d => <option key={d} value={d}>{d} {d === 1 ? 'dia' : 'dias'}</option>)}
                    </select>
                  </div>
                )}

                {toggleRow('Resumo no último dia do mês', 'alert_month_summary', notif.alert_month_summary)}
                <div style={{ fontSize: 11.5, color: T.muted, padding: '0 0 10px', lineHeight: 1.45 }}>De manhã, no último dia do mês: o que já está planejado para o mês seguinte (receitas, despesas, sobra) e as primeiras contas a vencer.</div>
                {cardColsMissing && (
                  <div style={{ fontSize: 11, color: T.yellow, marginTop: 8 }}>Para salvar as preferências de fatura, rode o arquivo supabase/2026-11-avisos-faturas.sql no Supabase. Até lá vale o padrão: 3 dias antes e no dia.</div>
                )}

                <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {typeof Notification !== 'undefined' && Notification.permission === 'denied' && (
                    <div style={{ fontSize: 12, color: T.red }}>As notificações estão bloqueadas para este site no navegador. Libere em: ícone de cadeado ao lado do endereço → Notificações → Permitir.</div>
                  )}
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button onClick={handleRegisterPush} disabled={pushLoading} style={{ ...s.btnS, opacity: pushLoading ? .6 : 1 }}>
                      {pushLoading ? 'Ativando...' : pushRegistered ? 'Reativar neste dispositivo' : 'Ativar notificações neste dispositivo'}
                    </button>
                    <button onClick={runTest} disabled={testing} style={{ ...s.btnS, opacity: testing ? .6 : 1 }}>
                      {testing ? 'Enviando...' : 'Enviar notificação de teste'}
                    </button>
                  </div>
                  {pushMsg && <div style={{ fontSize: 12, color: pushRegistered ? T.green : T.red }}>{pushMsg}</div>}
                  {testResult && (
                    <div style={{ fontSize: 12, background: T.surface2, borderRadius: 8, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <b style={{ color: testResult.ok ? T.green : T.yellow }}>{testResult.ok ? '✓ Notificação enviada. Ela deve aparecer em alguns segundos.' : '⚠️ A notificação não foi enviada.'}</b>
                      {(testResult.steps || []).map((st, i) => <span key={i} style={{ color: T.muted2 }}>• {st}</span>)}
                    </div>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </div>

      <BackupCard user={user} />
      <AttachmentsRootCard />

      <div style={s.card}>
        <div style={{ fontSize: 11, color: T.muted2, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 }}>Segurança</div>
        {bio.available === false ? (
          <div style={{ fontSize: 12, color: T.muted2 }}>Desbloqueio por digital indisponível: {bio.reason}</div>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: `1px solid ${T.border}` }}>
              <span style={{ fontSize: 13, color: T.text }}>Desbloquear com digital<span style={{ display: 'block', fontSize: 11, color: T.muted }}>Vale só para este aparelho</span></span>
              <button onClick={toggleLock} disabled={lockBusy || bio.available === null} role="switch" aria-checked={!!lock.enabled} style={{
                width: 44, height: 24, borderRadius: 12, border: 'none', cursor: 'pointer', position: 'relative', flexShrink: 0,
                background: lock.enabled ? T.green : T.border, opacity: lockBusy ? 0.6 : 1, transition: 'background .2s',
              }}>
                <span style={{ position: 'absolute', top: 3, left: lock.enabled ? 23 : 3, width: 18, height: 18, borderRadius: '50%', background: '#fff', transition: 'left .2s' }} />
              </button>
            </div>
            {lock.enabled && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 0' }}>
                <span style={{ fontSize: 13, color: T.text }}>Pedir a digital ao voltar ao app</span>
                <select value={lock.afterMin ?? 1} onChange={e => { setLockAfter(+e.target.value); setLock(getLockPrefs()) }} style={{ ...s.input, width: 'auto', padding: '6px 10px' }}>
                  <option value={0}>Sempre</option>
                  <option value={1}>Após 1 minuto fora</option>
                  <option value={5}>Após 5 minutos fora</option>
                  <option value={15}>Após 15 minutos fora</option>
                </select>
              </div>
            )}
            {lockMsg && <div style={{ fontSize: 12, color: lock.enabled ? T.green : T.red, marginTop: 6 }}>{lockMsg}</div>}
          </>
        )}
      </div>

      <AiUsageCard user={user} />


      {IS_NATIVE && onLogout && (
        <button onClick={onLogout} style={{ ...s.btnS, alignSelf: 'flex-start', color: T.red, borderColor: T.red + '44' }}>
          🚪 Sair da conta
        </button>
      )}

      <DeleteAccountCard user={user} onLogout={onLogout} />
    </div>
  )
}
