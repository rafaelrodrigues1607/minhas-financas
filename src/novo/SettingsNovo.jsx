import React, { useState, useEffect } from 'react'
import { usePageBlocks, BlocksEditor } from './PageBlocks.jsx'
import { supabase, IS_NATIVE, registerPush, getVapidPublicKey, sendTestPush, lastPushError } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import BackupCard from './BackupCardNovo.jsx'
import AttachmentsRootCard from '../components/AttachmentsRootCard.jsx'
import BrandingCard from '../components/BrandingCard.jsx'
import ThemeCard from '../components/ThemeCard.jsx'
import UiToggle from './UiToggle.jsx'
import CategoriesCard from '../components/CategoriesCard.jsx'
import { GROUPS, DEFAULT_TARGETS, targetsOf } from '../lib/incomeGroups.js'
import AppVersionCard from '../components/AppVersionCard.jsx'
import ScreenOrderEditor from './ScreenOrderEditor.jsx'
import { useBottomTabs, MAX_TABS, TAB_LABEL } from '../lib/bottomTabs.js'
import DeleteAccountCard from '../components/DeleteAccountCard.jsx'
import AiUsageCard from '../components/AiUsageCard.jsx'
import SupabasePlanCard from './SupabasePlanCard.jsx'
import AiModelCard from './AiModelCard.jsx'
import { ui, Switch } from './estilosNovo.jsx'
import { biometryAvailable, enableLock, disableLock, getLockPrefs, setLockAfter } from '../lib/biolock.js'

