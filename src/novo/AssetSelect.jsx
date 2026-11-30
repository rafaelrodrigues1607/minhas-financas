import React, { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { linkTxAsset } from '../lib/assets.js'

// Detalhe da transação: este gasto é de um bem? (manutenção do carro, reforma do apartamento…)
export default function AssetSelect({ user, tx, onChanged }) {
  const s = makeS()
  const [assets, setAssets] = useState(null)
  const [val, setVal] = useState(tx.asset_id || '')
  const [err, setErr] = useState('')
  useEffect(() => { setVal(tx.asset_id || '') }, [tx.id, tx.asset_id])
  useEffect(() => {
    let alive = true
    supabase.from('assets').select('id, name, kind').eq('user_id', user.id).order('created_at').then(({ data, error }) => { if (alive) setAssets(error ? [] : data || []) })
    return () => { alive = false }
  }, [user.id])
  if (tx.type !== 'expense' || tx.card_id || !assets || !assets.length) return null
  const change = async v => {
    setErr(''); setVal(v)
    try { await linkTxAsset(user.id, tx.id, v || null); onChanged?.(v || null) }
    catch (e) { setErr(/asset_id/.test(e.message || '') ? 'Falta rodar a parte 2 do script de patrimônio no Supabase.' : e.message); setVal(tx.asset_id || '') }
  }
  const icon = k => k === 'veiculo' ? '🚗' : k === 'imovel' ? '🏠' : k === 'terreno' ? '🌳' : '📦'
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: `1px solid ${T.border}` }}>
      <span style={{ fontSize: 13, color: T.muted, flexShrink: 0 }}>Bem</span>
      <span style={{ flex: 1, minWidth: 0, textAlign: 'right' }}>
        <select aria-label="Bem deste gasto" value={val} onChange={e => change(e.target.value)} style={{ ...s.input, width: 'auto', maxWidth: '100%', padding: '6px 10px', fontSize: 13 }}>
          <option value="">Nenhum</option>
          {assets.map(a => <option key={a.id} value={a.id}>{icon(a.kind)} {a.name}</option>)}
        </select>
        {err && <span style={{ display: 'block', fontSize: 11.5, color: T.red, marginTop: 4 }}>{err}</span>}
      </span>
    </div>
  )
}
