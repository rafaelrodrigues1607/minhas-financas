// Tipos de aviso: campos disponíveis, texto padrão e exemplo. Puro (usado no servidor, que envia, e no app, que edita e mostra a prévia).
// O texto de cada aviso é um modelo: {campo} é trocado pelo dado real na hora de enviar.

export const KINDS = [
  {
    id: 'pending', label: 'Pendências', icon: '📋', pending: true,
    hint: 'Um resumo por dia, às 8h, com o que vale resolver no app (comprovante faltando, fatura para importar, backup parado…). Só chega quando há alguma pendência. Escolha abaixo o que entra.',
    toggle: 'alert_pending',
    fields: { total: '"5 pendências" ou "1 pendência"', resumo: 'lista curta por tipo', primeira: 'a primeira pendência' },
    title: '📋 {total} para resolver', body: '{resumo}',
    sample: { total: '5 pendências', resumo: '2 contas pagas sem comprovante · 1 fatura para importar · 1 meta atrasada · 1 backup parado', primeira: 'Condomínio sem comprovante' },
  },
  {
    id: 'due', label: 'Vencimento de despesa', icon: '⚠️',
    hint: 'Despesas pendentes (fora os cartões), antes de vencer.',
    toggle: 'alert_day_before', days: { field: 'due_days', label: 'Quantos dias antes', options: [1, 2, 3, 5, 7] },
    fields: { descricao: 'nome da despesa', valor: 'valor', vencimento: 'data (dd/mm)', quando: '"hoje", "amanhã" ou "em 3 dias"', dias: 'número de dias' },
    title: '⚠️ {descricao} vence {quando}', body: '{valor} · vence {vencimento}',
    sample: { descricao: 'Aluguel', valor: 'R$ 1.500,00', vencimento: '05/12', quando: 'amanhã', dias: '1' },
  },
  {
    id: 'overdue', label: 'Despesa atrasada', icon: '🚨',
    hint: 'Despesas e faturas não pagas depois do vencimento (um aviso por dia).',
    toggle: 'alert_overdue', days: { field: 'overdue_days', label: 'Avisar por quantos dias', options: [1, 3, 5, 7, 10, 15] },
    fields: { descricao: 'nome da despesa ou do cartão', valor: 'valor', vencimento: 'data (dd/mm)', atraso: '"há 2 dias"', dias: 'número de dias' },
    title: '🚨 {descricao} está atrasada', body: '{atraso} · {valor}',
    sample: { descricao: 'Condomínio', valor: 'R$ 272,79', vencimento: '10/11', atraso: 'há 2 dias', dias: '2' },
  },
  {
    id: 'card', label: 'Fatura do cartão', icon: '💳',
    hint: 'Antes de vencer e no dia do vencimento.',
    toggle: 'alert_cards', days: { field: 'card_alert_days', label: 'Quantos dias antes', options: [1, 2, 3, 5, 7] },
    fields: { cartao: 'nome do cartão', valor: 'valor da fatura', vencimento: 'data (dd/mm)', quando: '"hoje" ou "em 3 dias"', dias: 'número de dias' },
    title: '💳 Fatura {cartao} vence {quando}', body: '{valor} · vence {vencimento}',
    sample: { cartao: 'Cartão C6', valor: 'R$ 1.875,92', vencimento: '10/12', quando: 'em 3 dias', dias: '3' },
  },
  {
    id: 'card_import', label: 'Importar a fatura', icon: '📄',
    hint: 'Lembrete quando a fatura está perto de vencer e as compras ainda não foram importadas.',
    toggle: 'alert_card_import',
    fields: { cartao: 'nome do cartão', vencimento: 'data (dd/mm)' },
    title: '📄 Importe a fatura {cartao}', body: 'Vence {vencimento} e as compras ainda não foram importadas',
    sample: { cartao: 'Cartão Caixa', vencimento: '11/12' },
  },
  {
    id: 'budget', label: 'Orçamento', icon: '🧮',
    hint: 'Quando uma categoria chega perto do limite e quando estoura (um aviso de cada no mês).',
    toggle: 'alert_budget', pct: { field: 'budget_warn_pct', label: 'Primeiro aviso ao chegar em', options: [50, 70, 80, 90] },
    fields: { categoria: 'categoria', gasto: 'gasto no mês', limite: 'limite', percentual: 'percentual usado', situacao: '"chegou a 85%" ou "estourou"' },
    title: '🧮 {categoria} {situacao} do orçamento', body: '{gasto} de {limite} neste mês',
    sample: { categoria: 'Mercado', gasto: 'R$ 1.280,00', limite: 'R$ 1.500,00', percentual: '85%', situacao: 'chegou a 85%' },
  },
  {
    id: 'asset_cost', label: 'Custos dos bens (IPVA, IPTU…)', icon: '🏠',
    hint: 'Custos por ano e por mês cadastrados em Patrimônio → Bens: antes de vencer e no dia.',
    toggle: 'alert_assets', days: { field: 'asset_days', label: 'Quantos dias antes', options: [1, 3, 5, 7, 10, 15, 30] },
    fields: { custo: 'nome do custo (ex.: IPVA)', bem: 'nome do bem', valor: 'valor desta parcela', vencimento: 'data (dd/mm)', quando: '"hoje" ou "em 7 dias"', parcela: '"(1/3)" quando é parcelado' },
    title: '🏠 {custo} de {bem} vence {quando}', body: '{valor} {parcela} · vence {vencimento}',
    sample: { custo: 'IPVA', bem: 'Carro', valor: 'R$ 866,67', vencimento: '15/01', quando: 'em 7 dias', parcela: '(1/3)' },
  },
  {
    id: 'fipe', label: 'Valor FIPE dos veículos', icon: '🚗',
    hint: 'Quando sai a tabela FIPE do mês e o valor do veículo muda (Patrimônio → Bens ligados à FIPE).',
    toggle: 'alert_fipe',
    fields: { bem: 'nome do bem', valor: 'valor novo', anterior: 'valor anterior', variacao: '"caiu 1,2% (−R$ 950,00)"', mes: 'mês da tabela' },
    title: '🚗 FIPE de {bem} {variacao}', body: 'Agora {valor} (antes {anterior}) · tabela de {mes}',
    sample: { bem: 'Carro', valor: 'R$ 77.218,00', anterior: 'R$ 78.168,00', variacao: 'caiu 1,2% (−R$ 950,00)', mes: 'dezembro de 2026' },
  },
  {
    id: 'month_summary', label: 'Resumo do fim do mês', icon: '📅',
    hint: 'No último dia do mês: o que já está planejado para o mês seguinte.',
    toggle: 'alert_month_summary',
    fields: { mes: 'mês seguinte', receitas: 'receitas', despesas: 'despesas', investir: 'investimentos', sobra: 'sobra (ou falta) prevista', contas: 'quantidade de contas a vencer', total_contas: 'total a vencer', primeiras: 'primeiras contas' },
    title: '📅 Amanhã começa {mes}: vencimentos chegando',
    body: 'Receitas {receitas} · Despesas {despesas}\n{sobra}\n{contas} contas a vencer ({total_contas}). Primeiras: {primeiras}',
    sample: { mes: 'dezembro', receitas: 'R$ 9.473,34', despesas: 'R$ 4.448,71', investir: 'R$ 384,39', sobra: 'Sobra prevista: R$ 4.640,24', contas: '4', total_contas: 'R$ 4.148,71', primeiras: 'Aluguel 05/12 (R$ 1.500,00), Condomínio 08/12 (R$ 272,79)' },
  },
  {
    id: 'plan', label: 'Planos gratuitos (Supabase e Vercel)', icon: '🛡️',
    hint: 'Quando espaço, tráfego, usuários, tempo do envio diário ou backup ficam perto do limite (70%) ou em risco (90%). Avisa uma vez por mês em cada nível.',
    toggle: 'alert_plan',
    fields: { item: 'o que está no limite', situacao: '"perto do limite" ou "em risco"', detalhe: 'quanto já foi usado' },
    title: '🛡️ {item}: {situacao}', body: '{detalhe}',
    sample: { item: 'Espaço do banco (Supabase)', situacao: 'perto do limite', detalhe: '362,0 MB de 500 MB (72%).' },
  },
  {
    id: 'backup', label: 'Falha no backup', icon: '⚠️',
    hint: 'Quando o backup diário no Google Drive não dá certo.',
    toggle: 'alert_backup',
    fields: { data: 'data do backup' },
    title: '⚠️ Backup não foi feito', body: 'O backup de {data} no Google Drive falhou. Toque para ver o motivo.',
    sample: { data: '30/11' },
  },
]
export const KIND_BY_ID = Object.fromEntries(KINDS.map(k => [k.id, k]))

// Troca {campo} pelo valor; campo desconhecido ou vazio some (o aviso nunca quebra)
export function fill(tpl, vars) {
  return String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? String(vars[k]) : '')).replace(/[ \t]{2,}/g, ' ').trim()
}
// Texto final do aviso com o modelo do usuário (ou o padrão)
export function renderNotice(kindId, vars, templates) {
  const k = KIND_BY_ID[kindId]
  const t = (templates && templates[kindId]) || {}
  return {
    title: fill(t.title != null && String(t.title).trim() ? t.title : k?.title, vars) || k?.label || 'Aviso',
    body: fill(t.body != null && String(t.body).trim() ? t.body : k?.body, vars),
  }
}

export const NOTIF_DEFAULTS = { enabled: true, alert_day_before: true, due_days: 1, alert_overdue: true, overdue_days: 5, alert_cards: true, card_alert_days: 3, alert_card_import: true, alert_budget: true, budget_warn_pct: 80, alert_month_summary: true, alert_backup: true, alert_assets: true, asset_days: 7, alert_fipe: false, alert_plan: true, alert_pending: true }
