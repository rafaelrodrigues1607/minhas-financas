// Limites do orçamento: função pura (app e servidor)
const ym = (y, m) => y * 12 + m

// Limite que vale em (y, m) para cada categoria: o "só este mês" ganha; senão o mais recente até esse mês
export function effectiveLimits(rows, y, m) {
  const out = new Map()
  const byCat = new Map()
  for (const r of rows) { const k = String(r.category_id); if (!byCat.has(k)) byCat.set(k, []); byCat.get(k).push(r) }
  for (const [k, list] of byCat) {
    const only = list.find(r => r.only_month && r.year === y && r.month === m)
    const base = list.filter(r => !r.only_month && ym(r.year, r.month) <= ym(y, m)).sort((a, b) => ym(b.year, b.month) - ym(a.year, a.month))[0]
    const pick = only || base
    if (pick && Number(pick.amount) > 0) out.set(k, { amount: Number(pick.amount), onlyMonth: !!only, from: pick })
  }
  return out
}

