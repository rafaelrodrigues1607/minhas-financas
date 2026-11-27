import React, { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { loadCards } from '../lib/cards.js'
import { buildNotifications, todayIso, shiftIso, getSeen, markSeen } from '../lib/notifications.js'

// Sininho com contador de não lidos e painel de avisos.
// variant: 'bar' (barra do topo no celular) ou 'sidebar' (barra lateral no computador)
export default function NotificationBell({ user, navigate, refreshKey, variant = 'bar', topOffset = 52, leftOffset = 0, collapsed = false }) {
  const s = makeS()
  const [items, setItems] = useState([])
  const [seen, setSeen] = useState(() => getSeen())
  const [open, setOpen] = useState(false)

  const load = useCallback(async () => {
    const today = todayIso()
    const [{ data: txs }, cr, { data: pref }] = await Promise.all([
      supabase.from('transactions').select('id, description, amount_actual, transaction_date, card_id')
        .eq('user_id', user.id).eq('type', 'expense').eq('status', 'pending')
        .gte('transaction_date', shiftIso(today, -30)).lte('transaction_date', shiftIso(today, 7)),
      loadCards(user.id),
      supabase.from('notification_settings').select('*').eq('user_id', user.id).maybeSingle(),
    ])
    let imported = new Set()
    if (cr.ready && cr.cards.length) {
      const [y] = today.split('-').map(Number)
      const { data: its } = await supabase.from('card_invoice_items').select('card_id, due_year, due_month')
        .eq('user_id', user.id).eq('projected', false).gte('due_year', y - 1)
      imported = new Set((its || []).map(i => `${i.card_id}@${i.due_year}-${i.due_month}`))
    }
    setItems(buildNotifications({ txs: txs || [], cards: cr.cards, imported, cardDays: pref?.card_alert_days || 3, today }))
  }, [user.id])

  useEffect(() => { load() }, [load, refreshKey])
  useEffect(() => {
    const t = setInterval(load, 5 * 60000)
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis) }
  }, [load])

  const unread = items.filter(i => !seen.has(i.id))
  const markAll = () => { markSeen(items.map(i => i.id)); setSeen(getSeen()) }
  const openItem = it => {
    markSeen([it.id]); setSeen(getSeen()); setOpen(false)
    navigate?.(it.target.tab, it.target.params)
  }
  const toggle = () => { if (!open) load(); setOpen(o => !o) }

  const badge = unread.length > 0 && (
    <span style={{
      position: 'absolute', top: variant === 'bar' ? 4 : -9, right: variant === 'bar' ? 2 : -14, minWidth: 18, height: 18, padding: '0 5px',
      borderRadius: 9, background: T.red, color: '#fff', fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center',
      border: `2px solid ${T.surface}`,
    }}>{unread.length > 9 ? '9+' : unread.length}</span>
  )
  const bellSvg = (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  )

  const button = variant === 'bar' ? (
    <button aria-label={`Notificações${unread.length ? ` (${unread.length} novas)` : ''}`} onClick={toggle} style={{
      position: 'relative', background: 'none', border: 'none', cursor: 'pointer', color: T.text,
      width: 40, height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, padding: 0,
    }}>{bellSvg}{badge}</button>
  ) : (
    <button aria-label={`Notificações${unread.length ? ` (${unread.length} novas)` : ''}`} onClick={toggle} title="Notificações" style={{
      width: '100%', padding: collapsed ? '8px 0' : '8px 10px', borderRadius: 6, cursor: 'pointer', background: T.surface2, color: T.muted2,
      fontSize: 12, border: `1px solid ${T.border}`, display: 'flex', alignItems: 'center', gap: 6, justifyContent: collapsed ? 'center' : 'flex-start', fontFamily: 'inherit',
    }}>
      <span style={{ position: 'relative', display: 'flex' }}>{React.cloneElement(bellSvg, { width: 16, height: 16 })}{badge}</span>
      {!collapsed && 'Notificações'}
    </button>
  )

  const panelPos = variant === 'bar'
    ? { top: `calc(${topOffset}px + env(safe-area-inset-top, 0px))`, left: 8, right: 8 }
    : { bottom: 16, left: leftOffset + 8, width: 380 }

  return (
    <>
      {button}
      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 250, background: 'rgba(0,0,0,.25)' }} />
          <div role="dialog" aria-label="Notificações" style={{
            position: 'fixed', zIndex: 251, ...panelPos, maxHeight: '70vh', overflowY: 'auto',
            background: T.surface, border: `1px solid ${T.border}`, borderRadius: 12, boxShadow: '0 10px 30px rgba(0,0,0,.35)',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 14px', borderBottom: `1px solid ${T.border}`, position: 'sticky', top: 0, background: T.surface }}>
              <span style={{ fontSize: 14, fontWeight: 700, color: T.text }}>Notificações</span>
              {unread.length > 0 && <button onClick={markAll} style={{ background: 'none', border: 'none', color: T.blue, fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>Marcar todas como lidas</button>}
            </div>
            {items.length === 0 ? (
              <div style={{ padding: '28px 16px', textAlign: 'center', fontSize: 13, color: T.muted }}>Tudo em dia 🎉<br /><span style={{ fontSize: 12 }}>Nenhuma despesa atrasada ou vencendo agora.</span></div>
            ) : items.map(it => {
              const isNew = !seen.has(it.id)
              return (
                <button key={it.id} onClick={() => openItem(it)} style={{
                  width: '100%', display: 'flex', gap: 10, alignItems: 'flex-start', textAlign: 'left', padding: '12px 14px',
                  border: 'none', borderBottom: `1px solid ${T.border}`, cursor: 'pointer', fontFamily: 'inherit',
                  background: isNew ? T.blue + '12' : 'transparent',
                }}>
                  <span style={{ fontSize: 18, lineHeight: 1.2 }}>{it.icon}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 13, color: T.text, fontWeight: isNew ? 600 : 400 }}>{it.title}</span>
                    <span style={{ display: 'block', fontSize: 12, color: T.muted2, marginTop: 2 }}>{it.body}</span>
                  </span>
                  {isNew && <span style={{ width: 8, height: 8, borderRadius: 4, background: T.blue, marginTop: 6, flexShrink: 0 }} />}
                </button>
              )
            })}
          </div>
        </>
      )}
    </>
  )
}
