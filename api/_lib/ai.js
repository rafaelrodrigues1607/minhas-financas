// Leitura de fatura por IA. Para trocar de modelo: variável AI_MODEL na Vercel.
// Para trocar de empresa: AI_PROVIDER + um adaptador novo neste arquivo.
import Anthropic from '@anthropic-ai/sdk'

export const DEFAULT_MODEL = 'claude-haiku-5-5'
// Modelos que podem ser escolhidos em Configurações (user_profiles.ai_model); qualquer outro valor é ignorado
export const AI_MODELS = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5']
export const resolveModel = choice => AI_MODELS.includes(choice) ? choice : (process.env.AI_MODEL || DEFAULT_MODEL)
// modelo escolhido pelo usuário (sem a coluna no banco, vale o padrão)
export async function userModel(supabase, userId) {
  const { data, error } = await supabase.from('user_profiles').select('ai_model').eq('id', userId).maybeSingle()
  return resolveModel(error ? null : data?.ai_model)
}
// Sonnet e Opus 5.5: se a IA recusar o pedido, a própria Anthropic tenta de novo com outro modelo (fallback no servidor)
const WITH_FALLBACK = new Set(['claude-sonnet-5-5', 'claude-opus-5-5'])

// US$ por milhão de tokens (entrada, saída) — usado só para mostrar o gasto no app
const PRICES = {
  'claude-haiku-5-5': [0.10, 0.50],
  'claude-sonnet-5-5': [2, 10],
  'claude-opus-5-5': [4, 20],
}

export function costUsd(model, inputTokens, outputTokens) {
  const [pin, pout] = PRICES[model] || PRICES[DEFAULT_MODEL]
  return (inputTokens * pin + outputTokens * pout) / 1e6
}

const nullable = schema => ({ anyOf: [schema, { type: 'null' }] })

export const INVOICE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['bank', 'card_last_digits', 'due_date', 'statement_total', 'next_invoice_forecast', 'remaining_installments_total', 'items'],
  properties: {
    bank: { type: 'string' },
    card_last_digits: nullable({ type: 'string' }),
    due_date: nullable({ type: 'string', format: 'date' }),
    statement_total: nullable({ type: 'number' }),
    next_invoice_forecast: nullable({ type: 'number' }),
    remaining_installments_total: nullable({ type: 'number' }),
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['date', 'description', 'installment_number', 'installment_total', 'amount', 'kind', 'card_last_digits', 'category'],
        properties: {
          date: { type: 'string' },
          description: { type: 'string' },
          installment_number: nullable({ type: 'integer' }),
          installment_total: nullable({ type: 'integer' }),
          amount: { type: 'number' },
          kind: { type: 'string', enum: ['purchase', 'fee', 'credit', 'payment', 'previous_balance'] },
          card_last_digits: nullable({ type: 'string' }),
          category: nullable({ type: 'string' }),
        },
      },
    },
  },
}

const SYSTEM = `Você extrai os lançamentos de faturas de cartão de crédito brasileiras para um app de finanças pessoais.
A fatura chega como PDF ou como texto copiado e colado pelo usuário (no texto, colunas podem vir desalinhadas, quebradas em várias linhas ou sem cabeçalhos).

Regras:
- Liste TODAS as linhas de lançamento da fatura, de todos os cartões (físico, virtual, adicional) e de todas as seções (compras, compras parceladas, anuidade, tarifas, créditos, ajustes). Não pule nenhuma e não invente nenhuma.
- Não inclua linhas de subtotal ou total ("Total COMPRAS", "Total final"), nem tabelas de simulação de parcelamento, juros ou limites.
- date: a data da linha exatamente como aparece, no formato DD/MM.
- description: o nome do estabelecimento SEM a informação de parcela. Ex.: "SAMSUNG TAGUATING 02 DE 10" → description "SAMSUNG TAGUATING", installment_number 2, installment_total 10. Aceite formatos "02 DE 10", "02/10", "PARC 02/10". Se a parcela estiver quebrada em duas linhas (ex.: "01 DE" e "03" abaixo), junte.
- installment_number/installment_total: null para compras à vista.
- amount: sempre positivo, em reais (para compras internacionais, use o valor em R$ já convertido).
- kind:
  - "previous_balance": total/saldo da fatura anterior.
  - "payment": pagamento da fatura anterior ("OBRIGADO PELO PAGAMENTO", "PAGAMENTO EFETUADO").
  - "credit": estornos, ajustes a crédito, cashback, devoluções (valores marcados como crédito, sufixo "C" ou sinal negativo).
  - "fee": anuidade, tarifas, IOF, juros, encargos, multa (ignore os de valor zero, como anuidade isenta).
  - "purchase": todas as compras, à vista ou parceladas.
- card_last_digits: só os 4 últimos dígitos do cartão daquela linha, se aparecerem; senão null.
- category: escolha exatamente um nome da lista de categorias informada que melhor descreva a compra, ou null se nenhuma servir. Use null para payment e previous_balance.
- due_date: data de vencimento da fatura (AAAA-MM-DD), ou null se não aparecer. statement_total: "valor total desta fatura", ou null se não aparecer. Nunca calcule nem invente esses dois valores.
- next_invoice_forecast: valor previsto para a próxima fatura, se impresso (ex.: "Saldo previsto próxima fatura"); senão null.
- remaining_installments_total: total de parcelas/despesas a vencer, se impresso (ex.: "Despesas a vencer"); senão null.
- Nunca copie CPF, endereço, número completo do cartão, código de barras ou nome do titular.`

