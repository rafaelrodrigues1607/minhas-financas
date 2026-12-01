import { createClient } from '@supabase/supabase-js'
import { analyzeMonth, userModel, costUsd, AiError } from '../_lib/ai.js'

export const config = { runtime: 'nodejs', maxDuration: 60 }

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

  const facts = req.body?.facts
  if (!facts || typeof facts !== 'object') return fail(400, 'NO_DATA', 'Dados do mês ausentes.')
  if (JSON.stringify(facts).length > 20000) return fail(413, 'TOO_LARGE', 'Dados do mês grandes demais.')

  // Limite de leituras por mês (proteção contra gasto inesperado)
  const limit = parseInt(process.env.AI_MONTHLY_LIMIT || '30', 10)
  const monthStart = new Date(); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0)
  const { count, error: countError } = await supabase.from('ai_usage').select('id', { count: 'exact', head: true })
    .eq('user_id', user.id).gte('created_at', monthStart.toISOString())
  if (countError) return fail(500, 'DB_NOT_READY', 'Tabela ai_usage não encontrada. Rode o SQL de cartões no Supabase.')
  if (count >= limit) return fail(429, 'MONTHLY_LIMIT', `Limite de ${limit} usos da IA por mês atingido.`)

  const logUsage = async usage => {
    if (!usage) return 0
    const cost = costUsd(usage.model, usage.input_tokens, usage.output_tokens)
    await supabase.from('ai_usage').insert({ user_id: user.id, kind: 'month_summary', model: usage.model, input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, cost_usd: cost })
    return cost
  }

  try {
    const { data, usage } = await analyzeMonth({ facts, model: await userModel(supabase, user.id) })
    await logUsage(usage)
    res.json({ data, usage: { used: count + 1, limit } })
  } catch (e) {
    if (e instanceof AiError) {
      await logUsage(e.usage)
      return fail(e.status, e.code, e.message)
    }
    console.error(e)
    return fail(500, 'UNEXPECTED', 'Erro inesperado ao analisar o mês.')
  }
}
