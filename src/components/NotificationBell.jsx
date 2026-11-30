import React, { useCallback, useEffect, useState } from 'react'
import { useBackClose } from '../lib/backstack.js'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { loadCards } from '../lib/cards.js'
import CardBadge from './CardBadge.jsx'
import { loadBudgets, effectiveLimits, spendByCategory, budgetLevel } from '../lib/budget.js'
import { buildNotifications, todayIso, shiftIso, dm, getSeen, markSeen } from '../lib/notifications.js'
import { useUnreadCount } from '../lib/notifCenter.js'
import { isNew } from '../lib/theme.js'

// Sininho com contador de não lidos e painel de avisos.
// variant: 'bar' (barra do topo no celular) ou 'sidebar' (barra lateral no computador)
export default function NotificationBell({ user, navigate, refreshKey, variant = 'bar', collapsed = false }) {
  const s = makeS()
  const [items, setItems] = useState([])
  const [seen, setSeen] = useState(() => getSeen())
  const [open, setOpen] = useState(false)
  useBackClose(open, () => setOpen(false)) // voltar do celular fecha o painel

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
    const base = buildNotifications({ txs: txs || [], cards: cr.cards, imported, cardDays: pref?.card_alert_days || 3, today })
    // Orçamento do mês atual: categoria com 80% ou mais do limite
    const budgetItems = []
    try {
      const [y, m] = today.split('-').map(Number)
      const b = await loadBudgets(user.id)
      const limits = b.ready ? effectiveLimits(b.rows, y, m) : new Map()
      if (limits.size) {
        const [spend, { data: cats }] = await Promise.all([spendByCategory(user.id, y, m), supabase.from('categories').select('id, name').eq('user_id', user.id)])
        const brl = v => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v)
        for (const [id, l] of limits) {
          const spent = spend.get(id) || 0, lv = budgetLevel(spent, l.amount)
          if (lv !== 'warn' && lv !== 'over') continue
          const name = (cats || []).find(c => String(c.id) === id)?.name || 'Categoria'
          budgetItems.push({ id: `budget-${id}-${lv}-${y}-${m}`, icon: '🧮', level: lv === 'over' ? 2 : 1, date: today, target: { tab: 'budget', params: {} },
            title: lv === 'over' ? `Orçamento de ${name} estourou` : `${name} chegou a ${Math.round(spent / l.amount * 100)}% do orçamento`,
            body: `${brl(spent)} de ${brl(l.amount)} neste mês` })
        }
      }
    } catch {}
    setItems([...base, ...budgetItems].sort((a, b) => b.level - a.level || a.date.localeCompare(b.date)))
  }, [user.id])

  useEffect(() => { load() }, [load, refreshKey])
  useEffect(() => {
    const t = setInterval(load, 5 * 60000)
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis) }
  }, [load])

  const unread = items.filter(i => !seen.has(i.id))
  // visual novo com a central no banco: o sininho mostra as não lidas da central e abre a página de Notificações
  const centerCount = useUnreadCount(user.id)
  const center = isNew() && centerCount !== null
  const count = center ? centerCount : unread.length
  const markAll = () => { markSeen(items.map(i => i.id)); setSeen(getSeen()) }
  const openItem = it => {
    markSeen([it.id]); setSeen(getSeen()); setOpen(false)
    navigate?.(it.target.tab, it.target.params)
  }
  const toggle = () => { if (center) { navigate?.('notifications'); return } if (!open) load(); setOpen(o => !o) }

  const badge = count > 0 && (
    <span style={{
      position: 'absolute', top: variant === 'bar' ? 4 : -9, right: variant === 'bar' ? 2 : -14, minWidth: 18, height: 18, padding: '0 5px',
      borderRadius: 9, background: T.red, color: '#fff', fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center',
      border: `2px solid ${T.surface}`,
    }}>{count > 9 ? '9+' : count}</span>
  )
  const bellSvg = (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  )

  const button = variant === 'bar' ? (
    <button aria-label={`Notificações${count ? ` (${count} novas)` : ''}`} onClick={toggle} style={{
      position: 'relative', background: 'none', border: 'none', cursor: 'pointer', color: T.text,
      width: 40, height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, padding: 0,
    }}>{bellSvg}{badge}</button>
  ) : (
    <button aria-label={`Notificações${count ? ` (${count} novas)` : ''}`} onClick={toggle} title="Notificações" style={{
      width: '100%', padding: collapsed ? '8px 0' : '8px 10px', borderRadius: 6, cursor: 'pointer', background: T.surface2, color: T.muted2,
      fontSize: 12, border: `1px solid ${T.border}`, display: 'flex', alignItems: 'center', gap: 6, justifyContent: collapsed ? 'center' : 'flex-start', fontFamily: 'inherit',
    }}>
      <span style={{ position: 'relative', display: 'flex' }}>{React.cloneElement(bellSvg, { width: 16, height: 16 })}{badge}</span>
      {!collapsed && 'Notificações'}
    </button>
  )

  // data de vencimento no canto do aviso (o título já diz quando)
  const when = iso => dm(iso)

  // Esc fecha a gaveta
  useEffect(() => {
    if (!open) return
    const onKey = e => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <>
      {button}
      {/* Gaveta pela direita, altura inteira, fundo desfocado */}
      <div onClick={() => setOpen(false)} style={{
        position: 'fixed', inset: 0, zIndex: 400, background: 'rgba(0,0,0,.45)', backdropFilter: 'blur(3px)', WebkitBackdropFilter: 'blur(3px)',
        opacity: open ? 1 : 0, pointerEvents: open ? 'auto' : 'none', transition: 'opacity .2s',
      }} />
      <aside role="dialog" aria-label="Notificações" aria-hidden={!open} style={{
        position: 'fixed', top: 0, right: 0, bottom: 0, zIndex: 401, width: 'min(88vw, 400px)',
        background: T.surface, borderLeft: `1px solid ${T.border}`, boxShadow: open ? '0 0 30px rgba(0,0,0,.35)' : 'none',
        transform: open ? 'translateX(0)' : 'translateX(105%)', transition: 'transform .22s ease',
        display: 'flex', flexDirection: 'column',
        paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 12px 14px 18px', borderBottom: `1px solid ${T.border}` }}>
          <span style={{ fontSize: 18, fontWeight: 700, color: T.text }}>Notificações</span>
          <button aria-label="Fechar notificações" onClick={() => setOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: T.text, width: 40, height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '14px 14px 8px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {items.length === 0 ? (
            <div style={{ padding: '40px 16px', textAlign: 'center', fontSize: 14, color: T.muted }}>Tudo em dia 🎉<br /><span style={{ fontSize: 12 }}>Nenhuma despesa atrasada ou vencendo agora.</span></div>
          ) : items.map(it => {
            const isNew = !seen.has(it.id)
            return (
              <button key={it.id} onClick={() => openItem(it)} style={{
                width: '100%', display: 'flex', gap: 10, alignItems: 'flex-start', textAlign: 'left', padding: '14px 14px',
                border: `1px solid ${T.border}`, borderRadius: 14, cursor: 'pointer', fontFamily: 'inherit',
                background: isNew ? T.blue + '0f' : T.surface,
              }}>
                <span style={{ width: 8, height: 8, borderRadius: 4, background: isNew ? T.blue : 'transparent', marginTop: 7, flexShrink: 0 }} />
                {it.card ? <CardBadge card={it.card} size={22} /> : <span style={{ fontSize: 18, lineHeight: 1.2, flexShrink: 0 }}>{it.icon}</span>}
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                    <span style={{ fontSize: 14, color: T.text, fontWeight: isNew ? 700 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.title}</span>
                    <span style={{ fontSize: 11, color: T.muted, flexShrink: 0 }}>{when(it.date)}</span>
                  </span>
                  <span style={{ display: 'block', fontSize: 13, color: T.muted2, marginTop: 4, lineHeight: 1.4 }}>{it.body}</span>
                </span>
              </button>
            )
          })}
        </div>

        <div style={{ borderTop: `1px solid ${T.border}`, padding: '10px 14px', display: 'flex', justifyContent: 'flex-end' }}>
          <button onClick={markAll} disabled={!unread.length} title="Marcar todas como lidas" style={{
            display: 'flex', alignItems: 'center', gap: 8, background: 'none', border: 'none', cursor: unread.length ? 'pointer' : 'default',
            color: unread.length ? T.blue : T.muted, fontSize: 13, fontWeight: 600, fontFamily: 'inherit', padding: '8px 4px',
          }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12l5 5L18 6" /><path d="M10 15l2 2L22 7" /></svg>
            Marcar todas como lidas
          </button>
        </div>
      </aside>
    </>
  )
}
