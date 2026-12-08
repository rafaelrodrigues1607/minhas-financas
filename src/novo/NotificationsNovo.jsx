import React, { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, registerPush, getVapidPublicKey, sendTestPush, lastPushError } from '../lib/supabase.js'
import { T } from '../lib/theme.js'
import { ui, Switch } from './estilosNovo.jsx'
import { KINDS, KIND_BY_ID, renderNotice, NOTIF_DEFAULTS } from '../lib/notifCatalog.js'
import { loadNotifications, markRead, removeNotifications } from '../lib/notifCenter.js'
import { loadPending, dismissPending } from '../lib/pending.js'
import { PENDING_TYPES, PENDING_BY_ID, pendingPrefs } from '../lib/pendingCore.js'

// Central de notificações (visual novo e clássico): aba Avisos (histórico) e aba Configurar (tipos, textos e teste)
const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const dayLabel = iso => {
  const d = new Date(iso), t = new Date(), y = new Date(); y.setDate(t.getDate() - 1)
  const same = (a, b) => a.toDateString() === b.toDateString()
  return same(d, t) ? 'Hoje' : same(d, y) ? 'Ontem' : `${d.getDate()} de ${MES[d.getMonth()]}${d.getFullYear() !== t.getFullYear() ? ` de ${d.getFullYear()}` : ''}`
}
const hhmm = iso => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
const TARGET_LABEL = { transactions: 'Ver transação', cards: 'Ver fatura', budget: 'Ver orçamento', settings: 'Abrir configurações', investments: 'Ver rendimentos', notifications: null }
const ICON_BY_KIND = Object.fromEntries(KINDS.map(k => [k.id, k.icon]))
// o ícone já aparece no quadradinho: tira o emoji do começo do título
const noLeadEmoji = t => String(t || '').replace(/^(?:\p{Extended_Pictographic}|\uFE0F|\u200D)+\s*/u, '')

export default function NotificationsNovo({ user, navigate, navParams }) {
  const { s, box, title, chip, primary, ghost, input } = ui()
  const [tab, setTab] = useState('avisos')
  useEffect(() => { if (navParams?.tab) setTab(navParams.tab) }, [navParams?.at]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 620 }}>
      <div role="tablist" style={{ display: 'flex', gap: 6, background: T.surface, boxShadow: s.shadow, borderRadius: 14, padding: 4 }}>
        {[['avisos', 'Avisos'], ['pendencias', 'Pendências'], ['config', 'Configurar']].map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} style={{ flex: 1, height: 38, borderRadius: 10, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 14, fontWeight: 600, background: tab === id ? T.brand : 'transparent', color: tab === id ? '#fff' : T.text }}>{label}</button>
        ))}
      </div>
      {tab === 'avisos'
        ? <Avisos user={user} navigate={navigate} ui={{ s, box, title, chip, ghost }} goConfig={() => setTab('config')} />
        : tab === 'pendencias' ? <Pendencias user={user} navigate={navigate} ui={{ s, box }} goConfig={() => setTab('config')} />
        : <Configurar user={user} ui={{ s, box, title, primary, ghost, input }} />}
    </div>
  )
}

