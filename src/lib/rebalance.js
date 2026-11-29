// Rebalanceamento pelo aporte (sem vender nada): quanto colocar em cada classe para chegar mais perto da proporção alvo.
// current: { classe: valor atual }, targets: { classe: % alvo }, aporte: valor do mês → { classe: valor a aportar }
const r2 = v => Math.round(v * 100) / 100
export function splitContribution(current, targets, aporte) {
  const keys = Object.keys(targets).filter(k => Number(targets[k]) > 0)
  const sumPct = keys.reduce((a, k) => a + Number(targets[k]), 0)
  const out = Object.fromEntries(Object.keys({ ...current, ...targets }).map(k => [k, 0]))
  if (!(aporte > 0) || !sumPct) return out
  const total = Object.values(current).reduce((a, v) => a + Number(v || 0), 0) + aporte
  const w = k => Number(targets[k]) / sumPct   // percentuais normalizados (se não somarem 100)
  // quanto falta em cada classe para o alvo depois do aporte
  const gap = Object.fromEntries(keys.map(k => [k, Math.max(0, total * w(k) - Number(current[k] || 0))]))
  const gapSum = keys.reduce((a, k) => a + gap[k], 0)
  if (gapSum >= aporte) {
    for (const k of keys) out[k] = aporte * gap[k] / gapSum   // não dá para cobrir tudo: na proporção do que falta
  } else {
    const rest = aporte - gapSum                                 // cobre o que falta e divide a sobra pelos alvos
    for (const k of keys) out[k] = gap[k] + rest * w(k)
  }
  // arredonda mantendo a soma igual ao aporte
  const ks = keys.sort((a, b) => out[b] - out[a])
  let acc = 0
  for (const k of ks) { out[k] = r2(out[k]); acc = r2(acc + out[k]) }
  if (ks.length) out[ks[0]] = r2(out[ks[0]] + (aporte - acc))
  return out
}
