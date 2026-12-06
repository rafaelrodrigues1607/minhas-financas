import { createClient } from '@supabase/supabase-js'

// Open Finance via Pluggy (Meu Pluggy), SOMENTE LEITURA: busca contas, transações, faturas e investimentos
// dos itens configurados e devolve ao app para conferência. Não grava nada em lugar nenhum.
// Variáveis na Vercel: PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET, PLUGGY_ITEM_IDS (separados por vírgula)
// e OPENFINANCE_USER_EMAIL (só essa conta do app pode ver os dados).
export const config = { runtime: 'nodejs', maxDuration: 30 }

const BASE = 'https://api.pluggy.ai'
const env = k => (process.env[k] || '').trim()
const day = v => v ? String(v).slice(0, 10) : null
const isoAdd = (iso, k) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10) }

// Chave da Pluggy vale 2 horas: reaproveita enquanto a função está ativa
let keyCache = null
async function apiKey(fetchFn = fetch) {
  if (keyCache && keyCache.exp > Date.now()) return keyCache.key
  const r = await fetchFn(BASE + '/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId: env('PLUGGY_CLIENT_ID'), clientSecret: env('PLUGGY_CLIENT_SECRET') }) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.apiKey) throw new Error(r.status === 401 || r.status === 403 ? 'A Pluggy recusou o client id/secret. Confira as variáveis na Vercel.' : `Falha ao entrar na Pluggy (${r.status}).`)
  keyCache = { key: j.apiKey, exp: Date.now() + 100 * 60 * 1000 }
  return j.apiKey
}

function client(key, fetchFn = fetch) {
  return async path => {
    const r = await fetchFn(BASE + path, { headers: { 'X-API-KEY': key, Accept: 'application/json' } })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) { const e = new Error(j.message || `Pluggy ${r.status} em ${path.split('?')[0]}`); e.status = r.status; throw e }
    return j
  }
}
// Transações: /v2/transactions com cursor (o /transactions antigo foi descontinuado pela Pluggy).
// O filtro de data do v2 é dateFrom/dateTo (a documentação); se a API recusar, tenta createdAtFrom e,
// por fim, sem filtro. "next" vem pronto como query string da próxima página (ou null na última).
// O corte por data é sempre refeito aqui, então qualquer um dos três caminhos dá o mesmo resultado.
const FILTERS = [
  (from, to) => `&dateFrom=${from}&dateTo=${to}`,
  from => `&createdAtFrom=${from}T00:00:00.000Z`,
  () => '',
]
const paramRejected = e => e && (e.status === 400 || /param|propert|should not exist|not accepted/i.test(e.message || ''))
export async function transactionsV2(get, accountId, from, to, maxPages = 10) {
  let lastErr
  for (const f of FILTERS) {
    try {
      const out = []
      let path = `/v2/transactions?accountId=${accountId}${f(from, to)}`
      for (let i = 0; i < maxPages && path; i++) {
        const j = await get(path)
        out.push(...(j.results || []))
        const next = j.next || null
        if (!next) break
        path = /^https?:/.test(next) ? next.replace(/^https?:\/\/[^/]+/, '') : next.startsWith('?') ? '/v2/transactions' + next : next.startsWith('/') ? next : '/v2/transactions?' + next
      }
      return out.filter(t => { const d = String(t.date || '').slice(0, 10); return d >= from && d <= to })
    } catch (e) { lastErr = e; if (!paramRejected(e)) throw e }
  }
  throw lastErr
}

const cleanItem = i => ({
  id: i.id, status: i.status, executionStatus: i.executionStatus || null, lastUpdatedAt: i.lastUpdatedAt || i.updatedAt || null,
  consentExpiresAt: i.consentExpiresAt || i.consent?.expiresAt || null,
  connector: { name: i.connector?.name || 'Banco', primaryColor: i.connector?.primaryColor || null, imageUrl: i.connector?.imageUrl || null, isOpenFinance: !!i.connector?.isOpenFinance },
})
const cleanAccount = (a, itemId) => ({ id: a.id, itemId, type: a.type, subtype: a.subtype || null, name: a.name || a.marketingName || '', number: a.number ? String(a.number).replace(/\D/g, '').slice(-4) || null : null, dueDate: a.creditData?.balanceDueDate || null, balance: a.balance ?? null })
const cleanTx = (t, accountId) => ({
  id: t.id, accountId, date: day(t.date), description: t.description || t.descriptionRaw || '', amount: Number(t.amount || 0), type: t.type || null,
  status: t.status || null, category: t.category || null, paymentMethod: t.paymentData?.paymentMethod || null,
  card: t.creditCardMetadata ? { installmentNumber: t.creditCardMetadata.installmentNumber ?? null, totalInstallments: t.creditCardMetadata.totalInstallments ?? null, purchaseDate: day(t.creditCardMetadata.purchaseDate), billId: t.creditCardMetadata.billId || null } : null,
})
const cleanInv = (v, itemId) => ({ id: v.id, itemId, name: v.name || '', code: v.code || null, type: v.type || null, subtype: v.subtype || null, balance: Number(v.balance ?? v.amount ?? 0), amount: v.amount ?? null, taxes: v.taxes ?? null, taxes2: v.taxes2 ?? null, quantity: v.quantity ?? null, date: day(v.date) })
const cleanInvTx = (t, investmentId) => ({ id: t.id, investmentId, type: t.type || null, movementType: t.movementType || null, amount: Number(t.amount ?? t.value ?? 0), quantity: t.quantity ?? null, date: day(t.date || t.tradeDate), description: t.description || '' })

