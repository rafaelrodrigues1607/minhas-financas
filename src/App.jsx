import React, { useState, useEffect, useRef } from 'react'
import { supabase, IS_NATIVE, registerPush, getVapidPublicKey } from './lib/supabase.js'
import { T, applyTheme, makeS } from './lib/theme.js'
import AuthScreen from './components/AuthScreen.jsx'
import Sidebar from './components/Sidebar.jsx'
import MobileNav, { MOBILE_BAR_H } from './components/MobileNav.jsx'
import Dashboard from './components/Dashboard.jsx'
import Transactions from './components/Transactions.jsx'
import Investments from './components/Investments.jsx'
import Cards from './components/Cards.jsx'
import Goals from './components/Goals.jsx'
import Budget from './components/Budget.jsx'
import Reports from './components/Reports.jsx'
import Settings from './components/Settings.jsx'
import LockScreen from './components/LockScreen.jsx'
import { getLockPrefs } from './lib/biolock.js'
import { applyBrandingToDocument, loadBranding } from './lib/branding.js'
import { pushScreen, onScreenBack } from './lib/backstack.js'
import UpdateBanner from './components/UpdateBanner.jsx'
import { listenNativeOAuth, isOAuthPopup } from './lib/googleAuth.js'
// Visual novo: páginas e peças próprias em src/novo (as do clássico não são alteradas)
import BottomTabs, { BOTTOM_TABS_H } from './novo/BottomTabs.jsx'
import TopBarNovo, { MenuNovo, TOPBAR_NOVO_H } from './novo/TopBarNovo.jsx'
import SidebarNovo, { SIDEBAR_NOVO_W } from './novo/SidebarNovo.jsx'
import { NAV } from './lib/constants.js'
import UiToggle from './novo/UiToggle.jsx'
import TransactionsNovo from './novo/TransactionsNovo.jsx'
import DashboardNovo from './novo/DashboardNovo.jsx'
import CardsNovo from './novo/CardsNovo.jsx'
import BudgetNovo from './novo/BudgetNovo.jsx'
import ReportsNovo from './novo/ReportsNovo.jsx'
import SettingsNovo from './novo/SettingsNovo.jsx'
import NotificationBell from './components/NotificationBell.jsx'
import NotificationsNovo from './novo/NotificationsNovo.jsx'
import PlanningNovo from './novo/PlanningNovo.jsx'
import PatrimonyNovo from './novo/PatrimonyNovo.jsx'
import { openNotification } from './lib/notifCenter.js'

const screens = {
  dashboard: Dashboard,
  transactions: Transactions,
  cards: Cards,
  investments: Investments,
  goals: Goals,
  budget: Budget,
  reports: Reports,
  settings: Settings,
  notifications: NotificationsNovo,   // central de notificações (mesma tela nos dois visuais)
}
// versões do visual novo de cada tela (src/novo); as do clássico ficam intactas em src/components
const screensNovo = { dashboard: DashboardNovo, transactions: TransactionsNovo, cards: CardsNovo, investments: PatrimonyNovo, goals: PlanningNovo, budget: BudgetNovo, reports: ReportsNovo, settings: SettingsNovo, notifications: NotificationsNovo }

applyBrandingToDocument() // nome/logo escolhidos em Configurações (cópia no aparelho)

