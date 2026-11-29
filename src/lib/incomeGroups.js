// Grupos da renda (modelo "Receita do sucesso financeiro", Me Poupe!): cada categoria pertence a um grupo,
// e o lançamento herda o grupo da categoria. Compras do cartão contam uma a uma, pela categoria de cada compra.
import { expenseLines } from './overview.js'

export const GROUPS = [
  { id: 'essencial', label: 'Essencial', target: 55, color: '#2563eb', hint: 'O indispensável para viver' },
  { id: 'objetivos', label: 'Objetivos', target: 20, color: '#0f766e', hint: 'Reserva de emergência e metas de curto, médio e longo prazo' },
  { id: 'aposentadoria', label: 'Aposentadoria', target: 10, color: '#7c3aed', hint: 'Patrimônio de longo prazo' },
  { id: 'livre', label: 'Livre', target: 10, color: '#d97706', hint: 'Lazer e gastos pessoais sem culpa' },
  { id: 'educacao', label: 'Educação', target: 5, color: '#db2777', hint: 'Qualificação para ganhar mais no futuro' },
]
export const GROUP_BY_ID = Object.fromEntries(GROUPS.map(g => [g.id, g]))
export const DEFAULT_TARGETS = Object.fromEntries(GROUPS.map(g => [g.id, g.target]))

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

// Sugestão pelo nome e tipo, enquanto você não escolhe o grupo da categoria
export function suggestGroup(cat) {
  if (!cat || cat.type === 'income') return null
  const n = norm(cat.name)
  if (cat.type === 'investment') return /previd|aposent|longo prazo|pgbl|vgbl|inss/.test(n) ? 'aposentadoria' : 'objetivos'
  if (/cartao de credito|^cartao/.test(n)) return null   // a linha da fatura não conta: valem as compras de dentro
  if (/previd|aposent/.test(n)) return 'aposentadoria'
  if (/educa|curso|livro|escola|faculdade|pos-grad|idioma|ingles|treinamento|certifica/.test(n)) return 'educacao'
  if (/lazer|restaur|viage|cinema|stream|assinatura|presente|bar\b|shopping|compras online|diversao|hobby|passeio|delivery|ifood|beleza|roupa|vestu/.test(n)) return 'livre'
  if (/reserva|poupan|invest/.test(n)) return 'objetivos'
  return 'essencial'
}
export const groupOf = cat => (cat?.income_group && GROUP_BY_ID[cat.income_group] ? cat.income_group : suggestGroup(cat))

export function targetsOf(profile) {
  const t = profile?.income_targets
  return t && typeof t === 'object' ? { ...DEFAULT_TARGETS, ...t } : { ...DEFAULT_TARGETS }
}

const amt = t => Number(t.amount_actual) || 0
// Linhas que entram nos grupos: despesas (compras do cartão uma a uma) + investimentos
export function groupLines(txs, items = []) {
  const inv = (txs || []).filter(t => t.type === 'investment').map(t => ({ description: t.description, amount: amt(t), category_id: t.category_id ?? null, investment: true, date: t.transaction_date || null }))
  return [...expenseLines(txs || [], items || []), ...inv]
}
export const incomeOf = txs => (txs || []).filter(t => t.type === 'income').reduce((a, t) => a + amt(t), 0)

const r2 = v => Math.round(v * 100) / 100
// Soma por grupo com as categorias dentro. income = receitas do período; targets em %.
export function groupBreakdown(lines, cats, income, targets = DEFAULT_TARGETS) {
  const byId = new Map((cats || []).map(c => [String(c.id), c]))
  const acc = new Map()
  for (const l of lines) {
    const c = l.category_id == null ? null : byId.get(String(l.category_id))
    const g = c ? groupOf(c) : null
    const key = g || 'none'
    const o = acc.get(key) || { amount: 0, cats: new Map() }
    o.amount += l.amount
    const ck = c ? String(c.id) : 'none'
    const co = o.cats.get(ck) || { id: ck, name: c ? c.name : 'Sem categoria', icon: c?.icon || '•', type: c?.type, amount: 0, lines: [] }
    co.amount += l.amount; co.lines.push(l); o.cats.set(ck, co)
    acc.set(key, o)
  }
  const row = (g, o) => {
    const amount = r2(o?.amount || 0), pct = income > 0 ? amount / income * 100 : null, target = g ? Number(targets[g.id] ?? g.target) : null
    // Essencial e Livre/Educação são tetos (passar é ruim); Objetivos e Aposentadoria são pisos (ficar abaixo é o alerta)
    const floor = g && (g.id === 'objetivos' || g.id === 'aposentadoria')
    const status = pct == null || target == null ? null : floor ? (pct >= target ? 'ok' : pct >= target * 0.8 ? 'warn' : 'low') : (pct <= target ? 'ok' : pct <= target * 1.1 ? 'warn' : 'over')
    const list = [...(o?.cats.values() || [])].map(c => ({ ...c, amount: r2(c.amount), lines: [...c.lines].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || b.amount - a.amount) })).filter(c => c.amount > 0).sort((a, b) => b.amount - a.amount)
    return { ...(g || { id: 'none', label: 'Sem grupo', color: '#94a3b8', hint: 'Categorias sem grupo ou compras sem categoria' }), amount, pct, target, status, floor, cats: list }
  }
  const out = GROUPS.map(g => row(g, acc.get(g.id)))
  if (acc.get('none')?.amount > 0.009) out.push(row(null, acc.get('none')))
  return out
}
