// Emoji da categoria: o escolhido em Configurações → Categorias; sem ele (vazio ou "•"), um sugerido pelo nome
const RULES = [
  [/13|decimo/, '🎁'], [/\bplr\b|particip|\bppr\b|bonus|bônus/, '🏆'], [/ferias|férias/, '🏖️'], [/salari|salári|pro.?labore|holerite/, '💼'],
  [/aluguel|garag/, '🏠'], [/outras? receit|renda extra|freela/, '💰'], [/reembols|restitui|estorno/, '↩️'],
  [/compras? planejad/, '🛍️'], [/viage|passage|hotel|hosped/, '✈️'], [/mercad|supermerc|feira|hortifr/, '🛒'],
  [/dizimo|dízimo|igreja|oferta|doac|doaç/, '⛪'], [/cartao|cartão/, '💳'], [/combust|gasolin|posto/, '⛽'],
  [/transport|uber|carro|veicul|veícul|onibus|ônibus|estaciona|pedagio|pedágio/, '🚗'], [/saude|saúde|farm|medic|médic|hospital|dentist|odonto/, '🏥'],
  [/educa|escola|curso|faculd|livro/, '📚'], [/lazer|divers|cinema|passeio/, '🎉'], [/prestac|prestaç|financ|emprest|emprést|consorc|consórc/, '🏗️'],
  [/casa|morad|condom|reforma|manuten/, '🏠'], [/restaur|delivery|ifood|lanche|padaria|cafe|café/, '🍔'], [/pet|cachorr|gato|veterin/, '🐾'],
  [/presente/, '🎁'], [/previd|aposent|pgbl|vgbl/, '🏦'], [/invest|reserva|poupan|tesouro|acoes|ações/, '📈'],
  [/assinatur|stream|netflix|spotify/, '📺'], [/roupa|vestu|calçad|calcad/, '👕'], [/energia|\bluz\b/, '💡'], [/agua|água/, '💧'],
  [/internet|telefon|celular/, '📶'], [/impost|iptu|ipva|taxa|tribut/, '🧾'], [/beleza|cabel|estetic|estétic|academia/, '💇'],
  [/filh|crianç|crianc|bebe|bebê/, '🧸'], [/seguro/, '🛡️'],
]
const norm = s => String(s || '').toLowerCase()
export function catEmoji(c) {
  const own = String(c?.icon || '').trim()
  if (own && own !== '•') return own
  const n = norm(c?.name)
  return (RULES.find(([re]) => re.test(n)) || [, '🏷️'])[1]
}
