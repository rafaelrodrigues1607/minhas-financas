// Leitura de fatura por IA. Para trocar de modelo: variável AI_MODEL na Vercel.
// Para trocar de empresa: AI_PROVIDER + um adaptador novo neste arquivo.
import Anthropic from '@anthropic-ai/sdk'

export const DEFAULT_MODEL = 'claude-haiku-5-5'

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

async function anthropicExtract({ pdfBase64, text, categories, model }) {
  // espaços, aspas e quebras de linha costumam vir junto ao colar a chave
  const apiKey = (process.env.ANTHROPIC_API_KEY || '').trim().replace(/^["']|["']$/g, '')
  if (!apiKey) throw new AiError('AI_NOT_CONFIGURED', 'A chave da IA (ANTHROPIC_API_KEY) não está configurada na Vercel.', 503)
  if (!apiKey.startsWith('sk-ant-')) throw new AiError('AI_KEY_INVALID', 'O valor de ANTHROPIC_API_KEY na Vercel não parece uma chave da Anthropic (deveria começar com "sk-ant-").', 502)
  const client = new Anthropic({ apiKey })
  let response
  try {
    response = await client.messages.create({
      model,
      max_tokens: 16000,
      system: SYSTEM,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: INVOICE_SCHEMA } },
      messages: [{
        role: 'user',
        content: [
          pdfBase64
            ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 } }
            : { type: 'text', text: `Texto da fatura copiado pelo usuário:\n<fatura>\n${text}\n</fatura>` },
          { type: 'text', text: `Categorias disponíveis: ${categories.length ? categories.join(' | ') : '(nenhuma)'}\n\nExtraia esta fatura.` },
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
  if (response.stop_reason === 'max_tokens') throw Object.assign(new AiError('AI_TRUNCATED', 'A fatura é longa demais para uma leitura. Tente um arquivo com menos páginas.'), { usage })
  const output = response.content.filter(b => b.type === 'text').map(b => b.text).join('')
  let data
  try { data = JSON.parse(output) } catch { throw Object.assign(new AiError('AI_BAD_OUTPUT', 'A IA devolveu uma resposta ilegível. Tente de novo.'), { usage }) }
  return { data, usage }
}

const PROVIDERS = { anthropic: anthropicExtract }

export async function extractInvoice({ pdfBase64, text, categories }) {
  const provider = PROVIDERS[process.env.AI_PROVIDER || 'anthropic']
  if (!provider) throw new AiError('AI_NOT_CONFIGURED', `AI_PROVIDER desconhecido: ${process.env.AI_PROVIDER}`, 503)
  return provider({ pdfBase64, text, categories, model: process.env.AI_MODEL || DEFAULT_MODEL })
}
