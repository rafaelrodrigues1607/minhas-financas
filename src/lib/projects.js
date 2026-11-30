// Projetos (viagem, reforma, evento…): orçamento por itens e, opcionalmente, uma meta "filha" para juntar o dinheiro.
// Com a meta ligada, o valor alvo dela = total planejado e o prazo = data de início do projeto (só mudam pelo projeto).
import { supabase } from './supabase.js'

export const PROJECT_KINDS = {
  viagem: { label: 'Viagem', icon: '✈️', goalCategory: 'travel', items: ['Passagens', 'Hospedagem', 'Alimentação', 'Passeios', 'Transporte local', 'Seguro viagem'] },
  reforma: { label: 'Reforma', icon: '🛠️', goalCategory: 'property', items: ['Material', 'Mão de obra', 'Móveis', 'Decoração'] },
  evento: { label: 'Evento', icon: '🎉', goalCategory: 'other', items: ['Local', 'Comida e bebida', 'Decoração', 'Convites'] },
  compra: { label: 'Compra grande', icon: '🛒', goalCategory: 'other', items: ['Produto', 'Frete', 'Instalação'] },
  outro: { label: 'Outro', icon: '📌', goalCategory: 'other', items: [] },
}
const missing = e => !!e && ['42P01', 'PGRST205', 'PGRST204', '42703'].includes(e.code)
const r2 = v => Math.round(Number(v || 0) * 100) / 100
export const plannedTotal = items => r2((items || []).reduce((a, i) => a + Number(i.planned || 0), 0))

export async function loadProjects(userId) {
  const [p, it] = await Promise.all([
    supabase.from('projects').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    supabase.from('project_items').select('*').eq('user_id', userId).order('sort_order'),
  ])
  if (p.error) return { ready: !missing(p.error), projects: [], error: p.error }
  const items = it.data || []
  return { ready: true, projects: (p.data || []).map(x => ({ ...x, items: items.filter(i => String(i.project_id) === String(x.id)) })) }
}

// Meta filha acompanha o projeto: valor alvo = total planejado, prazo = data de início
export async function syncGoal(userId, project, items) {
  if (!project.goal_id) return
  await supabase.from('financial_goals').update({ target_amount: plannedTotal(items), deadline: project.start_date || null })
    .eq('id', project.goal_id).eq('user_id', userId)
}

// goal: { mode: 'none' | 'new' | 'existing', id }
export async function saveProject(userId, { id, name, kind, start_date, end_date, notes }, items, goal) {
  const row = { name: name.trim(), kind, start_date: start_date || null, end_date: end_date || null, notes: notes || null }
  let goalId = null
  if (goal?.mode === 'existing' && goal.id) goalId = goal.id
  if (goal?.mode === 'new') {
    const { data: g, error } = await supabase.from('financial_goals').insert({
      user_id: userId, title: row.name, category: PROJECT_KINDS[kind]?.goalCategory || 'other',
      target_amount: plannedTotal(items), current_amount: 0, deadline: row.start_date, status: 'active',
    }).select('id').single()
    if (error) throw error
    goalId = g.id
  }
  if (goal?.mode !== 'keep') row.goal_id = goalId
  let pid = id
  if (id) {
    const { error } = await supabase.from('projects').update(row).eq('id', id).eq('user_id', userId)
    if (error) throw error
  } else {
    const { data, error } = await supabase.from('projects').insert({ user_id: userId, ...row, status: 'active' }).select('id, goal_id').single()
    if (error) throw error
    pid = data.id
  }
  // itens: troca a lista inteira (simples e sem sobras)
  await supabase.from('project_items').delete().eq('project_id', pid).eq('user_id', userId)
  const clean = items.filter(i => String(i.name || '').trim()).map((i, n) => ({ user_id: userId, project_id: pid, name: i.name.trim(), planned: r2(i.planned), sort_order: n }))
  if (clean.length) { const { error } = await supabase.from('project_items').insert(clean); if (error) throw error }
  const { data: saved } = await supabase.from('projects').select('*').eq('id', pid).maybeSingle()
  if (saved?.goal_id) await syncGoal(userId, saved, clean)
  return pid
}

// Excluir o projeto não apaga a meta (ela guarda dinheiro de verdade): só fica solta
export async function deleteProject(userId, id) {
  await supabase.from('project_items').delete().eq('project_id', id).eq('user_id', userId)
  await supabase.from('projects').delete().eq('id', id).eq('user_id', userId)
}
export async function setProjectStatus(userId, project, status, { goalToo = false } = {}) {
  await supabase.from('projects').update({ status }).eq('id', project.id).eq('user_id', userId)
  if (goalToo && project.goal_id) await supabase.from('financial_goals').update({ status: status === 'completed' ? 'completed' : 'active' }).eq('id', project.goal_id).eq('user_id', userId)
}
export async function unlinkGoal(userId, project) {
  await supabase.from('projects').update({ goal_id: null }).eq('id', project.id).eq('user_id', userId)
}