export default function App() {
  const [user, setUser] = useState(null)
  const [booting, setBooting] = useState(true)
  const [active, setActive] = useState('dashboard')
  const [mounted, setMounted] = useState({ dashboard: true })
  const [navParams, setNavParams] = useState(null)
  // Navegação entre abas com parâmetros (ex.: Transações → fatura do cartão)
  const navigate = (id, params = null) => { if (id !== active) pushScreen({ screen: id }); setNavParams({ ...(params || {}), at: Date.now() }); setActive(id); window.scrollTo(0, 0) }
  // botão voltar do celular: volta para a tela anterior (as janelas abertas são tratadas em lib/backstack.js)
  useEffect(() => {
    history.replaceState({ screen: 'dashboard' }, '')
    onScreenBack(state => { setActive(state?.screen || 'dashboard'); window.scrollTo(0, 0) })
  }, [])
  const [collapsed, setCollapsed] = useState(true)
  const [menuOpen, setMenuOpen] = useState(false)
  const [isMobile, setIsMobile] = useState(() => IS_NATIVE || window.innerWidth < 768)
  useEffect(() => {
    if (IS_NATIVE) return
    const onResize = () => setIsMobile(window.innerWidth < 768)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const [newPassMode, setNewPassMode] = useState(false)
  const [newPass, setNewPass] = useState('')
  const [newPassErr, setNewPassErr] = useState('')
  const [newPassLoading, setNewPassLoading] = useState(false)
  // Claro/escuro: por padrão segue o tema do celular (e muda junto com ele). Em Configurações → Aparência
  // dá para desligar isso; aí vale o tema escolhido no botão 🌙/☀️, guardado no aparelho.
  const systemTheme = () => (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  const readLS = k => { try { return localStorage.getItem(k) } catch { return null } }
  const writeLS = (k, v) => { try { localStorage.setItem(k, v) } catch {} }
  const [followSystem, setFollowSystem] = useState(() => readLS('theme-follow') !== '0')
  const [theme, setTheme] = useState(() => readLS('theme-follow') === '0' ? (readLS('theme') || systemTheme()) : systemTheme())
  useEffect(() => {
    if (!followSystem) return
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!mq) return
    setTheme(mq.matches ? 'dark' : 'light')
    const on = e => setTheme(e.matches ? 'dark' : 'light')
    mq.addEventListener ? mq.addEventListener('change', on) : mq.addListener(on)
    return () => { mq.removeEventListener ? mq.removeEventListener('change', on) : mq.removeListener(on) }
  }, [followSystem])
  const changeFollowSystem = on => { writeLS('theme-follow', on ? '1' : '0'); if (!on) writeLS('theme', theme); setFollowSystem(on) }
  // visual clássico (de sempre) ou novo — no clássico, botão ao lado do sininho; no novo, em Configurações → Aparência; vale para este aparelho
  const [uiMode, setUiMode] = useState(() => { try { return localStorage.getItem('ui-mode') || 'classic' } catch { return 'classic' } })
  const toggleUi = () => { const next = uiMode === 'new' ? 'classic' : 'new'; try { localStorage.setItem('ui-mode', next) } catch {} ; setUiMode(next) }
  // Bloqueio por digital: trava ao abrir o app e ao voltar depois do tempo escolhido em segundo plano
  const [locked, setLocked] = useState(() => getLockPrefs().enabled)
  useEffect(() => {
    let hiddenAt = null
    const onVis = () => {
      const prefs = getLockPrefs()
      if (!prefs.enabled) return
      if (document.visibilityState === 'hidden') hiddenAt = Date.now()
      else if (hiddenAt && Date.now() - hiddenAt >= (prefs.afterMin ?? 1) * 60000) setLocked(true)
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  useEffect(() => { if (user?.id) loadBranding(supabase, user.id) }, [user?.id])
  // Toque na notificação do celular: abre o aviso (marca como lido) e vai direto para a funcionalidade
  const navRef = useRef(navigate); navRef.current = navigate
  useEffect(() => {
    if (!user?.id) return
    const go = id => openNotification(user.id, id).then(t => { if (t) navRef.current(t.tab, t.params || {}) }).catch(() => {})
    const q = new URLSearchParams(window.location.search), id = q.get('n')
    if (id) { q.delete('n'); window.history.replaceState(window.history.state, '', window.location.pathname + (q.toString() ? '?' + q : '') + window.location.hash); go(id) }
    const onMsg = ev => { if (ev.data?.type === 'notif-open' && ev.data.id) go(ev.data.id) }
    navigator.serviceWorker?.addEventListener('message', onMsg)
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg)
  }, [user?.id])

  // Apply theme to the mutable T object and recompute s
  applyTheme(theme, uiMode)
  const s = makeS()

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    if (!followSystem) writeLS('theme', next)
    setTheme(next)
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user || null)
      setBooting(false)
    })
    listenNativeOAuth() // APK: volta do login com Google
    // PWA: o login com Google foi feito numa janela à parte; ao voltar para o app, pega a sessão salva
    const recheck = () => { if (document.visibilityState === 'visible') supabase.auth.getSession().then(({ data: { session } }) => { if (session?.user) setUser(u => u || session.user) }) }
    document.addEventListener('visibilitychange', recheck); window.addEventListener('focus', recheck); window.addEventListener('storage', recheck)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
      if (_e === 'PASSWORD_RECOVERY') setNewPassMode(true)
      setUser(session?.user || null)
    })
    return () => { subscription.unsubscribe(); document.removeEventListener('visibilitychange', recheck); window.removeEventListener('focus', recheck); window.removeEventListener('storage', recheck) }
  }, [])

  useEffect(() => { setMounted(m => ({ ...m, [active]: true })) }, [active])

  // Auto-register Web Push when user logs in (if notifications enabled and VAPID key available)
  useEffect(() => {
    if (!user || IS_NATIVE) return
    const vapidKey = getVapidPublicKey()
    if (!vapidKey) return
    supabase.from('notification_settings').select('enabled').eq('user_id', user.id).single().then(({ data }) => {
      if (data?.enabled !== false) {
        registerPush(vapidKey, { askPermission: false }).catch(() => {})
      }
    }).catch(() => {})
  }, [user])

  const logout = async () => {
    await supabase.auth.signOut()
    setUser(null)
    // recarrega para limpar tudo o que ficou em memória da conta que saiu (nada passa para a próxima conta)
    window.location.replace(window.location.pathname)
  }

  // janela do login com Google aberta pelo app instalado: avisa e fecha
  if (user && isOAuthPopup()) {
    setTimeout(() => { try { window.close() } catch {} }, 600)
    return (
      <div style={{ ...s.page, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center' }}>
        <div><div style={{ fontSize: 40, marginBottom: 8 }}>✅</div><h1 style={{ fontSize: 20, fontWeight: 700, color: T.text }}>Login feito</h1>
          <p style={{ color: T.muted2, fontSize: 14, marginTop: 6 }}>Pode fechar esta janela e voltar para o app.</p></div>
      </div>
    )
  }

  if (booting) {
    return (
      <div style={{ ...s.page, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ color: T.muted2 }}>Iniciando...</span>
      </div>
    )
  }

  if (!user) {
    return <AuthScreen onAuth={u => { setNewPassMode(false); setLocked(false); setUser(u) }} />
  }

  if (locked && getLockPrefs().enabled) {
    return <LockScreen onUnlocked={() => setLocked(false)} onUsePassword={async () => { await logout(); setLocked(false) }} />
  }

  if (newPassMode) {
    const saveNewPass = async () => {
      if (!newPass || newPass.length < 6) { setNewPassErr('A senha deve ter pelo menos 6 caracteres.'); return }
      setNewPassLoading(true); setNewPassErr('')
      const { error } = await supabase.auth.updateUser({ password: newPass })
      if (error) { setNewPassErr(error.message) } else {
        setNewPassMode(false); setNewPass(''); setNewPassErr('')
      }
      setNewPassLoading(false)
    }
    return (
      <div style={{ ...s.page, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
        <div style={{ width: '100%', maxWidth: 400 }}>
          <div style={{ textAlign: 'center', marginBottom: 28 }}>
            <div style={{ fontSize: 40, marginBottom: 8 }}>🔑</div>
            <h1 style={{ fontSize: 22, fontWeight: 700, color: T.text }}>Nova senha</h1>
            <p style={{ color: T.muted2, fontSize: 13, marginTop: 4 }}>Defina sua nova senha de acesso</p>
          </div>
          <div style={s.card}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={s.label}>Nova senha</label>
                <input
                  style={s.input} type="password" placeholder="Mínimo 6 caracteres"
                  value={newPass} onChange={e => setNewPass(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && saveNewPass()}
                />
              </div>
              {newPassErr && (
                <div style={{ color: T.red, fontSize: 12, background: 'rgba(248,113,113,.1)', padding: '8px 12px', borderRadius: 6 }}>
                  {newPassErr}
                </div>
              )}
              <button onClick={saveNewPass} disabled={newPassLoading} style={{ ...s.btnP, width: '100%', opacity: newPassLoading ? .6 : 1 }}>
                {newPassLoading ? 'Salvando...' : 'Salvar nova senha'}
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const sideW = isMobile ? 0 : uiMode === 'new' ? (collapsed ? SIDEBAR_NOVO_W.closed : SIDEBAR_NOVO_W.open) : (collapsed ? 56 : 210)
  const pageTitle = active === 'notifications' ? 'Notificações' : active === 'goals' && uiMode === 'new' ? 'Planejamento' : active === 'investments' && uiMode === 'new' ? 'Patrimônio' : (l => l === 'Config' ? 'Configurações' : l)(NAV.find(n => n.id === active)?.label)

  return (
    <div style={s.page}>
      <style>{`*, *::before, *::after { box-sizing:border-box; margin:0; padding:0; }
        html,body{overflow-x:hidden}
        ::-webkit-scrollbar { width:5px; } ::-webkit-scrollbar-thumb { background:${T.border}; border-radius:3px; }
        select option { background:${T.surface2}; color:${T.text}; }
        @media(max-width:599px){
          .txsc{padding:10px 6px!important}
          .txsv{font-size:12px!important}
          .fmg{grid-template-columns:1fr!important}
          .txcards{grid-template-columns:repeat(2,1fr)!important}
          .modal-card{padding:14px!important}
        }
        ${isMobile ? '.page-title{display:none!important} .page-head{justify-content:flex-end!important}' : ''}
        ${uiMode === 'new' ? `body,button,input,select,textarea{font-family:Inter,system-ui,sans-serif!important}
          body{-webkit-font-smoothing:antialiased}
          [style*="text-transform: uppercase"]{text-transform:none!important;letter-spacing:0!important;font-weight:600}
          .modal-card{border-radius:20px!important}
          .page-title{display:none!important}` : ''}`}
      </style>

      {!isMobile && uiMode === 'new' && (
        <SidebarNovo active={active} setActive={id => navigate(id)} onLogout={logout} collapsed={collapsed} setCollapsed={setCollapsed}
          theme={theme} onToggleTheme={toggleTheme} uiMode={uiMode} onToggleUi={toggleUi}
          bell={<NotificationBell user={user} navigate={navigate} refreshKey={navParams?.at} variant="sidebar" collapsed={collapsed} />} />
      )}

      {!isMobile && uiMode !== 'new' && (
        <Sidebar
          active={active}
          setActive={id => navigate(id)}
          onLogout={logout}
          collapsed={collapsed}
          setCollapsed={setCollapsed}
          theme={theme}
          onToggleTheme={toggleTheme}
          bell={<>
            <NotificationBell user={user} navigate={navigate} refreshKey={navParams?.at} variant="sidebar" collapsed={collapsed} />
            <div style={{ display: 'flex', justifyContent: collapsed ? 'center' : 'flex-start' }}><UiToggle mode={uiMode} onToggle={toggleUi} withLabel={!collapsed} /></div>
          </>}
        />
      )}

      {isMobile && uiMode !== 'new' && (
        <MobileNav
          active={active}
          setActive={id => navigate(id)}
          open={menuOpen}
          setOpen={setMenuOpen}
          onLogout={logout}
          theme={theme}
          onToggleTheme={toggleTheme}
          bell={<NotificationBell user={user} navigate={navigate} refreshKey={navParams?.at} variant="bar" />}
          right={<UiToggle mode={uiMode} onToggle={toggleUi} />}
        />
      )}

      {isMobile && uiMode === 'new' && <>
        <TopBarNovo active={active} uiMode={uiMode} onToggleUi={toggleUi} theme={theme} onToggleTheme={toggleTheme} user={user} onAvatar={() => setMenuOpen(true)}
          bell={<NotificationBell user={user} navigate={navigate} refreshKey={navParams?.at} variant="bar" />} />
        <BottomTabs active={active} navigate={id => navigate(id)} openMenu={() => setMenuOpen(true)} />
        <MenuNovo open={menuOpen} setOpen={setMenuOpen} active={active} setActive={id => navigate(id)} onLogout={logout} theme={theme} onToggleTheme={toggleTheme} user={user} />
      </>}

      {user && <UpdateBanner bottom={isMobile && uiMode === 'new' ? `calc(${BOTTOM_TABS_H + 12}px + env(safe-area-inset-bottom, 0px))` : 16} />}

      <main style={{
        marginLeft: sideW,
        padding: isMobile ? (uiMode === 'new' ? `calc(${TOPBAR_NOVO_H + 6}px + env(safe-area-inset-top, 0px)) 20px calc(${BOTTOM_TABS_H + 20}px + env(safe-area-inset-bottom, 0px))` : `calc(${MOBILE_BAR_H + 14}px + env(safe-area-inset-top, 0px)) 14px 24px`) : '24px 22px',
        minHeight: '100vh',
        transition: isMobile ? 'none' : 'margin-left .2s'
      }}>
        <div style={{ maxWidth: 960, margin: '0 auto' }}>
          {/* visual novo no computador: título da tela no topo (no celular ele fica na barra de cima) */}
          {!isMobile && uiMode === 'new' && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, margin: '6px 0 18px' }}>
              <h1 style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.02em', color: T.text }}>{pageTitle}</h1>
              {active === 'transactions' && (
                <button onClick={() => window.dispatchEvent(new Event('novo:buscar'))} title="Buscar em todos os meses" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, height: 40, padding: '0 14px', borderRadius: 12, border: 'none', background: T.surface, boxShadow: s.shadow, color: T.text, fontSize: 14, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit' }}>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>Buscar
                </button>
              )}
            </div>
          )}
          {Object.entries(screens).map(([id, Classic]) => { const Comp = (uiMode === 'new' && screensNovo[id]) || Classic; return !mounted[id] ? null : (
            <div key={id + (Comp === Classic ? '' : '-novo')} style={{ display: active === id ? 'block' : 'none' }}>
              <Comp
                user={user}
                {...(id === 'settings' ? { onLogout: logout, theme, onToggleTheme: toggleTheme, followSystem, onFollowSystem: changeFollowSystem, uiMode, onToggleUi: toggleUi, navigate, navParams: active === 'settings' ? navParams : null, visible: active === 'settings' } : {})}
                {...(id === 'notifications' ? { navigate, navParams: active === 'notifications' ? navParams : null } : {})}
                {...(id === 'budget' ? { navParams: active === 'budget' ? navParams : null } : {})}
                {...(id === 'transactions' ? { navigate, navAt: active === 'transactions' ? navParams?.at : null, navParams } : {})}
                {...(id === 'cards' || id === 'reports' ? { navParams } : {})}
                {...(id === 'goals' ? { visible: active === 'goals', navParams: active === 'goals' ? navParams : null } : {})}
                {...(id === 'investments' ? { visible: active === 'investments', navParams: active === 'investments' ? navParams : null } : {})}
                {...(id === 'dashboard' ? { navigate, navAt: active === 'dashboard' ? navParams?.at : null } : {})}
              />
            </div>
          ) })}
        </div>
      </main>
    </div>
  )
}