export class AiError extends Error {
  constructor(code, message, status = 502) { super(message); this.code = code; this.status = status }
}

// Chamada genérica: documento (PDF ou texto) + instruções + formato de saída
async function anthropicExtract({ pdfBase64, images, text, model, system, schema, docLabel, userText }) {
  // espaços, aspas e quebras de linha costumam vir junto ao colar a chave
  const apiKey = (process.env.ANTHROPIC_API_KEY || '').trim().replace(/^["']|["']$/g, '')
  if (!apiKey) throw new AiError('AI_NOT_CONFIGURED', 'A chave da IA (ANTHROPIC_API_KEY) não está configurada na Vercel.', 503)
  if (!apiKey.startsWith('sk-ant-')) throw new AiError('AI_KEY_INVALID', 'O valor de ANTHROPIC_API_KEY na Vercel não parece uma chave da Anthropic (deveria começar com "sk-ant-").', 502)
  const client = new Anthropic({ apiKey })
  let response
  try {
    const extra = WITH_FALLBACK.has(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}
    response = await (extra.betas ? client.beta.messages : client.messages).create({
      ...extra,
      model,
      max_tokens: 16000,
      system,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
      messages: [{
        role: 'user',
        content: [
          // PDF, ou fotos/prints (uma ou mais páginas, na ordem), ou texto colado
          ...(pdfBase64 ? [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 } }]
            : images?.length ? [...images.map(img => ({ type: 'image', source: { type: 'base64', media_type: img.media_type, data: img.data } })),
                { type: 'text', text: `As ${images.length > 1 ? `${images.length} imagens acima são páginas/prints da mesma ${docLabel}, em ordem; não repita lançamentos que aparecem em duas imagens` : `imagem acima é uma foto ou print da ${docLabel}`}.` }]
            : [{ type: 'text', text: `Texto do documento copiado pelo usuário:\n<${docLabel}>\n${text}\n</${docLabel}>` }]),
          { type: 'text', text: userText },
        ],
      }],
    })
  } catch (e) {
    const detail = `(${e.status ?? '?'}: ${e.error?.error?.message || e.message})`
    if (e instanceof Anthropic.AuthenticationError) {
      throw new AiError('AI_KEY_INVALID', `A Anthropic recusou a chave ${detail}. Confira ANTHROPIC_API_KEY na Vercel ou gere uma nova chave no painel.`, 502)
    }
    if (e instanceof Anthropic.PermissionDeniedError) {
      throw new AiError('AI_FORBIDDEN', `A chave não tem permissão para usar a IA ${detail}. Confira a conta da API no painel da Anthropic.`, 502)
    }
    if (e instanceof Anthropic.RateLimitError) throw new AiError('AI_RATE_LIMIT', 'A IA está com muitas requisições agora. Tente de novo em alguns minutos.', 429)
    if (e instanceof Anthropic.BadRequestError) throw new AiError('AI_BAD_REQUEST', `A IA recusou o pedido ${detail}`, 502)
    if (e instanceof Anthropic.APIError) throw new AiError('AI_ERROR', `Erro na IA ${detail}`, 502)
    throw new AiError('AI_UNREACHABLE', 'Não foi possível falar com a IA. Tente de novo.', 502)
  }

  const usage = { model: response.model || model, input_tokens: response.usage?.input_tokens || 0, output_tokens: response.usage?.output_tokens || 0 }
  if (response.stop_reason === 'refusal') throw Object.assign(new AiError('AI_REFUSED', 'A IA não processou este arquivo.'), { usage })
  if (response.stop_reason === 'max_tokens') throw Object.assign(new AiError('AI_TRUNCATED', 'O documento é longo demais para uma leitura. Tente um período menor (menos páginas).'), { usage })
  const output = response.content.filter(b => b.type === 'text').map(b => b.text).join('')
  let data
  try { data = JSON.parse(output) } catch { throw Object.assign(new AiError('AI_BAD_OUTPUT', 'A IA devolveu uma resposta ilegível. Tente de novo.'), { usage }) }
  return { data, usage }
}