function Avisos({ user, navigate, ui: { s, box, chip, ghost }, goConfig }) {
  const [st, setSt] = useState({ loading: true, ready: true, items: [] })
  const [filter, setFilter] = useState('unread')
  const [openId, setOpenId] = useState(null)
  const [keep, setKeep] = useState(() => new Set())   // lidos agora: continuam na lista "Não lidas" até sair da página
  const load = useCallback(async () => { const r = await loadNotifications(user.id); setSt({ loading: false, ...r }) }, [user.id])
  useEffect(() => {
    load()
    window.addEventListener('notif-changed', load)
    const ch = supabase.channel('notif-list-' + user.id).on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, load).subscribe()
    return () => { window.removeEventListener('notif-changed', load); supabase.removeChannel(ch) }
  }, [load, user.id])

  if (st.loading) return <div style={{ ...box(), padding: 24, textAlign: 'center', color: T.muted, fontSize: 13 }}>Carregando…</div>
  if (!st.ready) return (
    <div style={{ ...box(), padding: 18, fontSize: 13, color: T.muted, lineHeight: 1.5 }}>
      A central de notificações ainda não foi criada no banco. Rode o script <b style={{ color: T.text }}>supabase/2026-11-central-notificacoes.sql</b> no Supabase (SQL Editor).
    </div>
  )
  const unread = st.items.filter(n => !n.read_at)
  const list = filter === 'unread' ? st.items.filter(n => !n.read_at || keep.has(n.id)) : st.items
  const groups = []
  for (const n of list) { const g = dayLabel(n.created_at); const last = groups[groups.length - 1]; if (last && last.g === g) last.items.push(n); else groups.push({ g, items: [n] }) }
  const toggle = n => { setOpenId(id => id === n.id ? null : n.id); if (!n.read_at) { setKeep(k => new Set(k).add(n.id)); markRead(user.id, [n.id]) } }
  const go = n => { if (!n.read_at) markRead(user.id, [n.id]); const t = n.target; if (t?.tab && t.tab !== 'notifications') navigate?.(t.tab, t.params || {}) }
  const link = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 600 }

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <button onClick={() => setFilter('unread')} style={chip(filter === 'unread')}>Não lidas{unread.length ? ` · ${unread.length}` : ''}</button>
        <button onClick={() => setFilter('all')} style={chip(filter === 'all')}>Todas</button>
        <span style={{ flex: 1 }} />
        {unread.length > 0 && <button onClick={() => markRead(user.id, unread.map(n => n.id))} style={{ ...link, color: T.brand }}>Marcar todas como lidas</button>}
      </div>

      {!list.length ? (
        <div style={{ ...box(), padding: '28px 16px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
          <div style={{ fontSize: 28 }} aria-hidden="true">🔔</div>
          <div style={{ fontSize: 14.5, fontWeight: 600, color: T.text }}>{filter === 'unread' ? 'Tudo lido por aqui' : 'Nenhum aviso ainda'}</div>
          <div style={{ fontSize: 13, color: T.muted, maxWidth: 300, lineHeight: 1.45 }}>Os avisos de vencimentos, faturas, orçamento e do fim do mês aparecem aqui todo dia às 8h. <button onClick={goConfig} style={{ ...link, color: T.brand }}>Configurar avisos</button></div>
        </div>
      ) : groups.map(({ g, items }) => (
        <div key={g}>
          <div style={{ fontSize: 12, fontWeight: 600, color: T.muted, textTransform: 'uppercase', letterSpacing: 0.6, margin: '4px 4px 8px' }}>{g}</div>
          <div style={{ ...box(), overflow: 'hidden' }}>
            {items.map((n, i) => {
              const open = openId === n.id, k = KIND_BY_ID[n.kind]
              return (
                <div key={n.id} style={{ borderTop: i ? `1px solid ${T.border}` : 'none', background: n.read_at ? 'transparent' : T.brand + '0d' }}>
                  <button onClick={() => toggle(n)} aria-expanded={open} style={{ width: '100%', display: 'flex', gap: 12, alignItems: 'flex-start', padding: '12px 14px', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
                    <span style={{ width: 36, height: 36, borderRadius: 11, background: T.bg, display: 'grid', placeItems: 'center', fontSize: 17, flexShrink: 0 }} aria-hidden="true">{ICON_BY_KIND[n.kind] || (n.kind === 'invest_milestone' ? '🎉' : '🔔')}</span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 14, fontWeight: n.read_at ? 500 : 700, color: T.text, overflowWrap: 'anywhere' }}>{noLeadEmoji(n.title)}</span>
                      {n.body && <span style={{ display: 'block', fontSize: 12.5, color: T.muted, marginTop: 2, whiteSpace: open ? 'pre-line' : 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{n.body}</span>}
                    </span>
                    <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, flexShrink: 0 }}>
                      <span style={{ fontSize: 11.5, color: T.muted }}>{hhmm(n.created_at)}</span>
                      {!n.read_at && <span aria-label="não lida" style={{ width: 8, height: 8, borderRadius: 4, background: T.brand }} />}
                    </span>
                  </button>
                  {open && (
                    <div style={{ padding: '0 14px 12px 62px', display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
                      {k && <span style={{ fontSize: 11.5, color: T.muted, flexBasis: '100%' }}>{k.label}</span>}
                      {TARGET_LABEL[n.target?.tab] && <button onClick={() => go(n)} style={{ ...ghost, height: 36, fontSize: 13, background: T.brand, color: '#fff', boxShadow: 'none' }}>{TARGET_LABEL[n.target.tab]} →</button>}
                      <button onClick={() => markRead(user.id, [n.id], !n.read_at)} style={{ ...link, color: T.muted }}>{n.read_at ? 'Marcar como não lida' : 'Marcar como lida'}</button>
                      <button onClick={() => { setOpenId(null); removeNotifications(user.id, [n.id]) }} style={{ ...link, color: T.red }}>Excluir</button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      ))}

      {st.items.some(n => n.read_at) && (
        <button onClick={() => { const r = st.items.filter(n => n.read_at); if (confirm(`Apagar ${r.length} ${r.length === 1 ? 'aviso lido' : 'avisos lidos'} do histórico?`)) removeNotifications(user.id, r.map(n => n.id)) }} style={{ ...link, color: T.muted, alignSelf: 'center', marginTop: 4 }}>Limpar avisos lidos</button>
      )}
    </>
  )
}

function Configurar({ user, ui: { s, box, title, primary, ghost, input } }) {
  const [cfg, setCfg] = useState(null)        // linha de notification_settings (com os padrões)
  const [msg, setMsg] = useState(null)
  const [openKind, setOpenKind] = useState(null)
  const [push, setPush] = useState({ busy: false, text: '' })
  useEffect(() => {
    supabase.from('notification_settings').select('*').eq('user_id', user.id).maybeSingle()
      .then(({ data }) => setCfg({ ...NOTIF_DEFAULTS, templates: {}, ...(data || {}), templates: data?.templates || {} }))
  }, [user.id])

  const save = async patch => {
    const next = { ...cfg, ...patch }
    setCfg(next); setMsg(null)
    const row = { user_id: user.id, ...patch, updated_at: new Date().toISOString() }
    const { error } = await supabase.from('notification_settings').upsert(row, { onConflict: 'user_id' })
    if (error) setMsg({ err: true, text: /alert_pending|pending_prefs/i.test(error.message) ? 'Para salvar esta opção, rode o script supabase/2026-12-pendencias.sql no Supabase.' : /alert_plan/i.test(error.message) ? 'Para salvar esta opção, rode o script supabase/2026-12-uso-supabase.sql no Supabase.' : /alert_fipe|alert_assets|asset_days/i.test(error.message) ? 'Para salvar esta opção, rode o script supabase/2026-11-patrimonio.sql no Supabase.' : /column|templates|due_days|alert_|budget_warn/i.test(error.message) ? 'Para salvar esta opção, rode o script supabase/2026-11-central-notificacoes.sql no Supabase.' : 'Não consegui salvar: ' + error.message })
  }
  if (!cfg) return <div style={{ ...box(), padding: 24, textAlign: 'center', color: T.muted, fontSize: 13 }}>Carregando…</div>

  const perm = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  const activate = async () => {
    setPush({ busy: true, text: '' })
    const ok = await registerPush(getVapidPublicKey())
    setPush({ busy: false, text: ok ? 'Este aparelho vai receber os avisos.' : (lastPushError || 'Não foi possível ativar neste aparelho.') })
  }
  const row = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }

  return (
    <>
      <div style={{ ...box(), padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={row}>
          <span><span style={{ display: 'block', fontSize: 15, fontWeight: 600, color: T.text }}>Notificações ativas</span><span style={{ fontSize: 12.5, color: T.muted }}>Avisos enviados todo dia às 8h e guardados em Avisos.</span></span>
          <Switch on={cfg.enabled !== false} onChange={v => save({ enabled: v })} label="Notificações ativas" />
        </div>
        <div style={{ ...row, borderTop: `1px solid ${T.border}`, paddingTop: 12 }}>
          <span style={{ fontSize: 13, color: T.muted }}>{perm === 'granted' ? 'Este aparelho tem permissão para notificar.' : perm === 'denied' ? 'As notificações estão bloqueadas neste navegador (cadeado ao lado do endereço → Notificações → Permitir).' : perm === 'unsupported' ? 'Este aparelho não recebe notificações do navegador.' : 'Este aparelho ainda não recebe notificações.'}</span>
          {perm !== 'unsupported' && <button onClick={activate} disabled={push.busy} style={{ ...ghost, height: 36, fontSize: 13, flexShrink: 0, background: T.bg, boxShadow: 'none' }}>{push.busy ? 'Ativando…' : perm === 'granted' ? 'Registrar de novo' : 'Ativar aqui'}</button>}
        </div>
        {push.text && <div style={{ fontSize: 12.5, color: T.muted }}>{push.text}</div>}
      </div>

      {msg && <div style={{ fontSize: 13, color: msg.err ? T.red : T.green }}>{msg.text}</div>}

      {KINDS.map(k => (
        <KindCard key={k.id} k={k} cfg={cfg} save={save} open={openKind === k.id} setOpen={v => setOpenKind(v ? k.id : null)} disabled={cfg.enabled === false}
          ui={{ s, box, title, primary, ghost, input }} />
      ))}
      <div style={{ fontSize: 11.5, color: T.muted, lineHeight: 1.5, padding: '0 4px' }}>Os avisos são enviados uma vez por dia, às 8h (horário de Brasília). O mesmo aviso não chega duas vezes.</div>
    </>
  )
}

function KindCard({ k, cfg, save, open, setOpen, disabled, ui: { box, primary, ghost, input } }) {
  const saved = cfg.templates?.[k.id] || {}
  const [t, setT] = useState({ title: saved.title ?? k.title, body: saved.body ?? k.body })
  const [focus, setFocus] = useState('body')
  const [test, setTest] = useState(null)
  const refs = { title: useRef(null), body: useRef(null) }
  // posição do cursor em cada campo (no celular, tocar no botão do campo tira o foco do texto)
  const caret = useRef({ title: null, body: null })
  const track = f => e => { caret.current[f] = [e.target.selectionStart, e.target.selectionEnd] }
  const on = cfg[k.toggle] !== false
  const dirty = (t.title !== (saved.title ?? k.title)) || (t.body !== (saved.body ?? k.body))
  const custom = !!(saved.title || saved.body)
  const prev = renderNotice(k.id, k.sample, { [k.id]: t })

  // toca num campo: insere {campo} onde o cursor estava no título ou no texto
  const insert = f => {
    const el = refs[focus].current, val = t[focus], tok = `{${f}}`
    const [a, b] = caret.current[focus] || [val.length, val.length]
    const nv = val.slice(0, a) + tok + val.slice(b)
    const pos = a + tok.length
    caret.current[focus] = [pos, pos]
    setT({ ...t, [focus]: nv })
    setTimeout(() => { if (el) { el.focus(); el.setSelectionRange(pos, pos) } }, 0)
  }
  const saveText = () => {
    const isDefault = t.title === k.title && t.body === k.body
    const templates = { ...(cfg.templates || {}) }
    if (isDefault) delete templates[k.id]; else templates[k.id] = { title: t.title, body: t.body }
    save({ templates })
  }
  const restore = () => { setT({ title: k.title, body: k.body }); const templates = { ...(cfg.templates || {}) }; delete templates[k.id]; save({ templates }) }
  const runTest = async () => { setTest({ busy: true }); const r = await sendTestPush({ kind: k.id, title: t.title, body: t.body }); setTest({ busy: false, ...r }) }
  const sel = { ...input, width: 'auto', padding: '8px 10px', fontSize: 13 }

  return (
    <div style={{ ...box(), overflow: 'hidden', opacity: disabled ? 0.55 : 1 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px' }}>
        <button onClick={() => setOpen(!open)} aria-expanded={open} style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 12, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
          <span style={{ width: 36, height: 36, borderRadius: 11, background: T.bg, display: 'grid', placeItems: 'center', fontSize: 17, flexShrink: 0 }} aria-hidden="true">{k.icon}</span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 14.5, fontWeight: 600, color: T.text }}>{k.label}</span>
            <span style={{ display: 'block', fontSize: 12, color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {!on ? 'Desligado' : [k.pending ? `${PENDING_TYPES.length - pendingPrefs(cfg.pending_prefs).off.length} de ${PENDING_TYPES.length} tipos` : null, k.days ? `${cfg[k.days.field] ?? NOTIF_DEFAULTS[k.days.field]} ${Number(cfg[k.days.field] ?? NOTIF_DEFAULTS[k.days.field]) === 1 ? 'dia' : 'dias'}` : null, k.pct ? `a partir de ${cfg[k.pct.field] ?? 80}%` : null, custom ? 'texto personalizado' : 'texto padrão'].filter(Boolean).join(' · ')}
            </span>
          </span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={T.muted} strokeWidth="2.2" strokeLinecap="round" style={{ transform: open ? 'rotate(180deg)' : 'none', flexShrink: 0 }}><path d="m6 9 6 6 6-6" /></svg>
        </button>
        <Switch on={on} onChange={v => save({ [k.toggle]: v })} label={k.label} disabled={disabled} />
      </div>

      {open && (
        <div style={{ padding: '0 14px 14px', display: 'flex', flexDirection: 'column', gap: 12, borderTop: `1px solid ${T.border}`, paddingTop: 12 }}>
          <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45 }}>{k.hint}</div>
          {k.pending && <PendingOptions cfg={cfg} save={save} sel={sel} />}
          {k.days && (
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, fontSize: 13.5, color: T.text }}>{k.days.label}
              <select value={cfg[k.days.field] ?? NOTIF_DEFAULTS[k.days.field]} onChange={e => save({ [k.days.field]: +e.target.value })} style={sel}>
                {k.days.options.map(d => <option key={d} value={d}>{d} {d === 1 ? 'dia' : 'dias'}</option>)}
              </select>
            </label>
          )}
          {k.pct && (
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, fontSize: 13.5, color: T.text }}>{k.pct.label}
              <select value={cfg[k.pct.field] ?? 80} onChange={e => save({ [k.pct.field]: +e.target.value })} style={sel}>
                {k.pct.options.map(p => <option key={p} value={p}>{p}% do limite</option>)}
              </select>
            </label>
          )}

          <div style={{ fontSize: 13, fontWeight: 600, color: T.text, marginTop: 4 }}>Texto do aviso</div>
          <div>
            <label style={{ fontSize: 12, color: T.muted }}>Título</label>
            <input ref={refs.title} value={t.title} onFocus={() => setFocus('title')} onSelect={track('title')} onChange={e => { track('title')(e); setT({ ...t, title: e.target.value }) }} style={{ ...input, marginTop: 4 }} aria-label={`Título do aviso ${k.label}`} />
          </div>
          <div>
            <label style={{ fontSize: 12, color: T.muted }}>Texto</label>
            <textarea ref={refs.body} value={t.body} rows={k.id === 'month_summary' ? 4 : 2} onFocus={() => setFocus('body')} onSelect={track('body')} onChange={e => { track('body')(e); setT({ ...t, body: e.target.value }) }} style={{ ...input, marginTop: 4, resize: 'vertical', fontFamily: 'inherit' }} aria-label={`Texto do aviso ${k.label}`} />
          </div>
          <div>
            <div style={{ fontSize: 12, color: T.muted, marginBottom: 6 }}>Toque num campo para inserir no {focus === 'title' ? 'título' : 'texto'}:</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {Object.entries(k.fields).map(([f, desc]) => (
                <button key={f} onMouseDown={e => e.preventDefault()} onClick={() => insert(f)} title={desc} style={{ border: `1px solid ${T.border}`, background: T.bg, color: T.text, borderRadius: 999, padding: '4px 10px', fontSize: 12, cursor: 'pointer', fontFamily: 'ui-monospace, monospace' }}>{`{${f}}`}</button>
              ))}
            </div>
            <div style={{ fontSize: 11.5, color: T.muted, marginTop: 6, lineHeight: 1.45 }}>{Object.entries(k.fields).map(([f, d]) => `{${f}} = ${d}`).join(' · ')}</div>
          </div>
          <div>
            <div style={{ fontSize: 12, color: T.muted, marginBottom: 6 }}>Prévia (com dados de exemplo)</div>
            <div style={{ background: T.bg, borderRadius: 14, padding: '10px 12px', display: 'flex', gap: 10 }}>
              <img src="/icons/icon-192.png" alt="" style={{ width: 22, height: 22, borderRadius: 6, flexShrink: 0 }} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: T.text, overflowWrap: 'anywhere' }}>{prev.title}</div>
                <div style={{ fontSize: 12.5, color: T.muted, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{prev.body}</div>
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button onClick={saveText} disabled={!dirty} style={{ ...primary, height: 38, fontSize: 13.5, opacity: dirty ? 1 : 0.5 }}>Salvar texto</button>
            <button onClick={runTest} disabled={test?.busy} style={{ ...ghost, height: 38, fontSize: 13.5, background: T.bg, boxShadow: 'none' }}>{test?.busy ? 'Enviando…' : 'Enviar teste'}</button>
            {(custom || dirty) && <button onClick={restore} style={{ background: 'none', border: 'none', color: T.muted, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit', padding: 0 }}>Voltar ao texto padrão</button>}
          </div>
          {test && !test.busy && <div style={{ fontSize: 12, color: test.ok ? T.green : T.red, lineHeight: 1.45 }}>{test.ok ? `✓ Enviado. ${(test.steps || []).find(x => /dados reais|caso real|usei o exemplo/.test(x)) || ''} Deve chegar em alguns segundos neste e nos outros aparelhos ativados.`.replace('  ', ' ') : (test.steps || []).slice(-1)[0] || 'Não foi possível enviar.'}</div>}
        </div>
      )}
    </div>
  )
}

// Notificações → Configurar → Pendências: valor mínimo do comprovante e quais tipos entram (lista e resumo diário)
function PendingOptions({ cfg, save, sel }) {
  const prefs = pendingPrefs(cfg.pending_prefs)
  const set = patch => save({ pending_prefs: { ...prefs, ...patch } })
  const toggle = (id, v) => set({ off: v ? prefs.off.filter(x => x !== id) : [...prefs.off, id] })
  const groups = [...new Set(PENDING_TYPES.map(t => t.group))]
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, fontSize: 13.5, color: T.text }}>Comprovante a partir de
        <select value={prefs.receiptMin} onChange={e => set({ receiptMin: +e.target.value })} style={sel} aria-label="Valor mínimo para cobrar comprovante">
          {[0, 50, 100, 200, 500, 1000].map(v => <option key={v} value={v}>{v ? `R$ ${v.toLocaleString('pt-BR')}` : 'qualquer valor'}</option>)}
        </select>
      </label>
      {groups.map(g => (
        <div key={g}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: T.muted, textTransform: 'uppercase', letterSpacing: '.04em', margin: '4px 0 2px' }}>{g}</div>
          {PENDING_TYPES.filter(t => t.group === g).map(t => (
            <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderTop: `1px solid ${T.border}` }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 13.5, color: T.text, fontWeight: 500 }}>{t.label}</span>
                <span style={{ display: 'block', fontSize: 11.5, color: T.muted, lineHeight: 1.4 }}>{t.hint}</span>
              </span>
              <Switch on={!prefs.off.includes(t.id)} onChange={v => toggle(t.id, v)} label={t.label} />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

// Notificações → Pendências: o que está pendente agora, com atalho para resolver e "Dispensar"
function Pendencias({ user, navigate, ui: { box }, goConfig }) {
  const [st, setSt] = useState(null)
  const [err, setErr] = useState('')
  const [hidden, setHidden] = useState(() => new Set())
  const load = useCallback(() => loadPending(user.id).then(setSt).catch(e => setErr(e.message)), [user.id])
  useEffect(() => { load() }, [load])
  if (err) return <div style={{ ...box(), padding: 16, color: T.red, fontSize: 13 }}>{err}</div>
  if (!st) return <div style={{ ...box(), padding: 24, textAlign: 'center', color: T.muted, fontSize: 13 }}>Procurando pendências…</div>
  const list = st.list.filter(p => !hidden.has(p.key))
  const dismiss = async p => {
    setHidden(h => new Set(h).add(p.key))
    try { await dismissPending(user.id, p.key) } catch (e) { setHidden(h => { const n = new Set(h); n.delete(p.key); return n }); alert(e.message) }
  }
  const link = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 600 }
  if (!list.length) return (
    <div style={{ ...box(), padding: '28px 16px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center' }}>
      <div style={{ fontSize: 28 }} aria-hidden="true">✅</div>
      <div style={{ fontSize: 15, fontWeight: 600, color: T.text }}>Nenhuma pendência</div>
      <div style={{ fontSize: 13, color: T.muted }}>Está tudo em dia por aqui.</div>
      <button onClick={goConfig} style={{ ...link, color: T.brand, marginTop: 6 }}>Escolher o que entra nas pendências</button>
    </div>
  )
  const types = PENDING_TYPES.filter(t => list.some(p => p.type === t.id))
  return (
    <>
      <div style={{ fontSize: 13, color: T.muted, padding: '0 4px' }}><b style={{ color: T.text }}>{list.length} {list.length === 1 ? 'pendência' : 'pendências'}</b> · toque em Resolver para ir direto ao lugar certo.</div>
      {types.map(t => (
        <div key={t.id} style={{ ...box(), overflow: 'hidden' }}>
          <div style={{ padding: '12px 16px 6px', fontSize: 13, fontWeight: 700, color: T.muted }}>{t.label} · {list.filter(p => p.type === t.id).length}</div>
          {list.filter(p => p.type === t.id).map(p => (
            <div key={p.key} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 16px', borderTop: `1px solid ${T.border}` }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 14, fontWeight: 500, color: T.text, overflowWrap: 'anywhere' }}>{p.title}</span>
                <span style={{ display: 'block', fontSize: 12, color: T.muted, marginTop: 2 }}>{p.detail}</span>
              </span>
              <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, flexShrink: 0 }}>
                <button onClick={() => navigate(p.target.tab, p.target.params)} style={{ ...link, color: '#fff', background: T.brand, borderRadius: 999, padding: '5px 12px' }}>Resolver</button>
                <button onClick={() => dismiss(p)} style={{ ...link, color: T.muted, fontSize: 12, fontWeight: 500 }}>Dispensar</button>
              </span>
            </div>
          ))}
        </div>
      ))}
      <div style={{ fontSize: 11.5, color: T.muted, lineHeight: 1.5, padding: '0 4px' }}>“Dispensar” tira a pendência da lista e do resumo diário (ex.: uma despesa que não precisa de comprovante). Para desligar um tipo inteiro, use Configurar → Pendências.</div>
    </>
  )
}