// Configurações no visual novo (o clássico continua em components/Settings.jsx)
const SET_BLOCKS = [['conta', 'Conta'], ['aparencia', 'Aparência'], ['financas', 'Finanças'], ['notificacoes', 'Notificações'], ['dados', 'Dados e Google Drive'], ['plano', 'Planos gratuitos'], ['sobre', 'Sobre o app']].map(([id, label]) => ({ id, label }))
export default function SettingsNovo({ user, onLogout, theme: settingsTheme, onToggleTheme: settingsToggleTheme, followSystem = true, onFollowSystem, uiMode, onToggleUi, navigate, navParams, visible }) {
  const blocks = usePageBlocks('configuracoes', SET_BLOCKS)
  const { s, box, title, primary, ghost } = ui()
  const card = { ...box(), padding: 18 }
  const inputS = { ...s.input, borderRadius: 12 }
  const selectS = { ...inputS, width: 'auto', padding: '8px 12px' }
  const [form, setForm] = useState({
    full_name: '',
    monthly_income_base: '',
    essential_target_pct: 55,
    investment_target_pct: 30,
    leisure_target_pct: 10,
    education_target_pct: 5
  })
  const [saved, setSaved] = useState(false)
  const [ordering, setOrdering] = useState(false)   // editor da ordem das telas aberto
  const screenOrder = useBottomTabs()
  // só um bloco aberto por vez; ao sair e voltar, todos começam fechados
  const [openSec, setOpenSec] = useState([])
  useEffect(() => { try { localStorage.removeItem('settings-open') } catch {} }, [])
  // a tela fica montada em segundo plano: ao sair dela, fecha todos os blocos
  useEffect(() => { if (visible === false) setOpenSec([]) }, [visible])
  // vindo de uma notificação (ex.: falha no backup): abre o grupo certo e rola até ele
  useEffect(() => {
    const sec = navParams?.section
    if (!sec) return
    setOpenSec([sec])
    setTimeout(() => document.getElementById('sec-' + sec)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150)
  }, [navParams?.at]) // eslint-disable-line react-hooks/exhaustive-deps
  const toggleSec = id => setOpenSec(l => l.includes(id) ? [] : [id])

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
      education_target_pct: +form.education_target_pct,
      // as metas antigas acompanham as novas (Essencial; Investimentos = Objetivos + Aposentadoria)
      ...(form.income_targets ? { essential_target_pct: tg.essencial, investment_target_pct: tg.objetivos + tg.aposentadoria, leisure_target_pct: tg.livre, education_target_pct: tg.educacao } : {}),
    })
    if (form.income_targets) {
      const { error } = await supabase.from('user_profiles').update({ income_targets: tg }).eq('id', user.id)
      if (error) { alert(/income_targets/.test(error.message) ? 'Falta rodar o script supabase/2026-11-grupos-da-renda.sql no Supabase para salvar as metas da renda.' : 'Não consegui salvar as metas: ' + error.message); return }
    }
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

  const tg = targetsOf(form)
  const total = GROUPS.reduce((a, g) => a + Number(tg[g.id] || 0), 0)

  const toggleRow = (label, field, value) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 0', borderTop: `1px solid ${T.border}` }}>
      <span style={{ fontSize: 14, color: T.text }}>{label}</span>
      <Switch on={value} onChange={v => handleNotifChange(field, v)} label={label} />
    </div>
  )

  const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window

  // Grupos que abrem e fecham (o que fica aberto é lembrado neste aparelho)
  const sec = (id, icon, label, summary, children) => {
    const on = openSec.includes(id)
    return (
      <>
        <button id={'sec-' + id} onClick={() => toggleSec(id)} aria-expanded={on} style={{ ...box(), padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 12, border: 'none', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left', width: '100%' }}>
          <span style={{ width: 38, height: 38, borderRadius: 12, background: T.brand + '1a', display: 'grid', placeItems: 'center', fontSize: 18, flexShrink: 0 }} aria-hidden="true">{icon}</span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 15, fontWeight: 600, color: T.text }}>{label}</span>
            <span style={{ display: 'block', fontSize: 12.5, color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{summary}</span>
          </span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={T.muted} strokeWidth="2.2" strokeLinecap="round" style={{ transform: on ? 'rotate(180deg)' : 'none', transition: 'transform .15s', flexShrink: 0 }}><path d="m6 9 6 6 6-6" /></svg>
        </button>
        {on && <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingLeft: 8, borderLeft: `2px solid ${T.brand}33`, marginLeft: 18 }}>{children}</div>}
      </>
    )
  }
  const themeLabel = followSystem ? 'Segue o tema do celular' : settingsTheme === 'dark' ? 'Tema escuro' : 'Tema claro'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 520 }}>
      <h2 className="page-title" style={{ fontSize: 20, fontWeight: 700, color: T.text }}>Configurações</h2>

      {blocks.render({
        conta: (<>
      {sec('conta', '👤', 'Conta', [form.full_name || 'Perfil', form.monthly_income_base ? `renda base R$ ${Number(form.monthly_income_base).toLocaleString('pt-BR')}` : null, 'segurança'].filter(Boolean).join(' · '), <>
          <div style={card}>
            <div style={{ ...title, marginBottom: 14 }}>Perfil</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={s.label}>Nome</label>
                <input style={inputS} value={form.full_name || ''} onChange={e => setForm({ ...form, full_name: e.target.value })} />
              </div>
              <div>
                <label style={s.label}>Renda base mensal (R$)</label>
                <input style={inputS} type="number" value={form.monthly_income_base || ''} onChange={e => setForm({ ...form, monthly_income_base: e.target.value })} />
              </div>
            </div>
          </div>
          <button onClick={save} style={{ ...primary, alignSelf: 'flex-start' }}>
            {saved ? '✓ Salvo' : 'Salvar configurações'}
          </button>
          <div style={card}>
            <div style={{ ...title, marginBottom: 6 }}>Segurança</div>
            {bio.available === false ? (
              <div style={{ fontSize: 12, color: T.muted2 }}>Desbloqueio por digital indisponível: {bio.reason}</div>
            ) : (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '12px 0' }}>
                  <span style={{ fontSize: 14, color: T.text }}>Desbloquear com digital<span style={{ display: 'block', fontSize: 11, color: T.muted }}>Vale só para este aparelho</span></span>
                  <Switch on={lock.enabled} onChange={toggleLock} disabled={lockBusy || bio.available === null} label="Desbloquear com digital" />
                </div>
                {lock.enabled && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '12px 0', borderTop: `1px solid ${T.border}` }}>
                    <span style={{ fontSize: 14, color: T.text }}>Pedir a digital ao voltar ao app</span>
                    <select value={lock.afterMin ?? 1} onChange={e => { setLockAfter(+e.target.value); setLock(getLockPrefs()) }} style={selectS}>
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
      </>)}
        </>),
        aparencia: (<>
      {sec('aparencia', '🎨', 'Aparência', `${themeLabel} · visual · nome e logo · ordem das telas`, <>
        {settingsToggleTheme && <ThemeCard theme={settingsTheme} onToggleTheme={settingsToggleTheme} followSystem={followSystem} onFollowSystem={onFollowSystem} />}
        {onToggleUi && <div style={card}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 600, color: T.text }}>Visual do app</div>
              <div style={{ fontSize: 13, color: T.muted, marginTop: 2, lineHeight: 1.45 }}>Você está no visual novo. Desligue para voltar ao clássico (de sempre). A escolha fica salva neste celular/computador; nos outros aparelhos, troque lá também.</div>
            </div>
            <UiToggle mode={uiMode} onToggle={onToggleUi} />
          </div>
        </div>}
        <BrandingCard user={user} />
        <div style={card}>
          {ordering ? <ScreenOrderEditor scroll={false} onClose={() => setOrdering(false)} /> : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={title}>Ordem das telas</div>
                <div style={{ fontSize: 12.5, color: T.muted, marginTop: 4, lineHeight: 1.45 }}>Na barra de baixo: <b style={{ color: T.text, fontWeight: 600 }}>{screenOrder.slice(0, MAX_TABS).map(id => TAB_LABEL[id]).join(', ')}</b>. As outras ficam no menu Mais.</div>
              </div>
              <button onClick={() => setOrdering(true)} style={{ ...ghost, flexShrink: 0 }}>Ordenar</button>
            </div>
          )}
        </div>
      </>)}
        </>),
        financas: (<>
      {sec('financas', '📊', 'Finanças', `Categorias e empregadores · metas da renda ${GROUPS.map(g => tg[g.id]).join('/')}`, <>
        <CategoriesCard user={user} />
          <div style={card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <div style={title}>Metas da renda</div>
              <span style={{ ...s.mono, fontSize: 12, color: total === 100 ? T.green : T.red }}>{total}%{total !== 100 ? ' · precisa somar 100%' : ''}</span>
            </div>
            <div style={{ fontSize: 12, color: T.muted, marginBottom: 14 }}>Quanto da renda vai para cada grupo. Padrão do método Me Poupe!: 55 · 20 · 10 · 10 · 5. O grupo de cada categoria fica em "Categorias e empregadores".</div>
            {GROUPS.map(g => (
              <div key={g.id} style={{ marginBottom: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                  <label style={{ fontSize: 14, color: T.text, display: 'flex', alignItems: 'center', gap: 8 }}><span style={{ width: 8, height: 8, borderRadius: 999, background: g.color }} />{g.label}</label>
                  <span style={{ ...s.mono, fontSize: 14, color: T.text }}>{tg[g.id]}%</span>
                </div>
                <div style={{ fontSize: 11.5, color: T.muted, marginBottom: 4 }}>{g.hint}</div>
                <input type="range" min={0} max={100} value={tg[g.id]} aria-label={`Meta ${g.label}`}
                  onChange={e => setForm({ ...form, income_targets: { ...tg, [g.id]: +e.target.value } })}
                  style={{ width: '100%', accentColor: g.color }} />
              </div>
            ))}
            <button onClick={() => setForm({ ...form, income_targets: { ...DEFAULT_TARGETS } })} style={{ background: 'none', border: 'none', color: T.muted, fontSize: 12.5, cursor: 'pointer', padding: 0, fontFamily: 'inherit' }}>Voltar ao padrão 55 · 20 · 10 · 10 · 5</button>
          </div>
          <button onClick={save} style={{ ...primary, alignSelf: 'flex-start' }}>
            {saved ? '✓ Salvo' : 'Salvar configurações'}
          </button>
      </>)}
        </>),
        notificacoes: (<>
      {sec('notificacoes', '🔔', 'Notificações', !pushSupported ? 'Não disponíveis neste aparelho' : notif.enabled ? 'Ativas · vencimentos, faturas, orçamento, fim do mês' : 'Desligadas', <>
        {navigate && (
          <button onClick={() => navigate('notifications', { tab: 'config' })} style={{ ...card, display: 'flex', alignItems: 'center', gap: 12, border: 'none', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left', width: '100%' }}>
            <span style={{ flex: 1 }}><span style={{ display: 'block', fontSize: 14.5, fontWeight: 600, color: T.text }}>Gerenciar avisos e textos</span><span style={{ display: 'block', fontSize: 12.5, color: T.muted, marginTop: 2 }}>Cada tipo de aviso, quando chega, o texto de cada um e o histórico.</span></span>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={T.muted} strokeWidth="2.2" strokeLinecap="round"><path d="m9 18 6-6-6-6" /></svg>
          </button>
        )}
          {/* Push Notifications section */}
          <div style={card}>
            <div style={{ ...title, marginBottom: 14 }}>
              Notificações push {notifSaving && <span style={{ fontWeight: 400 }}> · salvando…</span>}
            </div>

            {!pushSupported && (
              <div style={{ fontSize: 12, color: T.muted2, background: T.bg, borderRadius: 12, padding: '10px 12px', marginBottom: 12 }}>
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
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 0', borderTop: `1px solid ${T.border}` }}>
                        <span style={{ fontSize: 14, color: T.text }}>Por quantos dias avisar atraso</span>
                        <select
                          value={notif.overdue_days}
                          onChange={e => handleNotifChange('overdue_days', +e.target.value)}
                          style={selectS}
                        >
                          {[1, 2, 3, 4, 5].map(d => (
                            <option key={d} value={d}>{d} {d === 1 ? 'dia' : 'dias'}</option>
                          ))}
                        </select>
                      </div>
                    )}

                    {toggleRow('Avisar vencimento das faturas de cartão', 'alert_cards', notif.alert_cards)}
                    {notif.alert_cards && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '12px 0', borderTop: `1px solid ${T.border}` }}>
                        <span style={{ fontSize: 14, color: T.text }}>Quantos dias antes<span style={{ display: 'block', fontSize: 11, color: T.muted }}>e outro aviso no dia, com o valor da fatura</span></span>
                        <select
                          value={notif.card_alert_days}
                          onChange={e => handleNotifChange('card_alert_days', +e.target.value)}
                          style={selectS}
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
                        <button onClick={handleRegisterPush} disabled={pushLoading} style={{ ...ghost, fontSize: 13, background: T.bg, boxShadow: 'none', opacity: pushLoading ? .6 : 1 }}>
                          {pushLoading ? 'Ativando...' : pushRegistered ? 'Reativar neste dispositivo' : 'Ativar notificações neste dispositivo'}
                        </button>
                        <button onClick={runTest} disabled={testing} style={{ ...ghost, fontSize: 13, background: T.bg, boxShadow: 'none', opacity: testing ? .6 : 1 }}>
                          {testing ? 'Enviando...' : 'Enviar notificação de teste'}
                        </button>
                      </div>
                      {pushMsg && <div style={{ fontSize: 12, color: pushRegistered ? T.green : T.red }}>{pushMsg}</div>}
                      {testResult && (
                        <div style={{ fontSize: 12, background: T.bg, borderRadius: 12, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 4 }}>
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
      </>)}
        </>),
        dados: (<>
      {sec('dados', '☁️', 'Dados e Google Drive', 'Backup, baixar meus dados e pasta dos comprovantes', <>
        <BackupCard user={user} />
        <AttachmentsRootCard />
      </>)}
        </>),
        plano: (<>
      {sec('plano', '🛡️', 'Planos gratuitos', 'Supabase e Vercel: riscos, limites e como o app está', <>
        <SupabasePlanCard user={user} />
      </>)}
        </>),
        sobre: (<>
      {sec('sobre', 'ℹ️', 'Sobre o app', 'Versão, modelo e uso da IA', <>
        <AppVersionCard />
        <AiModelCard user={user} />
        <AiUsageCard user={user} />
      </>)}
        </>),
      })}
      <BlocksEditor layout={blocks} />

      {IS_NATIVE && onLogout && (
        <button onClick={onLogout} style={{ ...ghost, alignSelf: 'flex-start', color: T.red }}>Sair da conta</button>
      )}

      <div style={{ marginTop: 10 }}>
        <DeleteAccountCard user={user} onLogout={onLogout} />
      </div>
    </div>
  )
}