const PROVIDERS = { anthropic: anthropicExtract }

function provider() {
  const p = PROVIDERS[process.env.AI_PROVIDER || 'anthropic']
  if (!p) throw new AiError('AI_NOT_CONFIGURED', `AI_PROVIDER desconhecido: ${process.env.AI_PROVIDER}`, 503)
  return p
}

export async function extractInvoice({ pdfBase64, images, text, categories, model }) {
  return provider()({
    pdfBase64, images, text, model: resolveModel(model), system: SYSTEM, schema: INVOICE_SCHEMA, docLabel: 'fatura',
    userText: `Categorias disponíveis: ${categories.length ? categories.join(' | ') : '(nenhuma)'}\n\nExtraia esta fatura.`,
  })
}

// ---------- Extratos de investimentos (Inter) ----------
const PRODUCT_ENUM = ['tesouro', 'renda_fixa', 'renda_variavel', 'previdencia', 'time_deposit']
const num = nullable({ type: 'number' })
const str = nullable({ type: 'string' })
const date = nullable({ type: 'string', format: 'date' })

export const INVEST_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['institution', 'kind', 'start_date', 'end_date', 'initial_total', 'final_total', 'class_totals', 'movements', 'positions', 'income'],
  properties: {
    institution: { type: 'string' },
    kind: { type: 'string', enum: ['movimentacoes', 'posicao', 'conta_corrente'] },
    start_date: date,
    end_date: { type: 'string', format: 'date' },
    initial_total: num,
    final_total: num,
    class_totals: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['product', 'direction', 'amount', 'currency'], properties: {
      product: { type: 'string', enum: PRODUCT_ENUM }, direction: { type: 'string', enum: ['entrada', 'saida', 'posicao'] }, amount: { type: 'number' }, currency: { type: 'string', enum: ['BRL', 'USD'] },
    } } },
    movements: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['date', 'product', 'asset', 'code', 'quantity', 'amount', 'currency', 'iof_pct', 'ir_pct', 'net_amount'], properties: {
      date: { type: 'string', format: 'date' }, product: { type: 'string', enum: PRODUCT_ENUM }, asset: { type: 'string' }, code: str, quantity: num,
      amount: { type: 'number' }, currency: { type: 'string', enum: ['BRL', 'USD'] }, iof_pct: num, ir_pct: num, net_amount: num,
    } } },
    positions: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['product', 'asset_group', 'asset', 'code', 'application_date', 'maturity_date', 'quantity', 'invested', 'gross', 'net', 'rate'], properties: {
      product: { type: 'string', enum: PRODUCT_ENUM }, asset_group: { type: 'string' }, asset: { type: 'string' }, code: str, application_date: date, maturity_date: date,
      quantity: num, invested: num, gross: { type: 'number' }, net: num, rate: str,
    } } },
    income: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['date', 'asset', 'kind', 'quantity', 'amount'], properties: {
      date: { type: 'string', format: 'date' }, asset: { type: 'string' }, kind: { type: 'string', enum: ['rendimento', 'dividendos', 'jcp', 'fracoes', 'outro'] }, quantity: num, amount: { type: 'number' },
    } } },
  },
}

