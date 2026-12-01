import { createClient } from '@supabase/supabase-js'
import { extractInvoice, userModel, costUsd, AiError, validImages } from '../_lib/ai.js'
import { checkInvoice } from '../../src/lib/invoice.js'

export const config = { runtime: 'nodejs', maxDuration: 60 }

const MAX_PDF_BYTES = 3 * 1024 * 1024
const MAX_TEXT_CHARS = 100000

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'POST') return res.status(405).end()

  const fail = (status, code, message) => res.status(status).json({ error: message, code })

  const token = (req.headers.authorization || '').replace('Bearer ', '')
  if (!token) return fail(401, 'UNAUTHORIZED', 'Faça login novamente.')
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
  const { data: { user }, error: authError } = await supabase.auth.getUser(token)
  if (authError || !user) return fail(401, 'UNAUTHORIZED', 'Sessão expirada. Faça login novamente.')

  const { pdfBase64, text, categories, images } = req.body || {}
  const img = validImages(images)
  if (img?.error) return fail(400, 'BAD_IMAGES', img.error)
  const hasImages = !!img?.images
  const hasPdf = typeof pdfBase64 === 'string' && pdfBase64.length > 0
  const hasText = typeof text === 'string' && text.trim().length > 0
  if (!hasPdf && !hasText && !hasImages) return fail(400, 'NO_FILE', 'Envie o PDF, fotos/prints ou cole o texto da fatura.')
  if (hasPdf && pdfBase64.length * 0.75 > MAX_PDF_BYTES) return fail(413, 'FILE_TOO_LARGE', 'O PDF passa de 3 MB.')
  if (hasText && text.length > MAX_TEXT_CHARS) return fail(413, 'TEXT_TOO_LARGE', 'O texto colado é grande demais (máx. 100 mil caracteres).')

  // Limite de leituras por mês (proteção contra gasto inesperado)
  const limit = parseInt(process.env.AI_MONTHLY_LIMIT || '30', 10)
  const monthStart = new Date(); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0)
  const { count, error: countError } = await supabase.from('ai_usage').select('id', { count: 'exact', head: true })
    .eq('user_id', user.id).gte('created_at', monthStart.toISOString())
  if (countError) return fail(500, 'DB_NOT_READY', 'Tabela ai_usage não encontrada. Rode o SQL de cartões no Supabase.')
  if (count >= limit) return fail(429, 'MONTHLY_LIMIT', `Limite de ${limit} leituras por mês atingido.`)

  const logUsage = async usage => {
    if (!usage) return 0
    const cost = costUsd(usage.model, usage.input_tokens, usage.output_tokens)
    await supabase.from('ai_usage').insert({ user_id: user.id, kind: 'invoice_pdf', model: usage.model, input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, cost_usd: cost })
    return cost
  }

  try {
    const names = Array.isArray(categories) ? categories.filter(c => typeof c === 'string').slice(0, 200) : []
    const { data, usage } = await extractInvoice({ ...(hasPdf ? { pdfBase64 } : hasImages ? { images: img.images } : { text: text.trim() }), categories: names, model: await userModel(supabase, user.id) })
    await logUsage(usage)
    data.items = (data.items || []).filter(i => Math.abs(Number(i.amount) || 0) >= 0.005)
    res.json({ data, check: checkInvoice(data), usage: { used: count + 1, limit } })
  } catch (e) {
    if (e instanceof AiError) {
      await logUsage(e.usage)
      return fail(e.status, e.code, e.message)
    }
    console.error(e)
    return fail(500, 'UNEXPECTED', 'Erro inesperado ao ler a fatura.')
  }
}
