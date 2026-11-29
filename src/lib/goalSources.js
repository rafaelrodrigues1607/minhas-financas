// De onde vem o "já tenho" de uma meta: aplicações escolhidas uma a uma e/ou grupos inteiros
// (ex.: "Previdência" = todas as previdências, inclusive as que entrarem depois).
// Guardado em financial_goals.investment_sources como ['inv:<id>', 'grp:<chave>'].

export const GROUP_LABEL = {
  previdencia: 'Previdência privada',
  renda_variavel: 'Renda variável',
  tesouro: 'Tesouro Direto',
  renda_fixa: 'Renda fixa',
  time_deposit: 'Time Deposit (US$)',
  cripto: 'Cripto',
  imoveis: 'Imóveis',
  outros: 'Outros',
}

// produto do extrato (Inter) pelo nome da aplicação sincronizada; sem extrato, pelo tipo e pelo nome
export function groupOfInv(inv, productByName) {
  const p = productByName?.get(inv.name)
  if (p && GROUP_LABEL[p]) return p
  const n = String(inv.name || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  if (/previd|\bprev\b|pgbl|vgbl|aposent/.test(n)) return 'previdencia'
  if (inv.type === 'stocks') return 'renda_variavel'
  if (/tesouro|selic|ipca\+|prefixado/.test(n)) return 'tesouro'
  if (inv.type === 'crypto') return 'cripto'
  if (inv.type === 'real_estate') return 'imoveis'
  if (inv.type === 'other') return 'outros'
  return 'renda_fixa'
}

export function sourcesOf(goal) {
  if (Array.isArray(goal.investment_sources) && goal.investment_sources.length) return goal.investment_sources
  return goal.investment_id ? ['inv:' + goal.investment_id] : []
}

// aplicações que contam para a meta (sem repetir) e o saldo somado
export function resolveSources(sources, invs, productByName) {
  const groups = new Set(sources.filter(s => s.startsWith('grp:')).map(s => s.slice(4)))
  const ids = new Set(sources.filter(s => s.startsWith('inv:')).map(s => s.slice(4)))
  const list = invs.filter(i => ids.has(String(i.id)) || (groups.has(groupOfInv(i, productByName)) && i.status !== 'closed'))
  const missing = [...ids].filter(id => !invs.some(i => String(i.id) === id)).length
  const total = Math.round(list.reduce((a, i) => a + Number(i.current_amount || 0), 0) * 100) / 100
  const labels = [...[...groups].map(g => `${GROUP_LABEL[g] || g} (grupo)`), ...invs.filter(i => ids.has(String(i.id)) && !groups.has(groupOfInv(i, productByName))).map(i => i.name)]
  return { list, total, labels, missing, closed: list.filter(i => ids.has(String(i.id)) && i.status === 'closed') }
}

// Exclusividade: aplicação ou grupo usado numa meta não pode entrar em outra (o mesmo dinheiro não conta duas vezes).
// Devolve o que as OUTRAS metas já ocupam: aplicação → título da meta, grupo → título da meta.
export function claimedByOthers(goals, exceptId, invs, productByName) {
  const invs2 = new Map(), groups = new Map()
  for (const g of goals) {
    if (exceptId && String(g.id) === String(exceptId)) continue
    if (g.status === 'completed') continue   // meta concluída libera as aplicações
    const src = sourcesOf(g)
    for (const k of src) if (k.startsWith('grp:')) groups.set(k.slice(4), g.title)
    for (const i of resolveSources(src, invs, productByName).list) invs2.set(String(i.id), g.title)
  }
  return { invs: invs2, groups }
}
// Conflito ao salvar: devolve a mensagem, ou null se está tudo livre
export function sourcesConflict(sources, goals, exceptId, invs, productByName) {
  const c = claimedByOthers(goals, exceptId, invs, productByName)
  for (const k of sources) {
    if (k.startsWith('grp:')) {
      const g = k.slice(4)
      if (c.groups.has(g)) return `O grupo ${GROUP_LABEL[g] || g} já está na meta "${c.groups.get(g)}".`
      const taken = invs.find(i => i.status !== 'closed' && groupOfInv(i, productByName) === g && c.invs.has(String(i.id)))
      if (taken) return `${taken.name} (do grupo ${GROUP_LABEL[g] || g}) já está na meta "${c.invs.get(String(taken.id))}".`
    } else if (c.invs.has(k.slice(4))) {
      const i = invs.find(x => String(x.id) === k.slice(4))
      return `${i?.name || 'Essa aplicação'} já está na meta "${c.invs.get(k.slice(4))}".`
    }
  }
  return null
}