const INVEST_SYSTEM = `Você extrai dados de extratos de investimentos de bancos brasileiros (começando pelo Inter) para um app de finanças pessoais.
O documento é de um destes tipos:
- "movimentacoes" (Extrato de movimentações): período (start_date, end_date), patrimônio inicial e final, totais de Entradas e Saídas por classe e a lista de movimentações em ordem de data.
- "posicao" (Extrato de posição / posição consolidada): data da posição (end_date), total (final_total), total por classe e cada aplicação.
- "conta_corrente" (Extrato da conta corrente): período (start_date, end_date) e, em income, SÓ os proventos da renda variável — as linhas "Crédito Evento B3" (dividendos, juros sobre capital próprio, rendimentos de FII, venda de frações). Ignore todo o resto (resgates de CDB, Tesouro, Pix, compras, salário…).

Regras:
- institution: o banco em minúsculas (ex.: "inter").
- product: tesouro (Tesouro Direto), renda_fixa (CDB, LCI, LCA…), renda_variavel (ações, FIIs), previdencia, time_deposit.
- movements: TODAS as linhas de movimentação, sem pular e sem inventar. amount positivo para entradas/aplicações/compras/contribuições e NEGATIVO para saídas/resgates/vendas, como no extrato. Valores em dólar com currency "USD". asset: nome completo do ativo como no extrato, juntando nomes quebrados em várias linhas (ex.: "Tesouro IPCA 2032", "ICATU VANGUARDA FIC RF INFLAÇÃO CURTA PREVIDENCIÁRIO", "ITUB4F", "CDB POS INTER"). code: código do ativo se houver (ex.: "CDBC253WB4B"), senão null. quantity como no extrato (negativa nos resgates). iof_pct e ir_pct em % e net_amount (valor líquido) quando houver.
- class_totals: no extrato de movimentações, os valores de Entradas (direction "entrada") e Saídas (direction "saida") de cada classe, sempre positivos; no extrato de posição, o total de cada classe (direction "posicao").
- positions (só no extrato de posição): uma linha por aplicação. asset_group: o título ou ativo (ex.: "Tesouro IPCA 2032", "CDB POS DI LIQUIDEZ DIARIA", "HGLG11", nome do plano de previdência). asset: igual ao asset_group, exceto em renda fixa, onde é o código da aplicação (ex.: "CDBC253WB4B"). application_date, maturity_date, quantity, invested (valor aplicado), gross (valor bruto), net (valor líquido) e rate (ex.: "100,00% CDI") quando houver.
- income (só no extrato da conta corrente): uma linha por crédito, sem pular e sem juntar créditos iguais do mesmo dia. asset: o ticker em maiúsculas, sem o "F" do fracionário (ex.: "* Prov * Rendimento 18 Btlg11" → "BTLG11"). kind: rendimento (rendimento de FII), dividendos, jcp (juros sobre capital), fracoes (venda de frações) ou outro. quantity: o número antes do ticker (cotas/ações), ou null. amount: o valor positivo.
- No extrato da conta corrente: class_totals, movements e positions vazios; initial_total e final_total null.
- No tipo que não se aplica, devolva a lista vazia. Datas em AAAA-MM-DD.
- Nunca copie CPF, número da conta ou nome do titular.`

export async function extractInvestStatement({ pdfBase64, images, text, model }) {
  return provider()({
    pdfBase64, images, text, model: resolveModel(model), system: INVEST_SYSTEM, schema: INVEST_SCHEMA, docLabel: 'extrato',
    userText: 'Extraia este extrato (investimentos ou conta corrente).',
  })
}

