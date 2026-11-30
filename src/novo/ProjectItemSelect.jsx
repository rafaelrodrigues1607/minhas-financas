import React, { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { linkTransaction } from '../lib/projects.js'

// Detalhe da transação: em qual item de projeto este gasto entra (ex.: Viagem Europa › Passagens)
export default function ProjectItemSelect({ user, tx, onChanged }) {
  const s = makeS()
  const [opts, setOpts] = useState(null)   // [{ project, items }] dos projetos ativos (+ o do item atual)
  const [val, setVal] = useState(tx.project_item_id || '')
  const [err, setErr] = useState('')
  useEffect(() => { setVal(tx.project_item_id || '') }, [tx.id, tx.project_item_id])
  useEffect(() => {
    let alive = true
    Promise.all([
      supabase.from('projects').select('id, name, status').eq('user_id', user.id),
      supabase.from('project_items').select('id, project_id, name, sort_order').eq('user_id', user.id).order('sort_order'),
    ]).then(([p, i]) => {
      if (!alive || p.error) { setOpts([]); return }
      const items = i.data || []
      setOpts((p.data || []).map(pr => ({ project: pr, items: items.filter(x => String(x.project_id) === String(pr.id)) }))
        .filter(g => g.items.length && (g.project.status !== 'completed' || g.items.some(x => String(x.id) === String(tx.project_item_id)))))
    })
    return () => { alive = false }
  }, [user.id, tx.project_item_id])
  if (tx.type !== 'expense' || !opts || !opts.length) return null
  if (tx.card_id) return null   // linha da fatura: marque as compras dentro do projeto
  const change = async v => {
    setErr(''); setVal(v)
    try { await linkTransaction(user.id, tx.id, v || null); onChanged?.(v || null) }
    catch (e) { setErr(/project_item_id/.test(e.message || '') ? 'Falta rodar a parte 2 do script de projetos no Supabase.' : e.message); setVal(tx.project_item_id || '') }
  }
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: `1px solid ${T.border}` }}>
      <span style={{ fontSize: 13, color: T.muted, flexShrink: 0 }}>Projeto</span>
      <span style={{ flex: 1, minWidth: 0, textAlign: 'right' }}>
        <select aria-label="Projeto deste gasto" value={val} onChange={e => change(e.target.value)} style={{ ...s.input, width: 'auto', maxWidth: '100%', padding: '6px 10px', fontSize: 13 }}>
          <option value="">Nenhum</option>
          {opts.map(g => <optgroup key={g.project.id} label={g.project.name}>{g.items.map(i => <option key={i.id} value={i.id}>{g.project.name} › {i.name}</option>)}</optgroup>)}
        </select>
        {err && <span style={{ display: 'block', fontSize: 11.5, color: T.red, marginTop: 4 }}>{err}</span>}
      </span>
    </div>
  )
}