// Junta tudo dos itens. Um item com erro não derruba os outros (o erro vai junto, para mostrar na tela).
export async function collect(get, itemIds, { from, to, full = true } = {}) {
  const out = { items: [], accounts: [], transactions: [], bills: [], investments: [], investmentTransactions: [], errors: [] }
  await Promise.all(itemIds.map(async id => {
    try {
      const [item, acc] = await Promise.all([get(`/items/${id}`), get(`/accounts?itemId=${id}`)])
      out.items.push(cleanItem(item))
      const accounts = (acc.results || []).map(a => cleanAccount(a, id))
      out.accounts.push(...accounts)
      if (!full) return
      await Promise.all(accounts.map(async a => {
        // falha nas transações de uma conta não impede o resto (investimentos, outras contas)
        const txs = await transactionsV2(get, a.id, from, to).catch(e => { out.errors.push({ itemId: id, step: 'transações', message: e.message }); return [] })
        out.transactions.push(...txs.map(t => cleanTx(t, a.id)))
        if (a.type === 'CREDIT') {
          const b = await get(`/bills?accountId=${a.id}`).catch(() => ({ results: [] }))
          out.bills.push(...(b.results || []).map(x => ({ id: x.id, accountId: a.id, dueDate: day(x.dueDate), totalAmount: Number(x.totalAmount || 0) })))
        }
      }))
      const inv = await get(`/investments?itemId=${id}`).catch(e => { out.errors.push({ itemId: id, step: 'investimentos', message: e.message }); return { results: [] } })
      const list = (inv.results || []).map(v => cleanInv(v, id))
      out.investments.push(...list)
      await Promise.all(list.slice(0, 40).map(async v => {
        const t = await get(`/investments/${v.id}/transactions?from=${from}&to=${to}&pageSize=200`)
          .catch(e => paramRejected(e) ? get(`/investments/${v.id}/transactions?pageSize=200`) : Promise.reject(e)).catch(() => ({ results: [] }))
        t.results = (t.results || []).filter(x => { const d = String(x.date || x.tradeDate || '').slice(0, 10); return !d || (d >= from && d <= to) })
        out.investmentTransactions.push(...(t.results || []).map(x => cleanInvTx(x, v.id)))
      }))
    } catch (e) { out.errors.push({ itemId: id, step: 'item', message: e.message }) }
  }))
  return out
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  res.setHeader('Cache-Control', 'no-store')
  if (req.method === 'OPTIONS') return res.status(200).end()
  const jwt = (req.headers.authorization || '').replace('Bearer ', '')
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
  const { data: { user } = {} } = jwt ? await supabase.auth.getUser(jwt) : { data: {} }
  if (!user) return res.status(401).json({ error: 'Faça login novamente.' })

  const ids = env('PLUGGY_ITEM_IDS').split(/[\s,;]+/).filter(Boolean)
  const configured = !!(env('PLUGGY_CLIENT_ID') && env('PLUGGY_CLIENT_SECRET') && ids.length)
  const owner = env('OPENFINANCE_USER_EMAIL').toLowerCase()
  const allowed = !!owner && String(user.email || '').toLowerCase() === owner
  const missing = ['PLUGGY_CLIENT_ID', 'PLUGGY_CLIENT_SECRET', 'PLUGGY_ITEM_IDS', 'OPENFINANCE_USER_EMAIL'].filter(k => !env(k))
  if (!configured || !allowed) return res.json({ configured, allowed, missing: allowed || !owner ? missing : [] })

  try {
    const get = client(await apiKey())
    const to = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
    const from = isoAdd(to, -Math.min(90, Math.max(7, Number(req.query.days) || 45)))
    const full = req.query.action !== 'status'
    const data = await collect(get, ids, { from, to, full })
    return res.json({ configured, allowed, from, to, ...data })
  } catch (e) {
    return res.json({ configured, allowed, error: e.message })
  }
}
