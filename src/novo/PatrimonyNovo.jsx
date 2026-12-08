import React, { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { fmt } from '../lib/format.js'
import InvestmentsNovo from './InvestmentsNovo.jsx'
import AssetsNovo from './AssetsNovo.jsx'
import { loadAssets, loadAssetSpend } from '../lib/assets.js'

// Patrimônio (visual novo): o que você tem = investimentos + bens, com abas Investimentos e Bens
export default function PatrimonyNovo({ user, visible, navParams }) {
  const s = makeS()
  const [tab, setTab] = useState(() => { try { return localStorage.getItem('patrimony-tab') || 'investimentos' } catch { return 'investimentos' } })
  const [data, setData] = useState({ ready: true, assets: [], rules: [], loaded: false })
  const [invTotal, setInvTotal] = useState(null)
  const [focus, setFocus] = useState(null)
  // vindo de uma notificação (ex.: IPVA vencendo): abre a aba Bens no bem do aviso
  useEffect(() => { if (navParams?.tab) { go(navParams.tab); if (navParams.assetId) setFocus(navParams.assetId) } }, [navParams?.at]) // eslint-disable-line react-hooks/exhaustive-deps
  const go = t => { setTab(t); try { localStorage.setItem('patrimony-tab', t) } catch {} }
  const load = useCallback(async () => {
    // bens, gastos avulsos e investimentos juntos (uma rodada de consultas)
    const [a, { data: inv }, spend] = await Promise.all([loadAssets(user.id), supabase.from('investments').select('current_amount, status').eq('user_id', user.id), loadAssetSpend(user.id).catch(() => null)])
    setData({ ...a, spend, loaded: true })
    setInvTotal((inv || []).filter(i => i.status !== 'closed').reduce((t, i) => t + Number(i.current_amount || 0), 0))
  }, [user.id])
  useEffect(() => { if (visible !== false) load() }, [load, visible])

  const owned = data.assets.filter(a => !a.sold_at)   // vendidos ficam fora do patrimônio
  const bens = owned.reduce((t, a) => t + Number(a.value || 0), 0)
  const net = (invTotal || 0) + bens   // dívidas dos financiamentos não entram (retirado a pedido)
  const row = (label, v, color) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13.5, padding: '5px 0' }}>
      <span style={{ color: T.muted }}>{label}</span><span style={{ ...s.mono, color: color || T.text }}>{v}</span>
    </div>
  )
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {data.loaded && (data.assets.length > 0 || invTotal > 0) && (
        <div style={{ background: T.surface, borderRadius: 20, boxShadow: s.shadow, padding: 18, maxWidth: 620 }}>
          <div style={{ fontSize: 13, color: T.muted, fontWeight: 500 }}>Patrimônio total</div>
          <div style={{ ...s.mono, fontSize: 30, fontWeight: 700, letterSpacing: '-0.03em', color: net >= 0 ? T.green : T.red, margin: '4px 0 8px' }}>{fmt(net)}</div>
          {row('Investimentos', fmt(invTotal || 0))}
          {row('Bens', fmt(bens))}
        </div>
      )}
      <div role="tablist" style={{ display: 'flex', gap: 6, background: T.surface, boxShadow: s.shadow, borderRadius: 14, padding: 4, maxWidth: 520 }}>
        {[['investimentos', 'Investimentos'], ['bens', 'Bens']].map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => go(id)} style={{ flex: 1, height: 38, borderRadius: 10, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 14, fontWeight: 600, background: tab === id ? T.brand : 'transparent', color: tab === id ? '#fff' : T.text }}>{label}</button>
        ))}
      </div>
      {/* as duas abas ficam montadas (só escondidas): Investimentos já carrega junto ao abrir o Patrimônio e trocar de aba é instantâneo */}
      <div style={{ display: tab === 'investimentos' ? 'block' : 'none' }}><InvestmentsNovo user={user} onChanged={load} openRend={navParams?.rend ? navParams.at || 1 : null} /></div>
      <div style={{ display: tab === 'investimentos' ? 'none' : 'flex', flexDirection: 'column', gap: 14, maxWidth: 620 }}><AssetsNovo user={user} data={data} reload={load} focusId={focus} /></div>
    </div>
  )
}
