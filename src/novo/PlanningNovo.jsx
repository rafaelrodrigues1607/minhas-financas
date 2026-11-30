import React, { useEffect, useState } from 'react'
import { T, makeS } from '../lib/theme.js'
import GoalsNovo from './GoalsNovo.jsx'
import ProjectsNovo from './ProjectsNovo.jsx'

// Planejamento (visual novo): Metas (juntar o dinheiro) e Projetos (orçamento e gastos), na mesma página em abas.
// Projeto e meta ligados: "Ver meta →" e "Ver projeto →" só trocam de aba e levam ao card.
export default function PlanningNovo({ user, visible, navParams }) {
  const s = makeS()
  const [tab, setTab] = useState(() => { try { return localStorage.getItem('planning-tab') || 'metas' } catch { return 'metas' } })
  const [focus, setFocus] = useState({ goal: null, project: null })
  const go = t => { setTab(t); try { localStorage.setItem('planning-tab', t) } catch {} }
  useEffect(() => { if (navParams?.tab) go(navParams.tab) }, [navParams?.at]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div role="tablist" style={{ display: 'flex', gap: 6, background: T.surface, boxShadow: s.shadow, borderRadius: 14, padding: 4, maxWidth: 520 }}>
        {[['metas', 'Metas'], ['projetos', 'Projetos']].map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => go(id)} style={{ flex: 1, height: 38, borderRadius: 10, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 14, fontWeight: 600, background: tab === id ? T.brand : 'transparent', color: tab === id ? '#fff' : T.text }}>{label}</button>
        ))}
      </div>
      {tab === 'metas'
        ? <GoalsNovo user={user} visible={visible !== false} focusId={focus.goal} onOpenProject={id => { setFocus({ goal: null, project: id }); go('projetos') }} />
        : <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 620 }}><ProjectsNovo user={user} visible={visible !== false} focusId={focus.project} onOpenGoal={id => { setFocus({ goal: id, project: null }); go('metas') }} /></div>}
    </div>
  )
}
