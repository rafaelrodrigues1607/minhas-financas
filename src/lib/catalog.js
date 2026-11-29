// Categorias e empregadores editáveis em Configurações (antes ficavam fixos no código).
import { supabase } from './supabase.js'

// Usado só na primeira vez, enquanto a lista ainda não foi salva no perfil
const FIRST_EMPLOYERS = ['Poliedro', 'CTIS TECNOLOGIA S.A.', 'SQUADRA TECNOLOGIA S/A']
const sortPt = list => [...new Set(list.map(s => String(s).trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'))

// { list, saved } — saved=false quando a coluna ainda não existe ou a lista nunca foi salva
export async function loadEmployers(userId) {
  const { data, error } = await supabase.from('user_profiles').select('employers').eq('id', userId)
  const row = Array.isArray(data) ? data[0] : data
  if (!error && Array.isArray(row?.employers)) return { list: sortPt(row.employers), saved: true, ready: true }
  const { data: used } = await supabase.from('transactions').select('empregador').eq('user_id', userId).not('empregador', 'is', null).limit(2000)
  return { list: sortPt([...FIRST_EMPLOYERS, ...(used || []).map(t => t.empregador)]), saved: false, ready: !error }
}

export async function saveEmployers(userId, list) {
  const { error } = await supabase.from('user_profiles').upsert({ id: userId, employers: sortPt(list) })
  if (error) throw new Error(/employers/.test(error.message) ? 'Falta rodar o script supabase/2026-11-empregadores.sql no Supabase.' : error.message)
}

// Tabelas que apontam para uma categoria (para trocar antes de excluir)
const REFS = ['transactions', 'recurring_rules', 'card_invoice_items', 'category_rules']

export async function categoryUsage(userId, catId) {
  const counts = await Promise.all(REFS.map(t => supabase.from(t).select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('category_id', catId).then(r => r.count || 0)))
  return counts.reduce((a, b) => a + b, 0)
}

// Exclui a categoria; se `moveTo` vier, os lançamentos, recorrentes, compras e regras passam para ela antes
export async function deleteCategory(userId, catId, moveTo) {
  if (moveTo) for (const t of REFS) await supabase.from(t).update({ category_id: moveTo }).eq('user_id', userId).eq('category_id', catId)
  await supabase.from('category_budgets').delete().eq('user_id', userId).eq('category_id', catId)
  const { error } = await supabase.from('categories').delete().eq('id', catId).eq('user_id', userId)
  if (error) throw new Error(/foreign key|violates/i.test(error.message) ? 'Essa categoria ainda está em uso. Escolha para qual categoria mover os lançamentos.' : error.message)
}