// ---------- Contracheques (holerites) ----------
export const PAYSLIP_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['employer', 'kind', 'ref_year', 'ref_month', 'pay_date', 'gross', 'deductions', 'net', 'inss', 'irrf', 'has_vacation', 'lines'],
  properties: {
    employer: str,
    kind: { type: 'string', enum: ['salario', 'decimo1', 'decimo2', 'plr', 'ferias', 'outro'] },
    ref_year: { type: 'integer' },
    ref_month: { type: 'integer' },
    pay_date: date,
    gross: { type: 'number' },
    deductions: { type: 'number' },
    net: { type: 'number' },
    inss: num,
    irrf: num,
    has_vacation: { type: 'boolean' },
    lines: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'type', 'reference', 'amount'], properties: {
      name: { type: 'string' }, type: { type: 'string', enum: ['provento', 'desconto'] }, reference: str, amount: { type: 'number' },
    } } },
  },
}
const PAYSLIP_SYSTEM = `Você lê contracheques (holerites, recibos de pagamento) de empresas brasileiras para um app de finanças pessoais.
Regras:
- kind: "salario" (folha mensal, mesmo quando traz férias junto), "decimo1" (13º salário 1ª parcela / adiantamento), "decimo2" (13º 2ª parcela ou parcela única), "plr" (participação nos lucros/resultados, PPR), "ferias" (recibo de férias separado da folha), "outro" (rescisão, bônus ou qualquer outro).
- ref_year/ref_month: a competência (mês de referência) impressa. pay_date: a data do crédito/pagamento (AAAA-MM-DD) se aparecer; senão null.
- employer: nome da empresa como impresso (sem CNPJ).
- lines: TODAS as linhas de proventos (vencimentos) e de descontos, sem pular e sem inventar, com o nome como impresso, a coluna referência (dias, horas, %) quando houver e o valor sempre positivo. Não inclua totais nem linhas só informativas (base de cálculo do INSS/FGTS/IR, FGTS do mês, salário-base informativo do rodapé).
- gross: total de proventos/vencimentos; deductions: total de descontos; net: valor líquido a receber. Use os totais impressos.
- inss: soma das linhas de INSS (contribuição previdenciária) e irrf: soma das linhas de imposto de renda retido na fonte (IRRF), inclusive sobre férias; null se não houver.
- has_vacation: true se houver linhas de férias (férias, 1/3 de férias, abono pecuniário) neste contracheque.
- Nunca copie CPF, PIS, matrícula, dados bancários, endereço ou o nome do funcionário.`

export async function extractPayslip({ pdfBase64, images, text, model }) {
  return provider()({
    pdfBase64, images, text, model: resolveModel(model), system: PAYSLIP_SYSTEM, schema: PAYSLIP_SCHEMA, docLabel: 'contracheque',
    userText: 'Leia este contracheque.',
  })
}

// ---------- Análise do mês em linguagem natural ----------
export const MONTH_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['titulo', 'analise', 'dicas'],
  properties: {
    titulo: { type: 'string', description: 'Uma frase curta que resume o mês' },
    analise: { type: 'array', items: { type: 'string' }, description: '2 ou 3 parágrafos curtos' },
    dicas: { type: 'array', items: { type: 'string' }, description: 'Até 3 sugestões práticas e específicas' },
  },
}
const MONTH_SYSTEM = `Você é um consultor financeiro pessoal que escreve em português do Brasil, de forma direta, calorosa e sem jargões.
Recebe os números de um mês do app de finanças do usuário (valores em R$) e escreve uma análise curta.
Regras: use só os números recebidos, nunca invente valores; cite valores em R$ com vírgula decimal; compare com o mês anterior quando houver;
comente metas, categorias que mais pesaram, vencimentos pendentes e a sobra prevista; dicas devem ser concretas e ligadas aos dados (nada genérico como "faça um orçamento").
Cada parágrafo com no máximo 3 frases. Trate o usuário por "você".`

export async function analyzeMonth({ facts, model }) {
  return provider()({
    text: JSON.stringify(facts, null, 1), model: resolveModel(model), system: MONTH_SYSTEM, schema: MONTH_SCHEMA, docLabel: 'dados_do_mes',
    userText: 'Escreva a análise deste mês.',
  })
}

// Imagens enviadas pelo app (fotos/prints): até 8, JPEG/PNG/WEBP/GIF, no total até ~3,5 MB
export function validImages(images) {
  if (!Array.isArray(images) || !images.length) return null
  if (images.length > 8) return { error: 'Envie no máximo 8 imagens por vez.' }
  const ok = images.every(i => i && typeof i.data === 'string' && /^image\/(jpeg|png|webp|gif)$/.test(i.media_type))
  if (!ok) return { error: 'Formato de imagem não aceito (use JPG, PNG ou WEBP).' }
  if (images.reduce((a, i) => a + i.data.length * 0.75, 0) > 3.6 * 1024 * 1024) return { error: 'As imagens passam de 3,5 MB no total. Envie menos imagens ou prints menores.' }
  return { images: images.map(i => ({ media_type: i.media_type, data: i.data })) }
}
